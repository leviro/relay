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

/**
 * A Settings collection that behaves the way Mongoose does: the
 * `select: false` field is absent unless it was asked for by name.
 */
const storedSettings = {
  push: {
    fcm: {
      enabled: true,
      projectId: "wa-schedular",
      clientEmail: "sender@wa-schedular.iam.gserviceaccount.com",
      privateKeyEncrypted: "ciphertext",
    },
  },
};

function settingsQuery() {
  let selected = false;
  const query = {
    select(path) {
      if (path === "+push.fcm.privateKeyEncrypted") selected = true;
      return query;
    },
    async lean() {
      const { privateKeyEncrypted, ...rest } = storedSettings.push.fcm;
      return {
        push: {
          fcm: selected ? { ...rest, privateKeyEncrypted } : { ...rest },
        },
      };
    },
  };
  return query;
}

jest.unstable_mockModule("../src/models/Settings.js", () => ({
  Settings: { findOne: () => settingsQuery() },
  getSettings: async () => ({
    push: {
      fcm: { ...storedSettings.push.fcm, privateKeyEncrypted: undefined },
    },
  }),
}));

const { fcmLink, isPushConfigured } = await import(
  "../src/services/pushFcm.js"
);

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
      Settings: { findOne: () => settingsQuery() },
      getSettings: jest.fn(),
    }));

    const local = await import("../src/services/pushFcm.js");
    expect(local.fcmLink("/queue")).toBeNull();
  });
});

describe("reading the service-account key", () => {
  test("push counts as configured, because the key is asked for by name", async () => {
    // `privateKeyEncrypted` is `select: false`. Reading the settings document
    // without naming it leaves the field undefined, which made every send bail
    // out before it started — push was configured, said so, and had never
    // delivered a single message.
    await expect(isPushConfigured()).resolves.toBe(true);
  });
});
