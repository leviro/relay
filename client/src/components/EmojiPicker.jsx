import { useEffect, useMemo, useRef, useState } from "react";
import { EMOJI_GROUPS } from "../lib/emojiData.js";
import { EMOJI_PACK_EVENT, readInstalledPack } from "../lib/emojiPack.js";
import {
  EMOJI_STYLE_EVENT,
  readInstalledSheet,
  spriteStyle,
} from "../lib/emojiSheet.js";
import { useTranslation } from "../lib/i18n.jsx";

/**
 * The emoji popover for the message editor.
 *
 * Emoji are ordinary text on both platforms — the recipient's own device
 * decides what the glyph looks like — so there is nothing per-platform here
 * and nothing to render differently in the preview. What the picker owes the
 * operator is that inserting one does not disturb what they were typing: the
 * character lands at the caret, not at the end, and focus goes back to the
 * textarea afterwards.
 *
 * @param {object} props
 * @param {(emoji: string) => void} props.onPick
 */
export default function EmojiPicker({ onPick }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState(EMOJI_GROUPS[0].key);
  const [recent, setRecent] = useState(() => readRecent());
  // The built-in set until the optional pack turns out to be installed. Read
  // from IndexedDB rather than the network, and only when a picker is first
  // rendered — the dashboard must not pay for emoji it may never open.
  const [groups, setGroups] = useState(EMOJI_GROUPS);
  // The chosen artwork, if any. Null means the system font, which is the
  // default and needs no download.
  const [sheet, setSheet] = useState(null);
  const containerRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      readInstalledPack().then((pack) => {
        if (!cancelled) setGroups(pack ?? EMOJI_GROUPS);
      });
    };
    load();
    // Installing or removing the pack in Settings takes effect without a
    // reload, in whatever editors happen to be mounted.
    window.addEventListener(EMOJI_PACK_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(EMOJI_PACK_EVENT, load);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      readInstalledSheet().then((installed) => {
        if (!cancelled) setSheet(installed);
      });
    };
    load();
    window.addEventListener(EMOJI_STYLE_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(EMOJI_STYLE_EVENT, load);
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    searchRef.current?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle) {
      // Every word has to match, so "red heart" finds ❤️ rather than every
      // red thing plus every heart.
      const words = needle.split(/\s+/);
      return groups.flatMap((entry) =>
        entry.items
          .map((item) => parseEntry(item, entry.key))
          .filter((item) => words.every((word) => item.terms.includes(word))),
      );
    }
    if (group === "recent") {
      return recent.map((char) => ({ char, terms: "", group: "recent" }));
    }
    const found = groups.find((entry) => entry.key === group) ?? groups[0];
    return (found?.items ?? []).map((item) => parseEntry(item, found.key));
  }, [query, group, recent, groups]);

  function pick(char) {
    onPick(char);
    setRecent(rememberRecent(char));
    // The popover stays open: picking two or three in a row is the common
    // case, and closing after each one turns that into three round trips.
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        className="btn btn-ghost btn-xs btn-square"
        aria-label={t("editor.emoji")}
        aria-expanded={open}
        title={t("editor.emoji")}
        onClick={() => setOpen((current) => !current)}
      >
        <i className="fa-regular fa-face-smile" />
      </button>

      {open && (
        <div className="absolute end-0 top-full z-50 mt-1 w-72 rounded-box border border-base-300 bg-base-100 p-2 shadow-xl">
          <input
            ref={searchRef}
            type="search"
            className="input input-sm mb-2 w-full"
            placeholder={t("editor.emojiSearch")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />

          {!query.trim() && (
            <div className="mb-2 flex items-center gap-0.5 border-b border-base-200 pb-1">
              {recent.length > 0 && (
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs btn-square ${group === "recent" ? "text-primary" : "opacity-60"}`}
                  aria-label={t("editor.emojiRecent")}
                  title={t("editor.emojiRecent")}
                  onClick={() => setGroup("recent")}
                >
                  <i className="fa-solid fa-clock-rotate-left" />
                </button>
              )}
              {groups.map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  className={`btn btn-ghost btn-xs btn-square ${group === entry.key ? "text-primary" : "opacity-60"}`}
                  aria-label={t(`editor.emojiGroup.${entry.key}`)}
                  title={t(`editor.emojiGroup.${entry.key}`)}
                  onClick={() => setGroup(entry.key)}
                >
                  <i className={`fa-solid ${entry.icon}`} />
                </button>
              ))}
            </div>
          )}

          <div className="grid max-h-56 grid-cols-8 gap-0.5 overflow-y-auto">
            {shown.map((entry) => (
              <button
                key={`${entry.group}-${entry.char}`}
                type="button"
                className="flex items-center justify-center rounded p-1 text-xl leading-none transition-colors hover:bg-base-200"
                // The name, so a screen reader announces "thumbs up" rather
                // than the raw character.
                aria-label={entry.terms || entry.char}
                title={entry.terms}
                onClick={() => pick(entry.char)}
              >
                <EmojiGlyph char={entry.char} sheet={sheet} />
              </button>
            ))}
          </div>

          {shown.length === 0 && (
            <p className="px-2 py-6 text-center text-sm text-base-content/50">
              {t("select.noMatches")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * One parsed entry per `"<char> <keywords>"` string. Module scope, so it is
 * not a new function on every render for the memo to depend on.
 *
 * @param {string} entry
 * @param {string} key the group it came from
 */
function parseEntry(entry, key) {
  const space = entry.indexOf(" ");
  return {
    char: space === -1 ? entry : entry.slice(0, space),
    terms: space === -1 ? "" : entry.slice(space + 1),
    group: key,
  };
}

/**
 * One emoji, drawn from the chosen sheet when it has art for it.
 *
 * The character stays in the accessible name and in `alt`, so copying, reading
 * aloud and searching all still see the real thing — the sprite is presentation
 * only. Falls through to the character itself whenever no style is installed or
 * the sheet does not cover it, which is what keeps a partial set usable.
 *
 * @param {{char: string, sheet: object|null}} props
 */
function EmojiGlyph({ char, sheet }) {
  const sprite = sheet ? spriteStyle(sheet, char) : null;
  if (!sprite) return char;
  return (
    <span
      role="img"
      aria-label={char}
      className="block h-[1.15em] w-[1.15em]"
      style={sprite}
    />
  );
}

const RECENT_KEY = "wa:emoji:recent";
const RECENT_MAX = 24;

/** @returns {string[]} */
function readRecent() {
  try {
    const stored = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(stored) ? stored.slice(0, RECENT_MAX) : [];
  } catch {
    // A corrupt or unavailable localStorage must not take the editor with it.
    return [];
  }
}

/**
 * @param {string} char
 * @returns {string[]} the new list
 */
function rememberRecent(char) {
  const next = [char, ...readRecent().filter((entry) => entry !== char)].slice(
    0,
    RECENT_MAX,
  );
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Private browsing, or a full quota. The list still works for this session.
  }
  return next;
}
