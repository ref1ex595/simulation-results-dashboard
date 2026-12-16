import { useState } from 'react'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { useApi } from '../useApi.js'
import { dateTime } from '../format.js'
import { UploadIcon } from '../components/icons.jsx'
import { BusyButton, EmptyState, ErrorNotice, Loading, StatusDot, TableSkeleton } from '../components/ui.jsx'

const FILE_STATUS = { imported: 'Imported', error: 'Error', missing: 'Missing', new: 'New' }
const FILE_KIND = { imported: 'pass', error: 'fail', missing: 'inconclusive', new: '' }
const ACTION_TEXT = { created: 'New', updated: 'Updated', unchanged: 'Unchanged', failed: 'Failed', missing: 'Missing' }

function FileStatus({ status }) {
  const kind = FILE_KIND[status] ?? ''
  return <span className={`badge ${kind}`}><StatusDot status={kind.toUpperCase()} />{FILE_STATUS[status] ?? status}</span>
}

export default function ImportsPage() {
  const { toast, projects } = useApp()
  const files = useApi(() => api.importFiles(), [])
  const [report, setReport] = useState(null)
  const [running, setRunning] = useState(false)

  const run = async () => {
    setRunning(true)
    try {
      const r = await api.runImport()
      setReport(r)
      files.reload()
      projects.reload()
      const c = r.counts
      toast(`Import finished: ${c.created} new, ${c.updated} updated, ${c.unchanged} unchanged, ${c.failed} failed`, c.failed ? 'error' : 'success')
    } catch (err) {
      toast(`The import did not run: ${err.message} Check that the input folder exists, then try again.`, 'error')
    } finally {
      setRunning(false)
    }
  }

  const list = files.data ?? []
  const lastImport = list.map((f) => f.last_imported_at).filter(Boolean).sort().pop()
  const runProblems = (report?.files ?? []).filter((f) => f.action === 'failed' || f.action === 'missing' || f.warnings.length)

  return (
    <div className="page">
      <div className="page-head">
        <h1>Imports</h1>
        <p>CSV files are read into the database; the dashboard never reads them directly. Each file is fingerprinted (SHA-256): unchanged files are skipped, changed files update their stored result, and bad files are reported without touching the good ones.</p>
      </div>

      <section className="card" aria-labelledby="run-title">
        <div className="card-head">
          <div>
            <h2 id="run-title">Run an import</h2>
            <p>Reads every revision folder in the input directory. Last successful import: {dateTime(lastImport)}.</p>
          </div>
          <BusyButton type="button" onClick={run} busy={running} busyLabel="Importing…">Import CSV files</BusyButton>
        </div>
        {report && (
          <div className="notice info num" role="status">
            This run: {report.counts.created} new, {report.counts.updated} updated, {report.counts.unchanged} unchanged,{' '}
            {report.counts.failed} failed, {report.counts.missing} missing.
          </div>
        )}
        {runProblems.map((f) => (
          <div key={f.file} className={`notice stack tight${f.action === 'failed' ? ' error' : ' warn'}`} role={f.action === 'failed' ? 'alert' : undefined}>
            <div className="row tight"><code>{f.file}</code><strong>{ACTION_TEXT[f.action] ?? f.action}</strong></div>
            <div className="notice-body stack tight">
              {f.problems.map((p, i) => <div key={i}>{p}</div>)}
              {f.warnings.map((w, i) => <div key={`w${i}`}>Warning: {w}</div>)}
              {f.message && f.action !== 'created' && f.action !== 'updated' && <div>{f.message}</div>}
            </div>
          </div>
        ))}
      </section>

      <section className="card" aria-labelledby="files-title">
        <div className="card-head">
          <div>
            <h2 id="files-title">Files on record</h2>
            <p>Every file the importer has seen and how its last import went.</p>
          </div>
        </div>
        <ErrorNotice error={files.error} onRetry={files.reload} />
        <Loading waiting={!files.data && !files.error} minHeight={240} skeleton={<TableSkeleton rows={6} cols={[2, 1, 1, 1, 2]} />}>
          {/* A failed load is not "no files": the error above says what happened. */}
          {() => !files.data ? null : list.length === 0 ? (
            <EmptyState icon={<UploadIcon />} title="No files imported yet">Run an import to read the revision folders.</EmptyState>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">File</th><th scope="col">Revision</th><th scope="col">Project</th>
                    <th scope="col">Status</th><th scope="col" className="hide-sm">Last imported</th><th scope="col">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((f) => (
                    <tr key={f.file} className="hoverable">
                      <td><code>{f.file}</code></td>
                      <td>{f.revision ?? <span className="muted">none</span>}</td>
                      <td>{f.project ?? <span className="muted">none</span>}</td>
                      <td><FileStatus status={f.status} /></td>
                      <td className="hide-sm small nowrap">{dateTime(f.last_imported_at)}</td>
                      <td className="small">
                        {f.problems.length ? f.problems.map((p, i) => <div key={i}>{p}</div>) : f.message ?? <span className="muted">No problems</span>}
                        {f.status === 'error' && f.has_stored_result && <div className="muted">The last valid version is still shown.</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Loading>
      </section>
    </div>
  )
}
