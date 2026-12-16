// Charts, built with Recharts. This module is loaded lazily (see LazyCharts.jsx), so the
// first screen does not wait for the chart library. Colours come from the CSS tokens and are
// read again whenever the theme changes (SVG attributes cannot use var() directly).
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CartesianGrid, Label, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { useApp } from '../App.jsx'
import { hz, mm, mmNumber, signedMm, STATUS_TEXT, trimNumber } from '../format.js'

const FULL = ['chart-selected', 'chart-base', 'chart-other', 'chart-limit', 'chart-range', 'chart-above', 'chart-grid']
const HSL = ['fg', 'muted', 'bad', 'ok', 'card', 'warn']

function useChartColors() {
  const { theme } = useApp()
  return useMemo(() => {
    const css = getComputedStyle(document.documentElement)
    const out = Object.fromEntries(FULL.map((t) => [t, css.getPropertyValue(`--${t}`).trim()]))
    for (const t of HSL) out[t] = `hsl(${css.getPropertyValue(`--${t}`).trim()})`
    return out
    // `theme` is the reason to read again: the same names hold other colours in dark mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme])
}

const AXIS_FONT = { fontSize: 12, fontFamily: 'inherit' }

/** Phone width: the shaded band gets too thin to carry its own labels. */
function useNarrow() {
  const query = '(max-width: 640px)'
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const update = () => setNarrow(m.matches)
    m.addEventListener('change', update)
    return () => m.removeEventListener('change', update)
  }, [])
  return narrow
}

function niceStep(span) {
  return span > 40 ? 10 : span > 20 ? 5 : span > 8 ? 2 : 1
}

/** Round axis ticks (0, 5, 10, ...) so readings against the 15 mm limit are easy. */
function ticksFor(min, max) {
  const step = niceStep(max - min)
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  return Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step)
}

/** Round frequency ticks for an axis from 0 to `max` (0, 10, ... 50 or 0, 50, ... 200). */
function frequencyTicks(max) {
  const step = max <= 60 ? 10 : max <= 150 ? 25 : max <= 300 ? 50 : 100
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step)
  return ticks[ticks.length - 1] < max ? [...ticks, max] : ticks
}

// The zoom uses the same length and curve as the sliding highlights (--dur-slide and
// --ease-slide in styles.css), so the switch and the graph move as one.
const ZOOM_MS = 420
const bezier = (s, a, b) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
function easeSlide(t) {   // cubic-bezier(.32, .72, 0, 1): find s with x(s) = t, return y(s)
  let lo = 0, hi = 1, s = t
  for (let i = 0; i < 24; i++) {
    const x = bezier(s, 0.32, 0)
    if (Math.abs(x - t) < 1e-5) break
    if (x < t) lo = s; else hi = s
    s = (lo + hi) / 2
  }
  return bezier(s, 0.72, 1)
}

/**
 * Moves the axis limits [x max, y max] smoothly to new values instead of jumping. A change in
 * the middle of a move starts from where the axes are now. No movement with reduced motion.
 */
function useZoom(xMax, yMax) {
  const [shown, setShown] = useState([xMax, yMax])
  const now = useRef(shown)
  useEffect(() => {
    const from = now.current
    if (from[0] === xMax && from[1] === yMax) return undefined
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      now.current = [xMax, yMax]
      setShown(now.current)
      return undefined
    }
    const start = performance.now()
    let frame = requestAnimationFrame(function step(time) {
      const t = Math.min(1, (time - start) / ZOOM_MS)
      const e = easeSlide(t)
      now.current = [from[0] + (xMax - from[0]) * e, from[1] + (yMax - from[1]) * e]
      setShown(now.current)
      if (t < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [xMax, yMax])
  return shown
}

/** A text label on a card-coloured backing, so it stays readable over lines and shading. */
function TagLabel({ viewBox, value, color, backing, left = false }) {
  if (!viewBox) return null
  const width = value.length * 6.8 + 12
  // On the left of the dot when the point is in the right half, so the label never runs off the chart.
  const x = left ? viewBox.x - 10 - width : viewBox.x + (viewBox.width ?? 0) + 10
  const y = viewBox.y + (viewBox.height ?? 0) / 2
  return (
    <g>
      <rect x={x} y={y - 12} width={width} height={24} rx={4} fill={backing} fillOpacity={0.94} />
      <text x={x + 6} y={y + 4} fontSize={12} fontWeight={600} fill={color}>{value}</text>
    </g>
  )
}

function ResponseTooltip({ active, payload, label, series }) {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tip num">
      <div className="caption muted">{hz(label)}</div>
      {payload.filter((p) => p.value !== null && p.value !== undefined).map((p) => {
        const s = series.find((x) => x.key === p.dataKey)
        return <div key={p.dataKey}>{s?.label}: {mm(p.value)}</div>
      })}
    </div>
  )
}

const ROLE_ORDER = { other: 0, base: 1, selected: 2 }

/**
 * Frequency vs magnitude for one or more revisions.
 * series: [{ key, label, role: 'selected' | 'base' | 'other', samples: [{frequency_hz, magnitude_mm}], peak: {f, m} | null }]
 * Samples are joined with straight lines (no smoothing) and every sample is a dot,
 * because the true response between samples is unknown.
 */
export function ResponseChart({ series, criterion, focus = false }) {
  const c = useChartColors()
  const narrow = useNarrow()
  const bandLabels = !narrow || focus   // in focus view the band fills the chart, so its labels fit again

  // One row per frequency; a revision without a sample at that frequency gets no value there.
  // Every sample stays in, also in Focus: Focus only narrows the axes and the plot edge clips the
  // rest, so the switch can zoom smoothly instead of redrawing a different chart.
  const rows = new Map()
  for (const s of series) {
    for (const p of s.samples) {
      const row = rows.get(p.frequency_hz) || { f: p.frequency_hz }
      row[s.key] = p.magnitude_mm
      rows.set(p.frequency_hz, row)
    }
  }
  const data = [...rows.values()].sort((a, b) => a.f - b.f)
  const fullMaxF = Math.max(0, ...data.map((r) => r.f))
  const maxF = focus && criterion ? criterion.range_max_hz : fullMaxF
  // The magnitude axis fits the samples that are in view.
  const inView = data.filter((r) => r.f <= maxF).flatMap((r) => series.map((s) => r[s.key] ?? 0))
  const ticks = ticksFor(0, Math.max(criterion?.limit_mm ?? 0, ...inView) * 1.1)
  const [xShown, yMax] = useZoom(maxF, ticks[ticks.length - 1])
  if (!criterion || !series.length) return null
  const ordered = [...series].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role])
  const colorOf = (s) => (s.role === 'selected' ? c['chart-selected'] : s.role === 'base' ? c['chart-base'] : c['chart-other'])
  // Ticks of the view being zoomed to; while zooming out, the outer ones appear as the axis reaches them.
  const xTicks = frequencyTicks(maxF).filter((t) => t <= xShown + 1e-6)
  const yTicks = ticks.filter((t) => t <= yMax + 1e-6)
  const selected = series.find((s) => s.role === 'selected')
  const base = series.find((s) => s.role === 'base')
  const tick = { ...AXIS_FONT, fill: c.muted }

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="chart-legend" aria-hidden="true">
        {ordered.map((s) => (
          <span key={s.key} className="legend-item">
            <span className="legend-swatch" style={{ color: colorOf(s) }} />
            {s.label}{s.role === 'base' ? ' (base)' : s.role === 'selected' ? ' (selected)' : ''}
          </span>
        ))}
      </div>
      <div className="chart-box" role="img"
        aria-label={`Frequency response chart. ${series.map((s) => `${s.label} peak ${s.peak ? `${mm(s.peak.m)} at ${hz(s.peak.f)}` : 'not available'}`).join('. ')}`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 12, right: 24, bottom: 24, left: 8 }}>
            <CartesianGrid stroke={c['chart-grid']} strokeDasharray="3 3" />
            <ReferenceArea x1={criterion.range_min_hz} x2={criterion.range_max_hz} y1={0} y2={yMax} fill={c['chart-range']} fillOpacity={1} ifOverflow="hidden">
              {bandLabels && <Label value={`Assessed range ${trimNumber(criterion.range_min_hz)} to ${trimNumber(criterion.range_max_hz)} Hz`} position="insideTopLeft" fill={c.fg} fontSize={12} fontWeight={500} />}
            </ReferenceArea>
            <ReferenceArea x1={criterion.range_min_hz} x2={criterion.range_max_hz} y1={criterion.limit_mm} y2={yMax} fill={c['chart-above']} fillOpacity={1} ifOverflow="hidden">
              {bandLabels && <Label value="Above limit" position="insideLeft" fill={c.bad} fontSize={12} fontWeight={500} />}
            </ReferenceArea>
            <XAxis dataKey="f" type="number" domain={[0, xShown]} ticks={xTicks} allowDataOverflow tick={tick} stroke={c['chart-grid']} tickLine={false}>
              <Label value="Frequency [Hz]" position="bottom" offset={6} fill={c.fg} fontSize={12} fontWeight={500} />
            </XAxis>
            <YAxis domain={[0, yMax]} ticks={yTicks} allowDataOverflow tick={tick} stroke={c['chart-grid']} tickLine={false} width={48}>
              <Label value="Magnitude [mm]" angle={-90} position="insideLeft" offset={8} fill={c.fg} fontSize={12} fontWeight={500} style={{ textAnchor: 'middle' }} />
            </YAxis>
            <ReferenceLine y={criterion.limit_mm} stroke={c['chart-limit']} strokeDasharray="6 4" strokeWidth={1.5} ifOverflow="extendDomain">
              <Label value={`Limit ${trimNumber(criterion.limit_mm)} mm`} position="insideBottomLeft" fill={c.fg} fontSize={12} fontWeight={600} />
            </ReferenceLine>
            <Tooltip content={<ResponseTooltip series={series} />} cursor={{ stroke: c['chart-limit'], strokeOpacity: 0.3 }} />
            {ordered.map((s) => (
              <Line
                key={s.key} dataKey={s.key} name={s.label} type="linear" connectNulls isAnimationActive={false}
                stroke={colorOf(s)} strokeWidth={s.role === 'selected' ? 2.5 : s.role === 'base' ? 2 : 1.5}
                dot={{ r: s.role === 'other' ? 2 : 3.5, fill: colorOf(s), strokeWidth: 0 }} activeDot={{ r: 5, strokeWidth: 0 }}
              />
            ))}
            {base?.peak && base.peak.f <= maxF && (
              <ReferenceDot x={base.peak.f} y={base.peak.m} r={7} fill="none" stroke={c['chart-base']} strokeWidth={2} />
            )}
            {selected?.peak && selected.peak.f <= maxF && (
              <ReferenceDot x={selected.peak.f} y={selected.peak.m} r={7} fill="none" stroke={c['chart-selected']} strokeWidth={2.5}
                label={<TagLabel value={`Peak ${mm(selected.peak.m)} @ ${hz(selected.peak.f)}`} color={c.fg} backing={c.card}
                  left={selected.peak.f > maxF / 2} />} />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

function DiffDot({ cx, cy, payload, color, backing }) {
  if (cx === undefined || cy === undefined) return null
  return payload.interpolated
    ? <circle cx={cx} cy={cy} r={4} fill={backing} stroke={color} strokeWidth={1.8} />
    : <circle cx={cx} cy={cy} r={3.5} fill={color} />
}

/** target - base across frequency. Hollow points: one side was estimated on a straight line. */
export function DifferenceChart({ points, criterion, baseLabel, targetLabel }) {
  const c = useChartColors()
  if (!criterion || !points?.length) return null
  const extent = Math.max(2, ...points.map((p) => Math.abs(p.delta_mm))) * 1.15
  const ticks = ticksFor(-extent, extent)
  const maxF = Math.max(...points.map((p) => p.frequency_hz))
  const data = points.map((p) => ({ f: p.frequency_hz, d: p.delta_mm, interpolated: p.interpolated }))
  const tick = { ...AXIS_FONT, fill: c.muted }
  return (
    <div className="chart-box medium" role="img"
      aria-label={`Change in magnitude, ${targetLabel} minus ${baseLabel}, across frequency.`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, bottom: 24, left: 8 }}>
          <CartesianGrid stroke={c['chart-grid']} strokeDasharray="3 3" />
          <ReferenceArea x1={criterion.range_min_hz} x2={criterion.range_max_hz} fill={c['chart-range']} fillOpacity={1} ifOverflow="hidden" />
          <XAxis dataKey="f" type="number" domain={[0, maxF]} tick={tick} stroke={c['chart-grid']} tickLine={false}>
            <Label value="Frequency [Hz]" position="bottom" offset={6} fill={c.fg} fontSize={12} fontWeight={500} />
          </XAxis>
          <YAxis domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} tick={tick} stroke={c['chart-grid']} tickLine={false} width={56}>
            <Label value={`${targetLabel} minus ${baseLabel} [mm]`} angle={-90} position="insideLeft" offset={8} fill={c.fg} fontSize={12} fontWeight={500} style={{ textAnchor: 'middle' }} />
          </YAxis>
          <ReferenceLine y={0} stroke={c['chart-limit']} strokeWidth={1} />
          <Tooltip cursor={{ stroke: c['chart-limit'], strokeOpacity: 0.3 }} content={({ active, payload }) => active && payload?.length ? (
            <div className="chart-tip num">
              <div className="caption muted">{hz(payload[0].payload.f)}</div>
              <div>{signedMm(payload[0].payload.d)}{payload[0].payload.interpolated ? ' (uses an estimate)' : ''}</div>
            </div>
          ) : null} />
          <Line dataKey="d" type="linear" stroke={c['chart-selected']} strokeWidth={2} isAnimationActive={false}
            dot={(props) => <DiffDot key={props.index} {...props} color={c['chart-selected']} backing={c.card} />} activeDot={{ r: 5, strokeWidth: 0 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Pass is a round dot, fail a diamond, so the two differ in shape as well as in colour. */
function TrendDot({ cx, cy, payload, colors }) {
  if (cx === undefined || cy === undefined || payload.peak === null) return null
  if (payload.status === 'FAIL') {
    return <rect x={cx - 5} y={cy - 5} width={10} height={10} fill={colors.bad} stroke={colors.card} strokeWidth={2} transform={`rotate(45 ${cx} ${cy})`} />
  }
  const color = payload.status === 'PASS' ? colors.ok : colors.warn
  return <circle cx={cx} cy={cy} r={5.5} fill={color} stroke={colors.card} strokeWidth={2} />
}

function TrendLabel({ x, y, index, data, color }) {
  const d = data[index]
  if (!d || d.peak === null || x === undefined) return null
  return <text x={x} y={y - 14} textAnchor="middle" fontSize={12} fontWeight={500} fill={color}>{`${mmNumber(d.peak)}, ${STATUS_TEXT[d.status] ?? d.status}`}</text>
}

/** Peak (in the assessed range) per revision, against the limit: one component over time. */
export function PeakTrendChart({ entries, criterion }) {
  const c = useChartColors()
  if (!criterion || !entries.length) return null
  const data = entries.map((e) => ({ revision: e.revision, peak: e.peak, status: e.status }))
  const ticks = ticksFor(0, Math.max(criterion.limit_mm, ...data.map((d) => d.peak ?? 0)) * 1.2)
  const tick = { ...AXIS_FONT, fill: c.muted }
  return (
    <div className="chart-box small" role="img"
      aria-label={`Peak per revision: ${data.map((d) => `${d.revision} ${mm(d.peak)} ${STATUS_TEXT[d.status] ?? d.status}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 28, right: 32, bottom: 8, left: 8 }}>
          <CartesianGrid stroke={c['chart-grid']} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="revision" tick={tick} stroke={c['chart-grid']} tickLine={false} padding={{ left: 40, right: 40 }} />
          <YAxis domain={[0, ticks[ticks.length - 1]]} ticks={ticks} tick={tick} stroke={c['chart-grid']} tickLine={false} width={48}>
            <Label value="Peak [mm]" angle={-90} position="insideLeft" offset={8} fill={c.fg} fontSize={12} fontWeight={500} style={{ textAnchor: 'middle' }} />
          </YAxis>
          <ReferenceLine y={criterion.limit_mm} stroke={c['chart-limit']} strokeDasharray="6 4" strokeWidth={1.5}>
            <Label value={`Limit ${trimNumber(criterion.limit_mm)} mm`} position="insideBottomLeft" fill={c.fg} fontSize={12} fontWeight={600} />
          </ReferenceLine>
          <Tooltip cursor={{ stroke: c['chart-limit'], strokeOpacity: 0.3 }} content={({ active, payload }) => active && payload?.length ? (
            <div className="chart-tip num">
              <div className="caption muted">{payload[0].payload.revision}</div>
              <div>Peak {mm(payload[0].payload.peak)}, {STATUS_TEXT[payload[0].payload.status] ?? payload[0].payload.status}</div>
            </div>
          ) : null} />
          <Line dataKey="peak" type="linear" stroke={c['chart-other']} strokeWidth={2} isAnimationActive={false}
            dot={(props) => <TrendDot key={props.index} {...props} colors={c} />}
            label={(props) => <TrendLabel key={props.index} {...props} data={data} color={c.fg} />} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
