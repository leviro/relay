import { jest } from "@jest/globals";
import multer from "multer";
import {
  describeUploadError,
  extensionFilter,
  handleUploadErrors,
  mimeTypeFilter,
} from "../src/lib/uploadErrors.js";

/**
 * A rejected upload used to reach the client as a bare 500 — the server knew
 * the file was a type it would not take and said nothing. These assertions pin
 * the two halves of the fix: the filters mark their own rejections, and the
 * wrapper turns them into a 400 that names the reason.
 */

function fakeRes() {
  const res = {
    statusCode: null,
    body: null,
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

/** A multer middleware stand-in that always fails with `error`. */
const failingWith = (error) => (_req, _res, next) => next(error);

describe("mimeTypeFilter", () => {
  test("accepts a listed type", () => {
    const cb = jest.fn();
    mimeTypeFilter(["image/png"])({}, { mimetype: "image/png" }, cb);
    expect(cb).toHaveBeenCalledWith(null, true);
  });

  test("names the rejected type", () => {
    const cb = jest.fn();
    mimeTypeFilter(["image/png"])(
      {},
      { mimetype: "application/zip", originalname: "logs.zip" },
      cb,
    );
    const [error, accepted] = cb.mock.calls[0];
    expect(accepted).toBe(false);
    expect(error.message).toContain("application/zip");
    expect(describeUploadError(error)).toContain("application/zip");
  });

  test("falls back to the configured allowlist, which includes documents", () => {
    // The whole point of the config change: WhatsApp and Telegram both take an
    // arbitrary file as a document, so a .docx must not be refused.
    const cb = jest.fn();
    mimeTypeFilter()(
      {},
      {
        mimetype:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        originalname: "brief.docx",
      },
      cb,
    );
    expect(cb).toHaveBeenCalledWith(null, true);
  });
});

describe("extensionFilter", () => {
  test("matches on the extension, whatever mime type the browser claims", () => {
    // Windows with Excel installed sends `application/vnd.ms-excel` for a plain
    // .csv, so the contacts import cannot filter by mime type.
    const cb = jest.fn();
    extensionFilter([".csv", ".xlsx"])(
      {},
      { originalname: "Contacts.CSV", mimetype: "application/vnd.ms-excel" },
      cb,
    );
    expect(cb).toHaveBeenCalledWith(null, true);
  });

  test("lists what it would have taken", () => {
    const cb = jest.fn();
    extensionFilter([".csv"])({}, { originalname: "notes.txt" }, cb);
    expect(cb.mock.calls[0][0].message).toMatch(/\.csv/);
  });
});

describe("describeUploadError", () => {
  test("explains the size limit in megabytes", () => {
    const error = new multer.MulterError("LIMIT_FILE_SIZE", "media");
    expect(describeUploadError(error, 50 * 1024 * 1024)).toMatch(/50 MB/);
  });

  test("explains the other multer codes", () => {
    expect(
      describeUploadError(new multer.MulterError("LIMIT_FILE_COUNT")),
    ).toMatch(/Too many files/i);
    expect(
      describeUploadError(new multer.MulterError("LIMIT_UNEXPECTED_FILE", "x")),
    ).toMatch(/\(x\)/);
  });

  test("leaves an unrelated error alone", () => {
    // A full disk inside the storage engine is a 500 and belongs in the logs;
    // reporting it as a validation problem would hide a real outage.
    expect(describeUploadError(new Error("ENOSPC: no space left"))).toBeNull();
  });
});

describe("handleUploadErrors", () => {
  test("answers 400 with the reason instead of falling through to the 500", () => {
    const cb = jest.fn();
    mimeTypeFilter(["image/png"])({}, { mimetype: "application/zip" }, cb);
    const rejection = cb.mock.calls[0][0];

    const res = fakeRes();
    const next = jest.fn();
    handleUploadErrors(failingWith(rejection))({}, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(400);
    expect(res.body.validationErrors[0]).toContain("application/zip");
  });

  test("uses the v1 envelope when the request is speaking it", () => {
    const cb = jest.fn();
    mimeTypeFilter(["image/png"])({}, { mimetype: "application/zip" }, cb);

    const res = fakeRes();
    res.apiError = jest.fn();
    handleUploadErrors(failingWith(cb.mock.calls[0][0]))({}, res, jest.fn());

    expect(res.apiError).toHaveBeenCalledWith(
      "VALIDATION_ERROR",
      expect.stringContaining("application/zip"),
      400,
    );
  });

  test("passes a non-upload error on to the error handler", () => {
    const boom = new Error("ENOSPC: no space left");
    const res = fakeRes();
    const next = jest.fn();
    handleUploadErrors(failingWith(boom))({}, res, next);

    expect(next).toHaveBeenCalledWith(boom);
    expect(res.statusCode).toBeNull();
  });

  test("continues to the handler when nothing went wrong", async () => {
    // The success path is async now — it reads what multer wrote before
    // letting the request through — so the assertion has to wait for it.
    const reached = await new Promise((resolve) => {
      handleUploadErrors((_req, _res, done) => done())({}, fakeRes(), () =>
        resolve(true),
      );
    });
    expect(reached).toBe(true);
  });
});
