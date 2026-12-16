import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { useApi } from '../useApi.js'
import { comparePath, dateTime, hz, mm, mmNumber, projectPath, rangeText, signedMmNumber, trimNumber } from '../format.js'
import { PeakTrendChart } from '../components/LazyCharts.jsx'
import {
  BlockSkeleton, BusyButton, DemandStatusBadge, ErrorNotice, LinesSkeleton, Loading, Menu, StatusBadge, TrendText,
} from '../components/ui.jsx'
import { DEMAND_STATUSES } from './DemandsPage.jsx'

const EVENT_TEXT = {
  created: (e) => `Created: "${e.new_value}"`,
  status: (e) => `Status changed from ${e.old_value} to ${e.new_value}`,
  description: (e) => `Description changed from "${e.old_value}" to "${e.new_value}"`,
}

/** The edit box keeps a draft while you type, so leaving the page by accident loses nothing. */
function useDraft(key) {
  const read = () => { try { return sessionStorage.getItem(key) } catch { return null } }
  const write = (text) => { try { text === null ? sessionStorage.removeItem(key) : sessionStorage.setItem(key, text) } catch { /* storage off */ } }
  return [read, write]
}

function DescriptionCard({ demand, onSave }) {
  const [readDraft, writeDraft] = useDraft(`demand-draft-${demand.id}`)
  const [editing, setEditing] = useState(() => readDraft() !== null)
  const [text, setText] = useState(() => readDraft() ?? demand.description)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(null)   // shown until the reloaded demand arrives, so the old text never flashes back
  const field = useRef(null)
  const editButton = useRef(null)
  const moveFocus = useRef(null)   // 'field' or 'button': only after the user's own click, never on page load

  useEffect(() => { setSaved(null) }, [demand.description])
  useEffect(() => {
    if (moveFocus.current === 'field') field.current?.focus()
    if (moveFocus.current === 'button') editButton.current?.focus()
    moveFocus.current = null
  }, [editing])

  const startEdit = () => { setText(demand.description); setError(''); moveFocus.current = 'field'; setEditing(true) }
  const cancel = () => { writeDraft(null); setError(''); moveFocus.current = 'button'; setEditing(false) }
  const submit = async () => {
    if (saving) return
    const value = text.trim()
    if (value.length < 3) {
      setError('Describe what should be investigated or changed, in a few words.')
      field.current?.focus()
      return
    }
    setSaving(true)
    const ok = await onSave({ description: value })
    setSaving(false)
    if (ok) { writeDraft(null); setSaved(value); moveFocus.current = 'button'; setEditing(false) }
  }

  return (
    <section className="card" aria-labelledby="desc-title">
      <div className="card-head">
        <h2 id="desc-title">What to investigate or change</h2>
        {!editing && <button type="button" ref={editButton} className="btn outline compact" onClick={startEdit}>Edit…</button>}
      </div>
      {editing ? (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); submit() }} noValidate>
          <div className="field">
            <label className="field-label" htmlFor="desc-edit">Description</label>
            <textarea id="desc-edit" ref={field} value={text} aria-invalid={error ? 'true' : undefined} aria-describedby="desc-error"
              onChange={(e) => { setText(e.target.value); writeDraft(e.target.value); setError('') }}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() } }} />
            <div id="desc-error" className={`field-error${error ? ' on' : ''}`} aria-live="polite">{error}</div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn outline" onClick={cancel}>Cancel</button>
            <BusyButton type="submit" busy={saving} busyLabel="Saving…">Save</BusyButton>
          </div>
        </form>
      ) : <p style={{ fontSize: 16, lineHeight: 1.6, maxWidth: '70ch' }}>{saved ?? demand.description}</p>}
    </section>
  )
}

export default function DemandDetailPage() {
  const { id } = useParams()
  const { criterion, toast, projects } = useApp()
  const demand = useApi(() => api.demand(id), [id])
  const d = demand.data?.id === Number(id) ? demand.data : null

  const save = async (body) => {
    try {
      await api.updateDemand(d.id, body)
      toast(`Demand ${d.id} updated`, 'success')
      demand.reload()
      projects.reload()   // open-demand counts
      return true
    } catch (err) {
      toast(`Demand ${d.id} was not saved: ${err.message} Your text is kept; try again.`, 'error')
      return false
    }
  }

  if (demand.error) {
    return (
      <div className="page">
        <ErrorNotice error={demand.error} onRetry={demand.reload} />
        <Link to="/demands">Back to demands</Link>
      </div>
    )
  }

  return (
    <div className="page">
      <Loading waiting={!d} minHeight={600} skeleton={<div className="stack" style={{ gap: 32 }}><LinesSkeleton lines={2} /><div className="grid-2"><BlockSkeleton height={200} /><BlockSkeleton height={200} /></div><BlockSkeleton height={320} /></div>}>
        {() => d && <DemandBody d={d} criterion={criterion} save={save} />}
      </Loading>
    </div>
  )
}

function DemandBody({ d, criterion, save }) {
  const latestPassesButOpen = d.latest?.status === 'PASS' && d.status !== 'Resolved'
  return (
    <div className="stack" style={{ gap: 32 }}>
      <div className="page-head" style={{ maxWidth: 'none' }}>
        <nav className="crumbs" aria-label="Breadcrumb"><Link to="/demands">Demands</Link><span aria-hidden="true">/</span><span aria-current="page">Demand {d.id}</span></nav>
        <div className="row between">
          <h1>Demand {d.id}: {d.project}</h1>
          <div className="row tight">
            <span className="small muted">Status</span>
            <Menu label="Demand status" value={d.status} onChange={(status) => save({ status })}
              options={DEMAND_STATUSES.map((s) => ({ value: s, label: s }))} align="right" />
          </div>
        </div>
        <p className="small">Created {dateTime(d.created_at)}. Last changed {dateTime(d.updated_at)}.</p>
      </div>

      {latestPassesButOpen && (
        <div className="notice info" role="status">
          The latest result ({d.latest.revision}) passes the criterion. The demand stays {d.status} until an engineer confirms the change and resolves it.
        </div>
      )}

      <div className="grid-2">
        <DescriptionCard key={d.id} demand={d} onSave={save} />

        <section className="card" aria-labelledby="origin-title">
          <h2 id="origin-title">Origin</h2>
          {d.origin ? (
            <>
              <dl className="pairs">
                <dt>Revision</dt><dd><Link to={projectPath(d.project, d.origin.revision)}>{d.origin.revision}</Link></dd>
                <dt>Finding</dt><dd><StatusBadge status={d.origin.status} /></dd>
                <dt>Metric</dt><dd>{d.origin.metric}</dd>
                <dt>Value</dt><dd className="num">{mm(d.origin.value_mm)} at {hz(d.origin.frequency_hz)}</dd>
                <dt>Limit</dt><dd className="num">{trimNumber(d.origin.limit_mm)}&nbsp;mm, {rangeText(d.origin.range_min_hz, d.origin.range_max_hz)}</dd>
              </dl>
              {d.origin.source_changed_since && (
                <div className="notice warn">The {d.origin.revision} file was re-imported with different data after this demand was raised. The values above are what the demand was raised on; the history below shows the current data.</div>
              )}
            </>
          ) : <p className="muted">Created manually for {d.project}; no single triggering finding.</p>}
        </section>
      </div>

      <section className="card" aria-labelledby="history-title">
        <div className="card-head">
          <div>
            <h2 id="history-title">{d.project} across revisions</h2>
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
                <th scope="col">Against the origin</th><th scope="col"><span className="visually-hidden">Links</span></th>
              </tr>
            </thead>
            <tbody>
              {d.history.map((h) => (
                <tr key={h.revision} className={`hoverable${h.is_origin ? ' selected' : ''}`}>
                  <td className="nowrap">
                    <Link to={projectPath(d.project, h.revision)}>{h.revision}</Link>
                    {h.is_origin && <span className="small muted"> origin</span>}
                    {d.latest?.revision === h.revision && <span className="small muted"> latest</span>}
                  </td>
                  <td><StatusBadge status={h.status} /></td>
                  <td className="r">{mmNumber(h.peak_magnitude_mm)}</td>
                  <td className="r">{trimNumber(h.peak_frequency_hz)}</td>
                  <td className="r">{signedMmNumber(h.margin_mm)}</td>
                  <td>{h.is_origin ? <span className="muted">origin</span> : <TrendText trend={h.trend_vs_origin} delta={h.delta_vs_origin_mm ?? undefined} />}</td>
                  <td className="r small">{!h.is_origin && d.origin && <Link className="nowrap" to={comparePath(d.project, d.origin.revision, h.revision)}>Compare with {d.origin.revision}</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" aria-labelledby="events-title">
        <h2 id="events-title">Activity</h2>
        <ol className="stack tight small" style={{ paddingLeft: 20 }}>
          {d.events.map((e, i) => <li key={i}><span className="muted">{dateTime(e.at)}</span> {EVENT_TEXT[e.field]?.(e) ?? e.field}</li>)}
        </ol>
        <p className="small muted row tight">Current status <DemandStatusBadge status={d.status} /></p>
      </section>
    </div>
  )
}
