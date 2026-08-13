import { Link } from "react-router-dom";
import {
  MEDIA_GROUP_TYPES,
  MEDIA_TYPE_TABS,
} from "../../hooks/useComposeMessage.js";
import { useTranslation } from "../../lib/i18n.jsx";
import { INTERACTIVE_TYPES } from "../../lib/interactive.js";
import { unsupportedReason } from "../../lib/messageCapabilities.js";
import ActionMenu from "../ActionMenu.jsx";
import InteractiveBuilder from "../InteractiveBuilder.jsx";
import MarkdownEditor from "../MarkdownEditor.jsx";
import ScrollTabs from "../ScrollTabs.jsx";
import MediaComposer from "./MediaComposer.jsx";

/** @see INTERACTIVE_TYPES — kept beside the media icons for the same reason. */
const INTERACTIVE_ICONS = {
  poll: "fa-square-poll-vertical",
  buttons: "fa-hand-pointer",
  list: "fa-list-ul",
};

/**
 * "Step 2 — what is being sent": the type strip, the editor, the files and the
 * interactive builder.
 *
 * The two tab strips are the reason this is one component rather than three:
 * the top strip picks a *group* and the second picks the type inside it, and
 * "Media stays lit for any of image/video/audio/document" is a rule about the
 * pair. `unsupportedReason` decides which types are unavailable, and the tab
 * stays visible-but-disabled with a tooltip rather than disappearing — an
 * option that vanishes reads as a bug, an option that explains itself does
 * not.
 *
 * @param {object} props
 * @param {ReturnType<import("../../hooks/useComposeMessage.js").default>} props.message
 * @param {{sendPlatforms: string, telegramIdentity: string, targetType: string}} props.capability
 * @param {string} props.targetType
 * @param {object[]} props.templates
 * @param {() => void} props.onOpenGallery
 */
export default function MessageCard({
  message,
  capability,
  targetType,
  templates,
  onOpenGallery,
}) {
  const { t } = useTranslation();
  const {
    messageType,
    setMsgType,
    chooseMediaType,
    text,
    setText,
    interactive,
    setInteractive,
    loadTemplate,
  } = message;

  return (
    <div className="card bg-base-100 shadow-xl border border-base-200 mt-6 card-hover animate-fade-in-up">
      <div className="card-body">
        <div className="flex flex-col sm:flex-row justify-between items-center mb-4">
          <h2 className="card-title text-sm uppercase tracking-wide opacity-70 flex items-center gap-2">
            <i className="fa-solid fa-message text-primary" />
            {t("compose.step2")}
          </h2>
          {/* Named and outlined, not a bare ghost icon. `ActionMenu` hides the
              label unless a call site asks for it, which is right for a row of
              per-item "⋮" triggers and wrong here: this is the only control in
              the card's header, a document glyph on its own says nothing about
              templates, and there is no row of neighbours to infer it from. */}
          <ActionMenu
            label={t("compose.loadTemplate")}
            showLabel
            icon="fa-file-lines"
            buttonClassName="btn btn-sm btn-outline gap-2"
            menuClassName="w-48 sm:w-64 max-h-60 overflow-y-auto"
          >
            {templates.length === 0 ? (
              <li>
                <span className="disabled opacity-50">
                  {t("compose.noTemplates")}
                </span>
              </li>
            ) : (
              templates.map((template) => (
                <li key={template.id}>
                  <button
                    type="button"
                    onClick={() => loadTemplate(template)}
                    className="gap-2"
                  >
                    <i className="fa-solid fa-file-alt text-primary" />
                    {template.title}
                  </button>
                </li>
              ))
            )}
            <div className="divider my-1" />
            <li>
              <Link
                to="/templates/quick"
                className="text-primary text-xs justify-center gap-1"
              >
                <i className="fa-solid fa-gear" />
                {t("compose.manageSnippets")}
              </Link>
            </li>
          </ActionMenu>
        </div>

        <ScrollTabs
          ariaLabel={t("compose.step2")}
          className="mb-4 bg-base-200"
          // The three tabs are groups, not types: "Media" stays lit for any of
          // image/video/audio/document, and "Interactive" for any of
          // poll/buttons/list.
          value={
            MEDIA_GROUP_TYPES.includes(messageType)
              ? "image"
              : INTERACTIVE_TYPES.includes(messageType)
                ? "poll"
                : "text"
          }
          onChange={setMsgType}
          items={[
            { value: "text", label: t("messageType.text"), icon: "fa-font" },
            {
              value: "image",
              label: t("compose.media"),
              icon: "fa-photo-film",
            },
            {
              value: "poll",
              label: t("compose.interactive"),
              icon: "fa-square-poll-vertical",
            },
          ]}
        />

        {INTERACTIVE_TYPES.includes(messageType) && (
          <ScrollTabs
            ariaLabel={t("compose.interactive")}
            size="sm"
            className="mb-4"
            value={messageType}
            onChange={setMsgType}
            items={INTERACTIVE_TYPES.map((kind) => {
              const reason = unsupportedReason(kind, capability);
              return {
                value: kind,
                label: t(`messageType.${kind}`),
                icon: INTERACTIVE_ICONS[kind],
                disabled: Boolean(reason),
                tooltip: reason ? t(reason.key) : undefined,
              };
            })}
          />
        )}

        {MEDIA_GROUP_TYPES.includes(messageType) && (
          <ScrollTabs
            ariaLabel={t("compose.media")}
            size="sm"
            className="mb-4"
            value={messageType}
            onChange={chooseMediaType}
            items={MEDIA_TYPE_TABS.map((entry) => {
              const reason = unsupportedReason(entry.key, capability);
              return {
                value: entry.key,
                label: t(`messageType.${entry.key}`),
                icon: entry.icon,
                disabled: Boolean(reason),
                tooltip: reason ? t(reason.key) : undefined,
              };
            })}
          />
        )}

        <div className="relative min-h-[200px]">
          {INTERACTIVE_TYPES.includes(messageType) ? (
            <div className="space-y-3">
              <div className="alert alert-info text-xs">
                <i className="fa-solid fa-circle-info" />
                <span>{t("interactive.deliveryNote")}</span>
              </div>
              <InteractiveBuilder
                type={messageType}
                value={interactive}
                onChange={setInteractive}
              />
            </div>
          ) : messageType === "text" ? (
            <div>
              <MarkdownEditor
                value={text}
                onChange={setText}
                label={t("common.message")}
                placeholder={t("compose.messagePlaceholder")}
                rows={7}
                platform="whatsapp"
              />
              <div className="flex justify-end mt-1 px-1">
                <span className="text-xs opacity-50">
                  {t("compose.charCount", { count: text.length })}
                </span>
              </div>
            </div>
          ) : (
            <MediaComposer
              message={message}
              targetType={targetType}
              onOpenGallery={onOpenGallery}
            />
          )}
        </div>
      </div>
    </div>
  );
}
