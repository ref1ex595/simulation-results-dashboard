import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { useApi } from '../useApi.js'
import { dateTime, hz, mm, projectPath } from '../format.js'
import CriterionBar from '../components/CriterionBar.jsx'
import { ErrorNotice, Skeleton, StatusBadge, TrendText } from '../components/ui.jsx'

function ImportPanel({ files, onImported }) {
  const { toast } = useApp()
  const [report, setReport] = useState(null)
  const [running, setRunning] = useState(false)

  const run = async () => {
    setRunning(true)
    try {
      const r = await api.runImport()
      setReport(r)
      files.reload()
      onImported()
      const c = r.counts
      toast(`Import finished: ${c.created} new, ${c.updated} updated, ${c.unchanged} unchanged, ${c.failed} failed`, c.failed ? 'error' : 'info')
    } catch (err) {
      toast(`Import failed: ${err.message}`, 'error')
    } finally {
      setRunning(false)
    }
  }

  const problems = (report?.files ?? []).filter((f) => f.action === 'failed' || f.action === 'missing' || f.warnings.length)
  const storedProblems = report ? [] : (files.data ?? []).filter((f) => f.status !== 'imported')
  const lastImport = (files.data ?? []).map((f) => f.last_imported_at).filter(Boolean).sort().pop()

  return (
    <section className="card" aria-labelledby="import-title">
      <div className="card-head">
        <div>
          <h3 id="import-title">CSV import</h3>
          <p>Reads every revision folder in the input directory. Unchanged files are skipped, changed files replace their stored data.</p>
        </div>
        <button type="button" className="btn primary" onClick={run} disabled={running}>{running ? 'Importing…' : 'Import CSV files'}</button>
      </div>
      <div className="row small">
        <span className="muted">Last successful import:</span><span>{dateTime(lastImport)}</span>
        {report && (
          <span className="num">
            This run: {report.counts.created} new, {report.counts.updated} updated, {report.counts.unchanged} unchanged,{' '}
            {report.counts.failed} failed, {report.counts.missing} missing
          </span>
        )}
      </div>
      {[...problems, ...storedProblems].map((f) => (
        <div key={f.file} className="notice error stack" role="alert">
          <div className="row"><strong>{f.file}</strong><span className="badge neutral">{f.action ?? f.status}</span></div>
          {(f.problems?.length ? f.problems : f.message ? [f.message] : []).map((p, i) => <div key={i}>{p}</div>)}
          {f.has_stored_result && f.status === 'error' && <div className="muted">The last valid version of this file is still shown.</div>}
          {f.warnings?.map((w, i) => <div key={`w${i}`}>Warning: {w}</div>)}
          {f.action && f.message && f.action !== 'created' && f.action !== 'updated' && <div className="muted">{f.message}</div>}
        </div>
      ))}
    </section>
  )
}

export default function OverviewPage() {
  const projects = useApi(() => api.projects(), [])
  const files = useApi(() => api.importFiles(), [])
  const { criterion } = useApp()
  const navigate = useNavigate()
  const list = projects.data ?? []
  // A file that exists but failed to import is shown as such, never as "no file".
  const failedFiles = new Set((files.data ?? []).filter((f) => f.status === 'error').map((f) => `${f.project}|${f.revision}`))
  const revisions = [...new Set([
    ...list.flatMap((p) => p.revisions.map((r) => r.revision)),
    ...(files.data ?? []).filter((f) => f.status === 'error' && f.revision).map((f) => f.revision),
  ])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))

  return (
    <div className="page">
      <div className="page-head">
        <h1>Simulation results</h1>
        <p>Every project (component) and revision, judged against the review criterion. Select a cell to inspect that result.</p>
      </div>
      <CriterionBar />
      <section className="card" aria-labelledby="matrix-title">
        <div className="card-head">
          <div>
            <h3 id="matrix-title">Status by revision</h3>
            <p>Peak magnitude within the assessed range, and the frequency where it occurs.</p>
          </div>
        </div>
        <ErrorNotice error={projects.error} onRetry={projects.reload} />
        {projects.loading && !projects.data ? <Skeleton count={4} /> : list.length === 0 ? (
          <div className="empty">
            <h3>No results yet</h3>
            <p className="muted">Import the CSV files to fill the database.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Project</th>
                  {revisions.map((r) => <th key={r} scope="col">{r}</th>)}
                  <th scope="col">First to latest</th>
                  <th scope="col" className="r">Open demands</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => {
                  const byRev = Object.fromEntries(p.revisions.map((r) => [r.revision, r]))
                  const latest = p.latest
                  return (
                    <tr key={p.name}>
                      <th scope="row" style={{ background: 'transparent', height: 'auto' }}>
                        <Link to={projectPath(p.name, latest?.revision)}>{p.name}</Link>
                      </th>
                      {revisions.map((rev) => {
                        const r = byRev[rev]
                        return (
                          <td key={rev}>
                            {r ? (
                              <button type="button" className="btn ghost" style={{ height: 'auto', padding: '6px 8px', display: 'grid', gap: 4, justifyItems: 'start' }}
                                onClick={() => navigate(projectPath(p.name, rev))} aria-label={`${p.name} ${rev}: ${r.status}, peak ${mm(r.peak_magnitude_mm)} at ${hz(r.peak_frequency_hz)}`}>
                                <StatusBadge status={r.status} />
                                <span className="num small">{mm(r.peak_magnitude_mm)} @ {hz(r.peak_frequency_hz)}</span>
                              </button>
                            ) : failedFiles.has(`${p.name}|${rev}`)
                              ? <a href="#import-title" className="small">Import failed, see below</a>
                              : <span className="muted small">No file</span>}
                          </td>
                        )
                      })}
                      <td><TrendText trend={p.first_to_latest_trend} delta={p.first_to_latest_delta_mm ?? undefined} /></td>
                      <td className="r">{p.open_demands ? <Link to={`/demands?project=${encodeURIComponent(p.name)}`}>{p.open_demands}</Link> : 0}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <ImportPanel files={files} onImported={projects.reload} />
      {criterion && (
        <p className="small muted">
          Lower peak magnitude is treated as better. Changes of {criterion.trend_tolerance_mm} mm or less count as unchanged.
        </p>
      )}
    </div>
  )
}
