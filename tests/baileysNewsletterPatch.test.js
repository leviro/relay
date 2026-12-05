import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  downloadContentFromMessage,
  downloadPlaintextContent,
} from "baileys/lib/Utils/messages-media.js";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

describe("Baileys 7.0.2 newsletter media patch", () => {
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

  test("applies the same isAllowedRedirect guard to downloadPlaintextContent", async () => {
    const patchedSource = await fs.readFile(
      path.join(
        projectRoot,
        "node_modules/baileys/lib/Utils/messages-media.js",
      ),
      "utf8",
    );
    const fnStart = patchedSource.indexOf(
      "export const downloadPlaintextContent",
    );
    const fnEnd = patchedSource.indexOf(
      "export const downloadEncryptedContent",
    );
    expect(fnStart).toBeGreaterThan(-1);
    expect(fnEnd).toBeGreaterThan(fnStart);

    const body = patchedSource.slice(fnStart, fnEnd);
    expect(body).toContain("isAllowedRedirect");
    expect(body).toContain("isWhatsAppMediaHost");
  });
});
