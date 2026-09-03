# Bots & Realtime

Telegram, WhatsApp (Baileys), and websockets. The shared problem: **the transport reconnects at the worst moment and its delivery guarantee is not what you'd assume**, so handlers must be idempotent and state must live outside the process.

Note the guarantees differ and pull in opposite directions:

| Transport | Default guarantee | Consequence |
|---|---|---|
| Telegram webhooks / Baileys | **at-least-once** — retried and replayed | dedupe, or the user is charged twice |
| Socket.IO | **at-most-once** — a message sent during a disconnect is simply lost, with no automatic retry | never use it as the only delivery path for anything that matters |

Socket.IO can be pushed toward at-least-once with acknowledgement callbacks, client-side retries, and server-side event persistence (its Connection State Recovery covers a short disconnect window only) — but that is something you build, not something you get.

## Contents
- [Universal bot rules](#universal-bot-rules)
- [Message deduplication](#message-deduplication)
- [Per-chat ordering and queues](#per-chat-ordering-and-queues)
- [Telegram](#telegram)
- [WhatsApp / Baileys](#whatsapp--baileys)
- [Conversation state](#conversation-state)
- [Rate limits and sending](#rate-limits-and-sending)
- [Media](#media)
- [Websockets / Socket.IO](#websockets--socketio)
- [Abuse and safety](#abuse-and-safety)

---

## Universal bot rules

- **[MUST] The handler must return fast.** Every platform has a delivery timeout and will retry if you don't respond. Acknowledge immediately, push the work to a queue, and reply when it's done. A handler that awaits a 20-second AI call inline will be redelivered — and now the user gets two answers.
- **[MUST] Handlers are idempotent.** Redelivery is normal, not exceptional.
- **[MUST] No state in module-level variables.** `const userStates = new Map()` dies on restart, and under PM2 cluster mode each of the N processes has a different copy — so the user's conversation randomly resets depending on which worker got the message. Redis or the database.
- **[SHOULD]** Never trust the message text as a command without validating the sender. Bot commands are public; `/admin_broadcast` is callable by anyone who guesses it.
- **[MUST]** Bot tokens and session credentials are secrets. Not in the repo, not in logs, not in error messages sent back to the chat.
- **[SHOULD]** Log message **metadata** on every inbound and outbound message — chat id, message id, type, direction, handler outcome, duration. Debugging a conversation without this is impossible. Message *content* is a separate decision: log it only where it's needed, redacted, with a stated retention period (see the safety section below).

## Message deduplication

**[MUST]** Persist processed message ids and check before acting — but **mark completion, not receipt**. The obvious one-liner loses messages:

```js
// BROKEN — if the process dies after this line, the redelivery is rejected
// and the message is never handled by anyone.
const fresh = await redis.set(`msg:${messageId}`, '1', 'NX', 'EX', 86400);
if (!fresh) return;
```

Claim with a short lease, complete with a long one:

```js
const key = `msg:${platform}:${messageId}`;
const claimed = await redis.set(key, 'processing', 'NX', 'EX', 120);  // short lease
if (!claimed) {
  const state = await redis.get(key);
  return state === 'done' ? undefined : undefined;   // done, or actively held elsewhere
}
try {
  await handle(message);
  await redis.set(key, 'done', 'EX', 86400);         // long TTL, only after success
} catch (err) {
  await redis.del(key);                              // release so redelivery can retry
  throw err;
}
```

A crash mid-handler leaves the short lease to expire, and the next redelivery picks it up. `done` blocks replays for a day.

**[SHOULD]** The cleaner architecture for anything non-trivial: the webhook handler does nothing but verify, push the message onto a **durable queue**, and return 200. Dedup, retries, and lease recovery then come from the queue layer (see `redis-bullmq-jobs.md`) instead of being hand-rolled per bot. The Redis lease above is the right answer only for a small single-process bot.

**[MUST]** Neither approach removes the need for idempotency inside the business operation itself — the same rule as everywhere else in this skill.

Without this: a Telegram webhook that times out gets retried and the user is charged twice. A Baileys reconnect replays recent messages and the bot answers each one again. Both happen in production regularly, and both look like "the bot is buggy" rather than a delivery-semantics problem.

TTL of a day is usually enough — long enough to cover retries, short enough not to grow unbounded.

## Per-chat ordering and queues

**[MUST]** Messages from one chat must be processed **in order and one at a time**. A user sending three messages quickly, handled concurrently, produces interleaved replies and corrupted conversation state.

- Use a queue keyed by chat id — BullMQ groups, or a per-chat lock, or a simple in-Redis mutex with a TTL.
- **Across chats**, concurrency is fine and desirable.
- **[SHOULD]** Debounce rapid consecutive messages from one user (wait ~1s for more) before processing — people send thoughts in three messages, and treating them as one turn produces much better behavior, especially with an AI backend.

## Telegram

**[SHOULD] Webhook over polling** for production: lower latency, no wasted requests, scales horizontally. Polling (`getUpdates`) is fine for local development and for environments with no public URL.

- **[MUST]** With polling, **exactly one process may poll.** Two instances polling the same bot fight over updates and each gets a random half — under PM2 cluster mode this is the default outcome and the symptom is "the bot replies sometimes". Run the poller as `instances: 1`, or switch to webhooks.
- **[MUST] Verify the webhook.** Set a `secret_token` when calling `setWebhook` and check the `X-Telegram-Bot-Api-Secret-Token` header on every request, or anyone who finds your URL can inject fake messages from fake users. Optionally also restrict to Telegram's IP ranges.
- **[MUST]** Respond `200` immediately. A non-2xx or a slow response causes Telegram to retry the update.
- `answerCallbackQuery` must be called for every callback query, even when you do nothing — otherwise the user's button spins for 30 seconds.
- **[SHOULD]** Escape user content in `MarkdownV2` — it has a long list of reserved characters and an unescaped `_` or `.` in a username makes the whole message fail to send with an opaque 400. HTML parse mode is more forgiving; prefer it, and escape `<`, `>`, `&`.
- Message text caps at 4096 characters; captions at 1024. Split long output rather than letting the send fail.
- Handle `edited_message` and `channel_post` explicitly or ignore them explicitly — the default of falling through to the text handler causes duplicate processing of edits.
- Deep links (`t.me/bot?start=payload`) are the clean way to carry context from a website into a chat; validate the payload, it's user-controlled.
- **[MUST]** For channel scraping/monitoring bots: the bot only sees what it's permitted to see. Building around a user account (MTProto userbot) to read channels the bot can't join is against Telegram's ToS for most uses and risks the account. Use the Bot API and legitimate channel membership.

## WhatsApp / Baileys

**[CONTEXTUAL]** Baileys is an unofficial reimplementation of the WhatsApp Web protocol. Say this plainly to the client rather than burying it: **accounts using it can be banned**, the protocol changes without notice, and it is not suitable for anything where an outage is unacceptable. The WhatsApp Business Cloud API is the supported path for commercial use and should be the default recommendation for a paying client. Use Baileys for personal automation and prototypes with eyes open.

If Baileys it is:

- **[MUST] Session persistence.** `useMultiFileAuthState` writes to disk; that directory must survive deploys and restarts, or the user re-scans the QR every time. On Docker, that's a volume. Better for multi-instance: a custom auth state backed by Redis or Mongo.
- **[MUST] Exactly one connection per session, ever.** Two processes using the same credentials will fight, desynchronize, and eventually invalidate the session — this is the single most common way people lose a Baileys deployment. Under PM2, that means `instances: 1` and `exec_mode: 'fork'` for the bot process, plus an application-level lock if there's any chance of overlap during a deploy.
- **[MUST] Reconnect handling** with the disconnect reason. Not all disconnects should reconnect:

```js
sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
  if (connection !== 'close') return;
  const code = lastDisconnect?.error?.output?.statusCode;
  if (code === DisconnectReason.loggedOut) {
    // Do NOT reconnect — credentials are dead. Clear state, alert a human, require a re-scan.
    return handleLoggedOut();
  }
  reconnectWithBackoff();   // exponential + jitter, with a cap
});
```

An unconditional reconnect loop on a logged-out session hammers WhatsApp's servers and is a good way to get the number blocked.

- **[MUST]** `saveCreds` on every `creds.update` event, or the session silently goes stale and dies on the next restart.
- **[MUST]** On reconnect, Baileys replays recent history — hence the deduplication section above. Also filter `key.fromMe` messages unless you want the bot answering itself, and ignore messages older than the process start time on the first sync.
- Message structure is deeply nested and inconsistent across types (`conversation`, `extendedTextMessage.text`, `imageMessage.caption`, `ephemeralMessage.message.*`, `viewOnceMessage`). Write one normalizer that extracts text/media/quoted-message from any shape, and use it everywhere — inline `msg.message.conversation` breaks the moment someone replies to a message.
- Groups: `remoteJid` ends in `@g.us`; the actual sender is `key.participant`. Using `remoteJid` as the user id in a group makes every group member share one conversation state.
- **[MUST]** Throttle sending hard. Bulk or rapid sending is the fastest route to a ban. Add randomized delays between messages, cap daily volume, and never send unsolicited messages — that's spam, and it's both a ban risk and a legal one.
- **[MUST]** Don't automate WhatsApp for cold outreach or marketing blasts. Beyond the ToS problem, unsolicited commercial messaging is regulated in most jurisdictions.

## Conversation state

- **[MUST]** In Redis with a TTL, keyed by `platform:chatId` (and `participant` for groups). Never in memory.
- **[SHOULD]** Model it as an explicit state machine (`idle → awaiting_email → awaiting_confirmation → done`) rather than a pile of flags. Nested `if` chains on booleans become unmaintainable at about the fourth step.
- **[MUST]** Every state needs an escape: a `/cancel` command, a timeout that resets, and a sane response to unexpected input. Users abandon flows constantly, and a bot stuck waiting for an email six days later is a bug report.
- Store the minimum. Bot state containing full user records is a privacy liability sitting in Redis with a TTL.
- Version the state shape, so a deploy that changes the flow doesn't crash on someone mid-conversation. Either migrate or reset gracefully.

## Rate limits and sending

- **[SHOULD]** Telegram: ~30 messages/second overall, ~1 message/second per chat, ~20/minute to a group. Exceeding it returns `429` with `retry_after` — honor it rather than retrying immediately.
- **[MUST]** Send through a rate-limited queue rather than calling the API directly from handlers. A broadcast loop with no limiter will hit 429 on message 40 and then retry-storm.
- Broadcasts: chunk them, spread over time, persist progress so a restart resumes, and handle per-user failures (blocked the bot, deleted account) by marking the user inactive instead of retrying forever.
- **[SHOULD]** Show a typing indicator for anything that takes more than a second; silence reads as "broken".
- Reply to the message being answered (quoted reply) in busy groups, or nobody knows what the bot is responding to.

## Media

- **[MUST]** Cap download size before downloading, not after. A bot that fetches whatever a user sends will eventually be sent a 2GB file.
- Validate the real type from magic bytes, not the declared mimetype.
- Stream to storage rather than buffering in memory — several concurrent media downloads is a reliable OOM.
- Delete temporary files in a `finally`. Bot servers fill their disks with orphaned `/tmp` media faster than anything else.
- Never re-serve user-uploaded media from your own domain without `Content-Disposition: attachment` and `nosniff`.

## Websockets / Socket.IO

- **[MUST] Authenticate on connect**, in the handshake, not in the first message. An unauthenticated socket that's allowed to sit connected and emit is an open door.
- **[MUST] Authorize every event**, not just the connection. Being connected doesn't entitle a client to `join('room:admin')` or to emit `order:update` for someone else's order. Check ownership per event, same as an HTTP endpoint.
- **[MUST]** Under PM2 cluster mode or multiple containers, sockets on different processes can't see each other — you need the Redis adapter, plus sticky sessions at nginx if you use the polling transport. Without both, messages reach only the users who happen to be on the same process, which looks like random message loss.
- Namespace and room design: room per user (`user:${id}`) and per resource, so broadcasts are targeted. A global broadcast filtered client-side leaks data.
- **[SHOULD]** Rate-limit inbound events per socket. A client emitting in a loop is a trivial DoS.
- Clean up on `disconnect`: leave rooms, clear timers, remove listeners, release any per-connection resources. Listener accumulation across reconnects is a classic memory leak.
- Cap payload size (`maxHttpBufferSize`) — the default allows large messages.
- Heartbeats/ping so dead connections are detected, and client-side reconnect with backoff.
- **[CONTEXTUAL]** For one-way server→client updates, Server-Sent Events are simpler than websockets and work through more proxies. Don't reach for Socket.IO when the requirement is "push a notification".
- nginx needs the `Upgrade`/`Connection` headers and `proxy_read_timeout` raised, or connections drop at 60s — see `deployment.md`.
- **[MUST]** Socket.IO's `cors` option applies to the **HTTP long-polling** transport, not to the WebSocket transport — browsers don't enforce CORS on WebSocket connections at all, so a correct `cors.origin` is **not** an origin restriction. To actually restrict who may connect, check `Origin` yourself in `allowRequest` (and authenticate in the handshake regardless).

## Abuse and safety

- **[MUST]** Rate-limit per user, not just globally — one abusive user shouldn't consume the whole budget, especially when each message costs an AI call or a third-party request.
- Block/ban list, checked before processing, with a way to appeal.
- **[MUST]** Never echo user input back into a context where it's interpreted — a chat message flowing into a shell command, a database query, or an AI system prompt. See `ai-integrations.md` for prompt injection.
- Log enough to investigate abuse, but not the full content of private conversations by default. State the retention policy if the bot is a product.
- Provide `/help`, `/stop`, and a way to delete data. For anything commercial in the EU or under Egypt's PDPL, that's a requirement, not a nicety.
