/**
 * Client-side mirror of src/lib/pathTemplate.js.
 *
 * The backup form shows what a path and file name will actually render to as
 * the operator types them — the single most useful thing about a templated
 * path is seeing it resolved before you save it, and a preview that costs a
 * round trip per keystroke is not one. The server renders again at run time
 * and stays authoritative.
 */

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

// Kept identical to the server's copy: path separators, the characters
// Windows forbids in a file name, and anything below U+0020.
// biome-ignore lint/suspicious/noControlCharactersInRegex: excluding them is the point
const UNSAFE_NAME_CHARS = /[/\\:*?"<>|\u0000-\u001f]/g;

/**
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
 * @param {string} template
 * @param {Date} [at]
 * @param {{name?: string, host?: string}} [context]
 * @returns {string}
 */
export function renderFileName(template, at = new Date(), context = {}) {
  const rendered = renderTemplate(template, at, context)
    .replace(UNSAFE_NAME_CHARS, "-")
    .replace(/\s+/g, "-")
    .replace(/^\.+/, "")
    .trim();
  return rendered || `backup-${Math.floor(at.getTime() / 1000)}`;
}

/**
 * @param {string} template
 * @param {Date} [at]
 * @param {{name?: string, host?: string}} [context]
 * @returns {string}
 */
export function renderFolderPath(template, at = new Date(), context = {}) {
  return renderTemplate(template, at, context)
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => segment.replace(UNSAFE_NAME_CHARS, "-").trim())
    .filter((segment) => segment && segment !== "." && segment !== "..")
    .join("/");
}

/**
 * The full destination path a run would write to, for the form's preview.
 *
 * @param {string} pathTemplate
 * @param {string} nameTemplate
 * @param {{name?: string, host?: string}} [context]
 * @param {Date} [at]
 * @returns {string}
 */
export function previewDestination(
  pathTemplate,
  nameTemplate,
  context = {},
  at = new Date(),
) {
  const folder = renderFolderPath(pathTemplate, at, context);
  const file = renderFileName(nameTemplate, at, context);
  return folder ? `${folder}/${file}` : file;
}

export default {
  templateValues,
  renderTemplate,
  renderFileName,
  renderFolderPath,
  previewDestination,
};
