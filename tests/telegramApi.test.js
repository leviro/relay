import { jest } from "@jest/globals";

/**
 * The Telegram Bot API client, at the network boundary.
 *
 * A bot token is full control of the bot — reading every message it can see,
 * sending as it, and, if the operator connected a channel, posting to their
 * audience. It is also, uniquely in this app, interpolated into a **URL**, so
 * it travels somewhere that gets logged by default: `fetch`'s own error
 * messages include the request URL. That is the invariant this file exists
 * for, and it is not the sort of thing a code review catches twice.
 *
 * `fetch` is replaced with a recorder rather than the module under test, so
 * the real client builds the real request and reads a real-shaped response.
 * Telegram's error envelope is reproduced exactly, including the
 * `parameters.retry_after` a 429 carries — the queue's backoff reads it, and a
 * client that dropped it would retry immediately into a rate limit.
 */

jest.unstable_mockModule("../src/lib/logger.js", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  createLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  }),
}));
jest.unstable_mockModule("../src/models/TelegramAccount.js", () => ({
  getTelegramAccount: jest.fn(async () => null),
}));

const {
  callApi,
  callApiWithFile,
  fetchChatProfile,
  getChatMemberCount,
  getUpdates,
  TelegramApiError,
  tokenHintOf,
  verifyToken,
} = await import("../src/services/telegramApi.js");

/** A token shaped like a real one, so a leak is recognisable in a haystack. */
const TOKEN = "7654321:AAH-leaked-secret-value-do-not-print";

let calls = [];
let respond = () => ({ ok: true, result: { id: 1 } });
const originalFetch = globalThis.fetch;

beforeEach(() => {
  calls = [];
  respond = () => ({ ok: true, result: { id: 1 } });
  globalThis.fetch = jest.fn(async (url, options) => {
    calls.push({ url: String(url), options });
    const answer = respond(String(url), options);
    if (answer instanceof Error) throw answer;
    return {
      status: answer.status ?? (answer.ok ? 200 : 400),
      json: async () => answer,
    };
  });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("the request", () => {
  test("names the method in the path and posts JSON", async () => {
    await callApi(TOKEN, "sendMessage", { chat_id: -100, text: "hi" });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(
      `https://api.telegram.org/bot${TOKEN}/sendMessage`,
    );
    expect(calls[0].options.method).toBe("POST");
    expect(calls[0].options.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(calls[0].options.body)).toEqual({
      chat_id: -100,
      text: "hi",
    });
  });

  test("returns Telegram's `result`, not the envelope around it", async () => {
    respond = () => ({ ok: true, result: { message_id: 42 } });
    await expect(callApi(TOKEN, "sendMessage")).resolves.toEqual({
      message_id: 42,
    });
  });

  test("refuses to call anything without a token", async () => {
    // Rather than requesting `/bot/undefined/sendMessage`, which Telegram
    // answers 404 and which reads as "the method does not exist".
    await expect(callApi("", "getMe")).rejects.toThrow(/not configured/i);
    expect(calls).toHaveLength(0);
  });

  test("refuses a token or method that would leave api.telegram.org", async () => {
    await expect(callApi("1:abc@evil.example/getMe", "getMe")).rejects.toThrow(
      /not configured/i,
    );
    await expect(callApi(TOKEN, "../evil")).rejects.toThrow(
      /unknown telegram method/i,
    );
    expect(calls).toHaveLength(0);
  });

  test("does not download a chat photo whose path leaves Telegram", async () => {
    respond = (url) => {
      if (String(url).endsWith("/getChat")) {
        return {
          ok: true,
          result: {
            type: "private",
            first_name: "Ada",
            photo: { small_file_id: "file-1", small_file_unique_id: "uniq" },
          },
        };
      }
      if (String(url).endsWith("/getFile")) {
        return {
          ok: true,
          result: { file_path: "https://evil.example/x", file_size: 10 },
        };
      }
      return { ok: true, result: {} };
    };

    const profile = await fetchChatProfile(TOKEN, 1);
    expect(profile.image).toBeNull();
    expect(calls.some((call) => String(call.url).includes("/file/bot"))).toBe(
      false,
    );
    expect(
      calls.every((call) =>
        String(call.url).startsWith("https://api.telegram.org/"),
      ),
    ).toBe(true);
  });

  test("every call is bounded, and the timer does not outlive it", async () => {
    // Inside a queue handler an unbounded await means BullMQ declares the job
    // stalled and runs it twice — so a hung Telegram is a duplicate send. And
    // a timer left armed after a fast response keeps the process alive, which
    // is what `--forceExit` would otherwise be hiding.
    await callApi(TOKEN, "getMe");
    expect(calls[0].options.signal).toBeInstanceOf(AbortSignal);
    expect(calls[0].options.signal.aborted).toBe(false);
  });

  test("`getUpdates` asks for the three kinds a bot learns its chats from", async () => {
    // It is the *only* way a bot discovers which chats it is in, and it is
    // destructive: acknowledging a higher offset drops what came before for
    // good. Asking for the wrong `allowed_updates` silently discovers nothing.
    respond = () => ({ ok: true, result: [] });
    await getUpdates(TOKEN, { offset: 7 });

    expect(JSON.parse(calls[0].options.body)).toMatchObject({
      offset: 7,
      timeout: 0,
      allowed_updates: ["message", "channel_post", "my_chat_member"],
    });
  });
});

describe("the token never leaves", () => {
  test("a transport failure's message is not repeated", async () => {
    // `fetch` puts the request URL in its own error message, and the URL
    // contains the token. Repeating `error.message` writes the bot's full
    // credential into the log line for every network blip.
    respond = () => {
      const error = new TypeError(
        `fetch failed for https://api.telegram.org/bot${TOKEN}/sendMessage`,
      );
      error.name = "TypeError";
      return error;
    };

    const error = await callApi(TOKEN, "sendMessage").catch((e) => e);
    expect(error).toBeInstanceOf(TelegramApiError);
    expect(error.message).not.toContain(TOKEN);
    // What is kept is enough to act on: which method, and what kind of failure.
    expect(error.message).toMatch(/sendMessage/);
    expect(error.message).toMatch(/TypeError/);
  });

  test("nor is it in a timeout", async () => {
    respond = () => {
      const error = new Error(`aborted ${TOKEN}`);
      error.name = "AbortError";
      return error;
    };

    const error = await callApi(TOKEN, "sendPhoto").catch((e) => e);
    expect(error.message).not.toContain(TOKEN);
    expect(error.message).toMatch(/timed out/i);
  });

  test("nor in an upload's failure", async () => {
    respond = () => {
      const error = new TypeError(`upload to ${TOKEN} failed`);
      error.name = "TypeError";
      return error;
    };

    const error = await callApiWithFile(
      TOKEN,
      "sendDocument",
      "document",
      new URL("../package.json", import.meta.url).pathname,
    ).catch((e) => e);
    expect(error.message).not.toContain(TOKEN);
  });

  test("a hint shows the ends and hides the middle", async () => {
    const hint = tokenHintOf(TOKEN);
    expect(hint).not.toBe(TOKEN);
    expect(TOKEN).toContain(hint.split("…")[0]);
    expect(hint).toMatch(/…/);
  });

  test("a short value is masked entirely rather than mostly revealed", () => {
    expect(tokenHintOf("123:AB")).toBe("••••");
    expect(tokenHintOf("")).toBe("••••");
  });
});

describe("what Telegram refuses", () => {
  test("`ok: false` is an error carrying Telegram's own description", async () => {
    // Its wording is the only actionable thing an operator gets — "Bad
    // Request: chat not found" tells them to check the id; "Telegram
    // sendMessage failed" does not.
    respond = () => ({
      ok: false,
      error_code: 400,
      description: "Bad Request: chat not found",
    });

    const error = await callApi(TOKEN, "sendMessage").catch((e) => e);
    expect(error).toBeInstanceOf(TelegramApiError);
    expect(error.message).toBe("Bad Request: chat not found");
    expect(error.code).toBe(400);
    expect(error.method).toBe("sendMessage");
  });

  test("a 429 keeps `retry_after`, which is what the backoff reads", async () => {
    // Dropped, the retry fires immediately into the same limit, and Telegram
    // lengthens the ban each time.
    respond = () => ({
      ok: false,
      error_code: 429,
      description: "Too Many Requests: retry after 30",
      parameters: { retry_after: 30 },
    });

    const error = await callApi(TOKEN, "sendMessage").catch((e) => e);
    expect(error.code).toBe(429);
    expect(error.retryAfter).toBe(30);
  });

  test("a response that is not JSON at all is still an error, not a crash", async () => {
    // A proxy or a captive portal answers HTML. `payload?.ok` on `null` has to
    // fall through to the error path rather than throwing on property access.
    respond = () => ({ ok: false, status: 502 });
    globalThis.fetch = jest.fn(async () => ({
      status: 502,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    }));

    const error = await callApi(TOKEN, "getMe").catch((e) => e);
    expect(error).toBeInstanceOf(TelegramApiError);
    expect(error.code).toBe(502);
  });

  test("a failure a caller can live without is swallowed there, not here", async () => {
    // `getChatMemberCount` is not permitted for every chat type, and a missing
    // count is a blank in the preview rather than a failed send.
    respond = () => ({
      ok: false,
      error_code: 400,
      description: "Bad Request: member list is inaccessible",
    });
    await expect(getChatMemberCount(TOKEN, -100)).resolves.toBe(0);
  });
});

describe("uploading a file", () => {
  test("goes out as multipart under the field name Telegram expects", async () => {
    // `sendPhoto` wants `photo`, `sendDocument` wants `document`. The wrong
    // field name is a 400 that says nothing useful.
    respond = () => ({ ok: true, result: { message_id: 1 } });
    const filePath = new URL("../package.json", import.meta.url).pathname;

    await callApiWithFile(TOKEN, "sendDocument", "document", filePath, {
      chat_id: -100,
      caption: "here",
    });

    const body = calls[0].options.body;
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("chat_id")).toBe("-100");
    expect(body.get("caption")).toBe("here");
    const file = body.get("document");
    expect(file).toBeInstanceOf(Blob);
    expect(body.getAll("document")).toHaveLength(1);
  });

  test("an absent field is omitted rather than sent as the string 'undefined'", async () => {
    respond = () => ({ ok: true, result: {} });
    const filePath = new URL("../package.json", import.meta.url).pathname;

    await callApiWithFile(TOKEN, "sendPhoto", "photo", filePath, {
      chat_id: -100,
      caption: undefined,
      reply_markup: null,
    });

    const body = calls[0].options.body;
    expect(body.has("caption")).toBe(false);
    expect(body.has("reply_markup")).toBe(false);
  });
});

describe("verifying a token", () => {
  test("reports the bot's identity, built from what getMe returns", async () => {
    respond = () => ({
      ok: true,
      result: { id: 99, username: "promo_bot", first_name: "Promo" },
    });

    await expect(verifyToken(TOKEN)).resolves.toEqual({
      id: 99,
      username: "promo_bot",
      name: "Promo",
    });
  });

  test("falls back to the username when the bot has no display name", async () => {
    respond = () => ({ ok: true, result: { id: 99, username: "promo_bot" } });
    await expect(verifyToken(TOKEN)).resolves.toMatchObject({
      name: "promo_bot",
    });
  });

  test("a bad token is refused without saying what was tried", async () => {
    respond = () => ({
      ok: false,
      error_code: 401,
      description: "Unauthorized",
    });

    const error = await verifyToken(TOKEN).catch((e) => e);
    expect(error.message).toBe("Unauthorized");
    expect(error.message).not.toContain(TOKEN);
  });
});
