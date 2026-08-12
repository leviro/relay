import { useCallback, useEffect, useMemo, useState } from "react";
import { emptyInteractive } from "../components/InteractiveBuilder.jsx";
import {
  INTERACTIVE_TYPES,
  interactivePreviewText,
  isInteractiveComplete,
} from "../lib/interactive.js";
import { unsupportedReason } from "../lib/messageCapabilities.js";
import useComposeAttachments from "./useComposeAttachments.js";

/**
 * The file types each message type's picker offers.
 *
 * `document` is deliberately unrestricted: WhatsApp and Telegram both accept an
 * arbitrary file, so the server's allowlist is the boundary, and a picker
 * stricter than the server just hides valid files.
 */
export const ACCEPT_TYPES = {
  image: "image/jpeg,image/png,image/gif,image/webp",
  video: "video/mp4,video/webm,video/quicktime",
  audio: "audio/mpeg,audio/ogg,audio/wav,audio/mp3,audio/m4a",
  document: "",
  album:
    "image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime",
};

/** The media sub-type tabs, in the order they are offered. */
export const MEDIA_TYPE_TABS = [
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
export const MEDIA_GROUP_TYPES = MEDIA_TYPE_TABS.map((tab) => tab.key);

/**
 * Everything about **what** is being sent: the type, the words, the files and
 * the interactive payload.
 *
 * The type is the axis the rest turns on, which is why they are one hook.
 * Choosing "poll" has to discard any attachment and mint an empty poll;
 * choosing "image" has to discard a half-built poll. Those two rules are
 * invisible if the state that they relate lives in three places.
 *
 * The one thing it takes from outside is `capability` — the platform,
 * identity and target the message has to be compatible with — because a type
 * can become impossible without anybody touching this domain at all: switching
 * the destination to Telegram while an album is selected, or loading a
 * document template onto a channel. The effect below corrects that, and it is
 * keyed on both values on purpose: keyed on the capability alone, a document
 * template loaded onto a channel stayed selected, invisibly, until the server
 * rejected the send.
 *
 * @param {object} params
 * @param {{sendPlatforms: string, telegramIdentity: string, targetType: string}} params.capability
 */
export default function useComposeMessage({ capability }) {
  const [messageType, setMessageType] = useState("text");
  const [text, setText] = useState("");
  const [caption, setCaption] = useState("");
  const [ptt, setPtt] = useState(false);
  // Poll / buttons / list payload. Reset whenever the type changes so a half
  // built poll never leaks into a list menu.
  const [interactive, setInteractive] = useState(() =>
    emptyInteractive("poll"),
  );

  // Attachments, gallery picks and the audio scrubber are one concern with one
  // hard rule — every object URL created for a preview has to be revoked — so
  // they stay together in their own hook rather than being spread through this
  // one.
  const attachments = useComposeAttachments({
    messageType,
    onClearCaption: setCaption,
  });
  const { attachmentCount, clearAllMedia, mediaFiles, galleryPicks } =
    attachments;

  // biome-ignore lint/correctness/useExhaustiveDependencies: clearAllMedia is re-created each render; the capability object is the real trigger
  useEffect(() => {
    if (!unsupportedReason(messageType, capability)) return;
    setMessageType("text");
    clearAllMedia();
  }, [capability, messageType]);

  /**
   * Pick a message type from the top-level tab strip.
   *
   * Media sub-types come through `chooseMediaType` instead, because those keep
   * the group but still have to drop the previous type's files.
   */
  const setMsgType = useCallback(
    (type) => {
      setMessageType(type);
      if (type !== "text" && !INTERACTIVE_TYPES.includes(type)) return;
      clearAllMedia();
      if (INTERACTIVE_TYPES.includes(type))
        setInteractive(emptyInteractive(type));
    },
    [clearAllMedia],
  );

  const chooseMediaType = useCallback(
    (kind) => {
      setMessageType(kind);
      clearAllMedia();
    },
    [clearAllMedia],
  );

  const loadTemplate = useCallback((template) => {
    setMessageType(template.type);
    if (template.type === "text") setText(template.content);
    else setCaption(template.content);
  }, []);

  const isInteractive = INTERACTIVE_TYPES.includes(messageType);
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

  const reset = useCallback(() => {
    setMessageType("text");
    setText("");
    setCaption("");
    setPtt(false);
    clearAllMedia();
    attachments.setViewingMedia(null);
    attachments.setGalleryPicks([]);
    attachments.setSaveToGallery(false);
  }, [attachments, clearAllMedia]);

  return {
    messageType,
    setMessageType,
    setMsgType,
    chooseMediaType,
    text,
    setText,
    caption,
    setCaption,
    ptt,
    setPtt,
    interactive,
    setInteractive,
    attachments,
    loadTemplate,
    isInteractive,
    interactiveReady,
    hasContent,
    previewAttachments,
    acceptTypes: ACCEPT_TYPES[messageType] || "",
    reset,
  };
}
