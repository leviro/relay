# EJS & Server-Rendered Apps

For Express + EJS (or any server-rendered template stack). The failure modes are different from SPAs: there's no client-side state, so everything hangs off the request/response cycle, redirects, and the session.

## Contents
- [Layouts and partials](#layouts-and-partials)
- [Escaping](#escaping)
- [Logic in templates](#logic-in-templates)
- [Forms, POST-Redirect-GET, and flash](#forms-post-redirect-get-and-flash)
- [Validation errors and repopulation](#validation-errors-and-repopulation)
- [CSRF in forms](#csrf-in-forms)
- [Pagination and filter state](#pagination-and-filter-state)
- [Assets](#assets)
- [Locals and view data](#locals-and-view-data)
- [Performance](#performance)
- [i18n and RTL](#i18n-and-rtl)

---

## Layouts and partials

**[MUST]** EJS has no built-in layout system. Pick one approach and use it everywhere:

- `express-ejs-layouts` (a `layout.ejs` with `<%- body %>`), or
- explicit `<%- include('partials/head') %>` … `<%- include('partials/footer') %>` in every view.

Mixing both in one project produces double `<html>` tags and duplicated `<head>` content that only shows up on some pages.

**[SHOULD]** Structure:

```
views/
  layouts/main.ejs
  partials/     head, header, footer, nav, flash, pagination, field-error
  components/   card, table-row, badge, empty-state, modal
  pages/        home.ejs, products/index.ejs, products/show.ejs
```

- `include` takes a second argument for data: `<%- include('components/card', { product }) %>`. A partial that reads from the ambient scope instead works until you render it from a different page and it silently gets `undefined`. Pass data explicitly.
- **[SHOULD]** Use `<%- include(...) %>` (raw), not `<%= include(...) %>` — the escaped form prints the HTML as text.
- Extract a partial the moment the same markup appears three times. Server-rendered apps rot faster than component apps here because copy-paste is so cheap.

## Escaping

**[MUST]** `<%= %>` escapes. `<%- %>` does not.

The rule: `<%- %>` is only for output *you* generated — an include, or HTML you sanitized yourself. Any value that came from a user, a database, or a third-party API goes through `<%= %>`, always.

Context matters beyond the default:
- **Inside an attribute**, `<%= %>` escapes `<`, `>`, `&`, `"`, `'` — enough for a quoted attribute, but always quote it: `<div data-x="<%= v %>">`, never `<div data-x=<%= v %>>`.
- **Inside a `<script>` block, `<%= %>` is not safe.** HTML-escaping doesn't stop a string from breaking out of a JS literal, and `</script>` inside the value ends the block. Serialize properly:

```ejs
<script id="bootstrap" type="application/json"><%- JSON.stringify(data).replace(/</g,'\\u003c') %></script>
<script>const data = JSON.parse(document.getElementById('bootstrap').textContent);</script>
```

- **Never** put user input into `href`, `src`, or `style` without validating the scheme — `<a href="<%= userUrl %>">` executes `javascript:` payloads.
- Rich text from an editor: sanitize server-side on save with an allowlist, store the sanitized version, and still render through a sanitizer on output.

## Logic in templates

**[AVOID]** Business logic in `.ejs`. A template that queries, calculates totals, formats currency inline, and branches five ways on user role is untestable and unreusable.

The controller computes; the template displays. If a view needs `order.items.reduce(...)` to show a total, the total belongs on the object the controller passed in.

**[SHOULD]** Register helpers once as `app.locals` rather than reimplementing formatting in each view:

```js
app.locals.formatMoney = (minorUnits, currency = 'EGP') =>
  new Intl.NumberFormat('ar-EG', { style: 'currency', currency }).format(minorUnits / 100);
app.locals.formatDate = (d, locale = 'ar-EG') => new Intl.DateTimeFormat(locale, {...}).format(d);
```

Three views each doing `toFixed(2)` differently is how the same price renders three ways in one app.

## Forms, POST-Redirect-GET, and flash

**[MUST] Never render a page directly from a POST handler.** The URL stays on the POST, and a refresh or back-button resubmits the form — duplicate orders, double charges.

```js
// Wrong
app.post('/products', async (req, res) => {
  await Product.create(...);
  res.render('products/index', { products });   // refresh re-submits
});

// Right — POST → Redirect → GET
app.post('/products', async (req, res) => {
  await Product.create(...);
  req.flash('success', 'Product created');
  res.redirect(303, '/products');
});
```

Use `303 See Other` for the redirect after POST — `302` technically leaves the method up to the client.

**[SHOULD]** Flash messages via `connect-flash` or a session key, rendered by one `partials/flash.ejs` included in the layout, and cleared on read. Common bugs: rendering flash in a partial that isn't on every page (message never appears), or not clearing it (message appears again three pages later).

Since the redirect discards everything, the flash **must** live in the session — an in-memory variable won't survive across processes under PM2 cluster mode, so the session store has to be Redis, not MemoryStore.

## Validation errors and repopulation

**[MUST]** A failed validation must return the user's input, not an empty form. Losing a filled-in 15-field form is the fastest way to lose the user.

```js
app.post('/products', validate(productSchema), async (req, res) => {
  if (req.errors) {
    return res.status(422).render('products/new', {
      errors: req.errors,      // { name: 'Name is required', price: '...' }
      values: req.body,        // repopulate
    });
  }
  ...
});
```

Note this one case renders instead of redirecting — that's the accepted exception to POST-Redirect-GET, or you can flash the errors and redirect back. Pick one convention for the whole app.

**[SHOULD]** One `partials/field-error.ejs` that renders the message plus `aria-invalid` and `aria-describedby`, and a `views/helpers` convention like `<%= values?.name || '' %>` so every form field repopulates the same way. Doing it ad-hoc per field means half the fields get it and half don't.

Same validation schema on both sides where possible — a zod schema shared between the route handler and (if you have any) client-side JS. Two hand-written rule sets diverge immediately.

## CSRF in forms

**[MUST]** Cookie-session + HTML forms is exactly the CSRF-prone configuration.

- Every state-changing form carries a hidden token: `<input type="hidden" name="_csrf" value="<%= csrfToken %>">`.
- Expose the token via middleware into `res.locals` so every view has it without each handler remembering.
- AJAX calls from the page send it as a header (`X-CSRF-Token`), read from a `<meta>` tag.
- **Never** state-changing `GET` — a delete link (`<a href="/products/3/delete">`) is CSRF-able by an image tag and gets triggered by link prefetchers and antivirus scanners. Make it a form with a POST/DELETE.
- `csurf` is deprecated; see `security.md` for current options.

## Pagination and filter state

Server-rendered lists carry state in the query string, and that's a feature — it's shareable and bookmarkable. Do it deliberately:

- **[MUST]** Preserve existing query params when building page links. A "next page" link that drops the active filters is the most common bug here. Build links from a helper that merges into the current `req.query`, not by string-concatenating `?page=2`.
- **[SHOULD]** Validate and clamp: `page` and `limit` from the URL are user input. `?limit=999999` is a DoS; `?page=-1` is a crash.
- Show total count and page range, and keep the sort/filter state visible in the UI so the user knows why they're seeing 3 rows.
- `rel="prev"`/`rel="next"` for crawlers, and `<link rel="canonical">` on filtered views so paginated variants don't compete in search.
- Keep the filter form a `GET` so the result is a URL.

## Assets

- **[MUST]** Cache-bust. Serve static files with a long `max-age` plus a version in the filename or query (`/css/app.css?v=<%= assetVersion %>`), where `assetVersion` is the build hash or the deploy timestamp from `app.locals`. Without it, users get a stale stylesheet after every deploy and you get "it's broken, did you deploy?" messages.
- `express.static` with `{ maxAge: '1y', immutable: true }` for hashed assets, short/no cache for HTML.
- Serve compressed (`compression` middleware, or better, let nginx do it).
- With Tailwind, run the build as a real build step and serve the output CSS — don't ship the CDN script tag to production.
- Don't serve the whole project root as static. Point it at `public/` only.

## Locals and view data

- `app.locals` for values that never change per request (site name, asset version, helpers).
- `res.locals` for per-request values (current user, flash messages, CSRF token, current path for nav highlighting) — set once in middleware so no handler has to remember to pass them.
- **[MUST]** Never pass a raw Mongoose document or entity to a view when it contains secrets. `res.render('profile', { user })` with a `user` that has `password` in it will not visibly break — until someone dumps the object into a `data-` attribute or a debug block. Pass a shaped view model.
- EJS throws on undefined variables in strict contexts; guard with `<%= locals.thing || '' %>` or set defaults in middleware rather than sprinkling `typeof x !== 'undefined'` through templates.

## Performance

- **[SHOULD]** `app.set('view cache', true)` in production (Express does this automatically when `NODE_ENV=production` — which is another reason to actually set it). Without it every render re-reads and recompiles the template from disk.
- The N+1 problem applies to views too: a template looping over orders and calling a helper that queries per row. Fetch everything in the controller.
- Streaming/partial rendering isn't available the way it is in React — a slow query blocks the whole page, so keep the per-page query count low and paginate aggressively.
- Consider caching rendered fragments (Redis, keyed by content version) for expensive, rarely-changing sections.

## i18n and RTL

For a bilingual EN/AR app:

- **[SHOULD]** `<html lang="<%= locale %>" dir="<%= locale === 'ar' ? 'rtl' : 'ltr' %>">` on the layout, driven by the session or a URL prefix — not by a client-side script, which flashes the wrong direction on first paint.
- Translations in JSON files with a `t()` helper on `res.locals`. Hardcoded Arabic strings in templates cannot be maintained, and hardcoded English ones are worse because nobody notices them until a user does.
- Keep the language in the URL (`/ar/products`) rather than only in a cookie — it's shareable, cacheable, and indexable, and you'll want `hreflang` tags anyway.
- All the logical-property and bidi rules from `ui-a11y-rtl.md` apply; the difference is that in EJS you're writing the classes directly, so the discipline has to be manual.
- Dates, numbers, and currency through `Intl` with the request locale — never a hand-written Arabic month array.
