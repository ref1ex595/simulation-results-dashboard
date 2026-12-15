// Number formatting in one place, so units are never forgotten on screen.

export const NA = 'n/a'

export function mm(value, digits = 1) {
  return value === null || value === undefined ? NA : `${value.toFixed(digits)} mm`
}

export function hz(value) {
  return value === null || value === undefined ? NA : `${trimNumber(value)} Hz`
}

export function trimNumber(value) {
  if (value === null || value === undefined) return NA
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)))
}

export function signedMm(value) {
  if (value === null || value === undefined) return NA
  if (Math.abs(value) < 1e-9) return '0.0 mm'
  return `${value > 0 ? '+' : '-'}${Math.abs(value).toFixed(1)} mm`
}

export function signedHz(value) {
  if (value === null || value === undefined) return NA
  if (Math.abs(value) < 1e-9) return '0 Hz'
  return `${value > 0 ? '+' : '-'}${trimNumber(Math.abs(value))} Hz`
}

export function dateTime(iso) {
  if (!iso) return NA
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export const TREND_TEXT = {
  improved: 'Improved',
  degraded: 'Degraded',
  unchanged: 'Unchanged',
  'not comparable': 'No comparison',
}

export function criterionText(c) {
  if (!c) return ''
  return `Peak magnitude from ${trimNumber(c.range_min_hz)} to ${trimNumber(c.range_max_hz)} Hz (inclusive) at or below ${trimNumber(c.limit_mm)} mm`
}

export const projectPath = (project, revision) =>
  `/projects/${encodeURIComponent(project)}${revision ? `?rev=${encodeURIComponent(revision)}` : ''}`

/** The comparison lives on the project page: target revision selected, base chosen. */
export const comparePath = (project, base, target) =>
  `/projects/${encodeURIComponent(project)}?rev=${encodeURIComponent(target)}&base=${encodeURIComponent(base)}`

export function shortHash(sha) {
  return sha ? sha.slice(0, 12) : NA
}
