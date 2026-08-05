# Scraping & Browser Automation

Puppeteer, Playwright, Crawlee, and plain HTTP scraping. Two failure axes: **resource management** (browsers leak, hard) and **resilience** (selectors, networks, and sites all change).

## Contents
- [Legal and ethical boundary](#legal-and-ethical-boundary)
- [Pick the lightest tool](#pick-the-lightest-tool)
- [Browser lifecycle and pooling](#browser-lifecycle-and-pooling)
- [Concurrency](#concurrency)
- [Selector resilience](#selector-resilience)
- [Waiting](#waiting)
- [Retries and error classification](#retries-and-error-classification)
- [Checkpointing and resume](#checkpointing-and-resume)
- [Deduplication](#deduplication)
- [Sessions, cookies, proxies](#sessions-cookies-proxies)
- [Output validation](#output-validation)
- [Politeness](#politeness)
- [Deployment notes](#deployment-notes)

---

## Legal and ethical boundary

**[MUST]** These are not optional constraints on the code:

- Respect `robots.txt` and the site's Terms of Service. Crawlee can check robots for you; plain scripts must do it explicitly.
- **Do not build or assist with bypassing authentication, paywalls, rate limits, CAPTCHAs, or anti-bot protections.** If a site is actively blocking automated access, that is the answer, not an obstacle. This applies regardless of how the request is framed.
- Don't scrape personal data without a lawful basis. Public visibility is not consent, and GDPR/Egyptian PDPL both apply to scraped personal data.
- Prefer an official API, an RSS feed, a data export, or a partnership. It's more stable, faster, and doesn't break next month.
- Identify yourself in the User-Agent with a contact, for anything running at scale against a site you don't own.

## Pick the lightest tool

**[SHOULD]** In order of cost — use the first one that works:

1. **The site's own JSON API.** Open devtools, watch the network tab. Most "impossible to scrape" React sites are fetching clean JSON from an endpoint you can call directly. This is 100x cheaper than a browser and far more stable than parsing HTML.
2. **HTTP + HTML parser** (`undici`/`fetch` + `cheerio`). Works for server-rendered pages.
3. **Headless browser** (Playwright preferred over Puppeteer for new work — better waiting primitives, better multi-browser support, better tracing). Only when JS execution is genuinely required.

**[AVOID]** Launching Chromium to fetch a page that returns complete HTML. It's ~300MB of RAM and seconds of startup per page for nothing. Every generated scraper reaches for Puppeteer first; check for an API before writing a single line.

**[CONTEXTUAL]** Crawlee is worth it once you need queueing, retries, proxy rotation, session pools, and storage — it packages all of the below. For a 50-page one-off, it's overhead.

## Browser lifecycle and pooling

**[MUST]** Launch **one browser**, create a **context/page per task**, close the page in a `finally`. The two failure modes:

```js
// Leak — a browser per URL. 100 URLs = 100 Chromium processes, then OOM.
for (const url of urls) {
  const browser = await chromium.launch();
  ...
}

// Leak — pages never closed. Memory climbs until the process dies.
const page = await browser.newPage();
await page.goto(url);   // if this throws, the page is never closed
```

```js
// Correct shape
const browser = await chromium.launch();
try {
  for (const url of urls) {
    const context = await browser.newContext();   // isolated cookies/storage
    const page = await context.newPage();
    try { await scrape(page, url); }
    finally { await context.close(); }            // closes its pages too
  }
} finally { await browser.close(); }
```

- **[SHOULD]** Use a fresh **context** (not just a page) per site/session when isolation matters — contexts are cheap; browsers are not.
- **[SHOULD]** Recycle the browser every N pages. Chromium accumulates memory regardless of how carefully you close pages, and a long-running scraper will drift upward for hours before dying at 3am.
- **[MUST]** Close on shutdown: `SIGTERM` handler that closes the browser, or you leave orphaned `chrome_crashpad` processes accumulating on the server across deploys. Check with `ps aux | grep chrom` after a few restarts.
- **[SHOULD]** Block unnecessary resources — images, fonts, media, analytics — via route interception. Usually a 3–5x throughput improvement and a large bandwidth saving:

```js
await context.route('**/*', (route) => {
  const type = route.request().resourceType();
  return ['image', 'font', 'media', 'stylesheet'].includes(type) ? route.abort() : route.continue();
});
```

Careful: blocking stylesheets breaks layout-dependent scraping and any visibility check.

## Concurrency

**[MUST]** Bounded, always. `await Promise.all(urls.map(scrape))` over 5,000 URLs opens 5,000 pages, exhausts memory, and hammers the target hard enough to look like an attack.

- `p-limit`, a BullMQ queue, or Crawlee's `maxConcurrency`. Start at 2–5 and raise while watching memory and error rate.
- **Each browser page is roughly 50–100MB.** Concurrency is bounded by RAM long before it's bounded by CPU. On a 2GB VPS, that's ~5–10 pages maximum, less with a Node heap on top.
- Concurrency against a single origin should be lower than concurrency overall. Politeness is per-host.
- **[MUST]** Set `--max-old-space-size` appropriately and monitor RSS. A scraper is the workload most likely to OOM a small server.

## Selector resilience

**[MUST]** Selectors are the thing that breaks. Assume every one of them will fail eventually and design for it.

- Prefer stable hooks in order: `data-*` test attributes → semantic roles / accessible names (`getByRole('link', { name: ... })`) → text content → structural CSS. Deep structural selectors (`div > div:nth-child(3) > span.css-1x2y3z`) break on the next deploy, and generated class names from CSS-in-JS are guaranteed to change.
- **[MUST]** Never let a missing selector silently produce `null` that flows into your database as a valid record. Distinguish "field is genuinely absent" from "selector broke":

```js
const price = await page.locator('[data-price]').first().textContent().catch(() => null);
if (price === null) throw new SelectorBrokenError('price', url);   // alert, don't save
```

A scraper that quietly writes 10,000 rows of `null` for a week is worse than one that crashes on day one.

- **[SHOULD]** Fallback chains (`try selector A, then B, then C`) with a log when a fallback fires — that's your early warning that the site changed.
- **[SHOULD]** Validate the *page* before extracting: confirm you're on the expected page type, not a login wall, a 404, a cookie consent interstitial, or a "we detected unusual traffic" page. Blindly extracting from an error page produces plausible-looking garbage.
- Keep selectors in one config object per site, not scattered inline. When the site changes you edit one place.

## Waiting

**[AVOID]** `waitForTimeout(3000)` / `sleep()`. It's simultaneously too slow (usually) and too short (sometimes), and it's the reason scrapers are flaky.

**[SHOULD]** Wait for a condition:
- `page.waitForSelector(sel, { state: 'visible' })`
- `page.waitForResponse(r => r.url().includes('/api/products'))` — often the best one, since you can then read the JSON directly and skip DOM parsing entirely
- `page.waitForLoadState('networkidle')` — convenient, but unreliable on pages with polling or persistent connections; it will simply never fire
- Playwright's locators auto-wait; using them removes most explicit waits

**[MUST]** Set a `timeout` on every navigation and wait, and set `page.setDefaultTimeout()` once. A default of "wait forever" turns one bad page into a hung job that holds a browser context until the process dies.

## Retries and error classification

**[MUST]** Not all failures are equal, and retrying the wrong ones wastes hours:

| Failure | Retry? |
|---|---|
| Network error, timeout, 502/503 | Yes, exponential backoff |
| 429 | Yes — but honor `Retry-After` and reduce concurrency |
| 403 / bot-detection page | **No.** Retrying makes it worse and is a signal to stop, not to push harder |
| 404 | No. Mark the URL dead. |
| Selector broke | No — retrying re-runs the same broken extraction. Alert a human. |
| Parse/validation failure | No. Save the raw HTML for debugging and move on. |

- Cap total retries per URL and per run, so one bad host can't consume the whole budget.
- **[SHOULD]** On failure, save the page HTML and a screenshot to disk/storage. Debugging "why did this fail last night" without artifacts is guesswork.

## Checkpointing and resume

**[MUST]** Any scrape that takes more than a few minutes must be resumable. A crash at 90% that restarts from zero is how a 6-hour job never finishes.

- Persist a **request queue** with per-URL state (`pending` / `in-progress` / `done` / `failed`) in Mongo, SQLite, or Crawlee's request queue. Not an in-memory array.
- Write results **incrementally** as you go, not in one batch at the end. A single write at the end means a crash loses everything.
- Reset `in-progress` items older than a threshold back to `pending` on startup — those are from the crash.
- **[SHOULD]** Record a run id, start time, counts, and the reason each URL failed. You'll want to diff runs.
- Make the whole job idempotent so re-running is safe (see the upsert pattern below).

## Deduplication

- **[SHOULD]** Normalize URLs before deduping: strip tracking params (`utm_*`, `fbclid`, `gclid`), resolve relative URLs, normalize trailing slashes, lowercase the host, drop the fragment. Without this the same page enters the queue eight times.
- A `Set` works for a single run; **persist** the seen-set for anything that resumes or runs repeatedly.
- **[MUST]** Upsert results by a stable natural key (the site's item id, or a hash of the canonical URL), not `insert`. Re-running should update, not duplicate:

```js
await Item.updateOne({ sourceId }, { $set: { ...data, scrapedAt: new Date() } }, { upsert: true });
```

- Content-level dedup (same product listed twice under different URLs) needs a content hash of the meaningful fields, not the whole HTML.
- **[SHOULD]** Track `firstSeen` / `lastSeen` per item so you can detect delisted items rather than only ever adding.

## Sessions, cookies, proxies

- **[SHOULD]** Persist cookies/storage state (`context.storageState()`) so you don't re-establish a session on every run — faster and lighter on the target.
- **[SHOULD]** Session and proxy must stay paired. Rotating the proxy mid-session while keeping the cookies is an obvious mismatch and gets the session flagged. One session = one IP for its lifetime.
- **[MUST]** Credentials and proxy strings are secrets: environment variables, never in the repo, never in logs.
- **[MUST]** Do not use scraping to access anything behind a login you aren't authorized to use, and do not automate account creation.
- Proxy choice is a cost/ethics decision, not just a technical one — residential proxy networks frequently source their IPs from users who don't understand what they consented to. Prefer datacenter proxies or an official API.
- Set a realistic, honest User-Agent. Don't build fingerprint-spoofing to defeat detection.

## Output validation

**[MUST]** Validate every scraped record against a schema before it touches the database. Scraped data is untrusted input in the strongest sense — it's HTML from a machine you don't control, shaped by a site that changed at 2am.

```js
const ItemSchema = z.object({
  sourceId: z.string().min(1),
  title: z.string().min(1).max(500),
  priceMinor: z.number().int().nonnegative(),
  currency: z.enum(['EGP', 'USD', 'SAR']),
  url: z.string().url(),
});
```

- **Numbers need parsing, not casting.** `"1,299.00 EGP"` → strip separators, handle Arabic-Indic digits, detect the currency, convert to integer minor units. `parseFloat` on a localized string silently gives `1`.
- **Dates need a locale-aware parse** and normalization to UTC. `"منذ ٣ أيام"` is a real thing you will encounter.
- **[MUST]** Sanitize scraped HTML before ever rendering it — scraped content is a stored-XSS vector straight into your own app.
- **[SHOULD]** Add sanity checks on the aggregate, not just per record: if today's run returns 12 items and yesterday's returned 4,000, or the average price dropped by 100x, **fail the run and alert** rather than overwriting good data with garbage. This one check catches most site-changed incidents before users see them.
- Keep the raw HTML (or a hash + sample) for failed parses so you can fix the extractor without re-scraping.

## Politeness

- **[MUST]** Rate-limit per host, with a delay between requests. 1–2 requests/second to a small site is already a lot.
- **[MUST]** Honor `429` and `Retry-After`. Escalating concurrency after a 429 is indistinguishable from an attack.
- Run heavy jobs off-peak for the target's timezone.
- Use conditional requests (`If-Modified-Since`, `ETag`) and cache — don't re-download unchanged pages.
- Set a global cap on requests per run so a bug in URL discovery can't turn into an accidental crawl of the entire internet.

## Deployment notes

- **[CONTEXTUAL]** Chromium needs system libraries that aren't in a slim Node image. Use the official Playwright image, or `npx playwright install --with-deps chromium` in the Dockerfile. This is the number one "works locally, fails in Docker" cause.
- **[MUST]** `--no-sandbox` is commonly needed in containers — but it removes a real security boundary. Only for pages you'd trust anyway; better, run the container as non-root with `--cap-add=SYS_ADMIN` or use the seccomp profile Playwright documents.
- `/dev/shm` defaults to 64MB in Docker, which crashes Chromium. Either `--shm-size=1gb` or `--disable-dev-shm-usage`.
- Scrapers belong in a **separate process/container** from the API — they're memory-spiky and crash-prone, and they must not take the API down with them.
- Run them as queue jobs (see `redis-bullmq-jobs.md`) so you get retries, concurrency limits, scheduling, and observability for free.
- Alert on: zero results, error rate above a threshold, selector-broken errors, and run duration well outside normal. A scraper that fails silently is worse than no scraper, because downstream systems trust its data.
