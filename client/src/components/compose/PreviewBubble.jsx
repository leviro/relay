import { formatBytes } from "../../lib/date.js";
import { useTranslation } from "../../lib/i18n.jsx";

/** mm:ss for the audio scrubber. */
function formatDuration(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

/**
 * One outgoing attachment as it will appear in the recipient's chat.
 *
 * Four kinds share a bubble and differ only inside it, so this is one
 * component with four branches rather than four components with the same
 * wrapper. The wrapper is where the non-obvious rules live: an image or a
 * video with no caption puts the timestamp *over* the picture in white, the
 * way both apps do, and only those two stretch the bubble to full width.
 *
 * @param {object} props
 * @param {{uid: string, preview: string, file: {name: string, size: number, type: string}}} props.attachment
 * @param {number} props.index position in the list, which is the audio
 *   scrubber's identity
 * @param {string} props.messageType
 * @param {string} props.caption already rendered to the platform's syntax
 * @param {boolean} props.ptt
 * @param {boolean} props.isTelegram
 * @param {object} props.audio the scrubber state from `useComposeAttachments`
 * @param {(attachment: object, kind: string) => void} props.onView
 */
export default function PreviewBubble({
  attachment: f,
  index: idx,
  messageType,
  caption,
  ptt,
  isTelegram,
  audio,
  onView,
}) {
  const { t } = useTranslation();
  const { audioPlaying, audioProgress, audioDuration, toggleAudioPreview } =
    audio;
  const isPicture = ["image", "video"].includes(messageType);
  const showsCaption =
    caption && ["image", "video", "document"].includes(messageType);

  return (
    <div className="chat chat-end w-full">
      <div
        className={`chat-bubble chat-bubble-success p-1 shadow-sm max-w-[75%] flex flex-col gap-1 ${
          isTelegram
            ? "tg-outgoing-bubble rounded-xl"
            : "whatsapp-outgoing-bubble"
        } ${isPicture ? "w-full" : ""}`}
      >
        {messageType === "image" && (
          <div
            className="relative cursor-pointer group"
            onClick={() => onView(f, "image")}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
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
            onClick={() => onView(f, "video")}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.currentTarget.click();
              }
            }}
          >
            <div className="w-full h-32 flex items-center justify-center bg-black/20">
              <video src={f.preview} className="w-full h-full object-cover" />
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
                  style={{ width: `${audioProgress[idx] || 0}%` }}
                />
                {ptt && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleAudioPreview(f, idx);
                    }}
                    className="absolute top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-[#25D366] flex items-center justify-center cursor-pointer border-none shadow-sm"
                    style={{ left: `${audioProgress[idx] || 0}%` }}
                  >
                    <i
                      className={`fa-solid text-white text-[8px] ${audioPlaying === idx ? "fa-pause" : "fa-play"}`}
                    />
                  </button>
                )}
              </div>
              <span className="text-[10px] opacity-60 flex justify-between">
                <span>{ptt ? t("compose.voiceNote") : f.file.name}</span>
                <span>
                  {audioPlaying === idx
                    ? formatDuration(audioDuration[idx] || 0)
                    : formatBytes(f.file.size)}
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
              <div className="text-sm font-medium truncate">{f.file.name}</div>
              <div className="text-[10px] opacity-60 flex items-center gap-1">
                <span>{formatBytes(f.file.size)}</span>
                <span>•</span>
                <span className="uppercase">
                  {f.file.name.split(".").pop()}
                </span>
              </div>
            </div>
          </div>
        )}

        {showsCaption && (
          <div className="px-1 pb-1 pt-1">
            <div className="text-sm whitespace-pre-wrap break-words">
              {caption}
            </div>
          </div>
        )}

        <div
          className={`text-[9px] text-end opacity-60 flex justify-end gap-1 items-center px-1 ${isPicture && !caption ? "absolute bottom-2 end-2 text-white drop-shadow-md" : ""}`}
        >
          <span>
            {new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
          <i
            className={`fa-solid fa-check-double text-blue-500 ${isPicture && !caption ? "text-white" : ""}`}
          />
        </div>
      </div>
    </div>
  );
}
