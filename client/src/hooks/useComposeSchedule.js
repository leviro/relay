import { useCallback, useEffect, useState } from "react";

/** The earliest a `datetime-local` input may be set to: now, in local time. */
export function minDateTime() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 16);
}

/** An hour from now, rounded up to the next five minutes. */
export function defaultScheduleTime() {
  const date = new Date();
  date.setHours(date.getHours() + 1);
  date.setMinutes(Math.ceil(date.getMinutes() / 5) * 5);
  date.setSeconds(0);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

/**
 * When a composed message goes out, and whether it repeats.
 *
 * Small on purpose. It is here rather than inline because two of the three
 * values are corrected from outside — recurrence is unavailable to a Telegram
 * send and to any target that fans out into a campaign — and an effect that
 * silently clears a field the operator set belongs next to that field, not
 * three hundred lines away from it.
 *
 * @param {object} params
 * @param {boolean} params.wantsTelegram
 * @param {boolean} params.recurringCampaignTarget
 */
export default function useComposeSchedule({
  wantsTelegram,
  recurringCampaignTarget,
}) {
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [recurrence, setRecurrence] = useState("");

  useEffect(() => {
    if (recurringCampaignTarget) setRecurrence("");
  }, [recurringCampaignTarget]);

  // Telegram has no recurrence, so the form drops back to no-repeat rather
  // than holding a combination the backend will reject.
  //
  // Note which of the two moves: an album or an interactive message used to
  // silently rewrite the *destination* instead — switching you back to
  // WhatsApp-only, or back to the bot — which undid a choice you had just made
  // by hand. Message type is cleared in `useComposeMessage` for the same
  // reason, and the tab stays visible-but-disabled with a tooltip saying why,
  // so the reason is on screen rather than inferred from a control that moved
  // on its own.
  useEffect(() => {
    if (wantsTelegram && recurrence) setRecurrence("");
  }, [wantsTelegram, recurrence]);

  /**
   * Turning the switch on fills an empty time, so the field is never both
   * required and blank.
   */
  const toggleScheduled = useCallback(
    (checked) => {
      setIsScheduled(checked);
      if (checked && !scheduleAt) setScheduleAt(defaultScheduleTime());
    },
    [scheduleAt],
  );

  const reset = useCallback(() => {
    setIsScheduled(false);
    setScheduleAt("");
    setRecurrence("");
  }, []);

  return {
    isScheduled,
    toggleScheduled,
    scheduleAt,
    setScheduleAt,
    recurrence,
    setRecurrence,
    reset,
  };
}
