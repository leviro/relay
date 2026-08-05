/**
 * `{{variable}}` expansion for backup destination paths and file names.
 *
 * A backup that always writes to the same key overwrites yesterday's copy,
 * which is the one failure mode a backup must not have. So the destination is
 * configured as a template — `backups/{{YYYY}}/{{MM}}` and
 * `wa-{{YYYY}}-{{MM}}-{{DD}}_{{HH}}{{mm}}` — and rendered per run.
 *
 * The token set is deliberately small and literal: everything is derived from
 * one timestamp plus a couple of run facts, so the same template renders the
 * same way whether it runs in the API process, the worker, or a test.
 */

/**
 * Characters no path segment may contain: path separators (a name template
 * must not be able to write outside the folder it was configured for), the
 * characters Windows forbids in a file name, and anything below U+0020.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: excluding them is the point
const UNSAFE_NAME_CHARS = /[/\\:*?"<>|\u0000-\u001f]/g;

/**
 * @param {number} value
 * @param {number} [width]
 * @returns {string}
 */
function pad(value, width = 2) {
  return String(value).padStart(width, "0");
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/**
 * Every token a template may use, with a one-line description. Exported so the
 * UI can list them instead of hard-coding a second copy that drifts.
 *
 * @type {{token: string, description: string}[]}
 */
export const TEMPLATE_TOKENS = [
  { token: "YYYY", description: "Four-digit year, e.g. 2026" },
  { token: "YY", description: "Two-digit year, e.g. 26" },
  { token: "MM", description: "Month, 01–12" },
  { token: "DD", description: "Day of month, 01–31" },
  { token: "HH", description: "Hour, 00–23" },
  { token: "mm", description: "Minute, 00–59" },
  { token: "ss", description: "Second, 00–59" },
  { token: "date", description: "Shorthand for YYYY-MM-DD" },
  { token: "time", description: "Shorthand for HH-mm-ss" },
  { token: "datetime", description: "Shorthand for YYYY-MM-DD_HH-mm-ss" },
  { token: "timestamp", description: "Unix seconds" },
  { token: "monthName", description: "Month name, e.g. August" },
  { token: "weekday", description: "Day name, e.g. Tuesday" },
  { token: "name", description: "The backup destination's own name" },
  { token: "host", description: "The configured application host" },
];

/**
 * Build the substitution table for one point in time.
 *
 * @param {Date} at
 * @param {{name?: string, host?: string}} [context]
 * @returns {Record<string, string>}
 */
export function templateValues(at, context = {}) {
  const year = at.getFullYear();
  const month = pad(at.getMonth() + 1);
  const day = pad(at.getDate());
  const hour = pad(at.getHours());
  const minute = pad(at.getMinutes());
  const second = pad(at.getSeconds());

  return {
    YYYY: String(year),
    YY: pad(year % 100),
    MM: month,
    DD: day,
    HH: hour,
    mm: minute,
    ss: second,
    date: `${year}-${month}-${day}`,
    time: `${hour}-${minute}-${second}`,
    datetime: `${year}-${month}-${day}_${hour}-${minute}-${second}`,
    timestamp: String(Math.floor(at.getTime() / 1000)),
    monthName: MONTH_NAMES[at.getMonth()],
    weekday: DAY_NAMES[at.getDay()],
    name: context.name ?? "",
    host: context.host ?? "",
  };
}

/**
 * Expand `{{token}}` occurrences. Whitespace inside the braces is ignored, and
 * an unknown token is left exactly as written rather than silently deleted —
 * a typo should be visible in the resulting path, not turn into a blank
 * segment that quietly collides with the previous run's file.
 *
 * @param {string} template
 * @param {Date} [at]
 * @param {{name?: string, host?: string}} [context]
 * @returns {string}
 */
export function renderTemplate(template, at = new Date(), context = {}) {
  const values = templateValues(at, context);
  return String(template ?? "").replace(
    /\{\{\s*([A-Za-z]+)\s*\}\}/g,
    (match, token) => (Object.hasOwn(values, token) ? values[token] : match),
  );
}

/**
 * Render a template and make the result safe to use as one path segment or
 * file name: no separators, no traversal, no leading dot, no control
 * characters. A user-supplied name template must not be able to write outside
 * the folder it was configured for.
 *
 * @param {string} template
 * @param {Date} [at]
 * @param {{name?: string, host?: string}} [context]
 * @returns {string}
 */
export function renderFileName(template, at = new Date(), context = {}) {
  const rendered = renderTemplate(template, at, context)
    .replace(UNSAFE_NAME_CHARS, "-")
    .replace(/\s+/g, "-")
    // A leading dot hides the file on POSIX, and "."/".." are traversal.
    .replace(/^\.+/, "")
    .trim();
  return rendered || `backup-${Math.floor(at.getTime() / 1000)}`;
}

/**
 * Render a folder path and normalise it to `a/b/c`: forward slashes, no
 * leading or trailing separator, no empty or dot segments. Object stores take
 * a flat key with `/` as a convention, and Drive takes a folder chain — both
 * want the same normalised form.
 *
 * @param {string} template
 * @param {Date} [at]
 * @param {{name?: string, host?: string}} [context]
 * @returns {string} possibly empty, meaning "the destination root"
 */
export function renderFolderPath(template, at = new Date(), context = {}) {
  return renderTemplate(template, at, context)
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => segment.replace(UNSAFE_NAME_CHARS, "-").trim())
    .filter((segment) => segment && segment !== "." && segment !== "..")
    .join("/");
}

export default {
  TEMPLATE_TOKENS,
  templateValues,
  renderTemplate,
  renderFileName,
  renderFolderPath,
};
