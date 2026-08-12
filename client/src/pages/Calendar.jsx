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

import CalendarDayDialog from "../components/calendar/DayDialog.jsx";
import DashboardLayout from "../components/DashboardLayout.jsx";
import { JobDetailActions, useJobActions } from "../components/JobActions.jsx";
import JobDetails from "../components/JobDetails.jsx";
import { apiJson } from "../lib/api.js";
import {
  eventJobId,
  eventRecipient,
  STATUS_META,
} from "../lib/calendarEvents.js";
import { formatCount, formatTime, toDayKey } from "../lib/date.js";
import { useTranslation } from "../lib/i18n.jsx";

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
  const detailsModal = useRef(null);
  const eventsRef = useRef([]);
  const [events, setEvents] = useState([]);
  const [activeStatus, setActiveStatus] = useState("all");
  const [activePlatform, setActivePlatform] = useState("all");
  const [selectedDate, setSelectedDate] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [calendarReady, setCalendarReady] = useState(false);
  /**
   * The full job behind each card, once something has asked for it.
   *
   * A calendar event is a summary — enough to draw a dot and a line of text —
   * so a card cannot offer the message's verbs from what it already holds: it
   * does not know whether the edit window has closed, or whether there is a
   * recall to offer. Keyed by job id and fetched on first use, because most
   * days are opened to be looked at rather than acted on.
   */
  const [jobs, setJobs] = useState({});
  const [details, setDetails] = useState(null);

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
      // A cancelled or rescheduled job changes what the cached DTOs say about
      // themselves, and a deleted one no longer exists at all. Cheaper to drop
      // the cache than to reconcile it: the next card click re-reads.
      setJobs({});
    } catch (loadError) {
      setError(loadError.message || t("calendar.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const { handlers, dialogs } = useJobActions({
    reload: loadEvents,
    onError: setError,
  });

  /**
   * The job behind a card, from the cache or from the server.
   *
   * A projected recurring occurrence is not a row — its id is synthetic — so
   * everything addresses `sourceJobId`, which is the series' one real job.
   */
  const openJob = useCallback(
    async (props) => {
      const jobId = eventJobId(props);
      if (!jobId) return;
      const cached = jobs[jobId];
      if (cached) {
        setDetails(cached);
        detailsModal.current?.showModal();
        return;
      }
      try {
        const data = await apiJson(`/queue/${encodeURIComponent(jobId)}`);
        setJobs((current) => ({ ...current, [jobId]: data.job }));
        setDetails(data.job);
        detailsModal.current?.showModal();
      } catch (openError) {
        // Most often a series whose last occurrence has already been sent and
        // swept, so the projection outlived its source. Said out loud rather
        // than opening an empty dialog.
        setError(openError.message || t("calendar.jobUnavailable"));
      }
    },
    [jobs, t],
  );

  useEffect(() => {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = "/css/fullcalendar-theme.css";
    stylesheet.dataset.waCalendarTheme = "true";
    document.head.appendChild(stylesheet);

    if (!calendarElement.current) return undefined;

    // Only the date: the cards are derived from it and from `events`, so a
    // cancel or a reschedule made *inside* the open dialog is reflected there
    // as soon as the reload lands. Snapshotting the list here left the day
    // showing the state it had when it was opened.
    const openDay = (date) => {
      setSelectedDate(date);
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

  /**
   * The open day's cards — derived, not snapshotted.
   *
   * Cancelling a message from inside the dialog reloads `events`, and this
   * recomputes from it, so the card the operator just acted on shows its new
   * status without the dialog having to be closed and reopened.
   */
  const dayEvents = useMemo(() => {
    if (!selectedDate) return [];
    const key = dateKey(selectedDate);
    return events
      .filter((event) => dateKey(event.start) === key)
      .sort((a, b) => new Date(a.start) - new Date(b.start));
  }, [events, selectedDate]);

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

        <CalendarDayDialog
          modalRef={modal}
          selectedDate={selectedDate}
          events={dayEvents}
          onOpenEvent={openJob}
        />

        {/* The same dialog the Queue and the Scheduled page open, now with the
            message's verbs in its action row — a calendar card had no other
            way to reach them. */}
        <JobDetails
          modalRef={detailsModal}
          job={details}
          actions={
            details && (
              <JobDetailActions
                job={details}
                handlers={handlers(details)}
                onDone={() => detailsModal.current?.close()}
              />
            )
          }
        />
        {dialogs}
      </div>
    </DashboardLayout>
  );
}
