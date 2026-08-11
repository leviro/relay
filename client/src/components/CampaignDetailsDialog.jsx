import { formatCount, formatDateTime } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";
import { CAMPAIGN_STATUS_BADGE } from "./CampaignTable.jsx";
import {
  DetailFacts,
  DetailRow,
  DetailsDialog,
  DetailText,
} from "./DetailsModal.jsx";

/**
 * Everything about one campaign that the table deliberately leaves out.
 *
 * The row keeps to what an operator recognises — the name, the counts, the
 * status — and this is where the technical id, the full message body and the
 * timestamps live. Same arrangement as every other table in the app; see
 * `DetailsModal.jsx` for the kit.
 *
 * Reached two ways: by clicking a row, and by a `/campaign/<id>` URL, which is
 * what the queue and dashboard rows link to.
 */
export default function CampaignDetailsDialog({
  modalRef,
  campaign,
  templates,
}) {
  const { t } = useTranslation();
  const templateName = (id) => templates.find((entry) => entry.id === id)?.name;

  return (
    <DetailsDialog
      modalRef={modalRef}
      title={t("campaign.detailsTitle")}
      icon="fa-bullhorn"
    >
      {campaign && (
        <>
          <p className="flex items-center gap-2 text-sm font-medium">
            <i
              className={`fa-brands ${campaign.platform === "telegram" ? "fa-telegram text-info" : "fa-whatsapp text-success"}`}
            />
            <span className="min-w-0 truncate">{campaign.name}</span>
            <span
              className={`badge badge-sm ms-auto ${CAMPAIGN_STATUS_BADGE[campaign.status] || "badge-ghost"}`}
            >
              {t(`campaignStatus.${campaign.status}`, {
                defaultValue: campaign.status,
              })}
            </span>
          </p>

          <DetailRow label={t("details.technicalId")} value={campaign.id} />

          <DetailText
            label={t("details.description")}
            value={campaign.description}
          />
          <DetailText label={t("details.message")} value={campaign.text} />
          <DetailText label={t("details.caption")} value={campaign.caption} />

          <DetailFacts
            items={[
              {
                label: t("details.platform"),
                value:
                  campaign.platform === "telegram"
                    ? `Telegram — ${
                        campaign.telegramIdentity === "personal"
                          ? t("campaign.personalAccount")
                          : t("campaign.bot")
                      }`
                    : "WhatsApp",
              },
              {
                label: t("details.type"),
                value: t(`messageType.${campaign.messageType}`, {
                  defaultValue: campaign.messageType,
                }),
              },
              {
                label: t("campaign.recipients"),
                value: (
                  <>
                    <span dir="ltr">
                      {formatCount(campaign.sentCount || 0)} /{" "}
                      {formatCount(campaign.totalRecipients || 0)}
                    </span>
                    {campaign.failedCount > 0 && (
                      <span className="text-error ms-1">
                        (
                        {t("campaign.failedCount", {
                          count: campaign.failedCount,
                        })}
                        )
                      </span>
                    )}
                  </>
                ),
              },
              {
                label: t("details.template"),
                value: campaign.templateId
                  ? t("campaign.pinnedTo", {
                      version: formatCount(campaign.templateVersion),
                      template:
                        templateName(campaign.templateId) ??
                        t("campaign.deletedTemplate"),
                    })
                  : null,
              },
              {
                label: t("details.scheduledFor"),
                value: campaign.scheduledStartTime
                  ? formatDateTime(campaign.scheduledStartTime)
                  : null,
              },
              {
                label: t("details.created"),
                value: campaign.createdAt
                  ? `${formatDateTime(campaign.createdAt)}${
                      campaign.createdBy ? ` — ${campaign.createdBy}` : ""
                    }`
                  : null,
              },
              {
                label: t("details.updated"),
                value: campaign.updatedAt
                  ? formatDateTime(campaign.updatedAt)
                  : null,
              },
            ]}
          />
        </>
      )}
    </DetailsDialog>
  );
}
