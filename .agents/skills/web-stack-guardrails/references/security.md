# Security

**Default classification: every rule in this file is [MUST] unless explicitly marked otherwise.** Security defaults are not preferences.

Ordered roughly by how often the flaw appears in generated code, not by CVSS. The first three account for most real-world breaches of applications built this way.

## Contents
- [1. Broken object-level authorization (IDOR)](#1-broken-object-level-authorization-idor)
- [2. Mass assignment](#2-mass-assignment)
- [3. Injection](#3-injection)
- [4. Authentication and tokens](#4-authentication-and-tokens)
- [5. Passwords and secrets](#5-passwords-and-secrets)
- [6. XSS](#6-xss)
- [7. File uploads and paths](#7-file-uploads-and-paths)
- [8. SSRF](#8-ssrf)
- [9. Command execution](#9-command-execution)
- [10. Rate limiting and abuse](#10-rate-limiting-and-abuse)
- [11. CORS, CSRF, cookies](#11-cors-csrf-cookies)
- [12. Prototype pollution and ReDoS](#12-prototype-pollution-and-redos)
- [13. Information disclosure](#13-information-disclosure)
- [14. Headers and transport](#14-headers-and-transport)
- [15. Webhooks and third-party integrations](#15-webhooks-and-third-party-integrations)
- [16. Supply chain](#16-supply-chain)

---

## 1. Broken object-level authorization (IDOR)

The most common serious vulnerability in real APIs, and the one generated code produces by default, because the happy path works perfectly.

```js
// Broken — any authenticated user can read any invoice by changing the id
app.get('/invoices/:id', auth, async (req, res) => {
  const invoice = await Invoice.findById(req.params.id);
  res.json(invoice);
});

// Fixed — ownership is part of the query, not a separate check
const invoice = await Invoice.findOne({ _id: req.params.id, userId: req.user.id });
if (!invoice) return res.status(404).json({ code: 'NOT_FOUND' });
```

Put the ownership condition **in the query filter** rather than fetching then comparing — it can't be forgotten in one of the four code paths, and it returns 404 rather than 403 so the endpoint doesn't confirm the resource exists.

Related failures:
- Authentication ≠ authorization. `isLoggedIn` middleware on an admin route is not an admin check.
- Role checks on the route but not on nested resources (`/orders/:id/items/:itemId` — the item's parent order must belong to the caller).
- Hiding a button in the UI while the endpoint stays open.
- Bulk endpoints (`PATCH /users` with an array of ids) where only the first id is checked.
- Trusting a `userId` sent in the body instead of taking it from the verified token.

## 2. Mass assignment

```js
const user = new User(req.body);              // client sets role: 'admin'
Object.assign(order, req.body);               // client sets status: 'paid', total: 0
await Product.findByIdAndUpdate(id, req.body); // client sets ownerId
```

Fix by allowlisting — either pick fields explicitly, or validate through a schema that strips unknown keys (`zod` with `.strict()`, `class-validator` with `whitelist: true`). Never denylist; the field you forget next quarter is the one that gets exploited.

Fields that must never be client-writable: `role`, `isAdmin`, `permissions`, `status` on anything financial, `price`, `total`, `balance`, `verified`, `ownerId`, `createdAt`, `_id`.

**Prices must be recomputed server-side.** A checkout that trusts a `total` from the client is a free store.

## 3. Injection

**NoSQL / operator injection** — see `mongodb-mongoose.md`. Short version: `{ email: req.body.email }` with a body of `{"email": {"$ne": null}}` matches everything. Validate to a primitive type before it reaches a query.

**SQL injection** — never build SQL with template literals. Parameterize. The subtlety: **identifiers cannot be parameterized**, so a client-supplied `sortBy` or `orderDirection` must be checked against a fixed allowlist:

```js
const SORTABLE = { name: 'name', date: 'created_at' };
const column = SORTABLE[req.query.sortBy] ?? 'created_at';
const dir = req.query.dir === 'asc' ? 'ASC' : 'DESC';
```

**Command injection** — `exec(\`convert ${filename} out.png\`)` with a filename of `a.png; rm -rf /`. Use `execFile`/`spawn` with an argument array, which never passes through a shell. Prefer a library over shelling out at all.

**Template injection** — passing user input as a template *string* rather than as template *data*, in EJS, Handlebars, or an email templating layer, allows arbitrary code execution.

**Log injection** — user input containing newlines forges log entries. Log structured JSON, not concatenated strings.

## 4. Authentication and tokens

- **Verify, don't decode.** `jwt.decode()` does not check the signature. It appears in generated middleware regularly and means anyone can forge a token by base64-encoding a payload.
- **Pin the algorithm**: `jwt.verify(token, secret, { algorithms: ['HS256'] })`. Without it, a token with `alg: none`, or an RS256→HS256 confusion attack using the public key as an HMAC secret, may verify.
- Short-lived access tokens (minutes), longer refresh tokens with **rotation and reuse detection** — if an old refresh token is presented, invalidate the whole family; that's the signal of a stolen token.
- Set `iss`, `aud`, `exp` and validate all three.
- **JWTs cannot be revoked.** If logout, ban, or password change must take effect immediately, keep a server-side session or a token denylist keyed by `jti`.
- Store tokens in `httpOnly`, `Secure`, `SameSite=Lax/Strict` cookies rather than `localStorage`. `localStorage` is readable by any XSS on the page, including from a compromised npm package.
- Regenerate the session id on login (session fixation).
- **Enumeration:** "email not found" vs "wrong password" tells an attacker which emails are registered. Return the same message for both, and the same message on password reset regardless of whether the account exists.
- **Timing:** compare tokens with `crypto.timingSafeEqual`, not `===`. Two caveats that break it in practice: it **throws if the buffers differ in length** (so compare lengths first — and note that doing so itself leaks length, which is fine for fixed-length tokens and not for secrets of varying length), and it needs `Buffer`s, not strings. The robust pattern is to hash both sides to a fixed width first and compare those digests. On login, run the password hash even when the user doesn't exist, so response time doesn't reveal registration.
- Password reset tokens: single-use, short expiry, stored **hashed**, invalidated on use and on password change. Reset must invalidate existing sessions.
- OTP: rate-limit attempts per code and per account, expire in minutes, never log the code.
- Don't roll your own auth if a maintained option fits — but if using one, read what it does about the above.

## 5. Passwords and secrets

- **`argon2id` is the preferred choice for new projects**; `bcrypt` is the reasonable pick for legacy systems or where compatibility constrains you. MD5, SHA-1, SHA-256, and "SHA-256 with a salt" are all wrong — fast hashes are exactly what a GPU cracking rig wants.
- **Work factor is benchmarked, not memorized.** OWASP's floor for bcrypt is cost 10; the actual value should be tuned on the target hardware to land in a chosen time budget (commonly ~250ms–1s per hash under expected concurrency). A cost that's fine on your laptop may be a self-DoS on a shared VPS, and a cost that's fine on a shared VPS may be too weak on modern hardware. Re-benchmark when you change servers, and re-hash on next login when you raise the factor.
- bcrypt silently truncates input at 72 bytes — pre-hash long passwords or passphrases before feeding them in, or use argon2id.
- **Never generate secrets, tokens, ids, or OTPs with `Math.random()`.** Use `crypto.randomBytes()` / `crypto.randomUUID()`.
- No secrets in source, in the repo, in a Dockerfile `ENV`, in client bundles, in logs, or in error responses. `.env` in `.gitignore`, and a `.env.example` with keys but no values.
- A committed secret is burned — rotate it, don't just delete the line. Git history keeps it.
- Fail at boot if a required secret is missing. Never a default fallback value.
- Use the platform's secret manager in production rather than a `.env` on disk where possible.

## 6. XSS

Three distinct classes, and generated code usually only defends against the first.

**Stored / reflected XSS (server-rendered output):**
- **EJS/template engines:** `<%= value %>` escapes, `<%- value %>` does not. Same for `{{ }}` vs `{{{ }}}` in Handlebars. Using the raw form on user content is stored XSS — and it's tempting, because that's how you get bold text to render.
- Escaping is **context-dependent**. HTML-escaping a value that lands inside an attribute, a `<script>` block, a `style` attribute, or a URL is not enough. Never interpolate user data into a `<script>` tag; pass it as JSON in a `data-` attribute or via `JSON.stringify` with `<`/`>`/`&` escaped.
- Sanitize on **output**, not (only) on input — the same record may be rendered into HTML, an attribute, a URL, an email, and a JSON API, each with different rules.

**DOM XSS (client-side, no server involvement).** This one is invisible to server-side sanitization and to most scanners, because the payload may never reach the server at all — everything after `#` in a URL is not sent. The bug is a **source** (attacker-controlled input) flowing into a **sink** (something that executes).

Sources: `location.href`, `location.search`, `location.hash`, `document.referrer`, `window.name`, `postMessage` data, `localStorage`/`sessionStorage`, and any URL parameter read client-side.

Sinks: `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, `setTimeout`/`setInterval` with a string, `element.setAttribute('href'|'src'|'on*', ...)`, `location = ...`, jQuery `$(userInput)` and `.html()`, and in React `dangerouslySetInnerHTML` plus `href={userValue}`.

```js
// DOM XSS — #<img src=x onerror=alert(1)> executes, and the server never sees it
document.getElementById('msg').innerHTML = decodeURIComponent(location.hash.slice(1));

// Safe
document.getElementById('msg').textContent = decodeURIComponent(location.hash.slice(1));
```

Specific traps:
- **`javascript:` and `data:` URLs.** `<a href={userUrl}>` and `router.push(userUrl)` both execute `javascript:alert(1)`. Validate the scheme against an allowlist (`http`, `https`, `mailto`) before rendering — a `startsWith('http')` check is bypassed by `httpx://` and by whitespace/control characters that browsers strip.
- **Open redirect → XSS**: `?next=javascript:...` handed to `location.assign`.
- **`postMessage` handlers that don't check `event.origin`** accept messages from any embedding page. Always verify origin *and* the message shape.
- **React is not immune.** It escapes text children, so the only vectors are `dangerouslySetInnerHTML`, URL props, spreading user-controlled objects into props (`{...userObj}` can set `dangerouslySetInnerHTML`), and rendering user-supplied component names/config.
- **Markdown and rich text** are permanent DOM-XSS surfaces. Sanitize with DOMPurify using an explicit allowlist, server-side on save *and* client-side on render, and disable raw HTML in the markdown parser.
- Client-side templating with `v-html`, `[innerHTML]`, or a hand-rolled `{{ }}` replacer is the same bug in a different syntax.

**Mitigation that works when the above fails:** a strict CSP. `script-src 'self'` with nonces or hashes and **no `unsafe-inline`, no `unsafe-eval`** turns most XSS from a breach into a console error. Add `object-src 'none'`, `base-uri 'self'` (otherwise an injected `<base>` hijacks every relative script URL), and `require-trusted-types-for 'script'` in browsers that support it — Trusted Types makes DOM-XSS sinks throw by default, which is the only structural fix. Roll it out with `Content-Security-Policy-Report-Only` first.

Also: `HttpOnly` cookies mean XSS can't read the session token directly — but the attacker can still make authenticated requests from the victim's browser. XSS is game over for the session either way; the cookie flag limits exfiltration, not impact.

## 7. File uploads and paths

**Path traversal:**

```js
// Broken — filename of "../../.env" reads your secrets
res.sendFile(path.join(UPLOAD_DIR, req.params.filename));

// Fixed — resolve, then verify containment
const full = path.resolve(UPLOAD_DIR, req.params.filename);
if (!full.startsWith(path.resolve(UPLOAD_DIR) + path.sep)) return res.sendStatus(400);
```

**Uploads:**
- Never trust `file.originalname` or the client-provided `mimetype` — both are attacker-controlled. Generate the stored filename (`randomUUID()`) and detect the real type from magic bytes (`file-type`).
- Enforce a size limit at the middleware level (multer `limits`) and at the reverse proxy — not only in the browser.
- Allowlist extensions and content types. Reject `.svg`, `.html`, `.htm` unless you're deliberately handling them, and never `.js`, `.php`, executables.
- Store outside the web root, or in object storage, and serve through a handler that sets `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.
- Strip EXIF from user photos — it contains GPS coordinates.
- Scan for malware if uploads are shared between users.
- Zip extraction: guard against zip-slip (entries with `../` paths) and zip bombs (check uncompressed size).

## 8. SSRF

Any feature that fetches a **user-supplied URL** — webhooks, "import from URL", link previews, image proxies, avatar-by-URL — can be pointed at your internal network or cloud metadata endpoint (`169.254.169.254`) to steal credentials.

Mitigations, in combination: allowlist the destination host (not a denylist), resolve the hostname and reject private/loopback/link-local ranges, **re-check after redirects** (a public URL can 302 to an internal one), disable redirects entirely if possible, set a short timeout and a response size cap, and route these calls through a dedicated egress proxy in production.

Also: an open redirect (`/login?next=<user url>`) is used to make phishing links look legitimate and to leak tokens. Allowlist relative paths only.

## 9. Command execution

`eval`, `new Function`, `vm.runInNewContext` on anything user-influenced is remote code execution. The `vm` module is **not a sandbox** — it is documented as not being a security boundary. For untrusted code you need a real isolate or a separate process with dropped privileges, and almost always the right answer is "don't".

Deserialization of untrusted data into objects (`node-serialize`, YAML with custom tags) is the same class of bug.

## 10. Rate limiting and abuse

Endpoints that need stricter-than-global limits: login, register, password reset, OTP send/verify, search, file upload, anything that sends an email or SMS (someone else pays for that), anything that calls a paid third-party API, and expensive report/export endpoints.

- Key by IP **and** by account, because one attacker rotates IPs and one botnet targets one account.
- `express-rate-limit` with a Redis store — an in-memory store resets on deploy and doesn't work across instances.
- Requires `trust proxy` set correctly, or every request appears to come from the load balancer.
- Add account lockout with exponential backoff after repeated failures, plus CAPTCHA on the login form after N failures.
- Cap request body size, array lengths in payloads, and pagination limits. `?limit=1000000` is a DoS.
- Add a global request timeout so one slow handler can't hold a worker forever.

## 11. CORS, CSRF, cookies

### CORS

The mental model most generated code gets wrong: **CORS relaxes the same-origin policy, it does not enforce anything.** It is a browser-side mechanism that decides whether *JavaScript on another origin* may read your response. It gives you nothing against curl, a script, a mobile app, or a server-side attacker — those never consult it. CORS is not authorization and not a security boundary.

Specific failures:

- **`origin: '*'` with `credentials: true` is invalid.** The spec forbids the wildcard when credentials are involved, and browsers reject it. Code that ships this combination has never been tested against a real cross-origin credentialed request.
- **Reflecting the request's `Origin` header back** is equivalent to allowing every origin, and it is the most common "fix" for a CORS error found online. With `credentials: true` it means any site can read authenticated responses on behalf of a logged-in visitor.
- Sloppy origin matching: `origin.endsWith('myapp.com')` matches `evil-myapp.com`. `origin.startsWith('https://myapp.com')` matches `https://myapp.com.evil.net`. Compare the **full origin string** against an allowlist array, exact match.
- `null` origin (sandboxed iframes, `file://`, some redirects) should not be on the allowlist.
- Don't forget the preflight: `OPTIONS` needs to be answered with the right `Access-Control-Allow-Methods`/`-Headers`, and `Access-Control-Max-Age` to stop preflighting every request.
- `Access-Control-Expose-Headers` is required for the client to read custom headers (pagination totals, request ids) — a frequent "the header is missing" confusion.
- If the allowlist varies by origin, set `Vary: Origin` or a CDN will cache one origin's response and serve it to another.

```js
const ALLOWED = new Set(['https://app.leviro.net', 'https://admin.leviro.net']);
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);            // same-origin / curl / mobile
    return cb(null, ALLOWED.has(origin));
  },
  credentials: true,
  maxAge: 86400,
}));
```

### Cookies

Get every flag right, because the defaults are all wrong for a session cookie.

- **`httpOnly: true`** — not readable from JavaScript, so XSS can't exfiltrate the token.
- **`secure: true`** — HTTPS only. Required for `SameSite=None`, and required by browsers for the `__Host-` prefix.
- **`sameSite`** — `'lax'` is the sane default (sends on top-level GET navigations, blocks cross-site POST, which kills the classic CSRF). `'strict'` breaks the "click a link in an email and land logged in" flow, which is usually worse UX than the marginal security gain. `'none'` is only for genuinely cross-site contexts (embedded widgets, a separate SPA domain) and **requires `secure`**.
- **`domain`** — omit it. Omitting produces a host-only cookie; setting `domain: '.leviro.net'` shares it with *every* subdomain, so one vulnerable or attacker-controlled subdomain reaches your session cookie. Only set it when you truly need cross-subdomain sessions.
- **`path`** — scope it rather than leaving `/` when the cookie only serves one area.
- **`maxAge`/`expires`** — a session cookie with no expiry survives until the browser closes, which on mobile is forever. Set an explicit lifetime; refresh it on activity if you want sliding sessions.
- **`__Host-` prefix** (`__Host-session`) is the strongest form: the browser enforces `secure`, `path=/`, and no `domain` attribute, which structurally prevents a subdomain from overwriting it (cookie tossing / session fixation via subdomain).
- **Signed cookies** (`cookie-parser` secret, or an HMAC) so a client can't forge values, plus rotation support for the signing key.
- Cookies are sent on every matching request — don't put anything large in them, and remember there's a ~4KB limit per cookie and a per-domain cap.
- **Regenerate the session id on privilege change** (login, role elevation) or you have session fixation.
- Clear cookies on logout with the *same* flags they were set with, or the browser won't match and delete them.

```js
res.cookie('__Host-sid', token, {
  httpOnly: true, secure: true, sameSite: 'lax',
  path: '/', maxAge: 7 * 24 * 60 * 60 * 1000,
  // no `domain` — required for the __Host- prefix
});
```

### CSRF

Relevant when the browser attaches credentials **automatically** — cookie sessions, HTTP Basic, client certificates. An `Authorization: Bearer` header set by your JS is not auto-attached, so header-based auth is not CSRF-prone (traded against the XSS exposure of storing the token somewhere JS can read).

- `SameSite=Lax` blocks the classic cross-site form POST and covers most of the risk. It is **not complete**: it doesn't protect against same-site attacks (a vulnerable subdomain), it doesn't cover state-changing `GET` endpoints, and older or unusual clients may not enforce it. Treat it as defense in depth, not the whole defense.
- **State-changing operations must never be `GET`.** A `GET /account/delete` is CSRF-able by an `<img src>` regardless of any token scheme.
- For cookie-session apps, add tokens. Two workable patterns:
  - **Synchronizer token**: server generates a per-session token, embeds it in every form (`<input type="hidden" name="_csrf">`), verifies on POST. Requires server-side state.
  - **Double-submit cookie**: send the token both as a cookie and as a form field/header, verify they match. Stateless, but only sound if the cookie is signed or the token is bound to the session — a plain double-submit is defeated by any subdomain that can set cookies. Prefer the signed variant.
- `csurf` is **deprecated and unmaintained** — do not add it to a new project. Use `csrf-csrf`, `@fastify/csrf-protection`, the framework's built-in (NestJS, Next.js Server Actions have their own origin checks), or implement the signed double-submit yourself; it's ~30 lines.
- Verify `Origin`/`Sec-Fetch-Site` headers as an additional cheap check on state-changing requests.
- Exempt webhook endpoints from CSRF (they have signature verification instead) but do it by explicit route, never globally.
- The CSRF token must be tied to the session and rotated on login. A token that's valid for any session is decoration.

## 12. Prototype pollution and ReDoS

**Prototype pollution:** a deep merge or `set`-by-path of user JSON containing `__proto__`, `constructor`, or `prototype` keys mutates `Object.prototype` for the whole process, which can flip auth flags globally. Reject those keys, use `Object.create(null)` for maps of user keys, `Map` instead of objects, and `structuredClone` instead of hand-rolled deep merges.

**ReDoS:** a regex with nested quantifiers (`(a+)+`, `(\s*)*`, `(\w+\s?)*$`) applied to a long attacker-supplied string takes exponential time and pins the CPU — which in a single-threaded runtime takes the whole service down. Validate length before matching, avoid nested quantifiers, and never compile a regex from user input.

## 13. Information disclosure

- Stack traces, driver errors, and SQL/Mongo error text must never reach the client in production. They reveal schema, index names, file paths, and library versions.
- Error messages should be specific in logs and generic in responses.
- `X-Powered-By` off (`app.disable('x-powered-by')` or helmet).
- Directory listings off. Source maps not deployed to production for private code.
- No debug/test/seed endpoints in a production build. No `/graphql` playground or introspection in production.
- `.git`, `.env`, `docker-compose.yml`, `backup.sql` must not be reachable over HTTP from the web root.
- Verbose 404 vs 403 distinctions leak resource existence.
- Don't log request bodies of auth endpoints, full tokens, card numbers, or national ids.

## 14. Headers and transport

`helmet()` is a starting point, not a finish line — check what it actually set, and know that its CSP default is restrictive enough to break most apps, so people disable it and forget.

| Header | Purpose | Sane value |
|---|---|---|
| `Content-Security-Policy` | The big one. Neutralizes most XSS. | `default-src 'self'; script-src 'self' 'nonce-...'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'` |
| `Strict-Transport-Security` | Forces HTTPS, prevents SSL-strip | `max-age=31536000; includeSubDomains` (add `preload` only when you're certain — it's hard to undo) |
| `X-Content-Type-Options` | Stops MIME sniffing turning an upload into a script | `nosniff` |
| `Content-Security-Policy: frame-ancestors` | Clickjacking. Supersedes `X-Frame-Options`, but send both for old clients. | `'none'` or an explicit allowlist |
| `Referrer-Policy` | Stops leaking URLs (with tokens in them) to third parties | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | Disables camera/mic/geolocation for you and embeds | `camera=(), microphone=(), geolocation=()` |
| `Cross-Origin-Opener-Policy` | Process isolation, blocks `window.opener` attacks | `same-origin` |
| `Cross-Origin-Resource-Policy` | Stops other sites embedding your resources | `same-origin` or `same-site` |
| `Cache-Control` on authenticated responses | Stops a shared proxy or the back button serving one user's data to another | `no-store` |

Notes:
- **CSP is worth the effort but has to be rolled out with `Content-Security-Policy-Report-Only`** and a report endpoint first, otherwise you break production. `unsafe-inline` in `script-src` makes the whole policy near-useless; use nonces (regenerated per request) or hashes. Next.js and Nest both have documented nonce patterns.
- `X-Powered-By` off (`app.disable('x-powered-by')`).
- Set `no-store` explicitly on any response containing personal data — the default caching behavior of an intermediary is not your friend.
- HTTPS everywhere, redirect HTTP, and **never** `rejectUnauthorized: false` to "fix" a certificate error on an outbound call — that converts every request into an MITM opportunity.
- Behind Cloudflare/nginx, decide which layer owns each header. Setting CSP in both places and having them conflict (or one silently overwriting the other) is a common source of "it works locally".

## 15. Webhooks and third-party integrations

- **Verify the signature** on every incoming webhook (Stripe, Paymob, Channex, GitHub). Without it, anyone who learns your endpoint URL can post a fake `payment.succeeded`.
- Signature verification needs the **raw body**, so the JSON body parser must be bypassed or configured to keep it for that route specifically.
- Webhooks retry — handlers must be **idempotent**, keyed on the event id.
- Check the event timestamp to reject replays.
- Never trust amounts or statuses from a webhook payload without reconciling against the provider's API.
- Outbound webhooks you send: sign them, and treat the destination URL as an SSRF vector.
- Third-party API keys: server-side only, scoped to the minimum permission, rotated on a schedule.

## 16. Supply chain

- Commit the lockfile. Use `npm ci` in CI so builds are reproducible.
- Run `npm audit` / `pnpm audit` in CI and fix or explicitly accept findings.
- Check a package before adding it: last publish date, open issues, weekly downloads, maintainer count, and whether the name is a typo of a popular package.
- Postinstall scripts execute arbitrary code at install time. `--ignore-scripts` in CI where feasible.
- Pin exact versions for anything security-critical; use Renovate/Dependabot for controlled upgrades rather than floating ranges.
- Avoid abandoned packages, especially in the auth/crypto/sanitization path — an unmaintained sanitizer is worse than none, because it creates false confidence.
- Verify integrity of anything downloaded at build time.
