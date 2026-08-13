# Leviro Relay brand assets

**These files do not exist yet.** The final artwork is supplied by the
designer and is the last piece of the rebrand; nothing in this directory is
referenced by the application until it arrives.

Deliberately **no placeholders**. A generated stand-in that looks finished is
worse than an empty directory: it ships, nobody notices, and the product goes
out wearing artwork nobody approved. The application currently keeps using the
existing functional icons in `public/images/` — see "Current state" below.

## Required files

| File | Use |
|---|---|
| `leviro-relay-logo.svg` | Horizontal lockup, wide layouts |
| `leviro-relay-logo-dark.svg` | Horizontal lockup for **light** backgrounds |
| `leviro-relay-logo-light.svg` | Horizontal lockup for **dark** backgrounds |
| `leviro-relay-mark.svg` | Square mark, compact and mobile areas |
| `leviro-relay-mark-dark.svg` | Mark for **light** backgrounds |
| `leviro-relay-mark-light.svg` | Mark for **dark** backgrounds |
| `favicon-32.png` | Browser tab |
| `pwa-icon-192.png` | PWA install, `purpose: any` |
| `pwa-icon-512.png` | PWA splash, `purpose: any maskable` |
| `pwa-icon-maskable-512.png` | Android adaptive icon, safe-zone padded |

All of them transparent-background.

## Usage rules

- Horizontal lockup in wide layouts; the mark in compact and mobile areas.
- The simplified mark for the favicon and the small PWA sizes — a horizontal
  lockup at 32px is illegible.
- Light artwork on dark backgrounds, dark artwork on light. The app has both
  themes (`emerald` / `night`), so both are needed, not one plus an opacity.
- Never stretch. Preserve the aspect ratio, and keep it modest — the logo is
  an identifier in a dense operator UI, not a banner.
- **The WhatsApp and Telegram logos are not the product identity.** They stay
  in the UI to mean *those platforms* — a channel's badge, a connection card,
  a platform filter — and nowhere else.

## Current state

Until the files land, the application keeps its existing functional icons:

- `public/images/pwa-icon.svg` — favicon and PWA icon source
- `public/images/pwa-icon-192.png`, `pwa-icon-512.png`, `pwa-icon-maskable-512.png`
- `public/apple-touch-icon.png`

They carry no legacy product name (the SVG's `<title>` now reads "Leviro
Relay"), so they are not wrong — only provisional. Replacing them is a matter
of dropping the files above into this directory and repointing
`client/index.html` and `public/manifest.webmanifest` at them.
