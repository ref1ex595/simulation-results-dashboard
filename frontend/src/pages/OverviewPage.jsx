import { Link } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { useApi } from '../useApi.js'
import { hz, mm, projectPath } from '../format.js'
import { ErrorNotice, PartThumb, Skeleton, StatusBadge, TrendText } from '../components/ui.jsx'

export default function OverviewPage() {
  const { criterion, projects } = useApp()
  const files = useApi(() => api.importFiles(), [])
  const list = projects.data ?? []
  const fileList = files.data ?? []

  // A file that exists but failed to import is shown as such, never as "no file".
  const failedFiles = new Set(fileList.filter((f) => f.status === 'error').map((f) => `${f.project}|${f.revision}`))
  const revisions = [...new Set([
    ...list.flatMap((p) => p.revisions.map((r) => r.revision)),
    ...fileList.filter((f) => f.status === 'error' && f.revision).map((f) => f.revision),
  ])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))

  const notPassing = list.filter((p) => p.latest && p.latest.status !== 'PASS').length
  const openDemands = list.reduce((n, p) => n + p.open_demands, 0)
  const fileProblems = fileList.filter((f) => f.status === 'error' || f.status === 'missing').length

  return (
    <div className="page">
      <div className="page-head">
        <h1>Overview</h1>
        <p>Each component&apos;s assessment in every revision. Select a cell to inspect the response.</p>
      </div>

      <div className="kpis">
        <div className="card kpi">
          <span className="label">Components not passing in their latest revision</span>
          <span className="value">{list.length ? notPassing : 'n/a'}<small>of {list.length}</small></span>
        </div>
        <div className="card kpi">
          <span className="label">Open demands</span>
          <Link className="value" to="/demands">{openDemands}</Link>
        </div>
        <div className="card kpi">
          <span className="label">Files with import problems</span>
          {fileProblems ? <Link className="value" to="/imports">{fileProblems}</Link> : <span className="value">0</span>}
        </div>
      </div>

      <section className="card" aria-labelledby="matrix-title">
        <h3 id="matrix-title">Assessment matrix</h3>
        <ErrorNotice error={projects.error} onRetry={projects.reload} />
        <ErrorNotice error={files.error} onRetry={files.reload} />
        {projects.loading && !projects.data ? <Skeleton count={4} /> : list.length === 0 ? (
          <div className="empty">
            <h3>No results yet</h3>
            <p className="muted">
              {fileProblems ? `${fileProblems} file${fileProblems === 1 ? '' : 's'} could not be imported. See Imports for the reasons.` : 'Import the CSV files to fill the database.'}
            </p>
            <Link className="btn primary" to="/imports">Go to imports</Link>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Project / component</th>
                  {revisions.map((r) => <th key={r} scope="col">{r}</th>)}
                  <th scope="col" className="hide-sm">First to latest</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => {
                  const byRev = Object.fromEntries(p.revisions.map((r) => [r.revision, r]))
                  return (
                    <tr key={p.name} className="hoverable">
                      <th scope="row" style={{ background: 'transparent', height: 'auto', borderBottom: 0, fontSize: 14 }}>
                        <Link className="part-cell" to={projectPath(p.name, p.latest?.revision)}>
                          <PartThumb name={p.name} src={p.image_url} />{p.name}
                        </Link>
                      </th>
                      {revisions.map((rev) => {
                        const r = byRev[rev]
                        return (
                          <td key={rev}>
                            {r ? (
                              <>
                                <Link className="cell-link num" to={projectPath(p.name, rev)}
                                  aria-label={`${p.name} ${rev}: ${r.status}, peak ${mm(r.peak_magnitude_mm)} at ${hz(r.peak_frequency_hz)}`}>
                                  <StatusBadge status={r.status} />
                                  <span>{mm(r.peak_magnitude_mm)}</span>
                                  <span className="muted">@ {hz(r.peak_frequency_hz)}</span>
                                </Link>
                                {failedFiles.has(`${p.name}|${rev}`) && (
                                  <div><Link to="/imports" className="small neg">Re-import failed; showing the last valid import</Link></div>
                                )}
                              </>
                            ) : failedFiles.has(`${p.name}|${rev}`)
                              ? <Link to="/imports" className="small">Import failed, see Imports</Link>
                              : <span className="muted small">No file</span>}
                          </td>
                        )
                      })}
                      <td className="hide-sm"><TrendText trend={p.first_to_latest_trend} delta={p.first_to_latest_delta_mm ?? undefined} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="card-foot">
          Values are the peak magnitude within the assessed range and the frequency where it occurs.
          {criterion && ` Lower is better; changes of ${criterion.trend_tolerance_mm} mm or less count as unchanged.`}
        </p>
      </section>
    </div>
  )
}
