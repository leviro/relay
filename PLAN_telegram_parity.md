# Nine-item follow-up: Compose UX, Telegram parity, layout/dark-mode fixes

## Context

Following on from the Telegram MTProto personal-account feature built in the prior
session, the user filed nine more items in one message, spanning small CSS bugs up
to "give Telegram the same feature set as WhatsApp." Investigation (this session)
confirmed two concrete root causes worth calling out up front because they change
the fix:

- The "free space" the user screenshotted is `client/src/components/DashboardLayout.jsx`'s
  `<main>` (`flex-1`) inside a `min-h-screen` flex column that has nothing to grow
  into once `<Footer/>` is gone — not a stray margin. Removing the footer alone
  won't remove the gap; the forced height has to go too.
- Dark mode's near-invisible borders are a real theme bug: DaisyUI's stock `night`
  theme (`node_modules/daisyui/theme/night.css`) sets `base-100/200/300` to
  20.77% / 19.31% / 17.86% lightness — a ~1.4% step between each, indistinguishable
  to the eye. `border-base-200`/`border-base-300` (52 usages across ~20 files) are
  borderless in practice today.

Three architecturally-forking decisions were confirmed with the user beforehand:

1. **Telegram campaigns run over both the bot and the personal account, selectable per campaign** (not bot-only) — this roughly doubles the backend work versus the recommended bot-only path, since it needs two parallel send paths with independent retry/status handling.
2. **Markdown editor gets a polish pass, not a WYSIWYG rewrite** — keep the plain textarea, fix the toolbar/preview UX.
3. **Queue and Calendar get unified with a platform filter**, not cloned into separate Telegram-only pages.

---

## Phase A — Layout gap, footer removal, dark-mode borders (items 8, 9, 10)

Small, self-contained, no backend changes. Do first.

- **Remove `<Footer/>` everywhere**: delete the import + render from
  `client/src/components/DashboardLayout.jsx:11,213` and
  `client/src/components/AuthLayout.jsx:2,55`, then delete
  `client/src/components/Footer.jsx`. Its only non-decorative content (online
  badge, install-app button) is already fully covered by
  `client/src/components/PwaManager.jsx` (offline banner + proactive install
  card, mounted app-wide independent of any page), so nothing is lost.
- **Fix the actual gap**: in `DashboardLayout.jsx`,
  - `drawer-content` div (`:131`): `flex min-h-screen min-w-0 flex-col ...` →
    `flex min-w-0 flex-col lg:min-h-screen ...` (the forced full height is only
    needed once the sidebar becomes a persistent column at `lg:`).
  - `<main>` (`:208`): drop `flex-1` (nothing left to push down now that Footer
    is gone); add bottom padding so content clears the fixed
    `MobileBottomNav` below `lg:` — `pb-24 lg:pb-8` in place of whatever
    `mobile-footer-offset` was providing.
  - In `AuthLayout.jsx`, collapse the now-single-child wrapper div into the
    `<main>` itself (drop the footer sibling, keep `min-h-[100dvh]` centering).
  - Remove the now-dead `.mobile-footer-offset` rule from `public/css/input.css`.
- **Dark-mode border contrast**: in `public/css/input.css`'s existing
  `[data-theme="night"]` block (`:90-103`), add explicit overrides that widen
  the base-100/200/300 lightness steps from ~1.4% to a clearly visible range
  while keeping the same darkest-is-recessed convention DaisyUI already uses:
  `--color-base-200: oklch(16% 0.03 265.754)` and
  `--color-base-300: oklch(11% 0.028 265.754)` (base-100 unchanged at 20.77%).
  `base-content` stays at 84% lightness, so text contrast only improves.
  Rebuild via `npm run build:css` and spot-check a card, a table, and a modal
  in dark mode.

## Phase B — Markdown editor polish (item 4)

Files: `client/src/components/MarkdownEditor.jsx`, `client/src/lib/richText.js`
(client mirror — no server-side change needed, `src/lib/richText.js` is
already correct).

- Add keyboard shortcuts (Ctrl/Cmd+B, +I, +Shift+X for strike, +E for code) on
  the textarea's `onKeyDown`, calling the existing `applyMarker()` helper —
  no new parsing logic needed.
- Default preview becomes a chat-bubble mockup instead of a plain gray box:
  reuse the `whatsapp-outgoing-bubble`/`whatsapp-preview-*` CSS classes
  already defined in `public/css/input.css` (currently only used by
  `Compose.jsx`'s phone mockup) so the editor's own preview looks like the
  actual destination instead of an HTML dump.
- Collapse the raw WhatsApp/Telegram wire-format views (today two co-equal
  tabs next to "Preview") behind a "Show raw output" `<details>`/toggle below
  the bubble preview — still there for power users, no longer competing for
  primary attention.
- Textarea styling: drop `font-mono` from the input itself (keep it only in
  the collapsed raw-output panes where seeing literal `\*` escaping matters),
  add `field-sizing: content`-style auto-grow (or a resize-on-input handler)
  so short messages don't sit in a fixed 6-row box.
- No change to `format()`/`applyMarker` semantics — purely UX layering on top
  of the existing, already-correct parser.

## Phase C — Reusable search/combobox component (foundation for item 1)

New file: `client/src/components/SearchableSelect.jsx`.

No existing generalized component to reuse (confirmed — every current picker
in `Compose.jsx`/`Telegram.jsx` is a plain native `<select>`; `Campaign.jsx`
and `GalleryPicker.jsx` each hand-roll their own one-off filtered list). Build
one shared component:

- Text input + portaled dropdown (same `createPortal` + `getBoundingClientRect`
  positioning pattern already proven in `client/src/components/ActionMenu.jsx`,
  so it isn't clipped by any `overflow-x-auto` ancestor).
- Props: `options` (`{value, label, group, meta}[]`), `value`, `onChange`,
  `placeholder`, `groupBy` (optional, renders section headers — needed by
  Phase E's private/group/channel/bot split).
  Client-side substring filter on `label`/`meta` as the user types; keyboard
  nav (Up/Down/Enter/Escape); click-outside close reusing `ActionMenu`'s
  existing listener pattern.
- Not a new dependency — plain React, matches the codebase's existing
  hand-rolled-component convention (no combobox library in `package.json`
  today, and this repo doesn't reach for one elsewhere).

## Phase D — Compose recipient search UI (item 1)

File: `client/src/pages/Compose.jsx`.

Replace the plain `<select>` panels for `contact`, `group`, `local_contact`,
`contact_group`, `channel`, and the Telegram chat picker (`:656-1070`, per
target type) with `SearchableSelect`, grouped/labelled by kind where a picker
already mixes categories (e.g. channel picker shows subscriber count in
`meta`). `targetType`/`target` state and the `GET /compose` payload shape are
unchanged — this is a UI-layer swap, not a data-layer change. The `jid`
free-text panel and the `intl-tel-input` custom-phone panel stay as-is (a
search dropdown doesn't apply to freeform input).

## Phase E — Telegram chat grouping + bot detection (item 2)

Files: `client/src/pages/Telegram.jsx`,
`src/services/telegramUserClient.js`, `src/models/TelegramUserChat.js`,
`src/dto/telegram.js`.

- Bot-side chats (`TelegramChat.type`: `private`/`group`/`supergroup`/
  `channel` — already modeled) and personal-account chats
  (`TelegramUserChat.type`: `user`/`group`/`channel` today) get a filter-chip
  row (All / Private / Groups / Channels[/ Bots for personal]) above each
  `DataTable`, using `SearchableSelect`'s `groupBy` or a simple client-side
  filter — the type data already exists for the bot side.
- For the personal account, Telegram has no separate "bot" chat type today —
  a bot is just a `user` dialog. MTProto's `User` entity carries a `.bot`
  flag; `telegramUserClient.js`'s dialog-sync loop (where `TelegramUserChat`
  docs are upserted) needs to read that flag and persist a new `isBot`
  boolean field (schema addition in `TelegramUserChat.js`, surfaced through
  `toTelegramUserChatDto` in `src/dto/telegram.js`) so `type: "user"` splits
  into "Private" vs "Bots" chips client-side.

## Phase F — Move Telegram connection into Settings (item 3)

Files: `client/src/pages/Settings.jsx`, `client/src/pages/Telegram.jsx`,
`src/controllers/telegramController.js` (`showTelegram`).

- New "Connected accounts" section in `Settings.jsx`, alongside the existing
  Account/Password cards: a WhatsApp row (status badge sourced the same way
  `DashboardLayout.jsx` already does via `useWhatsAppSession()`, linking to
  the existing `/session` page — no logic duplication) and a Telegram row.
- Telegram row is a segmented Bot / Personal account choice. The bot
  connect/disconnect form moves here verbatim from `Telegram.jsx`
  (`connectBot`/`disconnectBot`, `:229-257`, and the connect `<dialog>`,
  `:1189-1236`). The personal-account phone→code→2FA login flow moves here
  verbatim too (`Telegram.jsx:940-1088`).
- "Personal account" is only offered when the server has
  `TELEGRAM_API_ID`/`TELEGRAM_API_HASH` configured. Since no config flag
  reaches the client today, extend `showTelegram`'s existing response
  (`GET /telegram`, already fetched on page load) with one new boolean:
  `personalAccountAvailable: Boolean(config.telegram.apiId && config.telegram.apiHash)`
  — no secrets exposed, just a capability flag, computed from the same
  `config.telegram` object `telegramUserClient.js` already reads.
- `Telegram.jsx` keeps its `compose`/`chats`/`links`/`messages` tabs (usage,
  not connection management) and the "Your chats"/"Send as yourself" panel,
  now merged into the grouped chat view from Phase E rather than living only
  under a separate "personal" tab — drop that tab, fold personal-account
  chats into the main "Chats" tab (bot chats and personal chats shown
  together, each tagged "via bot"/"via personal account"), and let Compose's
  send flow pick which identity to send from when both are connected.

## Phase G — Telegram campaigns, bot + personal, with channel support (items 5, 6)

Files: `src/models/Campaign.js`, `src/services/campaign.js`,
`src/controllers/campaignController.js`, `client/src/pages/Campaign.jsx`,
`src/queues/telegramQueue.js`, `src/workers/telegramProcessor.js`,
`src/workers/runtime.js`, `src/events/channels.js`.

This is the largest phase, reusing the existing WhatsApp campaign machinery
end to end rather than building a parallel system:

- **Model**: add `platform: {type: String, enum: ["whatsapp","telegram"], default: "whatsapp"}`
  and `telegramIdentity: {type: String, enum: ["bot","personal"]}` to
  `Campaign.js`. `recipients[].jid` is reused as-is for the Telegram chat id
  (already a schema-free `String`, no format enum) — no migration needed,
  existing WhatsApp campaigns are unaffected (default `platform: "whatsapp"`).
- **Recipient sourcing**: `showCampaigns` (`campaignController.js`) additionally
  fetches `TelegramChat` (bot) and `TelegramUserChat` (personal) lists plus
  `telegramConnected`/`personalConnected` flags, mirroring how it already
  fetches `waGroups`/`waContacts`. Channel-type chats
  (`TelegramChat.type === "channel"` / `TelegramUserChat.type === "channel"`)
  are just another row in these lists — no special-casing needed, since the
  directory already tags type; this is what makes item 6 (channels for
  campaigns) fall out for free once the picker consumes the full list rather
  than filtering channels out.
- **Client**: `Campaign.jsx` gets a platform toggle (WhatsApp / Telegram) at
  the top; Telegram mode adds the Bot/Personal identity choice (disabled with
  a hint if that identity isn't connected) and swaps the recipient picker's
  source list + grouping (reusing Phase C's `SearchableSelect`/`groupBy`
  instead of the current one-off checkbox list). `messageType: "album"` and
  the `ptt` checkbox are hidden in Telegram mode (mirrors the same guard
  already enforced for Telegram in `Compose.jsx`/`dashboardController.js`
  from the prior session).
- **Queueing — bot path**: add `addTelegramCampaignBatch(campaignId, recipients, messageData, delays)`
  to `telegramQueue.js`, mirroring `addCampaignBatch` in `messageQueue.js`
  (same `campaign-batch` job name, same `tg-campaign-<id>-<index>` deterministic
  jobId, same 3-attempts/fixed-60s override). `queueCampaign` in
  `campaign.js` branches on `campaign.platform` to call this instead of
  `addCampaignBatch` when `platform === "telegram"`.
- **Queueing — personal path**: same `addTelegramCampaignBatch`, tagged
  `data.identity: "personal"` on each job, still going through the `telegram`
  BullMQ queue (no new queue needed — `telegramQueue.js` already runs at
  higher concurrency and has no WhatsApp-style ban-safety throttle, but
  personal-account campaigns still use the same `delayMinSeconds`/
  `delayMaxSeconds` dribble as WhatsApp campaigns for the same ban-risk
  reason, reusing `buildCampaignDelays` from `services/workingHours.js`
  unchanged).
- **Processing**: `telegramProcessor.js` currently branches only on
  `data.type` (text/media), with no `job.name` switch. Add one: default
  (today's single-send behavior, unchanged) vs `case "campaign-batch"` →
  branch again on `data.identity`. `"bot"` reuses the existing
  `callApi`/`callApiWithFile` send logic (extracted into a shared helper so
  it isn't duplicated). `"personal"` dynamically imports
  `telegramUserClient.js` (same pattern already used in `runtime.js`'s
  command-queue wiring) and calls its existing send function with the
  recipient's stored `TelegramUserChat.inputPeer`. Both branches call
  `updateRecipientStatus(campaignId, recipientIndex, ...)` from
  `services/campaign.js` unchanged (it's already platform-agnostic — only
  needs a campaign id and index) and publish a new
  `CHANNELS.TELEGRAM_CAMPAIGN_PROGRESS` (`"tg:campaign:progress"`) channel,
  added to `events/channels.js` alongside the existing `wa:campaign:progress`.
- **Runtime guard**: `runtime.js`'s `telegramWorker.on("completed"/"failed", ...)`
  handlers need the same `if (job.name !== "campaign-batch")` exclusion
  `messageWorker`'s handlers already have, so campaign jobs aren't also
  double-processed as if they were singular `TelegramMessage` docs.
- **Client progress**: `Campaign.jsx`'s existing socket listener for
  `wa:campaign:progress` adds a second `socket.on("tg:campaign:progress", ...)`
  sharing the same handler (identical `{campaignId, sentCount, failedCount, ...}`
  payload shape).

## Phase H — Unified Queue page (item 7, queue half)

Files: `src/controllers/dashboardController.js` (`showQueue`),
`src/dto/job.js`, `client/src/pages/Queue.jsx`.

- Add a `toTelegramJobDto`-style mapper (new function, same file or a small
  addition to `dto/job.js`) that reshapes a `TelegramMessage` doc into the
  **same dual-spelling row shape** `toJobDto` already produces
  (`job_id`/`jobId`, `recipient_name`/`recipientName` ← `chatLabel`,
  `max_attempts`, `created_at`, etc.), plus a new `platform: "whatsapp"|"telegram"`
  field added to both mappers' output.
- `showQueue` fetches both `getJobs(...)` (unchanged, WhatsApp) and the
  equivalent Telegram query (reusing whatever `telegramController.js`'s
  `getMessages` already queries), tags each with `platform`, merges the two
  arrays, sorts by `created_at` desc, then applies the existing
  page/limit slicing in JS. (A single cross-collection Mongo query via
  `$unionWith` would be the "correct at scale" version, but at this app's
  single-operator scale an in-memory merge of two bounded, already-indexed
  queries is simpler and carries no real behavioral risk — noted here as a
  deliberate simplification, not an oversight.)
- `Queue.jsx`'s `FILTERS` row gets a platform filter alongside the existing
  status filter; `JobRow` gets a small platform icon/badge next to the
  existing type badge. No other UI restructuring — the table, actions, and
  reschedule/cancel/delete flows stay as they are (cancel/delete for a
  Telegram row route to the existing `/telegram/messages/:jobId/cancel`
  endpoint instead of `/queue/:jobId/cancel`, selected client-side by the
  row's `platform`).

## Phase I — Unified Calendar (item 7, calendar half)

File: `src/services/calendar.js`.

- `getCalendarEvents` currently reads only `MessageQueue`. Add a parallel
  bounded query against `TelegramMessage` for the same `[from, to]` window
  (mirrors the WhatsApp query's shape — `scheduleAt` range, same projection
  idea), map through a new small `toCalendarEvent`-equivalent for Telegram
  rows, tag `extendedProps.platform`, and concatenate before returning.
  Recurring-series projection (`projectedCalendarJobs`) is WhatsApp-specific
  (Telegram messages don't have a recurrence field) so it only ever runs
  against the WhatsApp job list, unchanged.
- `client/src/pages/Calendar.jsx` gets a platform filter chip row next to the
  existing status filter row (same pattern, `activeStatus`-style state), and
  the day-detail modal's icon picks WhatsApp/Telegram based on
  `extendedProps.platform`.

## Phase J — Session-required UX gating (added after initial review)

Files: new `client/src/components/ConnectionGate.jsx`,
`client/src/pages/Compose.jsx`, `client/src/pages/Campaign.jsx`,
`client/src/pages/Telegram.jsx`.

**What's actually true today, checked in code first:** WhatsApp compose is
*not* blocked while disconnected, and that's intentional —
`messageProcessor.js` throws `"WhatsApp is not connected"` and BullMQ retries
with backoff until the worker reconnects (documented in `CLAUDE.md`), so
scheduling a message for later while offline is legitimate and already
works. `Compose.jsx:502-518` already shows a "Device Disconnected — queued
until reconnection" banner. So a hard lock on the whole form would be a
regression, not a fix, for the scheduled-message case.

The real gap is narrower and about clarity, not capability:

- **Never-connected vs. temporarily-offline are currently shown identically.**
  If WhatsApp has *never* been connected, `contacts`/`groups`/`channels` are
  all empty arrays — the picker just silently has nothing in it, with no
  explanation. That case should hard-block with a clear "Connect WhatsApp to
  get started" empty state (there's genuinely nothing useful to do yet),
  while "was connected, temporarily offline" keeps today's soft
  banner-and-queue behavior.
- **Immediate (non-scheduled) sends give no feedback that they'll actually
  wait.** When disconnected and no schedule is set, the submit button should
  read something like "Queue — WhatsApp is offline" instead of "Send Now", so
  the user isn't left assuming it went out immediately.
- Same two-tier treatment applies to Telegram: `Compose.jsx`'s Telegram
  section and `Telegram.jsx`'s own compose tab (which already soft-disables
  its submit button via `disabled={busy || !connected || ...}`,
  `Telegram.jsx:630`) get the "never connected" hard-lock treatment when
  neither the bot nor the personal account has ever been connected, and
  `Campaign.jsx`'s recipient pickers (both platforms, once Phase G lands) get
  the same gate for consistency.

Build one reusable `ConnectionGate` component (banner-or-lock, taking
`connected`, `everConnected`, a title/message, and a CTA link) rather than
hand-rolling the same pattern four times, and swap `Compose.jsx`'s existing
inline banner (`:502-518`) to use it as the first call site.

---

## Verification

- `npm test` after each phase (existing 29-suite/156-test baseline must stay
  green; new tests are not explicitly requested, so no new test files are
  planned unless something here turns out to need one to verify correctness
  — e.g. the new `toTelegramJobDto`/calendar-merge mappers are pure functions
  worth a quick unit test).
- `npm run build:css` after the Phase A theme-variable change, then visually
  diff a card/table/modal in dark mode.
- `npx vite build` after each client-side phase to catch compile errors early.
- Attempt live browser verification via the Claude-in-Chrome tools against a
  temporary dev instance (as in the prior session) for the highest-risk UI
  changes — the new `SearchableSelect` component, the restructured
  Telegram.jsx tabs, and the Settings "Connected accounts" section. If the
  extension isn't connected (it wasn't last session), fall back to
  `curl`-based endpoint checks against a temporary instance plus a successful
  build, and say so explicitly rather than claiming visual confirmation.
- No live end-to-end test of the personal-account Telegram _campaign_ send
  path is possible without a real second Telegram identity to receive
  messages — same caveat as the personal-account login flow from the prior
  session. Bot-path campaign sending can be smoke-tested against a real test
  bot/chat if the user has one configured.

claude --resume 15054c20-4fc9-40cc-bbda-d6cd7b65df3c
