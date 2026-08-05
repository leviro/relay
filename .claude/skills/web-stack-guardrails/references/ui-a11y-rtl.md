# UI/UX, Responsive & Accessibility

**Default classification: [SHOULD]**. Accessibility items that block a user entirely (keyboard access, focus, labels, zoom) are [MUST]; visual and layout preferences are [SHOULD] or [AVOID].

Generated UI is usually structurally plausible and experientially broken: it renders, and then it can't be used with a keyboard, breaks at 360px, has no loading state, and reverses badly in RTL. This file is the checklist for the gap.

## Contents
- [Interactive elements](#interactive-elements)
- [Never use browser dialogs](#never-use-browser-dialogs)
- [The four states](#the-four-states)
- [Forms](#forms)
- [Modals and overlays](#modals-and-overlays)
- [Responsive layout](#responsive-layout)
- [Tailwind specifics](#tailwind-specifics)
- [RTL and Arabic](#rtl-and-arabic)
- [Accessibility](#accessibility)
- [Visual and motion](#visual-and-motion)
- [Tables and lists](#tables-and-lists)
- [Images and layout shift](#images-and-layout-shift)
- [Copy and feedback](#copy-and-feedback)
- [Dark mode and theming](#dark-mode-and-theming)

---

## Interactive elements

**Use the real element.** `<div onClick>` is the single most common accessibility failure in generated UI. A real `<button>` gives you keyboard activation (Enter and Space), focus management, screen-reader semantics, and the correct cursor — for free. A `<div>` gives you none of that, and bolting on `role="button"` + `tabIndex={0}` + `onKeyDown` is three lines to reimplement badly what the platform already does.

- Navigation → `<a href>` (or `<Link>`). Actions → `<button type="button">`.
- A `<button>` inside a `<form>` defaults to `type="submit"`. A "Cancel" button without `type="button"` submits the form. This bug is everywhere.
- `cursor: pointer` on anything clickable. Note that browsers do **not** apply it to `<button>` by default, so buttons genuinely need it in CSS — but the reason to use `<button>` is everything else it brings. `cursor: not-allowed` on disabled, `cursor: text` on text inputs.
- Every interactive element needs visible `:hover`, `:focus-visible`, `:active`, and `:disabled` states. Three of the four are usually missing.
- Touch targets: WCAG 2.2 **AA requires 24×24 CSS px** (with exceptions for adequate spacing, inline text links, and browser-default controls); **44×44 is the AAA level** and the widely used product recommendation from the Apple/Material guidelines. Treat 24 as the compliance floor and 44 as the target you actually ship. An icon button that is visually 20px needs padding either way.
- `user-select: none` on button labels so double-tapping doesn't select text.
- Links that open a new tab: say so visually or with `aria-label`. On `rel`: modern browsers apply `noopener` **implicitly** for `target="_blank"`, so the classic advice is now mostly legacy hygiene. `noreferrer` is a separate decision — it also strips the `Referer` header, which breaks affiliate links, analytics attribution, and some partner integrations. Add `noreferrer` deliberately for untrusted user-submitted links; don't paste it onto every outbound link by reflex.

## Never use browser dialogs

`alert()`, `confirm()`, and `prompt()` are blocking, unstyleable, unbrandable, dismissed by "prevent this page from creating additional dialogs", and on some mobile browsers suppressed entirely. They are never the right answer in a shipped product.

| Instead of | Use |
|---|---|
| `alert('Saved')` | a toast, non-blocking, auto-dismiss ~4s |
| `alert('Error: ...')` | inline error near the cause, or an error toast that stays until dismissed |
| `confirm('Delete?')` | a modal dialog naming the specific item, with the destructive button styled as destructive |
| `prompt('Name?')` | a modal with a real form field, validation, and cancel |

For destructive actions: name the thing being deleted ("Delete invoice #2041?"), explain the consequence if it's irreversible, put the destructive action as the non-default button, and prefer an **undo toast** over a confirmation dialog for anything reversible — it's faster for the 99% of correct actions.

## The four states

Every view that loads data has four states and generated code usually ships one:

1. **Loading** — a skeleton matching the eventual layout, not a centered spinner that causes a jump. Never a blank screen.
2. **Empty** — explains what would be here and offers the action that creates the first one. "No data" is not an empty state.
3. **Error** — says what failed, whether it's the user's fault, and offers a retry. Not "Something went wrong".
4. **Loaded** — including the "one item" and the "500 items" versions.

Also: **partial** states (some rows failed), **stale** states (showing cached data while refetching), and **offline**.

## Forms

- `<label for>` bound to every input, or the input wrapped in the label. A placeholder is **not** a label — it disappears on focus, fails contrast, and breaks autofill.
- Right `type` and `inputMode`, because they change the mobile keyboard: `type="email"`, `type="tel"`, `inputMode="numeric"` for OTP/quantity, `type="url"`, `type="search"`.
- `autoComplete` values that browsers understand: `email`, `current-password`, `new-password`, `one-time-code`, `street-address`. Password managers depend on these.
- `name` on every field, so browser autofill works at all.
- Validate on blur, not on every keystroke (which yells at users mid-typing) and not only on submit (which hides the problem until the end).
- Errors go **next to the field**, in text, with `aria-invalid` and `aria-describedby` pointing to the message. Colour alone doesn't communicate to colourblind users or screen readers.
- Error text says how to fix it: "Password needs at least 8 characters" beats "Invalid password".
- Submit button: disabled + spinner + label change while pending. Without it users double-submit, and you get duplicate orders.
- Never lose input on error. Repopulate the form; do not clear it.
- Show/hide toggle on password fields. Don't block paste (it breaks password managers and helps nobody).
- Don't disable the submit button until the form is valid — the user then has no way to trigger the error messages that explain why. Let them submit and show the errors.
- Long forms: group in sections, save progress, warn before navigating away with unsaved changes.
- `Enter` submits single-input forms. `Escape` cancels.
- Never auto-focus on mobile — it pops the keyboard and hides the page.

## Modals and overlays

A modal built without these is broken even though it looks right:

- Lock background scroll while open, restore on close **and preserve scroll position**.
- Close on `Escape` and on backdrop click (but not on a click that started inside and dragged out).
- **Focus trap**: focus moves into the modal on open, cycles inside it, and returns to the trigger element on close.
- `role="dialog"` `aria-modal="true"` and an `aria-labelledby` pointing at the title.
- The native `<dialog>` element gives you most of this for free — prefer it or a maintained primitive (Radix, Headless UI) over hand-rolling.
- Content must scroll inside the modal on short screens, with the header and action buttons staying reachable. A modal taller than the viewport with the confirm button below the fold is unusable on a phone.
- On mobile, a bottom sheet is usually better than a centred modal.
- Define a z-index scale in tokens (dropdown 10, sticky 20, overlay 30, modal 40, toast 50). `z-index: 9999` escalating to `99999` is a losing game.
- Nested modals: avoid. If a modal needs a confirmation, redesign.

Toasts: position consistently, don't cover primary actions or the mobile nav, stack rather than overlap, ~4–6 seconds for info and persistent for errors, and never put the only way to recover from an error inside a disappearing toast.

## Responsive layout

- `<meta name="viewport" content="width=device-width, initial-scale=1">`. Never `user-scalable=no` or `maximum-scale=1` — it blocks zoom, which is an accessibility failure for low-vision users.
- **Test at 320px.** Not 375. Small Androids and split-screen views exist, and it's where layouts break.
- **`100vh` is wrong on mobile** — it doesn't account for the browser toolbars, so content is cut off or the page scrolls unexpectedly. Use `100dvh` (dynamic), or `100svh` when you need the smallest guaranteed size.
- Fixed pixel widths cause horizontal scroll. Use `max-width` with a percentage or `min()`, and `width: 100%`.
- **The flexbox overflow bug**: a flex child defaults to `min-width: auto`, so long text or a long unbroken string (an email, a URL, an API key) pushes the container wider than the screen and creates a horizontal scrollbar on the whole page. Fix with `min-w-0` on the flex child, plus `truncate` or `break-words` on the text.
- `overflow-x: hidden` on `body` hides the symptom and breaks `position: sticky`. Find the element that's overflowing instead.
- Grid over hand-managed media queries where possible: `grid-template-columns: repeat(auto-fill, minmax(280px, 1fr))` adapts with no breakpoints at all.
- Breakpoints should follow the content — where the layout actually breaks — not a device list.
- Sticky headers: add `scroll-margin-top` to anchor targets, or in-page links land under the header.
- Test with the on-screen keyboard open. It shrinks the viewport, and fixed-bottom buttons end up floating in the middle of the screen.
- Landscape on phones is short, not just wide. Modals and full-height layouts break there.

## Tailwind specifics

- **Tailwind is mobile-first.** Unprefixed classes are the *smallest* size; `md:` applies at that breakpoint *and up*. Writing `md:text-sm` expecting "mobile only" is backwards — that's `text-sm md:text-base`. This is reversed in generated code constantly.
- Never build class names by string concatenation (`` `text-${color}-500` ``) — the compiler scans source text statically and will not generate that class. Use a full-class lookup map, or `cva`.
- Use `cn()` (clsx + tailwind-merge) for conditional classes so later classes actually override earlier ones. Without `tailwind-merge`, `"p-2" + "p-4"` produces unpredictable results.
- Define colours, spacing, and radii as theme tokens (v4: `@theme` in CSS) instead of arbitrary values scattered everywhere. `bg-[#1e1e2e]` in forty files is a design system that can't be changed.
- Arbitrary values are an escape hatch, not a default.
- Extract a component when the same 15-class string appears three times — not `@apply`, which recreates the CSS-bloat problem Tailwind solves.
- `space-x-*` breaks with `flex-wrap`; use `gap-*`.
- Dark mode: `dark:` on every colour utility, or better, semantic tokens that swap values so components don't carry two colours each.
- Tailwind v4 moved config into CSS (`@theme`) and dropped the need for `tailwind.config.js` — don't generate a v3 config for a v4 project.

## RTL and Arabic

Critical for bilingual products, and almost never handled in generated code.

- **Use logical properties, not physical ones.** `margin-inline-start` not `margin-left`; in Tailwind: `ms-4`/`me-4`, `ps-4`/`pe-4`, `start-0`/`end-0`, `text-start`/`text-end`, `border-s`/`border-e`. These flip automatically with `dir`. `ml-4` does not.
- Set `dir="rtl"` and `lang="ar"` on `<html>`, not on a wrapper div — some browser behaviour keys off the root.
- **Directional icons must flip**: back/forward arrows, chevrons in breadcrumbs, "next" carousel controls, send icons, progress indicators. Non-directional icons (search, settings, user, trash) must **not** flip. A blanket `transform: scaleX(-1)` on all icons is wrong.
- Numbers, times, phone numbers, and code stay LTR inside RTL text. Wrap with `dir="ltr"` or `unicode-bidi: isolate` — otherwise mixed strings scramble (a phone number next to Arabic renders with the parts in the wrong order).
- `text-align: justify` on Arabic without proper justification support creates ugly gaps; prefer `text-align: start`.
- Arabic needs more line-height than Latin (1.7–1.9 vs 1.5) because of ascenders and diacritics. Text at the same `font-size` also reads smaller — size Arabic up slightly.
- Pick a font with real Arabic coverage (IBM Plex Sans Arabic, Cairo, Tajawal, Noto Sans Arabic). Falling back to a system font mid-paragraph looks broken.
- Digits: decide between Latin (١٢٣ vs 123) and be consistent; use `Intl.NumberFormat` with an explicit `numberingSystem` rather than manual mapping.
- Dates and currency via `Intl.DateTimeFormat` / `Intl.NumberFormat` with the user's locale — never string concatenation.
- Test the whole app in RTL, not one page. Shadows, gradients, animations that slide in from a side, and absolutely-positioned badges all need attention.
- Form fields with mixed content (an English email in an Arabic form) need `dir="auto"` or explicit `dir="ltr"` on the input.

## Accessibility

Beyond correct elements and labels:

- **Never remove focus outlines without a replacement.** `outline: none` is an accessibility failure. Use `:focus-visible` with a clear ring — it only shows for keyboard users, which is the objection people usually have to outlines.
- Contrast: 4.5:1 for body text, 3:1 for large text and UI boundaries. Light-grey-on-white placeholder text fails this routinely.
- **Colour must never be the only signal.** Add an icon or text to error/success states.
- Icon-only buttons need `aria-label`.
- Heading hierarchy in order (`h1` → `h2` → `h3`), one `h1` per page, not chosen by font size.
- Landmarks: `<header>`, `<nav>`, `<main>`, `<footer>`. A skip-to-content link.
- Dynamic updates (toasts, validation results, live search counts) need `aria-live` or nobody using a screen reader knows anything happened.
- Custom dropdowns, tabs, and comboboxes need full keyboard support (arrows, Home/End, Escape, typeahead) and the right ARIA roles. This is a lot of work — use a maintained headless library.
- `alt=""` for decorative images (not a missing `alt`), descriptive `alt` for meaningful ones.
- Meaningful `<title>` per page, and `lang` on `<html>`.
- Respect `prefers-reduced-motion` — disable parallax, autoplay, and large transitions.
- Don't disable zoom, don't trap focus outside modals, don't autoplay audio.

## Visual and motion

- Animate `transform` and `opacity` only. Animating `top`, `left`, `width`, `height`, or `margin` triggers layout on every frame and janks on mid-range Android.
- Transitions 150–250ms for UI feedback; anything over 400ms feels slow. Ease-out for entering, ease-in for leaving.
- Don't animate on first paint — a page that fades in on every load feels sluggish.
- Consistent spacing scale (4/8px multiples). Arbitrary `13px` gaps read as sloppy even when nobody can name why.
- Consistent border radius, shadow, and border tokens across components.
- Loading skeletons should match the real layout's dimensions, or you get a jump when data arrives.
- No `hover`-only interactions: there is no hover on touch. A dropdown that opens on hover is unreachable on a phone. Use click/tap, or make hover an enhancement.

## Tables and lists

- Wrap tables in a horizontally scrollable container on mobile, with a visible scroll affordance — or switch to a card layout below `md`.
- Sticky header row on long tables; sticky first column on wide ones.
- Sortable columns need a visible current-sort indicator and keyboard-accessible headers.
- Show total count and current range with pagination. "Page 1 of ?" is not enough.
- Row actions: don't hide them behind hover-only reveal (invisible on touch).
- Long lists need virtualization and a search/filter.
- Text truncation needs a `title` attribute or tooltip so the full value is recoverable.
- Empty cells: render an explicit placeholder (`—`), not blank space that looks like a rendering bug.

## Images and layout shift

- Always set `width`/`height` or `aspect-ratio` — otherwise the page reflows when images load, and users tap the wrong thing.
- `loading="lazy"` below the fold, `fetchpriority="high"` on the LCP image. Never lazy-load the hero image. (In `next/image`, `priority` is deprecated as of Next 16 — see `react-next.md` for what replaced it.)
- Modern formats (WebP/AVIF) with `srcset`/`sizes` for responsive delivery.
- A visible fallback for broken images; `onError` handling for user-supplied URLs.
- Reserve space for anything that loads late — fonts, embeds, ads, dynamic banners.
- Self-host fonts with `font-display: swap` and preload the critical one.

## Copy and feedback

- Every action gets a response within 100ms, even if only a pressed state. Beyond ~1s, show progress.
- Error messages: what happened, why, and what to do next. "Error 500" and "Something went wrong" fail all three.
- Don't blame the user ("You entered an invalid…" → "That email doesn't look right").
- Timestamps: relative for recent ("3 minutes ago"), absolute for older, and **always in the user's timezone**. Server time in the UI is a bug.
- Sentence case for buttons and labels reads better than Title Case; be consistent either way.
- Button labels are verbs describing the outcome: "Save changes", "Delete invoice" — not "OK"/"Submit".
- Session expiry should return the user to where they were, not to a blank dashboard.
- Preserve scroll position and filter state on back navigation.
- Confirm before losing unsaved work.
- Ship a real 404 page and a real error page.

## Dark mode and theming

The failure mode is not "dark mode looks bad" — it's that colours were hardcoded per component, so there is no way to add a theme later without touching 200 files.

- **Semantic tokens, not colour names.** `--color-surface`, `--color-surface-raised`, `--color-text`, `--color-text-muted`, `--color-border`, `--color-accent`, `--color-danger`. Components reference the role; the theme swaps the value. A component that says `bg-zinc-900` has hardcoded a theme; one that says `bg-surface` has not.
- Define both themes in one place (CSS custom properties on `:root` and `[data-theme="dark"]`, or Tailwind v4's `@theme`), so a colour change is one edit.
- **Dark mode is not inverted light mode.** Pure black (`#000`) with pure white text is harsh and causes halation; use a near-black surface (`#0b0b0f`–`#18181b`) and slightly dimmed text (`#e4e4e7`, not `#fff`). Saturated brand colours that work on white often vibrate on dark — desaturate and lighten them for the dark palette.
- **Elevation works in reverse.** In light mode, raised surfaces cast shadows; in dark mode, shadows are nearly invisible, so raised surfaces get *lighter* instead. Shadow-only elevation disappears entirely in dark mode.
- Re-check contrast in **both** themes. A muted grey that passes 4.5:1 on white usually fails on dark.
- Three states, not two: `light`, `dark`, `system`. Persist the choice, and default to `system` via `prefers-color-scheme`.
- **Avoid the theme flash (FOUC).** An SSR page that reads the stored theme in a `useEffect` renders light first and flips after hydration. Set the theme with a tiny blocking inline script in `<head>` (or a cookie read server-side) before first paint. In Next.js, a cookie is the cleaner answer than `localStorage` because the server can read it.
- `color-scheme: light dark` on `:root` so native form controls, scrollbars, and the browser UI follow the theme. Without it you get white scrollbars on a dark page.
- Images and logos need dark variants (or a `prefers-color-scheme` swap); a logo with a baked-in white background is the giveaway. Same for illustrations, screenshots, and email templates.
- Charts, maps, syntax highlighting, and third-party embeds each carry their own palette — they need explicit theming or they'll be the one bright rectangle on the page.
- `<meta name="theme-color">` per scheme so the mobile browser chrome matches.
- Test the theme toggle mid-session, not just on load — transitions on `background-color` across the whole page look worse than an instant swap, so scope any transition tightly or skip it.
- If the product is also RTL, test the four-way matrix: light/dark × LTR/RTL. Bugs hide in the corners.
