import { Link } from "react-router-dom";
import {
  CHAT_KIND_ICONS,
  eventRecipient,
  STATUS_META,
} from "../../lib/calendarEvents.js";
import { formatDayHeading, formatTime } from "../../lib/date.js";
import { useTranslation } from "../../lib/i18n.jsx";
import { CLICKABLE_ROW_CLASS, rowClickProps } from "../DetailsModal.jsx";
import ModalBackdrop from "../ModalBackdrop.jsx";

/**
 * "What is going out today", as a list of cards.
 *
 * Split out of `Calendar.jsx` when the cards became clickable: the page's job
 * is loading events, filtering them and owning the FullCalendar instance, and
 * this is a rendering of one day that happens to be shown in a dialog. Neither
 * half needs to know how the other works — this one is handed a day and a
 * callback, and reports which event was picked.
 *
 * The card is deliberately shaped like a table row elsewhere in the app: the
 * whole thing is clickable, `rowClickProps` keeps the controls inside it
 * working, and everything a summary cannot show is one click away in the
 * shared details dialog rather than one page away.
 *
 * @param {object} props
 * @param {import("react").RefObject<HTMLDialogElement>} props.modalRef
 * @param {Date|string|null} props.selectedDate
 * @param {object[]} props.events the day's events, already sorted by time
 * @param {(props: object) => void} props.onOpenEvent given `extendedProps`
 */
export default function CalendarDayDialog({
  modalRef,
  selectedDate,
  events,
  onOpenEvent,
}) {
  const { t } = useTranslation();
  const close = () => modalRef.current?.close();

  return (
    <dialog ref={modalRef} className="modal modal-bottom sm:modal-middle">
      <div className="modal-box max-w-2xl overflow-hidden p-0">
        <div className="border-b border-base-200 bg-base-200/50 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-primary">
                {t("calendar.dailySchedule")}
              </p>
              <h3 className="text-xl font-bold">
                {formatDayHeading(selectedDate)}
              </h3>
              <p className="mt-1 text-sm text-base-content/55">
                {t("session.messageCount", { count: events.length })}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-circle btn-sm"
              onClick={close}
              aria-label={t("calendar.closeDay")}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        </div>

        <div className="max-h-[60vh] space-y-3 overflow-y-auto p-5 sm:p-6">
          {events.map((event) => {
            const props = event.extendedProps || {};
            const status = props.status || "scheduled";
            const meta = STATUS_META[status] || STATUS_META.scheduled;
            const telegram = props.platform === "telegram";
            return (
              <article
                key={event.id}
                // Clickable, like every table row in the app: the card is a
                // summary, and everything else about the message — its id, its
                // full text, its errors, and the verbs it accepts — is one
                // click away rather than one page away.
                //
                // It carries no `role="button"`, which is the app's pattern
                // rather than an oversight: `rowClickProps` gives the tab stop
                // and the Enter/Space handling, and every other clickable row
                // is a `<tr>` that cannot claim an interactive role without
                // leaving its table. The card is therefore focusable and
                // operable but announced as prose — a real shortcoming, shared
                // with every table in the app, and not one to fix in one
                // component by introducing a second pattern beside the first.
                className={`group rounded-xl border border-base-200 bg-base-100 p-4 transition hover:border-primary/35 hover:shadow-md ${CLICKABLE_ROW_CLASS}`}
                aria-label={t("calendar.openMessage", {
                  recipient: eventRecipient(props, t),
                })}
                {...rowClickProps(() => onOpenEvent(props))}
              >
                <div className="flex items-start gap-3">
                  <div className="relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <i
                      className={`fa-solid ${CHAT_KIND_ICONS[props.chatKind] || CHAT_KIND_ICONS.unknown}`}
                    />
                    <i
                      className={`fa-brands ${telegram ? "fa-telegram text-info" : "fa-whatsapp text-success"} absolute -bottom-1 -end-1 flex size-4 items-center justify-center rounded-full bg-base-100 text-[10px] shadow`}
                      title={telegram ? "Telegram" : "WhatsApp"}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="min-w-0 flex-1 truncate font-semibold">
                        {eventRecipient(props, t)}
                      </h4>
                      <span className={`badge badge-sm ${meta.badge}`}>
                        {t(`jobStatus.${status}`, { defaultValue: status })}
                      </span>
                      {props.recurrence && (
                        <span className="badge badge-primary badge-sm gap-1 capitalize">
                          <i className="fa-solid fa-repeat" />
                          {t(`recurrence.${props.recurrence}`, {
                            defaultValue: props.recurrence,
                          })}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-base-content/55">
                      <span>
                        <i className="fa-regular fa-clock me-1" />
                        {formatTime(event.start)}
                      </span>
                      <span>
                        <i className="fa-regular fa-message me-1" />
                        {t(`messageType.${props.messageType || "text"}`, {
                          defaultValue: props.messageType || "text",
                        })}
                      </span>
                      <span>
                        {t(`chatKind.${props.chatKind || "unknown"}`)}
                      </span>
                      {props.projected && (
                        <span>{t("calendar.recurringOccurrence")}</span>
                      )}
                    </div>
                    {props.messageText && (
                      <p className="mt-3 line-clamp-2 rounded-lg bg-base-200/60 p-3 text-sm text-base-content/70">
                        {props.messageText}
                      </p>
                    )}
                  </div>
                  {/* The affordance, stated rather than implied. A hover border
                      says "clickable" only to a mouse, and this dialog is
                      opened on a phone as often as not. */}
                  <i
                    className="fa-solid fa-chevron-left mt-3 shrink-0 text-xs text-base-content/30 transition group-hover:text-primary rtl:rotate-180"
                    aria-hidden="true"
                  />
                </div>
              </article>
            );
          })}

          {events.length === 0 && (
            <div className="py-10 text-center text-base-content/45">
              <i className="fa-regular fa-calendar-xmark mb-3 text-4xl" />
              <p className="font-medium">{t("calendar.dayEmpty")}</p>
              <p className="mt-1 text-sm">{t("calendar.dayEmptyHint")}</p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-base-200 p-4 sm:px-6">
          <button type="button" className="btn btn-ghost" onClick={close}>
            {t("common.close")}
          </button>
          <Link
            to="/scheduled"
            className="btn btn-primary gap-2"
            onClick={close}
          >
            <i className="fa-solid fa-list-check" />
            {t("calendar.manageSchedules")}
          </Link>
        </div>
      </div>
      <ModalBackdrop modalRef={modalRef} label={t("calendar.closeDay")} />
    </dialog>
  );
}
