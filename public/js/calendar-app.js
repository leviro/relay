/**
 * Calendar App Alpine.js Component
 * Manages calendar view for scheduled messages
 */
function calendarApp() {
  return {
    selectedEvent: null,

    initCalendar() {
      const calendarEl = document.getElementById("calendar");
      const calendar = new FullCalendar.Calendar(calendarEl, {
        initialView: "dayGridMonth",
        headerToolbar: {
          left: "prev,next today",
          center: "title",
          right: "dayGridMonth,timeGridWeek,timeGridDay",
        },
        events: "/calendar/events",
        themeSystem: "standard",
        height: "100%",
        eventClick: (info) => {
          this.selectedEvent = info.event;
          document.getElementById("event_modal").showModal();
        },
        eventDidMount: function (info) {
          info.el.title =
            info.event.title + " (" + info.event.extendedProps.status + ")";
        },
      });
      calendar.render();
    },
  };
}
