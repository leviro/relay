/**
 * Calendar Routes
 *
 * Visualize schedules
 */

import { Router } from "express";
import * as calendarController from "../controllers/calendarController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

// GET /calendar - Calendar view
router.get("/", requireAuth, calendarController.showCalendar);

// GET /calendar/events - JSON events for calendar
router.get("/events", requireAuth, calendarController.getEvents);

export default router;
