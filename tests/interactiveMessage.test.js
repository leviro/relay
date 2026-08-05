import { proto } from "baileys";
import {
  buildButtonsMessage,
  buildListMessage,
  buildPollContent,
  interactivePreviewText,
  MAX_QUICK_REPLIES,
  nativeFlowNodes,
  normalizeInteractivePayload,
  normalizeList,
  normalizePoll,
} from "../src/lib/interactiveMessage.js";

/**
 * A malformed interactive payload fails *silently* on real WhatsApp — the
 * message arrives with the buttons stripped and no error anywhere. These
 * assertions are the only fast feedback there is, so they check the exact wire
 * shape (JSON-string button params, native-flow button names, the binary
 * nodes) rather than just "it returned an object".
 */

const buttonParams = (message, index = 0) =>
  JSON.parse(
    message.interactiveMessage.nativeFlowMessage.buttons[index]
      .buttonParamsJson,
  );

describe("polls", () => {
  test("builds Baileys poll content", () => {
    const content = buildPollContent({
      name: "Lunch?",
      options: ["Pizza", "Salad", "Sushi"],
      selectableCount: 2,
    });

    expect(content).toEqual({
      poll: {
        name: "Lunch?",
        values: ["Pizza", "Salad", "Sushi"],
        selectableCount: 2,
      },
    });
  });

  test("defaults to a single selection and clamps to the option count", () => {
    expect(
      normalizePoll({ name: "a", options: ["x", "y"] }).selectableCount,
    ).toBe(1);
    expect(
      normalizePoll({ name: "a", options: ["x", "y"], selectableCount: 99 })
        .selectableCount,
    ).toBe(2);
  });

  test("rejects duplicate options", () => {
    // WhatsApp keys a vote by the option text, so duplicates make the tally
    // ambiguous rather than merely untidy.
    expect(() => normalizePoll({ name: "a", options: ["Yes", "Yes"] })).toThrow(
      /unique/i,
    );
  });

  test("rejects a poll with fewer than two options", () => {
    expect(() => normalizePoll({ name: "a", options: ["only"] })).toThrow(
      /at least 2/i,
    );
  });

  test("requires a question", () => {
    expect(() => normalizePoll({ options: ["a", "b"] })).toThrow(/required/i);
  });
});

describe("buttons", () => {
  test("emits quick_reply buttons with JSON-string params", () => {
    const message = buildButtonsMessage({
      body: "Pick one",
      footer: "Support",
      buttons: [
        { type: "reply", id: "yes", text: "Yes" },
        { type: "reply", id: "no", text: "No" },
      ],
    });

    const buttons = message.interactiveMessage.nativeFlowMessage.buttons;
    expect(buttons).toHaveLength(2);
    expect(buttons.every((b) => b.name === "quick_reply")).toBe(true);
    // The params are a JSON *string*, not a nested message — a nested object
    // here is the classic reason buttons never appear.
    expect(typeof buttons[0].buttonParamsJson).toBe("string");
    expect(buttonParams(message, 0)).toEqual({
      display_text: "Yes",
      id: "yes",
    });
  });

  test("survives proto encoding", () => {
    const message = buildButtonsMessage({
      body: "Body text",
      footer: "Footer text",
      title: "Header",
      buttons: [{ text: "Go" }],
    });

    const encoded = proto.Message.InteractiveMessage.encode(
      message.interactiveMessage,
    ).finish();
    const decoded = proto.Message.InteractiveMessage.decode(encoded);

    expect(decoded.body.text).toBe("Body text");
    expect(decoded.footer.text).toBe("Footer text");
    expect(decoded.header.title).toBe("Header");
    expect(decoded.nativeFlowMessage.buttons).toHaveLength(1);
  });

  test("maps each call-to-action type to its native flow name", () => {
    const message = buildButtonsMessage({
      body: "Contact us",
      buttons: [
        { type: "url", text: "Website", url: "https://example.com/shop" },
        { type: "call", text: "Call", phoneNumber: "+201000000000" },
        { type: "copy", text: "Coupon", copyCode: "SAVE10" },
      ],
    });

    const buttons = message.interactiveMessage.nativeFlowMessage.buttons;
    expect(buttons.map((b) => b.name)).toEqual([
      "cta_url",
      "cta_call",
      "cta_copy",
    ]);
    expect(buttonParams(message, 0).url).toBe("https://example.com/shop");
    expect(buttonParams(message, 1).phone_number).toBe("+201000000000");
    expect(buttonParams(message, 2).copy_code).toBe("SAVE10");
  });

  test("rejects a non-http URL button", () => {
    // A javascript: or data: URL in a button is a phishing vector.
    expect(() =>
      buildButtonsMessage({
        body: "x",
        buttons: [{ type: "url", text: "Click", url: "javascript:alert(1)" }],
      }),
    ).toThrow(/http or https/i);
  });

  test("caps reply buttons but not call-to-action buttons", () => {
    const tooManyReplies = {
      body: "x",
      buttons: Array.from({ length: MAX_QUICK_REPLIES + 1 }, (_, i) => ({
        text: `Option ${i}`,
      })),
    };
    expect(() => buildButtonsMessage(tooManyReplies)).toThrow(/list menu/i);

    // Three replies plus a link is fine — the cap is on quick replies only.
    expect(() =>
      buildButtonsMessage({
        body: "x",
        buttons: [
          { text: "A" },
          { text: "B" },
          { text: "C" },
          { type: "url", text: "Site", url: "https://example.com" },
        ],
      }),
    ).not.toThrow();
  });

  test("rejects duplicate button ids", () => {
    expect(() =>
      buildButtonsMessage({
        body: "x",
        buttons: [
          { id: "same", text: "A" },
          { id: "same", text: "B" },
        ],
      }),
    ).toThrow(/unique/i);
  });
});

describe("list menus", () => {
  test("emits one single_select button carrying the sections", () => {
    const message = buildListMessage({
      body: "Choose a service",
      buttonText: "Open menu",
      sections: [
        {
          title: "Design",
          rows: [
            { id: "logo", title: "Logo", description: "Brand mark" },
            { id: "web", title: "Website" },
          ],
        },
      ],
    });

    const buttons = message.interactiveMessage.nativeFlowMessage.buttons;
    expect(buttons).toHaveLength(1);
    expect(buttons[0].name).toBe("single_select");

    const params = buttonParams(message);
    expect(params.title).toBe("Open menu");
    expect(params.sections[0].rows).toHaveLength(2);
    expect(params.sections[0].rows[0]).toMatchObject({
      id: "logo",
      title: "Logo",
      description: "Brand mark",
    });
  });

  test("rejects duplicate row ids across sections", () => {
    // The row id is what comes back on selection, so it has to be unique for
    // the whole message and not merely within its own section.
    expect(() =>
      normalizeList({
        body: "x",
        buttonText: "Menu",
        sections: [
          { rows: [{ id: "dup", title: "A" }] },
          { rows: [{ id: "dup", title: "B" }] },
        ],
      }),
    ).toThrow(/duplicate/i);
  });

  test("rejects an empty section", () => {
    expect(() =>
      normalizeList({
        body: "x",
        buttonText: "Menu",
        sections: [{ rows: [] }],
      }),
    ).toThrow(/at least one row/i);
  });

  test("generates row ids when the caller omits them", () => {
    const list = normalizeList({
      body: "x",
      buttonText: "Menu",
      sections: [{ rows: [{ title: "A" }, { title: "B" }] }],
    });
    expect(list.sections[0].rows.map((r) => r.id)).toEqual([
      "row_1_1",
      "row_1_2",
    ]);
  });
});

describe("native flow binary nodes", () => {
  test("a 1:1 send carries the bot node, a group send does not", () => {
    // Including the bot node on a group send makes the message fail; omitting
    // the biz node makes the buttons silently disappear on both.
    const direct = nativeFlowNodes(false);
    const group = nativeFlowNodes(true);

    expect(direct.map((n) => n.tag)).toEqual(["biz", "bot"]);
    expect(group.map((n) => n.tag)).toEqual(["biz"]);

    const interactive = direct[0].content[0];
    expect(interactive.attrs).toEqual({ type: "native_flow", v: "1" });
    expect(interactive.content[0].attrs).toEqual({ v: "9", name: "mixed" });
  });
});

describe("payload dispatch", () => {
  test("normalizes by type and rejects unknown types", () => {
    expect(
      normalizeInteractivePayload("poll", { name: "q", options: ["a", "b"] }),
    ).toMatchObject({ name: "q" });
    expect(() => normalizeInteractivePayload("carousel", {})).toThrow(
      /unsupported/i,
    );
  });

  test("preview text keeps the options readable as plain text", () => {
    // A client that strips the buttons shows only this, so the options have to
    // survive into it.
    expect(
      interactivePreviewText("poll", { name: "Lunch?", options: ["A", "B"] }),
    ).toBe("Lunch?\n• A\n• B");

    expect(
      interactivePreviewText("buttons", {
        body: "Pick",
        buttons: [{ text: "Yes" }, { text: "No" }],
      }),
    ).toBe("Pick\n[Yes] [No]");

    expect(
      interactivePreviewText("list", {
        body: "Menu",
        sections: [{ rows: [{ title: "One" }, { title: "Two" }] }],
      }),
    ).toBe("Menu\n• One\n• Two");
  });
});
