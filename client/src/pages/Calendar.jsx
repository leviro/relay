import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import DashboardLayout from "../components/DashboardLayout.jsx";
import { api } from "../lib/api.js";

let fullCalendarPromise;

function loadFullCalendar() {
  if (window.FullCalendar) return Promise.resolve(window.FullCalendar);
  if (fullCalendarPromise) return fullCalendarPromise;

  fullCalendarPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src =
      "https://cdn.jsdelivr.net/npm/fullcalendar@6.1.10/index.global.min.js";
    script.onload = () => resolve(window.FullCalendar);
    script.onerror = reject;
    document.head.appendChild(script);
  });

  return fullCalendarPromise;
}

function formatTime(date) {
  if (!date) return "";
  return new Date(date).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDate(date) {
  if (!date) return "";
  return new Date(date).toLocaleDateString([], {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function statusClass(status) {
  return {
    completed: "badge-success",
    failed: "badge-error",
    scheduled: "badge-warning",
    pending: "badge-info",
    cancelled: "badge-neutral",
  }[status];
}

export default function Calendar() {
  const calendarElement = useRef(null);
  const modal = useRef(null);
  const allEvents = useRef([]);
  const [selectedDate, setSelectedDate] = useState(null);
  const [dayEvents, setDayEvents] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = "/css/fullcalendar-theme.css";
    document.head.appendChild(stylesheet);

    let calendar;
    let disposed = false;
    loadFullCalendar()
      .then((FullCalendar) => {
        if (disposed) return;
        calendar = new FullCalendar.Calendar(calendarElement.current, {
          initialView: "dayGridMonth",
          headerToolbar: {
            left: "prev,next today",
            center: "title",
            right: "dayGridMonth,timeGridWeek,timeGridDay",
          },
          buttonText: {
            today: "Today",
            month: "Month",
            week: "Week",
            day: "Day",
          },
          events(_info, successCallback, failureCallback) {
            api("/calendar/events")
              .then((response) => response.json())
              .then((data) => {
                if (!data.success)
                  throw new Error(data.error || "Failed to load events");
                const events = data.data || [];
                allEvents.current = events;
                const eventsByDate = {};
                events.forEach((event) => {
                  const date = event.start.split("T")[0];
                  if (!eventsByDate[date]) eventsByDate[date] = [];
                  eventsByDate[date].push(event);
                });
                successCallback(
                  Object.entries(eventsByDate).map(([date, eventsForDate]) => ({
                    id: `count-${date}`,
                    title: `${eventsForDate.length} scheduled`,
                    start: date,
                    allDay: true,
                    display: "block",
                    backgroundColor:
                      eventsForDate.length > 3 ? "#f59e0b" : "#10b981",
                    borderColor:
                      eventsForDate.length > 3 ? "#d97706" : "#059669",
                    extendedProps: {
                      count: eventsForDate.length,
                      events: eventsForDate,
                    },
                  })),
                );
              })
              .catch((loadError) => {
                setError(loadError.message || "Failed to load calendar events");
                failureCallback(loadError);
              });
          },
          themeSystem: "standard",
          height: "auto",
          aspectRatio: 1.5,
          eventClick(info) {
            setDayEvents(info.event.extendedProps.events || []);
            setSelectedDate(info.event.start);
            modal.current?.showModal();
          },
          dateClick(info) {
            const eventsForDate = allEvents.current.filter((event) =>
              event.start?.startsWith(info.dateStr),
            );
            if (eventsForDate.length > 0) {
              setDayEvents(eventsForDate);
              setSelectedDate(info.date);
              modal.current?.showModal();
            }
          },
        });
        calendar.render();
      })
      .catch(() =>
        setError(
          "Could not load the calendar library. Check your connection and reload.",
        ),
      );

    return () => {
      disposed = true;
      calendar?.destroy();
      stylesheet.remove();
    };
  }, []);

  return (
    <DashboardLayout>
      <div>
        <div className="flex flex-col sm:flex-row justify-between items-center gap-4 mb-6">
          <div>
            <h1 className="text-3xl font-bold flex items-center gap-3">
              <i className="fa-solid fa-calendar-days text-primary" />
              Schedule Calendar
            </h1>
            <p className="text-base-content/70 mt-1">
              Visualize your message schedule.
            </p>
          </div>
          <Link
            to="/compose"
            className="btn btn-primary gap-2 w-full sm:w-auto"
          >
            <i className="fa-solid fa-plus" />
            Schedule New
          </Link>
        </div>
        {error && (
          <div className="alert alert-error mb-6">
            <i className="fa-solid fa-circle-xmark" />
            <span>{error}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setError(null)}
            >
              <i className="fa-solid fa-xmark" />
            </button>
          </div>
        )}
        <div className="card bg-base-100 shadow-xl border border-base-200 animate-fade-in-up">
          <div className="card-body p-4 sm:p-6">
            <div
              ref={calendarElement}
              className="w-full min-h-[600px] sm:min-h-[800px]"
            />
          </div>
        </div>

        <dialog ref={modal} className="modal">
          <div className="modal-box max-w-2xl">
            <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
              <i className="fa-solid fa-calendar-day text-primary" />
              <span>{formatDate(selectedDate)}</span>
            </h3>
            <div className="mb-4 flex items-center gap-2">
              <span className="badge badge-primary badge-lg">
                {dayEvents.length} scheduled
              </span>
            </div>
            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-2">
              {dayEvents.map((event) => {
                const props = event.extendedProps || {};
                return (
                  <div
                    key={event.id}
                    className="card bg-base-200 shadow-sm hover:shadow-md transition-shadow"
                  >
                    <div className="card-body p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-2">
                            <i
                              className={`fa-solid ${props.isGroup ? "fa-users" : "fa-user"} text-primary`}
                            />
                            <span className="font-semibold truncate">
                              {props.recipient || "Unknown"}
                            </span>
                            <span
                              className={`badge badge-xs ${props.isGroup ? "badge-secondary" : "badge-ghost"}`}
                            >
                              {props.isGroup ? "Group" : "Contact"}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-sm text-base-content/70">
                            <span className="flex items-center gap-1">
                              <i className="fa-solid fa-clock" />
                              <span>{formatTime(event.start)}</span>
                            </span>
                            <span className="badge badge-outline badge-sm uppercase">
                              {props.messageType}
                            </span>
                            <span
                              className={`badge badge-sm ${statusClass(props.status) || ""}`}
                            >
                              {props.status}
                            </span>
                          </div>
                          {props.messageText && (
                            <p className="text-sm text-base-content/60 mt-2 line-clamp-2">
                              {props.messageText}
                            </p>
                          )}
                        </div>
                        <Link
                          to="/scheduled"
                          className="btn btn-sm btn-primary gap-1 shrink-0"
                        >
                          <i className="fa-solid fa-eye" />
                          View
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
              {dayEvents.length === 0 && (
                <div className="text-center py-8 text-base-content/50">
                  <i className="fa-solid fa-calendar-xmark text-4xl mb-2" />
                  <p>No scheduled messages for this day.</p>
                </div>
              )}
            </div>
            <div className="modal-action">
              <form method="dialog">
                <button type="button" className="btn btn-ghost gap-2">
                  <i className="fa-solid fa-xmark" />
                  Close
                </button>
              </form>
            </div>
          </div>
          <form method="dialog" className="modal-backdrop">
            <button type="button">close</button>
          </form>
        </dialog>
      </div>
    </DashboardLayout>
  );
}
