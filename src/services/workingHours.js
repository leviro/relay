/**
 * Working Hours Service
 * Handles time-slot validation and delay calculation for campaigns
 */

import { createLogger } from "../lib/logger.js";
import { getSettings } from "../models/Settings.js";

const logger = createLogger("working-hours");

/**
 * Parse "HH:MM" into { hour, minute }
 */
function _parseTime(hour, minute) {
  return { hour: parseInt(hour, 10), minute: parseInt(minute, 10) };
}

/**
 * Get total minutes from midnight for a Date object
 */
function minutesFromMidnight(date) {
  return date.getHours() * 60 + date.getMinutes();
}

/**
 * Check if a given Date is within working hours
 * @param {Date}   date     - The timestamp to check
 * @param {Object} settings - Working hours settings from DB
 * @returns {boolean}
 */
export function isWithinWorkingHours(date, settings) {
  if (!settings?.workingHours?.enabled) return true; // No restriction if disabled

  const wh = settings.workingHours;
  const dayOfWeek = date.getDay(); // 0=Sun ... 6=Sat

  // Check if today is a working day
  if (!wh.workingDays.includes(dayOfWeek)) return false;

  const currentMins = minutesFromMidnight(date);
  const startMins = wh.startHour * 60 + wh.startMinute;
  const endMins = wh.endHour * 60 + wh.endMinute;

  return currentMins >= startMins && currentMins < endMins;
}

/**
 * Get the next available moment within working hours, from a given timestamp
 * @param {Date}   fromDate - Starting timestamp
 * @param {Object} settings - Working hours settings
 * @returns {Date} - Next valid send time
 */
export function nextAvailableSlot(fromDate, settings) {
  if (!settings?.workingHours?.enabled) return fromDate;

  const wh = settings.workingHours;
  const startMins = wh.startHour * 60 + wh.startMinute;
  const endMins = wh.endHour * 60 + wh.endMinute;

  const candidate = new Date(fromDate);

  for (let dayOffset = 0; dayOffset < 14; dayOffset++) {
    // Search up to 2 weeks ahead
    const currentMins = minutesFromMidnight(candidate);
    const dayOfWeek = candidate.getDay();

    if (wh.workingDays.includes(dayOfWeek)) {
      if (currentMins >= startMins && currentMins < endMins) {
        // Already within working hours — use as-is
        return candidate;
      }
      if (currentMins < startMins) {
        // Earlier in the day — move to working hours start
        candidate.setHours(wh.startHour, wh.startMinute, 0, 0);
        return candidate;
      }
    }

    // Move to next day's working hours start
    candidate.setDate(candidate.getDate() + 1);
    candidate.setHours(wh.startHour, wh.startMinute, 0, 0);
  }

  logger.warn(
    "Could not find a working hours slot within 14 days, using original time",
  );
  return fromDate;
}

/**
 * Check if a timestamp is within working hours (loads settings from DB)
 */
export async function checkWorkingHours(timestamp) {
  const settings = await getSettings();
  const date = timestamp ? new Date(timestamp) : new Date();
  const within = isWithinWorkingHours(date, settings);
  const next = within ? null : nextAvailableSlot(date, settings);
  return {
    within,
    nextSlot: next,
    settings: settings.workingHours,
  };
}

/**
 * Generate cumulative delays for N campaign recipients
 * Uses random delay within [minMs, maxMs] per recipient,
 * and adjusts each slot to land within working hours.
 *
 * @param {number} count       - Number of recipients
 * @param {number} minMs       - Minimum delay between messages (ms)
 * @param {number} maxMs       - Maximum delay between messages (ms)
 * @param {Date}   startTime   - When the first message fires
 * @param {Object} settings    - Working hours settings
 * @returns {number[]}         - Array of delay-from-now values in ms (one per recipient)
 */
export function buildCampaignDelays(count, minMs, maxMs, startTime, settings) {
  const now = Date.now();
  const delays = [];
  let currentTime =
    startTime instanceof Date ? startTime : new Date(startTime || now);

  // Adjust start time to working hours if needed
  currentTime = nextAvailableSlot(currentTime, settings);

  for (let i = 0; i < count; i++) {
    // Calculate ms from now for this slot
    const delayFromNow = Math.max(0, currentTime.getTime() - now);
    delays.push(delayFromNow);

    // Advance for next recipient: random delay within range
    const randomDelay = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
    const nextTime = new Date(currentTime.getTime() + randomDelay);

    // Push to next working hours slot if needed
    currentTime = nextAvailableSlot(nextTime, settings);
  }

  return delays;
}
