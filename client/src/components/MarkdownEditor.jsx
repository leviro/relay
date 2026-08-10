import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "../lib/i18n.jsx";
import {
  applyMarker,
  MARKERS,
  toPreviewHtml,
  toTelegram,
  toWhatsApp,
} from "../lib/richText.js";
import EmojiPicker from "./EmojiPicker.jsx";
import ScrollTabs from "./ScrollTabs.jsx";

const BUBBLE_PLATFORMS = [
  { key: "whatsapp", label: "WhatsApp", icon: "fa-whatsapp" },
  { key: "telegram", label: "Telegram", icon: "fa-telegram" },
];

/** Keyboard shortcut → marker style, checked against the platform modifier key. */
const SHORTCUT_STYLES = { b: "bold", i: "italic", e: "code" };

/** How much of the viewport the auto-growing textarea may ever take. */
const MAX_HEIGHT_RATIO = 0.45;
/** …but never less than this, or a short viewport leaves two visible lines. */
const MIN_MAX_HEIGHT_PX = 180;

/**
 * The canonical syntax, shown under the toolbar so it is never a guess.
 *
 * The `syntax` column is deliberately **not** translated: it is the literal
 * text the user has to type, and `**عريض**` would teach an Arabic reader a
 * marker that produces nothing. Only the description next to it is localised.
 */
const SYNTAX_HINTS = [
  { syntax: "**bold**", key: "editor.hintBold" },
  { syntax: "__italic__", key: "editor.hintItalic" },
  { syntax: "~~strike~~", key: "editor.hintStrike" },
  { syntax: "`code`", key: "editor.hintCode" },
  { syntax: "```js …```", key: "editor.hintCodeBlock" },
];

/** Toolbar button labels, by `MARKERS` key. */
const MARKER_LABEL_KEYS = {
  bold: "editor.bold",
  italic: "editor.italic",
  strike: "editor.strikethrough",
  code: "editor.inlineCode",
  codeBlock: "editor.codeBlock",
};

/**
 * Markdown editor shared by the WhatsApp and Telegram compose forms.
 *
 * The user writes one canonical syntax (`**bold**`, `__italic__`,
 * `~~strike~~`, `` `code` ``, ```` ```js … ``` ````) and the default preview
 * shows a chat-bubble mockup of what the message will actually look like. The
 * raw per-platform wire format (WhatsApp's single-marker syntax, Telegram's
 * MarkdownV2 with its mandatory escaping) is available but tucked behind a
 * disclosure — it matters for debugging, not for everyday composing.
 *
 * @param {object} props
 * @param {string} props.value canonical markdown
 * @param {(value: string) => void} props.onChange
 * @param {string} [props.placeholder]
 * @param {number} [props.rows]
 * @param {string} [props.label]
 * @param {"whatsapp"|"telegram"|"both"} [props.platform] which previews to show
 * @param {import("react").Ref<HTMLTextAreaElement>} [props.ref] forwarded to
 *   the underlying textarea, so callers that need raw selection access (e.g.
 *   to insert a `{{variable}}` at the cursor) can still get it. React 19 takes
 *   `ref` as an ordinary prop, so no `forwardRef` wrapper is needed.
 */
export default function MarkdownEditor({
  value,
  onChange,
  placeholder,
  rows = 4,
  label,
  platform = "both",
  ref,
}) {
  const { t } = useTranslation();
  const textareaRef = useRef(null);
  useImperativeHandle(ref, () => textareaRef.current);
  const editorId = useId();
  const [showPreview, setShowPreview] = useState(true);
  const [showRaw, setShowRaw] = useState(false);
  const [bubblePlatform, setBubblePlatform] = useState(
    platform === "telegram" ? "telegram" : "whatsapp",
  );

  const activeBubble = platform === "both" ? bubblePlatform : platform;

  const rendered = useMemo(
    () => ({
      html: toPreviewHtml(value),
      whatsapp: toWhatsApp(value),
      telegram: toTelegram(value),
    }),
    [value],
  );

  // `max-h`/`overflow-y-auto` for the same reason the textarea is capped: the
  // preview is a sample of the message, and a thousand-word one should not push
  // the rest of the form off the screen. `break-words` because a pasted URL has
  // no space to wrap at and would otherwise widen the bubble past the card.
  const bubbleClassName = `markdown-preview ms-auto max-h-64 max-w-[85%] overflow-y-auto break-words rounded-lg px-3 py-2 text-sm shadow-sm ${
    activeBubble === "telegram"
      ? "telegram-outgoing-bubble"
      : "whatsapp-outgoing-bubble"
  }`;

  // The raw view follows whichever bubble is showing. Tracking it in its own
  // state let the two drift apart — switching the preview to Telegram left the
  // raw pane still showing the WhatsApp rendering.
  const rawPlatform = activeBubble;

  /**
   * Auto-grow, up to a point: the box should fit what's typed, not clip it
   * behind a scrollbar — but not grow without limit either. A long message used
   * to push the format toolbar, the send button and the preview clean off the
   * screen, leaving an operator scrolling the page to find the controls for the
   * text they were in the middle of writing. Past `MAX_HEIGHT_RATIO` of the
   * viewport the textarea stops growing and scrolls its own content, which is
   * what every other composer does.
   *
   * Clearing `height` first (rather than setting `auto`) hands the sizing back
   * to the `rows` attribute, which matters when the editor is mounted inside a
   * closed `<dialog>`: there `scrollHeight` is 0, and unconditionally writing
   * it back collapsed the textarea to a zero-height sliver that never
   * recovered when the dialog opened.
   */
  const resize = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "";
    if (textarea.scrollHeight > textarea.clientHeight) {
      // The floor matters on a short viewport (a phone in landscape), where
      // 45% of the height is only a couple of lines.
      const cap = Math.max(
        MIN_MAX_HEIGHT_PX,
        Math.round(window.innerHeight * MAX_HEIGHT_RATIO),
      );
      textarea.style.height = `${Math.min(textarea.scrollHeight, cap)}px`;
    }
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: value drives scrollHeight indirectly via the DOM, not as a direct reference
  useLayoutEffect(() => {
    resize();
  }, [value, resize]);

  // A dialog opening (or the viewport changing) makes a previously
  // zero-height textarea measurable for the first time.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(resize);
    observer.observe(textarea);
    window.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [resize]);

  function format(style) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const { selectionStart, selectionEnd } = textarea;
    const next = applyMarker(value, selectionStart, selectionEnd, style);
    onChange(next.value);
    // Restore the selection after React re-renders, so the user can keep typing
    // inside the markers they just added.
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(next.selectionStart, next.selectionEnd);
    });
  }

  /**
   * Drop text in at the caret and leave the cursor after it.
   *
   * Appending to the end would be simpler and wrong: an operator who moves the
   * caret into the middle of a sentence to add an emoji expects it there.
   *
   * @param {string} snippet
   */
  function insertAtCursor(snippet) {
    const textarea = textareaRef.current;
    if (!textarea) {
      onChange(`${value}${snippet}`);
      return;
    }
    const { selectionStart, selectionEnd } = textarea;
    onChange(
      value.slice(0, selectionStart) + snippet + value.slice(selectionEnd),
    );
    const caret = selectionStart + snippet.length;
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(caret, caret);
    });
  }

  function handleKeyDown(event) {
    const modifier = event.metaKey || event.ctrlKey;
    if (!modifier) return;
    const key = event.key.toLowerCase();
    if (event.shiftKey) {
      if (key === "x") {
        event.preventDefault();
        format("strike");
      } else if (key === "c") {
        event.preventDefault();
        format("codeBlock");
      }
      return;
    }
    const style = SHORTCUT_STYLES[key];
    if (style) {
      event.preventDefault();
      format(style);
    }
  }

  return (
    <div className="form-control w-full">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <label htmlFor={editorId} className="label py-0">
          <span className="flex items-center gap-2 text-sm">
            <i className="fa-solid fa-pen-nib text-base-content/50" />
            {label ?? t("editor.label")}
          </span>
        </label>

        <div className="ms-auto flex items-center gap-1">
          {Object.entries(MARKERS).map(([style, marker]) => {
            const markerLabel = t(MARKER_LABEL_KEYS[style] ?? style);
            return (
              <button
                key={style}
                type="button"
                className="btn btn-ghost btn-xs btn-square"
                title={`${markerLabel} (${marker.prefix.trim()}text${marker.suffix.trim()})`}
                aria-label={markerLabel}
                onClick={() => format(style)}
              >
                <i className={`fa-solid ${marker.icon}`} />
              </button>
            );
          })}
          <EmojiPicker onPick={insertAtCursor} />
          <button
            type="button"
            className="btn btn-ghost btn-xs gap-1"
            onClick={() => setShowPreview((current) => !current)}
          >
            <i
              className={`fa-solid ${showPreview ? "fa-eye-slash" : "fa-eye"}`}
            />
            <span className="hidden sm:inline">
              {showPreview ? t("editor.hidePreview") : t("editor.preview")}
            </span>
          </button>
        </div>
      </div>

      <textarea
        id={editorId}
        ref={textareaRef}
        className="textarea w-full resize-none overflow-y-auto text-sm leading-relaxed"
        rows={rows}
        placeholder={placeholder ?? t("editor.placeholder")}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
      />

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-base-content/50">
        {SYNTAX_HINTS.map((hint) => (
          <span key={hint.syntax} className="inline-flex items-center gap-1">
            <code className="rounded bg-base-200 px-1 py-0.5 font-mono">
              {hint.syntax}
            </code>
            <span className="hidden sm:inline">{t(hint.key)}</span>
          </span>
        ))}
      </div>

      {showPreview && (
        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            {platform === "both" ? (
              <ScrollTabs
                ariaLabel={t("editor.previewPlatform", {
                  platform: "WhatsApp / Telegram",
                })}
                size="xs"
                className="w-auto"
                value={activeBubble}
                onChange={setBubblePlatform}
                items={BUBBLE_PLATFORMS.map((entry) => ({
                  value: entry.key,
                  label: entry.label,
                  icon: entry.icon,
                  brand: true,
                }))}
              />
            ) : (
              <span className="text-xs text-base-content/50">
                {t("editor.previewPlatform", {
                  platform:
                    activeBubble === "telegram" ? "Telegram" : "WhatsApp",
                })}
              </span>
            )}
          </div>

          <div className="whatsapp-bg rounded-box p-3">
            {/* The empty state is a React node rather than a string spliced
                into the HTML above: it is now translated copy, and building
                markup out of a catalogue value is the one way this preview
                could grow an injection point. */}
            {rendered.html ? (
              <div
                className={bubbleClassName}
                // Safe: toPreviewHtml escapes every text node before adding
                // markup, so message content cannot inject HTML.
                // biome-ignore lint/security/noDangerouslySetInnerHtml: content is escaped in toPreviewHtml
                dangerouslySetInnerHTML={{ __html: rendered.html }}
              />
            ) : (
              <div className={bubbleClassName}>
                <span className="opacity-40">
                  {t("editor.nothingToPreview")}
                </span>
              </div>
            )}
          </div>

          <details
            className="rounded-box border border-base-300"
            open={showRaw}
            onToggle={(event) => setShowRaw(event.target.open)}
          >
            <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-base-content/60">
              {t("editor.showRaw", {
                platform: rawPlatform === "telegram" ? "Telegram" : "WhatsApp",
              })}
            </summary>
            <div className="border-t border-base-300 p-3">
              <p className="mb-1 text-xs text-base-content/60">
                {rawPlatform === "telegram"
                  ? t("editor.rawTelegram")
                  : t("editor.rawWhatsApp")}
              </p>
              <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-box bg-base-200 p-3 font-mono text-xs">
                {(rawPlatform === "telegram"
                  ? rendered.telegram
                  : rendered.whatsapp) || "—"}
              </pre>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
