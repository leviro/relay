/**
 * A 500's message is whatever the driver said, and controllers pass
 * `err.message` straight through — so the sanitizing has to happen here, in
 * the one place every error response goes through.
 */

import { sendError } from "../src/lib/responseHelpers.js";

function fakeRes() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe("error responses in production", () => {
  const original = process.env.NODE_ENV;
  beforeAll(() => {
    process.env.NODE_ENV = "production";
  });
  afterAll(() => {
    process.env.NODE_ENV = original;
  });

  test("a duplicate-key error becomes a 409 without naming the index", () => {
    const res = fakeRes();
    sendError(
      res,
      new Error(
        'E11000 duplicate key error collection: wa-scheduler.templates index: name_1 dup key: { name: "x" }',
      ),
      500,
    );
    expect(res.statusCode).toBe(409);
    expect(res.body.error).toBe("That already exists");
    expect(JSON.stringify(res.body)).not.toContain("wa-scheduler.templates");
  });

  test("a cast error becomes a 400 without naming the model", () => {
    const res = fakeRes();
    sendError(
      res,
      new Error(
        'Cast to ObjectId failed for value "nope" (type string) at path "_id" for model "Campaign"',
      ),
      500,
    );
    expect(res.statusCode).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain("Campaign");
  });

  test("a stack trace never reaches the client", () => {
    const res = fakeRes();
    sendError(
      res,
      new Error("boom\n    at handler (/home/user/app/src/x.js:12:9)"),
      500,
    );
    expect(res.body.error).toBe("An unexpected error occurred");
    expect(JSON.stringify(res.body)).not.toContain("/home/user");
  });

  test("a connection error does not reveal the dependency", () => {
    const res = fakeRes();
    sendError(res, new Error("connect ECONNREFUSED 127.0.0.1:27017"), 500);
    expect(res.body.error).toBe("An unexpected error occurred");
  });

  test("deliberate copy is left exactly as written", () => {
    const res = fakeRes();
    sendError(res, "Campaign name is required", 400);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe("Campaign name is required");
  });

  test("details are withheld", () => {
    const res = fakeRes();
    sendError(res, "Nope", 400, { internal: "detail" });
    expect(res.body).not.toHaveProperty("details");
  });
});

describe("error responses outside production", () => {
  test("the driver's own words survive, so a 500 is debuggable", () => {
    const res = fakeRes();
    sendError(res, new Error("E11000 duplicate key error"), 500);
    expect(res.statusCode).toBe(500);
    expect(res.body.error).toContain("E11000");
  });
});
