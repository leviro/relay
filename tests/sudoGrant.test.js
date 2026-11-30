import jwt from "jsonwebtoken";
import { config } from "../src/lib/config.js";
import {
  grantSudo,
  hasSudo,
  revokeSudo,
  SUDO_COOKIE_NAME,
  SUDO_ISSUER,
} from "../src/lib/sudoGrant.js";

/**
 * The sudo grant is a short-lived signed cookie, so its verification has to
 * pin the issuer and the algorithm — the same rule `services/auth.js` applies
 * to the dashboard token. A token that verifies on signature alone would
 * accept one minted by any other issuer holding the same secret, or one whose
 * header claims a weaker algorithm.
 */

/** A response double that records the cookie the grant sets and clears. */
function makeRes() {
  const res = {
    setCookie: null,
    clearedCookie: null,
    cookie(name, value, options) {
      res.setCookie = { name, value, options };
    },
    clearCookie(name, options) {
      res.clearedCookie = { name, options };
    },
  };
  return res;
}

function requestWithGrant(token, userId = "user-1", sv = 0) {
  return {
    cookies: { [SUDO_COOKIE_NAME]: token },
    user: { userId, sv },
  };
}

function grantToken(userId = "user-1", sv = 0) {
  const res = makeRes();
  grantSudo(res, userId, sv);
  return { token: res.setCookie.value, options: res.setCookie.options };
}

describe("grantSudo", () => {
  test("mints an HS256 token carrying the leviro-relay issuer", () => {
    const { token, options } = grantToken();

    const decoded = jwt.decode(token, { complete: true });
    expect(decoded.header.alg).toBe("HS256");
    expect(decoded.payload.iss).toBe(SUDO_ISSUER);
    expect(decoded.payload.iss).toBe("leviro-relay");
    expect(decoded.payload.scope).toBe("sudo");
    expect(options).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: "strict",
      path: "/",
    });
  });

  test("hasSudo accepts the grant for the user and session version it names", () => {
    const { token } = grantToken("user-1", 3);

    expect(hasSudo(requestWithGrant(token, "user-1", 3))).toBe(true);
  });

  test("hasSudo rejects the grant for another user or session version", () => {
    const { token } = grantToken("user-1", 3);

    expect(hasSudo(requestWithGrant(token, "user-2", 3))).toBe(false);
    expect(hasSudo(requestWithGrant(token, "user-1", 4))).toBe(false);
  });

  test("hasSudo rejects a token with no issuer", () => {
    const token = jwt.sign(
      { sub: "user-1", scope: "sudo", sv: 0 },
      config.jwtSecret,
      { expiresIn: "1h", algorithm: "HS256" },
    );

    expect(hasSudo(requestWithGrant(token))).toBe(false);
  });

  test("hasSudo rejects a token from another issuer", () => {
    const token = jwt.sign(
      { sub: "user-1", scope: "sudo", sv: 0 },
      config.jwtSecret,
      { expiresIn: "1h", issuer: "another-app", algorithm: "HS256" },
    );

    expect(hasSudo(requestWithGrant(token))).toBe(false);
  });

  test("hasSudo rejects a token signed with a different algorithm", () => {
    const token = jwt.sign(
      { sub: "user-1", scope: "sudo", sv: 0 },
      config.jwtSecret,
      { expiresIn: "1h", issuer: SUDO_ISSUER, algorithm: "HS384" },
    );

    expect(hasSudo(requestWithGrant(token))).toBe(false);
  });

  test("hasSudo rejects an unsigned alg=none token", () => {
    const encode = (value) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const token = [
      encode({ alg: "none", typ: "JWT" }),
      encode({ sub: "user-1", scope: "sudo", sv: 0, iss: SUDO_ISSUER }),
      "",
    ].join(".");

    expect(hasSudo(requestWithGrant(token))).toBe(false);
  });

  test("hasSudo rejects an expired grant", () => {
    const token = jwt.sign(
      { sub: "user-1", scope: "sudo", sv: 0 },
      config.jwtSecret,
      { expiresIn: "-1s", issuer: SUDO_ISSUER, algorithm: "HS256" },
    );

    expect(hasSudo(requestWithGrant(token))).toBe(false);
  });

  test("hasSudo rejects a missing or malformed cookie", () => {
    expect(hasSudo({ cookies: {}, user: { userId: "user-1", sv: 0 } })).toBe(
      false,
    );
    expect(hasSudo(requestWithGrant("not-a-token"))).toBe(false);
  });
});

describe("revokeSudo", () => {
  test("clears the cookie with the same options it was set with", () => {
    const { options: setOptions } = grantToken();
    const res = makeRes();
    revokeSudo(res);

    expect(res.clearedCookie.name).toBe(SUDO_COOKIE_NAME);
    expect(res.clearedCookie.options).toEqual(setOptions);
    expect(res.clearedCookie.options).toMatchObject({
      path: "/",
      httpOnly: true,
      sameSite: "strict",
    });
  });
});
