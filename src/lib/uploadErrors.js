/**
 * Turning a rejected upload into an answer the operator can act on.
 *
 * Multer reports both of its refusals — an unacceptable mime type from
 * `fileFilter`, and `LIMIT_FILE_SIZE` from `limits` — by calling `next(err)`.
 * Mounted bare, that lands in the generic Express error handler and the client
 * gets a 500 with no reason, which is exactly what "Unhandled error on
 * POST /api/gallery" was: the server knew the file was a `.zip` it would not
 * accept, and said nothing about it.
 *
 * These are 400s. The request was well-formed HTTP carrying a file the server
 * declines, and the operator can fix it by picking a different file — so the
 * response names the type or the size limit instead of hiding it.
 */

import multer from "multer";
import { ApiErrorCodes } from "../middleware/apiResponse.js";
import { config } from "./config.js";
import { cleanupFiles } from "./fileCleanup.js";
import { verifyFileContent } from "./fileSignature.js";
import { sendValidationError } from "./responseHelpers.js";

/** Marks an error raised by our own `fileFilter` so the wrapper can trust it. */
const REJECTED = Symbol.for("wa.upload.rejected");

/**
 * A `fileFilter` that accepts only the given mime types.
 *
 * The rejection carries the offending type on the error, so the wrapper can
 * name it without parsing a message string.
 *
 * @param {string[]} [allowed] defaults to the configured allowlist
 * @returns {(req: object, file: object, cb: Function) => void}
 */
export function mimeTypeFilter(allowed) {
  return (_req, file, cb) => {
    const list = allowed ?? config.upload.allowedMimeTypes;
    if (list.includes(file.mimetype)) {
      cb(null, true);
      return;
    }
    const error = new Error(`Unsupported file type: ${file.mimetype}`);
    error[REJECTED] = true;
    error.mimetype = file.mimetype;
    error.filename = file.originalname;
    cb(error, false);
  };
}

/**
 * A `fileFilter` that accepts only the given file extensions.
 *
 * Extension rather than mime type because browsers disagree about what a CSV
 * is — Excel-installed Windows sends `application/vnd.ms-excel` for a `.csv`,
 * so filtering that upload by mime type rejects the exact file it wants.
 *
 * @param {string[]} extensions lowercase, with the dot (`[".csv", ".xlsx"]`)
 * @returns {(req: object, file: object, cb: Function) => void}
 */
export function extensionFilter(extensions) {
  return (_req, file, cb) => {
    const name = String(file.originalname ?? "");
    const dot = name.lastIndexOf(".");
    const ext = dot === -1 ? "" : name.slice(dot).toLowerCase();
    if (extensions.includes(ext)) {
      cb(null, true);
      return;
    }
    const error = new Error(
      `Unsupported file type: ${ext || name}. Allowed: ${extensions.join(", ")}`,
    );
    error[REJECTED] = true;
    error.filename = name;
    cb(error, false);
  };
}

/**
 * The client-facing message for an upload failure, or `null` when the error is
 * not one of multer's and should keep travelling to the error handler.
 *
 * A genuine bug inside a storage engine (a full disk, a permission error) must
 * not be reported as a validation problem — it is a 500 and belongs in the
 * logs, so only the codes multer defines and our own filter's rejection are
 * translated here.
 *
 * @param {unknown} error
 * @param {number} [maxBytes]
 * @returns {string|null}
 */
export function describeUploadError(
  error,
  maxBytes = config.upload.maxFileSize,
) {
  if (error?.[REJECTED]) return error.message;
  if (!(error instanceof multer.MulterError)) return null;

  const where = error.field ? ` (${error.field})` : "";
  switch (error.code) {
    case "LIMIT_FILE_SIZE":
      return `That file is larger than the ${Math.round(maxBytes / (1024 * 1024))} MB upload limit`;
    case "LIMIT_FILE_COUNT":
      return "Too many files in one upload";
    case "LIMIT_UNEXPECTED_FILE":
      return `Unexpected file field${where}`;
    case "LIMIT_PART_COUNT":
      return "Too many parts in one upload";
    case "LIMIT_FIELD_KEY":
    case "LIMIT_FIELD_VALUE":
    case "LIMIT_FIELD_COUNT":
      return "The form data attached to this upload is too large";
    default:
      return error.message;
  }
}

/**
 * Every file this request saved, however the mount collected them.
 *
 * @param {object} req
 * @returns {object[]}
 */
function savedFiles(req) {
  return [
    ...(Array.isArray(req.files)
      ? req.files
      : Object.values(req.files ?? {}).flat()),
    ...(req.file ? [req.file] : []),
  ].filter(Boolean);
}

/**
 * Delete whatever multer had already written before it gave up.
 *
 * @param {object} req
 */
function discardSavedFiles(req) {
  cleanupFiles(
    savedFiles(req)
      .map((file) => file?.path)
      .filter(Boolean),
  );
}

/**
 * Check what each saved file really contains.
 *
 * Runs after multer, because a signature check needs the bytes and multer is
 * what puts them somewhere readable. A single bad file fails the whole
 * request: a partially-accepted batch is worse than a refused one, and the
 * caller has to re-send either way.
 *
 * The resolved type is written back onto the file, so whatever stores it —
 * the gallery record, the queued job — records what the bytes are rather than
 * what the request claimed.
 *
 * @param {object} req
 * @param {string[]} allowed
 * @returns {Promise<string|null>} the refusal message, or null when all pass
 */
async function verifySavedFiles(req, allowed) {
  for (const file of savedFiles(req)) {
    if (!file.path) continue;
    const verdict = await verifyFileContent(file, allowed);
    if (!verdict.ok) return verdict.reason;
    file.mimetype = verdict.type;
  }
  return null;
}

/**
 * Wrap a multer middleware so its refusals answer with a 400 that says why,
 * and so what it saved is checked against its own bytes.
 *
 * Used at the mount point rather than inside each controller, because multer
 * fails *before* the controller runs — there is nothing for the handler to
 * catch — and because being the one wrapper every upload route already goes
 * through makes it the place a new mount inherits the checks rather than
 * having to remember them.
 *
 * `verifyContent` defaults to **on**, so the safe behaviour is the one you get
 * by not thinking about it. The spreadsheet imports turn it off: their
 * allowlist is by extension because Windows sends `application/vnd.ms-excel`
 * for a plain `.csv`, and a CSV has no signature to check anyway — the parser
 * they feed rejects anything that is not a spreadsheet, with a better message
 * than a byte check could give.
 *
 * @param {Function} middleware e.g. `upload.array("media", 20)`
 * @param {{maxBytes?: number, verifyContent?: boolean, allowedMimeTypes?: string[]}} [options]
 * @returns {(req: object, res: object, next: Function) => void}
 */
export function handleUploadErrors(middleware, options = {}) {
  const {
    verifyContent = true,
    allowedMimeTypes = config.upload.allowedMimeTypes,
  } = options;

  /**
   * @param {object} req
   * @param {object} res
   * @param {string} message
   */
  const refuse = (req, res, message) => {
    // A batch is aborted at the first rejected file, so the ones multer
    // already wrote to disk have no request left to claim them. Deleting
    // them here keeps a repeatedly-retried upload from filling `uploads/`
    // with files nothing will ever reference.
    discardSavedFiles(req);
    // `/api/v1` answers in its own envelope; the dashboard routes use the
    // shared helper. Both mount uploads, so this picks whichever the request
    // is already speaking rather than forcing one shape onto the other.
    if (typeof res.apiError === "function") {
      res.apiError(ApiErrorCodes.VALIDATION_ERROR, message, 400);
      return;
    }
    sendValidationError(res, message);
  };

  return (req, res, next) => {
    middleware(req, res, (error) => {
      if (error) {
        const message = describeUploadError(error, options.maxBytes);
        if (message === null) {
          next(error);
          return;
        }
        refuse(req, res, message);
        return;
      }

      if (!verifyContent) {
        next();
        return;
      }

      verifySavedFiles(req, allowedMimeTypes)
        .then((message) => {
          if (message === null) {
            next();
            return;
          }
          refuse(req, res, message);
        })
        .catch(next);
    });
  };
}
