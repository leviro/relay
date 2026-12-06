#!/usr/bin/env python3
"""Render the official vector artwork to the product's portable asset formats."""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ART = json.loads((ROOT / "scripts/relay-brand-art.json").read_text())
PUBLISHED = ROOT / "public"
BRAND = PUBLISHED / "images/brand"
COLORS = {
    "electric": "#1755ED",
    "cyan": "#09DBF5",
    "navy": "#0B1530",
    "white": "#F8FAFF",
    "blue-ink": "#1746C4",
    "cyan-ink": "#08697F",
    "blue-light": "#93B9FF",
    "cyan-light": "#7CE7F6",
    "navy-surface": "#14223F",
    "navy-recessed": "#091229",
    "blue-mist": "#EFF5FF",
}
SHAPES = ART["shapes"]
DOTS = ((24, 32), (37, 32), (50, 32), (76, 93), (89, 93), (102, 93))


def path(name, fill, extra=""):
    return f'<path fill="{fill}" d="{SHAPES[name]}"{extra}/>'


def gradient(name, start, end, x1="0", y1="0", x2="1", y2="1"):
    return (
        f'<linearGradient id="{name}" x1="{x1}" x2="{x2}" y1="{y1}" y2="{y2}">'
        f'<stop stop-color="{start}"/><stop offset="1" stop-color="{end}"/></linearGradient>'
    )


def icon(ink=None):
    dots = "".join(f'<circle cx="{x}" cy="{y}" r="4"/>' for x, y in DOTS)
    if ink:
        # Knock out the bubbles' dots and overlapping edges so the same geometry
        # remains legible in a one-color print or reversed out of a background.
        mask = (
            '<mask id="ribbon-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="128" height="128">'
            '<rect width="128" height="128" fill="white"/>'
            + path("upper-bubble", "black", ' stroke="black" stroke-width="2.4"')
            + path("lower-bubble", "black", ' stroke="black" stroke-width="2.4"')
            + path("arrow", "black", ' stroke="black" stroke-width="3" stroke-linejoin="round"')
            + '</mask><mask id="bubble-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="128" height="128">'
            '<rect width="128" height="128" fill="white"/>'
            f'<g fill="black">{dots}</g>'
            + path("arrow", "black", ' stroke="black" stroke-width="3" stroke-linejoin="round"')
            + "</mask>"
        )
        return mask + (
            f'<g mask="url(#ribbon-cut)">{path("upper-loop", ink)}{path("lower-loop", ink)}</g>'
            f'<g mask="url(#bubble-cut)">{path("upper-bubble", ink)}{path("lower-bubble", ink)}</g>'
            + path("arrow", ink)
        )

    blue, cyan = COLORS["electric"], COLORS["cyan"]
    return (
        "<defs>"
        + gradient("ribbon", blue, cyan, "0", ".6", "1", "0")
        + gradient("fold", "#1338A6", blue)
        + gradient("bubble", blue, cyan, ".18", "1", ".85", "0")
        + gradient("arrow", "#0CABC9", cyan, ".15", "1", ".8", ".1")
        + "</defs>"
        + path("upper-loop", "url(#ribbon)")
        + path("upper-fold", "url(#fold)")
        + path("lower-loop", "url(#ribbon)")
        + path("lower-fold", "url(#fold)")
        + path("upper-bubble", "url(#bubble)")
        + path("lower-bubble", "url(#bubble)")
        + path("arrow", "url(#arrow)", ' stroke="#68F0FA" stroke-opacity=".62" stroke-width="1.2" stroke-linejoin="round"')
        + f'<g fill="{COLORS["white"]}">{dots}</g>'
    )


def svg(content, size="0 0 128 128", title="Leviro Relay"):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{size}" role="img" aria-label="{title}">\n'
        f'<title>{title}</title>\n{content}\n</svg>\n'
    )


def lockup(theme, mono=False):
    dark = theme == "dark"
    ink = COLORS["white" if dark else "navy"]
    relay_color = ink if mono else "url(#wordmark)"
    gradient_end = COLORS["cyan-light" if dark else "cyan-ink"]
    definitions = "" if mono else f'<defs>{gradient("wordmark", COLORS["electric"], gradient_end, "0", "0", "1", "0")}</defs>'
    a, b = (ART["wordmark"][word] for word in ("leviro", "relay"))
    return (
        definitions + icon(ink if mono else None)
        + f'<g transform="translate(130 24) scale(.213)"><path fill="{ink}" d="{a}"/>'
        + f'<path transform="translate(0 248)" fill="{relay_color}" d="{b}"/></g>'
    )


def tile(padding, rounding):
    scale = (128 - 2 * padding) / 128
    return svg(
        f'<rect width="128" height="128" rx="{rounding}" fill="{COLORS["navy"]}"/>'
        f'<g transform="translate({padding} {padding}) scale({scale})">{icon()}</g>'
    )


def render(source, target, width):
    subprocess.run(
        ["inkscape", str(source), f"--export-width={width}", f"--export-filename={target}"],
        check=True,
        capture_output=True,
    )


def export_formats(svg_path, width):
    png_path = svg_path.with_suffix(".png")
    render(svg_path, png_path, width)
    with Image.open(png_path) as picture:
        picture.save(svg_path.with_suffix(".webp"), method=6, lossless=True)
        picture.save(png_path, optimize=True)


def render_png(source, target, width):
    render(source, target, width)
    with Image.open(target) as picture:
        picture.save(target, optimize=True)


def write_assets():
    BRAND.mkdir(parents=True, exist_ok=True)
    for theme in ("light", "dark"):
        for mono in (False, True):
            name = f"logo-{theme}" if not mono else f"logo-mono-{theme}"
            target = BRAND / f"{name}.svg"
            target.write_text(svg(lockup(theme, mono), "0 0 312 128"))
            export_formats(target, 936)

    for name, ink in (
        ("mark", None),
        ("mark-mono-light", COLORS["navy"]),
        ("mark-mono-dark", COLORS["white"]),
    ):
        target = BRAND / f"{name}.svg"
        target.write_text(svg(icon(ink)))
        export_formats(target, 512)

    app_tile = PUBLISHED / "images/pwa-icon.svg"
    app_tile.write_text(tile(5, 26))
    (PUBLISHED / "favicon.svg").write_text(svg(icon()))
    for size in (192, 512):
        render_png(app_tile, PUBLISHED / f"images/pwa-icon-{size}.png", size)

    with tempfile.TemporaryDirectory() as temp:
        temporary = Path(temp) / "icon.svg"
        temporary.write_text(tile(18, 0))
        render_png(temporary, PUBLISHED / "images/pwa-icon-maskable-512.png", 512)
        render_png(temporary, PUBLISHED / "apple-touch-icon.png", 180)
        favicon = Path(temp) / "favicon.png"
        render_png(app_tile, favicon, 48)
        with Image.open(favicon) as picture:
            picture.save(PUBLISHED / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
        og = BRAND / "social-card.svg"
        og.write_text(svg(
            f'<rect width="1200" height="630" fill="{COLORS["navy"]}"/>'
            f'<rect x="36" y="36" width="1128" height="558" rx="48" fill="{COLORS["navy-surface"]}"/>'
            f'<g transform="translate(162 103) scale(2.8)">{lockup("dark")}</g>'
            f'<text x="600" y="521" text-anchor="middle" font-size="29" '
            f'font-family="sans-serif" fill="{COLORS["white"]}">Self-hosted messaging for WhatsApp and Telegram</text>',
            "0 0 1200 630",
        ))
        render_png(og, PUBLISHED / "og.png", 1200)

    (BRAND / "colors.json").write_text(json.dumps({
        "themeColorLight": COLORS["blue-ink"], "themeColorDark": COLORS["navy"]
    }, indent=2) + "\n")
    lines = [f"  --relay-{name}: {color.lower()};" for name, color in COLORS.items()]
    (BRAND / "tokens.css").write_text(
        "/* Shared palette generated by scripts/generate-brand-assets.py. */\n"
        ":root {\n" + "\n".join(lines) + "\n}\n"
    )


if __name__ == "__main__":
    argparse.ArgumentParser(description=__doc__).parse_args()
    write_assets()
