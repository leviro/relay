import { minDateTime } from "../../hooks/useComposeSchedule.js";
import { useTranslation } from "../../lib/i18n.jsx";

/**
 * When it goes out, and the button that sends it.
 *
 * The submit button lives here rather than in its own component because its
 * three labels are the same question this card asks: schedule it, queue it
 * because WhatsApp is offline, or send it now.
 *
 * @param {object} props
 * @param {ReturnType<import("../../hooks/useComposeSchedule.js").default>} props.schedule
 * @param {boolean} props.recurringCampaignTarget recurrence is unavailable for
 *   a target that fans out into a campaign
 * @param {boolean} props.loading
 * @param {boolean} props.isValid
 * @param {boolean} props.willQueueOffline
 */
export default function ScheduleCard({
  schedule,
  recurringCampaignTarget,
  loading,
  isValid,
  willQueueOffline,
}) {
  const { t } = useTranslation();
  const {
    isScheduled,
    toggleScheduled,
    scheduleAt,
    setScheduleAt,
    recurrence,
    setRecurrence,
  } = schedule;

  const sendLabel = isScheduled
    ? t("compose.scheduleMessage")
    : willQueueOffline
      ? t("compose.queueOffline")
      : t("compose.sendNow");

  return (
    <div className="card bg-base-100 shadow-xl mt-6 card-hover animate-fade-in-up">
      <div className="card-body gap-4">
        {/* Switch at the trailing end, label first — the way every settings row
            in this app and on the phone itself reads. `justify-between` on the
            label (not on a wrapper around it) is what puts it there and keeps
            the whole row clickable. */}
        <label className="label flex w-full cursor-pointer items-center justify-between gap-3 p-0">
          <span className="flex items-center gap-2 font-semibold">
            <i className="fa-solid fa-clock" aria-hidden="true" />
            {t("compose.scheduleLater")}
          </span>
          <input
            type="checkbox"
            className="toggle toggle-primary toggle-sm"
            checked={isScheduled}
            onChange={(event) => toggleScheduled(event.target.checked)}
          />
        </label>

        {isScheduled && (
          <div className="space-y-4 rounded-lg bg-base-200/50 p-4">
            <div className="form-control">
              <label htmlFor="field-2" className="label">
                <span className=" text-xs uppercase font-bold opacity-70 flex items-center gap-2">
                  <i className="fa-solid fa-calendar-day" />
                  {t("compose.startTime")}
                </span>
              </label>
              <input
                autoComplete="off"
                id="field-2"
                type="datetime-local"
                className="input  w-full"
                value={scheduleAt}
                min={minDateTime()}
                onChange={(event) => setScheduleAt(event.target.value)}
              />
            </div>
            <div className="form-control">
              <label htmlFor="field" className="label">
                <span className=" text-xs uppercase font-bold opacity-70 flex items-center gap-2">
                  <i className="fa-solid fa-repeat" />
                  {t("compose.recurrence")}
                </span>
              </label>
              <select
                id="field"
                className="select  w-full"
                value={recurrence}
                disabled={recurringCampaignTarget}
                onChange={(event) => setRecurrence(event.target.value)}
              >
                <option value="">{t("recurrence.none")}</option>
                <option value="daily">{t("recurrence.daily")}</option>
                <option value="weekly">{t("recurrence.weekly")}</option>
                <option value="monthly">{t("recurrence.monthly")}</option>
                <option value="yearly">{t("recurrence.yearly")}</option>
              </select>
              {recurringCampaignTarget && (
                <div className="label">
                  <span className="text-sm text-warning flex items-center gap-1">
                    <i className="fa-solid fa-circle-info" />
                    {t("compose.recurrenceLimited")}
                  </span>
                </div>
              )}
              {recurrence && (
                <div className="label">
                  <span className="text-sm text-info flex items-center gap-1">
                    <i className="fa-solid fa-circle-info" />
                    {t("compose.recurrenceNextRun")}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="divider my-0" />

        {/* The label is also the accessible name, and while `loading` the
            visible content is a bare spinner — so without `aria-label` the
            submit button announces itself as nothing at all for the whole time
            the send is in flight, which is exactly when somebody wants to know
            what it is doing. `aria-busy` says why. */}
        <button
          type="submit"
          className="btn btn-primary w-full shadow-lg h-12 text-lg gap-2 hover-lift"
          disabled={loading || !isValid}
          aria-busy={loading}
          aria-label={sendLabel}
        >
          {!loading ? (
            <span className="flex items-center gap-2">
              <span>{sendLabel}</span>
              <i className="fa-solid fa-paper-plane" />
            </span>
          ) : (
            <span className="loading loading-spinner" />
          )}
        </button>
      </div>
    </div>
  );
}
