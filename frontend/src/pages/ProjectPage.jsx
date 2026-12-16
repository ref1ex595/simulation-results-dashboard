import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { useApi } from '../useApi.js'
import { dateTime, hz, mm, mmNumber, NA, projectPath, rangeText, shortHash, signedHz, signedMm, trimNumber } from '../format.js'
import CreateDemandDialog from '../components/CreateDemandDialog.jsx'
import { DifferenceChart, ResponseChart } from '../components/LazyCharts.jsx'
import { ArrowIcon } from '../components/icons.jsx'
import {
  BlockSkeleton, DemandStatusBadge, ErrorNotice, LinesSkeleton, Loading, Menu, PartThumb, Segmented, StatusBadge,
  StatusDot, TableSkeleton, TrendText,
} from '../components/ui.jsx'

const toSeries = (r, role) => ({
  key: r.revision, label: r.revision, role, samples: r.samples,
  peak: r.peak_magnitude_mm === null ? null : { f: r.peak_frequency_hz, m: r.peak_magnitude_mm },
})

/** Lower displacement is better: a negative change is good (green), a positive one bad (red). */
const changeClass = (value, higherIsBetter = false) =>
  value === null || value === undefined || Math.abs(value) < 1e-9 ? '' : (value < 0) !== higherIsBetter ? 'good' : 'bad'

function DataTable({ results }) {
  const freqs = [...new Set(results.flatMap((r) => r.samples.map((s) => s.frequency_hz)))].sort((a, b) => a - b)
  const lookup = results.map((r) => new Map(r.samples.map((s) => [s.frequency_hz, s.magnitude_mm])))
  return (
    <div className="table-wrap scroll">
      <table className="num">
        <thead><tr><th scope="col" className="r">Frequency [Hz]</th>{results.map((r) => <th key={r.revision} scope="col" className="r">{r.revision} [mm]</th>)}</tr></thead>
        <tbody>
          {freqs.map((f) => (
            <tr key={f} className="hoverable">
              <td className="r">{trimNumber(f)}</td>
              {lookup.map((m, i) => <td key={results[i].revision} className="r">{m.has(f) ? mmNumber(m.get(f)) : <span className="muted">not sampled</span>}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Assessment({ result, demand, demands, onCreateDemand }) {
  const failed = result.status !== 'PASS'
  return (
    <section className="card" aria-labelledby="assessment-title">
      <div className="card-head">
        <h2 id="assessment-title">Assessment</h2>
        <span className="small muted">{result.revision}</span>
      </div>
      <div className="stack tight">
        <div><StatusBadge status={result.status} large /></div>
        <p>{result.reason}.</p>
      </div>
      <div className="facts">
        <div className="fact">
          <span className="label">Peak, {rangeText(result.range_min_hz, result.range_max_hz)}</span>
          <span className="big">{mm(result.peak_magnitude_mm)} <span className="at">at {hz(result.peak_frequency_hz)}</span></span>
        </div>
        <div className="fact">
          <span className="label">Margin to the {trimNumber(result.limit_mm)}&nbsp;mm limit</span>
          <span className={`big ${changeClass(result.margin_mm, true)}`}>{signedMm(result.margin_mm)}</span>
        </div>
      </div>
      <dl className="pairs">
        <dt>Full-range peak</dt>
        <dd className="num">{mm(result.overall_peak_magnitude_mm)} at {hz(result.overall_peak_frequency_hz)} <span className="muted small">(context, not assessed)</span></dd>
        <dt>Samples assessed</dt>
        <dd className="num">{result.samples_in_range} of {result.sample_count} <span className="muted small">({result.exceedance_count} over the limit)</span></dd>
        {result.peak_frequency_hz !== null && (
          <>
            <dt>Peak resolution</dt>
            <dd className="num">
              Neighbouring samples at {hz(result.peak_neighbour_below_hz)} and {hz(result.peak_neighbour_above_hz)}
              <div className="small muted">The true resonance peak may lie between samples and be higher.</div>
            </dd>
          </>
        )}
        <dt>Source</dt>
        <dd>
          <code>{result.source_file}</code>
          <div className="small muted"><span className="mono">sha256 {shortHash(result.sha256)}</span>, imported {dateTime(result.imported_at)}</div>
        </dd>
      </dl>
      {result.source_status !== 'imported' && result.source_message && (
        <div className="notice error" role="alert"><span className="notice-body">The source file has a problem, so this shows the last valid import: {result.source_message}</span></div>
      )}
      {result.warnings.map((w) => <div key={w} className="notice warn">Import warning: {w}</div>)}

      <div className="section">
        <h3>Follow-up</h3>
        {/* Until the demand list has loaded, "no demand covers this" would be a guess: say nothing. */}
        {demands.error ? <ErrorNotice error={demands.error} onRetry={demands.reload} />
          : !demands.data ? <p className="small muted" aria-busy="true">Checking demands…</p>
          : demand ? (
          <>
            <p className="small row tight">
              <Link to={`/demands/${demand.id}`}>Demand {demand.id}</Link><DemandStatusBadge status={demand.status} />
              <span>{demand.origin ? `raised from the ${demand.origin.revision} finding, covers this revision.` : 'covers this component.'}</span>
            </p>
            {failed && demand.origin?.result_id !== result.result_id && (
              <div><button type="button" className="btn outline compact" onClick={onCreateDemand}>Create separate demand…</button></div>
            )}
          </>
        ) : failed ? (
          <>
            <p className="small muted">No open demand covers this result yet.</p>
            <div><button type="button" className="btn primary" onClick={onCreateDemand}>Create demand…</button></div>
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
    <section className="card" aria-labelledby="cmp-title">
      <div className="card-head">
        <div>
          <h2 id="cmp-title">Revision comparison</h2>
          <p>{target} against a base revision. Lower displacement is better.</p>
        </div>
        <div className="row tight">
          <span className="small muted">Base</span>
          <Menu label="Base revision" value={base} onChange={onBase} align="right"
            options={revisions.filter((r) => r !== target).map((r) => ({ value: r, label: r }))} />
          <ArrowIcon dir="right" />
          <span className="badge">{target}</span>
        </div>
      </div>
      <ErrorNotice error={cmp.error} onRetry={cmp.reload} />
      <Loading waiting={!c && !cmp.error} minHeight={320} skeleton={<div className="grid-cmp"><TableSkeleton rows={5} cols={[3, 1, 1, 1]} /><BlockSkeleton height={280} /></div>}>
        {() => c && (
          <div className="stack" style={{ gap: 20 }}>
            <div className="row">
              <strong className="row tight">{base} <ArrowIcon dir="right" /> {target}</strong>
              <TrendText trend={c.trend} />
              <span className="row tight"><StatusBadge status={c.base.status} /><ArrowIcon dir="right" /><StatusBadge status={c.target.status} /></span>
            </div>
            {c.note && <div className="notice info">{c.note}</div>}
            <div className="grid-cmp">
              <div className="stack">
                <div className="table-wrap">
                  <table className="num">
                    <thead><tr><th scope="col">Metric</th><th scope="col" className="r">{base}</th><th scope="col" className="r">{target}</th><th scope="col" className="r">Change</th></tr></thead>
                    <tbody>
                      <tr><td>Peak, {rangeText(criterion.range_min_hz, criterion.range_max_hz)}</td><td className="r">{mm(c.base.peak_magnitude_mm)}</td><td className="r">{mm(c.target.peak_magnitude_mm)}</td><td className={`r ${changeClass(c.delta_peak_mm)}`}>{signedMm(c.delta_peak_mm)}</td></tr>
                      <tr><td>Peak frequency</td><td className="r">{hz(c.base.peak_frequency_hz)}</td><td className="r">{hz(c.target.peak_frequency_hz)}</td><td className="r">{signedHz(c.peak_frequency_shift_hz)}</td></tr>
                      <tr><td>Margin to limit</td><td className="r">{signedMm(c.base.margin_mm)}</td><td className="r">{signedMm(c.target.margin_mm)}</td><td className={`r ${changeClass(c.delta_margin_mm, true)}`}>{signedMm(c.delta_margin_mm)}</td></tr>
                      <tr><td>Peak, full response</td><td className="r">{mm(c.base.overall_peak_magnitude_mm)}</td><td className="r">{mm(c.target.overall_peak_magnitude_mm)}</td><td className={`r ${changeClass(c.delta_overall_peak_mm)}`}>{signedMm(c.delta_overall_peak_mm)}</td></tr>
                      <tr><td>Samples over the limit</td><td className="r">{c.base.exceedance_count}</td><td className="r">{c.target.exceedance_count}</td><td className="r" /></tr>
                    </tbody>
                  </table>
                </div>
                <ul className="small stack tight" style={{ paddingLeft: 18 }}>
                  {c.largest_decrease && <li>Largest decrease at a shared sample: <strong className="num">{signedMm(c.largest_decrease.delta_mm)}</strong> at {hz(c.largest_decrease.frequency_hz)}</li>}
                  {c.largest_increase && <li>Largest increase at a shared sample: <strong className="num">{signedMm(c.largest_increase.delta_mm)}</strong> at {hz(c.largest_increase.frequency_hz)}</li>}
                  {!c.largest_decrease && !c.largest_increase && (
                    <li>{commonSamples ? 'No change at the frequencies both revisions sampled.' : 'The revisions share no sampled frequency, so no change is read directly.'}</li>
                  )}
                </ul>
              </div>
              <div className="stack tight">
                <p className="small muted">
                  Change across frequency ({target} minus {base}); below zero means less displacement.
                  {c.difference.some((p) => p.interpolated) ? ' Hollow points use a straight-line estimate for a frequency only one revision sampled.' : ''}
                </p>
                {c.difference.length > 0
                  ? <DifferenceChart points={c.difference} criterion={criterion} baseLabel={base} targetLabel={target} />
                  : <div className="notice">The two revisions cover no common frequency span, so there is no difference curve.</div>}
              </div>
            </div>
          </div>
        )}
      </Loading>
    </section>
  )
}

function AcrossRevisions({ project, entries, selected, demands, demandsKnown, onSelect }) {
  return (
    <section className="card" aria-labelledby="across-title">
      <div className="card-head">
        <div>
          <h2 id="across-title">Across revisions</h2>
          <p>How the peak in the assessed range moved from revision to revision. Lower is better.</p>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Revision</th><th scope="col">Result</th>
              <th scope="col" className="r">Peak [mm]</th>
              <th scope="col" className="r">At [Hz]</th><th scope="col" className="r">Change vs previous</th>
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
                  <td><span className="row tight"><StatusBadge status={r.status} />{wasStatus && <span className="small muted">(was {wasStatus.toLowerCase()})</span>}</span></td>
                  <td className="r">{mmNumber(r.peak_magnitude_mm)}</td>
                  <td className="r">{trimNumber(r.peak_frequency_hz)}</td>
                  <td className={`r ${changeClass(e.delta_peak_mm)}`}>{e.delta_peak_mm === null ? <span className="muted">{NA}</span> : signedMm(e.delta_peak_mm)}</td>
                  <td><TrendText trend={e.trend} /></td>
                  <td>
                    <span className="chips demand-rows">
                      {covering.length === 0 && <span className="muted small">{demandsKnown ? 'none' : NA}</span>}
                      {covering.map((d) => (
                        <span key={d.id} className="row tight small">
                          <Link to={`/demands/${d.id}`} onClick={(ev) => ev.stopPropagation()}>Demand {d.id}</Link>
                          {d.origin?.result_id === r.result_id && <span className="muted">origin</span>}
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
  const [dialog, setDialog] = useState(false)

  // View state lives in the URL, so refresh, Back/Forward and a shared link land on the same view.
  const focus = params.get('range') === 'focus'
  const showOthers = params.get('others') !== 'hide'
  const showTable = params.get('table') === 'show'
  // Start from the address bar, not `params`: `params` is the copy from the last redraw, so a
  // second quick click (before the redraw) undid the first one (seen: range=focus came back).
  const setParam = (key, value) => {
    const next = new URLSearchParams(window.location.search)
    if (value === null) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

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

  const select = (rev) => {
    const next = new URLSearchParams(window.location.search)   // see setParam
    next.set('rev', rev)
    next.delete('base')
    setParams(next, { replace: true })
  }

  const series = current ? [
    toSeries(current, 'selected'),
    ...(baseResult ? [toSeries(baseResult, 'base')] : []),
    ...(showOthers ? all.filter((r) => r !== current && r !== baseResult).map((r) => toSeries(r, 'other')) : []),
  ] : []
  const tableResults = current ? all.filter((r) => series.some((s) => s.key === r.revision)) : []
  // Stop waiting on an error, and when the project has no revisions at all (nothing will arrive).
  const waitingDetail = !current && !details.error && !trace.error && !(trace.data && entries.length === 0)

  return (
    <div className="page">
      <div className="part-head">
        <PartThumb name={project} src={image} large />
        <div className="page-head">
          <nav className="crumbs" aria-label="Breadcrumb"><Link to="/">Overview</Link><span aria-hidden="true">/</span><span aria-current="page">{project}</span></nav>
          <h1>{project}</h1>
          <p className="small">
            {entries.length} revision{entries.length === 1 ? '' : 's'}
            {revision && <>, showing <strong>{revision}</strong>{base && <> against <strong>{base}</strong></>}</>}
          </p>
        </div>
      </div>
      <ErrorNotice error={trace.error} onRetry={trace.reload} />

      {entries.length > 0 && (
        <div>
          <Segmented label="Revision" className="tabs" value={revision} onChange={select}
            options={entries.map((e) => ({
              value: e.result.revision,
              label: <><StatusDot status={e.result.status} label />{e.result.revision}<span className="peak"><span className="visually-hidden">, peak </span>{mm(e.result.peak_magnitude_mm)}</span></>,
            }))} />
        </div>
      )}

      <div className="grid-2">
        <section className="card" aria-labelledby="chart-title">
          <div className="card-head">
            <h2 id="chart-title">Frequency response{revision ? `, ${revision}` : ''}</h2>
            <div className="chart-controls">
              <Segmented label="Frequency range" value={focus ? 'focus' : 'full'} onChange={(v) => setParam('range', v === 'focus' ? 'focus' : null)}
                options={[{ value: 'full', label: 'Full response' }, { value: 'focus', label: `Focus ${rangeText(criterion?.range_min_hz ?? 0, criterion?.range_max_hz ?? 50)}` }]} />
              {entries.length > 2 && (
                <label className="check"><input type="checkbox" checked={showOthers} onChange={(e) => setParam('others', e.target.checked ? null : 'hide')} />Other revisions</label>
              )}
              <label className="check"><input type="checkbox" checked={showTable} onChange={(e) => setParam('table', e.target.checked ? 'show' : null)} />Data table</label>
            </div>
          </div>
          {details.error && <ErrorNotice error={details.error} onRetry={details.reload} />}
          <Loading waiting={waitingDetail} minHeight={432} skeleton={<BlockSkeleton height={432} />}>
            {() => current && (
              <div className="stack">
                <ResponseChart criterion={criterion} focus={focus} series={series} />
                {showTable && <DataTable results={tableResults} />}
              </div>
            )}
          </Loading>
          <p className="card-foot">
            Dots are simulated samples; lines between them are drawn straight and are not simulated values.
            Shaded band: the {rangeText(criterion?.range_min_hz ?? 0, criterion?.range_max_hz ?? 50)} range assessed against the {trimNumber(criterion?.limit_mm ?? 15)}&nbsp;mm limit.
          </p>
        </section>
        <Loading waiting={waitingDetail} minHeight={480} skeleton={<div className="card"><LinesSkeleton lines={6} /></div>}>
          {() => current && <Assessment result={current} demand={covering} demands={demands} onCreateDemand={() => setDialog(true)} />}
        </Loading>
      </div>

      {base && revision && criterion && (
        <Comparison project={project} revisions={revisions} base={base} target={revision} criterion={criterion}
          onBase={(b) => setParam('base', b)} />
      )}

      {entries.length > 0 && <AcrossRevisions project={project} entries={entries} selected={revision} demands={demandList} demandsKnown={!!demands.data} onSelect={select} />}

      {dialog && current && (
        <CreateDemandDialog result={current} onClose={() => setDialog(false)} onCreated={demands.reload} />
      )}
    </div>
  )
}
