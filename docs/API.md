# WA Scheduler API Reference

WA Scheduler exposes an API-key-authenticated surface for sending WhatsApp
messages, polls, interactive menus and status updates, for running campaigns,
and for receiving webhooks when something happens.

```text
https://your-host.example.com/api/v1
```

Dashboard endpoints under `/api/*` (without `/v1`) are private browser
endpoints and are **not** part of this API. They require a session cookie and
reject requests that do not come from the app's own front end.

## Contents

- [Authentication](#authentication)
- [IP allowlisting](#ip-allowlisting)
- [Response envelope](#response-envelope)
- [Rate limits](#rate-limits)
- [Session](#session)
- [Messages](#messages)
- [Polls](#polls)
- [Interactive messages](#interactive-messages)
- [Editing and recalling](#editing-and-recalling)
- [Status updates](#status-updates)
- [Campaigns](#campaigns)
- [Templates](#templates)
- [Webhooks](#webhooks)
- [Integration guidance](#integration-guidance)

---

## Authentication

Create a key from **Dashboard → API Access**. The complete value is shown once
and starts with `wask_`. Only a hash is stored, so a lost key must be
regenerated rather than recovered.

Send it in every request:

```http
X-API-Key: wask_your_api_key
```

A key can carry an expiry date, a total request budget, a per-minute rate
limit, an active/inactive flag, and an IP allowlist.

## IP allowlisting

A key may be restricted to a list of addresses or CIDR ranges. Both IPv4 and
IPv6 are supported:

```text
203.0.113.7
203.0.113.0/24
2001:db8::/32
```

An empty list means no restriction. A request from outside every rule is
rejected with `UNAUTHORIZED`.

This is checked against the connecting address, not against a header the caller
supplies. An earlier version of this API compared the `Origin` header, which is
not a security control: anyone holding a stolen key sends the expected value
from curl and passes. If the app runs behind a proxy or load balancer, the
`TRUST_PROXY` setting has to be correct, or every request appears to come from
the balancer and the allowlist either blocks everything or allows everything.

## Response envelope

Success:

```json
{
  "success": true,
  "data": {},
  "message": "Optional description"
}
```

Error:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable description"
  }
}
```

| Code | Status | Meaning |
| --- | ---: | --- |
| `VALIDATION_ERROR` | 400 | A field or uploaded file is invalid |
| `UNAUTHORIZED` | 401 | Key missing, invalid, expired, disabled, over budget, or from a disallowed address |
| `NOT_FOUND` | 404 | The job, campaign or template does not exist |
| `CONFLICT` | 409 | The requested state transition is not allowed |
| `RATE_LIMITED` | 429 | The key exceeded its per-minute rate |
| `SERVICE_UNAVAILABLE` | 503 | Immediate delivery was requested while WhatsApp was disconnected |
| `INTERNAL_ERROR` | 500 | An unexpected server or queue error |

## Rate limits

Two limits apply, and they are not the same thing:

- **Your key's limit**, configured per key, returned as `RATE_LIMITED` with the
  configured limit in `error.details`.
- **WhatsApp's tolerance**, which is not negotiable. The send queue runs one
  message at a time at a maximum of 30 per minute with jitter, regardless of
  how fast you enqueue. Sending faster than that is what gets an account
  banned, so accepting your request quickly is not the same as delivering
  quickly. A campaign of 1,000 recipients takes at least half an hour.

## Session

### Connection state

`GET /session`

```bash
curl https://your-host.example.com/api/v1/session \
  --header "X-API-Key: wask_your_api_key"
```

```json
{
  "success": true,
  "data": {
    "status": "connected",
    "connected": true,
    "phoneNumber": "201001234567",
    "name": "Support",
    "lastConnected": "2026-08-05T10:00:00.000Z",
    "directorySyncing": false
  }
}
```

`directorySyncing` matters: while it is `true` the worker holds sends back
while it reads contacts and groups, which is otherwise indistinguishable from a
stuck queue.

## Messages

### Send a text message

`POST /messages/send`

```bash
curl --request POST https://your-host.example.com/api/v1/messages/send \
  --header "X-API-Key: wask_your_api_key" \
  --header "Content-Type: application/json" \
  --data '{
    "to": "201001234567",
    "message": "Hello from the API"
  }'
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `to` | string | Yes | International phone number or explicit WhatsApp JID |
| `message` | string | Yes | Text content |
| `type` | string | No | Defaults to `text` |
| `scheduleAt` | ISO 8601 | No | Future delivery time |
| `recurrence` | string | No | `daily`, `weekly`, `monthly`, `yearly` |

Text uses the app's canonical markdown — `**bold**`, `__italic__`,
`~~strike~~`, `` `code` ``, and fenced code blocks — and is converted to
WhatsApp's own syntax at send time.

Response: HTTP 201

```json
{
  "success": true,
  "data": {
    "jobId": "07dd7178-93cd-4c42-9509-cf650d7b09f7",
    "status": "pending",
    "scheduledAt": null,
    "createdAt": "2026-08-05T20:00:00.000Z"
  },
  "message": "Message queued"
}
```

### Send media

`POST /messages/send` with `multipart/form-data`:

```bash
curl --request POST https://your-host.example.com/api/v1/messages/send \
  --header "X-API-Key: wask_your_api_key" \
  --form "to=201001234567" \
  --form "type=image" \
  --form "caption=Quarterly report" \
  --form "media=@./report.png"
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `media` | file | Yes | One uploaded file, 50 MB maximum |
| `type` | string | No | `image`, `video`, `audio`, `document`; inferred from MIME when omitted |
| `caption` | string | No | Caption for image, video or document |
| `ptt` | boolean | No | Send supported audio as a voice note |

### Schedule a message

`POST /messages/schedule` — same body as `/messages/send`, with `scheduleAt`
required.

### Read job status

`GET /messages/{jobId}`

States: `pending`, `scheduled`, `processing`, `completed`, `failed`,
`cancelled`. The response also carries the attempt count, the latest error, the
recipient, and the message type.

Queuing success is not delivery. Either poll this endpoint or subscribe to the
`message.sent` / `message.failed` [webhooks](#webhooks).

### Cancel a queued job

`DELETE /messages/{jobId}`

Only `pending` and `scheduled` jobs can be cancelled; anything else returns
HTTP 409. This removes the job — it does not unsend a delivered message. For
that, see [recalling](#editing-and-recalling).

## Polls

`POST /messages/poll`

```bash
curl --request POST https://your-host.example.com/api/v1/messages/poll \
  --header "X-API-Key: wask_your_api_key" \
  --header "Content-Type: application/json" \
  --data '{
    "to": "201001234567",
    "name": "Which day works best?",
    "options": ["Monday", "Wednesday", "Friday"],
    "selectableCount": 1
  }'
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `to` | string | Yes | Phone number or JID |
| `name` | string | Yes | The question |
| `options` | string[] | Yes | 2–12 options, all distinct |
| `selectableCount` | number | No | How many a voter may pick; defaults to 1 |
| `scheduleAt` | ISO 8601 | No | Future delivery time |

Options must be unique: WhatsApp keys a vote by the option text, so duplicates
make the tally ambiguous rather than merely untidy.

## Interactive messages

`POST /messages/interactive`

Two formats. Both are relayed as native-flow messages, which WhatsApp accepts
from a normal account.

### Buttons

```bash
curl --request POST https://your-host.example.com/api/v1/messages/interactive \
  --header "X-API-Key: wask_your_api_key" \
  --header "Content-Type: application/json" \
  --data '{
    "to": "201001234567",
    "type": "buttons",
    "title": "Your order",
    "body": "Order #1042 is ready for pickup.",
    "footer": "Support",
    "buttons": [
      { "type": "reply", "id": "confirm", "text": "On my way" },
      { "type": "url", "text": "Track", "url": "https://example.com/t/1042" },
      { "type": "call", "text": "Call us", "phoneNumber": "+201000000000" },
      { "type": "copy", "text": "Copy code", "copyCode": "PICKUP-1042" }
    ]
  }'
```

| Button type | Extra field | Notes |
| --- | --- | --- |
| `reply` | `id` | At most **3** per message |
| `url` | `url` | Must be http or https |
| `call` | `phoneNumber` | |
| `copy` | `copyCode` | Copies the code to the recipient's clipboard |

The cap of three applies to quick replies only — call-to-action buttons do not
count against it. For more than three choices, use a list menu.

### List menu

```bash
curl --request POST https://your-host.example.com/api/v1/messages/interactive \
  --header "X-API-Key: wask_your_api_key" \
  --header "Content-Type: application/json" \
  --data '{
    "to": "201001234567",
    "type": "list",
    "body": "Pick a service",
    "buttonText": "Open menu",
    "footer": "Support",
    "sections": [
      {
        "title": "Design",
        "rows": [
          { "id": "logo", "title": "Logo", "description": "Brand mark" },
          { "id": "web", "title": "Website" }
        ]
      }
    ]
  }'
```

At most 10 sections and 10 rows per section. Row ids must be unique across the
**whole** message, not merely within a section — the id is what comes back when
the recipient chooses.

A malformed interactive payload fails *silently* on WhatsApp: the message
arrives with the buttons stripped and no error anywhere. That is why this
endpoint validates the shape before queuing and rejects it with
`VALIDATION_ERROR` rather than accepting it.

Interactive messages cannot be sent to a WhatsApp channel (`@newsletter`).

These endpoints target WhatsApp. The dashboard can also send all three formats
to Telegram, where a poll becomes `sendPoll`, link and copy buttons become an
inline keyboard, and quick replies and list rows become a reply keyboard.

## Editing and recalling

WhatsApp allows both, inside its own windows. Past the window the server
accepts the request and silently does nothing, so this API refuses it instead
of reporting a success that never happened.

| Operation | Window |
| --- | --- |
| Edit a delivered message | 15 minutes |
| Delete for everyone | 48 hours |

### Edit

`PATCH /messages/{jobId}`

```bash
curl --request PATCH https://your-host.example.com/api/v1/messages/JOB_ID \
  --header "X-API-Key: wask_your_api_key" \
  --header "Content-Type: application/json" \
  --data '{ "text": "Corrected text" }'
```

If the message is **still queued**, this rewrites it before it is sent and the
recipient never sees an edit marker. If it has **already been delivered**, this
edits it on WhatsApp and the recipient sees it marked as edited. The response
says which happened:

```json
{ "success": true, "data": { "jobId": "…", "mode": "sent" } }
```

`mode` is `queued` or `sent`. Use `caption` instead of `text` for media.

### Delete for everyone

`DELETE /messages/{jobId}/message`

Note the trailing `/message`: `DELETE /messages/{jobId}` cancels a *queued*
job, which is a different operation.

## Status updates

`POST /status` — posts a status ("story") visible to your contacts.

```bash
curl --request POST https://your-host.example.com/api/v1/status \
  --header "X-API-Key: wask_your_api_key" \
  --form "message=We are open until 10pm today"
```

```bash
curl --request POST https://your-host.example.com/api/v1/status \
  --header "X-API-Key: wask_your_api_key" \
  --form "caption=New arrivals" \
  --form "media=@./promo.jpg"
```

A status can be deleted for 24 hours after posting, from the dashboard's queue
page. It cannot be edited at all.

## Campaigns

A campaign is one message to many recipients, sent with randomized delays so
the pattern does not look automated.

### Create

`POST /campaigns`

```bash
curl --request POST https://your-host.example.com/api/v1/campaigns \
  --header "X-API-Key: wask_your_api_key" \
  --header "Content-Type: application/json" \
  --data '{
    "name": "August promo",
    "message": "**20% off** this week only.",
    "recipients": ["201001234567", "201009876543"],
    "delayMinSeconds": 5,
    "delayMaxSeconds": 15,
    "queue": false
  }'
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | Yes | Campaign name |
| `message` | string | Yes | Text content (canonical markdown) |
| `recipients` | array | Yes | Up to 5,000 phone numbers/JIDs, or `{ "jid": "…", "name": "…" }` objects |
| `delayMinSeconds` | number | No | Minimum gap between sends, default 3 |
| `delayMaxSeconds` | number | No | Maximum gap, default 8 |
| `scheduledStartTime` | ISO 8601 | No | When the first message should fire |
| `queue` | boolean | No | Start immediately. **Defaults to `false`** |
| `bypassWorkingHours` | boolean | No | Send outside the configured working hours |

`queue` defaults to false on purpose: creating a campaign by accident should
leave a draft to inspect, not several thousand messages already in flight.

Only text campaigns can be created through the API. Media campaigns need the
files uploaded first and are managed in the dashboard.

### Start a draft

`POST /campaigns/{id}/queue`

```json
{ "bypassWorkingHours": false }
```

Outside working hours this returns `VALIDATION_ERROR` unless
`bypassWorkingHours` is true.

### Read progress

`GET /campaigns/{id}?recipientLimit=200&recipientOffset=0`

```json
{
  "success": true,
  "data": {
    "id": "…",
    "name": "August promo",
    "status": "running",
    "totalRecipients": 2,
    "sentCount": 1,
    "failedCount": 0,
    "progressPercent": 50,
    "recipients": [
      { "index": 0, "jid": "…", "status": "sent", "sentAt": "…" },
      { "index": 1, "jid": "…", "status": "queued" }
    ],
    "recipientOffset": 0,
    "recipientTotal": 2
  }
}
```

Recipients are paginated (200 per page by default, 1,000 maximum). A campaign
can hold tens of thousands of entries.

## Templates

### List

`GET /templates`

### Render and send

`POST /templates/{id}/send`

```json
{
  "to": "201001234567",
  "variables": { "name": "Mona", "code": "ABC-123" },
  "scheduleAt": null
}
```

Values are substituted into `{{variable}}` placeholders.

## Webhooks

Instead of polling, have this server call you. Create an endpoint from
**Dashboard → Webhooks**, choose which events it wants, and store the signing
secret shown once at creation.

### Events

| Event | Fires when |
| --- | --- |
| `session.connected` | The WhatsApp socket came up |
| `session.disconnected` | It went down |
| `session.qr` | A new QR code is waiting in the dashboard |
| `message.sent` | A queued message reached WhatsApp |
| `message.failed` | A message failed after its last retry |
| `message.delivered` | The recipient's device acknowledged it |
| `message.read` | The recipient opened it |
| `campaign.started` | A campaign was queued |
| `campaign.progress` | One more recipient succeeded or failed |
| `campaign.completed` | Every recipient reached a terminal state |

### Request

```http
POST /your/endpoint HTTP/1.1
Content-Type: application/json
X-WA-Event: message.sent
X-WA-Delivery: 3f7c1c6a-…
X-WA-Timestamp: 1785000000
X-WA-Signature: sha256=8b1c…
```

```json
{
  "event": "message.sent",
  "deliveryId": "3f7c1c6a-…",
  "occurredAt": "2026-08-05T20:00:00.000Z",
  "data": {
    "jobId": "07dd7178-…",
    "jid": "201001234567@s.whatsapp.net",
    "type": "text",
    "messageId": "3EB0…",
    "source": "api"
  }
}
```

`data.messageId` on `message.sent` is what correlates it with the
`message.delivered` and `message.read` events that follow.

The `session.qr` payload deliberately contains no QR code. Anyone holding one
can pair their own device to the account.

### Verifying a delivery

Compute HMAC-SHA256 over `` `${timestamp}.${rawBody}` `` — the raw body bytes,
before any JSON parsing — and compare in constant time:

```javascript
import crypto from "node:crypto";

function verify(req, rawBody, secret) {
  const timestamp = req.headers["x-wa-timestamp"];
  const received = req.headers["x-wa-signature"] || "";

  // Reject anything older than five minutes, or a captured delivery can be
  // replayed forever.
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > 300) return false;

  const expected = `sha256=${crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex")}`;

  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

Use `crypto.timingSafeEqual`, not `===`: a string comparison returns early on
the first differing byte, which leaks the signature one byte at a time.

### Delivery behaviour

- Any 2xx is success. Anything else is a failure, including a redirect —
  redirects are never followed.
- Failures retry 6 times with exponential backoff starting at 5 seconds.
- A receiver that does not answer within 10 seconds is treated as down.
- An endpoint that fails 20 deliveries in a row is disabled automatically. Turn
  it back on from the dashboard once it is fixed.
- Answer quickly and do the work asynchronously. Your response time is inside
  our delivery timeout.
- Delivery is at-least-once. Use `deliveryId` to deduplicate.
- The destination must be a public address. Private, loopback and link-local
  addresses are refused, both when the URL is saved and again on every attempt.

## Integration guidance

- Keep API keys in a secret manager or a server-side environment variable.
  Never in browser JavaScript.
- Retry 429 and transient 5xx with exponential backoff and jitter.
- Keep the returned `jobId`. Queuing success does not prove delivery — a
  webhook or `GET /messages/{jobId}` does.
- The API accepts no idempotency key. If your caller might retry after an
  ambiguous network failure, deduplicate on your side before sending.
- Phone numbers are normalized to WhatsApp JIDs. Include the country code and
  omit punctuation.

Import
[WhatsApp_Scheduler_API.postman_collection.json](WhatsApp_Scheduler_API.postman_collection.json)
for ready-made requests covering everything above.
