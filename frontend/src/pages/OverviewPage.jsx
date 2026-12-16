import { Link } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { useApi } from '../useApi.js'
import { hz, mm, NA, projectPath } from '../format.js'
import { UploadIcon } from '../components/icons.jsx'
import { EmptyState, ErrorNotice, Loading, PartThumb, StatusBadge, TableSkeleton, TrendText } from '../components/ui.jsx'

/** Holds the number's place while the first load runs, so nothing shifts when it arrives. */
const ValueSkeleton = () => <span className="sk" style={{ display: 'inline-block', width: 28, height: 22, verticalAlign: 'middle' }} />

export default function OverviewPage() {
  const { projects } = useApp()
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
  // Each number waits only for its own data; a failed load shows n/a (the error is shown below), not a skeleton forever.
  const value = (request, n) => (request.data ? n : request.error ? NA : <ValueSkeleton />)

  return (
    <div className="page">
      <div className="page-head">
        <h1>Overview</h1>
        <p>Every component in every revision, judged against the review criterion. Select a result to see its response.</p>
      </div>

      <section className="card" aria-label="Summary">
        <div className="summary">
          <div className="summary-item">
            <span className="label">Components not passing in their latest revision</span>
            <span className="value">{value(projects, notPassing)} <span className="of">of {projects.data ? list.length : NA}</span></span>
          </div>
          <div className="summary-item">
            <span className="label">Open demands</span>
            <span className="value">{value(projects, openDemands)}</span>
            <Link className="small" to="/demands?status=Open">View open demands</Link>
          </div>
          <div className="summary-item">
            <span className="label">Files with import problems</span>
            <span className={`value${fileProblems ? ' bad' : ''}`}>{value(files, fileProblems)}</span>
            <Link className="small" to="/imports">{fileProblems ? 'See what went wrong' : 'View imports'}</Link>
          </div>
        </div>
      </section>

      <section className="card" aria-labelledby="matrix-title">
        <div className="card-head">
          <div>
            <h2 id="matrix-title">Assessment matrix</h2>
            <p>Peak in the assessed range and where it occurs. Lower is better; changes of 0.05&nbsp;mm or less count as unchanged.</p>
          </div>
        </div>
        <ErrorNotice error={projects.error} onRetry={projects.reload} />
        <ErrorNotice error={files.error} onRetry={files.reload} />
        <Loading waiting={!projects.data && !projects.error} minHeight={240} skeleton={<TableSkeleton rows={3} cols={[2, 2, 2, 2, 1]} />}>
          {/* A failed load is not "no results": the error above says what happened. */}
          {() => !projects.data ? null : list.length === 0 ? (
            <EmptyState icon={<UploadIcon />} title="No results yet"
              action={<Link className="btn primary" to="/imports">Go to imports</Link>}>
              {fileProblems
                ? `${fileProblems} file${fileProblems === 1 ? '' : 's'} could not be imported. The Imports page lists the reasons.`
                : 'Import the CSV files to fill the database.'}
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Component</th>
                    {revisions.map((r) => <th key={r} scope="col">{r}</th>)}
                    <th scope="col" className="hide-sm">First to latest</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((p) => {
                    const byRev = Object.fromEntries(p.revisions.map((r) => [r.revision, r]))
                    return (
                      <tr key={p.name} className="hoverable">
                        <th scope="row">
                          <Link className="part-cell" to={projectPath(p.name, p.latest?.revision)}>
                            <PartThumb name={p.name} src={p.image_url} />{p.name}
                          </Link>
                        </th>
                        {revisions.map((rev) => {
                          const r = byRev[rev]
                          const failed = failedFiles.has(`${p.name}|${rev}`)
                          return (
                            <td key={rev}>
                              {r ? (
                                <div className="stack tight">
                                  <Link className="cell-link num" to={projectPath(p.name, rev)}
                                    aria-label={`${p.name} ${rev}: ${r.status}, peak ${mm(r.peak_magnitude_mm)} at ${hz(r.peak_frequency_hz)}`}>
                                    <StatusBadge status={r.status} />
                                    <span>{mm(r.peak_magnitude_mm)}</span>
                                    <span className="muted">at {hz(r.peak_frequency_hz)}</span>
                                  </Link>
                                  {failed && <Link to="/imports" className="small bad stacked-link">Re-import failed; last valid import shown</Link>}
                                </div>
                              ) : failed
                                ? <Link to="/imports" className="small bad">Import failed, see Imports</Link>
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
        </Loading>
      </section>
    </div>
  )
}
