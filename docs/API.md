# WhatsApp Scheduler API Documentation

> **Base URL:** `http://your-server:3000/api/v1`

## Authentication

All public API endpoints require an API key passed in the `X-API-Key` header.

```bash
curl -X GET http://localhost:3000/api/v1/templates \
  -H "X-API-Key: wask_your_api_key_here"
```

### Obtaining an API Key

API keys are managed through the **Dashboard > API Access** page. Creating a key requires admin password verification. Once created, the full key is shown **only once** — save it immediately.

---

## Response Format

All responses follow this structure:

**Success:**

```json
{
  "success": true,
  "data": { ... },
  "message": "Optional success message"
}
```

**Error:**

```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable error message"
  }
}
```

---

## Error Codes

| Code                  | HTTP Status | Description                         |
| --------------------- | ----------- | ----------------------------------- |
| `VALIDATION_ERROR`    | 400         | Invalid request parameters          |
| `UNAUTHORIZED`        | 401         | Missing or invalid API key          |
| `FORBIDDEN`           | 403         | Access denied                       |
| `NOT_FOUND`           | 404         | Resource not found                  |
| `CONFLICT`            | 409         | Action conflicts with current state |
| `RATE_LIMITED`        | 429         | Too many requests                   |
| `INTERNAL_ERROR`      | 500         | Server error                        |
| `SERVICE_UNAVAILABLE` | 503         | WhatsApp disconnected               |

---

## Endpoints

### Messages

#### Send Message (Immediate)

Send a text or media message immediately.

```
POST /messages/send
```

**Headers:**

- `X-API-Key: wask_...` (required)
- `Content-Type: application/json` or `multipart/form-data` (for media)

**Body (JSON - Text Message):**

```json
{
  "to": "1234567890",
  "message": "Hello from the API!"
}
```

**Body (Form Data - Media Message):**

```
to: 1234567890
type: image
caption: Check this out!
media: [file upload]
```

| Field     | Type   | Required  | Description                                                 |
| --------- | ------ | --------- | ----------------------------------------------------------- |
| `to`      | string | ✅        | Phone number or JID                                         |
| `message` | string | For text  | Message content                                             |
| `type`    | string | No        | `text`, `image`, `video`, `audio` (auto-detected for media) |
| `caption` | string | No        | Caption for media messages                                  |
| `media`   | file   | For media | The media file to send                                      |

**Response (201):**

```json
{
  "success": true,
  "data": {
    "jobId": "abc123-...",
    "status": "pending",
    "scheduledAt": null
  },
  "message": "Message queued"
}
```

---

#### Schedule Message

Schedule a message for later delivery.

```
POST /messages/schedule
```

**Body:**

```json
{
  "to": "1234567890",
  "message": "Reminder: Meeting at 3 PM",
  "scheduleAt": "2026-01-20T15:00:00Z",
  "recurrence": "daily"
}
```

| Field        | Type     | Required | Description                            |
| ------------ | -------- | -------- | -------------------------------------- |
| `to`         | string   | ✅       | Phone number or JID                    |
| `message`    | string   | ✅       | Message content                        |
| `scheduleAt` | ISO 8601 | ✅       | When to send                           |
| `recurrence` | string   | No       | `daily`, `weekly`, `monthly`, `yearly` |

**Response (201):**

```json
{
  "success": true,
  "data": {
    "jobId": "abc123-...",
    "status": "scheduled",
    "scheduledAt": "2026-01-20T15:00:00Z"
  },
  "message": "Message scheduled"
}
```

---

#### Get Message Status

```
GET /messages/:jobId
```

**Response (200):**

```json
{
  "success": true,
  "data": {
    "job_id": "abc123-...",
    "jid": "1234567890@s.whatsapp.net",
    "type": "text",
    "status": "completed",
    "created_at": "2026-01-17T10:00:00Z",
    "processed_at": "2026-01-17T10:00:05Z"
  }
}
```

---

#### Cancel Message

Cancel a pending or scheduled message.

```
DELETE /messages/:jobId
```

**Response (200):**

```json
{
  "success": true,
  "data": { "jobId": "abc123-...", "status": "cancelled" },
  "message": "Message cancelled"
}
```

---

### Templates

#### List Templates

```
GET /templates
```

**Response (200):**

```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "title": "Welcome Message",
      "type": "text",
      "content": "Hello {{name}}, welcome to our service!"
    }
  ]
}
```

---

#### Send Template

Send a template with variable substitution.

```
POST /templates/:id/send
```

**Body:**

```json
{
  "to": "1234567890",
  "variables": {
    "name": "John",
    "code": "ABC123"
  },
  "scheduleAt": null
}
```

| Field        | Type     | Required | Description                                     |
| ------------ | -------- | -------- | ----------------------------------------------- |
| `to`         | string   | ✅       | Recipient phone number                          |
| `variables`  | object   | No       | Key-value pairs for `{{variable}}` substitution |
| `scheduleAt` | ISO 8601 | No       | Optional scheduling                             |

**Response (201):**

```json
{
  "success": true,
  "data": {
    "jobId": "abc123-...",
    "status": "pending",
    "content": "Hello John, welcome to our service!"
  },
  "message": "Template message queued"
}
```

---

## Rate Limiting

Each API key has a configurable rate limit (default: **100 requests/minute**). When exceeded:

```json
{
  "success": false,
  "error": {
    "code": "RATE_LIMITED",
    "message": "Rate limit exceeded",
    "details": { "limit": 100, "window": "1m" }
  }
}
```

---

## Best Practices

1. **Store your API key securely** — treat it like a password.
2. **Handle 503 errors** — retry with exponential backoff when WhatsApp is disconnected.
3. **Use scheduling** — avoid sending bursts; space out messages.
4. **Monitor usage** — check your key's usage count in the dashboard.

---

## Quick Examples

### Send a Text Message (curl)

```bash
curl -X POST http://localhost:3000/api/v1/messages/send \
  -H "X-API-Key: wask_abc123..." \
  -H "Content-Type: application/json" \
  -d '{"to": "1234567890", "message": "Hello!"}'
```

### Send an Image (curl)

```bash
curl -X POST http://localhost:3000/api/v1/messages/send \
  -H "X-API-Key: wask_abc123..." \
  -F "to=1234567890" \
  -F "caption=Check this out!" \
  -F "media=@/path/to/image.jpg"
```

### Send Template with Variables (JavaScript)

```javascript
const response = await fetch("http://localhost:3000/api/v1/templates/1/send", {
  method: "POST",
  headers: {
    "X-API-Key": "wask_abc123...",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    to: "1234567890",
    variables: { name: "Alice", code: "XYZ-999" },
  }),
});

const data = await response.json();
console.log(data);
```

### Schedule a Daily Reminder (Python)

```python
import requests

response = requests.post(
    'http://localhost:3000/api/v1/messages/schedule',
    headers={'X-API-Key': 'wask_abc123...'},
    json={
        'to': '1234567890',
        'message': 'Daily reminder: Check your tasks!',
        'scheduleAt': '2026-01-20T09:00:00Z',
        'recurrence': 'daily'
    }
)

print(response.json())
```
