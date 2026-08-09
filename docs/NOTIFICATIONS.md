# Notifications

The dashboard tells you when things happen — a connection drops, a campaign
finishes, a send fails, the API returns an error.

There are three layers, and **only the first needs any setup at all** (none):

| Layer | Needs | Works when |
| --- | --- | --- |
| Bell counter + feed | nothing | always |
| Desktop popups | the browser permission prompt | a tab is open |
| Push | a Firebase project | even with every tab closed |

Declining the popup permission, or never touching Firebase, costs you only
those layers. The bell in the header always shows the correct unread count.

## What raises a notification

| Type | When |
| --- | --- |
| `session.connected` | WhatsApp finished pairing / reconnected |
| `session.disconnected` | the socket dropped |
| `session.qr` | a QR code is waiting to be scanned |
| `proxy.failed` | the connection proxy could not be used |
| `campaign.started` | a campaign was queued |
| `campaign.completed` | a campaign finished (with the sent/failed split) |
| `message.sent` | a single message was delivered |
| `message.failed` | a send failed after its last retry |
| `api.error` | the public `/api/v1` surface returned an error |
| `system.error` | the dashboard's own server hit a 5xx |

Every one of these can be switched off individually under **Settings →
Notifications**.

**`message.sent` is off by default.** A 5,000-recipient campaign would
otherwise raise 5,000 notifications. Campaign sends never notify per recipient
even when it is switched on — `campaign.started` and `campaign.completed`
already tell that story. Failures *do* notify per recipient, campaign or not,
because each one may need acting on.

## Desktop popups

Click **Allow popups** on the settings page. The browser only shows its
permission prompt in response to a click, so this is never asked on page load.

With permission granted:

- while the tab is in the background, everything pops;
- while you are looking at the page, only warnings and errors pop — successes
  would be interrupting you to say something already visible on screen.

Each popup carries the app icon and name. Repeats of the same type replace each
other rather than stacking.

## Push (optional)

Push uses Firebase Cloud Messaging, which is the only mechanism that can reach
a browser with no tab open. It needs a Firebase project of your own — the app
ships no credentials.

1. Create a project at <https://console.firebase.google.com>.
2. **Project settings → General → Your apps → Web app.** Copy the `firebaseConfig`
   object (`apiKey`, `authDomain`, `projectId`, `messagingSenderId`, `appId`).
3. **Project settings → Cloud Messaging → Web Push certificates → Generate key
   pair.** Copy the public key (the "VAPID key").
4. **Project settings → Service accounts → Generate new private key.** From the
   downloaded JSON you need `project_id`, `client_email` and `private_key`.
5. `PUT /api/notifications/push` with those values, or fill them in on the
   settings page.

The service-account private key is stored AES-256-GCM encrypted and never
returned by any endpoint. The web config is not a secret — it identifies the
project, it does not authorise sending — so it is served to the browser, which
is what Firebase expects.

### If nothing arrives

Push is fire-and-forget everywhere it is raised — a Firebase outage must not
fail the send that triggered it — so a rejected message leaves no trace on
screen. **Settings → Notifications → Send a test notification** is the one
path that reports: it says how many registered devices Firebase accepted the
message for, and prints Google's own reason for the rest.

Common answers:

| Reason | What it means |
| --- | --- |
| `UNREGISTERED` / `NOT_FOUND` | The browser dropped its registration (storage cleared, PWA removed). The token is deleted automatically; re-open the dashboard on that device. |
| `INVALID_ARGUMENT` | The message was malformed or the token belongs to another Firebase project. Check the service account and the web config are from the *same* project. |
| `SENDER_ID_MISMATCH` | The VAPID key or `messagingSenderId` is from a different project than the service account. |
| `UNAUTHENTICATED` | The service-account key is wrong, revoked, or `SESSION_SECRET` changed since it was saved — re-paste it. |

`APP_BASE_URL` has to be the app's real **https** address. FCM refuses a
notification whose `fcm_options.link` is not an absolute https URL, so a
misconfigured base URL costs the click-through link (the app omits the field
rather than sending a message Firebase would reject outright).

If the test says Firebase accepted the message but the device stays silent,
the remaining causes are on the device: notifications disabled for the
browser in Android settings, battery optimisation force-stopping it, or Do
Not Disturb.

Notes:

- Push requires the site to be served over **HTTPS** (or `localhost`).
- The app's own service worker (`public/sw.js`) renders the push itself, so no
  Firebase SDK is loaded inside the worker and nothing is fetched from a CDN.
  That is also what puts the app's icon and name on the notification.
- The Firebase browser SDK is imported **only** once push is configured and
  permission granted, so an install that never uses push never downloads it.
- If the app runs on a LAN with no outbound internet, leave push off: the other
  two layers do not touch the network beyond your own server.
