import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "../lib/i18n.jsx";
import { usePreviewOverlay } from "../lib/previewOverlay.js";
import { useToast } from "./Toast.jsx";

/**
 * WhatsApp's own rendering of a poll, a native-flow button set and a list menu.
 *
 * Modelled on screenshots of the real thing rather than on a guess, because
 * the differences are not cosmetic — they change what the operator expects.
 * The three that matter most:
 *
 * 1. **These are cards, not bubbles.** WhatsApp draws them wide, on the
 *    recipient's side of the thread, with hairline-separated action rows. A
 *    green outgoing bubble with buttons stuck underneath is not what anybody
 *    receives.
 * 2. **A poll shows a result bar and a vote count per option from the moment
 *    it arrives**, plus a "View votes" row — so a preview without them reads
 *    as a different feature.
 * 3. **The action rows really work.** Copy puts the code on the clipboard,
 *    Link opens the URL, Call dials, Menu opens the selection sheet. An
 *    operator who can tap the copy button in the preview has verified the code
 *    is right; one looking at a picture of a button has verified nothing.
 */

/** WhatsApp's icon per call-to-action, matching what it draws on the row. */
const ACTION_ICONS = {
  reply: "fa-reply",
  url: "fa-arrow-up-right-from-square",
  call: "fa-phone",
  copy: "fa-copy",
};

/** Only http(s) becomes a live link — the same rule the server enforces. */
const isHttpUrl = (value) => /^https?:\/\//i.test(String(value ?? ""));

function Card({ children, className = "" }) {
  return (
    <div
      className={`whatsapp-interactive-card w-[92%] overflow-hidden rounded-lg text-sm shadow-sm ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * The metadata line WhatsApp puts at the bottom right of an interactive card.
 * The "AI" marker is WhatsApp's own annotation on business-sent native flow —
 * reproduced because the operator will see it and would otherwise wonder where
 * it came from.
 */
function CardMeta({ time, ai = false }) {
  return (
    <div className="flex items-center justify-end gap-1.5 px-3 pb-2 text-[11px] opacity-60">
      {ai && (
        <span className="flex items-center gap-0.5">
          AI <i className="fa-solid fa-wand-magic-sparkles text-[9px]" />
        </span>
      )}
      <span dir="ltr">{time}</span>
    </div>
  );
}

/**
 * A tappable action row. Rendered as an anchor when the action navigates and
 * as a button when it does something in place, so middle-click and "open in
 * new tab" behave the way the operator expects on a link.
 */
function ActionRow({ icon, label, onClick, href, external, first }) {
  const className = `flex w-full items-center justify-center gap-2 py-3 text-[15px] font-medium whatsapp-interactive-action ${
    first ? "" : "border-t whatsapp-interactive-divider"
  }`;
  const content = (
    <>
      <i className={`fa-solid ${icon} text-[13px]`} />
      {label}
    </>
  );

  if (href) {
    return (
      <a
        className={className}
        href={href}
        {...(external
          ? { target: "_blank", rel: "noreferrer noopener" }
          : undefined)}
      >
        {content}
      </a>
    );
  }
  return (
    <button type="button" className={className} onClick={onClick}>
      {content}
    </button>
  );
}

/**
 * A poll, as WhatsApp draws it: question, the selection hint, then one row per
 * option with a radio, the running count and a result bar, and a "View votes"
 * footer row.
 *
 * @param {{poll: object, time: string}} props
 */
export function WhatsAppPollCard({ poll, time }) {
  const { t } = useTranslation();
  const options = (poll?.options ?? []).filter((option) => option?.trim?.());
  const multiple = (poll?.selectableCount ?? 1) > 1;

  return (
    <Card>
      <div className="px-3 pt-3">
        <p className="text-lg font-semibold leading-tight">
          {poll?.name || t("preview.pollUntitled")}
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-[13px] opacity-60">
          <i
            className={`fa-solid ${multiple ? "fa-check-double" : "fa-circle-check"} text-[12px]`}
          />
          {multiple ? t("preview.selectOneOrMore") : t("preview.selectOne")}
        </p>
      </div>

      <div className="space-y-4 px-3 pt-4">
        {options.map((option, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: options are positional and edited in place
          <div key={index}>
            <div className="flex items-center gap-3">
              <span className="whatsapp-poll-radio h-5 w-5 shrink-0 rounded-full border-2" />
              <span className="flex-1 break-words text-[15px]">{option}</span>
              {/* Nobody has voted in a preview; the zero is what the recipient
                  genuinely sees the instant it arrives. */}
              <span className="text-[13px] opacity-60">0</span>
            </div>
            <div className="whatsapp-poll-bar mt-2 ms-8 h-1 rounded-full" />
          </div>
        ))}
      </div>

      <CardMeta time={time} />

      <div className="border-t whatsapp-interactive-divider">
        <span className="flex w-full items-center justify-center py-3 text-[15px] font-medium whatsapp-interactive-action opacity-50">
          {t("preview.viewVotes")}
        </span>
      </div>
    </Card>
  );
}

/**
 * A native-flow button message: header, body, footer, then one action row per
 * button. The rows are live — see the note at the top of the file.
 *
 * @param {{payload: object, time: string}} props
 */
export function WhatsAppButtonsCard({ payload, time }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const buttons = (payload?.buttons ?? []).filter((b) => b?.text?.trim());

  async function copyCode(code) {
    try {
      await navigator.clipboard.writeText(code);
      notify(t("preview.copied", { value: code }), "success");
    } catch {
      notify(t("webhooks.copyFailed"), "error");
    }
  }

  return (
    <Card>
      <div className="space-y-1 px-3 pt-3">
        {payload?.title && (
          <p className="text-[15px] font-semibold">{payload.title}</p>
        )}
        {payload?.body && (
          <p className="whitespace-pre-wrap text-[15px]">{payload.body}</p>
        )}
        {payload?.footer && (
          <p className="text-[13px] opacity-60">{payload.footer}</p>
        )}
      </div>

      <CardMeta time={time} ai />

      <div className="border-t whatsapp-interactive-divider">
        {buttons.map((button, index) => {
          const kind = button.type ?? "reply";
          // The key is passed explicitly at each call site rather than through
          // the spread — a key inside a spread object is invisible to the lint
          // rule that checks for it, and to anyone reading the JSX.
          const key = `${kind}-${index}`;
          const common = {
            icon: ACTION_ICONS[kind],
            label: button.text,
            first: index === 0,
          };

          if (kind === "url") {
            // A non-http value never became a link — the server would have
            // refused it, so the preview must not offer it either.
            return isHttpUrl(button.url) ? (
              <ActionRow key={key} {...common} href={button.url} external />
            ) : (
              <ActionRow
                key={key}
                {...common}
                onClick={() => notify(t("preview.badUrl"), "error")}
              />
            );
          }
          if (kind === "call") {
            return (
              <ActionRow
                key={key}
                {...common}
                href={`tel:${String(button.phoneNumber ?? "").replace(/[^\d+]/g, "")}`}
              />
            );
          }
          if (kind === "copy") {
            return (
              <ActionRow
                key={key}
                {...common}
                onClick={() => copyCode(button.copyCode ?? "")}
              />
            );
          }
          return (
            <ActionRow
              key={key}
              {...common}
              onClick={() =>
                notify(t("preview.replyTapped", { label: button.text }), "info")
              }
            />
          );
        })}
      </div>
    </Card>
  );
}

/**
 * A list menu: body, footer, and a single row that opens the selection sheet.
 * The sheet is the real one — sections, row descriptions, a radio per row and
 * the Select button — because "how many rows fit before it scrolls" is exactly
 * the question a preview should answer.
 *
 * @param {{payload: object, time: string}} props
 */
export function WhatsAppListCard({ payload, time }) {
  const { t } = useTranslation();
  const overlay = usePreviewOverlay();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(null);
  const sections = payload?.sections ?? [];

  // Escape closes it, the way the real sheet and every other dialog here do.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const sheet = open ? (
    <div
      className={`pointer-events-auto flex flex-col justify-end ${
        // Portalled into the phone frame when there is one; falling back to a
        // viewport overlay keeps the component usable on its own.
        overlay ? "absolute inset-0" : "fixed inset-0 z-50"
      }`}
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/60"
        aria-label={t("common.close")}
        onClick={() => setOpen(false)}
      />
      <div className="whatsapp-sheet relative flex max-h-[85%] w-full flex-col overflow-hidden rounded-t-2xl">
        <div className="flex items-center gap-3 px-3 py-3">
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            aria-label={t("common.close")}
            onClick={() => setOpen(false)}
          >
            <i className="fa-solid fa-xmark text-base" />
          </button>
          <p className="flex-1 text-center text-base font-semibold pe-8">
            {payload?.buttonText?.trim() || t("preview.listFallback")}
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {sections.map((section, sectionIndex) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: sections are positional and edited in place
              key={sectionIndex}
              className="border-t whatsapp-interactive-divider"
            >
              {section?.title && (
                <p className="px-3 pt-3 text-[12px] opacity-60">
                  {section.title}
                </p>
              )}
              {(section?.rows ?? []).map((row, rowIndex) => {
                const id = row?.id ?? `row_${sectionIndex + 1}_${rowIndex + 1}`;
                const selected = chosen === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-start"
                    onClick={() => setChosen(id)}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px]">
                        {row?.title}
                      </span>
                      {row?.description && (
                        <span className="block truncate text-[12px] opacity-60">
                          {row.description}
                        </span>
                      )}
                    </span>
                    <span
                      className={`h-5 w-5 shrink-0 rounded-full border-2 ${
                        selected
                          ? "border-[#00a884] bg-[#00a884] ring-2 ring-inset ring-white/90"
                          : "whatsapp-poll-radio"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="p-3">
          <button
            type="button"
            className="btn w-full rounded-full"
            disabled={!chosen}
            onClick={() => setOpen(false)}
          >
            {t("preview.select")}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      <Card>
        <div className="space-y-1 px-3 pt-3">
          {payload?.title && (
            <p className="text-[15px] font-semibold">{payload.title}</p>
          )}
          {payload?.body && (
            <p className="whitespace-pre-wrap text-[15px]">{payload.body}</p>
          )}
          {payload?.footer && (
            <p className="text-[13px] opacity-60">{payload.footer}</p>
          )}
        </div>

        <CardMeta time={time} ai />

        <div className="border-t whatsapp-interactive-divider">
          <ActionRow
            first
            icon="fa-list"
            label={payload?.buttonText?.trim() || t("preview.listFallback")}
            onClick={() => setOpen(true)}
          />
        </div>
      </Card>

      {sheet && overlay ? createPortal(sheet, overlay) : sheet}
    </>
  );
}
