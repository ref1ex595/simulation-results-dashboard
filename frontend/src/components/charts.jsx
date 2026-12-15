// Charts, built with Recharts. Colours come from the CSS tokens (SVG attributes cannot use var()).
import { useState } from 'react'
import {
  CartesianGrid, Label, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { hz, mm, signedMm, trimNumber } from '../format.js'

const TOKENS = ['--chart-selected', '--chart-base', '--chart-other', '--chart-limit', '--chart-range', '--chart-above',
  '--chart-grid', '--text', '--muted', '--fail-text', '--pass-text', '--card']

function useChartColors() {
  const [colors] = useState(() => {
    const css = getComputedStyle(document.documentElement)
    return Object.fromEntries(TOKENS.map((t) => [t.slice(2), css.getPropertyValue(t).trim()]))
  })
  return colors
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

/** A text label with a white backing, so it stays readable over lines and shading. */
function TagLabel({ viewBox, value, color }) {
  if (!viewBox) return null
  const x = viewBox.x + (viewBox.width ?? 0) + 8
  const y = viewBox.y + (viewBox.height ?? 0) / 2
  const width = value.length * 6.7 + 10
  return (
    <g>
      <rect x={x} y={y - 11} width={width} height={22} rx={4} fill="#ffffff" fillOpacity={0.92} />
      <text x={x + 5} y={y + 4} fontSize={12} fontWeight={600} fill={color}>{value}</text>
    </g>
  )
}

function ResponseTooltip({ active, payload, label, series }) {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tip num">
      <div className="caption">{hz(label)}</div>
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
  if (!criterion || !series.length) return null
  const ordered = [...series].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role])
  const colorOf = (s) => (s.role === 'selected' ? c['chart-selected'] : s.role === 'base' ? c['chart-base'] : c['chart-other'])

  // One row per frequency; a revision without a sample at that frequency gets no value there.
  const rows = new Map()
  for (const s of series) {
    for (const p of s.samples) {
      if (focus && p.frequency_hz > criterion.range_max_hz) continue
      const row = rows.get(p.frequency_hz) || { f: p.frequency_hz }
      row[s.key] = p.magnitude_mm
      rows.set(p.frequency_hz, row)
    }
  }
  const data = [...rows.values()].sort((a, b) => a.f - b.f)
  const maxF = focus ? criterion.range_max_hz : Math.max(...series.flatMap((s) => s.samples.map((p) => p.frequency_hz)))
  const ticks = ticksFor(0, Math.max(criterion.limit_mm, ...data.flatMap((r) => series.map((s) => r[s.key] ?? 0))) * 1.1)
  const yMax = ticks[ticks.length - 1]
  const selected = series.find((s) => s.role === 'selected')
  const base = series.find((s) => s.role === 'base')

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
              <Label value={`Assessed range ${trimNumber(criterion.range_min_hz)}-${trimNumber(criterion.range_max_hz)} Hz`} position="insideTopLeft" fill={c.text} fontSize={12} fontWeight={500} />
            </ReferenceArea>
            <ReferenceArea x1={criterion.range_min_hz} x2={criterion.range_max_hz} y1={criterion.limit_mm} y2={yMax} fill={c['chart-above']} fillOpacity={1} ifOverflow="hidden">
              <Label value="Above limit" position="insideLeft" fill={c['fail-text']} fontSize={12} fontWeight={500} />
            </ReferenceArea>
            <XAxis dataKey="f" type="number" domain={[0, maxF]} allowDataOverflow tick={{ fill: c.text, fontSize: 12 }} stroke={c['chart-grid']} tickLine={false}>
              <Label value="Frequency [Hz]" position="bottom" offset={6} fill={c.text} fontSize={12} fontWeight={600} />
            </XAxis>
            <YAxis domain={[0, yMax]} ticks={ticks} tick={{ fill: c.text, fontSize: 12 }} stroke={c['chart-grid']} tickLine={false} width={48}>
              <Label value="Magnitude [mm]" angle={-90} position="insideLeft" offset={8} fill={c.text} fontSize={12} fontWeight={600} style={{ textAnchor: 'middle' }} />
            </YAxis>
            <ReferenceLine y={criterion.limit_mm} stroke={c['chart-limit']} strokeDasharray="6 4" strokeWidth={1.5} ifOverflow="extendDomain">
              <Label value={`Limit ${trimNumber(criterion.limit_mm)} mm`} position="insideBottomLeft" fill={c.text} fontSize={12} fontWeight={600} />
            </ReferenceLine>
            <Tooltip content={<ResponseTooltip series={series} />} />
            {ordered.map((s) => (
              <Line
                key={s.key} dataKey={s.key} name={s.label} type="linear" connectNulls isAnimationActive={false}
                stroke={colorOf(s)} strokeWidth={s.role === 'selected' ? 2.5 : s.role === 'base' ? 2 : 1.5}
                dot={{ r: s.role === 'other' ? 2 : 3.5, fill: colorOf(s), strokeWidth: 0 }} activeDot={{ r: 5 }}
              />
            ))}
            {base?.peak && base.peak.f <= maxF && (
              <ReferenceDot x={base.peak.f} y={base.peak.m} r={7} fill="none" stroke={c['chart-base']} strokeWidth={2} />
            )}
            {selected?.peak && selected.peak.f <= maxF && (
              <ReferenceDot x={selected.peak.f} y={selected.peak.m} r={7} fill="none" stroke={c['chart-selected']} strokeWidth={2.5}
                label={<TagLabel value={`Peak ${mm(selected.peak.m)} @ ${hz(selected.peak.f)}`} color={c.text} />} />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

function DiffDot({ cx, cy, payload, color }) {
  if (cx === undefined || cy === undefined) return null
  return payload.interpolated
    ? <circle cx={cx} cy={cy} r={4} fill="#ffffff" stroke={color} strokeWidth={1.8} />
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
  return (
    <div className="chart-box medium" role="img"
      aria-label={`Change in magnitude, ${targetLabel} minus ${baseLabel}, across frequency.`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, bottom: 24, left: 8 }}>
          <CartesianGrid stroke={c['chart-grid']} strokeDasharray="3 3" />
          <ReferenceArea x1={criterion.range_min_hz} x2={criterion.range_max_hz} fill={c['chart-range']} fillOpacity={1} ifOverflow="hidden" />
          <XAxis dataKey="f" type="number" domain={[0, maxF]} tick={{ fill: c.text, fontSize: 12 }} stroke={c['chart-grid']} tickLine={false}>
            <Label value="Frequency [Hz]" position="bottom" offset={6} fill={c.text} fontSize={12} fontWeight={600} />
          </XAxis>
          <YAxis domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} tick={{ fill: c.text, fontSize: 12 }} stroke={c['chart-grid']} tickLine={false} width={56}>
            <Label value={`${targetLabel} - ${baseLabel} [mm]`} angle={-90} position="insideLeft" offset={8} fill={c.text} fontSize={12} fontWeight={600} style={{ textAnchor: 'middle' }} />
          </YAxis>
          <ReferenceLine y={0} stroke={c['chart-limit']} strokeWidth={1} />
          <Tooltip content={({ active, payload }) => active && payload?.length ? (
            <div className="chart-tip num">
              <div className="caption">{hz(payload[0].payload.f)}</div>
              <div>{signedMm(payload[0].payload.d)}{payload[0].payload.interpolated ? ' (uses an estimate)' : ''}</div>
            </div>
          ) : null} />
          <Line dataKey="d" type="linear" stroke={c['chart-selected']} strokeWidth={2} isAnimationActive={false}
            dot={(props) => <DiffDot key={props.index} {...props} color={c['chart-selected']} />} activeDot={{ r: 5 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

function TrendDot({ cx, cy, payload, colors }) {
  if (cx === undefined || cy === undefined || payload.peak === null) return null
  const color = payload.status === 'PASS' ? colors['pass-text'] : payload.status === 'FAIL' ? colors['fail-text'] : colors.muted
  return <circle cx={cx} cy={cy} r={5.5} fill={color} stroke={colors.card} strokeWidth={2} />
}

/** Peak (in the assessed range) per revision, against the limit: one component over time. */
export function PeakTrendChart({ entries, criterion }) {
  const c = useChartColors()
  if (!criterion || !entries.length) return null
  const data = entries.map((e) => ({ revision: e.revision, peak: e.peak, status: e.status }))
  const ticks = ticksFor(0, Math.max(criterion.limit_mm, ...data.map((d) => d.peak ?? 0)) * 1.15)
  return (
    <div className="chart-box small" role="img"
      aria-label={`Peak per revision: ${data.map((d) => `${d.revision} ${mm(d.peak)} ${d.status}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 24, right: 24, bottom: 8, left: 8 }}>
          <CartesianGrid stroke={c['chart-grid']} strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="revision" tick={{ fill: c.text, fontSize: 12 }} stroke={c['chart-grid']} tickLine={false} padding={{ left: 24, right: 24 }} />
          <YAxis domain={[0, ticks[ticks.length - 1]]} ticks={ticks} tick={{ fill: c.text, fontSize: 12 }} stroke={c['chart-grid']} tickLine={false} width={48}>
            <Label value="Peak [mm]" angle={-90} position="insideLeft" offset={8} fill={c.text} fontSize={12} fontWeight={600} style={{ textAnchor: 'middle' }} />
          </YAxis>
          <ReferenceLine y={criterion.limit_mm} stroke={c['chart-limit']} strokeDasharray="6 4" strokeWidth={1.5}>
            <Label value={`Limit ${trimNumber(criterion.limit_mm)} mm`} position="insideBottomLeft" fill={c.text} fontSize={12} fontWeight={600} />
          </ReferenceLine>
          <Tooltip content={({ active, payload }) => active && payload?.length ? (
            <div className="chart-tip num">
              <div className="caption">{payload[0].payload.revision}</div>
              <div>Peak {mm(payload[0].payload.peak)}, {payload[0].payload.status}</div>
            </div>
          ) : null} />
          <Line dataKey="peak" type="linear" stroke={c['chart-other']} strokeWidth={2} isAnimationActive={false}
            dot={(props) => <TrendDot key={props.index} {...props} colors={c} />}
            label={{ position: 'top', fill: c.text, fontSize: 12, formatter: (v) => (v === null ? '' : `${v.toFixed(1)}`) }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
