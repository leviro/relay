import { jest } from "@jest/globals";

/**
 * The field that silently stopped every push.
 *
 * `webpush.fcm_options.link` was being handed the notification's own link —
 * `/queue`, or `/` — and FCM rejects that field unless it is an absolute
 * **https** URL. Every message came back 400, into a log line nobody had
 * reason to read, so push looked configured (tokens registered, no errors on
 * screen) and nothing ever arrived.
 */

jest.unstable_mockModule("../src/lib/config.js", () => ({
  config: { appBaseUrl: "https://scheduler.example.com" },
}));
jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));
jest.unstable_mockModule("../src/lib/secretCrypto.js", () => ({
  decryptSecret: jest.fn(),
}));
jest.unstable_mockModule("../src/models/PushToken.js", () => ({
  PushToken: {},
}));
jest.unstable_mockModule("../src/models/Settings.js", () => ({
  getSettings: jest.fn(),
}));

const { fcmLink } = await import("../src/services/pushFcm.js");

describe("the link FCM will accept", () => {
  test("a relative link becomes an absolute one on the app's own origin", () => {
    expect(fcmLink("/queue")).toBe("https://scheduler.example.com/queue");
  });

  test("no link at all still resolves to the dashboard", () => {
    expect(fcmLink("")).toBe("https://scheduler.example.com/");
    expect(fcmLink(undefined)).toBe("https://scheduler.example.com/");
  });

  test("an absolute link is kept", () => {
    expect(fcmLink("https://elsewhere.example/x")).toBe(
      "https://elsewhere.example/x",
    );
  });
});

describe("when there is no valid link to send", () => {
  test("a non-https origin yields null rather than a rejected message", async () => {
    // `http://localhost:3000` is a perfectly good app URL in development and
    // an invalid `fcm_options.link`; the field is omitted rather than sent,
    // and the service worker still routes the click from `data.link`.
    jest.resetModules();
    jest.unstable_mockModule("../src/lib/config.js", () => ({
      config: { appBaseUrl: "http://localhost:3000" },
    }));
    jest.unstable_mockModule("../src/lib/logger.js", () => ({
      createLogger: () => ({
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      }),
    }));
    jest.unstable_mockModule("../src/lib/secretCrypto.js", () => ({
      decryptSecret: jest.fn(),
    }));
    jest.unstable_mockModule("../src/models/PushToken.js", () => ({
      PushToken: {},
    }));
    jest.unstable_mockModule("../src/models/Settings.js", () => ({
      getSettings: jest.fn(),
    }));

    const local = await import("../src/services/pushFcm.js");
    expect(local.fcmLink("/queue")).toBeNull();
  });
});
