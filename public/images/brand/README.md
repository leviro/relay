# Leviro Relay identity

The Leviro Relay mark pairs two chat bubbles with a ribbon that ends in a
forward arrow. The icon and outlined, two-line wordmark are based on the
official reference artwork. The logo has no live font or raster dependency.
The UI keeps its existing system sans-serif and Arabic font fallbacks.

| Color | Hex | Use |
| --- | --- | --- |
| Electric Blue | `#1755ED` | Mark and wordmark |
| Cyan | `#09DBF5` | Mark highlights and accents |
| Dark Navy | `#0B1530` | Wordmark on light backgrounds and dark surfaces |
| Blue Ink | `#1746C4` | Light-theme links and primary controls |
| Cyan Ink | `#08697F` | Light-theme secondary controls and dark gradient endpoint |
| Light Blue | `#93B9FF` | Dark-theme links and primary controls |
| Light Cyan | `#7CE7F6` | Dark-theme accents and wordmark gradient |

Use the color lockup for general use. File suffixes identify the **background**
they are designed for. Keep the lockup at least 120 px wide on screen. Below
that, use the square mark. Keep its original aspect ratio and allow clear space
around it, at least the diameter of a dot from the mark.

| Assets | Usage |
| --- | --- |
| `logo-light`, `logo-dark` | Full-color lockup for matching surfaces |
| `logo-mono-light`, `logo-mono-dark` | One-color reproduction |
| `mark`, `mark-mono-light`, `mark-mono-dark` | Standalone mark for compact UI and icons |
| `public/favicon.svg`, `public/favicon.ico` | Vector tab icon and 16, 32, 48 px fallback |
| `public/images/pwa-icon*`, `public/apple-touch-icon.png` | Installed app icons, including a separate padded maskable icon |
| `social-card.svg`, `public/og.png` | Source and export for the 1200 × 630 social image |

All lockup and standalone mark variants come in SVG, transparent PNG, and
lossless transparent WebP. Installed app tiles have a navy backing. Green
success indicators and platform badges retain their semantic colors.

The product repository is the source for the outline geometry and palette.
Run `python3 scripts/generate-brand-assets.py` with Inkscape and Pillow
installed to regenerate the artwork, raster exports, and palette files.
The docs website carries copies of the assets it uses.
