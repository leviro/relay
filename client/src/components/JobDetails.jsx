import { useState } from "react";
import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import { recipientIdentity } from "../lib/recipientIdentity.js";
import {
  DetailFacts,
  DetailRow,
  DetailsDialog,
  DetailText,
} from "./DetailsModal.jsx";
import MediaLightbox from "./MediaLightbox.jsx";

const STATUS_CLASSES = {
  completed: "badge-success",
  failed: "badge-error",
  pending: "badge-status-active",
  scheduled: "badge-warning",
  processing: "badge-info",
  cancelled: "badge-neutral",
};

/** Which job types can be shown rather than merely named. */
const VIEWABLE_TYPES = { image: "image", album: "image", video: "video" };

/**
 * The details dialog for one queued/sent message, shared by every surface
 * that lists jobs (Queue, Scheduled, the calendar, the dashboard's upcoming
 * table) — they all render the same job DTO, so they get the same dialog.
 *
 * It used to be read-only, on the reasoning that the row's own action menu
 * already offered the verbs. That held while every caller was a table. The
 * calendar is not: its day cards have no row menu, so a message could be read
 * there and changed only by finding it again on another page. `actions` is the
 * slot for the verbs, and `JobDetailActions` in `JobActions.jsx` fills it from
 * the same handlers the row menu uses.
 *
 * @param {object} props
 * @param {import("react").RefObject} props.modalRef
 * @param {object|null} props.job a job DTO, or null before any row was opened
 * @param {import("react").ReactNode} [props.actions] buttons for the action row
 */
export default function JobDetails({ modalRef, job, actions }) {
  const { t } = useTranslation();
  const [viewing, setViewing] = useState(null);
  const telegram = job?.platform === "telegram";

  const { name, jid, primary, secondary, fallbackKey } = recipientIdentity(job);
  // The kind of chat when nothing better is known — never the raw id, which
  // has its own labelled row below with a copy button.
  const heading = primary || t(fallbackKey);

  const galleryIds = job?.gallery_item_ids || job?.galleryItemIds || [];
  const viewableKind = VIEWABLE_TYPES[job?.type];

  /**
   * The media this message will send, when it is not a gallery item.
   *
   * Compose writes an upload straight into `uploads/` and stores its path on
   * the job, so a scheduled photo had a caption, a type of "image" and no way
   * to see the picture — which is the one thing worth checking before it goes
   * out to a channel. Preferred *after* the gallery ids because those outlive
   * the send: the queue deletes a message's own upload once it is delivered,
   * so this URL only answers while the message is still waiting.
   */
  const queuedMedia =
    galleryIds.length === 0 &&
    viewableKind &&
    (job?.media_path || job?.mediaPath) &&
    ["pending", "scheduled", "processing", "failed"].includes(job?.status)
      ? `/api/media/job/${encodeURIComponent(job.job_id)}/file`
      : null;

  return (
    <>
      <DetailsDialog
        modalRef={modalRef}
        title={t("details.messageTitle")}
        icon="fa-envelope-open-text"
        actions={actions}
      >
        {job && (
          <>
            <p className="flex items-center gap-2 text-sm font-medium">
              <i
                className={`fa-brands ${telegram ? "fa-telegram text-info" : "fa-whatsapp text-success"}`}
              />
              <span
                className="min-w-0 truncate"
                // An identifier standing in for a name is still an identifier.
                dir={name ? undefined : "ltr"}
              >
                {heading}
              </span>
              <span
                className={`badge badge-sm ms-auto ${STATUS_CLASSES[job.status] || ""}`}
              >
                {t(`jobStatus.${job.status}`, { defaultValue: job.status })}
              </span>
            </p>

            {/* The upload this message is still holding. Only ever one, and
                only while it is queued — see `queuedMedia` above. */}
            {queuedMedia && (
              <button
                type="button"
                className="relative size-20 overflow-hidden rounded-lg border border-base-300 transition hover:border-primary"
                onClick={() =>
                  setViewing({
                    type: viewableKind,
                    src: queuedMedia,
                    title: job.caption || job.text || "",
                  })
                }
                title={t("details.viewMedia")}
              >
                {viewableKind === "image" ? (
                  <img
                    src={queuedMedia}
                    alt={t("details.viewMedia")}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center bg-base-200">
                    <i className="fa-solid fa-circle-play text-2xl" />
                  </span>
                )}
              </button>
            )}

            {/* The media as it was actually sent — but only when it came from
                the gallery. Everything else is deleted once the message is
                delivered, so there would be nothing behind the thumbnail. */}
            {galleryIds.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {galleryIds.map((id) => {
                  const src = `/api/media/gallery/${id}/file`;
                  if (!viewableKind) {
                    return (
                      <a
                        key={id}
                        href={src}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-sm btn-outline gap-2"
                      >
                        <i className="fa-solid fa-paperclip" />
                        {t("details.openMedia")}
                      </a>
                    );
                  }
                  return (
                    <button
                      key={id}
                      type="button"
                      className="relative size-20 overflow-hidden rounded-lg border border-base-300 transition hover:border-primary"
                      onClick={() =>
                        setViewing({
                          type: viewableKind,
                          src,
                          title: job.caption || job.text || "",
                        })
                      }
                      title={t("details.viewMedia")}
                    >
                      {viewableKind === "image" ? (
                        <img
                          src={src}
                          alt={t("details.viewMedia")}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center bg-base-200">
                          <i className="fa-solid fa-circle-play text-2xl" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            <div>
              {/* Only when it is genuinely a second fact: an unnamed
                  recipient's number is already the heading. */}
              {secondary && (
                <DetailRow label={t("details.phone")} value={secondary} />
              )}
              <DetailRow label={t("details.technicalId")} value={jid} />
              <DetailRow label={t("queue.jobId")} value={job.job_id} />
            </div>

            <DetailText label={t("details.message")} value={job.text} />
            <DetailText label={t("details.caption")} value={job.caption} />
            <DetailText
              label={t("details.error")}
              value={job.last_error}
              tone="text-error"
            />

            <DetailFacts
              items={[
                {
                  label: t("details.platform"),
                  value: telegram ? "Telegram" : "WhatsApp",
                },
                {
                  label: t("details.type"),
                  value: t(`messageType.${job.type}`, {
                    defaultValue: job.type,
                  }),
                },
                {
                  label: t("queue.source"),
                  value:
                    job.source === "campaign"
                      ? t("nav.campaigns")
                      : job.source === "api"
                        ? "API"
                        : t("nav.dashboard"),
                },
                {
                  label: t("queue.campaignProgress"),
                  value: job.campaign
                    ? `${formatCount(job.sentCount)} / ${formatCount(job.totalRecipients)}`
                    : null,
                },
                {
                  label: t("details.attempts"),
                  value:
                    job.status === "completed"
                      ? t("queue.attemptCount", { count: job.attempts })
                      : `${formatCount(job.attempts)}/${formatCount(job.max_attempts)}`,
                },
                {
                  label: t("details.scheduledFor"),
                  value: job.schedule_at
                    ? formatDateTime(job.schedule_at)
                    : null,
                },
                {
                  label: t("details.recurrence"),
                  value: job.recurrence
                    ? t(`recurrence.${job.recurrence}`, {
                        defaultValue: job.recurrence,
                      })
                    : null,
                },
                {
                  label: t("details.nextRun"),
                  value: job.nextOccurrenceAt
                    ? formatDateTime(job.nextOccurrenceAt)
                    : null,
                },
                {
                  label: t("details.edited"),
                  value: job.edited_at ? formatDateTime(job.edited_at) : null,
                },
                {
                  label: t("details.recalled"),
                  value: job.revoked_at ? formatDateTime(job.revoked_at) : null,
                },
                {
                  label: t("details.processed"),
                  value: job.processed_at
                    ? formatDateTime(job.processed_at)
                    : null,
                },
                {
                  label: t("details.created"),
                  value: job.created_at ? formatDateTime(job.created_at) : null,
                },
              ]}
            />
          </>
        )}
      </DetailsDialog>

      {/* Outside the dialog: a `<dialog>` opened with `showModal()` creates its
          own top layer, and a full-viewport overlay rendered inside it is
          clipped to the dialog box. */}
      <MediaLightbox media={viewing} onClose={() => setViewing(null)} />
    </>
  );
}
