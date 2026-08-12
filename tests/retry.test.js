import { jest } from "@jest/globals";

/**
 * Reconnecting the WhatsApp socket.
 *
 * The bug these encode: reconnection was gated on `isManualStart`, and gave up
 * after five tries. A session restored on worker start-up is not "manual", so
 * the long-lived production connection — the one that matters — was never
 * retried at all; the first dropped frame ended it until somebody clicked
 * Connect. Baileys' contract is the opposite: reconnect on every close except
 * `loggedOut`.
 */

jest.unstable_mockModule("../src/services/telegram.js", () => ({
  sendTelegramNotification: jest.fn().mockResolvedValue(undefined),
}));

const { sendTelegramNotification } = await import(
  "../src/services/telegram.js"
);
const {
  applyJitter,
  calculateDelay,
  cancelRetry,
  getRetryState,
  handleConnectionFailure,
  isLoggedOutError,
  resetRetryState,
} = await import("../src/services/retry.js");

beforeEach(() => {
  jest.useFakeTimers();
  resetRetryState();
  sendTelegramNotification.mockClear();
});

afterEach(() => {
  cancelRetry();
  jest.useRealTimers();
});

describe("calculateDelay", () => {
  it("retries the first close immediately — most are a single dropped frame", () => {
    expect(calculateDelay(0)).toBe(0);
  });

  it("doubles, so a service that is down is not hammered", () => {
    expect(calculateDelay(1)).toBe(5000);
    expect(calculateDelay(2)).toBe(10000);
    expect(calculateDelay(3)).toBe(20000);
    expect(calculateDelay(4)).toBe(40000);
  });

  it("caps, so an overnight outage still retries every five minutes", () => {
    // Without a ceiling, doubling reaches hours: attempt 20 would be ~29 days.
    expect(calculateDelay(20)).toBe(5 * 60 * 1000);
    expect(calculateDelay(500)).toBe(5 * 60 * 1000);
  });
});

describe("isLoggedOutError", () => {
  it.each([
    [{ output: { statusCode: 401 } }, true],
    [{ message: "Session logged out" }, true],
    [{ message: "Device has been removed from linked devices" }, true],
    [{ message: "Network timeout" }, false],
    [null, false],
    [undefined, false],
  ])("%p", (error, expected) => {
    expect(isLoggedOutError(error)).toBe(expected);
  });
});

describe("handleConnectionFailure", () => {
  it("keeps retrying past the alert threshold instead of giving up", async () => {
    const reconnect = jest.fn().mockResolvedValue(undefined);

    // Ten closes — twice the old five-attempt ceiling, which used to stop and
    // wait for a human.
    for (let i = 0; i < 10; i++) {
      const scheduled = await handleConnectionFailure(
        new Error("Connection closed"),
        reconnect,
        jest.fn(),
      );
      expect(scheduled).toBe(true);
      await jest.runOnlyPendingTimersAsync();
    }

    expect(reconnect).toHaveBeenCalledTimes(10);
    expect(getRetryState().attempts).toBe(10);
  });

  it("stops on a logout, because a QR scan is genuinely required", async () => {
    const reconnect = jest.fn();
    const onLoggedOut = jest.fn().mockResolvedValue(undefined);

    const scheduled = await handleConnectionFailure(
      { message: "logged out" },
      reconnect,
      onLoggedOut,
    );

    expect(scheduled).toBe(false);
    expect(onLoggedOut).toHaveBeenCalled();
    await jest.runOnlyPendingTimersAsync();
    expect(reconnect).not.toHaveBeenCalled();
  });

  it("treats a 401 status code as a logout even without a message", async () => {
    const onLoggedOut = jest.fn().mockResolvedValue(undefined);

    const scheduled = await handleConnectionFailure(
      new Error("Stream Errored"),
      jest.fn(),
      onLoggedOut,
      { statusCode: 401 },
    );

    expect(scheduled).toBe(false);
    expect(onLoggedOut).toHaveBeenCalled();
  });

  it("reconnects immediately on restartRequired", async () => {
    const reconnect = jest.fn().mockResolvedValue(undefined);

    // 515 is what WhatsApp sends right after pairing; waiting five seconds
    // there is five seconds of an unusable session.
    await handleConnectionFailure(new Error("restart"), reconnect, jest.fn(), {
      statusCode: 515,
    });

    await jest.advanceTimersByTimeAsync(0);
    expect(reconnect).toHaveBeenCalled();
  });

  it("ignores a duplicate close while an attempt is already pending", async () => {
    const reconnect = jest.fn().mockResolvedValue(undefined);
    const error = new Error("Connection closed");

    // One failure can emit more than one `close`; two timers would open two
    // sockets.
    await handleConnectionFailure(error, reconnect, jest.fn());
    await handleConnectionFailure(error, reconnect, jest.fn());

    expect(getRetryState().attempts).toBe(1);
    await jest.runOnlyPendingTimersAsync();
    expect(reconnect).toHaveBeenCalledTimes(1);
  });

  it("re-arms itself when the reconnect throws", async () => {
    // A throw means no socket was created, so no `close` event will arrive to
    // schedule the next attempt — the loop would otherwise end silently on the
    // first synchronous failure.
    const reconnect = jest.fn().mockRejectedValue(new Error("ENOTFOUND"));

    await handleConnectionFailure(new Error("closed"), reconnect, jest.fn());
    await jest.runOnlyPendingTimersAsync();
    expect(reconnect).toHaveBeenCalledTimes(1);

    await jest.runOnlyPendingTimersAsync();
    expect(reconnect).toHaveBeenCalledTimes(2);
    // Three: the count is incremented when an attempt is *scheduled*, and the
    // second failure has already armed the third.
    expect(getRetryState().attempts).toBe(3);
    expect(getRetryState().isRetrying).toBe(true);
  });

  it("alerts once when it stops looking like a blip, not on every attempt", async () => {
    const reconnect = jest.fn().mockResolvedValue(undefined);

    for (let i = 0; i < 12; i++) {
      await handleConnectionFailure(new Error("closed"), reconnect, jest.fn());
      await jest.runOnlyPendingTimersAsync();
    }

    // The default threshold is 5; an alert per attempt, forever, is noise.
    expect(sendTelegramNotification).toHaveBeenCalledTimes(1);
  });

  it("cancelRetry stops a pending attempt", async () => {
    const reconnect = jest.fn();

    await handleConnectionFailure(new Error("closed"), reconnect, jest.fn());
    cancelRetry();
    await jest.runOnlyPendingTimersAsync();

    expect(reconnect).not.toHaveBeenCalled();
    expect(getRetryState().isRetrying).toBe(false);
  });
});

describe("getRetryState", () => {
  it("starts clean", () => {
    const state = getRetryState();
    expect(state.attempts).toBe(0);
    expect(state.isRetrying).toBe(false);
    expect(state.lastError).toBeNull();
  });

  it("reports what the page prints while a retry is pending", async () => {
    await handleConnectionFailure(new Error("boom"), jest.fn(), jest.fn());
    const state = getRetryState();
    expect(state.isRetrying).toBe(true);
    expect(state.attempts).toBe(1);
    expect(state.lastError).toBe("boom");
    // The *pending* attempt, which is the immediate one — not the delay the
    // attempt after it will use. The old reading recomputed from the counter
    // after it had been incremented, so the page consistently showed one step
    // too far ahead, and once the delay carries jitter it cannot be
    // recomputed at all.
    expect(state.nextAttemptInMs).toBe(0);
  });

  it("counts down against the attempt that is actually scheduled", async () => {
    await handleConnectionFailure(new Error("boom"), jest.fn(), jest.fn());
    await jest.runOnlyPendingTimersAsync();
    // The socket closed again, so a second attempt is armed. That one waits
    // ~5s, jittered by up to a quarter either way.
    await handleConnectionFailure(
      new Error("boom again"),
      jest.fn(),
      jest.fn(),
    );
    const { nextAttemptInMs } = getRetryState();
    expect(nextAttemptInMs).toBeGreaterThanOrEqual(3750);
    expect(nextAttemptInMs).toBeLessThanOrEqual(6250);
  });
});

describe("applyJitter", () => {
  it("spreads a delay by a quarter either way", () => {
    // Installations that lost the same upstream otherwise retry in unison,
    // which is what turns a brief outage into a sustained one.
    const samples = Array.from({ length: 200 }, () => applyJitter(10_000));
    expect(Math.min(...samples)).toBeGreaterThanOrEqual(7500);
    expect(Math.max(...samples)).toBeLessThanOrEqual(12_500);
    expect(new Set(samples).size).toBeGreaterThan(1);
  });

  it("leaves a deliberate zero alone", () => {
    // The immediate first attempt and `restartRequired` are decisions, not
    // values to scatter.
    expect(applyJitter(0)).toBe(0);
  });
});
