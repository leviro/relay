import { Link } from "react-router-dom";
import { useTranslation } from "../../lib/i18n.jsx";
import ConnectionGate from "../ConnectionGate.jsx";
import ScrollTabs from "../ScrollTabs.jsx";
import SearchableSelect from "../SearchableSelect.jsx";
import WhatsAppTargetField from "./WhatsAppTargetField.jsx";

/** The nine kinds of WhatsApp destination, in the order they are offered. */
const TARGET_OPTIONS = [
  {
    id: "contact",
    labelKey: "compose.targetContact",
    icon: "fa-solid fa-user",
  },
  {
    id: "local_contact",
    labelKey: "compose.targetLocalContact",
    icon: "fa-solid fa-address-book",
  },
  { id: "group", labelKey: "compose.targetGroup", icon: "fa-solid fa-users" },
  {
    id: "contact_group",
    labelKey: "compose.targetLocalGroup",
    icon: "fa-solid fa-folder-open",
  },
  { id: "label", labelKey: "compose.targetLabel", icon: "fa-solid fa-tag" },
  {
    id: "channel",
    labelKey: "compose.targetChannel",
    icon: "fa-solid fa-bullhorn",
  },
  {
    id: "status",
    labelKey: "compose.targetStatus",
    icon: "fa-solid fa-circle-dot",
  },
  { id: "custom", labelKey: "compose.targetManual", icon: "fa-solid fa-phone" },
  { id: "jid", labelKey: "compose.targetJid", icon: "fa-solid fa-code" },
];

/** The two Telegram identities a message can be sent from. */
const TELEGRAM_IDENTITIES = [
  {
    key: "bot",
    labelKey: "campaign.bot",
    icon: "fa-robot",
    hintKey: "compose.botHint",
  },
  {
    key: "personal",
    labelKey: "compose.myAccount",
    icon: "fa-user-shield",
    hintKey: "compose.personalHint",
  },
];

/**
 * "Step 1 — where is this going": the platform, the WhatsApp target and the
 * Telegram chat.
 *
 * Takes three objects rather than thirty props: the recipient domain
 * (`useComposeRecipient`), the directories the pickers read, and what is
 * currently connected. That is what keeps a section extraction from turning
 * into prop-drilling — a new field on the recipient domain changes nothing
 * here, and this component never learns what an API response looks like.
 *
 * @param {object} props
 * @param {ReturnType<import("../../hooks/useComposeRecipient.js").default>} props.recipient
 * @param {object} props.directory picker options, counts and search functions
 * @param {object} props.connection what WhatsApp and Telegram are currently up to
 */
export default function RecipientCard({ recipient, directory, connection }) {
  const { t } = useTranslation();
  const {
    sendPlatforms,
    setSendPlatforms,
    telegramIdentity,
    chooseTelegramIdentity,
    telegramChatId,
    setTelegramChatId,
    targetType,
    chooseTargetType,
    wantsTelegram,
    wantsWhatsAppTarget,
  } = recipient;
  const { recipientCounts, telegramChatOptions, telegramChatSearch } =
    directory;
  const {
    waConnected,
    waEverConnected,
    anyTelegramConnected,
    telegramConnected,
    telegramPersonalConnected,
    telegramBlocked,
    telegramBlockedReason,
  } = connection;

  return (
    <div className="card bg-base-100 shadow-xl border border-base-200 card-hover animate-fade-in-up">
      <div className="card-body">
        <h2 className="card-title text-sm uppercase tracking-wide opacity-70 mb-4 flex items-center gap-2">
          <i className="fa-solid fa-users text-primary" />
          {t("compose.step1")}
        </h2>

        {/* Three tabs, one of which carries two brand marks and a "+", never
            fitted a phone: the row wrapped and "Telegram" was orphaned under a
            rounded container that still looked like it belonged to the line
            above. It scrolls now. */}
        <ScrollTabs
          ariaLabel={t("compose.step1")}
          className="mb-1 bg-base-200"
          value={sendPlatforms}
          onChange={setSendPlatforms}
          items={[
            {
              value: "whatsapp",
              label: "WhatsApp",
              icon: "fa-whatsapp",
              brand: true,
            },
            {
              value: "both",
              label: t("compose.both"),
              disabled: telegramBlocked,
              title: telegramBlockedReason,
              iconNode: (
                <span className="flex items-center gap-1">
                  <i className="fa-brands fa-whatsapp" />
                  <span aria-hidden="true">+</span>
                  <i className="fa-brands fa-telegram" />
                </span>
              ),
            },
            {
              value: "telegram",
              label: "Telegram",
              icon: "fa-telegram",
              brand: true,
              disabled: telegramBlocked,
              title: telegramBlockedReason,
            },
          ]}
        />
        {!anyTelegramConnected && (
          <p className="text-xs text-base-content/50 mb-4">
            <i className="fa-solid fa-circle-info" />{" "}
            {t("compose.telegramNotConnected")}{" "}
            <Link to="/session" className="link link-primary">
              {t("compose.connectBotOrAccount")}
            </Link>{" "}
            {t("compose.toSendThereToo")}
          </p>
        )}

        {wantsWhatsAppTarget && !waConnected && !waEverConnected && (
          <div className="mb-4">
            <ConnectionGate
              connected={waConnected}
              everConnected={waEverConnected}
              title={t("compose.gateTitle")}
              message={t("compose.gateMessage")}
              ctaHref="/session"
              ctaLabel={t("connectionGate.connectWhatsApp")}
            />
          </div>
        )}

        {wantsWhatsAppTarget && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-4 mt-4">
              {TARGET_OPTIONS.map((type) => (
                <button
                  type="button"
                  key={type.id}
                  onClick={() => chooseTargetType(type.id)}
                  className={`btn h-auto py-3 px-2 flex-col gap-2 relative min-h-[5rem] transition-all duration-200 ${targetType === type.id ? "btn-primary" : "btn-outline border-base-300 hover:bg-base-200 hover:border-base-300 text-base-content"}`}
                >
                  <i className={`${type.icon} text-xl`} />
                  <span className="text-xs font-normal">
                    {t(type.labelKey)}
                  </span>
                  {targetType === type.id && (
                    <div className="absolute top-2 end-2 text-primary-content">
                      <i className="fa-solid fa-circle-check" />
                    </div>
                  )}
                </button>
              ))}
            </div>

            <div className="mt-6 p-4 bg-base-200/50 rounded-lg overflow-visible">
              <div className="relative min-h-[80px]">
                <WhatsAppTargetField
                  recipient={recipient}
                  directory={directory}
                />
              </div>
            </div>
          </>
        )}

        {wantsTelegram && (
          <div
            className={
              wantsWhatsAppTarget ? "mt-6 p-4 bg-base-200/50 rounded-lg" : ""
            }
          >
            <div className="form-control mb-4">
              <span className="label font-medium flex items-center gap-2">
                <i className="fa-brands fa-telegram text-primary" />
                {t("campaign.sendFrom")}
              </span>
              <ScrollTabs
                ariaLabel={t("campaign.sendFrom")}
                className="bg-base-200"
                value={telegramIdentity}
                onChange={chooseTelegramIdentity}
                items={TELEGRAM_IDENTITIES.map((entry) => {
                  const available =
                    entry.key === "personal"
                      ? telegramPersonalConnected
                      : telegramConnected;
                  return {
                    value: entry.key,
                    label: t(entry.labelKey),
                    icon: entry.icon,
                    disabled: !available,
                    title: available
                      ? t(entry.hintKey)
                      : t("compose.identityNotConnected", {
                          identity: t(entry.labelKey),
                        }),
                  };
                })}
              />
              <p className="mt-1 text-xs text-base-content/50">
                {t(
                  TELEGRAM_IDENTITIES.find(
                    (entry) => entry.key === telegramIdentity,
                  )?.hintKey ?? "compose.botHint",
                )}
              </p>
            </div>

            <div className="form-control">
              <label htmlFor="telegram-chat" className="label">
                <span className="font-medium flex items-center gap-2">
                  <i className="fa-brands fa-telegram text-primary" />
                  {t("compose.telegramChat")}
                </span>
              </label>
              <SearchableSelect
                id="telegram-chat"
                value={telegramChatId}
                onChange={(value) => setTelegramChatId(value)}
                placeholder={t("compose.searchTelegramChats")}
                emptyText={t("telegram.noChats")}
                options={telegramChatOptions}
                onSearch={telegramChatSearch}
                totalCount={
                  telegramIdentity === "personal"
                    ? recipientCounts.telegram_user_chat
                    : recipientCounts.telegram_chat
                }
              />
              {telegramChatOptions.length === 0 && (
                <div className="label">
                  <span className="text-sm opacity-70">
                    {t("compose.noChatsForIdentity")}{" "}
                    <Link to="/telegram" className="link link-primary">
                      {t("compose.syncOrAdd")}
                    </Link>
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
