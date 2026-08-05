# React & Next.js

**Default classification: [SHOULD]**, except items marked [MUST] and [CONTEXTUAL]. Version-specific API changes are always [MUST] — they're runtime failures, not style.

## Contents
- [React 19 removals and renames](#react-19-removals-and-renames)
- [Hooks: the recurring mistakes](#hooks-the-recurring-mistakes)
- [Data fetching](#data-fetching)
- [Rendering and performance](#rendering-and-performance)
- [Component structure](#component-structure)
- [Next.js 15/16 breaking changes](#nextjs-1516-breaking-changes)
- [Server vs Client Components](#server-vs-client-components)
- [Server Actions](#server-actions)
- [Caching](#caching)
- [Next.js performance and SEO](#nextjs-performance-and-seo)
- [Hydration errors](#hydration-errors)

---

## React 19 removals and renames

| Stale | Current |
|---|---|
| `ReactDOM.render` / `hydrate` | `createRoot` / `hydrateRoot` |
| `ReactDOM.findDOMNode` | removed — use refs |
| `forwardRef(...)` | `ref` is a normal prop on function components; `forwardRef` still works but is documented as headed for deprecation |
| `propTypes` | removed from the React package — use TypeScript |
| `defaultProps` on function components | removed — use default parameter values |
| string refs (`ref="input"`) | removed — `useRef` / callback refs |
| legacy context (`contextTypes`) | removed — `createContext` |
| `<Context.Provider value={}>` | `<Context value={}>` |
| `useFormState` | renamed `useActionState` |
| `React.FC<Props>` | just type the props parameter; `React.FC` adds nothing useful now |
| `unmountComponentAtNode` | `root.unmount()` |
| `renderToString` from `react-dom/server` in edge/streaming contexts | streaming APIs (`renderToPipeableStream` / `renderToReadableStream`) |

**The React Compiler is stable (1.0, since Oct 2025).** Where it's enabled, most `useMemo`/`useCallback`/`React.memo` is redundant and adds noise. Check whether the project has it configured before hand-memoizing everything.

React 19 additions worth using instead of hand-rolling: `use()` for reading promises/context conditionally, `useOptimistic` for optimistic UI, `useActionState` + `useFormStatus` for form pending/error state, and native `<title>`/`<meta>` hoisting.

## Hooks: the recurring mistakes

**`useEffect` for derived state.** The most common generated-React bug:

```jsx
// Wrong — extra render, stale for one frame, and a whole state variable for nothing
const [total, setTotal] = useState(0);
useEffect(() => { setTotal(items.reduce((a, i) => a + i.price, 0)); }, [items]);

// Right — just compute it
const total = items.reduce((a, i) => a + i.price, 0);
```

If a value can be computed from props/state during render, compute it during render. `useEffect` is for synchronizing with something *outside* React: the DOM, a subscription, a timer, an analytics call.

**Effects without cleanup.** Subscriptions, intervals, event listeners, and observers all need a teardown. Fetches need an `AbortController` — without one, a fast route change gives you a response arriving for a component that's gone, and out-of-order responses overwriting newer data.

**Suppressing `exhaustive-deps`.** The lint rule is right more often than the developer. If the dep array feels wrong, the effect is usually doing too much — split it, or move the value into a ref, or use `useEffectEvent` (React 19.2) for the "read latest value without re-subscribing" case.

**Stale closures.** An interval or event handler captures the state value from the render it was created in:

```jsx
setCount(count + 1);        // stale in a callback that isn't re-created
setCount(prev => prev + 1); // always correct
```

**Conditional hooks.** Hooks can never be inside `if`, loops, or after an early return. Put the condition inside the hook, not around it.

**`useState` for values that don't affect rendering.** Timer ids, previous values, DOM measurements, "has this been submitted" flags used only in callbacks — those are `useRef`, and using state re-renders for nothing.

**Objects and arrays in dependency arrays** are compared by reference, so an inline `{}` re-runs the effect every render. Depend on primitives, or memoize the object.

## Data fetching

Manual `useEffect` + `fetch` + three `useState`s is the pattern most often generated and almost always the wrong one. It reimplements — badly — caching, deduplication, race handling, retry, and revalidation.

Use what the project has: TanStack Query / SWR on the client, Server Components or a loader on the server. If genuinely doing it by hand, handle all four states (idle, loading, error, empty) and abort on unmount.

Race condition to remember: two rapid searches, the slower first response arrives last and overwrites the newer one. `AbortController` or a request-id guard, always.

## Rendering and performance

- **Index as `key`** is fine for a static list and a bug for anything reorderable, filterable, or deletable — React reuses the wrong DOM node and input values jump between rows. Use a stable id.
- **Direct state mutation.** `arr.push(x); setArr(arr)` doesn't re-render — same reference. `setArr([...arr, x])`.
- **Components defined inside components** are a new type every render, so React unmounts and remounts the whole subtree, losing state and focus. Move them out.
- **Inline objects/arrays/functions as props** to a memoized child defeat the memo. With the React Compiler this is handled; without it, memoize.
- Long lists (500+ rows) need virtualization (`@tanstack/react-virtual`).
- Debounce search inputs; throttle scroll/resize handlers.
- Split routes with `lazy()` + `<Suspense>`; don't ship the admin dashboard bundle to logged-out visitors.
- Wrap risky subtrees in an error boundary — an uncaught render error blanks the entire page.

## Component structure

A component doing fetching + form state + validation + layout + submission is not one component. Split by responsibility: a container that owns data, presentational children that take props, and custom hooks for reusable logic (`useUser`, `useDebounce`).

Prop drilling through four levels means either context, composition (`children`), or a store. But context re-renders every consumer on change — split contexts by update frequency rather than putting the entire app state in one.

Co-locate: component, its styles, its tests, its types in one folder. A repo-wide `components/` folder with 80 flat files is unnavigable by month three.

## Next.js 15/16 breaking changes

**Async request APIs (Next 15+).** These are now promises and *must* be awaited. Generated code writes them synchronously constantly:

```tsx
// Next 14
export default function Page({ params }: { params: { id: string } }) { ... }

// Next 15/16
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
}
```

Same for `searchParams`, and for `cookies()`, `headers()`, and `draftMode()` from `next/headers`.

**Next 16 specifics:**
- `middleware.ts` is now **`proxy.ts`** (with the export renamed accordingly).
- Turbopack is the default bundler — a custom webpack config needs migrating or explicit opt-out.
- Node 20+ minimum.
- `next/image` quality and `localPatterns`/`remotePatterns` config tightened; `domains` is legacy.

**Security note on versions:** Next 14 and earlier are EOL and receive no patches, while 2025–2026 disclosed a series of middleware/proxy authorization bypasses, SSRF, and cache-poisoning CVEs. If a project is on 14 or below, say so — it's a live vulnerability, not a style preference. Next 15 is Maintenance LTS until Oct 2026; 16 is Active LTS.

**Never rely on middleware/proxy as the only authorization layer.** Multiple bypasses have been found in exactly that pattern. Middleware is for redirects and coarse routing; the real check belongs in the route handler, the Server Action, and the data layer.

## Server vs Client Components

**[SHOULD]** `'use client'` at the top of a layout or a page turns the entire subtree into client components and throws away the reason to use the App Router. Push it to the leaves — the interactive widget, not the page that contains it.

**[CONTEXTUAL]** Server Components are the right default for content and data-heavy pages, not a universal rule. A dashboard that is almost entirely interactive, a canvas editor, or a heavily stateful admin panel is legitimately client-first, and forcing RSC onto it produces a worse architecture and a lot of `'use client'` boundaries that fight each other.

- Server Components can't use hooks, event handlers, or browser APIs.
- Client Components can't be `async` and can't access the DB directly.
- A Server Component *can* render a Client Component and pass it serializable props (no functions, no class instances, no `Date`… actually `Date` is fine, functions are not).
- Use the `server-only` package on modules that touch secrets, so an accidental client import is a build error rather than a leaked API key.
- `NEXT_PUBLIC_` inlines the value into the client bundle. `NEXT_PUBLIC_STRIPE_SECRET_KEY` is a real mistake that ships regularly. Only publishable values get that prefix.

## Server Actions

**Server Actions are public HTTP endpoints.** This is the most consequential misunderstanding in generated Next.js code. The fact that the only call site is inside an admin-gated component means nothing — anyone can invoke the action directly.

Every Server Action must, on its own:

```ts
'use server';
export async function deleteProduct(formData: FormData) {
  const session = await auth();                       // 1. authenticate
  if (!session) throw new Error('Unauthorized');
  const { id } = deleteSchema.parse(Object.fromEntries(formData)); // 2. validate input
  const product = await db.product.findUnique({ where: { id } });
  if (product.ownerId !== session.user.id) throw new Error('Forbidden'); // 3. authorize the resource
  await db.product.delete({ where: { id } });
  revalidatePath('/products');                        // 4. invalidate cache
}
```

Skipping step 4 is why "I deleted it but it's still there" happens — the mutation succeeded and the cached page didn't change.

`redirect()` works by throwing a special error. Calling it inside a `try/catch` means your catch swallows it and the redirect silently doesn't happen. Call it after the try block.

## Caching

Next's caching defaults shifted between 14 and 15, and code written for one is wrong on the other. Be explicit rather than relying on the default:

- `fetch(url, { cache: 'force-cache' })` to cache, `{ cache: 'no-store' }` to opt out, `{ next: { revalidate: 60 } }` for ISR, `{ next: { tags: ['products'] } }` for tag-based invalidation.
- **[MUST]** Nothing invalidates on its own after a mutation — you must call one of the invalidation functions. Which one depends on the situation, and Next 16 changed the answers:

| Situation | Use |
|---|---|
| Server Action, user must see their own change on the next render (read-your-writes) | `updateTag('products')` |
| Content may be briefly stale; serve stale while refetching in background | `revalidateTag('products', 'max')` |
| A specific route or layout path | `revalidatePath('/products')` |
| Route Handler called by a webhook/external system needing immediate expiry | `revalidateTag(tag, { expire: 0 })` |

- **`revalidateTag(tag)` with one argument is deprecated in Next 16.** The signature is now `revalidateTag(tag, profile)`. The old single-argument form expired immediately and forced a blocking cache miss on the next request.
- The trap: `revalidateTag(..., 'max')` only *marks* data stale — fresh data is fetched when a page using that tag is next visited. In a Server Action that means the user submitting the form still sees the old value. That case needs `updateTag`.
- `export const dynamic = 'force-dynamic'` sprinkled across the app to "fix" stale data is a symptom of not invalidating. It disables static optimization globally and costs real money on serverless.
- `unstable_cache` / `cacheComponents` APIs change between minors — check the installed version's docs rather than recalling an API name.

## Next.js performance and SEO

- `next/image`, not `<img>`. Set `sizes` for responsive images, explicit `width`/`height` (or `fill` with a positioned parent). Missing dimensions is the top source of layout shift.
- **`priority` is deprecated as of Next 16** — replaced by `preload`. But read the docs before reaching for either: Vercel's own guidance is that `loading="eager"` or `fetchPriority="high"` is the right tool in most cases, and `preload` only when you want the `<link>` injected into `<head>` ahead of body discovery. `preload` is also wrong when several images could be the LCP depending on viewport, or when `loading`/`fetchPriority` is already set.
- **`images.qualities` is required in Next 16** (default `[75]`). A `quality` prop that isn't in the allowlist snaps to the nearest allowed value, and a direct hit on the optimizer API with a disallowed quality returns 400.
- `remotePatterns` over the deprecated `domains`, and be specific — omitting `search`/`pathname` implies `**` and lets anyone route arbitrary URLs through your optimizer. SVGs stay `unoptimized`; `dangerouslyAllowSVG` needs `contentDispositionType: 'attachment'` and a restrictive `contentSecurityPolicy` or you've built an XSS delivery endpoint.
- `next/link` for internal navigation — `<a href>` triggers a full page reload and loses client state.
- `next/font` for fonts. A `<link>` to Google Fonts costs an extra connection and a flash of unstyled text; `next/font` self-hosts and reserves metrics.
- Use the Metadata API (`export const metadata` / `generateMetadata`) rather than manual `<head>` tags.
- Add `loading.tsx` and `error.tsx` per route segment — otherwise a slow query means a blank screen and an error means the whole page dies.
- On serverless, the DB connection must be cached across warm invocations (`globalThis` pattern for Mongoose/Prisma) or you exhaust the connection limit under load.
- Route handlers: return proper status codes, and remember `NextResponse.json(data, { status })`.

## Hydration errors

They come from the server HTML and the first client render disagreeing. Almost always one of:

- `Date.now()`, `new Date().toLocaleString()`, `Math.random()` during render
- Reading `window`, `localStorage`, or `navigator` during render
- Timezone- or locale-dependent formatting differing between server and browser
- Invalid HTML nesting (`<div>` inside `<p>`, `<a>` inside `<a>`) that the browser silently repairs
- Browser extensions injecting attributes (harmless, ignorable)

The fix is to render the deterministic version on both, then update in an effect — or `suppressHydrationWarning` for the single unavoidable node (a timestamp), not for the whole tree. A `typeof window !== 'undefined'` check *during render* does not fix it; it causes it.
