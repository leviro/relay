import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import DataTable from "./DataTable.jsx";
import { CLICKABLE_ROW_CLASS, rowClickProps } from "./DetailsModal.jsx";

const SOURCE_ICONS = {
  label: "fa-tag",
  local_group: "fa-folder-open",
  manual: "fa-pen",
  template: "fa-file-lines",
};

export const CAMPAIGN_STATUS_BADGE = {
  draft: "badge-ghost",
  queued: "badge-warning",
  running: "badge-warning badge-outline",
  done: "badge-success",
  failed: "badge-error",
};

/**
 * One row per campaign, and the verbs its state allows.
 *
 * **One row, not one per recipient** — for the same reason the queue view
 * shows a campaign as a single row: projecting five thousand recipients here
 * would bury every other campaign, and the per-recipient state has a home of
 * its own. Everything technical (the id, the full message, the timestamps) is
 * behind the row, in the details dialog it opens.
 *
 * The verbs are the campaign's state made actionable, which is why each is
 * guarded rather than disabled:
 *
 * - **Queue** only on a draft. Offering it on a finished campaign is offering
 *   to send the whole thing twice.
 * - **Edit and recall** are WhatsApp-only: this app never stored Telegram's
 *   message ids, so there is nothing to address there. Editing is offered from
 *   the moment a campaign is queued — that is when correcting a typo is
 *   cheapest, because the untouched recipients simply receive the fixed text.
 *   Recalling needs something delivered, hence the `sentCount` guard.
 * - **Delete** only when nothing is in flight.
 */
export default function CampaignTable({
  campaigns,
  templates,
  progress,
  onOpenDetails,
  onQueue,
  onEdit,
  onRevoke,
  onDelete,
}) {
  const { t } = useTranslation();
  const templateName = (id) => templates.find((entry) => entry.id === id)?.name;

  return (
    <DataTable
      columns={[
        t("campaign.column"),
        t("campaign.recipients"),
        { label: t("campaign.progress"), className: "hidden md:table-cell" },
        t("common.status"),
        { label: t("queue.created"), className: "hidden lg:table-cell" },
        t("common.actions"),
      ]}
      empty={campaigns.length === 0}
      emptyIcon="fa-bullhorn"
      emptyText={t("campaign.empty")}
      tableClassName="table table-zebra"
    >
      {campaigns.map((campaign) => {
        const percent =
          progress[campaign.id]?.progress ??
          (campaign.status === "done" ? 100 : 0);
        const revisable =
          campaign.platform !== "telegram" &&
          ["queued", "running", "done"].includes(campaign.status);
        return (
          <tr
            key={campaign.id}
            className={`hover ${CLICKABLE_ROW_CLASS}`}
            {...rowClickProps(() => onOpenDetails(campaign))}
          >
            <td>
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary text-sm shrink-0">
                  <i
                    className={`fa-solid ${SOURCE_ICONS[campaign.source] || "fa-bullhorn"}`}
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <i
                      className={`fa-brands ${campaign.platform === "telegram" ? "fa-telegram text-info" : "fa-whatsapp text-success"} text-xs`}
                      title={
                        campaign.platform === "telegram"
                          ? `Telegram (${
                              campaign.telegramIdentity === "personal"
                                ? t("campaign.personalAccount")
                                : t("campaign.bot")
                            })`
                          : "WhatsApp"
                      }
                    />
                    <div className="font-semibold text-sm truncate">
                      {campaign.name}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-base-content/50">
                    <span>
                      {t(`messageType.${campaign.messageType}`, {
                        defaultValue: campaign.messageType,
                      })}
                    </span>
                    {campaign.templateId && (
                      <span
                        className="badge badge-outline badge-xs gap-1 font-mono"
                        title={t("campaign.pinnedTo", {
                          version: campaign.templateVersion,
                          template:
                            templateName(campaign.templateId) ??
                            t("campaign.deletedTemplate"),
                        })}
                      >
                        <i className="fa-solid fa-code-branch" />
                        {templateName(campaign.templateId) ??
                          t("campaign.templateFallback")}{" "}
                        {t("templates.versionShort", {
                          version: formatCount(campaign.templateVersion),
                        })}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </td>
            <td className="font-mono text-sm whitespace-nowrap">
              <span dir="ltr">
                <span className="text-success">
                  {formatCount(campaign.sentCount || 0)}
                </span>{" "}
                / {formatCount(campaign.totalRecipients || 0)}
              </span>
              {campaign.failedCount > 0 && (
                <span className="text-error ms-1">
                  ({t("campaign.failedCount", { count: campaign.failedCount })})
                </span>
              )}
            </td>
            <td className="hidden md:table-cell min-w-[150px]">
              <div className="flex items-center gap-2">
                <progress
                  className={`progress w-full ${percent >= 100 ? "progress-success" : campaign.status === "failed" ? "progress-error" : "progress-warning"}`}
                  value={percent}
                  max="100"
                />
                <span className="text-xs">
                  {t("session.percent", { value: formatCount(percent) })}
                </span>
              </div>
            </td>
            <td>
              <span
                className={`badge badge-sm ${CAMPAIGN_STATUS_BADGE[campaign.status] || "badge-ghost"}`}
              >
                {t(`campaignStatus.${campaign.status}`, {
                  defaultValue: campaign.status,
                })}
              </span>
            </td>
            <td className="hidden whitespace-nowrap text-xs text-base-content/50 lg:table-cell">
              {campaign.createdAt && formatDateTime(campaign.createdAt)}
            </td>
            <td>
              <div className="flex gap-1">
                {campaign.status === "draft" && (
                  <button
                    type="button"
                    className="btn btn-xs btn-success gap-1"
                    onClick={() => onQueue(campaign.id)}
                  >
                    <i className="fa-solid fa-play" />
                    {t("campaign.queue")}
                  </button>
                )}
                {revisable && (
                  <>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      title={t("campaign.editSent")}
                      onClick={() => onEdit(campaign)}
                    >
                      <i className="fa-solid fa-pen text-primary" />
                    </button>
                    {campaign.sentCount > 0 && (
                      <button
                        type="button"
                        className="btn btn-xs btn-ghost"
                        title={t("campaign.revoke")}
                        onClick={() => onRevoke(campaign)}
                      >
                        <i className="fa-solid fa-rotate-left text-warning" />
                      </button>
                    )}
                  </>
                )}
                {["draft", "done", "failed"].includes(campaign.status) && (
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost text-error"
                    onClick={() => onDelete(campaign.id)}
                  >
                    <i className="fa-solid fa-trash" />
                  </button>
                )}
              </div>
            </td>
          </tr>
        );
      })}
    </DataTable>
  );
}
