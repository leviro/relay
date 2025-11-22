# **WhatsApp Scheduler — Full Technical Specification (Markdown Prompt for Claude)**

## **📌 Objective**

Build a complete, production-ready **WhatsApp Scheduler System** using **Baileys v7** with a secure control panel, WebSocket QR rendering, retry connection logic, media sending, queue system, scheduled messages, API endpoints, SQLite storage, and full documentation.

The system must follow best practices for security, scalability, code quality, and open-source maintainability.

---

# ## 1. **Baileys v7 Requirement (VERY IMPORTANT)**

Before implementing any WhatsApp logic:

- Search the web for the **latest official Baileys v7 documentation**.
- Follow the updated **connection, authentication, event handlers, and session storage patterns**.
- Do _not_ use outdated Baileys v4/v5/v6 examples.

The project must be fully compatible with **Baileys v7**.

---

# ## 2. Session Management Using WebSockets

Create a dedicated **Session Management Web UI** that communicates with the backend via WebSocket.

### Features:

- Display the **QR code in real-time** when initializing the WhatsApp session.
- Show session status: `connecting`, `connected`, `disconnected`, `logged_out`, etc.
- Provide a **Logout button** that:

  - Fully terminates the session,
  - Deletes the session file from storage,
  - Emits a WebSocket event to update UI instantly,
  - Notifies the admin via Telegram (configurable).

- Allow _manual reconnect_ from the control panel when a session has been logged out.

---

# ## 3. Strong Retry Connection System

Implement a robust connection retry mechanism:

### Rules:

- Up to **5 retry attempts** maximum.
- Delay increases by **+5 seconds** each attempt:
  `0s → 5s → 10s → 15s → 20s`.
- If Baileys returns an error containing **"logged out"**:

  - Stop all reconnection attempts immediately.
  - Permanently delete the session.
  - Notify the admin via Telegram instantly.
  - Allow session recreation only from the admin panel.

This retry system must be fully isolated in its own module for clarity and maintenance.

---

# ## 4. Messages Queue System

All messages must go through a **Message Queue** to ensure reliability.

### Requirements:

- When sending fails (e.g., session offline), the job must be retried automatically.
- Queue entries stored in SQLite:

  ```
  id, jid, type, media, text, schedule_time, attempts, status, last_error
  ```

- Retry rules for sending (configurable):

  - Increasing delay between retries,
  - Mark job as failed after X attempts.

Use a lightweight, modular queue implementation (SQLite-backed queue or simple job scheduler).
Do _not_ rely on external services.

---

# ## 5. Post Management UI (EJS + TailwindCSS + DaisyUI + Alpine.js)

Create a modern, responsive, aesthetic UI with the following capabilities:

### Supported Media:

- Text
- Image
- Video
- Audio

### Message Target Options:

- Individual contact
- Group
- Channel
- Custom phone number (manual input)

### Data Fetching:

- Fetch contact list, group list, and channels from Baileys.
- Store them in SQLite to reduce frequent fetches.
- Add a **Refresh** button to update local cache.

### Event Listeners:

Watch for:

- Group join events
- Group leave events

Save changes to the database automatically.

---

# ## 6. Sending Logic & Scheduling

### Immediate Sending:

Send the message through the queue instantly.

### Scheduling:

- Allow selecting a date/time.
- Save schedule to DB.
- A background worker must execute scheduled messages at correct timestamps.
- Support timezone if possible.

---

# ## 7. Secure API Endpoint (with API Key)

Create a secure API endpoint for automated message sending:

### Endpoint:

```
POST /api/v1/send
```

### Payload:

```json
{
  "jid": "number or group or channel",
  "type": "text | image | video | audio",
  "media": "(optional upload or URL)",
  "text": "(optional message text)",
  "schedule_at": "(optional ISO date-time)"
}
```

### Requirements:

- API must be locked behind `x-api-key`.
- Include validation, rate limiting, and proper error handling.
- Return job ID and scheduling details.

---

# ## 8. Admin Authentication System

The control panel must be protected with a **simple but secure login system**:

- Username + Password
- Password hashing (Argon2 or bcrypt, with best practices)
- Session or JWT auth (HttpOnly cookies recommended)
- Rate limiting + brute force protection
- Helmet, CORS, CSRF (if cookie mode), sanitization

No user registration is required — only admin login.

---

# ## 9. Database (SQLite)

Use SQLite with proper indexing and migrations.
Suggested tables:

### Sessions

- session_id
- status
- data

### Contacts & Groups

- jid
- name
- type
- role (for channels)
- last_updated

### Messages Queue

- job_id
- jid
- type
- media_path
- text
- schedule_at
- attempts
- status
- last_error

### Admin Users

- username
- password_hash

### Logs

- event type
- timestamp
- metadata

Make sure all write operations are safe and atomic.

---

# ## 10. Telegram Notifications (Optional but Required)

Send Telegram notifications for:

- Session logged out
- Connection failure after max retries
- Critical errors

Config:

- `telegram_bot_token`
- `admin_chat_id`

---

# ## 11. Documentation Using Docusaurus

Create a full documentation website:

### Languages:

- Arabic
- English

### Sections:

- Installation
- Environment variables
- Project structure
- Session handling
- QR WebSocket flow
- Queue & scheduling
- API endpoints
- Security considerations
- Contribution guide
- Troubleshooting

Documentation must be:

- Extremely clear
- Searchable
- Well-formatted
- Contain code examples

---

# ## 12. Code Quality & Best Practices

The entire project must:

- Be clean and modular.
- Follow layered architecture:

  ```
  /controllers
  /services
  /queues
  /database
  /routes
  /views
  /public
  /lib
  ```

- Include comments following best practices.
- Use environment variables for all secrets.
- Use modern JavaScript (ES Modules).
- Include input validation everywhere.
- Provide a `.env.example`.

---

# ## 13. Security Requirements (STRICT)

You must enforce:

### Application Security:

- Input sanitization (Joi/Zod)
- Rate limiting
- Helmet for HTTP headers
- CSRF protection (if cookies are used)
- CORS restrictions
- Safe file uploads (validate MIME types & file size)
- SQL injection protection
- Session file permission hardening

### Operational Security:

- No secrets in repo
- `.gitignore` correct
- Secure logging (no sensitive data)
- Disable dangerous endpoints unless authenticated

### Pen Testing:

After finishing the system:

- Perform a mini penetration test (OWASP Top 10)
- Fix vulnerabilities
- Provide a security report in the docs

---

# ## 14. Technologies to Use

- **Node.js**
- **Express**
- **Baileys v7**
- **SQLite**
- **EJS**
- **TailwindCSS**
- **DaisyUI**
- **Alpine.js**
- **WebSockets**
- **Docusaurus**
- **Telegram Bot API (optional notifications)**

---

# ## 15. Project Deliverables

Claude must generate:

### Full Codebase:

- Complete folder structure
- Module-based architecture
- Session handler
- Retry system
- Queue system
- Scheduler worker
- WebSocket QR interface
- Admin dashboard (EJS + Tailwind + DaisyUI + Alpine.js)
- Contact & group sync
- API key system
- Telegram notification module
- File uploads module
- Complete documentation in Docusaurus (English + Arabic)

### Additional Artifacts:

- README
- `.env.example`
- SQLite migrations
- Unit tests for core modules
- Pen test report (summary + fixes)

---

# ## 16. Important Final Notes to the Model

- **Always use Baileys v7 patterns. Search for latest docs.**
- **Do not use outdated examples.**
- **Focus heavily on security and maintainability.**
- **Project must be clean, modular, readable, and open-source friendly.**
- **WebSocket QR display must be real-time and reliable.**
- **Retry logic and queue system must be robust and production-ready.**
