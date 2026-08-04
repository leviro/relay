import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  applyMarker,
  MARKERS,
  toPreviewHtml,
  toTelegram,
  toWhatsApp,
} from "../lib/richText.js";

const BUBBLE_PLATFORMS = [
  { key: "whatsapp", label: "WhatsApp", icon: "fa-whatsapp" },
  { key: "telegram", label: "Telegram", icon: "fa-telegram" },
];

const RAW_TABS = [
  { key: "whatsapp", label: "WhatsApp" },
  { key: "telegram", label: "Telegram" },
];

/** Keyboard shortcut → marker style, checked against the platform modifier key. */
const SHORTCUT_STYLES = { b: "bold", i: "italic", e: "code" };

/**
 * Markdown editor shared by the WhatsApp and Telegram compose forms.
 *
 * The user writes one canonical syntax (`**bold**`, `*italic*`, `~~strike~~`,
 * `` `code` ``) and the default preview shows a chat-bubble mockup of what the
 * message will actually look like. The raw per-platform wire format (WhatsApp's
 * single-marker syntax, Telegram's MarkdownV2 with its mandatory escaping) is
 * available but tucked behind a disclosure — it matters for debugging, not for
 * everyday composing.
 *
 * @param {object} props
 * @param {string} props.value canonical markdown
 * @param {(value: string) => void} props.onChange
 * @param {string} [props.placeholder]
 * @param {number} [props.rows]
 * @param {string} [props.label]
 * @param {"whatsapp"|"telegram"|"both"} [props.platform] which previews to show
 * @param {import("react").Ref<HTMLTextAreaElement>} [ref] forwarded to the
 *   underlying textarea, so callers that need raw selection access (e.g. to
 *   insert a `{{variable}}` at the cursor) can still get it.
 */
const MarkdownEditor = forwardRef(function MarkdownEditor(
  {
    value,
    onChange,
    placeholder = "Write your message… **bold**, *italic*, ~~strike~~, `code`",
    rows = 4,
    label = "Message",
    platform = "both",
  },
  ref,
) {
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

  const rawTabs = RAW_TABS.filter(
    (entry) => platform === "both" || entry.key === platform,
  );
  const [rawTab, setRawTab] = useState(activeBubble);

  // Auto-grow: the box should fit what's typed, not clip it behind a scrollbar.
  // biome-ignore lint/correctness/useExhaustiveDependencies: value drives scrollHeight indirectly via the DOM, not as a direct reference
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [value]);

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

  function handleKeyDown(event) {
    const modifier = event.metaKey || event.ctrlKey;
    if (!modifier) return;
    const key = event.key.toLowerCase();
    if (key === "x" && event.shiftKey) {
      event.preventDefault();
      format("strike");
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
            {label}
          </span>
        </label>

        <div className="ml-auto flex items-center gap-1">
          {Object.entries(MARKERS).map(([style, marker]) => (
            <button
              key={style}
              type="button"
              className="btn btn-ghost btn-xs btn-square"
              title={`${marker.label} (${marker.prefix}text${marker.suffix})`}
              aria-label={marker.label}
              onClick={() => format(style)}
            >
              <i className={`fa-solid ${marker.icon}`} />
            </button>
          ))}
          <button
            type="button"
            className="btn btn-ghost btn-xs gap-1"
            onClick={() => setShowPreview((current) => !current)}
          >
            <i
              className={`fa-solid ${showPreview ? "fa-eye-slash" : "fa-eye"}`}
            />
            <span className="hidden sm:inline">
              {showPreview ? "Hide preview" : "Preview"}
            </span>
          </button>
        </div>
      </div>

      <textarea
        id={editorId}
        ref={textareaRef}
        className="textarea w-full resize-none text-sm"
        rows={rows}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
      />

      {showPreview && (
        <div className="mt-2 space-y-2">
          <div className="flex items-center justify-between gap-2">
            {platform === "both" ? (
              <div className="tabs tabs-box tabs-xs">
                {BUBBLE_PLATFORMS.map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    className={`tab gap-1 ${activeBubble === entry.key ? "tab-active" : ""}`}
                    onClick={() => setBubblePlatform(entry.key)}
                  >
                    <i className={`fa-brands ${entry.icon}`} />
                    {entry.label}
                  </button>
                ))}
              </div>
            ) : (
              <span className="text-xs text-base-content/50">Preview</span>
            )}
          </div>

          <div className="whatsapp-bg rounded-box p-3">
            <div
              className={`ml-auto max-w-[85%] rounded-lg px-3 py-2 text-sm shadow-sm ${activeBubble === "telegram" ? "telegram-outgoing-bubble" : "whatsapp-outgoing-bubble"}`}
              // Safe: toPreviewHtml escapes every text node before adding
              // markup, so message content cannot inject HTML.
              // biome-ignore lint/security/noDangerouslySetInnerHtml: content is escaped in toPreviewHtml
              dangerouslySetInnerHTML={{
                __html:
                  rendered.html ||
                  '<span class="opacity-40">Nothing to preview yet</span>',
              }}
            />
          </div>

          <details
            className="rounded-box border border-base-200"
            open={showRaw}
            onToggle={(event) => setShowRaw(event.target.open)}
          >
            <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-base-content/60">
              Show raw output
            </summary>
            <div className="border-t border-base-200 p-3">
              {rawTabs.length > 1 && (
                <div className="tabs tabs-box tabs-xs mb-2">
                  {rawTabs.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      className={`tab ${rawTab === entry.key ? "tab-active" : ""}`}
                      onClick={() => setRawTab(entry.key)}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
              )}
              <p className="mb-1 text-xs text-base-content/60">
                {rawTab === "telegram"
                  ? "Sent to Telegram as MarkdownV2. The backslashes are required escaping — Telegram rejects the message without them, and they are not shown to the recipient."
                  : "Sent to WhatsApp exactly as shown — WhatsApp needs no escaping."}
              </p>
              <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-box bg-base-200 p-3 font-mono text-xs">
                {(rawTab === "telegram"
                  ? rendered.telegram
                  : rendered.whatsapp) || "—"}
              </pre>
            </div>
          </details>
        </div>
      )}
    </div>
  );
});

export default MarkdownEditor;
