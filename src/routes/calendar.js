/**
 * Calendar Routes
 *
 * Visualize schedules
 */

import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import * as calendarController from "../controllers/calendarController.js";

const router = Router();

// GET /calendar - Calendar view
router.get("/", requireAuth, calendarController.showCalendar);

// GET /calendar/events - JSON events for calendar
router.get("/events", requireAuth, calendarController.getEvents);

export default router;
