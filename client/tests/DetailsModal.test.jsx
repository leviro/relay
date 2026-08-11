import { jest } from "@jest/globals";
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import {
  CLICKABLE_ROW_CLASS,
  DetailFacts,
  DetailRow,
  DetailsDialog,
  DetailText,
  rowClickProps,
} from "../src/components/DetailsModal.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * The row-details kit, which every table in the app is built from.
 *
 * It is worth testing as a unit precisely because it is shared: a regression
 * here does not break one page, it breaks every table at once — and the two
 * things most likely to break are both invisible in a screenshot. A row that
 * swallows the clicks meant for the buttons inside it makes toggles and menus
 * silently stop working, and a `DetailRow` that stops skipping empty values
 * fills every dialog with blank rows.
 */

describe("rowClickProps: a clickable row that does not eat its own controls", () => {
  /** A row shaped like the ones the tables build. */
  function Row({ onOpen }) {
    return (
      // biome-ignore lint/a11y/useKeyWithClickEvents: the kit supplies onKeyDown
      <tr className={CLICKABLE_ROW_CLASS} {...rowClickProps(onOpen)}>
        <td>Sara</td>
        <td>
          <button type="button" onClick={() => {}}>
            Delete
          </button>
          <input type="checkbox" aria-label="Select" />
          <a href="/somewhere">Open</a>
        </td>
      </tr>
    );
  }

  /** @param {import("react").ReactNode} row */
  const renderRow = (row) =>
    renderWithProviders(
      <table>
        <tbody>{row}</tbody>
      </table>,
    );

  test("clicking the row opens the details", async () => {
    const onOpen = jest.fn();
    renderRow(<Row onOpen={onOpen} />);

    await userEvent.click(screen.getByText("Sara"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["a button", "button", "Delete"],
    ["a checkbox", "checkbox", "Select"],
    ["a link", "link", "Open"],
  ])(
    "clicking %s inside the row does not open the details",
    async (_label, role, name) => {
      const onOpen = jest.fn();
      renderRow(<Row onOpen={onOpen} />);

      await userEvent.click(screen.getByRole(role, { name }));
      expect(onOpen).not.toHaveBeenCalled();
    },
  );

  test("Enter and Space on the focused row open the details", () => {
    const onOpen = jest.fn();
    renderRow(<Row onOpen={onOpen} />);
    const row = screen.getByText("Sara").closest("tr");

    fireEvent.keyDown(row, { key: "Enter" });
    fireEvent.keyDown(row, { key: " " });
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  test("a key pressed inside a control does not open the details", () => {
    // Space in a text field types a space; it must not also open a dialog.
    const onOpen = jest.fn();
    renderRow(<Row onOpen={onOpen} />);

    fireEvent.keyDown(screen.getByRole("checkbox", { name: "Select" }), {
      key: " ",
    });
    expect(onOpen).not.toHaveBeenCalled();
  });

  test("the row is reachable by keyboard at all", () => {
    const onOpen = jest.fn();
    renderRow(<Row onOpen={onOpen} />);
    expect(screen.getByText("Sara").closest("tr")).toHaveAttribute(
      "tabindex",
      "0",
    );
  });
});

describe("DetailRow: an identifier, printed so it can be read", () => {
  test("the value is pinned LTR", () => {
    // A phone number or a JID reordered by bidi is unreadable, and in Arabic
    // the whole dialog is RTL.
    renderWithProviders(
      <DetailRow label="Chat id" value="201000000000@s.whatsapp.net" />,
    );
    const value = screen.getByText("201000000000@s.whatsapp.net");
    expect(value).toHaveAttribute("dir", "ltr");
  });

  test.each([
    ["an empty string", ""],
    ["null", null],
    ["undefined", undefined],
  ])("%s renders no row at all, not a blank one", (_label, value) => {
    // Not an empty row: a dialog full of blank labels is worse than a shorter
    // dialog, and this is the rule every table's details dialog relies on to
    // stay readable without each one filtering its own fields.
    renderWithProviders(<DetailRow label="Chat id" value={value} />);
    expect(screen.queryByText("Chat id")).not.toBeInTheDocument();
  });

  test("there is a copy button, because the value exists to be pasted", () => {
    renderWithProviders(<DetailRow label="Chat id" value="12345@lid" />);
    expect(screen.getByRole("button")).toBeInTheDocument();
  });

  test("copyable={false} drops the button but keeps the value", () => {
    renderWithProviders(
      <DetailRow label="Chat id" value="12345@lid" copyable={false} />,
    );
    expect(screen.getByText("12345@lid")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("DetailFacts: a label/value grid that skips what it does not have", () => {
  test("only the facts with values are rendered", () => {
    renderWithProviders(
      <DetailFacts
        items={[
          { label: "Status", value: "Sent" },
          { label: "Error", value: "" },
          { label: "Attempts", value: null },
          { label: "Type", value: "Text" },
        ]}
      />,
    );

    expect(screen.getByText("Sent")).toBeInTheDocument();
    expect(screen.getByText("Text")).toBeInTheDocument();
    expect(screen.queryByText("Error")).not.toBeInTheDocument();
    expect(screen.queryByText("Attempts")).not.toBeInTheDocument();
  });

  test("a zero is a value, not an absence", () => {
    // `0` is falsy, and an attempt count of zero is a fact worth showing.
    renderWithProviders(
      <DetailFacts items={[{ label: "Attempts", value: 0 }]} />,
    );
    expect(screen.getByText("Attempts")).toBeInTheDocument();
  });
});

describe("DetailText: the prose the table had to truncate", () => {
  test("the full value is shown", () => {
    const long = "a".repeat(400);
    renderWithProviders(<DetailText label="Message" value={long} />);
    expect(screen.getByText(long)).toBeInTheDocument();
  });

  test("an empty value renders nothing", () => {
    renderWithProviders(<DetailText label="Message" value="" />);
    expect(screen.queryByText("Message")).not.toBeInTheDocument();
  });
});

describe("DetailsDialog", () => {
  /**
   * Render the dialog and open it.
   *
   * Opening matters for more than realism: a closed `<dialog>` is hidden from
   * the accessibility tree, so `getByRole` finds nothing inside one even though
   * the markup is right there in the DOM. Anything asserting about the
   * dialog's controls has to open it first, exactly as an operator would.
   *
   * @param {object} [props]
   */
  function open(props = {}) {
    const ref = createRef();
    const result = renderWithProviders(
      <DetailsDialog modalRef={ref} title="Message details" {...props}>
        <p>body</p>
      </DetailsDialog>,
    );
    ref.current.showModal();
    return { ...result, ref };
  }

  test("it is a <dialog>, so the browser puts it in the top layer", () => {
    // Not a positioned div: the top layer is what makes a modal sit above
    // every stacking context, and it is why the toast stack had to become a
    // popover to sit above *it*.
    const { ref } = open();
    expect(ref.current?.tagName).toBe("DIALOG");
    expect(screen.getByText("Message details")).toBeInTheDocument();
  });

  test("Close closes it", async () => {
    const { ref } = open();
    expect(ref.current.open).toBe(true);

    const dialog = screen.getByText("Message details").closest("dialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: /^close$/i }),
    );
    expect(ref.current.open).toBe(false);
  });

  test("extra actions render alongside Close, not instead of it", () => {
    open({ actions: <button type="button">Retry</button> });

    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^close$/i }),
    ).toBeInTheDocument();
  });

  test("the backdrop is a real button, so a click outside dismisses it", () => {
    // A `<dialog>` opened with `showModal()` does not close on an outside
    // click by itself; the backdrop has to be something clickable, and it has
    // to be labelled or it is a mystery button to a screen reader.
    open();
    expect(
      screen.getByRole("button", { name: /close dialog/i }),
    ).toBeInTheDocument();
  });
});
