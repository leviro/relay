import intlTelInput from "intl-tel-input";
import "intl-tel-input/styles";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import ActionMenu from "../components/ActionMenu.jsx";
import ConnectionGate from "../components/ConnectionGate.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import GalleryPicker from "../components/GalleryPicker.jsx";
import InteractiveBuilder, {
  emptyInteractive,
} from "../components/InteractiveBuilder.jsx";
import MarkdownEditor from "../components/MarkdownEditor.jsx";
import MediaLightbox from "../components/MediaLightbox.jsx";
import MessagePreview, {
  PreviewHeader,
  PreviewPlatformToggle,
} from "../components/MessagePreview.jsx";
import ScrollTabs from "../components/ScrollTabs.jsx";
import SearchableSelect from "../components/SearchableSelect.jsx";
import { useToast } from "../components/Toast.jsx";
import { api, apiJson } from "../lib/api.js";
import { detectCountryCode } from "../lib/countryLookup.js";
import { formatTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import {
  INTERACTIVE_TYPES,
  interactivePreviewText,
  isInteractiveComplete,
} from "../lib/interactive.js";
import { unsupportedReason } from "../lib/messageCapabilities.js";
import { headerSubtitle } from "../lib/recipientHeader.js";
import { chatKindKey } from "../lib/recipientIdentity.js";
import { toWhatsApp } from "../lib/richText.js";
import {
  messageTypeForFiles,
  partitionShareFiles,
  shareText,
} from "../lib/shareImport.js";
import {
  clearPendingShare,
  discardShare,
  readShare,
} from "../lib/shareInbox.js";
import { fetchUploadLimits } from "../lib/uploadLimits.js";
import { useRecipientProfile } from "../lib/useRecipientProfile.js";
import { useRecipientSearch } from "../lib/useRecipientSearch.js";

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

const ACCEPT_TYPES = {
  image: "image/jpeg,image/png,image/gif,image/webp",
  video: "video/mp4,video/webm,video/quicktime",
  audio: "audio/mpeg,audio/ogg,audio/wav,audio/mp3,audio/m4a",
  // WhatsApp and Telegram both accept an arbitrary file as a document, so the
  // picker does not narrow it to office formats — the server's allowlist is
  // the boundary, and a picker stricter than the server just hides valid files.
  document: "",
  album:
    "image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime",
};

/** The media sub-type tabs, in the order they are offered. */
const MEDIA_TYPE_TABS = [
  { key: "image", icon: "fa-image" },
  { key: "video", icon: "fa-video" },
  { key: "audio", icon: "fa-music" },
  { key: "document", icon: "fa-file-alt" },
  { key: "album", icon: "fa-images" },
];

/**
 * The types the "Media" tab stands for. `album` is in `MEDIA_TYPE_TABS` too,
 * so the group tab has to include it or picking an album would unlight the
 * very tab whose sub-tabs are on screen.
 */
const MEDIA_GROUP_TYPES = MEDIA_TYPE_TABS.map((tab) => tab.key);

/** @see INTERACTIVE_TYPES — kept beside the media icons for the same reason. */
const INTERACTIVE_ICONS = {
  poll: "fa-square-poll-vertical",
  buttons: "fa-hand-pointer",
  list: "fa-list-ul",
};

/** Gallery icons for the kinds that have no thumbnail of their own. */
const GALLERY_TYPE_ICONS = {
  video: "fa-film",
  audio: "fa-music",
  document: "fa-file-lines",
};

/** Only these render in a lightbox; a document opens nothing. */
function isViewable(mediaType) {
  return mediaType === "image" || mediaType === "video";
}

function formatFileSize(bytes) {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / k ** i).toFixed(2))} ${sizes[i]}`;
}

function formatDuration(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function minDateTime() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 16);
}

function defaultScheduleTime() {
  const date = new Date();
  date.setHours(date.getHours() + 1);
  date.setMinutes(Math.ceil(date.getMinutes() / 5) * 5);
  date.setSeconds(0);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

export default function Compose() {
  const { t } = useTranslation();
  // The directory pickers search on the server. The page is given a first page
  // of each list to render before anything is typed; everything after that is
  // one bounded query per keystroke burst rather than the whole directory sent
  // ahead of time — see client/src/lib/useRecipientSearch.js.
  const searchContacts = useRecipientSearch("contact");
  const searchGroups = useRecipientSearch("group");
  const searchChannels = useRecipientSearch("channel");
  const searchTelegramChats = useRecipientSearch("telegram_chat");
  const searchTelegramUserChats = useRecipientSearch("telegram_user_chat");
  const [pageData, setPageData] = useState(null);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const [sendPlatforms, setSendPlatforms] = useState("whatsapp");
  // Which Telegram identity sends: the bot, or the connected personal
  // account. They have separate chat lists, so switching clears the picked
  // chat rather than leaving an id the other identity cannot address.
  const [telegramIdentity, setTelegramIdentity] = useState("bot");
  const [telegramChatId, setTelegramChatId] = useState("");

  // Poll / buttons / list payload. Reset whenever the type changes so a half
  // built poll never leaks into a list menu.
  const [interactive, setInteractive] = useState(() =>
    emptyInteractive("poll"),
  );

  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const shareId = searchParams.get("share") || "";

  const [targetType, setTargetType] = useState("contact");
  const [target, setTarget] = useState("");
  const [targetName, setTargetName] = useState("");
  const [customNumber, setCustomNumber] = useState("");
  const [customJid, setCustomJid] = useState("");
  const [isPhoneValid, setIsPhoneValid] = useState(true);

  const [messageType, setMessageType] = useState("text");
  // Which platform's chrome the mockup wears. Independent of where the message
  // is actually going: an operator sending to both wants to check each.
  const [previewPlatform, setPreviewPlatform] = useState("whatsapp");
  const [text, setText] = useState("");
  const [mediaFiles, setMediaFiles] = useState([]); // [{file, preview}]
  // Media picked from the gallery: sent by id, so nothing is re-uploaded.
  const [galleryPicks, setGalleryPicks] = useState([]);
  const [saveToGallery, setSaveToGallery] = useState(false);
  const galleryModal = useRef(null);
  const [caption, setCaption] = useState("");
  const [ptt, setPtt] = useState(false);

  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [recurrence, setRecurrence] = useState("");

  const [loading, setLoading] = useState(false);
  const [viewingMedia, setViewingMedia] = useState(null);

  const [audioPlaying, setAudioPlaying] = useState(null);
  const [audioProgress, setAudioProgress] = useState({});
  const [audioDuration, setAudioDuration] = useState({});
  const audioElementRef = useRef(null);

  const [labelChats, setLabelChats] = useState([]);

  const phoneInputRef = useRef(null);
  const phoneInputInstanceRef = useRef(null);

  useEffect(() => {
    async function load() {
      try {
        const data = await apiJson("/compose");
        setPageData(data);
      } catch (err) {
        setError(err.message || t("compose.loadFailed"));
      }
    }
    load();
  }, [t]);

  // A share handed over by the operating system.
  //
  // Only an id travels in the URL; the files themselves are in Cache Storage,
  // parked there by the service worker (see `lib/shareInbox.js`). They are
  // dropped into the same `mediaFiles` shape the file picker produces, so
  // everything downstream — previews, the send path, save-to-gallery — treats
  // a shared photo exactly like a picked one.
  //
  // The bucket is deleted only once the files are in state: an import that
  // fails half way leaves the share where it was, so reloading retries it.
  const consumedShare = useRef("");
  useEffect(() => {
    if (!shareId || consumedShare.current === shareId) return;
    consumedShare.current = shareId;
    let cancelled = false;

    // Only the one key — the page may grow other parameters, and this runs
    // after the import so a reload does not re-import an already-freed share.
    const dropShareParam = () =>
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete("share");
          return next;
        },
        { replace: true },
      );

    (async () => {
      try {
        const share = await readShare(shareId);
        if (cancelled) return;
        if (!share) {
          notify(t("share.error.expired"), "warning");
          dropShareParam();
          return;
        }

        const limits = await fetchUploadLimits().catch(() => null);
        const { accepted, rejected } = await partitionShareFiles(
          share.files,
          limits,
        );
        if (cancelled) return;

        const sharedText = shareText(share);
        if (accepted.length > 0) {
          const type = messageTypeForFiles(accepted.map((row) => row.type));
          setMessageType(type);
          setMediaFiles(
            accepted.map(({ file }) => ({
              uid: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
              file,
              // The same rule the file picker uses, so a shared file and a
              // picked one preview identically.
              preview: ["image", "video", "audio"].includes(type)
                ? URL.createObjectURL(file)
                : null,
            })),
          );
          if (sharedText) setCaption(sharedText);
          notify(
            t("share.importedFiles", { count: accepted.length }),
            "success",
          );
        } else if (sharedText) {
          setMessageType("text");
          setText(sharedText);
          notify(t("share.importedText"), "success");
        }

        if (rejected.length > 0) {
          notify(t("share.skipped", { count: rejected.length }), "warning");
        }

        await discardShare(shareId);
        clearPendingShare();
        dropShareParam();
      } catch {
        if (cancelled) return;
        notify(t("share.error.unreadable"), "error");
        dropShareParam();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [shareId, setSearchParams, notify, t]);

  // Reset state that belongs to the previous target (mirrors old
  // $watch("targetType")). Deliberately keyed on targetType alone: the helpers
  // only touch refs and functional setState, and including their (per-render)
  // identities would re-run this on every render.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (targetType !== "custom") destroyPhoneInput();
    if (targetType !== "label") setLabelChats([]);
  }, [targetType]);

  // Correct a target/type pair WhatsApp doesn't accept, however it arose.
  //
  // The buttons for the unsupported types aren't rendered for these targets,
  // so the pair can only appear from something that sets the type without
  // going through them: switching the target while a type is already picked,
  // or loading a template whose own type is a document. Keying this on both
  // values is what covers the second path — keyed on `targetType` alone (as it
  // was) a document template loaded onto a channel stayed selected, invisibly,
  // until the server rejected the send.
  // Everything a message type has to be compatible with, in one object, so the
  // tabs and the effect that clears an invalid selection read the same rules.
  const capability = useMemo(
    () => ({ sendPlatforms, telegramIdentity, targetType }),
    [sendPlatforms, telegramIdentity, targetType],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: clearAllMedia is re-created each render; the capability object is the real trigger
  useEffect(() => {
    if (!unsupportedReason(messageType, capability)) return;
    setMessageType("text");
    clearAllMedia();
  }, [capability, messageType]);

  function initPhoneInput() {
    if (phoneInputInstanceRef.current || !phoneInputRef.current) return;
    const instance = intlTelInput(phoneInputRef.current, {
      initialCountryLookup: () => detectCountryCode("eg"),
      loadUtils: () => import("intl-tel-input/utils"),
      separateDialCode: true,
      placeholderNumberType: "MOBILE",
      countryOrder: ["eg", "sa", "ae", "us", "gb"],
      containerClass: "w-full",
      dropdownParent: document.body,
    });
    phoneInputInstanceRef.current = instance;
    phoneInputRef.current.addEventListener("countrychange", () =>
      setIsPhoneValid(true),
    );
  }

  function destroyPhoneInput() {
    phoneInputInstanceRef.current?.destroy();
    phoneInputInstanceRef.current = null;
  }

  function getFullPhoneNumber() {
    return phoneInputInstanceRef.current
      ? phoneInputInstanceRef.current.getNumber()
      : customNumber;
  }

  function validatePhone() {
    if (phoneInputInstanceRef.current && customNumber) {
      setIsPhoneValid(phoneInputInstanceRef.current.isValidNumber());
    } else {
      setIsPhoneValid(!!customNumber);
    }
  }

  const loadLabelChats = useCallback(async (labelId) => {
    if (!labelId) return setLabelChats([]);
    try {
      setLabelChats([]);
      const data = await apiJson(
        `/compose/label-chats?labelId=${encodeURIComponent(labelId)}`,
      );
      setLabelChats(data.chats || []);
    } catch {
      setLabelChats([]);
    }
  }, []);

  useEffect(() => {
    if (targetType === "label" && target) loadLabelChats(target);
  }, [loadLabelChats, target, targetType]);

  const recurringCampaignTarget =
    targetType === "label" ||
    (targetType === "contact_group" && target.startsWith("lg_"));

  useEffect(() => {
    if (recurringCampaignTarget) setRecurrence("");
  }, [recurringCampaignTarget]);

  const wantsTelegram = sendPlatforms !== "whatsapp";
  const wantsWhatsAppTarget = sendPlatforms !== "telegram";

  // Telegram doesn't support recurrence or albums yet — dropping back to
  // WhatsApp-only recurrence/album state rather than letting the form hold a
  // combination the backend will reject.
  useEffect(() => {
    if (wantsTelegram && recurrence) setRecurrence("");
  }, [wantsTelegram, recurrence]);

  // An album and an interactive message used to silently rewrite the
  // *destination* instead — switching you back to WhatsApp-only, or back to
  // the bot — which undid a choice you had just made by hand. The effect above
  // clears the message type instead, and the tab stays visible-but-disabled
  // with a tooltip saying why, so the reason is on screen rather than inferred
  // from a control that moved on its own.

  // Land on whichever Telegram identity is actually connected. Defaulting to
  // "Bot" when only the personal account is linked leaves the form pointing at
  // a disabled tab with an empty chat list, which reads as broken.
  useEffect(() => {
    if (!pageData) return;
    const { telegramConnected, telegramPersonalConnected } = pageData;
    setTelegramIdentity((current) => {
      if (current === "bot" && !telegramConnected && telegramPersonalConnected)
        return "personal";
      if (
        current === "personal" &&
        !telegramPersonalConnected &&
        telegramConnected
      )
        return "bot";
      return current;
    });
  }, [pageData]);

  function setMsgType(type) {
    setMessageType(type);
    if (type !== "text" && !INTERACTIVE_TYPES.includes(type)) return;
    clearAllMedia();
    if (INTERACTIVE_TYPES.includes(type))
      setInteractive(emptyInteractive(type));
  }

  function clearAllMedia() {
    stopAudioPreview();
    setAudioProgress({});
    setAudioDuration({});
    setMediaFiles((current) => {
      for (const f of current) {
        if (f.preview) URL.revokeObjectURL(f.preview);
      }
      return [];
    });
    setCaption("");
  }

  function removeMedia(index) {
    if (audioPlaying === index) stopAudioPreview();
    setMediaFiles((current) => {
      const file = current[index];
      if (file?.preview) URL.revokeObjectURL(file.preview);
      return current.filter((_, i) => i !== index);
    });
    setAudioProgress((p) => {
      const next = { ...p };
      delete next[index];
      return next;
    });
    setAudioDuration((d) => {
      const next = { ...d };
      delete next[index];
      return next;
    });
  }

  function viewMedia(file, type) {
    setViewingMedia({ type, src: file.preview });
  }

  function toggleAudioPreview(file, idx) {
    if (audioPlaying === idx && audioElementRef.current) {
      audioElementRef.current.pause();
      setAudioPlaying(null);
      return;
    }
    stopAudioPreview();
    const audio = new Audio(file.preview);
    audioElementRef.current = audio;
    setAudioPlaying(idx);
    audio.addEventListener("timeupdate", () => {
      if (audio.duration) {
        setAudioProgress((p) => ({
          ...p,
          [idx]: (audio.currentTime / audio.duration) * 100,
        }));
        setAudioDuration((d) => ({ ...d, [idx]: audio.currentTime }));
      }
    });
    audio.addEventListener("ended", () => {
      setAudioPlaying(null);
      setAudioProgress((p) => ({ ...p, [idx]: 0 }));
      setAudioDuration((d) => ({ ...d, [idx]: 0 }));
    });
    audio.play();
  }

  function stopAudioPreview() {
    audioElementRef.current?.pause();
    audioElementRef.current = null;
    setAudioPlaying(null);
  }

  function loadTemplate(template) {
    setMessageType(template.type);
    if (template.type === "text") setText(template.content);
    else setCaption(template.content);
  }

  function handleFileChange(event) {
    const files = Array.from(event.target.files);
    const additions = files.map((file) => ({
      // Stable identity so React keys survive removal/reordering — the
      // list is keyed on this, while removeMedia still works by index.
      uid: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      preview: ["image", "video", "audio"].includes(messageType)
        ? URL.createObjectURL(file)
        : null,
    }));
    setMediaFiles((current) => [...current, ...additions]);
    event.target.value = "";
  }

  const attachmentCount = mediaFiles.length + galleryPicks.length;
  const isInteractive = INTERACTIVE_TYPES.includes(messageType);
  const isTelegramPreview = previewPlatform === "telegram";
  // An interactive message carries neither `text` nor an attachment — its
  // content lives in `interactive` — so gating the preview and the send button
  // on those two alone left polls, buttons and list menus permanently
  // "incomplete" no matter how many fields were filled in.
  const interactiveReady =
    isInteractive && isInteractiveComplete(messageType, interactive);
  const hasContent = isInteractive
    ? Boolean(interactivePreviewText(messageType, interactive))
    : messageType === "text"
      ? text.length > 0
      : attachmentCount > 0;
  // Which platforms this message is actually going to, which is what the
  // preview frame announces. Driven by the send selection, not the preview
  // toggle: "both" only exists on the former, and it is the fact worth
  // signalling.
  const destinationFrameClass =
    sendPlatforms === "both"
      ? "preview-frame-both"
      : sendPlatforms === "telegram"
        ? "preview-frame-telegram"
        : "preview-frame-whatsapp";

  // Uploads and gallery picks are the same attachment as far as the recipient
  // is concerned — a gallery send copies the file into uploads/ and queues the
  // copy — so the preview draws them from one list. Gallery items are shaped
  // like an upload rather than the preview learning a second shape.
  const previewAttachments = useMemo(
    () => [
      ...mediaFiles,
      ...galleryPicks.map((item) => ({
        uid: `gallery-${item.id}`,
        preview: item.url,
        file: {
          name: item.title,
          size: item.size ?? 0,
          type: item.mimeType ?? "",
        },
      })),
    ],
    [mediaFiles, galleryPicks],
  );

  // Canonical markdown rendered to WhatsApp's own single-marker syntax, so the
  // phone mockup shows the literal text WhatsApp will receive and format.
  const previewText = toWhatsApp(text);
  const previewCaption = toWhatsApp(caption);
  // The header data for whichever platform the preview is currently showing.
  // Telegram's two identities are separate sources — the bot and the personal
  // account see different things about the same chat — so the platform key
  // carries the identity, not just "telegram".
  const previewProfilePlatform = isTelegramPreview
    ? telegramIdentity === "personal"
      ? "telegram_user"
      : "telegram"
    : "whatsapp";
  const previewProfileTarget = isTelegramPreview ? telegramChatId : target;
  const { profile: recipientProfile } = useRecipientProfile({
    platform: previewProfilePlatform,
    target: previewProfileTarget,
    enabled: targetType !== "status",
  });
  const { subtitle: recipientSubtitle, online: recipientOnline } =
    headerSubtitle(recipientProfile, { t, formatTime });

  const acceptTypes = ACCEPT_TYPES[messageType] || "";
  const displayTargetName = (() => {
    if (targetName)
      return targetName.length > 20
        ? `${targetName.slice(0, 20)}…`
        : targetName;
    if (!target) return "—";
    const base = target.split("@")[0];
    return base.length > 20 ? `${base.slice(0, 20)}…` : base;
  })();

  const isValid = (() => {
    if (wantsWhatsAppTarget) {
      let hasTarget = false;
      if (
        [
          "contact",
          "group",
          "channel",
          "local_contact",
          "contact_group",
          "label",
        ].includes(targetType)
      ) {
        hasTarget = !!target;
      } else if (targetType === "custom") {
        hasTarget = !!customNumber && isPhoneValid;
      } else if (targetType === "jid") {
        hasTarget = !!customJid;
      } else if (targetType === "status") {
        hasTarget = true;
      }
      if (!hasTarget) return false;
    }
    if (wantsTelegram && !telegramChatId) return false;
    if (isInteractive) {
      if (!interactiveReady) return false;
    } else if (messageType === "text") {
      if (!text) return false;
    } else if (attachmentCount === 0) return false;
    if (isScheduled && !scheduleAt) return false;
    return true;
  })();

  function resetComposeForm() {
    destroyPhoneInput();
    setSendPlatforms("whatsapp");
    setTelegramIdentity("bot");
    setTelegramChatId("");
    setTargetType("contact");
    setTarget("");
    setTargetName("");
    setCustomNumber("");
    setCustomJid("");
    setIsPhoneValid(true);
    setMessageType("text");
    setText("");
    clearAllMedia();
    setPtt(false);
    setIsScheduled(false);
    setScheduleAt("");
    setRecurrence("");
    setLabelChats([]);
    setViewingMedia(null);
    setGalleryPicks([]);
    setSaveToGallery(false);
  }

  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    setSuccess(null);
    const formData = new FormData();
    formData.append("sendPlatforms", sendPlatforms);
    if (wantsTelegram) {
      formData.append("telegramChatId", telegramChatId);
      formData.append("telegramIdentity", telegramIdentity);
    }

    if (wantsWhatsAppTarget) {
      formData.append("targetType", targetType);
      if (targetType === "custom")
        formData.append("target", getFullPhoneNumber());
      else if (targetType === "jid") formData.append("target", customJid);
      else if (targetType === "status")
        formData.append("target", "status@broadcast");
      else formData.append("target", target);
    }

    formData.append("messageType", messageType);
    if (INTERACTIVE_TYPES.includes(messageType)) {
      formData.append("interactive", JSON.stringify(interactive));
    }
    formData.append("text", text);
    formData.append("caption", caption);
    formData.append("ptt", ptt);
    for (const f of mediaFiles) {
      formData.append("media", f.file);
    }
    if (galleryPicks.length > 0) {
      formData.append(
        "galleryItemIds",
        JSON.stringify(galleryPicks.map((item) => item.id)),
      );
    }
    if (saveToGallery && mediaFiles.length > 0) {
      formData.append("saveToGallery", "true");
    }
    if (isScheduled && scheduleAt) {
      formData.append("scheduleAt", new Date(scheduleAt).toISOString());
      if (recurrence) formData.append("recurrence", recurrence);
    }

    try {
      const response = await api("/compose", {
        method: "POST",
        body: formData,
      });
      const data = await response.json();
      if (data.success) {
        setError(null);
        const baseMessage =
          data.message ||
          (isScheduled ? t("compose.scheduled") : t("compose.queued"));
        resetComposeForm();
        setSuccess(
          data.data?.telegramWarning
            ? `${baseMessage} ${data.data.telegramWarning}`
            : baseMessage,
        );
      } else {
        setError(data.error || t("compose.sendFailed"));
      }
    } catch {
      setError(t("compose.networkError"));
    } finally {
      setLoading(false);
    }
  }

  if (!pageData) {
    return (
      <DashboardLayout>
        <div className="w-full py-2 sm:py-4">
          {error ? (
            <div className="alert alert-error">
              <span>{error}</span>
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
  const telegramBlocked = !anyTelegramConnected || messageType === "album";
  const telegramBlockedReason = !anyTelegramConnected
    ? t("compose.connectTelegramFirst")
    : messageType === "album"
      ? t("compose.albumsWhatsAppOnly")
      : undefined;
  // Already `{value, label, meta}` and already filtered to what can be posted
  // to — the server builds picker options now rather than shipping directory
  // documents for the browser to map and filter.
  const telegramChatOptions =
    telegramIdentity === "personal" ? telegramUserChats : telegramChats;
  const telegramChatSearch =
    telegramIdentity === "personal"
      ? searchTelegramUserChats
      : searchTelegramChats;

  const waConnected = connectionState?.status === "connected";
  // "Never connected" vs "was connected, offline now" — the former has
  // nothing synced yet and gets a hard empty-state callout instead of a
  // picker with nothing in it; the latter keeps the existing soft banner
  // since scheduling while briefly offline is intentional (the job just
  // waits for reconnection).
  const waEverConnected =
    contacts.length > 0 || groups.length > 0 || channels.length > 0;
  // An immediate send while WhatsApp is offline doesn't fail — it queues and
  // retries once reconnected (see messageProcessor.js) — but the button
  // should say so, rather than implying the message went out right away.
  const willQueueOffline = !isScheduled && wantsWhatsAppTarget && !waConnected;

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
              onClick={() => setError(null)}
              aria-label={t("common.dismissError")}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        )}

        {success && (
          <div className="alert alert-success mb-6" role="status">
            <i className="fa-solid fa-circle-check" />
            <span>{success}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setSuccess(null)}
              aria-label={t("compose.dismissConfirmation")}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 xl:col-span-8 space-y-6">
            <form onSubmit={submit}>
              <div className="card bg-base-100 shadow-xl border border-base-200 card-hover animate-fade-in-up">
                <div className="card-body">
                  <h2 className="card-title text-sm uppercase tracking-wide opacity-70 mb-4 flex items-center gap-2">
                    <i className="fa-solid fa-users text-primary" />
                    {t("compose.step1")}
                  </h2>

                  {/* Three tabs, one of which carries two brand marks and a
                      "+", never fitted a phone: the row wrapped and "Telegram"
                      was orphaned under a rounded container that still looked
                      like it belonged to the line above. It scrolls now. */}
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
                            onClick={() => {
                              setTargetType(type.id);
                              setTarget("");
                            }}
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
                          {targetType === "contact" && (
                            <div className="form-control">
                              <label htmlFor="field-9" className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-user text-primary" />
                                  {t("compose.whatsAppContact")}
                                </span>
                              </label>
                              <SearchableSelect
                                id="field-9"
                                value={target}
                                onChange={(value, option) => {
                                  setTarget(value);
                                  setTargetName(option?.label || "");
                                }}
                                placeholder={t("compose.searchContacts")}
                                emptyText={t("compose.noContacts")}
                                options={contacts}
                                onSearch={searchContacts}
                                totalCount={recipientCounts.contact}
                                selectedLabel={targetName}
                              />
                            </div>
                          )}

                          {targetType === "group" && (
                            <div className="form-control">
                              <label htmlFor="field-8" className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-users text-primary" />
                                  {t("compose.whatsAppGroup")}
                                </span>
                              </label>
                              <SearchableSelect
                                id="field-8"
                                value={target}
                                onChange={(value, option) => {
                                  setTarget(value);
                                  setTargetName(option?.label || "");
                                }}
                                placeholder={t("compose.searchGroups")}
                                emptyText={t("compose.noGroups")}
                                options={groups}
                                onSearch={searchGroups}
                                totalCount={recipientCounts.group}
                                selectedLabel={targetName}
                              />
                            </div>
                          )}

                          {targetType === "local_contact" && (
                            <div className="form-control">
                              <label htmlFor="field-7" className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-address-book text-primary" />
                                  {t("compose.targetLocalContact")}
                                </span>
                              </label>
                              <SearchableSelect
                                id="field-7"
                                value={target}
                                onChange={(value, option) => {
                                  setTarget(value);
                                  setTargetName(option?.label || "");
                                }}
                                placeholder={t("compose.searchLocalContacts")}
                                emptyText={t("compose.noLocalContacts")}
                                options={localContacts.map((contact) => ({
                                  value: contact.phoneNumber,
                                  label: contact.name,
                                  meta: contact.phoneNumber,
                                }))}
                              />
                              <div className="label">
                                <Link
                                  to="/contacts"
                                  className="text-sm link link-primary gap-1"
                                >
                                  <i className="fa-solid fa-gear" />
                                  {t("compose.manageContacts")}
                                </Link>
                              </div>
                            </div>
                          )}

                          {targetType === "contact_group" && (
                            <div className="form-control">
                              <label htmlFor="field-6" className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-folder-open text-primary" />
                                  {t("compose.targetLocalGroup")}
                                </span>
                              </label>
                              <SearchableSelect
                                id="field-6"
                                value={target}
                                onChange={(value, option) => {
                                  setTarget(value);
                                  setTargetName(option?.label || "");
                                }}
                                placeholder={t("compose.searchLocalGroups")}
                                emptyText={t("compose.noLocalGroups")}
                                options={contactGroups.map((group) => ({
                                  value: `lg_${group.id}`,
                                  label: group.name,
                                }))}
                              />
                            </div>
                          )}

                          {targetType === "custom" && (
                            <div className="form-control">
                              <div className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-phone text-primary" />
                                  {t("compose.phoneNumber")}
                                </span>
                              </div>
                              <div className="flex gap-2">
                                <div className="flex-1">
                                  <input
                                    autoComplete="tel"
                                    type="tel"
                                    ref={(el) => {
                                      phoneInputRef.current = el;
                                      if (el) initPhoneInput();
                                    }}
                                    className="input  w-full ps-10"
                                    placeholder={t("compose.phonePlaceholder")}
                                    value={customNumber}
                                    onBlur={validatePhone}
                                    onChange={(event) => {
                                      setCustomNumber(event.target.value);
                                      validatePhone();
                                    }}
                                  />
                                </div>
                              </div>
                              <div className="label">
                                <span className="text-sm opacity-70 text-wrap text-center">
                                  {t("compose.phoneHint")}
                                </span>
                                {!isPhoneValid && customNumber && (
                                  <span className="text-error text-xs">
                                    {t("compose.invalidFormat")}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}

                          {targetType === "channel" && (
                            <div className="form-control">
                              <label htmlFor="field-5" className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-bullhorn text-primary" />
                                  {t("compose.targetChannel")}
                                </span>
                              </label>
                              <SearchableSelect
                                id="field-5"
                                value={target}
                                onChange={(value, option) => {
                                  setTarget(value);
                                  setTargetName(option?.label || "");
                                }}
                                placeholder={t("compose.searchChannels")}
                                emptyText={t("compose.noChannels")}
                                options={channels}
                                onSearch={searchChannels}
                                totalCount={recipientCounts.channel}
                                selectedLabel={targetName}
                              />
                              <div
                                role="alert"
                                className="alert alert-info mt-3 text-sm"
                              >
                                <i className="fa-solid fa-circle-info" />
                                <div>
                                  <span className="font-semibold">
                                    {t("compose.channelPosting")}
                                  </span>{" "}
                                  <span>{t("compose.channelPostingHint")}</span>
                                </div>
                              </div>
                            </div>
                          )}

                          {targetType === "jid" && (
                            <div className="form-control">
                              <div
                                role="alert"
                                className="alert alert-error mb-3 text-sm"
                              >
                                <i className="fa-solid fa-skull-crossbones" />
                                <div>
                                  <span className="font-bold">
                                    ⚠️ {t("compose.developersOnly")}
                                  </span>
                                  <p className="text-xs mt-1">
                                    {t("compose.developersOnlyHint")}
                                  </p>
                                </div>
                              </div>
                              <div className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-code text-primary" />
                                  {t("compose.targetJid")}
                                </span>
                              </div>
                              <div className="flex gap-2">
                                <input
                                  autoComplete="off"
                                  type="text"
                                  className="input  w-full font-mono flex-1"
                                  placeholder="e.g. 201000000000@s.whatsapp.net"
                                  value={customJid}
                                  onChange={(event) =>
                                    setCustomJid(event.target.value)
                                  }
                                />
                              </div>
                              <div className="label">
                                <span className="text-sm opacity-70 text-wrap text-center">
                                  {t("compose.validFormats")}{" "}
                                  <code className="text-xs">
                                    number@s.whatsapp.net
                                  </code>
                                  ,{" "}
                                  <code className="text-xs">groupid@g.us</code>,{" "}
                                  <code className="text-xs">
                                    newsletter@newsletter
                                  </code>
                                </span>
                              </div>
                            </div>
                          )}

                          {targetType === "status" && (
                            <div className="alert alert-info gap-2">
                              <i className="fa-solid fa-circle-info" />
                              {t("compose.selectedStatus")}
                            </div>
                          )}

                          {targetType === "label" && (
                            <div className="form-control">
                              <label htmlFor="field-4" className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-tag text-primary" />
                                  {t("compose.whatsAppLabel")}
                                </span>
                              </label>
                              <SearchableSelect
                                id="field-4"
                                value={target}
                                onChange={(value) => setTarget(value)}
                                placeholder={t("compose.searchLabels")}
                                emptyText={t("compose.noLabels")}
                                options={(labels || []).map((label) => ({
                                  value: label.waId,
                                  label: label.name,
                                }))}
                              />
                              {labelChats.length > 0 && (
                                <div className="mt-3">
                                  <p className="text-xs text-base-content/60 mb-2">
                                    <i className="fa-solid fa-users text-primary" />{" "}
                                    {t("compose.labelChatCount", {
                                      count: labelChats.length,
                                    })}
                                  </p>
                                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                                    {labelChats.map((c) => (
                                      <span
                                        key={c.jid}
                                        className="badge badge-sm badge-ghost"
                                      >
                                        {c.name || t(chatKindKey(c.jid))}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                              {target && labelChats.length === 0 && (
                                <p className="text-xs text-base-content/50 mt-1">
                                  <i className="fa-solid fa-spinner fa-spin" />{" "}
                                  {t("compose.loadingChats")}
                                </p>
                              )}
                              <div
                                role="alert"
                                className="alert alert-info mt-3 text-xs"
                              >
                                <i className="fa-solid fa-shield-halved" />
                                {t("compose.labelCampaignHint")}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  )}

                  {wantsTelegram && (
                    <div
                      className={
                        wantsWhatsAppTarget
                          ? "mt-6 p-4 bg-base-200/50 rounded-lg"
                          : ""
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
                          onChange={(key) => {
                            setTelegramIdentity(key);
                            setTelegramChatId("");
                          }}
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
                              <Link
                                to="/telegram"
                                className="link link-primary"
                              >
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

              <div className="card bg-base-100 shadow-xl border border-base-200 mt-6 card-hover animate-fade-in-up">
                <div className="card-body">
                  <div className="flex flex-col sm:flex-row justify-between items-center mb-4">
                    <h2 className="card-title text-sm uppercase tracking-wide opacity-70 flex items-center gap-2">
                      <i className="fa-solid fa-message text-primary" />
                      {t("compose.step2")}
                    </h2>
                    <ActionMenu
                      label={t("compose.loadTemplate")}
                      icon="fa-file-lines"
                      buttonClassName="btn btn-sm btn-ghost gap-2"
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
                    // The three tabs are groups, not types: "Media" stays lit
                    // for any of image/video/audio/document, and "Interactive"
                    // for any of poll/buttons/list.
                    value={
                      MEDIA_GROUP_TYPES.includes(messageType)
                        ? "image"
                        : INTERACTIVE_TYPES.includes(messageType)
                          ? "poll"
                          : "text"
                    }
                    onChange={setMsgType}
                    items={[
                      {
                        value: "text",
                        label: t("messageType.text"),
                        icon: "fa-font",
                      },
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
                      onChange={(kind) => {
                        setMessageType(kind);
                        clearAllMedia();
                      }}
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
                      <div>
                        {mediaFiles.length > 0 && (
                          <div className="mb-4 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-medium flex items-center gap-2">
                                <i className="fa-solid fa-paperclip text-primary" />
                                {t("compose.attachedFiles", {
                                  count: mediaFiles.length,
                                })}
                              </span>
                              <button
                                type="button"
                                onClick={clearAllMedia}
                                className="btn btn-ghost btn-xs text-error gap-1"
                              >
                                <i className="fa-solid fa-trash" />
                                {t("compose.clearAll")}
                              </button>
                            </div>
                            <div
                              className={`grid gap-2 ${mediaFiles.length > 1 ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4" : "grid-cols-1 max-w-28"}`}
                            >
                              {mediaFiles.map((f, index) => (
                                <div
                                  key={f.uid}
                                  className={`relative group rounded-lg overflow-hidden bg-base-200 ${mediaFiles.length > 1 ? "aspect-square" : ["image", "video"].includes(messageType) ? "aspect-video" : "aspect-square"}`}
                                >
                                  {messageType === "image" && (
                                    <button
                                      type="button"
                                      className="block w-full h-full"
                                      onClick={() => viewMedia(f, "image")}
                                    >
                                      <img
                                        src={f.preview}
                                        alt={f.file.name}
                                        className="w-full h-full object-cover"
                                      />
                                    </button>
                                  )}
                                  {messageType === "video" && (
                                    <div
                                      className="w-full h-full flex items-center justify-center bg-black relative cursor-pointer"
                                      onClick={() => viewMedia(f, "video")}
                                      role="button"
                                      tabIndex={0}
                                      onKeyDown={(event) => {
                                        if (
                                          event.key === "Enter" ||
                                          event.key === " "
                                        ) {
                                          event.preventDefault();
                                          event.currentTarget.click();
                                        }
                                      }}
                                    >
                                      <video
                                        src={f.preview}
                                        className="w-full h-full object-contain"
                                      />
                                      <div className="absolute inset-0 flex items-center justify-center bg-black/30 hover:bg-black/40 transition-colors">
                                        <i className="fa-solid fa-play text-white text-2xl" />
                                      </div>
                                    </div>
                                  )}
                                  {messageType === "audio" && (
                                    <div className="w-full h-full flex flex-col items-center justify-center p-2">
                                      <i className="fa-solid fa-music text-3xl text-primary mb-2" />
                                      <span className="text-xs text-center truncate w-full">
                                        {f.file.name}
                                      </span>
                                    </div>
                                  )}
                                  {messageType === "document" && (
                                    <div className="w-full h-full flex flex-col items-center justify-center p-2">
                                      <i className="fa-solid fa-file-alt text-3xl text-primary mb-2" />
                                      <span className="text-xs text-center truncate w-full">
                                        {f.file.name}
                                      </span>
                                    </div>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      removeMedia(index);
                                    }}
                                    className="absolute top-1 end-1 btn btn-circle btn-xs btn-error opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
                                  >
                                    <i className="fa-solid fa-xmark" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="border-2 border-dashed border-base-300 rounded-xl p-6 text-center hover:border-primary hover:bg-base-200/30 transition-all cursor-pointer relative group">
                          <input
                            type="file"
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                            accept={acceptTypes}
                            onChange={handleFileChange}
                            multiple
                          />
                          <div className="flex flex-col items-center gap-2">
                            <div className="w-12 h-12 rounded-full bg-base-200 group-hover:bg-primary/10 group-hover:text-primary flex items-center justify-center transition-colors">
                              <i className="fa-solid fa-cloud-arrow-up text-2xl" />
                            </div>
                            <p className="font-medium">
                              {mediaFiles.length === 0
                                ? t("compose.clickToUpload", {
                                    type: t(`messageType.${messageType}`, {
                                      defaultValue: messageType,
                                    }),
                                  })
                                : t("compose.addMore", {
                                    type: t(`messageType.${messageType}`, {
                                      defaultValue: messageType,
                                    }),
                                  })}
                            </p>
                            <p className="text-xs opacity-50">
                              {t("compose.multipleFiles")}
                            </p>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm gap-2"
                            onClick={() => galleryModal.current?.showModal()}
                          >
                            <i className="fa-solid fa-images" />
                            {t("compose.chooseFromGallery")}
                          </button>
                          <label className="label cursor-pointer justify-start gap-2">
                            <input
                              type="checkbox"
                              className="checkbox checkbox-sm"
                              checked={saveToGallery}
                              disabled={mediaFiles.length === 0}
                              onChange={(event) =>
                                setSaveToGallery(event.target.checked)
                              }
                            />
                            <span className="text-sm">
                              {t("compose.saveToGallery")}
                            </span>
                          </label>
                        </div>

                        {galleryPicks.length > 0 && (
                          <div className="mt-3 rounded-box border border-base-200 p-3">
                            <p className="mb-2 text-xs font-medium opacity-70">
                              {t("compose.fromGallery", {
                                count: galleryPicks.length,
                              })}
                            </p>
                            {/* Thumbnails, not filename chips: a gallery pick
                                is the same attachment as an upload, and
                                "2026-08-04_20-33-…" tells the operator nothing
                                about which picture they chose. */}
                            <div className="flex flex-wrap gap-2">
                              {galleryPicks.map((item) => (
                                <div
                                  key={item.id}
                                  className="group relative h-20 w-20 overflow-hidden rounded-lg border border-base-300 bg-base-200"
                                >
                                  <button
                                    type="button"
                                    className="h-full w-full"
                                    aria-label={t("compose.viewMedia", {
                                      title: item.title,
                                    })}
                                    disabled={!isViewable(item.mediaType)}
                                    onClick={() =>
                                      setViewingMedia({
                                        type: item.mediaType,
                                        src: item.url,
                                        title: item.title,
                                      })
                                    }
                                  >
                                    {item.thumbnailUrl ? (
                                      <img
                                        src={item.thumbnailUrl}
                                        alt={item.title}
                                        className="h-full w-full object-cover"
                                      />
                                    ) : (
                                      <span className="flex h-full w-full flex-col items-center justify-center gap-1 p-1">
                                        <i
                                          className={`fa-solid ${GALLERY_TYPE_ICONS[item.mediaType] || "fa-file"} text-xl opacity-50`}
                                        />
                                        <span className="w-full truncate px-1 text-[9px] opacity-70">
                                          {item.title}
                                        </span>
                                      </span>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-circle btn-xs absolute end-1 top-1 border-none bg-base-100/80"
                                    aria-label={t("compose.removeItem", {
                                      title: item.title,
                                    })}
                                    onClick={() =>
                                      setGalleryPicks((current) =>
                                        current.filter(
                                          (entry) => entry.id !== item.id,
                                        ),
                                      )
                                    }
                                  >
                                    <i className="fa-solid fa-xmark text-[10px]" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {["image", "video", "document"].includes(
                          messageType,
                        ) && (
                          <div className="mt-4">
                            <MarkdownEditor
                              value={caption}
                              onChange={setCaption}
                              label={t("quickTemplates.caption")}
                              placeholder={t("compose.captionPlaceholder")}
                              rows={3}
                              platform="whatsapp"
                            />
                          </div>
                        )}

                        {messageType === "audio" && targetType !== "status" && (
                          <div className="form-control mt-4">
                            <label className="label flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border bg-base-100 p-3 sm:w-fit">
                              <span className="flex items-center gap-2">
                                <i
                                  className="fa-solid fa-microphone"
                                  aria-hidden="true"
                                />
                                {t("compose.sendAsVoiceNote")}
                              </span>
                              <input
                                type="checkbox"
                                className="toggle toggle-success"
                                checked={ptt}
                                onChange={(event) =>
                                  setPtt(event.target.checked)
                                }
                              />
                            </label>
                          </div>
                        )}

                        {messageType === "audio" && targetType === "status" && (
                          <div className="alert alert-warning mt-4">
                            <i className="fa-solid fa-microphone" />
                            <div>
                              <span className="font-semibold">
                                {t("compose.statusAudioTitle")}
                              </span>{" "}
                              <span>{t("compose.statusAudioHint")}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="card bg-base-100 shadow-xl mt-6 card-hover animate-fade-in-up">
                <div className="card-body gap-4">
                  {/* Switch at the trailing end, label first — the way every
                      settings row in this app and on the phone itself reads.
                      `justify-between` on the label (not on a wrapper around
                      it) is what puts it there and keeps the whole row
                      clickable. */}
                  <label className="label flex w-full cursor-pointer items-center justify-between gap-3 p-0">
                    <span className="flex items-center gap-2 font-semibold">
                      <i className="fa-solid fa-clock" aria-hidden="true" />
                      {t("compose.scheduleLater")}
                    </span>
                    <input
                      type="checkbox"
                      className="toggle toggle-primary toggle-sm"
                      checked={isScheduled}
                      onChange={(event) => {
                        setIsScheduled(event.target.checked);
                        if (event.target.checked && !scheduleAt)
                          setScheduleAt(defaultScheduleTime());
                      }}
                    />
                  </label>

                  {isScheduled && (
                    <div className="space-y-4 rounded-lg bg-base-200/50 p-4">
                      <div className="form-control">
                        <label htmlFor="field-2" className="label">
                          <span className=" text-xs uppercase font-bold opacity-70 flex items-center gap-2">
                            <i className="fa-solid fa-calendar-day" />
                            {t("compose.startTime")}
                          </span>
                        </label>
                        <input
                          autoComplete="off"
                          id="field-2"
                          type="datetime-local"
                          className="input  w-full"
                          value={scheduleAt}
                          min={minDateTime()}
                          onChange={(event) =>
                            setScheduleAt(event.target.value)
                          }
                        />
                      </div>
                      <div className="form-control">
                        <label htmlFor="field" className="label">
                          <span className=" text-xs uppercase font-bold opacity-70 flex items-center gap-2">
                            <i className="fa-solid fa-repeat" />
                            {t("compose.recurrence")}
                          </span>
                        </label>
                        <select
                          id="field"
                          className="select  w-full"
                          value={recurrence}
                          disabled={recurringCampaignTarget}
                          onChange={(event) =>
                            setRecurrence(event.target.value)
                          }
                        >
                          <option value="">{t("recurrence.none")}</option>
                          <option value="daily">{t("recurrence.daily")}</option>
                          <option value="weekly">
                            {t("recurrence.weekly")}
                          </option>
                          <option value="monthly">
                            {t("recurrence.monthly")}
                          </option>
                          <option value="yearly">
                            {t("recurrence.yearly")}
                          </option>
                        </select>
                        {recurringCampaignTarget && (
                          <div className="label">
                            <span className="text-sm text-warning flex items-center gap-1">
                              <i className="fa-solid fa-circle-info" />
                              {t("compose.recurrenceLimited")}
                            </span>
                          </div>
                        )}
                        {recurrence && (
                          <div className="label">
                            <span className="text-sm text-info flex items-center gap-1">
                              <i className="fa-solid fa-circle-info" />
                              {t("compose.recurrenceNextRun")}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="divider my-0" />

                  {/* The label is also the accessible name, and while
                      `loading` the visible content is a bare spinner — so
                      without `aria-label` the submit button announces itself
                      as nothing at all for the whole time the send is in
                      flight, which is exactly when somebody wants to know what
                      it is doing. `aria-busy` says why. */}
                  <button
                    type="submit"
                    className="btn btn-primary w-full shadow-lg h-12 text-lg gap-2 hover-lift"
                    disabled={loading || !isValid}
                    aria-busy={loading}
                    aria-label={
                      isScheduled
                        ? t("compose.scheduleMessage")
                        : willQueueOffline
                          ? t("compose.queueOffline")
                          : t("compose.sendNow")
                    }
                  >
                    {!loading ? (
                      <span className="flex items-center gap-2">
                        <span>
                          {isScheduled
                            ? t("compose.scheduleMessage")
                            : willQueueOffline
                              ? t("compose.queueOffline")
                              : t("compose.sendNow")}
                        </span>
                        <i className="fa-solid fa-paper-plane" />
                      </span>
                    ) : (
                      <span className="loading loading-spinner" />
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>

          <div className="lg:col-span-5 xl:col-span-4 sticky top-24 hidden lg:block">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 ms-1">
              <h2 className="text-sm uppercase tracking-wide opacity-70 font-bold flex items-center gap-2">
                <i className="fa-solid fa-eye text-primary" />
                {t("compose.livePreview")}
              </h2>
              {targetType !== "status" && (
                <PreviewPlatformToggle
                  value={previewPlatform}
                  onChange={setPreviewPlatform}
                />
              )}
            </div>
            {/* The frame says where this message is going, before reading a
                word of it: WhatsApp green, Telegram blue, or split down the
                middle when it goes to both. A wrapper rather than a
                `border-image`, which does not follow a border radius. */}
            <div
              className={`rounded-[1.05rem] p-[3px] ${destinationFrameClass}`}
            >
              {/* `.mockup-phone` is an `inline-grid` whose one row is `auto`,
                  so a long message made the *frame itself* grow to thousands of
                  pixels instead of scrolling inside a phone-shaped box.
                  `minmax(0, 1fr)` pins the row to the height the element's own
                  `aspect-ratio` gives it, and the `min-h-0` below lets the
                  content be shorter than its own max-content — which is what
                  makes the chat area scrollable rather than clipped. */}
              <div className="mockup-phone grid-rows-[minmax(0,1fr)] rounded-xl! border-transparent shadow-2xl">
                <div className="display h-full min-h-0 w-full">
                  {/* `flex flex-col` is doing real work: daisyUI 5 dropped the
                      `artboard` classes, so this was a plain block and the
                      `flex-1` on the chat area below resolved to nothing —
                      which is why a long message ran past the bottom of the
                      frame and was silently clipped by `overflow-hidden`
                      instead of scrolling. */}
                  <div
                    className={`artboard artboard-demo phone-1 relative flex h-full flex-col justify-start overflow-hidden px-2 pt-12 ${
                      isTelegramPreview ? "tg-chat-bg" : "whatsapp-bg"
                    }`}
                  >
                    {targetType !== "status" && (
                      <div className="absolute top-0 start-0 z-10 w-full shadow-md">
                        <PreviewHeader
                          platform={previewPlatform}
                          // The fetched name wins over the picker's label: it is
                          // what the recipient's own app shows, which is the
                          // whole point of asking for it.
                          name={recipientProfile?.name || displayTargetName}
                          subtitle={recipientSubtitle}
                          image={recipientProfile?.avatarUrl ?? null}
                          online={recipientOnline}
                        />
                      </div>
                    )}

                    {targetType === "status" && (
                      <div className="absolute inset-0 z-20 bg-black flex flex-col items-center justify-center">
                        {messageType === "text" && (
                          <div className="w-full h-full flex items-center justify-center p-8 text-center bg-black">
                            <div className="font-sans text-xl font-bold text-white break-words">
                              {previewText || t("compose.statusPlaceholder")}
                            </div>
                          </div>
                        )}
                        {messageType !== "text" && mediaFiles[0] && (
                          <div className="w-full h-full relative flex items-center justify-center bg-black">
                            {messageType === "image" && (
                              <img
                                src={mediaFiles[0].preview}
                                alt={t("compose.statusPreviewAlt")}
                                className="w-full h-full object-contain"
                              />
                            )}
                            {messageType === "video" && (
                              <video
                                src={mediaFiles[0].preview}
                                className="w-full h-full object-contain"
                              />
                            )}
                            {caption && (
                              <div className="absolute bottom-10 start-0 w-full p-2 text-center">
                                <span className="bg-black/50 text-white px-2 py-1 rounded text-sm">
                                  {previewCaption}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                        {messageType !== "text" && attachmentCount === 0 && (
                          <div className="text-white/50 flex flex-col items-center">
                            <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-2" />
                            <span>{t("compose.waitingForMedia")}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* `min-h-0` + `overflow-y-auto`: the phone artboard is a
                        fixed size with `overflow-hidden`, so a long message used
                        to run off the bottom of the frame and simply vanish —
                        the preview stopped showing what would be sent. It now
                        scrolls, which is what the real chat does. */}
                    {targetType !== "status" && (
                      <div className="w-full min-h-0 flex-1 overflow-y-auto pt-2 flex flex-col gap-2 pb-4">
                        <div className="flex justify-center my-2">
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded shadow-sm ${
                              isTelegramPreview
                                ? "bg-black/20 text-white"
                                : "whatsapp-date-chip"
                            }`}
                          >
                            {t("preview.today")}
                          </span>
                        </div>

                        {hasContent ? (
                          <div className="space-y-1">
                            {(isInteractive || messageType === "text") && (
                              <MessagePreview
                                platform={previewPlatform}
                                type={messageType}
                                text={text}
                                interactive={interactive}
                              />
                            )}

                            {messageType !== "text" &&
                              previewAttachments.slice(0, 4).map((f, idx) => (
                                <div
                                  key={f.uid}
                                  className="chat chat-end w-full"
                                >
                                  <div
                                    className={`chat-bubble chat-bubble-success p-1 shadow-sm max-w-[75%] flex flex-col gap-1 ${
                                      isTelegramPreview
                                        ? "tg-outgoing-bubble rounded-xl"
                                        : "whatsapp-outgoing-bubble"
                                    } ${["image", "video"].includes(messageType) ? "w-full" : ""}`}
                                  >
                                    {messageType === "image" && (
                                      <div
                                        className="relative cursor-pointer group"
                                        onClick={() => viewMedia(f, "image")}
                                        role="button"
                                        tabIndex={0}
                                        onKeyDown={(event) => {
                                          if (
                                            event.key === "Enter" ||
                                            event.key === " "
                                          ) {
                                            event.preventDefault();
                                            event.currentTarget.click();
                                          }
                                        }}
                                      >
                                        <img
                                          src={f.preview}
                                          alt={f.file.name}
                                          className="rounded max-h-48 w-full object-cover border border-black/5"
                                        />
                                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors rounded" />
                                      </div>
                                    )}
                                    {messageType === "video" && (
                                      <div
                                        className="relative rounded overflow-hidden bg-black cursor-pointer group"
                                        onClick={() => viewMedia(f, "video")}
                                        role="button"
                                        tabIndex={0}
                                        onKeyDown={(event) => {
                                          if (
                                            event.key === "Enter" ||
                                            event.key === " "
                                          ) {
                                            event.preventDefault();
                                            event.currentTarget.click();
                                          }
                                        }}
                                      >
                                        <div className="w-full h-32 flex items-center justify-center bg-black/20">
                                          <video
                                            src={f.preview}
                                            className="w-full h-full object-cover"
                                          />
                                        </div>
                                        <div className="absolute inset-0 flex items-center justify-center bg-black/30 group-hover:bg-black/40 transition-colors">
                                          <i className="fa-solid fa-play text-white/80 text-xl" />
                                        </div>
                                      </div>
                                    )}
                                    {messageType === "audio" && (
                                      <div className="flex items-center gap-2 px-2 py-2 min-w-[200px]">
                                        {ptt ? (
                                          <div className="w-10 h-10 rounded-full bg-[#25D366]/20 flex items-center justify-center text-[#25D366]">
                                            <i className="fa-solid fa-microphone" />
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={(event) => {
                                              event.stopPropagation();
                                              toggleAudioPreview(f, idx);
                                            }}
                                            className="w-10 h-10 rounded-full bg-[#fbbc05]/20 flex items-center justify-center text-[#dfa500] hover:bg-[#fbbc05]/30 transition-colors cursor-pointer border-none"
                                          >
                                            <i
                                              className={`fa-solid ${audioPlaying === idx ? "fa-pause" : "fa-play"}`}
                                            />
                                          </button>
                                        )}
                                        <div className="flex-1">
                                          <div className="relative h-1 bg-gray-400/30 rounded-full w-full mb-1">
                                            <div
                                              className="absolute top-0 start-0 h-full bg-[#25D366] rounded-full transition-all"
                                              style={{
                                                width: `${audioProgress[idx] || 0}%`,
                                              }}
                                            />
                                            {ptt && (
                                              <button
                                                type="button"
                                                onClick={(event) => {
                                                  event.stopPropagation();
                                                  toggleAudioPreview(f, idx);
                                                }}
                                                className="absolute top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-[#25D366] flex items-center justify-center cursor-pointer border-none shadow-sm"
                                                style={{
                                                  left: `${audioProgress[idx] || 0}%`,
                                                }}
                                              >
                                                <i
                                                  className={`fa-solid text-white text-[8px] ${audioPlaying === idx ? "fa-pause" : "fa-play"}`}
                                                />
                                              </button>
                                            )}
                                          </div>
                                          <span className="text-[10px] opacity-60 flex justify-between">
                                            <span>
                                              {ptt
                                                ? t("compose.voiceNote")
                                                : f.file.name}
                                            </span>
                                            <span>
                                              {audioPlaying === idx
                                                ? formatDuration(
                                                    audioDuration[idx] || 0,
                                                  )
                                                : formatFileSize(f.file.size)}
                                            </span>
                                          </span>
                                        </div>
                                      </div>
                                    )}
                                    {messageType === "document" && (
                                      <div className="whatsapp-document-card p-3 rounded-lg flex items-center gap-3 min-w-[220px]">
                                        <div className="whatsapp-document-icon w-10 h-10 flex items-center justify-center rounded-lg shadow-sm">
                                          <i
                                            className={`fa-solid ${f.file.type.includes("pdf") ? "fa-file-pdf text-red-500" : "fa-file-word text-blue-500"} text-xl`}
                                          />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                          <div className="text-sm font-medium truncate">
                                            {f.file.name}
                                          </div>
                                          <div className="text-[10px] opacity-60 flex items-center gap-1">
                                            <span>
                                              {formatFileSize(f.file.size)}
                                            </span>
                                            <span>•</span>
                                            <span className="uppercase">
                                              {f.file.name.split(".").pop()}
                                            </span>
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                    {caption &&
                                      ["image", "video", "document"].includes(
                                        messageType,
                                      ) && (
                                        <div className="px-1 pb-1 pt-1">
                                          <div className="text-sm whitespace-pre-wrap break-words">
                                            {previewCaption}
                                          </div>
                                        </div>
                                      )}
                                    <div
                                      className={`text-[9px] text-end opacity-60 flex justify-end gap-1 items-center px-1 ${["image", "video"].includes(messageType) && !caption ? "absolute bottom-2 end-2 text-white drop-shadow-md" : ""}`}
                                    >
                                      <span>
                                        {new Date().toLocaleTimeString([], {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        })}
                                      </span>
                                      <i
                                        className={`fa-solid fa-check-double text-blue-500 ${["image", "video"].includes(messageType) && !caption ? "text-white" : ""}`}
                                      />
                                    </div>
                                  </div>
                                </div>
                              ))}

                            {previewAttachments.length > 4 && (
                              <div className="chat chat-end w-full">
                                <div className="chat-bubble bg-base-300 text-base-content/60 text-xs">
                                  {t("compose.moreFiles", {
                                    count: previewAttachments.length - 4,
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="whatsapp-preview-muted flex-1 flex items-center justify-center text-sm">
                            <div className="text-center opacity-50">
                              <i className="fa-solid fa-message text-2xl mb-2" />
                              <p>{t("compose.startTyping")}</p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <MediaLightbox
          media={viewingMedia}
          onClose={() => setViewingMedia(null)}
        />

        <GalleryPicker
          modalRef={galleryModal}
          onConfirm={(picked) =>
            setGalleryPicks((current) => {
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
