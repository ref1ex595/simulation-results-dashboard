// Charts. Built with Recharts; colours are read from the CSS tokens so light/dark both work.
import { useEffect, useState } from 'react'
import {
  CartesianGrid, Label, Line, LineChart, ReferenceArea, ReferenceDot, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { hz, mm, trimNumber } from '../format.js'

const TOKENS = ['--chart-target', '--chart-base', '--chart-limit', '--chart-range', '--chart-grid', '--text', '--muted', '--fail-bg', '--card']

/** SVG attributes cannot use var(--x), so read the token values and refresh when the theme flips. */
function useChartColors() {
  const read = () => {
    const css = getComputedStyle(document.documentElement)
    return Object.fromEntries(TOKENS.map((t) => [t.slice(2), css.getPropertyValue(t).trim()]))
  }
  const [colors, setColors] = useState(read)
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setColors(read())
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return colors
}

function niceMax(value) {
  const step = value > 20 ? 5 : 2
  return Math.ceil(value / step) * step
}

/** Round tick values (0, 5, 10, ...) so readings against the 15 mm limit are easy. */
function niceTicks(max) {
  const step = max > 20 ? 5 : 2
  return Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step)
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

/**
 * Frequency vs magnitude for one or more revisions.
 * series: [{ key, label, samples: [{frequency_hz, magnitude_mm}], peak: {f, m} | null, role: 'target' | 'base' }]
 * Points are joined with straight lines (no smoothing), and every sample is drawn as a dot,
 * because the true response between samples is unknown.
 */
export function ResponseChart({ series, criterion, focus = false, height }) {
  const c = useChartColors()
  if (!criterion || !series.length) return null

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
  const maxM = Math.max(criterion.limit_mm, ...data.flatMap((r) => series.map((s) => r[s.key] ?? 0)))
  const yMax = niceMax(maxM * 1.12)
  const colorOf = (s) => (s.role === 'base' ? c['chart-base'] : c['chart-target'])

  return (
    <div className="stack">
      <div className="chart-box" style={height ? { height } : undefined} role="img"
        aria-label={`Frequency response chart. ${series.map((s) => `${s.label} peak ${s.peak ? `${mm(s.peak.m)} at ${hz(s.peak.f)}` : 'not available'}`).join('. ')}`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 28, right: 24, bottom: 24, left: 8 }}>
            <CartesianGrid stroke={c['chart-grid']} strokeDasharray="2 4" />
            <ReferenceArea x1={criterion.range_min_hz} x2={criterion.range_max_hz} fill={c['chart-range']} fillOpacity={1} ifOverflow="hidden">
              <Label value={`Assessed ${trimNumber(criterion.range_min_hz)}-${trimNumber(criterion.range_max_hz)} Hz`} position="insideTopLeft" fill={c.muted} fontSize={12} />
            </ReferenceArea>
            <XAxis dataKey="f" type="number" domain={[0, maxF]} allowDataOverflow tick={{ fill: c.text, fontSize: 12 }} stroke={c['chart-grid']}>
              <Label value="Frequency [Hz]" position="bottom" offset={4} fill={c.text} fontSize={12} />
            </XAxis>
            <YAxis domain={[0, yMax]} ticks={niceTicks(yMax)} tick={{ fill: c.text, fontSize: 12 }} stroke={c['chart-grid']} width={48}>
              <Label value="Magnitude [mm]" angle={-90} position="insideLeft" offset={8} fill={c.text} fontSize={12} style={{ textAnchor: 'middle' }} />
            </YAxis>
            <ReferenceLine y={criterion.limit_mm} stroke={c['chart-limit']} strokeDasharray="6 4" strokeWidth={1.5} ifOverflow="extendDomain">
              <Label value={`Limit ${trimNumber(criterion.limit_mm)} mm`} position="insideTopRight" fill={c['chart-limit']} fontSize={12} />
            </ReferenceLine>
            <Tooltip content={<ResponseTooltip series={series} />} />
            {series.map((s) => (
              <Line
                key={s.key} dataKey={s.key} name={s.label} type="linear" connectNulls
                stroke={colorOf(s)} strokeWidth={s.role === 'base' ? 1.75 : 2.25}
                strokeDasharray={s.role === 'base' ? '6 4' : undefined}
                dot={{ r: 3, fill: colorOf(s), strokeWidth: 0 }} activeDot={{ r: 5 }}
                isAnimationActive={false}
              />
            ))}
            {series.filter((s) => s.peak && s.peak.f <= maxF).map((s) => (
              // Peaks sit close to the limit line, so their values go in the legend, not as text on the plot.
              <ReferenceDot key={`${s.key}-peak`} x={s.peak.f} y={s.peak.m} r={6}
                fill={s.peak.m > criterion.limit_mm ? c['fail-bg'] : colorOf(s)} stroke={c.text} strokeWidth={2} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="chart-legend" aria-hidden="true">
        {series.map((s) => (
          <span key={s.key} className="legend-item" style={{ color: colorOf(s) }}>
            <span className={`legend-swatch${s.role === 'base' ? ' dashed' : ''}`} />
            <span style={{ color: c.text }} className="num">
              {s.label}{s.peak ? `, peak ${mm(s.peak.m)} at ${hz(s.peak.f)}` : ', no peak in range'}
            </span>
          </span>
        ))}
        <span className="legend-item" style={{ color: c['chart-limit'] }}>
          <span className="legend-swatch dashed" />
          <span style={{ color: c.text }}>Limit {trimNumber(criterion.limit_mm)} mm</span>
        </span>
        <span className="legend-item"><span className="legend-area" />Assessed range</span>
        <span className="legend-item">Large ringed dot: peak in assessed range</span>
      </div>
    </div>
  )
}

function StatusDot({ cx, cy, payload, colors }) {
  if (cx === undefined || cy === undefined || payload.peak === null) return null
  const fail = payload.status === 'FAIL'
  // Fail dots get a ring in the text colour so they stay visible on dark backgrounds too.
  return <circle cx={cx} cy={cy} r={5.5} fill={fail ? colors['fail-bg'] : colors['chart-target']} stroke={fail ? colors.text : colors.card} strokeWidth={2} />
}

/** Peak (in the assessed range) per revision, against the limit: the "trace" view of one component. */
export function PeakTrendChart({ entries, criterion, height = 220 }) {
  const c = useChartColors()
  if (!criterion || !entries.length) return null
  const data = entries.map((e) => ({ revision: e.revision, peak: e.peak, status: e.status }))
  const yMax = niceMax(Math.max(criterion.limit_mm, ...data.map((d) => d.peak ?? 0)) * 1.15)
  return (
    <div className="chart-box small" style={{ height }} role="img"
      aria-label={`Peak per revision: ${data.map((d) => `${d.revision} ${mm(d.peak)} ${d.status}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 24, right: 24, bottom: 8, left: 8 }}>
          <CartesianGrid stroke={c['chart-grid']} strokeDasharray="2 4" vertical={false} />
          <XAxis dataKey="revision" tick={{ fill: c.text, fontSize: 12 }} stroke={c['chart-grid']} padding={{ left: 24, right: 24 }} />
          <YAxis domain={[0, yMax]} ticks={niceTicks(yMax)} tick={{ fill: c.text, fontSize: 12 }} stroke={c['chart-grid']} width={48}>
            <Label value="Peak [mm]" angle={-90} position="insideLeft" offset={8} fill={c.text} fontSize={12} style={{ textAnchor: 'middle' }} />
          </YAxis>
          <ReferenceLine y={criterion.limit_mm} stroke={c['chart-limit']} strokeDasharray="6 4" strokeWidth={1.5}>
            <Label value={`Limit ${trimNumber(criterion.limit_mm)} mm`} position="insideBottomLeft" fill={c['chart-limit']} fontSize={12} />
          </ReferenceLine>
          <Tooltip content={({ active, payload }) => active && payload?.length ? (
            <div className="chart-tip num">
              <div className="caption">{payload[0].payload.revision}</div>
              <div>Peak {mm(payload[0].payload.peak)}, {payload[0].payload.status}</div>
            </div>
          ) : null} />
          <Line dataKey="peak" type="linear" stroke={c['chart-target']} strokeWidth={2} isAnimationActive={false}
            dot={(props) => <StatusDot key={props.index} {...props} colors={c} />}
            label={{ position: 'top', fill: c.text, fontSize: 12, formatter: (v) => (v === null ? '' : `${v.toFixed(1)}`) }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
