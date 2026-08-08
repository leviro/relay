import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import {
  DetailFacts,
  DetailRow,
  DetailsDialog,
  DetailText,
} from "./DetailsModal.jsx";

const STATUS_CLASSES = {
  completed: "badge-success",
  failed: "badge-error",
  pending: "badge-primary",
  scheduled: "badge-warning",
  processing: "badge-info",
  cancelled: "badge-neutral",
};

/**
 * The details dialog for one queued/sent message, shared by every surface
 * that lists jobs (Queue, Scheduled, the dashboard's upcoming table) — they
 * all render the same job DTO, so they get the same dialog.
 *
 * Read-only on purpose: the row's own action menu already offers exactly the
 * verbs this job accepts, and repeating them here would mean repeating the
 * per-row confirmation wiring too.
 *
 * @param {object} props
 * @param {import("react").RefObject} props.modalRef
 * @param {object|null} props.job a job DTO, or null before any row was opened
 */
export default function JobDetails({ modalRef, job }) {
  const { t } = useTranslation();
  const telegram = job?.platform === "telegram";

  return (
    <DetailsDialog
      modalRef={modalRef}
      title={t("details.messageTitle")}
      icon="fa-envelope-open-text"
    >
      {job && (
        <>
          <p className="flex items-center gap-2 text-sm font-medium">
            <i
              className={`fa-brands ${telegram ? "fa-telegram text-info" : "fa-whatsapp text-success"}`}
            />
            <span className="min-w-0 truncate">
              {job.recipient_name || t("common.unknown")}
            </span>
            <span
              className={`badge badge-sm ms-auto ${STATUS_CLASSES[job.status] || ""}`}
            >
              {t(`jobStatus.${job.status}`, { defaultValue: job.status })}
            </span>
          </p>

          <div>
            <DetailRow label={t("details.phone")} value={job.recipient_phone} />
            <DetailRow label={t("details.technicalId")} value={job.jid} />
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
                value: t(`messageType.${job.type}`, { defaultValue: job.type }),
              },
              {
                label: t("queue.source"),
                value: job.source === "api" ? "API" : t("nav.dashboard"),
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
                value: job.schedule_at ? formatDateTime(job.schedule_at) : null,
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
  );
}
