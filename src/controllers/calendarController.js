/**
 * Calendar Controller
 *
 * Handles calendar visualization HTTP requests
 */

import { createLogger } from "../lib/logger.js";
import { sendError } from "../lib/responseHelpers.js";
import * as calendarService from "../services/calendar.js";

const logger = createLogger("calendar-controller");

/**
 * GET /calendar - Calendar view
 */
export function showCalendar(req, res) {
  res.json({ success: true, data: { user: req.user } });
}

/**
 * GET /calendar/events - JSON events for calendar
 */
export async function getEvents(_req, res) {
  try {
    const events = await calendarService.getCalendarEvents();
    // Return raw array for FullCalendar compatibility
    res.json(events);
  } catch (error) {
    logger.error({ err: error }, "Error fetching calendar events");
    return sendError(
      res,
      error.message || "Failed to fetch calendar events",
      500,
    );
  }
}

export default {
  showCalendar,
  getEvents,
};
