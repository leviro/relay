import "intl-tel-input/styles";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import ComposePreview from "../components/compose/ComposePreview.jsx";
import MessageCard from "../components/compose/MessageCard.jsx";
import RecipientCard from "../components/compose/RecipientCard.jsx";
import ScheduleCard from "../components/compose/ScheduleCard.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import GalleryPicker from "../components/GalleryPicker.jsx";
import MediaLightbox from "../components/MediaLightbox.jsx";
import { useToast } from "../components/Toast.jsx";
import useComposeMessage from "../hooks/useComposeMessage.js";
import useComposeRecipient from "../hooks/useComposeRecipient.js";
import useComposeSchedule from "../hooks/useComposeSchedule.js";
import useComposeSubmit from "../hooks/useComposeSubmit.js";
import useShareImport from "../hooks/useShareImport.js";
import { apiJson } from "../lib/api.js";
import { useTranslation } from "../lib/i18n.jsx";
import { useRecipientSearch } from "../lib/useRecipientSearch.js";

/**
 * Compose is a coordinator.
 *
 * Four domains, each owning its own state and the corrections that state
 * needs — who it goes to, what is in it, when it leaves, and the send —
 * assembled here and handed to four sections that render them. Nothing about
 * a message type lives in this file, and nothing about a recipient does
 * either; what is left is the page-level work no domain owns: loading
 * `/compose`, receiving a share, and the two dialogs.
 *
 * The three domains are deliberately separate hooks that talk through small
 * declared inputs rather than one `useCompose()` holding forty values. A
 * single hook would move the tangle rather than remove it, and the
 * dependencies between them are the interesting part: the message domain
 * takes `capability` (platform + identity + target) because a type can become
 * impossible without anybody touching the message, and the schedule domain
 * takes two booleans for the same reason. Those are the only three edges, and
 * they are visible in the calls below.
 */
export default function Compose() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const shareId = searchParams.get("share") || "";

  const [pageData, setPageData] = useState(null);
  const [loadError, setLoadError] = useState(null);

  // The directory pickers search on the server. The page is given a first page
  // of each list to render before anything is typed; everything after that is
  // one bounded query per keystroke burst rather than the whole directory sent
  // ahead of time — see client/src/lib/useRecipientSearch.js.
  const searchContacts = useRecipientSearch("contact");
  const searchGroups = useRecipientSearch("group");
  const searchChannels = useRecipientSearch("channel");
  const searchTelegramChats = useRecipientSearch("telegram_chat");
  const searchTelegramUserChats = useRecipientSearch("telegram_user_chat");

  const recipient = useComposeRecipient({ pageData });
  const message = useComposeMessage({ capability: recipient.capability });
  const schedule = useComposeSchedule({
    wantsTelegram: recipient.wantsTelegram,
    recurringCampaignTarget: recipient.recurringCampaignTarget,
  });
  const send = useComposeSubmit({ recipient, message, schedule });

  // Which platform's chrome the mockup wears. Page-level because it belongs to
  // neither domain: it changes nothing about the send.
  const [previewPlatform, setPreviewPlatform] = useState("whatsapp");
  const galleryModal = useRef(null);

  useEffect(() => {
    async function load() {
      try {
        setPageData(await apiJson("/compose"));
      } catch (err) {
        setLoadError(err.message || t("compose.loadFailed"));
      }
    }
    load();
  }, [t]);

  useShareImport({
    shareId,
    setSearchParams,
    addFiles: message.attachments.addFiles,
    setMessageType: message.setMessageType,
    setText: message.setText,
    setCaption: message.setCaption,
    notify,
    t,
  });

  if (!pageData) {
    return (
      <DashboardLayout>
        <div className="w-full py-2 sm:py-4">
          {loadError ? (
            <div className="alert alert-error">
              <span>{loadError}</span>
            </div>
          ) : (
            <span className="loading loading-spinner loading-lg" />
          )}
        </div>
      </DashboardLayout>
    );
  }

  const {
    contacts,
    groups,
    channels,
    localContacts,
    contactGroups,
    templates,
    labels,
    connectionState,
    telegramChats = [],
    telegramConnected = false,
    telegramUserChats = [],
    telegramPersonalConnected = false,
    recipientCounts = {},
  } = pageData;

  const anyTelegramConnected = telegramConnected || telegramPersonalConnected;
  // Why the Telegram platform tabs are unavailable, if they are. Interactive
  // types are *not* a reason: Telegram sends polls with `sendPoll` and buttons
  // with a keyboard — only albums and a missing connection block it.
  const telegramBlocked =
    !anyTelegramConnected || message.messageType === "album";
  const telegramBlockedReason = !anyTelegramConnected
    ? t("compose.connectTelegramFirst")
    : message.messageType === "album"
      ? t("compose.albumsWhatsAppOnly")
      : undefined;

  const waConnected = connectionState?.status === "connected";
  // "Never connected" vs "was connected, offline now" — the former has nothing
  // synced yet and gets a hard empty-state callout instead of a picker with
  // nothing in it; the latter keeps the existing soft banner since scheduling
  // while briefly offline is intentional (the job just waits for reconnection).
  const waEverConnected =
    contacts.length > 0 || groups.length > 0 || channels.length > 0;
  // An immediate send while WhatsApp is offline doesn't fail — it queues and
  // retries once reconnected (see messageProcessor.js) — but the button should
  // say so, rather than implying the message went out right away.
  const willQueueOffline =
    !schedule.isScheduled && recipient.wantsWhatsAppTarget && !waConnected;

  const directory = {
    contacts,
    groups,
    channels,
    localContacts,
    contactGroups,
    labels,
    recipientCounts,
    searchContacts,
    searchGroups,
    searchChannels,
    // Already `{value, label, meta}` and already filtered to what can be posted
    // to — the server builds picker options now rather than shipping directory
    // documents for the browser to map and filter.
    telegramChatOptions:
      recipient.telegramIdentity === "personal"
        ? telegramUserChats
        : telegramChats,
    telegramChatSearch:
      recipient.telegramIdentity === "personal"
        ? searchTelegramUserChats
        : searchTelegramChats,
  };

  const connection = {
    waConnected,
    waEverConnected,
    anyTelegramConnected,
    telegramConnected,
    telegramPersonalConnected,
    telegramBlocked,
    telegramBlockedReason,
  };

  const error = send.error ?? loadError;

  return (
    <DashboardLayout>
      <div className="w-full py-2 sm:py-4">
        <div className="mb-6 flex flex-col items-start justify-between gap-4 md:mb-8 md:flex-row md:items-center">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight sm:text-3xl">
              <i className="fa-solid fa-pen-to-square text-primary" />
              {t("compose.title")}
            </h1>
            <p className="text-base-content/60 mt-1">{t("compose.subtitle")}</p>
          </div>
          {connectionState?.status !== "connected" ? (
            <div
              role="alert"
              className="alert alert-warning max-w-md shadow-lg"
            >
              <i className="fa-solid fa-triangle-exclamation text-xl" />
              <div>
                <h3 className="font-bold">{t("compose.deviceOffline")}</h3>
                <div className="text-xs">{t("compose.deviceOfflineHint")}</div>
              </div>
              <Link to="/session" className="btn btn-sm btn-ghost gap-2">
                <i className="fa-solid fa-plug" />
                {t("common.connect")}
              </Link>
            </div>
          ) : (
            <div className="badge badge-success gap-2 p-3 font-semibold text-success-content">
              <div className="w-2 h-2 rounded-full bg-success-content animate-pulse" />
              {t("compose.online")}
            </div>
          )}
        </div>

        {error && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                send.setError(null);
                setLoadError(null);
              }}
              aria-label={t("common.dismissError")}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        )}

        {send.success && (
          <div className="alert alert-success mb-6" role="status">
            <i className="fa-solid fa-circle-check" />
            <span>{send.success}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => send.setSuccess(null)}
              aria-label={t("compose.dismissConfirmation")}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 xl:col-span-8 space-y-6">
            <form onSubmit={send.submit}>
              <RecipientCard
                recipient={recipient}
                directory={directory}
                connection={connection}
              />
              <MessageCard
                message={message}
                capability={recipient.capability}
                targetType={recipient.targetType}
                templates={templates}
                onOpenGallery={() => galleryModal.current?.showModal()}
              />
              <ScheduleCard
                schedule={schedule}
                recurringCampaignTarget={recipient.recurringCampaignTarget}
                loading={send.loading}
                isValid={send.isValid}
                willQueueOffline={willQueueOffline}
              />
            </form>
          </div>

          <ComposePreview
            recipient={recipient}
            message={message}
            previewPlatform={previewPlatform}
            onPreviewPlatformChange={setPreviewPlatform}
          />
        </div>

        <MediaLightbox
          media={message.attachments.viewingMedia}
          onClose={() => message.attachments.setViewingMedia(null)}
        />

        <GalleryPicker
          modalRef={galleryModal}
          onConfirm={(picked) =>
            message.attachments.setGalleryPicks((current) => {
              // Picking the same item twice would queue it twice.
              const seen = new Set(current.map((entry) => entry.id));
              return [
                ...current,
                ...picked.filter((item) => !seen.has(item.id)),
              ];
            })
          }
        />
      </div>
    </DashboardLayout>
  );
}
