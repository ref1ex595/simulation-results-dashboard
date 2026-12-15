import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { useApi } from '../useApi.js'
import { hz, mm, projectPath, signedHz, signedMm, trimNumber } from '../format.js'
import CriterionBar from '../components/CriterionBar.jsx'
import { ResponseChart } from '../components/charts.jsx'
import { ErrorNotice, Segmented, Skeleton, StatusBadge, TrendText } from '../components/ui.jsx'

function SideBySide({ base, target }) {
  const rows = [
    ['Result', <StatusBadge key="b" status={base.status} />, <StatusBadge key="t" status={target.status} />],
    [`Peak, ${trimNumber(base.range_min_hz)} to ${trimNumber(base.range_max_hz)} Hz`, mm(base.peak_magnitude_mm), mm(target.peak_magnitude_mm)],
    ['Peak frequency', hz(base.peak_frequency_hz), hz(target.peak_frequency_hz)],
    [`Margin to ${trimNumber(base.limit_mm)} mm`, mm(base.margin_mm), mm(target.margin_mm)],
    ['Samples over the limit', base.exceedance_count, target.exceedance_count],
    ['Whole sweep peak (context)', `${mm(base.overall_peak_magnitude_mm)} @ ${hz(base.overall_peak_frequency_hz)}`, `${mm(target.overall_peak_magnitude_mm)} @ ${hz(target.overall_peak_frequency_hz)}`],
    ['Samples', base.sample_count, target.sample_count],
    ['Source file', base.source_file, target.source_file],
  ]
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th scope="col">Metric</th><th scope="col">{base.revision} (base)</th><th scope="col">{target.revision} (target)</th></tr></thead>
        <tbody>
          {rows.map(([label, a, b]) => <tr key={label}><th scope="row" style={{ background: 'transparent', fontWeight: 500 }}>{label}</th><td className="num">{a}</td><td className="num">{b}</td></tr>)}
        </tbody>
      </table>
    </div>
  )
}

export default function ComparePage() {
  const { project } = useParams()
  const [params, setParams] = useSearchParams()
  const { criterion } = useApp()
  const [focus, setFocus] = useState('full')
  const trace = useApi(() => api.trace(project), [project])
  const revisions = (trace.data ?? []).map((e) => e.result.revision)
  const base = params.get('base') || revisions[0]
  const target = params.get('target') || revisions[revisions.length - 1]
  const same = base === target
  const cmp = useApi(() => (base && target && !same ? api.compare(project, base, target) : Promise.resolve(null)), [project, base, target])
  const c = cmp.data

  const pick = (key) => (value) => setParams({ base, target, [key]: value }, { replace: true })
  const options = revisions.map((r) => ({ value: r, label: r }))

  return (
    <div className="page">
      <div className="page-head">
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link to="/">Results</Link><span aria-hidden="true">/</span>
          <Link to={projectPath(project)}>{project}</Link><span aria-hidden="true">/</span><span>Compare</span>
        </nav>
        <h1>{project}: {base} vs {target}</h1>
        <p>Base is the earlier reference, target the revision being judged. Negative changes mean less displacement.</p>
      </div>
      <CriterionBar />
      <ErrorNotice error={trace.error} onRetry={trace.reload} />

      <div className="row">
        <div className="row"><span className="caption">Base</span><Segmented label="Base revision" value={base} onChange={pick('base')} options={options} /></div>
        <div className="row"><span className="caption">Target</span><Segmented label="Target revision" value={target} onChange={pick('target')} options={options} /></div>
      </div>
      {same && <div className="notice">Pick two different revisions to compare.</div>}
      <ErrorNotice error={cmp.error} onRetry={cmp.reload} />

      {c && (
        <>
          <section className="metrics" aria-label="Changes from base to target">
            <div className="metric"><span className="label">Peak change</span><span className="value">{signedMm(c.delta_peak_mm)}</span><span className="sub"><TrendText trend={c.trend} /></span></div>
            <div className="metric"><span className="label">Peak frequency shift</span><span className="value">{signedHz(c.peak_frequency_shift_hz)}</span><span className="sub">{hz(c.base.peak_frequency_hz)} to {hz(c.target.peak_frequency_hz)}</span></div>
            <div className="metric"><span className="label">Margin change</span><span className="value">{signedMm(c.delta_margin_mm)}</span><span className="sub">positive = more headroom</span></div>
            <div className="metric"><span className="label">Result</span><span className="value row" style={{ gap: 8 }}><StatusBadge status={c.base.status} /><span aria-label="to">{'→'}</span><StatusBadge status={c.target.status} /></span><span className="sub">{c.status_change ? 'status changed' : 'status unchanged'}</span></div>
          </section>

          <section className="card" aria-labelledby="overlay-title">
            <div className="card-head">
              <div>
                <h3 id="overlay-title">Response overlay</h3>
                <p>Dashed: {c.base.revision} (base). Solid: {c.target.revision} (target).</p>
              </div>
              <Segmented label="Frequency range" value={focus} onChange={setFocus}
                options={[{ value: 'full', label: 'Full sweep' }, { value: 'focus', label: `0 to ${criterion?.range_max_hz ?? 50} Hz` }]} />
            </div>
            {!c.same_frequency_grid && <div className="notice">{c.note}</div>}
            <ResponseChart criterion={criterion} focus={focus === 'focus'} series={[
              { key: `${c.base.revision} (base)`, label: c.base.revision, role: 'base', samples: c.base.samples,
                peak: c.base.peak_magnitude_mm === null ? null : { f: c.base.peak_frequency_hz, m: c.base.peak_magnitude_mm } },
              { key: `${c.target.revision} (target)`, label: c.target.revision, role: 'target', samples: c.target.samples,
                peak: c.target.peak_magnitude_mm === null ? null : { f: c.target.peak_frequency_hz, m: c.target.peak_magnitude_mm } },
            ]} />
          </section>

          <section className="card" aria-labelledby="side-title">
            <h3 id="side-title">Side by side</h3>
            <SideBySide base={c.base} target={c.target} />
          </section>
        </>
      )}
      {!c && !same && !cmp.error && <Skeleton height={360} />}
    </div>
  )
}
