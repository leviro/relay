import { describe, expect, jest, test } from "@jest/globals";

const submitPassword = jest.fn().mockResolvedValue({ username: "operator" });

jest.unstable_mockModule("../src/services/telegramUserClient.js", () => ({
  submitPassword,
}));

const { COMMANDS, TELEGRAM_2FA_PURPOSE } = await import(
  "../src/events/channels.js"
);
const { encryptSecret } = await import("../src/lib/secretCrypto.js");
const { commandHandlers } = await import("../src/workers/commandHandlers.js");

const handler = commandHandlers[COMMANDS.TELEGRAM_USER_SUBMIT_2FA];

describe("Telegram 2FA worker command", () => {
  test("decrypts the value before handing it to the client", async () => {
    const encryptedPassword = encryptSecret("hunter2", TELEGRAM_2FA_PURPOSE);

    expect(encryptedPassword).not.toContain("hunter2");
    await handler({ data: { encryptedPassword } });
    expect(submitPassword).toHaveBeenCalledWith("hunter2");
  });

  test("refuses a plaintext payload", async () => {
    submitPassword.mockClear();

    await expect(handler({ data: { password: "hunter2" } })).rejects.toThrow();
    expect(submitPassword).not.toHaveBeenCalled();
  });
});
