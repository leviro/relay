import { jest } from "@jest/globals";
import {
  downloadContentFromMessage,
  downloadPlaintextContent,
} from "baileys/lib/Utils/messages-media.js";

function redirectResponse(location, status = 302) {
  return new Response(null, {
    status,
    headers: { location },
  });
}

function okStreamResponse(text) {
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(text));
        controller.close();
      },
    }),
    { status: 200, headers: { "content-type": "application/octet-stream" } },
  );
}

async function readStream(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

describe("Baileys 7.0.2 newsletter media patch", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("exports downloadPlaintextContent after postinstall patch", () => {
    expect(typeof downloadPlaintextContent).toBe("function");
  });

  test("preserves Baileys 7.0.2 trusted media host SSRF check when mediaKey is absent", async () => {
    await expect(
      downloadContentFromMessage(
        { url: "https://evil.example.com/secret" },
        "image",
      ),
    ).rejects.toThrow(/WhatsApp media host/i);

    await expect(
      downloadContentFromMessage(
        { url: "http://169.254.169.254/latest/meta-data/" },
        "image",
      ),
    ).rejects.toThrow(/WhatsApp media host/i);
  });

  test.each([
    ["cloud metadata IP", "http://169.254.169.254/latest/meta-data/"],
    ["external HTTPS host", "https://evil.example.com/exfil"],
    ["HTTP protocol downgrade", "http://mmg.whatsapp.net/v/t62.123"],
    ["URL credentials", "https://user:pass@mmg.whatsapp.net/v/t62.123"],
    [
      "non-default port on WhatsApp host",
      "https://media.cdn.whatsapp.net:8443/v/t62.123",
    ],
  ])(
    "blocks plaintext newsletter redirect to %s without following the hop",
    async (_label, targetLocation) => {
      const fetchSpy = jest
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(redirectResponse(targetLocation));

      await expect(
        downloadPlaintextContent("https://mmg.whatsapp.net/v/t62.123"),
      ).rejects.toThrow(/Media redirect is not allowed/i);

      // Must stop on hop 1 — never actually request the blocked redirect target.
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(fetchSpy).toHaveBeenCalledWith(
        "https://mmg.whatsapp.net/v/t62.123",
        expect.objectContaining({ redirect: "manual" }),
      );
    },
  );

  test("follows trusted HTTPS redirects on WhatsApp media hosts and streams plaintext bytes", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        redirectResponse("https://media-fra3-1.cdn.whatsapp.net/v/t62.999"),
      )
      .mockResolvedValueOnce(okStreamResponse("newsletter-plaintext-payload"));

    const stream = await downloadContentFromMessage(
      { directPath: "/v/t62.999" },
      "image",
    );
    const body = await readStream(stream);

    expect(body).toBe("newsletter-plaintext-payload");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[0][0]).toBe(
      "https://mmg.whatsapp.net/v/t62.999",
    );
    expect(fetchSpy.mock.calls[1][0]).toBe(
      "https://media-fra3-1.cdn.whatsapp.net/v/t62.999",
    );
  });
});
