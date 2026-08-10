import { Calendar as FullCalendar } from "fullcalendar";
import dayGridPlugin from "fullcalendar/daygrid";
import interactionPlugin from "fullcalendar/interaction";
import listPlugin from "fullcalendar/list";
import arLocale from "fullcalendar/locales/ar";
import breezyThemePlugin from "fullcalendar/themes/breezy";
import timeGridPlugin from "fullcalendar/timegrid";
import "fullcalendar/skeleton.css";
import "fullcalendar/themes/breezy/theme.css";
import "fullcalendar/themes/breezy/palettes/emerald.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../components/DashboardLayout.jsx";
import ModalBackdrop from "../components/ModalBackdrop.jsx";
import { apiJson } from "../lib/api.js";
import {
  formatCount,
  formatDayHeading,
  formatTime,
  toDayKey,
} from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";

/** A channel is not a group, and neither is a status update. */
const CHAT_KIND_ICONS = {
  person: "fa-user",
  group: "fa-users",
  channel: "fa-bullhorn",
  status: "fa-circle-notch",
  unknown: "fa-comment",
};

const STATUS_META = {
  scheduled: { badge: "badge-primary", icon: "fa-clock" },
  pending: { badge: "badge-info", icon: "fa-hourglass-half" },
  processing: { badge: "badge-warning", icon: "fa-spinner" },
  completed: { badge: "badge-success", icon: "fa-circle-check" },
  failed: { badge: "badge-error", icon: "fa-circle-xmark" },
  cancelled: { badge: "badge-neutral", icon: "fa-ban" },
};

/**
 * FullCalendar ships its own translated locale bundles, including the RTL flag
 * and the Saturday-first week Arabic calendars use. Only the two the app ships
 * are imported — the `locales-all` bundle is far larger than this whole page.
 * English is FullCalendar's built-in default, so it needs no import.
 */
const CALENDAR_LOCALES = { ar: arLocale };

// Date parsing and formatting live in ../lib/date.js so a missing or
// malformed value renders an em dash everywhere instead of "Invalid Date".
const dateKey = toDayKey;

// The calendar renders roughly a year forward and six months back; requesting
// exactly that avoids pulling the entire scheduling history into the browser.
function eventWindowQuery() {
  const now = Date.now();
  return new URLSearchParams({
    start: new Date(now - 183 * 86_400_000).toISOString(),
    end: new Date(now + 366 * 86_400_000).toISOString(),
  }).toString();
}

/**
 * Who the event is addressed to, in words.
 *
 * The server sends a resolved name or nothing at all — never a JID, a
 * newsletter id or a Telegram chat id, none of which an operator can place.
 * What it does send is the kind of chat, so an unnamed one reads as "Channel"
 * rather than as eighteen digits.
 *
 * @param {object} props an event's `extendedProps`
 * @param {(key: string, values?: object) => string} t
 */
function eventRecipient(props, t) {
  return props.recipient || t(`chatKind.${props.chatKind || "unknown"}`);
}

function calendarEvent(event, t) {
  const props = event.extendedProps || {};
  const status = props.status || "scheduled";
  return {
    id: event.id,
    // Built here rather than on the server: it is user-facing copy, and the
    // catalogue is on this side.
    title: t("calendar.eventTitle", {
      type: t(`messageType.${props.messageType || "text"}`, {
        defaultValue: props.messageType || "text",
      }),
      recipient: eventRecipient(props, t),
    }),
    start: event.start,
    end: event.end,
    allDay: event.allDay || false,
    extendedProps: props,
    className: `scheduler-event scheduler-event--${status}`,
  };
}

function CalendarStat({ icon, label, value, tone = "text-primary" }) {
  return (
    <div className="rounded-2xl border border-base-200 bg-base-100 p-3 shadow-sm sm:p-4">
      <div className="flex items-center gap-2 sm:gap-3">
        <span
          className={`flex size-8 shrink-0 items-center justify-center rounded-lg bg-base-200 sm:size-10 sm:rounded-xl ${tone}`}
        >
          <i className={`fa-solid ${icon}`} />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-base-content/55">
            {label}
          </p>
          <p className="truncate text-xl font-bold">{value}</p>
        </div>
      </div>
    </div>
  );
}

export default function Calendar() {
  const { t, locale } = useTranslation();
  const calendarElement = useRef(null);
  const calendarInstance = useRef(null);
  const modal = useRef(null);
  const eventsRef = useRef([]);
  const [events, setEvents] = useState([]);
  const [activeStatus, setActiveStatus] = useState("all");
  const [activePlatform, setActivePlatform] = useState("all");
  const [selectedDate, setSelectedDate] = useState(null);
  const [dayEvents, setDayEvents] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [calendarReady, setCalendarReady] = useState(false);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // The server bounds this query by range; asking for the window the
      // calendar can actually display keeps the payload proportional.
      const data = await apiJson(`/calendar/events?${eventWindowQuery()}`);
      const nextEvents = Array.isArray(data) ? data : [];
      eventsRef.current = nextEvents;
      setEvents(nextEvents);
    } catch (loadError) {
      setError(loadError.message || t("calendar.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = "/css/fullcalendar-theme.css";
    stylesheet.dataset.waCalendarTheme = "true";
    document.head.appendChild(stylesheet);

    if (!calendarElement.current) return undefined;

    const openDay = (date) => {
      const key = dateKey(date);
      setSelectedDate(date);
      setDayEvents(
        eventsRef.current
          .filter((event) => dateKey(event.start) === key)
          .sort((a, b) => new Date(a.start) - new Date(b.start)),
      );
      modal.current?.showModal();
    };

    let themeObserver = null;

    try {
      const calendar = new FullCalendar(calendarElement.current, {
        plugins: [
          breezyThemePlugin,
          dayGridPlugin,
          timeGridPlugin,
          listPlugin,
          interactionPlugin,
        ],
        initialView: "dayGridMonth",
        headerToolbar: {
          left: "prev,next today",
          center: "title",
          right: "dayGridMonth,timeGridWeek,listWeek",
        },
        // The toolbar labels are the app's own copy, not FullCalendar's, so
        // they come from the catalogue; everything else the locale bundle
        // provides (month and weekday names, the RTL flag, the first day of the
        // week) is left to FullCalendar.
        buttons: {
          today: { text: t("calendar.today") },
          dayGridMonth: { text: t("calendar.month") },
          timeGridWeek: { text: t("calendar.week") },
          listWeek: { text: t("calendar.agenda") },
        },
        locale: CALENDAR_LOCALES[locale],
        colorScheme:
          document.documentElement.dataset.theme === "night" ? "dark" : "light",
        events: [],
        height: "auto",
        fixedWeekCount: false,
        dayMaxEvents: 3,
        navLinks: true,
        nowIndicator: true,
        tableHeaderSticky: true,
        eventDisplay: "block",
        displayEventTime: true,
        headerToolbarClass: "scheduler-toolbar",
        toolbarSectionClass: "scheduler-toolbar__section",
        toolbarTitleClass: "scheduler-toolbar__title",
        buttonGroupClass: "scheduler-toolbar__group",
        buttonClass: ({ name }) =>
          `scheduler-toolbar__button scheduler-toolbar__button--${name}`,
        dayHeaderClass: "scheduler-day-header",
        dayHeaderInnerClass: "scheduler-day-header__inner",
        dayCellClass: ({ isOther, isToday }) =>
          [
            "scheduler-day-cell",
            isToday ? "scheduler-day-cell--today" : "",
            isOther ? "scheduler-day-cell--other" : "",
          ]
            .filter(Boolean)
            .join(" "),
        dayCellInnerClass: "scheduler-day-cell__inner",
        dayCellTopClass: "scheduler-day-cell__top",
        eventInnerClass: "scheduler-event__inner",
        eventTimeClass: "scheduler-event__time",
        eventTitleClass: "scheduler-event__title",
        moreLinkClass: "scheduler-more-link",
        popoverClass: "scheduler-popover",
        listDaysClass: "scheduler-list",
        listDayHeaderClass: "scheduler-list__day",
        nowIndicatorLineClass: "scheduler-now-indicator",
        eventTimeFormat: {
          hour: "2-digit",
          minute: "2-digit",
          meridiem: "short",
        },
        eventClick(info) {
          openDay(info.event.start);
        },
        dateClick(info) {
          openDay(info.date);
        },
        eventDidMount(info) {
          const recipient = eventRecipient(info.event.extendedProps, t);
          info.el.setAttribute(
            "aria-label",
            t("calendar.eventLabel", {
              time: formatTime(info.event.start),
              recipient,
            }),
          );
        },
      });

      calendar.render();
      calendarInstance.current = calendar;
      themeObserver = new MutationObserver(() => {
        calendar.setOption(
          "colorScheme",
          document.documentElement.dataset.theme === "night" ? "dark" : "light",
        );
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });
      setCalendarReady(true);
    } catch (loadError) {
      setError(loadError.message || t("calendar.initFailed"));
    }

    return () => {
      themeObserver?.disconnect();
      calendarInstance.current?.destroy();
      calendarInstance.current = null;
      stylesheet.remove();
    };
    // Re-created on a language switch: FullCalendar's locale drives its
    // direction and first-day-of-week, and those are cheaper to get right by
    // rebuilding the instance than by patching options one at a time.
  }, [t, locale]);

  const filteredEvents = useMemo(
    () =>
      events.filter((event) => {
        const props = event.extendedProps || {};
        if (activeStatus !== "all" && props.status !== activeStatus)
          return false;
        if (activePlatform !== "all" && props.platform !== activePlatform)
          return false;
        return true;
      }),
    [activeStatus, activePlatform, events],
  );

  useEffect(() => {
    if (!calendarReady || !calendarInstance.current) return;
    calendarInstance.current.batchRendering(() => {
      calendarInstance.current.removeAllEvents();
      calendarInstance.current.addEventSource(
        filteredEvents.map((event) => calendarEvent(event, t)),
      );
    });
  }, [calendarReady, filteredEvents, t]);

  const presentStatuses = useMemo(
    () =>
      Object.keys(STATUS_META).filter((status) =>
        events.some((event) => event.extendedProps?.status === status),
      ),
    [events],
  );

  const now = new Date();
  const monthCount = events.filter((event) => {
    const start = new Date(event.start);
    return (
      start.getMonth() === now.getMonth() &&
      start.getFullYear() === now.getFullYear()
    );
  }).length;
  const upcoming = events
    .filter(
      (event) =>
        new Date(event.start) >= now &&
        !["completed", "failed", "cancelled"].includes(
          event.extendedProps?.status,
        ),
    )
    .sort((a, b) => new Date(a.start) - new Date(b.start));
  const failedCount = events.filter(
    (event) => event.extendedProps?.status === "failed",
  ).length;

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight sm:text-3xl">
              <i className="fa-solid fa-calendar-days text-primary" />
              {t("calendar.title")}
            </h1>
            <p className="mt-1 text-base-content/60">
              {t("calendar.subtitle")}
            </p>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <button
              type="button"
              className="btn btn-ghost flex-1 gap-2 sm:flex-none"
              onClick={loadEvents}
              disabled={loading}
            >
              <i
                className={`fa-solid fa-arrows-rotate ${loading ? "fa-spin" : ""}`}
              />
              {t("common.refresh")}
            </button>
            <Link
              to="/compose"
              className="btn btn-primary flex-1 gap-2 sm:flex-none"
            >
              <i className="fa-solid fa-plus" />
              {t("scheduled.scheduleNew")}
            </Link>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <CalendarStat
            icon="fa-layer-group"
            label={t("calendar.allMessages")}
            value={formatCount(events.length)}
          />
          <CalendarStat
            icon="fa-calendar-check"
            label={t("calendar.thisMonth")}
            value={formatCount(monthCount)}
            tone="text-info"
          />
          <CalendarStat
            icon="fa-forward"
            label={t("calendar.nextDelivery")}
            value={
              upcoming[0] ? formatTime(upcoming[0].start) : t("common.none")
            }
            tone="text-success"
          />
          <CalendarStat
            icon="fa-triangle-exclamation"
            label={t("jobStatus.failed")}
            value={formatCount(failedCount)}
            tone={failedCount ? "text-error" : "text-base-content/45"}
          />
        </section>

        {error && (
          <div className="alert alert-error">
            <i className="fa-solid fa-circle-xmark" />
            <span className="flex-1">{error}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={loadEvents}
            >
              {t("common.retry")}
            </button>
          </div>
        )}

        <section className="overflow-hidden rounded-2xl border border-base-200 bg-base-100 shadow-xl">
          <div className="flex flex-col gap-3 border-b border-base-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div>
              <h2 className="font-semibold">{t("calendar.timeline")}</h2>
              <p className="text-xs text-base-content/50">
                {t("calendar.timelineHint")}
              </p>
            </div>
            <div className="flex max-w-full gap-2 overflow-x-auto pb-1 sm:pb-0">
              <button
                type="button"
                className={`btn btn-sm whitespace-nowrap ${activeStatus === "all" ? "btn-primary" : "btn-ghost"}`}
                onClick={() => setActiveStatus("all")}
              >
                {t("common.all")}
                <span className="badge badge-sm">
                  {formatCount(events.length)}
                </span>
              </button>
              {presentStatuses.map((status) => {
                const meta = STATUS_META[status];
                const count = events.filter(
                  (event) => event.extendedProps?.status === status,
                ).length;
                return (
                  <button
                    type="button"
                    key={status}
                    className={`btn btn-sm whitespace-nowrap ${activeStatus === status ? "btn-primary" : "btn-ghost"}`}
                    onClick={() => setActiveStatus(status)}
                  >
                    <i className={`fa-solid ${meta.icon}`} />
                    {t(`jobStatus.${status}`, { defaultValue: status })}
                    <span className="badge badge-sm">{formatCount(count)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 border-b border-base-200 px-4 py-3 sm:px-6">
            {[
              {
                key: "all",
                label: t("calendar.allPlatforms"),
                icon: "fa-layer-group",
              },
              {
                key: "whatsapp",
                label: "WhatsApp",
                icon: "fa-whatsapp",
                brand: true,
              },
              {
                key: "telegram",
                label: "Telegram",
                icon: "fa-telegram",
                brand: true,
              },
            ].map((entry) => (
              <button
                type="button"
                key={entry.key}
                className={`btn btn-xs whitespace-nowrap gap-1.5 ${activePlatform === entry.key ? "btn-primary" : "btn-ghost"}`}
                onClick={() => setActivePlatform(entry.key)}
              >
                <i
                  className={`${entry.brand ? "fa-brands" : "fa-solid"} ${entry.icon}`}
                />
                {entry.label}
              </button>
            ))}
          </div>

          <div className="relative p-3 sm:p-6">
            {loading && events.length === 0 && (
              <div className="absolute inset-0 z-10 flex min-h-96 items-center justify-center rounded-b-2xl bg-base-100/80 backdrop-blur-sm">
                <div className="flex items-center gap-3 text-base-content/60">
                  <span className="loading loading-spinner loading-md text-primary" />
                  {t("calendar.loading")}
                </div>
              </div>
            )}
            <div
              ref={calendarElement}
              className="scheduler-calendar min-h-[34rem] w-full"
            />
          </div>
        </section>

        <dialog ref={modal} className="modal modal-bottom sm:modal-middle">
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
                    {t("session.messageCount", { count: dayEvents.length })}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-circle btn-sm"
                  onClick={() => modal.current?.close()}
                  aria-label={t("calendar.closeDay")}
                >
                  <i className="fa-solid fa-xmark" />
                </button>
              </div>
            </div>

            <div className="max-h-[60vh] space-y-3 overflow-y-auto p-5 sm:p-6">
              {dayEvents.map((event) => {
                const props = event.extendedProps || {};
                const status = props.status || "scheduled";
                const meta = STATUS_META[status] || STATUS_META.scheduled;
                return (
                  <article
                    key={event.id}
                    className="group rounded-xl border border-base-200 bg-base-100 p-4 transition hover:border-primary/35 hover:shadow-md"
                  >
                    <div className="flex items-start gap-3">
                      <div className="relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <i
                          className={`fa-solid ${CHAT_KIND_ICONS[props.chatKind] || CHAT_KIND_ICONS.unknown}`}
                        />
                        <i
                          className={`fa-brands ${props.platform === "telegram" ? "fa-telegram text-info" : "fa-whatsapp text-success"} absolute -bottom-1 -end-1 flex size-4 items-center justify-center rounded-full bg-base-100 text-[10px] shadow`}
                          title={
                            props.platform === "telegram"
                              ? "Telegram"
                              : "WhatsApp"
                          }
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
                    </div>
                  </article>
                );
              })}

              {dayEvents.length === 0 && (
                <div className="py-10 text-center text-base-content/45">
                  <i className="fa-regular fa-calendar-xmark mb-3 text-4xl" />
                  <p className="font-medium">{t("calendar.dayEmpty")}</p>
                  <p className="mt-1 text-sm">{t("calendar.dayEmptyHint")}</p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-base-200 p-4 sm:px-6">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => modal.current?.close()}
              >
                {t("common.close")}
              </button>
              <Link
                to="/scheduled"
                className="btn btn-primary gap-2"
                onClick={() => modal.current?.close()}
              >
                <i className="fa-solid fa-list-check" />
                {t("calendar.manageSchedules")}
              </Link>
            </div>
          </div>
          <ModalBackdrop modalRef={modal} label={t("calendar.closeDay")} />
        </dialog>
      </div>
    </DashboardLayout>
  );
}
