import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { useApi } from '../useApi.js'
import { comparePath, dateTime, hz, mm, projectPath, signedMm, trimNumber } from '../format.js'
import { PeakTrendChart } from '../components/charts.jsx'
import { DemandStatusBadge, ErrorNotice, Menu, Skeleton, StatusBadge, TrendText } from '../components/ui.jsx'
import { DEMAND_STATUSES } from './DemandsPage.jsx'

const EVENT_TEXT = {
  created: (e) => `Created: "${e.new_value}"`,
  status: (e) => `Status changed from ${e.old_value} to ${e.new_value}`,
  description: (e) => `Description changed from "${e.old_value}" to "${e.new_value}"`,
}

export default function DemandDetailPage() {
  const { id } = useParams()
  const { criterion, toast, projects } = useApp()
  const demand = useApi(() => api.demand(id), [id])
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const d = demand.data

  const save = async (body) => {
    setSaving(true)
    try {
      await api.updateDemand(d.id, body)
      toast(`Demand ${d.id} updated`)
      setEditing(false)
      demand.reload()
      projects.reload()   // open-demand counts
    } catch (err) {
      toast(`Could not save: ${err.message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  if (demand.error) return <div className="page"><ErrorNotice error={demand.error} onRetry={demand.reload} /><Link to="/demands">Back to demands</Link></div>
  if (!d) return <div className="page"><Skeleton height={40} /><Skeleton height={240} count={2} /></div>

  const latestPassesButOpen = d.latest?.status === 'PASS' && d.status !== 'Resolved'

  return (
    <div className="page">
      <div className="page-head">
        <nav className="crumbs" aria-label="Breadcrumb"><Link to="/demands">Demands</Link><span aria-hidden="true">/</span><span>Demand {d.id}</span></nav>
        <div className="row between">
          <h1>Demand {d.id}: {d.project}</h1>
          <Menu label="Demand status" value={d.status} onChange={(status) => save({ status })}
            buttonLabel={<span className="row" style={{ gap: 8 }}><span className="caption">Status</span>{d.status}</span>}
            options={DEMAND_STATUSES.map((s) => ({ value: s, label: s }))} align="right" />
        </div>
        <p className="muted small">Created {dateTime(d.created_at)}. Last changed {dateTime(d.updated_at)}.</p>
      </div>

      {latestPassesButOpen && (
        <div className="notice" role="status">
          The latest result ({d.latest.revision}) passes the criterion. The demand stays {d.status} until an engineer confirms the change and resolves it.
        </div>
      )}

      <div className="grid-2">
        <section className="card" aria-labelledby="desc-title">
          <div className="card-head">
            <h3 id="desc-title">What to investigate or change</h3>
            {!editing && <button type="button" className="btn" onClick={() => { setText(d.description); setEditing(true) }}>Edit</button>}
          </div>
          {editing ? (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 3) save({ description: text.trim() }) }}>
              <label className="field">Description<textarea value={text} onChange={(e) => setText(e.target.value)} autoFocus /></label>
              <div className="field-error">{text.trim().length < 3 ? 'Write at least a few words.' : ''}</div>
              <div className="dialog-actions">
                <button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button>
                <button type="submit" className="btn primary" disabled={saving || text.trim().length < 3}>{saving ? 'Saving…' : 'Save'}</button>
              </div>
            </form>
          ) : <p style={{ fontSize: 16, lineHeight: 1.6 }}>{d.description}</p>}
        </section>

        <section className="card" aria-labelledby="origin-title">
          <h3 id="origin-title">Origin</h3>
          {d.origin ? (
            <>
              <dl className="facts small">
                <dt>Project</dt><dd><Link to={projectPath(d.project)}>{d.project}</Link></dd>
                <dt>Revision</dt><dd><Link to={projectPath(d.project, d.origin.revision)}>{d.origin.revision}</Link></dd>
                <dt>Finding</dt><dd><StatusBadge status={d.origin.status} /></dd>
                <dt>Metric</dt><dd>{d.origin.metric}</dd>
                <dt>Value</dt><dd>{mm(d.origin.value_mm)} at {hz(d.origin.frequency_hz)}</dd>
                <dt>Limit</dt><dd>{trimNumber(d.origin.limit_mm)} mm, {trimNumber(d.origin.range_min_hz)} to {trimNumber(d.origin.range_max_hz)} Hz</dd>
              </dl>
              {d.origin.source_changed_since && (
                <div className="notice error">The {d.origin.revision} file was re-imported with different data after this demand was raised. The values above are what the demand was raised on; the history below shows the current data.</div>
              )}
              <Link className="small" to={projectPath(d.project, d.origin.revision)}>Open the originating result</Link>
            </>
          ) : <p className="muted">Created manually for {d.project}; no single triggering finding.</p>}
        </section>
      </div>

      <section className="card" aria-labelledby="history-title">
        <div className="card-head">
          <div>
            <h3 id="history-title">{d.project} across revisions</h3>
            <p>{d.origin ? `From the origin revision ${d.origin.revision} onwards.` : 'All revisions on record.'} New revisions appear here after each import.</p>
          </div>
        </div>
        <PeakTrendChart criterion={criterion} entries={d.history.map((h) => ({ revision: h.revision, peak: h.peak_magnitude_mm, status: h.status }))} />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Revision</th><th scope="col">Result</th><th scope="col" className="r">Peak [mm]</th>
                <th scope="col" className="r">At [Hz]</th><th scope="col" className="r">Margin [mm]</th>
                <th scope="col">Vs origin</th><th scope="col" />
              </tr>
            </thead>
            <tbody>
              {d.history.map((h) => (
                <tr key={h.revision} className={h.is_origin ? 'selected' : ''}>
                  <td><Link to={projectPath(d.project, h.revision)}>{h.revision}</Link>{h.is_origin && <span className="caption muted"> origin</span>}{d.latest?.revision === h.revision && <span className="caption muted"> latest</span>}</td>
                  <td><StatusBadge status={h.status} /></td>
                  <td className="r">{h.peak_magnitude_mm?.toFixed(1) ?? 'n/a'}</td>
                  <td className="r">{h.peak_frequency_hz === null ? 'n/a' : trimNumber(h.peak_frequency_hz)}</td>
                  <td className="r">{h.margin_mm === null ? 'n/a' : signedMm(h.margin_mm)}</td>
                  <td>{h.is_origin ? <span className="muted">origin</span> : <TrendText trend={h.trend_vs_origin} delta={h.delta_vs_origin_mm ?? undefined} />}</td>
                  <td className="r small">{!h.is_origin && d.origin && <Link to={comparePath(d.project, d.origin.revision, h.revision)}>Compare with {d.origin.revision}</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" aria-labelledby="events-title">
        <h3 id="events-title">Activity</h3>
        <ol className="stack small" style={{ margin: 0, paddingLeft: 20 }}>
          {d.events.map((e, i) => <li key={i}><span className="muted">{dateTime(e.at)}</span> {EVENT_TEXT[e.field]?.(e) ?? e.field}</li>)}
        </ol>
        <p className="small muted">Current status: <DemandStatusBadge status={d.status} /></p>
      </section>
    </div>
  )
}
