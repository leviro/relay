/**
 * Public API documentation.
 *
 * Mounted **before** `internalOnly` and outside `requireAuth` on purpose: these
 * pages are meant to be shareable with whoever is writing the integration, who
 * has no dashboard account. Nothing here reads a database or reflects a
 * request parameter — the responses are two files from this repository — so
 * there is no data to leak and nothing to authorize.
 *
 * The rendered page is cached in memory after the first request. The source is
 * a file that only changes on deploy, and re-reading plus re-rendering it for
 * every visitor would be work with no possible different answer.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import { createLogger } from "../lib/logger.js";
import { renderDocumentPage, renderMarkdown } from "../lib/markdownPage.js";

const logger = createLogger("docs");
const router = Router();

const DOCS_DIR = path.join(process.cwd(), "docs");
const API_DOC = path.join(DOCS_DIR, "API.md");
const POSTMAN = path.join(
  DOCS_DIR,
  "WhatsApp_Scheduler_API.postman_collection.json",
);

let cachedPage = null;

async function apiPage() {
  if (cachedPage) return cachedPage;
  const markdown = await fs.readFile(API_DOC, "utf8");
  cachedPage = renderDocumentPage(
    "WA Scheduler API Reference",
    renderMarkdown(markdown),
  );
  return cachedPage;
}

/** GET /docs/api — the reference, rendered */
router.get("/api", async (_req, res) => {
  try {
    const html = await apiPage();
    res.type("html").send(html);
  } catch (error) {
    logger.error({ err: error }, "Failed to render the API reference");
    res.status(500).type("text").send("The API reference is unavailable");
  }
});

/** GET /docs/api.md — the same document as markdown, for tooling */
router.get("/api.md", async (_req, res) => {
  try {
    res.type("text/markdown; charset=utf-8");
    res.send(await fs.readFile(API_DOC, "utf8"));
  } catch (error) {
    logger.error({ err: error }, "Failed to read the API reference");
    res.status(500).type("text").send("The API reference is unavailable");
  }
});

/** GET /docs/postman — the collection, as a download */
router.get("/postman", async (_req, res) => {
  try {
    const body = await fs.readFile(POSTMAN, "utf8");
    res.type("application/json");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="WhatsApp_Scheduler_API.postman_collection.json"',
    );
    res.send(body);
  } catch (error) {
    logger.error({ err: error }, "Failed to read the Postman collection");
    res.status(500).type("text").send("The collection is unavailable");
  }
});

export default router;
