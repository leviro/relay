# Public API Reference

WA Scheduler exposes a small API-key-authenticated surface for queuing messages
and rendering templates.

```text
http://localhost:3000/api/v1
```

Replace the origin with your HTTPS production URL. Dashboard endpoints under
`/api/*` are private browser endpoints and are not part of this API.

## Authentication

Create a key from **Dashboard → API Access**. The complete value is displayed
only once and starts with `wask_`.

Send it in every request:

```http
X-API-Key: wask_your_api_key
```

Keys can have an expiry, total usage limit, per-minute rate limit, active state,
and an allowlist. Browser callers are matched against the exact `Origin` header;
requests without that header fall back to the trusted client IP.

## Response envelope

Successful response:

```json
{
  "success": true,
  "data": {},
  "message": "Optional description"
}
```

Error response:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable description"
  }
}
```

Common error codes:

| Code | Status | Meaning |
| --- | ---: | --- |
| `VALIDATION_ERROR` | 400 | A field or uploaded file is invalid |
| `UNAUTHORIZED` | 401 | API key is missing, invalid, expired, disabled, or over its total limit |
| `NOT_FOUND` | 404 | Job or template does not exist |
| `CONFLICT` | 409 | The requested state transition is not allowed |
| `RATE_LIMITED` | 429 | The key exceeded its configured request rate |
| `SERVICE_UNAVAILABLE` | 503 | Immediate delivery was requested while WhatsApp was disconnected |
| `INTERNAL_ERROR` | 500 | An unexpected server or queue error occurred |

## Message endpoints

### Send an immediate text message

`POST /messages/send`

```bash
curl --request POST http://localhost:3000/api/v1/messages/send \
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

The number is normalized to a WhatsApp JID. For bare phone numbers, omit spaces
and punctuation when practical and include the country code.

Response: HTTP 201

```json
{
  "success": true,
  "data": {
    "jobId": "07dd7178-93cd-4c42-9509-cf650d7b09f7",
    "status": "pending",
    "scheduledAt": null,
    "createdAt": "2026-08-01T20:00:00.000Z"
  },
  "message": "Message queued"
}
```

### Send media

`POST /messages/send`

Use `multipart/form-data`:

```bash
curl --request POST http://localhost:3000/api/v1/messages/send \
  --header "X-API-Key: wask_your_api_key" \
  --form "to=201001234567" \
  --form "type=image" \
  --form "caption=Quarterly report" \
  --form "media=@./report.png"
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `to` | string | Yes | Phone number or JID |
| `media` | file | Yes | One uploaded media file |
| `type` | string | No | `image`, `video`, `audio`, or `document`; inferred from MIME when omitted |
| `caption` | string | No | Image/video/document caption |
| `ptt` | boolean/string | No | Send supported audio as a voice note |

The maximum accepted file size is 50 MB on this endpoint. A reverse proxy may
enforce a smaller limit.

### Schedule a text message

`POST /messages/schedule`

```bash
curl --request POST http://localhost:3000/api/v1/messages/schedule \
  --header "X-API-Key: wask_your_api_key" \
  --header "Content-Type: application/json" \
  --data '{
    "to": "201001234567",
    "message": "Daily reminder",
    "scheduleAt": "2027-01-20T09:00:00Z",
    "recurrence": "daily"
  }'
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `to` | string | Yes | Phone number or JID |
| `message` | string | Yes | Text content |
| `scheduleAt` | ISO 8601 string | Yes | Future delivery time, preferably including timezone/`Z` |
| `recurrence` | string/null | No | `daily`, `weekly`, `monthly`, or `yearly` |

This route schedules text messages. Use the dashboard when scheduled media or
albums are required.

### Read job status

`GET /messages/:jobId`

```bash
curl http://localhost:3000/api/v1/messages/JOB_ID \
  --header "X-API-Key: wask_your_api_key"
```

Common states are `pending`, `scheduled`, `processing`, `completed`, `failed`,
and `cancelled`. The response may also contain the attempt count, latest error,
processed time, recipient JID, message type, and source.

### Cancel a job

`DELETE /messages/:jobId`

```bash
curl --request DELETE http://localhost:3000/api/v1/messages/JOB_ID \
  --header "X-API-Key: wask_your_api_key"
```

Only pending or scheduled jobs can be cancelled. Processing/completed jobs
return HTTP 409.

## Template endpoints

### List templates

`GET /templates`

```bash
curl http://localhost:3000/api/v1/templates \
  --header "X-API-Key: wask_your_api_key"
```

### Render and send a template

`POST /templates/:id/send`

```bash
curl --request POST http://localhost:3000/api/v1/templates/TEMPLATE_ID/send \
  --header "X-API-Key: wask_your_api_key" \
  --header "Content-Type: application/json" \
  --data '{
    "to": "201001234567",
    "variables": {
      "name": "Mona",
      "code": "ABC-123"
    },
    "scheduleAt": null
  }'
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `to` | string | Yes | Phone number or JID |
| `variables` | object | No | Values substituted into `{{variable}}` placeholders |
| `scheduleAt` | ISO 8601 string/null | No | Optional future delivery time |

Template API delivery currently queues rendered text. Media-template campaigns
are managed in the dashboard.

## JavaScript example

```javascript
const response = await fetch(
  "https://scheduler.example.com/api/v1/messages/send",
  {
    method: "POST",
    headers: {
      "X-API-Key": process.env.WA_SCHEDULER_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      to: "201001234567",
      message: "Hello from an integration",
    }),
  },
);

const result = await response.json();
if (!response.ok || !result.success) {
  throw new Error(result.error?.message || `HTTP ${response.status}`);
}

console.log(result.data.jobId);
```

## Integration guidance

- Store API keys in a secret manager or server-side environment variable.
- Never expose a key in browser JavaScript unless its origin restrictions and
  risk profile have been deliberately reviewed.
- Treat HTTP 429 and transient 5xx responses with exponential backoff and
  jitter.
- Keep the returned `jobId`; queuing success does not by itself prove WhatsApp
  delivery.
- Poll the job endpoint or monitor the dashboard for terminal state.
- Use an idempotency layer in your integration if a caller might retry after an
  ambiguous network failure; the current API does not accept an idempotency key.

Import [WhatsApp_Scheduler_API.postman_collection.json](WhatsApp_Scheduler_API.postman_collection.json)
for ready-made public API requests.
