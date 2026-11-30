# Security Policy

## Project status

**Leviro Relay is deprecated and no longer under active development or
commercial maintenance.** It is available under the MIT License for
self-hosting, educational use, modification, and community-driven
development.

Security patches and response times are **not guaranteed**. Compatibility
with future WhatsApp or Telegram changes is not guaranteed. Use this
software at your own risk.

## Reporting a vulnerability

Please report security vulnerabilities **privately**. Do not open a public
issue, pull request, or discussion with vulnerability details, and do not
post sensitive details publicly before responsible disclosure.

Use GitHub's private vulnerability reporting for this repository
(Repository → Security → Report a vulnerability). If that is unavailable,
open a minimal issue that says only that you have a security concern and
ask for a private contact channel — do not include exploit details,
credentials, or affected data.

When reporting, please include:

- A description of the vulnerability and its impact
- Steps to reproduce, if you can share them safely
- The version or commit affected, and your deployment setup (for example,
  Docker Compose or native install)
- Any suggested fix, if you have one

No support email address is published for this project, and no response
time or fix timeline is promised. Reports are reviewed on a best-effort,
community basis.

## Securing your deployment

You are responsible for securing your own deployment. In particular:

- Never run Relay with the placeholder secrets from `.env.example`.
  Generate independent, random values for every secret
  (`JWT_SECRET`, `SESSION_SECRET`, `WA_SESSION_ENCRYPTION_KEY`, and the
  administrator password) and keep them private.
- Use different values for `JWT_SECRET` and `SESSION_SECRET`.
- Back up your encryption secrets securely. Losing
  `WA_SESSION_ENCRYPTION_KEY` or `SESSION_SECRET` can make existing
  WhatsApp/Telegram sessions, encrypted credentials, and backups
  unrecoverable — do not rotate these secrets without understanding
  that consequence.
- Bind the application port to localhost (or behind a reverse proxy you
  trust) and do not publish the MongoDB or Redis ports.
- Keep MongoDB, Redis, Node.js, and your host system updated, and
  restrict network access to the services Relay depends on.
- Treat backup archives as sensitive: they contain session and
  credential material. Store them encrypted and limit who can read them.
- Do not share `.env` files, session files, or backup archives.

## Scope note

WhatsApp connectivity relies on an unofficial library (Baileys) and may
stop working after upstream protocol changes. That is a known limitation
of the project, not a vulnerability in Relay itself.
