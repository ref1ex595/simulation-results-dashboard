// Number, unit and date formatting in one place. Everything goes through Intl, and a
// non-breaking space joins a number to its unit so "19.9 mm" never splits across lines.

export const NA = 'n/a'
const NBSP = ' '
const LOCALE = 'en-GB'   // the interface is English; dates read "15 Dec 2026, 14:20"

// Millimetres: one decimal, a second one only when the data has it. With one decimal a 15.04 mm
// failure read "15.0 mm, Fail" and its margin "0.0 mm"; the verdict must be explained by the number.
const oneDecimal = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 2 })
const signedOneDecimal = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 2, signDisplay: 'exceptZero' })
const upToThree = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 3, useGrouping: false })
const signedUpToThree = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 3, useGrouping: false, signDisplay: 'exceptZero' })
const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'short' })

const missing = (v) => v === null || v === undefined || Number.isNaN(v)

/** 19.9 (no unit), for table columns whose header names the unit. */
export function mmNumber(value) {
  return missing(value) ? NA : oneDecimal.format(value)
}

export function mm(value) {
  return missing(value) ? NA : `${oneDecimal.format(value)}${NBSP}mm`
}

export function hz(value) {
  return missing(value) ? NA : `${upToThree.format(value)}${NBSP}Hz`
}

/** Plain number with up to three decimals: 37.6, 15, 0.5. */
export function trimNumber(value) {
  return missing(value) ? NA : upToThree.format(value)
}

/** +1.2 (no unit), for table columns whose header names the unit. */
export function signedMmNumber(value) {
  if (missing(value)) return NA
  return signedOneDecimal.format(Math.abs(value) < 1e-9 ? 0 : value)
}

export function signedMm(value) {
  return missing(value) ? NA : `${signedMmNumber(value)}${NBSP}mm`
}

export function signedHz(value) {
  if (missing(value)) return NA
  return `${signedUpToThree.format(Math.abs(value) < 1e-9 ? 0 : value)}${NBSP}Hz`
}

export function dateTime(iso) {
  return iso ? dateTimeFormat.format(new Date(iso)) : NA
}

/** "0 to 50 Hz" with non-breaking spaces around the numbers. */
export function rangeText(min, max) {
  return `${trimNumber(min)}${NBSP}to${NBSP}${trimNumber(max)}${NBSP}Hz`
}

export const TREND_TEXT = {
  improved: 'Improved',
  degraded: 'Degraded',
  unchanged: 'Unchanged',
  'not comparable': 'No comparison',
}

export const STATUS_TEXT = { PASS: 'Pass', FAIL: 'Fail', INCONCLUSIVE: 'Inconclusive' }

export const projectPath = (project, revision) =>
  `/projects/${encodeURIComponent(project)}${revision ? `?rev=${encodeURIComponent(revision)}` : ''}`

/** The comparison lives on the project page: target revision selected, base chosen. */
export const comparePath = (project, base, target) =>
  `/projects/${encodeURIComponent(project)}?rev=${encodeURIComponent(target)}&base=${encodeURIComponent(base)}`

export function shortHash(sha) {
  return sha ? sha.slice(0, 12) : NA
}
