import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { useApi } from '../useApi.js'
import { comparePath, dateTime, hz, mm, projectPath, trimNumber } from '../format.js'
import CriterionBar from '../components/CriterionBar.jsx'
import CreateDemandDialog from '../components/CreateDemandDialog.jsx'
import { PeakTrendChart, ResponseChart } from '../components/charts.jsx'
import { DemandStatusBadge, ErrorNotice, Segmented, Skeleton, StatusBadge, TrendText } from '../components/ui.jsx'

function ResultSummary({ result, openDemand, onCreateDemand, previousRevision }) {
  const failed = result.status !== 'PASS'
  return (
    <section className="card" aria-labelledby="summary-title">
      <div className="card-head">
        <h3 id="summary-title">{result.revision} summary</h3>
        <StatusBadge status={result.status} />
      </div>
      <div className={`reason${result.status === 'FAIL' ? ' fail' : ''}`}>{result.reason}.</div>
      <div className="metrics">
        <div className="metric">
          <span className="label">Peak, {trimNumber(result.range_min_hz)} to {trimNumber(result.range_max_hz)} Hz</span>
          <span className="value">{mm(result.peak_magnitude_mm)}</span>
          <span className="sub">at {hz(result.peak_frequency_hz)}</span>
        </div>
        <div className="metric">
          <span className="label">Margin to {trimNumber(result.limit_mm)} mm limit</span>
          <span className="value">{result.margin_mm === null ? 'n/a' : `${result.margin_mm >= 0 ? '' : '-'}${Math.abs(result.margin_mm).toFixed(1)} mm`}</span>
          <span className="sub">{result.margin_mm === null ? '' : result.margin_mm >= 0 ? 'below the limit' : 'over the limit'}</span>
        </div>
      </div>
      <dl className="facts small">
        <dt>Samples in range</dt><dd>{result.samples_in_range} of {result.sample_count} ({result.exceedance_count} over the limit)</dd>
        <dt>Whole sweep peak</dt><dd>{mm(result.overall_peak_magnitude_mm)} at {hz(result.overall_peak_frequency_hz)} <span className="muted">(context only)</span></dd>
        <dt>Frequency span</dt><dd>{hz(result.min_frequency_hz)} to {hz(result.max_frequency_hz)}</dd>
        <dt>Source file</dt><dd>{result.source_file}{result.source_status !== 'imported' && <span> ({result.source_status})</span>}</dd>
        <dt>Imported</dt><dd>{dateTime(result.imported_at)}</dd>
      </dl>
      {result.source_status !== 'imported' && result.source_message && (
        <div className="notice error" role="alert">The source file has a problem, so this shows the last valid import: {result.source_message}</div>
      )}
      {result.warnings.map((w) => <div key={w} className="notice">Import warning: {w}</div>)}
      <div className="row">
        {openDemand ? (
          <>
            <span className="small">
              Tracked by <Link to={`/demands/${openDemand.id}`}>demand {openDemand.id}</Link>
              {openDemand.origin && openDemand.origin.revision !== result.revision ? ` (raised on ${openDemand.origin.revision})` : ''}{' '}
              <DemandStatusBadge status={openDemand.status} />
            </span>
            {failed && openDemand.origin?.result_id !== result.result_id && (
              <button type="button" className="btn ghost" onClick={onCreateDemand}>Create separate demand</button>
            )}
          </>
        ) : failed ? (
          <button type="button" className="btn primary" onClick={onCreateDemand}>Create demand</button>
        ) : null}
        {previousRevision && <Link className="small" to={comparePath(result.project, previousRevision, result.revision)}>Compare with {previousRevision}</Link>}
      </div>
    </section>
  )
}

export default function ProjectPage() {
  const { project } = useParams()
  const [params, setParams] = useSearchParams()
  const { criterion } = useApp()
  const [focus, setFocus] = useState('full')
  const [dialog, setDialog] = useState(false)

  const trace = useApi(() => api.trace(project), [project])
  const entries = trace.data ?? []
  const revision = params.get('rev') || entries[entries.length - 1]?.result.revision
  const result = useApi(() => (revision ? api.result(project, revision) : Promise.resolve(null)), [project, revision])
  const demands = useApi(() => api.demands({ project }), [project])

  const current = result.data
  const index = entries.findIndex((e) => e.result.revision === revision)
  const previousRevision = index > 0 ? entries[index - 1].result.revision : null
  // A demand raised on an earlier revision already follows this one (it is in its history),
  // so point to it instead of inviting a replacement demand for every revision.
  const openDemand = (demands.data ?? []).find(
    (d) => d.status !== 'Resolved' && d.history.some((h) => h.result_id === current?.result_id),
  )

  return (
    <div className="page">
      <div className="page-head">
        <nav className="crumbs" aria-label="Breadcrumb"><Link to="/">Results</Link><span aria-hidden="true">/</span><span>{project}</span></nav>
        <h1>{project}</h1>
        <p>Project / component with {entries.length} revision{entries.length === 1 ? '' : 's'} on record.</p>
      </div>
      <CriterionBar />
      <ErrorNotice error={trace.error} onRetry={trace.reload} />

      {entries.length > 0 && (
        <div className="row between">
          <Segmented
            label="Revision"
            value={revision}
            onChange={(rev) => setParams({ rev }, { replace: true })}
            options={entries.map((e) => ({ value: e.result.revision, label: <>{e.result.revision}<span className="muted small">{e.result.status === 'PASS' ? 'pass' : e.result.status === 'FAIL' ? 'fail' : 'n/a'}</span></> }))}
          />
          {entries.length > 1 && (
            <Link className="btn" to={comparePath(project, entries[0].result.revision, entries[entries.length - 1].result.revision)}>Compare revisions</Link>
          )}
        </div>
      )}

      <div className="grid-2">
        <section className="card" aria-labelledby="chart-title">
          <div className="card-head">
            <div>
              <h3 id="chart-title">Frequency response, {revision}</h3>
              <p>Magnitude [mm] against frequency [Hz]. Straight lines join the simulated samples.</p>
            </div>
            <Segmented label="Frequency range" value={focus} onChange={setFocus}
              options={[{ value: 'full', label: 'Full sweep' }, { value: 'focus', label: `0 to ${criterion?.range_max_hz ?? 50} Hz` }]} />
          </div>
          {current ? (
            <ResponseChart
              criterion={criterion}
              focus={focus === 'focus'}
              series={[{
                key: current.revision, label: current.revision, role: 'target', samples: current.samples,
                peak: current.peak_magnitude_mm === null ? null : { f: current.peak_frequency_hz, m: current.peak_magnitude_mm },
              }]}
            />
          ) : result.error ? <ErrorNotice error={result.error} onRetry={result.reload} /> : <Skeleton height={360} />}
        </section>
        {current ? (
          <ResultSummary result={current} openDemand={openDemand} previousRevision={previousRevision} onCreateDemand={() => setDialog(true)} />
        ) : <div className="card"><Skeleton count={5} /></div>}
      </div>

      <section className="card" aria-labelledby="trace-title">
        <div className="card-head">
          <div>
            <h3 id="trace-title">Revision history</h3>
            <p>How the peak in the assessed range moved from revision to revision. Lower is better.</p>
          </div>
        </div>
        <PeakTrendChart criterion={criterion}
          entries={entries.map((e) => ({ revision: e.result.revision, peak: e.result.peak_magnitude_mm, status: e.result.status }))} />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Revision</th><th scope="col">Result</th>
                <th scope="col" className="r">Peak [mm]</th><th scope="col" className="r">At [Hz]</th>
                <th scope="col">Change vs previous</th><th scope="col" className="hide-sm">Status change</th><th scope="col" />
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.result.revision} className={`clickable${e.result.revision === revision ? ' selected' : ''}`}
                  onClick={() => setParams({ rev: e.result.revision }, { replace: true })}>
                  <td><Link to={projectPath(project, e.result.revision)} onClick={(ev) => ev.stopPropagation()}>{e.result.revision}</Link></td>
                  <td><StatusBadge status={e.result.status} /></td>
                  <td className="r">{e.result.peak_magnitude_mm?.toFixed(1) ?? 'n/a'}</td>
                  <td className="r">{e.result.peak_frequency_hz === null ? 'n/a' : trimNumber(e.result.peak_frequency_hz)}</td>
                  <td><TrendText trend={e.trend} delta={e.delta_peak_mm ?? undefined} /></td>
                  <td className="hide-sm">{e.status_change ? e.status_change.replace('->', 'to') : <span className="muted">none</span>}</td>
                  <td className="r">
                    {e.previous_revision && (
                      <Link to={comparePath(project, e.previous_revision, e.result.revision)} onClick={(ev) => ev.stopPropagation()}>
                        Compare with {e.previous_revision}
                      </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" aria-labelledby="demands-title">
        <div className="card-head">
          <div>
            <h3 id="demands-title">Demands for {project}</h3>
            <p>Follow-up items raised for this component, with where they came from.</p>
          </div>
          <Link to={`/demands?project=${encodeURIComponent(project)}`}>Open in demands table</Link>
        </div>
        {(demands.data ?? []).length === 0 ? <p className="muted small">No demands yet. Create one from a failed result above.</p> : (
          <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {demands.data.map((d) => (
              <li key={d.id} className="row between notice">
                <span className="row"><Link to={`/demands/${d.id}`}>Demand {d.id}</Link><DemandStatusBadge status={d.status} /><span>{d.description}</span></span>
                <span className="small muted">{d.origin ? `From ${d.origin.revision}, ${mm(d.origin.value_mm)} at ${hz(d.origin.frequency_hz)}` : 'Created manually'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {dialog && current && <CreateDemandDialog result={current} onClose={() => setDialog(false)} onCreated={demands.reload} />}
    </div>
  )
}
