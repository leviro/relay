import { useCallback, useRef, useState } from "react";
import { apiJson } from "../lib/api.js";

/**
 * Editing and recalling a campaign that has already gone out.
 *
 * This is a different system from creating one, not a variant of it — see
 * `services/messageRevisions.js` on the server. Both of WhatsApp's windows
 * (15 minutes to edit, 48 hours to recall) fail *silently* when exceeded, so
 * the verdict has to be asked for before the request rather than read off the
 * response, and it is the reason `loadRevisionInfo` exists at all.
 *
 * The counts it needs live on the recipients, which the campaign *list*
 * deliberately never loads — tens of thousands of sub-documents per row. So
 * they come from the detail endpoint on demand, with the recipient page shrunk
 * to nothing because only the aggregate is wanted.
 *
 * @param {object} options
 * @param {() => Promise<void>} options.reload
 * @param {(message: string) => void} options.setError
 * @param {(options: object) => Promise<boolean>} options.confirm
 * @param {(message: string, tone: string) => void} options.notify
 * @param {(key: string, values?: object) => string} options.t
 */
export function useCampaignRevisions({ reload, setError, confirm, notify, t }) {
  const revisionModal = useRef(null);
  const [revision, setRevision] = useState(null);
  const [revisionText, setRevisionText] = useState("");

  const loadRevisionInfo = useCallback(async (campaign) => {
    const detail = await apiJson(
      `/campaign/${campaign.id}?recipientLimit=1&recipientOffset=0`,
    );
    return detail.campaign?.revision || {};
  }, []);

  const openRevisionEdit = useCallback(
    async (campaign) => {
      try {
        const info = await loadRevisionInfo(campaign);
        // A personalized campaign rendered every recipient's own body; one
        // replacement would overwrite all of them. Recalling is still allowed.
        if (info.personalized) {
          setError(t("campaign.editPersonalized"));
          return;
        }
        if (!info.editable && !info.pending) {
          setError(t("campaign.editWindowClosed"));
          return;
        }
        setRevision({ campaign, info });
        setRevisionText(campaign.text || "");
        revisionModal.current?.showModal();
      } catch (err) {
        setError(err.message);
      }
    },
    [loadRevisionInfo, setError, t],
  );

  const submitRevisionEdit = useCallback(async () => {
    if (!revisionText.trim()) {
      notify(t("campaign.editEmpty"), "error");
      return;
    }
    const { campaign } = revision;
    revisionModal.current?.close();
    try {
      const result = await apiJson(`/campaign/${campaign.id}/message`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: revisionText }),
      });
      // Both halves at once: queued recipients get their job data rewritten,
      // delivered ones get a WhatsApp edit. The operator is told the total.
      notify(
        t("campaign.editApplied", { count: result.queued + result.rewritten }),
        "success",
      );
      await reload();
    } catch (err) {
      setError(err.message);
      notify(err.message, "error");
    }
  }, [revision, revisionText, reload, setError, notify, t]);

  const revokeCampaign = useCallback(
    async (campaign) => {
      try {
        const info = await loadRevisionInfo(campaign);
        if (!info.revocable) {
          setError(t("campaign.revokeWindowClosed"));
          return;
        }
        const accepted = await confirm({
          title: t("campaign.revokeTitle"),
          message: t("campaign.revokeBody", { count: info.revocable }),
          confirmLabel: t("campaign.revokeConfirm"),
          tone: "danger",
        });
        if (!accepted) return;

        const result = await apiJson(`/campaign/${campaign.id}/message`, {
          method: "DELETE",
        });
        notify(t("campaign.revokeQueued", { count: result.queued }), "success");
        await reload();
      } catch (err) {
        setError(err.message);
        notify(err.message, "error");
      }
    },
    [loadRevisionInfo, reload, setError, confirm, notify, t],
  );

  return {
    revisionModal,
    revision,
    revisionText,
    setRevisionText,
    openRevisionEdit,
    submitRevisionEdit,
    revokeCampaign,
  };
}

export default useCampaignRevisions;
