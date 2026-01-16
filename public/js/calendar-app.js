/**
 * Calendar App Alpine.js Component
 * Manages calendar view for scheduled messages
 */
function calendarApp() {
  return {
    selectedDate: null,
    dayEvents: [],
    allEvents: [],

    initCalendar() {
      const calendarEl = document.getElementById("calendar");
      const self = this;

      const calendar = new FullCalendar.Calendar(calendarEl, {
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
        events: function (info, successCallback, failureCallback) {
          fetch("/calendar/events")
            .then((res) => res.json())
            .then((events) => {
              // Store all events for later lookup
              self.allEvents = events;

              // Group events by date and count them
              const eventsByDate = {};
              events.forEach((event) => {
                const date = event.start.split("T")[0];
                if (!eventsByDate[date]) {
                  eventsByDate[date] = [];
                }
                eventsByDate[date].push(event);
              });

              // Create count events for display
              const countEvents = Object.entries(eventsByDate).map(
                ([date, evts]) => ({
                  id: `count-${date}`,
                  title: `${evts.length} scheduled`,
                  start: date,
                  allDay: true,
                  display: "block",
                  backgroundColor: evts.length > 3 ? "#f59e0b" : "#10b981",
                  borderColor: evts.length > 3 ? "#d97706" : "#059669",
                  extendedProps: {
                    count: evts.length,
                    events: evts,
                  },
                })
              );

              successCallback(countEvents);
            })
            .catch(failureCallback);
        },
        themeSystem: "standard",
        height: "auto",
        aspectRatio: 1.5,
        eventClick: (info) => {
          // Show all events for that day
          const evts = info.event.extendedProps.events || [];
          this.dayEvents = evts;
          this.selectedDate = info.event.start;
          document.getElementById("day_modal").showModal();
        },
        dateClick: (info) => {
          // Find events for clicked date
          const dateStr = info.dateStr;
          const evts = this.allEvents.filter(
            (e) => e.start && e.start.startsWith(dateStr)
          );
          if (evts.length > 0) {
            this.dayEvents = evts;
            this.selectedDate = info.date;
            document.getElementById("day_modal").showModal();
          }
        },
      });
      calendar.render();
    },

    formatTime(dateStr) {
      if (!dateStr) return "";
      const date = new Date(dateStr);
      return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
    },

    formatDate(date) {
      if (!date) return "";
      return new Date(date).toLocaleDateString([], {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
      });
    },
  };
}
