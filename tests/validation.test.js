/**
 * Validation Tests
 */

import { jest } from "@jest/globals";
import { z } from "zod";
import {
  sanitizeHtml,
  schemas,
  validateBody,
  validateQuery,
} from "../src/middleware/validation.js";

describe("Validation Schemas", () => {
  describe("login schema", () => {
    it("should validate correct login data", () => {
      const data = { username: "admin", password: "password123" };
      const result = schemas.login.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("should reject empty username", () => {
      const data = { username: "", password: "password123" };
      const result = schemas.login.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("should reject empty password", () => {
      const data = { username: "admin", password: "" };
      const result = schemas.login.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("should reject missing fields", () => {
      const data = { username: "admin" };
      const result = schemas.login.safeParse(data);
      expect(result.success).toBe(false);
    });
  });

  describe("sendMessage schema", () => {
    it("should validate text message", () => {
      const data = { jid: "1234567890", type: "text", text: "Hello" };
      const result = schemas.sendMessage.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("should validate image message", () => {
      const data = {
        jid: "1234567890",
        type: "image",
        media: "http://example.com/image.jpg",
      };
      const result = schemas.sendMessage.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("should reject text message without text", () => {
      const data = { jid: "1234567890", type: "text" };
      const result = schemas.sendMessage.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("should reject image message without media", () => {
      const data = { jid: "1234567890", type: "image" };
      const result = schemas.sendMessage.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("should reject invalid message type", () => {
      const data = { jid: "1234567890", type: "invalid", text: "Hello" };
      const result = schemas.sendMessage.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("should validate scheduled message", () => {
      const data = {
        jid: "1234567890",
        type: "text",
        text: "Hello",
        schedule_at: "2024-12-25T10:00:00Z",
      };
      const result = schemas.sendMessage.safeParse(data);
      expect(result.success).toBe(true);
    });
  });

  describe("changePassword schema", () => {
    it("should validate correct password change", () => {
      const data = { currentPassword: "old123", newPassword: "newpassword" };
      const result = schemas.changePassword.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("should reject short new password", () => {
      const data = { currentPassword: "old123", newPassword: "short" };
      const result = schemas.changePassword.safeParse(data);
      expect(result.success).toBe(false);
    });
  });
});

describe("sanitizeHtml", () => {
  it("should escape HTML tags", () => {
    expect(sanitizeHtml('<script>alert("xss")</script>')).toBe(
      "&lt;script&gt;alert(&quot;xss&quot;)&lt;&#x2F;script&gt;",
    );
  });

  it("should escape ampersands", () => {
    expect(sanitizeHtml("foo & bar")).toBe("foo &amp; bar");
  });

  it("should escape quotes", () => {
    expect(sanitizeHtml('say "hello"')).toBe("say &quot;hello&quot;");
  });

  it("should escape single quotes", () => {
    expect(sanitizeHtml("it's fine")).toBe("it&#x27;s fine");
  });

  it("should handle non-string input", () => {
    expect(sanitizeHtml(123)).toBe(123);
    expect(sanitizeHtml(null)).toBe(null);
  });
});

describe("validation middleware compatibility", () => {
  it("returns Zod 4 issues for an invalid body", () => {
    const json = jest.fn();
    const response = { status: jest.fn(() => ({ json })) };

    validateBody(schemas.login)({ body: {} }, response, jest.fn());

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        details: expect.arrayContaining([
          expect.objectContaining({ field: "username" }),
        ]),
      }),
    );
  });

  it("overrides the Express 5 query getter with parsed values", () => {
    const requestPrototype = {};
    Object.defineProperty(requestPrototype, "query", {
      configurable: true,
      get: () => ({ page: "2" }),
    });
    const request = Object.create(requestPrototype);
    const next = jest.fn();

    validateQuery(z.object({ page: z.coerce.number().int() }))(
      request,
      {},
      next,
    );

    expect(request.query).toEqual({ page: 2 });
    expect(next).toHaveBeenCalledTimes(1);
  });
});
