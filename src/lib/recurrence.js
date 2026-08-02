const RECURRENCES = new Set(["daily", "weekly", "monthly", "yearly"]);

export function normalizeRecurrence(recurrence) {
  if (!recurrence) return null;
  const normalized = String(recurrence).toLowerCase();
  if (!RECURRENCES.has(normalized)) {
    throw new Error(`Unsupported recurrence: ${recurrence}`);
  }
  return normalized;
}

function daysInUtcMonth(year, month) {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

function addInterval(value, recurrence, intervals = 1) {
  const next = new Date(value);
  switch (recurrence) {
    case "daily":
      next.setUTCDate(next.getUTCDate() + intervals);
      break;
    case "weekly":
      next.setUTCDate(next.getUTCDate() + 7 * intervals);
      break;
    case "monthly": {
      const day = next.getUTCDate();
      next.setUTCDate(1);
      next.setUTCMonth(next.getUTCMonth() + intervals);
      next.setUTCDate(
        Math.min(
          day,
          daysInUtcMonth(next.getUTCFullYear(), next.getUTCMonth()),
        ),
      );
      break;
    }
    case "yearly": {
      const month = next.getUTCMonth();
      const day = next.getUTCDate();
      next.setUTCDate(1);
      next.setUTCFullYear(next.getUTCFullYear() + intervals);
      next.setUTCMonth(month);
      next.setUTCDate(
        Math.min(day, daysInUtcMonth(next.getUTCFullYear(), month)),
      );
      break;
    }
    default:
      throw new Error(`Unsupported recurrence: ${recurrence}`);
  }
  return next;
}

/**
 * Return the first recurrence strictly after `now`. Advancing past missed
 * occurrences avoids a burst of overdue sends after worker downtime.
 */
export function getNextOccurrence(recurrence, from, now = new Date()) {
  const normalized = normalizeRecurrence(recurrence);
  if (!normalized) return null;

  const base = new Date(from || now);
  const current = new Date(now);
  if (Number.isNaN(base.getTime()) || Number.isNaN(current.getTime())) {
    throw new Error("Invalid recurrence date");
  }

  let intervals = 1;
  let next = addInterval(base, normalized, intervals);
  while (next <= current) {
    intervals++;
    next = addInterval(base, normalized, intervals);
  }
  return next;
}

/**
 * Expand a recurrence into concrete dates inside a bounded range. The original
 * series anchor is deliberately reused for every calculation so a monthly
 * schedule created on the 31st does not permanently drift to the 28th after
 * February.
 */
export function getOccurrencesInRange(
  recurrence,
  anchor,
  { start = new Date(), end, limit = 400, includeAnchor = true } = {},
) {
  const normalized = normalizeRecurrence(recurrence);
  if (!normalized) return [];

  const anchorDate = new Date(anchor);
  const startDate = new Date(start);
  const endDate = end ? new Date(end) : null;
  const safeLimit = Math.max(0, Math.min(Number(limit) || 0, 1000));
  if (
    Number.isNaN(anchorDate.getTime()) ||
    Number.isNaN(startDate.getTime()) ||
    (endDate && Number.isNaN(endDate.getTime()))
  ) {
    throw new Error("Invalid recurrence date");
  }
  if (safeLimit === 0 || (endDate && startDate > endDate)) return [];

  const occurrences = [];
  let occurrence =
    includeAnchor && anchorDate >= startDate
      ? anchorDate
      : getNextOccurrence(normalized, anchorDate, startDate);

  while (
    occurrence &&
    occurrences.length < safeLimit &&
    (!endDate || occurrence <= endDate)
  ) {
    occurrences.push(occurrence);
    occurrence = getNextOccurrence(normalized, anchorDate, occurrence);
  }

  return occurrences;
}
