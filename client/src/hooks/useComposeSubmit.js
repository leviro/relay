import { useCallback, useState } from "react";
import { api } from "../lib/api.js";
import { buildComposeFormData, canSendCompose } from "../lib/composeRequest.js";
import { useTranslation } from "../lib/i18n.jsx";

/**
 * Turning three domains into one request, and reporting what came back.
 *
 * The request itself is built by `lib/composeRequest.js`, which is a pure
 * function of the form and is unit-tested there; this hook is the part that
 * cannot be pure — the network call, the in-flight flag, and the decision to
 * clear the form. It reads the three domain objects rather than twenty loose
 * values, so adding a field to a domain does not widen a parameter list here.
 *
 * The one rule worth stating: **the form is cleared before the confirmation is
 * shown, and only on success.** A failed send leaves everything exactly where
 * it was, because the most likely next action is to fix one field and try
 * again, and re-typing a campaign's worth of text is not that.
 *
 * @param {object} params
 * @param {object} params.recipient from `useComposeRecipient`
 * @param {object} params.message from `useComposeMessage`
 * @param {object} params.schedule from `useComposeSchedule`
 */
export default function useComposeSubmit({ recipient, message, schedule }) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const isValid = canSendCompose({
    wantsWhatsAppTarget: recipient.wantsWhatsAppTarget,
    wantsTelegram: recipient.wantsTelegram,
    telegramChatId: recipient.telegramChatId,
    targetType: recipient.targetType,
    target: recipient.target,
    customNumber: recipient.customNumber,
    isPhoneValid: recipient.isPhoneValid,
    customJid: recipient.customJid,
    messageType: message.messageType,
    text: message.text,
    attachmentCount: message.attachments.attachmentCount,
    interactiveReady: message.interactiveReady,
    isScheduled: schedule.isScheduled,
    scheduleAt: schedule.scheduleAt,
  });

  const submit = useCallback(
    async (event) => {
      event.preventDefault();
      setLoading(true);
      setSuccess(null);

      const formData = buildComposeFormData(
        {
          sendPlatforms: recipient.sendPlatforms,
          wantsTelegram: recipient.wantsTelegram,
          telegramChatId: recipient.telegramChatId,
          telegramIdentity: recipient.telegramIdentity,
          wantsWhatsAppTarget: recipient.wantsWhatsAppTarget,
          targetType: recipient.targetType,
          target: recipient.target,
          customJid: recipient.customJid,
          messageType: message.messageType,
          interactive: message.interactive,
          text: message.text,
          caption: message.caption,
          ptt: message.ptt,
          mediaFiles: message.attachments.mediaFiles,
          galleryPicks: message.attachments.galleryPicks,
          saveToGallery: message.attachments.saveToGallery,
          isScheduled: schedule.isScheduled,
          scheduleAt: schedule.scheduleAt,
          recurrence: schedule.recurrence,
        },
        recipient.phone.fullNumber,
      );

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
            (schedule.isScheduled
              ? t("compose.scheduled")
              : t("compose.queued"));
          recipient.reset();
          message.reset();
          schedule.reset();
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
    },
    [recipient, message, schedule, t],
  );

  return {
    loading,
    error,
    setError,
    success,
    setSuccess,
    isValid,
    submit,
  };
}
