#!/usr/bin/env python3
"""
Lints the skill package itself. Run before publishing an update:

    python3 scripts/validate.py

Exits non-zero on ERROR. WARN items are advisory.
"""
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REFS = ROOT / "references"
SKILL = ROOT / "SKILL.md"

errors: list[str] = []
warns: list[str] = []


def err(f, msg):
    errors.append(f"ERROR {f}: {msg}")


def warn(f, msg):
    warns.append(f"WARN  {f}: {msg}")


# --- Stale API patterns that must never reappear in example code -------------
# (pattern, message, allow-if-line-also-matches)
BANNED = [
    (r"jobId:\s*[`'\"][^`'\"]*:", "BullMQ custom jobId contains ':' — use '-' or a hash", None),
    (r"keyPrefix", "ioredis keyPrefix is incompatible with BullMQ — use BullMQ's `prefix`", r"not.*keyPrefix|NOT.*keyPrefix"),
    (r"<Image[^>]*\bpriority\b", "`priority` is deprecated in Next 16 — use `preload`/`fetchPriority`", r"deprecated|\|"),
    (r"revalidateTag\([^,)]*\)", "revalidateTag needs a second argument in Next 16", r"deprecated|one argument|\|"),
    (r"useNewUrlParser|useUnifiedTopology|useCreateIndex|useFindAndModify", "removed Mongoose connection option", r"no longer exist|removed|ignored or throw"),
    (r"\bnew Buffer\(", "use Buffer.from / Buffer.alloc", r"\|"),
    (r"synchronize:\s*true", "TypeORM synchronize:true destroys data", r"Never|never|will destroy"),
    (r"\bapp\.del\(", "app.del removed in Express 5", r"\||Removed|removed"),
    (r"Array\.prototype\.groupBy", "does not exist — Object.groupBy / Map.groupBy", r"no `Array"),
    (r"\.eslintrc", "legacy ESLint config", r"legacy|deprecated|don't generate|Legacy|→ ESLint"),
    (r"\bnew:\s*true", "prefer returnDocument: 'after'", r"alias"),
    (r"packageManager\"?:\s*\"[a-z]+@\d+\.x", "packageManager needs an exact version", None),
]


def check_banned(path: Path, text: str):
    lines = text.splitlines()
    for i, line in enumerate(lines, 1):
        # A mention is allowed if the line, or the two lines above it, frame it
        # as something NOT to do (a migration table row, a "removed" note, etc).
        window = "\n".join(lines[max(0, i - 3): i])
        for pat, msg, allow in BANNED:
            if re.search(pat, line):
                if allow and re.search(allow, window):
                    continue
                if re.match(r"\s*\|", line):      # migration/deprecation table row
                    continue
                err(f"{path.name}:{i}", msg)


# --- Every MUST needs a stated consequence -----------------------------------
CONSEQUENCE = re.compile(
    r"vulnerab|breach|leak|data loss|lose|lost|crash|fail|corrupt|exploit|inject|"
    r"bypass|double|duplicate|twice|never|outage|down|silently|wrong|race|"
    r"unbounded|exhaust|OOM|banned|charged|throw|reject|break|broken|stale",
    re.I,
)


def check_must_justified(path: Path, text: str):
    blocks = re.split(r"\n(?=[-*|#]|\n)", text)
    for b in blocks:
        if "[MUST]" in b and not CONSEQUENCE.search(b):
            snippet = " ".join(b.split())[:80]
            warn(path.name, f"[MUST] without a stated failure mode: {snippet}…")


# --- Performance claims need a benchmark caveat ------------------------------
PERF = re.compile(r"\b\d+(\.\d+)?\s*(x|%|ms|×)\s", re.I)
BENCH = re.compile(r"benchmark|measure|varies|depends|roughly|typical|often", re.I)


def check_perf_numbers(path: Path, text: str):
    for i, line in enumerate(text.splitlines(), 1):
        if line.strip().startswith(("|", "```", "#")):
            continue
        if PERF.search(line) and not BENCH.search(line):
            warn(f"{path.name}:{i}", f"performance number without a benchmark caveat: {line.strip()[:70]}…")


# --- Cross-file link integrity -----------------------------------------------
def check_links(path: Path, text: str):
    for ref in re.findall(r"`references/([a-z0-9-]+\.md)`", text):
        if not (REFS / ref).exists():
            err(path.name, f"links to missing references/{ref}")
    for ref in re.findall(r"(?<!references/)`([a-z0-9-]+\.md)`", text):
        if not (REFS / ref).exists() and ref != "SKILL.md":
            err(path.name, f"links to missing {ref}")


# --- Router completeness ------------------------------------------------------
def check_router():
    skill = SKILL.read_text()
    listed = set(re.findall(r"references/([a-z0-9-]+\.md)", skill))
    actual = {p.name for p in REFS.glob("*.md")}
    for missing in sorted(actual - listed):
        err("SKILL.md", f"references/{missing} exists but is not in the router table")
    for ghost in sorted(listed - actual):
        err("SKILL.md", f"router lists references/{ghost} which does not exist")


# --- Duplicate paragraphs across files ---------------------------------------
def check_duplicates(docs: dict[str, str]):
    seen: dict[str, str] = {}
    for name, text in docs.items():
        for para in text.split("\n\n"):
            norm = " ".join(para.split()).lower()
            if len(norm) < 120 or norm.startswith(("|", "```", "#")):
                continue
            if norm in seen and seen[norm] != name:
                warn(name, f"paragraph duplicated from {seen[norm]} — consider a cross-reference")
            seen.setdefault(norm, name)


# --- Fenced JS/TS blocks should look parseable --------------------------------
def check_code_blocks(path: Path, text: str):
    for m in re.finditer(r"```(js|ts|jsx|tsx|javascript|typescript)\n(.*?)```", text, re.S):
        code = m.group(2)
        line_no = text[: m.start()].count("\n") + 1
        if code.count("{") != code.count("}") or code.count("(") != code.count(")"):
            if "..." not in code and "…" not in code:
                warn(f"{path.name}:{line_no}", "unbalanced braces/parens in a code block")
        if re.search(r"^\s*\.\.\.\s*$", code, re.M) and "Pseudocode" not in text[max(0, m.start() - 400): m.start()]:
            warn(f"{path.name}:{line_no}", "elided code block ('...') not marked as pseudocode")


def main() -> int:
    if not SKILL.exists():
        print("ERROR: SKILL.md not found")
        return 1

    docs = {p.name: p.read_text() for p in sorted(REFS.glob("*.md"))}
    docs["SKILL.md"] = SKILL.read_text()

    for name, text in docs.items():
        path = REFS / name if name != "SKILL.md" else SKILL
        check_banned(path, text)
        check_must_justified(path, text)
        check_perf_numbers(path, text)
        check_links(path, text)
        check_code_blocks(path, text)

    check_router()
    check_duplicates(docs)

    tags = Counter()
    for text in docs.values():
        for tag in ("MUST", "SHOULD", "CONTEXTUAL", "AVOID"):
            tags[tag] += text.count(f"[{tag}]")

    total = sum(tags.values())
    print(f"\nFiles: {len(docs)}   Tags: {dict(tags)}")
    if total and tags["MUST"] / total > 0.55:
        warns.append(
            f"WARN  package: {tags['MUST']}/{total} rules are [MUST] "
            "— over ~55% suggests preferences are being promoted to laws"
        )

    for w in warns:
        print(w)
    for e in errors:
        print(e)
    print(f"\n{len(errors)} error(s), {len(warns)} warning(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
