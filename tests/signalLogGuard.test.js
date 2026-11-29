import { redactSignalArg } from "../src/lib/signalLogGuard.js";

const session = () => ({
  _chains: {
    abc: { chainKey: { key: Buffer.from("chain-secret") }, chainType: 1 },
  },
  currentRatchet: {
    ephemeralKeyPair: {
      pubKey: Buffer.from("pub"),
      privKey: Buffer.from("PRIVATE-SECRET"),
    },
    rootKey: Buffer.from("ROOT-SECRET"),
  },
  indexInfo: {
    created: 1000,
    used: 2000,
    closed: -1,
    baseKey: Buffer.from("base"),
  },
});

describe("signalLogGuard", () => {
  it("replaces a libsignal session with a summary without key material", () => {
    const out = redactSignalArg(session());
    expect(typeof out).toBe("string");
    expect(out).toMatch(/chains=1 created=1000 used=2000 closed=-1/);
    expect(out).not.toMatch(/SECRET|privKey|rootKey/);
  });

  it("passes strings, numbers, errors and benign objects through unchanged", () => {
    const err = new Error("boom");
    const benign = { status: 500 };
    expect(redactSignalArg("hello")).toBe("hello");
    expect(redactSignalArg(42)).toBe(42);
    expect(redactSignalArg(err)).toBe(err);
    expect(redactSignalArg(benign)).toBe(benign);
  });

  it("does not hang on circular structures", () => {
    const a = { name: "a" };
    a.self = a;
    expect(redactSignalArg(a)).toBe(a);
  });
});
