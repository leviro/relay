import {
  forwardRef,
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

const PREVIEW_TABS = [
  { key: "rendered", label: "Preview", icon: "fa-eye" },
  { key: "whatsapp", label: "WhatsApp", icon: "fa-whatsapp", brand: true },
  { key: "telegram", label: "Telegram", icon: "fa-telegram", brand: true },
];

/**
 * Markdown editor shared by the WhatsApp and Telegram compose forms.
 *
 * The user writes one canonical syntax (`**bold**`, `*italic*`, `~~strike~~`,
 * `` `code` ``) and the preview shows what each platform will actually
 * receive — WhatsApp's single-marker syntax, and Telegram's MarkdownV2 with
 * its mandatory escaping. That escaping is why a raw draft cannot simply be
 * posted to both: unescaped `!` or `.` makes Telegram reject the message.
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
    rows = 6,
    label = "Message",
    platform = "both",
  },
  ref,
) {
  const textareaRef = useRef(null);
  useImperativeHandle(ref, () => textareaRef.current);
  const editorId = useId();
  const [tab, setTab] = useState("rendered");
  const [showPreview, setShowPreview] = useState(true);

  const rendered = useMemo(
    () => ({
      html: toPreviewHtml(value),
      whatsapp: toWhatsApp(value),
      telegram: toTelegram(value),
    }),
    [value],
  );

  const tabs = PREVIEW_TABS.filter((entry) => {
    if (entry.key === "rendered") return true;
    if (platform === "both") return true;
    return entry.key === platform;
  });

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
        className="textarea w-full font-mono text-sm"
        rows={rows}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />

      {showPreview && (
        <div className="mt-2 rounded-box border border-base-200">
          <div className="tabs tabs-box tabs-sm rounded-b-none">
            {tabs.map((entry) => (
              <button
                key={entry.key}
                type="button"
                className={`tab gap-1 ${tab === entry.key ? "tab-active" : ""}`}
                onClick={() => setTab(entry.key)}
              >
                <i
                  className={`${entry.brand ? "fa-brands" : "fa-solid"} ${entry.icon}`}
                />
                {entry.label}
              </button>
            ))}
          </div>

          <div className="p-3">
            {tab === "rendered" && (
              <div
                className="whitespace-pre-wrap break-words rounded-box bg-base-200 p-3 text-sm"
                // Safe: toPreviewHtml escapes every text node before adding
                // markup, so message content cannot inject HTML.
                // biome-ignore lint/security/noDangerouslySetInnerHtml: content is escaped in toPreviewHtml
                dangerouslySetInnerHTML={{
                  __html:
                    rendered.html ||
                    '<span class="opacity-40">Nothing to preview yet</span>',
                }}
              />
            )}
            {tab === "whatsapp" && (
              <>
                <p className="mb-1 text-xs text-base-content/60">
                  Sent to WhatsApp exactly as shown — WhatsApp needs no
                  escaping.
                </p>
                <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-box bg-base-200 p-3 text-xs">
                  {rendered.whatsapp || "—"}
                </pre>
              </>
            )}
            {tab === "telegram" && (
              <>
                <p className="mb-1 text-xs text-base-content/60">
                  Sent to Telegram as MarkdownV2. The backslashes are required
                  escaping — Telegram rejects the message without them, and they
                  are not shown to the recipient.
                </p>
                <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-box bg-base-200 p-3 text-xs">
                  {rendered.telegram || "—"}
                </pre>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

export default MarkdownEditor;
