# Leviro Relay User Guide

This guide covers the browser dashboard. For installation and service
operations, see the [Deployment Guide](DEPLOYMENT.md). For programmatic access,
see the [API Reference](API.md).

## 1. Sign in

Open the dashboard URL and sign in with `ADMIN_USERNAME` and `ADMIN_PASSWORD`
from the environment used on the first start.

The initial credentials create the first administrator only. After that, the
stored account is authoritative. Change the username or password from
**Settings**; changing either signs out the current browser session.

The login button is disabled only while a request is active. A rejected login
clears and refocuses the password field, displays the server error, and restores
the button. Five failed attempts within the configured limiter window may
temporarily return HTTP 429.

## 2. Pair WhatsApp

1. Open **Session**.
2. Select **Connect** and wait for the QR code.
3. On the phone, open WhatsApp → **Linked devices** → **Link a device**.
4. Scan the QR code shown in the dashboard.
5. Wait for the state to become **Connected** and for contact/group sync to
   complete.

WhatsApp session credentials are stored as sensitive Baileys auth records in
MongoDB. Protect and back up that database; the records survive application and
container restarts.

Use **Refresh** to request a fresh contacts/groups sync. Use **Logout** only when
you intend to unlink the session; it deletes the stored credentials and the
next connection requires a new QR code.

> Run one worker for a WhatsApp session. Two workers using the same MongoDB auth
> records can invalidate keys or repeatedly disconnect one another.

## 3. Manage contacts

The **Contacts** screen keeps an application-owned address book separate from
WhatsApp's synced contacts.

### Add or edit a contact

- `Name` is required.
- `Phone number` may contain common formatting, but must include a valid country
  code.
- `Notes` are optional.

Use local groups to organize application contacts without modifying WhatsApp
groups.

### Import CSV or XLSX

Download the example from **Contacts → Import → Download template**, or create a
file with these columns:

| Column | Required | Notes |
| --- | --- | --- |
| `name` | Yes | Contact display name |
| `phone` or `phone_number` | Yes | International number, preferably with country code |
| `notes` | No | Free-form internal note |

Only `.csv` and `.xlsx` imports are accepted. Imports are bounded to protect the
server from oversized spreadsheets, and formulas are not executed.

After import, use **Validate all** or validate selected contacts. Validation is
queued on the WhatsApp worker and progress appears live. The worker accepts at
most 1,000 contact IDs per validation command.

## 4. Compose a message

Open **Compose**, then choose a recipient source:

- WhatsApp contact or group
- Local contact or local group
- WhatsApp label (converted into a campaign)
- Channel/newsletter
- Your own WhatsApp status
- Manually entered international number
- Explicit WhatsApp JID

Supported message modes include text, image, video, audio, document, and media
album. Availability varies by target; for example, documents/albums are not
valid for status, and channel delivery has its own media restrictions.

For media:

1. Select the message type.
2. Choose one file, or multiple image/video files for an album.
3. Add a caption when supported.
4. For audio, select voice-note/PTT mode only when appropriate.

The form sends in the background. On success it resets without reloading the
page and shows the queued job result.

## 5. Schedule and recur

Enable scheduling in **Compose**, select a future local date/time, and optionally
choose one recurrence rule:

- Daily
- Weekly
- Monthly
- Yearly

The browser converts the selected local time to an ISO timestamp. The calendar
renders it in the viewer's local timezone. Monthly jobs retain their original
day anchor and clamp to the target month's final day when necessary; yearly
jobs handle leap-day transitions.

If the service was offline during one or more occurrences, recurrence advances
to the next future occurrence rather than sending every missed copy at once.

## 6. Monitor jobs

Use these screens together:

- **Queue** shows pending, scheduled, processing, completed, failed, and
  cancelled jobs. Pending/scheduled jobs can be cancelled or rescheduled.
- **Scheduled** provides a focused list of upcoming messages.
- **Calendar** provides month/week/day/list views, status filters, day details,
  and navigation to the underlying queue record.

Cancelling or rescheduling updates both the MongoDB record and its BullMQ job.
Terminal records expire automatically after the configured retention period.

For a completed WhatsApp status, the Queue action can request deletion from
WhatsApp. That action requires an active session.

## 7. Templates and campaigns

### Templates

Templates store reusable content. Insert variables using `{{name}}` syntax and
provide values when previewing or sending.

The advanced template bulk-send flow accepts CSV/XLSX with:

- A `phone` or `phone_number` column
- One column for each variable used by the template
- An optional `name` column for campaign display

Each row receives its own rendered text/caption before jobs are queued. Invalid
phone rows are excluded and reported.

### Campaigns

Campaigns are intended for controlled multi-recipient delivery. Configure the
recipient source, content/media, and delay range. The worker applies randomized
delays and records terminal success/failure per recipient.

Do not use campaigns for unsolicited messaging. Keep batches conservative and
respect recipient consent and WhatsApp limits.

## 8. API access

Open **API Access** to create a key. You can configure:

- Expiration
- Total request limit
- Per-minute rate limit
- Allowed browser origins
- Active/inactive state

The complete key is displayed only once. Store it in a secret manager; the
database stores only its hash. Regenerating a key invalidates the previous value
immediately.

Examples and response formats are in [API.md](API.md).

## 9. Appearance, logs, and settings

- The theme button switches between light and dark mode and persists the choice
  in the browser.
- **Logs** filters and streams bounded log pages; download/delete actions are
  restricted to direct `.log` files.
- **Settings** changes administrator credentials and displays security/session
  information.

## 10. Install and use on mobile

The dashboard is an installable Progressive Web App (PWA). It includes a
safe-area-aware mobile header, a bottom navigation bar for the most frequent
screens, and card/table layouts that adapt to narrow viewports.

To install it:

- Chromium browsers: select **Install app** in the footer, or use the install
  icon in the address bar/browser menu.
- iPhone/iPad: open the dashboard in Safari, tap **Share**, then **Add to Home
  Screen**.

The footer shows the browser's online/offline state. Once the application has
loaded online, its shell and same-origin static assets can open from cache.
Live API data, uploads, Socket.IO events, login, and all changes intentionally
remain network-only; reconnect before sending or editing data.

When a new frontend version is ready, an **Update ready** card appears. Choose
**Update now** to activate it. The app reloads once after that explicit action;
it never reloads automatically in the middle of form work.

PWA installation requires HTTPS on a remote host. Browsers treat `localhost`
as a secure development context, so local installation can still be tested.

## Troubleshooting

### QR code does not appear

- Confirm the worker is running: `docker compose ps`.
- Review `docker compose logs --tail=200 worker`.
- Confirm MongoDB and Redis are healthy.
- Select **Logout** only if the stored session is known to be invalid, then pair
  again.

### A message remains pending

- Check **Session** is connected.
- Check the worker logs and Redis health.
- Confirm uploaded media still exists and is readable by the worker.
- Review the Queue record for its latest error and attempt count.

### Contacts or groups are stale

- Select **Session → Refresh**.
- Wait for sync completion before opening Compose.
- Validate local contacts after an import.

### Login is temporarily rejected

Five failed attempts can activate the login limiter. Wait for the limiter window
or use the correct credentials from the same trusted client. Do not delete the
database to bypass authentication; that also removes application/session data.

### Upload fails

- Confirm the extension and MIME type are permitted.
- Check `MAX_FILE_SIZE_MB` and the reverse proxy's body-size limit.
- Confirm the `uploads` volume has free space.
