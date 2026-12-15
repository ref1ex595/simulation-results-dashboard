import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { useApi } from '../useApi.js'
import { dateTime, hz, mm, NA, projectPath, shortHash, signedHz, signedMm, trimNumber } from '../format.js'
import CreateDemandDialog from '../components/CreateDemandDialog.jsx'
import { DifferenceChart, ResponseChart } from '../components/charts.jsx'
import { ArrowIcon } from '../components/icons.jsx'
import {
  DemandStatusBadge, ErrorNotice, Menu, PartThumb, Segmented, Skeleton, StatusBadge, StatusDot, TrendText,
} from '../components/ui.jsx'

const toSeries = (r, role) => ({
  key: r.revision, label: r.revision, role, samples: r.samples,
  peak: r.peak_magnitude_mm === null ? null : { f: r.peak_frequency_hz, m: r.peak_magnitude_mm },
})

/** Lower displacement is better: a negative change is good (green), a positive one bad (red). */
const changeClass = (value, higherIsBetter = false) =>
  value === null || value === undefined || Math.abs(value) < 1e-9 ? '' : (value < 0) !== higherIsBetter ? 'pos' : 'neg'

function DataTable({ results }) {
  const freqs = [...new Set(results.flatMap((r) => r.samples.map((s) => s.frequency_hz)))].sort((a, b) => a - b)
  const lookup = results.map((r) => new Map(r.samples.map((s) => [s.frequency_hz, s.magnitude_mm])))
  return (
    <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
      <table className="num">
        <thead><tr><th scope="col" className="r">Frequency [Hz]</th>{results.map((r) => <th key={r.revision} scope="col" className="r">{r.revision} [mm]</th>)}</tr></thead>
        <tbody>
          {freqs.map((f) => (
            <tr key={f}>
              <td className="r">{trimNumber(f)}</td>
              {lookup.map((m, i) => <td key={results[i].revision} className="r">{m.has(f) ? m.get(f).toFixed(1) : <span className="muted">not sampled</span>}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Assessment({ result, demand, onCreateDemand }) {
  const failed = result.status !== 'PASS'
  return (
    <section className="card" aria-labelledby="assessment-title" style={{ gap: 20 }}>
      <h3 id="assessment-title">Assessment</h3>
      <div className="row">
        <StatusBadge status={result.status} large />
        <span className="muted small">{result.project} · {result.revision}</span>
      </div>
      <p>{result.reason}.</p>
      <div className="facts">
        <div className="fact">
          <span className="label">Peak, {trimNumber(result.range_min_hz)} to {trimNumber(result.range_max_hz)} Hz</span>
          <span className="big">{mm(result.peak_magnitude_mm)} <span className="at">@ {hz(result.peak_frequency_hz)}</span></span>
        </div>
        <div className="fact">
          <span className="label">Margin to {trimNumber(result.limit_mm)} mm limit</span>
          <span className={`big ${changeClass(result.margin_mm, true)}`}>{signedMm(result.margin_mm)}</span>
        </div>
        <div className="fact">
          <span className="label">Full-range peak (context, not assessed)</span>
          <span className="value num">{mm(result.overall_peak_magnitude_mm)} @ {hz(result.overall_peak_frequency_hz)}</span>
        </div>
        <div className="fact">
          <span className="label">Samples assessed</span>
          <span className="value num">{result.samples_in_range} of {result.sample_count} <span className="muted">({result.exceedance_count} over the limit)</span></span>
        </div>
        {result.peak_frequency_hz !== null && (
          <div className="fact">
            <span className="label">Peak resolution</span>
            <span className="value num">
              Neighbouring samples at {hz(result.peak_neighbour_below_hz)} and {hz(result.peak_neighbour_above_hz)}
            </span>
            <span className="small muted">The true resonance peak may lie between samples and be higher.</span>
          </div>
        )}
        <div className="fact">
          <span className="label">Source</span>
          <span><code>{result.source_file}</code></span>
          <span className="small muted mono">sha256 {shortHash(result.sha256)} · imported {dateTime(result.imported_at)}</span>
        </div>
      </div>
      {result.source_status !== 'imported' && result.source_message && (
        <div className="notice error" role="alert">The source file has a problem, so this shows the last valid import: {result.source_message}</div>
      )}
      {result.warnings.map((w) => <div key={w} className="notice">Import warning: {w}</div>)}

      <hr className="divider" />
      <div className="stack" style={{ gap: 10 }}>
        <h3>Follow-up</h3>
        {demand ? (
          <>
            <p className="small">
              <Link to={`/demands/${demand.id}`}>Demand #{demand.id}</Link> <DemandStatusBadge status={demand.status} />{' '}
              {demand.origin ? `from the ${demand.origin.revision} finding covers this revision.` : 'covers this component.'}
            </p>
            {failed && demand.origin?.result_id !== result.result_id && (
              <div><button type="button" className="btn small" onClick={onCreateDemand}>Create separate demand</button></div>
            )}
          </>
        ) : failed ? (
          <>
            <p className="small muted">No open demand covers this result yet.</p>
            <div><button type="button" className="btn primary" onClick={onCreateDemand}>Create demand</button></div>
          </>
        ) : <p className="small muted">No open demand covers this revision.</p>}
      </div>
    </section>
  )
}

function Comparison({ project, revisions, base, target, onBase, criterion }) {
  const cmp = useApi(() => api.compare(project, base, target), [project, base, target])
  // Only show a comparison of the revisions picked now, never the previous pair while the new one loads.
  const c = cmp.data?.base.revision === base && cmp.data?.target.revision === target ? cmp.data : null
  const commonSamples = c ? c.difference.some((p) => !p.interpolated) : false
  return (
    <section className="card" aria-labelledby="cmp-title" style={{ gap: 20 }}>
      <div className="card-head">
        <h3 id="cmp-title">Revision comparison</h3>
        <div className="row" style={{ gap: 8 }}>
          <span className="caption muted">Base</span>
          <Menu label="Base revision" value={base} onChange={onBase} align="right"
            options={revisions.filter((r) => r !== target).map((r) => ({ value: r, label: r }))} />
          <ArrowIcon dir="right" />
          <span className="tag">{target}</span>
        </div>
      </div>
      <ErrorNotice error={cmp.error} onRetry={cmp.reload} />
      {!c ? (cmp.error ? null : <Skeleton height={240} />) : (
        <>
          <div className="row">
            <strong>{base} <ArrowIcon dir="right" /> {target}</strong>
            <TrendText trend={c.trend} />
            <span className="row" style={{ gap: 6 }}><StatusBadge status={c.base.status} /><ArrowIcon dir="right" /><StatusBadge status={c.target.status} /></span>
          </div>
          {c.note && <div className="notice">{c.note}</div>}
          <div className="grid-cmp">
            <div className="stack">
              <div className="table-wrap">
                <table className="num">
                  <thead><tr><th scope="col">Metric</th><th scope="col" className="r">{base}</th><th scope="col" className="r">{target}</th><th scope="col" className="r">Change</th></tr></thead>
                  <tbody>
                    <tr><td>Peak magnitude ({trimNumber(criterion.range_min_hz)} to {trimNumber(criterion.range_max_hz)} Hz)</td><td className="r">{mm(c.base.peak_magnitude_mm)}</td><td className="r">{mm(c.target.peak_magnitude_mm)}</td><td className={`r ${changeClass(c.delta_peak_mm)}`}>{signedMm(c.delta_peak_mm)}</td></tr>
                    <tr><td>Peak frequency</td><td className="r">{hz(c.base.peak_frequency_hz)}</td><td className="r">{hz(c.target.peak_frequency_hz)}</td><td className="r">{signedHz(c.peak_frequency_shift_hz)}</td></tr>
                    <tr><td>Margin to limit</td><td className="r">{signedMm(c.base.margin_mm)}</td><td className="r">{signedMm(c.target.margin_mm)}</td><td className={`r ${changeClass(c.delta_margin_mm, true)}`}>{signedMm(c.delta_margin_mm)}</td></tr>
                    <tr><td>Peak magnitude (full response)</td><td className="r">{mm(c.base.overall_peak_magnitude_mm)}</td><td className="r">{mm(c.target.overall_peak_magnitude_mm)}</td><td className={`r ${changeClass(c.delta_overall_peak_mm)}`}>{signedMm(c.delta_overall_peak_mm)}</td></tr>
                    <tr><td>Samples over the limit</td><td className="r">{c.base.exceedance_count}</td><td className="r">{c.target.exceedance_count}</td><td className="r" /></tr>
                  </tbody>
                </table>
              </div>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {c.largest_decrease && <li>Largest decrease at a common sample: <strong className="num">{signedMm(c.largest_decrease.delta_mm)}</strong> at {hz(c.largest_decrease.frequency_hz)}</li>}
                {c.largest_increase && <li>Largest increase at a common sample: <strong className="num">{signedMm(c.largest_increase.delta_mm)}</strong> at {hz(c.largest_increase.frequency_hz)}</li>}
                {!c.largest_decrease && !c.largest_increase && (
                  <li>{commonSamples ? 'No change at the frequencies both revisions sampled.' : 'The revisions share no sampled frequency, so no change is read directly.'}</li>
                )}
              </ul>
            </div>
            <div className="stack" style={{ gap: 8 }}>
              <p className="small muted">
                Change across frequency ({target} minus {base}); below zero means less displacement.
                {c.difference.some((p) => p.interpolated) ? ' Hollow points use a straight-line estimate for a frequency only one revision sampled.' : ''}
              </p>
              {c.difference.length > 0
                ? <DifferenceChart points={c.difference} criterion={criterion} baseLabel={base} targetLabel={target} />
                : <div className="notice">The two revisions cover no common frequency span, so there is no difference curve.</div>}
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function AcrossRevisions({ project, entries, selected, demands, onSelect }) {
  return (
    <section className="card" aria-labelledby="across-title">
      <div className="card-head">
        <div>
          <h3 id="across-title">Across revisions</h3>
          <p>How the peak in the assessed range moved from revision to revision. Lower is better.</p>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Revision</th><th scope="col">Result</th>
              <th scope="col" className="r">Peak ({entries[0]?.result.range_min_hz ?? 0} to {entries[0]?.result.range_max_hz ?? 50} Hz)</th>
              <th scope="col" className="r">At</th><th scope="col" className="r">Change vs previous</th>
              <th scope="col">Trend</th><th scope="col">Demands</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => {
              const r = e.result
              const covering = demands.filter((d) => d.history.some((h) => h.result_id === r.result_id))
              const wasStatus = e.status_change ? e.status_change.split(' -> ')[0] : null
              return (
                <tr key={r.revision} className={`clickable${r.revision === selected ? ' selected' : ''}`} onClick={() => onSelect(r.revision)}>
                  <td><Link to={projectPath(project, r.revision)} onClick={(ev) => { ev.preventDefault(); ev.stopPropagation(); onSelect(r.revision) }}>{r.revision}</Link></td>
                  <td><span className="row" style={{ gap: 6 }}><StatusBadge status={r.status} />{wasStatus && <span className="small muted">(was {wasStatus.toLowerCase()})</span>}</span></td>
                  <td className="r">{mm(r.peak_magnitude_mm)}</td>
                  <td className="r">{hz(r.peak_frequency_hz)}</td>
                  <td className={`r ${changeClass(e.delta_peak_mm)}`}>{e.delta_peak_mm === null ? <span className="muted">{NA}</span> : signedMm(e.delta_peak_mm)}</td>
                  <td><TrendText trend={e.trend} /></td>
                  <td>
                    <span className="chips">
                      {covering.length === 0 && <span className="muted small">none</span>}
                      {covering.map((d) => (
                        <span key={d.id} className="demand-chip">
                          <Link to={`/demands/${d.id}`} onClick={(ev) => ev.stopPropagation()}>#{d.id}</Link>
                          {d.origin?.result_id === r.result_id && <span className="small muted">origin</span>}
                          <DemandStatusBadge status={d.status} />
                        </span>
                      ))}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export default function ProjectPage() {
  const { project } = useParams()
  const [params, setParams] = useSearchParams()
  const { criterion, projects } = useApp()
  const [focus, setFocus] = useState('full')
  const [showOthers, setShowOthers] = useState(true)
  const [showTable, setShowTable] = useState(false)
  const [dialog, setDialog] = useState(false)

  const trace = useApi(() => api.trace(project), [project])
  const entries = trace.data ?? []
  const revisions = entries.map((e) => e.result.revision)
  const revision = params.get('rev') && revisions.includes(params.get('rev')) ? params.get('rev') : revisions[revisions.length - 1]
  const index = revisions.indexOf(revision)
  const defaultBase = index > 0 ? revisions[index - 1] : revisions[1] ?? null
  const base = params.get('base') && params.get('base') !== revision && revisions.includes(params.get('base')) ? params.get('base') : defaultBase

  // Every revision's samples, so the other curves can be drawn behind the selected one.
  const details = useApi(
    () => (trace.data ? Promise.all(trace.data.map((e) => api.result(project, e.result.revision))) : Promise.resolve(null)),
    [project, trace.data],
  )
  const demands = useApi(() => api.demands({ project }), [project])
  const all = details.data ?? []
  const current = all.find((r) => r.revision === revision)
  const baseResult = all.find((r) => r.revision === base)
  const image = (projects.data ?? []).find((p) => p.name === project)?.image_url
  const demandList = demands.data ?? []
  // A demand raised from this very revision wins over an older one that also covers it.
  const active = demandList.filter((d) => d.status !== 'Resolved')
  const covering = active.find((d) => d.origin?.result_id === current?.result_id)
    ?? active.find((d) => d.history.some((h) => h.result_id === current?.result_id))

  const select = (rev) => setParams({ rev }, { replace: true })
  const setBase = (b) => setParams({ rev: revision, base: b }, { replace: true })

  const series = current ? [
    toSeries(current, 'selected'),
    ...(baseResult ? [toSeries(baseResult, 'base')] : []),
    ...(showOthers ? all.filter((r) => r !== current && r !== baseResult).map((r) => toSeries(r, 'other')) : []),
  ] : []
  const tableResults = current ? [...all].filter((r) => series.some((s) => s.key === r.revision)) : []

  return (
    <div className="page">
      <div className="part-head">
        <PartThumb name={project} src={image} large />
        <div className="page-head">
          <nav className="crumbs" aria-label="Breadcrumb"><Link to="/">Overview</Link><span aria-hidden="true">/</span><span>{project}</span></nav>
          <h1>{project}</h1>
          <p className="small">
            {entries.length} revision{entries.length === 1 ? '' : 's'}
            {revision && <> · showing <strong>{revision}</strong>{base && <> compared with <strong>{base}</strong></>}</>}
          </p>
        </div>
      </div>
      <ErrorNotice error={trace.error} onRetry={trace.reload} />

      {entries.length > 0 && (
        <div>
          <Segmented label="Revision" className="tabs" value={revision} onChange={select}
            options={entries.map((e) => ({
              value: e.result.revision,
              label: <><StatusDot status={e.result.status} />{e.result.revision}<span className="peak num">{mm(e.result.peak_magnitude_mm)}</span></>,
            }))} />
        </div>
      )}

      <div className="grid-2">
        <section className="card" aria-labelledby="chart-title">
          <div className="card-head">
            <h3 id="chart-title">Frequency response, {revision}</h3>
            <div className="chart-controls">
              <Segmented label="Frequency range" value={focus} onChange={setFocus}
                options={[{ value: 'full', label: 'Full response' }, { value: 'focus', label: `Focus ${trimNumber(criterion?.range_min_hz ?? 0)} to ${trimNumber(criterion?.range_max_hz ?? 50)} Hz` }]} />
              {entries.length > 2 && (
                <label className="check"><input type="checkbox" checked={showOthers} onChange={(e) => setShowOthers(e.target.checked)} />Other revisions</label>
              )}
              <label className="check"><input type="checkbox" checked={showTable} onChange={(e) => setShowTable(e.target.checked)} />Data table</label>
            </div>
          </div>
          {current ? <ResponseChart criterion={criterion} focus={focus === 'focus'} series={series} />
            : details.error ? <ErrorNotice error={details.error} onRetry={details.reload} />
            : trace.error ? null : <Skeleton height={400} />}
          {showTable && current && <DataTable results={tableResults} />}
          <p className="card-foot">
            Dots are simulated samples; lines between them are drawn straight and are not simulated values.
            Shaded band: the {trimNumber(criterion?.range_min_hz ?? 0)} to {trimNumber(criterion?.range_max_hz ?? 50)} Hz range assessed against the {trimNumber(criterion?.limit_mm ?? 15)} mm limit.
          </p>
        </section>
        {current ? <Assessment result={current} demand={covering} onCreateDemand={() => setDialog(true)} />
          : trace.error ? null : <div className="card"><Skeleton count={6} /></div>}
      </div>

      {base && revision && criterion && (
        <Comparison project={project} revisions={revisions} base={base} target={revision} onBase={setBase} criterion={criterion} />
      )}

      {entries.length > 0 && <AcrossRevisions project={project} entries={entries} selected={revision} demands={demandList} onSelect={select} />}

      {dialog && current && (
        <CreateDemandDialog result={current} onClose={() => setDialog(false)} onCreated={demands.reload} />
      )}
    </div>
  )
}
