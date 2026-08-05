import intlTelInput from "intl-tel-input";
import "intl-tel-input/styles";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import ActionMenu from "../components/ActionMenu.jsx";
import ConnectionGate from "../components/ConnectionGate.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import GalleryPicker from "../components/GalleryPicker.jsx";
import MarkdownEditor from "../components/MarkdownEditor.jsx";
import SearchableSelect from "../components/SearchableSelect.jsx";
import { api, apiJson } from "../lib/api.js";
import { detectCountryCode } from "../lib/countryLookup.js";
import { formatCount } from "../lib/date.js";
import { toWhatsApp } from "../lib/richText.js";

const TARGET_OPTIONS = [
  { id: "contact", label: "WA Contact", icon: "fa-solid fa-user" },
  {
    id: "local_contact",
    label: "Local Contact",
    icon: "fa-solid fa-address-book",
  },
  { id: "group", label: "WA Group", icon: "fa-solid fa-users" },
  {
    id: "contact_group",
    label: "Local Group",
    icon: "fa-solid fa-folder-open",
  },
  { id: "label", label: "Label", icon: "fa-solid fa-tag" },
  { id: "channel", label: "Channel", icon: "fa-solid fa-bullhorn" },
  { id: "status", label: "My Status", icon: "fa-solid fa-circle-dot" },
  { id: "custom", label: "Manual", icon: "fa-solid fa-phone" },
  { id: "jid", label: "Custom JID", icon: "fa-solid fa-code" },
];

/** The two Telegram identities a message can be sent from. */
const TELEGRAM_IDENTITIES = [
  {
    key: "bot",
    label: "Bot",
    icon: "fa-robot",
    hint: "Sends from the connected bot. It can only reach chats it has been added to.",
  },
  {
    key: "personal",
    label: "My account",
    icon: "fa-user-shield",
    hint: "Sends from your own Telegram account, to any of its real chats and channels.",
  },
];

/**
 * Message types WhatsApp refuses for a given target. A channel takes no
 * documents; a status update takes neither documents nor albums.
 */
const UNSUPPORTED_TYPES_BY_TARGET = {
  channel: ["document"],
  status: ["document", "album"],
};

const ACCEPT_TYPES = {
  image: "image/jpeg,image/png,image/gif,image/webp",
  video: "video/mp4,video/webm,video/quicktime",
  audio: "audio/mpeg,audio/ogg,audio/wav,audio/mp3,audio/m4a",
  document:
    "application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain",
  album:
    "image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime",
};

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
  const [pageData, setPageData] = useState(null);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const [sendPlatforms, setSendPlatforms] = useState("whatsapp");
  // Which Telegram identity sends: the bot, or the connected personal
  // account. They have separate chat lists, so switching clears the picked
  // chat rather than leaving an id the other identity cannot address.
  const [telegramIdentity, setTelegramIdentity] = useState("bot");
  const [telegramChatId, setTelegramChatId] = useState("");

  const [targetType, setTargetType] = useState("contact");
  const [target, setTarget] = useState("");
  const [targetName, setTargetName] = useState("");
  const [customNumber, setCustomNumber] = useState("");
  const [customJid, setCustomJid] = useState("");
  const [isPhoneValid, setIsPhoneValid] = useState(true);

  const [messageType, setMessageType] = useState("text");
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
        setError(err.message || "Failed to load compose page");
      }
    }
    load();
  }, []);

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
  // biome-ignore lint/correctness/useExhaustiveDependencies: clearAllMedia is re-created each render; the two state values are the real trigger
  useEffect(() => {
    if (!UNSUPPORTED_TYPES_BY_TARGET[targetType]?.includes(messageType)) return;
    setMessageType("text");
    clearAllMedia();
  }, [targetType, messageType]);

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

  useEffect(() => {
    if (messageType === "album" && wantsTelegram) setSendPlatforms("whatsapp");
  }, [messageType, wantsTelegram]);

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
    if (type === "text") clearAllMedia();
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
  const hasContent =
    messageType === "text" ? text.length > 0 : attachmentCount > 0;
  // Canonical markdown rendered to WhatsApp's own single-marker syntax, so the
  // phone mockup shows the literal text WhatsApp will receive and format.
  const previewText = toWhatsApp(text);
  const previewCaption = toWhatsApp(caption);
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
    if (messageType === "text" && !text) return false;
    if (messageType !== "text" && attachmentCount === 0) return false;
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
          (isScheduled
            ? "Message scheduled successfully."
            : "Message queued successfully.");
        resetComposeForm();
        setSuccess(
          data.data?.telegramWarning
            ? `${baseMessage} ${data.data.telegramWarning}`
            : baseMessage,
        );
      } else {
        setError(data.error || "Failed to send message");
      }
    } catch {
      setError("Network error");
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
  } = pageData;

  const anyTelegramConnected = telegramConnected || telegramPersonalConnected;
  const telegramChatOptions =
    telegramIdentity === "personal"
      ? telegramUserChats.map((chat) => ({
          value: chat.chatId,
          label: chat.label,
        }))
      : telegramChats
          .filter((chat) => chat.canPost)
          .map((chat) => ({ value: chat.chatId, label: chat.label }));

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
              New Broadcast
            </h1>
            <p className="text-base-content/60 mt-1">
              Compose and schedule your WhatsApp campaigns.
            </p>
          </div>
          {connectionState?.status !== "connected" ? (
            <div
              role="alert"
              className="alert alert-warning max-w-md shadow-lg"
            >
              <i className="fa-solid fa-triangle-exclamation text-xl" />
              <div>
                <h3 className="font-bold">Device Disconnected!</h3>
                <div className="text-xs">
                  Messages will be queued until reconnection.
                </div>
              </div>
              <Link to="/session" className="btn btn-sm btn-ghost gap-2">
                <i className="fa-solid fa-plug" />
                Connect
              </Link>
            </div>
          ) : (
            <div className="badge badge-success gap-2 p-3 font-semibold text-success-content">
              <div className="w-2 h-2 rounded-full bg-success-content animate-pulse" />
              Online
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
              aria-label="Dismiss error"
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
              aria-label="Dismiss confirmation"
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
                    1. Select Recipient
                  </h2>

                  <div
                    role="tablist"
                    className="tabs tabs-box bg-base-200 p-1 mb-1 w-full sm:w-fit"
                  >
                    <button
                      type="button"
                      role="tab"
                      className={`tab gap-2 ${sendPlatforms === "whatsapp" ? "tab-active bg-base-100 shadow-sm text-primary" : ""}`}
                      onClick={() => setSendPlatforms("whatsapp")}
                    >
                      <i className="fa-brands fa-whatsapp" />
                      WhatsApp
                    </button>
                    <button
                      type="button"
                      role="tab"
                      disabled={
                        messageType === "album" || !anyTelegramConnected
                      }
                      title={
                        !anyTelegramConnected
                          ? "Connect Telegram first"
                          : messageType === "album"
                            ? "Albums are WhatsApp-only"
                            : undefined
                      }
                      className={`tab gap-2 ${sendPlatforms === "both" ? "tab-active bg-base-100 shadow-sm text-primary" : ""}`}
                      onClick={() => setSendPlatforms("both")}
                    >
                      <i className="fa-brands fa-whatsapp" />
                      <span>+</span>
                      <i className="fa-brands fa-telegram" />
                      Both
                    </button>
                    <button
                      type="button"
                      role="tab"
                      disabled={
                        messageType === "album" || !anyTelegramConnected
                      }
                      title={
                        !anyTelegramConnected
                          ? "Connect Telegram first"
                          : messageType === "album"
                            ? "Albums are WhatsApp-only"
                            : undefined
                      }
                      className={`tab gap-2 ${sendPlatforms === "telegram" ? "tab-active bg-base-100 shadow-sm text-primary" : ""}`}
                      onClick={() => setSendPlatforms("telegram")}
                    >
                      <i className="fa-brands fa-telegram" />
                      Telegram
                    </button>
                  </div>
                  {!anyTelegramConnected && (
                    <p className="text-xs text-base-content/50 mb-4">
                      <i className="fa-solid fa-circle-info" /> Telegram isn't
                      connected yet.{" "}
                      <Link to="/session" className="link link-primary">
                        Connect a bot or your account
                      </Link>{" "}
                      to send there too.
                    </p>
                  )}

                  {wantsWhatsAppTarget && !waConnected && !waEverConnected && (
                    <div className="mb-4">
                      <ConnectionGate
                        connected={waConnected}
                        everConnected={waEverConnected}
                        title="Connect WhatsApp to see synced recipients"
                        message="No contacts, groups, or channels have synced yet. Local contacts, custom numbers, and a manual JID still work below without a session — connecting one unlocks the rest."
                        ctaHref="/session"
                        ctaLabel="Connect WhatsApp"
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
                              {type.label}
                            </span>
                            {targetType === type.id && (
                              <div className="absolute top-2 right-2 text-primary-content">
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
                                  WhatsApp Contact
                                </span>
                              </label>
                              <SearchableSelect
                                id="field-9"
                                value={target}
                                onChange={(value, option) => {
                                  setTarget(value);
                                  setTargetName(option?.label || "");
                                }}
                                placeholder="Search contacts…"
                                emptyText="No WhatsApp contacts synced yet"
                                options={contacts.map((contact) => ({
                                  value: contact.jid,
                                  label:
                                    contact.name ||
                                    contact.notify ||
                                    contact.phoneNumber ||
                                    (contact.jid
                                      ? contact.jid.split("@")[0]
                                      : ""),
                                }))}
                              />
                            </div>
                          )}

                          {targetType === "group" && (
                            <div className="form-control">
                              <label htmlFor="field-8" className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-users text-primary" />
                                  WhatsApp Group
                                </span>
                              </label>
                              <SearchableSelect
                                id="field-8"
                                value={target}
                                onChange={(value, option) => {
                                  setTarget(value);
                                  setTargetName(option?.label || "");
                                }}
                                placeholder="Search groups…"
                                emptyText="No WhatsApp groups synced yet"
                                options={groups.map((group) => ({
                                  value: group.jid,
                                  label: group.name || group.subject,
                                }))}
                              />
                            </div>
                          )}

                          {targetType === "local_contact" && (
                            <div className="form-control">
                              <label htmlFor="field-7" className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-address-book text-primary" />
                                  Local Contact
                                </span>
                              </label>
                              <SearchableSelect
                                id="field-7"
                                value={target}
                                onChange={(value, option) => {
                                  setTarget(value);
                                  setTargetName(option?.label || "");
                                }}
                                placeholder="Search local contacts…"
                                emptyText="No local contacts saved yet"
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
                                  Manage Contacts
                                </Link>
                              </div>
                            </div>
                          )}

                          {targetType === "contact_group" && (
                            <div className="form-control">
                              <label htmlFor="field-6" className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-folder-open text-primary" />
                                  Local Group
                                </span>
                              </label>
                              <SearchableSelect
                                id="field-6"
                                value={target}
                                onChange={(value, option) => {
                                  setTarget(value);
                                  setTargetName(option?.label || "");
                                }}
                                placeholder="Search local groups…"
                                emptyText="No local groups saved yet"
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
                                  Phone Number
                                </span>
                              </div>
                              <div className="flex gap-2">
                                <div className="flex-1">
                                  <input
                                    type="tel"
                                    ref={(el) => {
                                      phoneInputRef.current = el;
                                      if (el) initPhoneInput();
                                    }}
                                    className="input  w-full pl-10"
                                    placeholder="Enter phone number"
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
                                  Select your country, then enter the number.
                                </span>
                                {!isPhoneValid && customNumber && (
                                  <span className="text-error text-xs">
                                    Invalid format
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
                                  Channel
                                </span>
                              </label>
                              <SearchableSelect
                                id="field-5"
                                value={target}
                                onChange={(value, option) => {
                                  setTarget(value);
                                  setTargetName(option?.label || "");
                                }}
                                placeholder="Search channels…"
                                emptyText="No WhatsApp channels synced yet"
                                options={channels.map((channel) => ({
                                  value: channel.jid,
                                  label: channel.name,
                                  meta: channel.subscriberCount
                                    ? `${formatCount(channel.subscriberCount)} subs`
                                    : undefined,
                                }))}
                              />
                              <div
                                role="alert"
                                className="alert alert-info mt-3 text-sm"
                              >
                                <i className="fa-solid fa-circle-info" />
                                <div>
                                  <span className="font-semibold">
                                    Channel Posting:
                                  </span>{" "}
                                  <span>
                                    Channels accept{" "}
                                    <strong>
                                      text, image, video, audio, and albums
                                    </strong>
                                    . Documents are not supported by WhatsApp
                                    channels.
                                  </span>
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
                                    ⚠️ Developers Only!
                                  </span>
                                  <p className="text-xs mt-1">
                                    This feature is for advanced users who
                                    understand WhatsApp JID formats. Incorrect
                                    JIDs may cause errors or unexpected
                                    behavior.
                                  </p>
                                </div>
                              </div>
                              <div className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-code text-primary" />
                                  Custom JID
                                </span>
                              </div>
                              <div className="flex gap-2">
                                <input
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
                                  Valid formats:{" "}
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
                              Selected: My Status
                            </div>
                          )}

                          {targetType === "label" && (
                            <div className="form-control">
                              <label htmlFor="field-4" className="label">
                                <span className=" font-medium flex items-center gap-2">
                                  <i className="fa-solid fa-tag text-primary" />
                                  WhatsApp Label
                                </span>
                              </label>
                              <SearchableSelect
                                id="field-4"
                                value={target}
                                onChange={(value) => setTarget(value)}
                                placeholder="Search labels…"
                                emptyText="No WhatsApp labels found"
                                options={(labels || []).map((label) => ({
                                  value: label.waId,
                                  label: label.name,
                                }))}
                              />
                              {labelChats.length > 0 && (
                                <div className="mt-3">
                                  <p className="text-xs text-base-content/60 mb-2">
                                    <i className="fa-solid fa-users text-primary" />{" "}
                                    {labelChats.length} chats will receive this
                                    message (auto-campaign)
                                  </p>
                                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                                    {labelChats.map((c) => (
                                      <span
                                        key={c.jid}
                                        className="badge badge-sm badge-ghost"
                                      >
                                        {c.name || c.jid}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                              {target && labelChats.length === 0 && (
                                <p className="text-xs text-base-content/50 mt-1">
                                  <i className="fa-solid fa-spinner fa-spin" />{" "}
                                  Loading chats...
                                </p>
                              )}
                              <div
                                role="alert"
                                className="alert alert-info mt-3 text-xs"
                              >
                                <i className="fa-solid fa-shield-halved" />
                                Sending to a label auto-creates a campaign with
                                random delays to reduce ban risk.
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
                          Send from
                        </span>
                        <div
                          role="tablist"
                          className="tabs tabs-box bg-base-200 w-full sm:w-fit"
                        >
                          {TELEGRAM_IDENTITIES.map((entry) => {
                            const available =
                              entry.key === "personal"
                                ? telegramPersonalConnected
                                : telegramConnected;
                            return (
                              <button
                                key={entry.key}
                                type="button"
                                role="tab"
                                aria-selected={telegramIdentity === entry.key}
                                disabled={!available}
                                title={
                                  available
                                    ? entry.hint
                                    : `${entry.label} is not connected`
                                }
                                className={`tab gap-2 ${telegramIdentity === entry.key ? "tab-active" : ""}`}
                                onClick={() => {
                                  setTelegramIdentity(entry.key);
                                  setTelegramChatId("");
                                }}
                              >
                                <i className={`fa-solid ${entry.icon}`} />
                                {entry.label}
                              </button>
                            );
                          })}
                        </div>
                        <p className="mt-1 text-xs text-base-content/50">
                          {
                            TELEGRAM_IDENTITIES.find(
                              (entry) => entry.key === telegramIdentity,
                            )?.hint
                          }
                        </p>
                      </div>

                      <div className="form-control">
                        <label htmlFor="telegram-chat" className="label">
                          <span className="font-medium flex items-center gap-2">
                            <i className="fa-brands fa-telegram text-primary" />
                            Telegram Chat
                          </span>
                        </label>
                        <SearchableSelect
                          id="telegram-chat"
                          value={telegramChatId}
                          onChange={(value) => setTelegramChatId(value)}
                          placeholder="Search Telegram chats…"
                          emptyText="No Telegram chats yet"
                          options={telegramChatOptions}
                        />
                        {telegramChatOptions.length === 0 && (
                          <div className="label">
                            <span className="text-sm opacity-70">
                              No chats for this identity yet.{" "}
                              <Link
                                to="/telegram"
                                className="link link-primary"
                              >
                                Sync or add one
                              </Link>
                              .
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
                      2. Message Content
                    </h2>
                    <ActionMenu
                      label="Load template"
                      icon="fa-file-lines"
                      buttonClassName="btn btn-sm btn-ghost gap-2"
                      menuClassName="w-48 sm:w-64 max-h-60 overflow-y-auto"
                    >
                      {templates.length === 0 ? (
                        <li>
                          <span className="disabled opacity-50">
                            No templates found
                          </span>
                        </li>
                      ) : (
                        templates.map((template) => (
                          <li key={template.id ?? template._id}>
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
                          Manage snippets
                        </Link>
                      </li>
                    </ActionMenu>
                  </div>

                  <div
                    role="tablist"
                    className="tabs tabs-box bg-base-200 p-1 mb-4"
                  >
                    <button
                      type="button"
                      role="tab"
                      className={`tab transition-all duration-300 gap-2 ${messageType === "text" ? "tab-active bg-base-100 shadow-sm text-primary" : ""}`}
                      onClick={() => setMsgType("text")}
                    >
                      <i className="fa-solid fa-font" />
                      Text
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className={`tab transition-all duration-300 gap-2 ${["image", "video", "audio", "document"].includes(messageType) ? "tab-active bg-base-100 shadow-sm text-primary" : ""}`}
                      onClick={() => setMsgType("image")}
                    >
                      <i className="fa-solid fa-photo-film" />
                      Media
                    </button>
                  </div>

                  {["image", "video", "audio", "document"].includes(
                    messageType,
                  ) && (
                    <div className="flex gap-2 mb-4 flex-wrap">
                      <button
                        type="button"
                        className={`btn btn-sm gap-2 transition-all duration-200 ${messageType === "image" ? "btn-neutral" : "btn-ghost"}`}
                        onClick={() => {
                          setMessageType("image");
                          clearAllMedia();
                        }}
                      >
                        <i className="fa-solid fa-image" />
                        Image
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm gap-2 transition-all duration-200 ${messageType === "video" ? "btn-neutral" : "btn-ghost"}`}
                        onClick={() => {
                          setMessageType("video");
                          clearAllMedia();
                        }}
                      >
                        <i className="fa-solid fa-video" />
                        Video
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm gap-2 transition-all duration-200 ${messageType === "audio" ? "btn-neutral" : "btn-ghost"}`}
                        onClick={() => {
                          setMessageType("audio");
                          clearAllMedia();
                        }}
                      >
                        <i className="fa-solid fa-music" />
                        Audio
                      </button>
                      {targetType !== "status" && targetType !== "channel" && (
                        <button
                          type="button"
                          className={`btn btn-sm gap-2 transition-all duration-200 ${messageType === "document" ? "btn-neutral" : "btn-ghost"}`}
                          onClick={() => {
                            setMessageType("document");
                            clearAllMedia();
                          }}
                        >
                          <i className="fa-solid fa-file-alt" />
                          Document
                        </button>
                      )}
                      {targetType !== "status" && (
                        <button
                          type="button"
                          className={`btn btn-sm gap-2 transition-all duration-200 ${messageType === "album" ? "btn-neutral" : "btn-ghost"}`}
                          onClick={() => {
                            setMessageType("album");
                            clearAllMedia();
                          }}
                        >
                          <i className="fa-solid fa-images" />
                          Album
                        </button>
                      )}
                    </div>
                  )}

                  <div className="relative min-h-[200px]">
                    {messageType === "text" ? (
                      <div>
                        <MarkdownEditor
                          value={text}
                          onChange={setText}
                          label="Message"
                          placeholder="Type your message here..."
                          rows={7}
                          platform="whatsapp"
                        />
                        <div className="flex justify-end mt-1 px-1">
                          <span className="text-xs opacity-50">
                            {text.length} chars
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
                                Attached Files ({mediaFiles.length})
                              </span>
                              <button
                                type="button"
                                onClick={clearAllMedia}
                                className="btn btn-ghost btn-xs text-error gap-1"
                              >
                                <i className="fa-solid fa-trash" />
                                Clear All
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
                                    className="absolute top-1 right-1 btn btn-circle btn-xs btn-error opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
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
                                ? "Click to upload"
                                : "Add more"}{" "}
                              {messageType}s
                            </p>
                            <p className="text-xs opacity-50">
                              You can select multiple files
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
                            Choose from gallery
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
                              Save uploads to gallery
                            </span>
                          </label>
                        </div>

                        {galleryPicks.length > 0 && (
                          <div className="mt-3 rounded-box border border-base-200 p-3">
                            <p className="mb-2 text-xs font-medium opacity-70">
                              From gallery ({galleryPicks.length})
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {galleryPicks.map((item) => (
                                <span
                                  key={item.id}
                                  className="badge badge-outline gap-2 py-3"
                                >
                                  <i className="fa-solid fa-image text-xs" />
                                  <span className="max-w-32 truncate">
                                    {item.title}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${item.title}`}
                                    onClick={() =>
                                      setGalleryPicks((current) =>
                                        current.filter(
                                          (entry) => entry.id !== item.id,
                                        ),
                                      )
                                    }
                                  >
                                    <i className="fa-solid fa-xmark" />
                                  </button>
                                </span>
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
                              label="Caption"
                              placeholder="Add a caption..."
                              rows={3}
                              platform="whatsapp"
                            />
                          </div>
                        )}

                        {messageType === "audio" && targetType !== "status" && (
                          <div className="form-control mt-4">
                            <label className="label cursor-pointer justify-start gap-3 p-3 border rounded-lg bg-base-100 w-fit">
                              <input
                                type="checkbox"
                                className="toggle toggle-success"
                                checked={ptt}
                                onChange={(event) =>
                                  setPtt(event.target.checked)
                                }
                              />
                              <span className=" flex items-center gap-2">
                                <i className="fa-solid fa-microphone" />
                                Send as Voice Note
                              </span>
                            </label>
                          </div>
                        )}

                        {messageType === "audio" && targetType === "status" && (
                          <div className="alert alert-warning mt-4">
                            <i className="fa-solid fa-microphone" />
                            <div>
                              <span className="font-semibold">
                                Status Audio Restrictions:
                              </span>{" "}
                              <span>
                                Audio will be sent as voice note. Maximum
                                duration: 60 seconds.
                              </span>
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
                  <div className="flex items-center justify-between">
                    <label className="label cursor-pointer p-0 gap-2">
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
                      <span className="font-semibold flex items-center gap-2">
                        <i className="fa-solid fa-clock" />
                        Schedule Later
                      </span>
                    </label>
                  </div>

                  {isScheduled && (
                    <div className="space-y-4 rounded-lg bg-base-200/50 p-4">
                      <div className="form-control">
                        <label htmlFor="field-2" className="label">
                          <span className=" text-xs uppercase font-bold opacity-70 flex items-center gap-2">
                            <i className="fa-solid fa-calendar-day" />
                            Start Time
                          </span>
                        </label>
                        <input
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
                            Recurrence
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
                          <option value="">One-time only</option>
                          <option value="daily">Daily</option>
                          <option value="weekly">Weekly</option>
                          <option value="monthly">Monthly</option>
                          <option value="yearly">Yearly</option>
                        </select>
                        {recurringCampaignTarget && (
                          <div className="label">
                            <span className="text-sm text-warning flex items-center gap-1">
                              <i className="fa-solid fa-circle-info" />
                              Recurrence is currently available for single
                              targets, WhatsApp groups, channels, and status.
                            </span>
                          </div>
                        )}
                        {recurrence && (
                          <div className="label">
                            <span className="text-sm text-info flex items-center gap-1">
                              <i className="fa-solid fa-circle-info" />
                              Next run will be based on the start time interval.
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="divider my-0" />

                  <button
                    type="submit"
                    className="btn btn-primary w-full shadow-lg h-12 text-lg gap-2 hover-lift"
                    disabled={loading || !isValid}
                  >
                    {!loading ? (
                      <span className="flex items-center gap-2">
                        <span>
                          {isScheduled
                            ? "Schedule Message"
                            : willQueueOffline
                              ? "Queue — WhatsApp Offline"
                              : "Send Now"}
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
            <h2 className="text-sm uppercase tracking-wide opacity-70 mb-4 font-bold ml-1 flex items-center gap-2">
              <i className="fa-solid fa-eye text-primary" />
              Live Preview
            </h2>
            <div className="mockup-phone rounded-xl! border-primary shadow-2xl">
              <div className="display h-full w-full">
                <div className="artboard h-full artboard-demo phone-1 whatsapp-bg justify-start pt-12 px-2 relative overflow-hidden">
                  {targetType !== "status" && (
                    <div className="whatsapp-preview-header absolute top-0 left-0 w-full h-14 flex items-center px-3 gap-2 z-10 shadow-md">
                      <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center text-xs">
                        <i
                          className={`fa-solid ${["group", "contact_group"].includes(targetType) ? "fa-users" : targetType === "channel" ? "fa-bullhorn" : "fa-user"}`}
                        />
                      </div>
                      <div className="flex-1">
                        <div className="font-bold text-sm">
                          {displayTargetName}
                        </div>
                        <div className="text-[10px] opacity-80">
                          {targetType === "channel"
                            ? "12.5K followers"
                            : "Online"}
                        </div>
                      </div>
                      <div className="flex gap-2 opacity-60 text-sm">
                        <i className="fa-solid fa-video" />
                        <i className="fa-solid fa-phone" />
                      </div>
                    </div>
                  )}

                  {targetType === "status" && (
                    <div className="absolute inset-0 z-20 bg-black flex flex-col items-center justify-center">
                      {messageType === "text" && (
                        <div className="w-full h-full flex items-center justify-center p-8 text-center bg-black">
                          <div className="font-sans text-xl font-bold text-white break-words">
                            {previewText || "Type a status..."}
                          </div>
                        </div>
                      )}
                      {messageType !== "text" && mediaFiles[0] && (
                        <div className="w-full h-full relative flex items-center justify-center bg-black">
                          {messageType === "image" && (
                            <img
                              src={mediaFiles[0].preview}
                              alt="Status preview"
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
                            <div className="absolute bottom-10 left-0 w-full p-2 text-center">
                              <span className="bg-black/50 text-white px-2 py-1 rounded text-sm">
                                {previewCaption}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                      {messageType !== "text" && mediaFiles.length === 0 && (
                        <div className="text-white/50 flex flex-col items-center">
                          <i className="fa-solid fa-circle-notch fa-spin text-2xl mb-2" />
                          <span>Waiting for media...</span>
                        </div>
                      )}
                    </div>
                  )}

                  {targetType !== "status" && (
                    <div className="w-full flex-1 pt-2 flex flex-col gap-2 pb-4">
                      <div className="flex justify-center my-2">
                        <span className="whatsapp-date-chip text-[10px] px-2 py-0.5 rounded shadow-sm">
                          Today
                        </span>
                      </div>

                      {hasContent ? (
                        <div className="space-y-1">
                          {messageType === "text" && (
                            <div className="chat chat-end w-full">
                              <div className="whatsapp-outgoing-bubble chat-bubble chat-bubble-success shadow-sm max-w-[85%] break-words text-sm">
                                <div className="whitespace-pre-wrap">
                                  {previewText}
                                </div>
                                <div className="text-[9px] text-right mt-0.5 opacity-60 flex justify-end gap-1 items-center">
                                  <span>
                                    {new Date().toLocaleTimeString([], {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })}
                                  </span>
                                  <i className="fa-solid fa-check-double text-blue-500" />
                                </div>
                              </div>
                            </div>
                          )}

                          {messageType !== "text" &&
                            mediaFiles.slice(0, 4).map((f, idx) => (
                              <div key={f.uid} className="chat chat-end w-full">
                                <div
                                  className={`whatsapp-outgoing-bubble chat-bubble chat-bubble-success p-1 shadow-sm max-w-[75%] flex flex-col gap-1 ${["image", "video"].includes(messageType) ? "w-full" : ""}`}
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
                                            className="absolute top-0 left-0 h-full bg-[#25D366] rounded-full transition-all"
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
                                            {ptt ? "Voice Note" : f.file.name}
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
                                    className={`text-[9px] text-right opacity-60 flex justify-end gap-1 items-center px-1 ${["image", "video"].includes(messageType) && !caption ? "absolute bottom-2 right-2 text-white drop-shadow-md" : ""}`}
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

                          {mediaFiles.length > 4 && (
                            <div className="chat chat-end w-full">
                              <div className="chat-bubble bg-base-300 text-base-content/60 text-xs">
                                +{mediaFiles.length - 4} more files
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="whatsapp-preview-muted flex-1 flex items-center justify-center text-sm">
                          <div className="text-center opacity-50">
                            <i className="fa-solid fa-message text-2xl mb-2" />
                            <p>Start typing to preview</p>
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

        {viewingMedia && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Media preview"
            tabIndex={-1}
            onKeyDown={(event) =>
              event.key === "Escape" && setViewingMedia(null)
            }
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 9999,
              background: "#000",
              overflow: "hidden",
            }}
          >
            <button
              type="button"
              onClick={() => setViewingMedia(null)}
              style={{
                position: "absolute",
                top: 16,
                right: 16,
                zIndex: 10000,
                width: 40,
                height: 40,
                borderRadius: "50%",
                background: "rgba(255,255,255,0.1)",
                border: "none",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <i
                className="fa-solid fa-xmark"
                style={{ color: "#fff", fontSize: 20 }}
              />
            </button>
            <div
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  event.currentTarget.click();
                }
              }}
              onClick={(event) =>
                event.target === event.currentTarget && setViewingMedia(null)
              }
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 20,
              }}
            >
              {viewingMedia.type === "image" && (
                <img
                  src={viewingMedia.src}
                  alt="Full size preview"
                  style={{
                    maxWidth: "100%",
                    maxHeight: "100%",
                    width: "auto",
                    height: "auto",
                    objectFit: "contain",
                    display: "block",
                  }}
                />
              )}
              {viewingMedia.type === "video" && (
                <video
                  src={viewingMedia.src}
                  controls
                  autoPlay
                  style={{
                    maxWidth: "100%",
                    maxHeight: "100%",
                    width: "auto",
                    height: "auto",
                    objectFit: "contain",
                    display: "block",
                  }}
                />
              )}
            </div>
          </div>
        )}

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
