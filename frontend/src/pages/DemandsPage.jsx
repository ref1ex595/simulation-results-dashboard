import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { useApi } from '../useApi.js'
import { comparePath, hz, mm, projectPath, trimNumber } from '../format.js'
import CreateDemandDialog from '../components/CreateDemandDialog.jsx'
import { ErrorNotice, Menu, Segmented, Skeleton, StatusBadge } from '../components/ui.jsx'

export const DEMAND_STATUSES = ['Open', 'In Progress', 'Resolved']

export function OriginText({ demand }) {
  const o = demand.origin
  if (!o) return <span className="muted">Created manually</span>
  return (
    <span className="num">
      <Link to={projectPath(demand.project, o.revision)}>{o.revision}</Link>: {o.status}, peak {mm(o.value_mm)} at {hz(o.frequency_hz)}
      <span className="muted"> (limit {trimNumber(o.limit_mm)} mm, {trimNumber(o.range_min_hz)} to {trimNumber(o.range_max_hz)} Hz)</span>
    </span>
  )
}

export function HistoryChips({ demand }) {
  return (
    <div className="chips">
      {demand.history.map((h) => (
        <Link key={h.revision} to={projectPath(demand.project, h.revision)} className="history-chip" title={`${h.revision}: ${h.status}, ${mm(h.peak_magnitude_mm)}`}>
          <span>{h.revision}</span><StatusBadge status={h.status} /><span className="num">{h.peak_magnitude_mm?.toFixed(1) ?? 'n/a'}</span>
        </Link>
      ))}
    </div>
  )
}

export default function DemandsPage() {
  const { toast, projects: projectsApi } = useApp()
  const [params, setParams] = useSearchParams()
  const [dialog, setDialog] = useState(false)
  const filters = {
    status: params.get('status') || '',
    project: params.get('project') || '',
    latest_status: params.get('latest_status') || '',
  }
  const demands = useApi(() => api.demands(filters), [filters.status, filters.project, filters.latest_status])
  const projectNames = (projectsApi.data ?? []).map((p) => p.name)

  const setFilter = (key) => (value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const changeStatus = async (demand, status) => {
    try {
      await api.updateDemand(demand.id, { status })
      toast(`Demand ${demand.id} set to ${status}`)
      demands.reload()
      projectsApi.reload()   // open-demand counts
    } catch (err) {
      toast(`Could not update demand ${demand.id}: ${err.message}`, 'error')
    }
  }

  const list = demands.data ?? []
  const active = Object.entries(filters).filter(([, v]) => v)

  return (
    <div className="page">
      <div className="page-head">
        <h1>Demands</h1>
        <p>Follow-up items linked to the result that triggered them. Each keeps its origin and shows the component in every later revision. Only an engineer can resolve a demand; a passing result does not close it.</p>
      </div>

      <section className="card" aria-labelledby="demands-table-title">
        <div className="card-head">
          <h3 id="demands-table-title">Engineering follow-up items</h3>
          <button type="button" className="btn primary" onClick={() => setDialog(true)} disabled={!projectNames.length}>New manual demand</button>
        </div>
        <div className="row">
          <Segmented label="Status filter" value={filters.status} onChange={setFilter('status')}
            options={[{ value: '', label: 'All' }, ...DEMAND_STATUSES.map((s) => ({ value: s, label: s }))]} />
          <Menu label="Project filter" value={filters.project} onChange={setFilter('project')}
            buttonLabel={filters.project ? `Project: ${filters.project}` : 'All projects'}
            options={[{ value: '', label: 'All projects' }, ...projectNames.map((p) => ({ value: p, label: p }))]} />
          <Menu label="Latest result filter" value={filters.latest_status} onChange={setFilter('latest_status')}
            buttonLabel={filters.latest_status ? `Latest: ${filters.latest_status.toLowerCase()}` : 'Any latest result'}
            options={[{ value: '', label: 'Any latest result' }, { value: 'PASS', label: 'Latest passes' }, { value: 'FAIL', label: 'Latest fails' }, { value: 'INCONCLUSIVE', label: 'Latest inconclusive' }]} />
          {active.length > 0 && <button type="button" className="btn ghost" onClick={() => setParams({}, { replace: true })}>Clear filters</button>}
        </div>
        <ErrorNotice error={demands.error} onRetry={demands.reload} />
        {demands.loading && !demands.data ? <Skeleton count={3} /> : list.length === 0 ? (
          <div className="empty">
            <h3>No demands {active.length ? 'match these filters' : 'yet'}</h3>
            <p className="muted">{active.length ? 'Clear a filter to see more.' : 'Open a failed result and choose Create demand.'}</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col" className="r">ID</th><th scope="col">Project</th><th scope="col">Description</th>
                  <th scope="col">Status</th><th scope="col">Origin</th><th scope="col">Result per revision [mm]</th>
                  <th scope="col">Latest</th><th scope="col" />
                </tr>
              </thead>
              <tbody>
                {list.map((d) => (
                  <tr key={d.id}>
                    <td className="r"><Link to={`/demands/${d.id}`}>{d.id}</Link></td>
                    <td><Link to={projectPath(d.project)}>{d.project}</Link></td>
                    <td style={{ minWidth: 220 }}>{d.description}</td>
                    <td>
                      <Menu label={`Status of demand ${d.id}`} value={d.status} onChange={(s) => changeStatus(d, s)}
                        options={DEMAND_STATUSES.map((s) => ({ value: s, label: s }))} />
                    </td>
                    <td className="small" style={{ minWidth: 220 }}><OriginText demand={d} /></td>
                    <td><HistoryChips demand={d} /></td>
                    <td>{d.latest ? <span className="row" style={{ gap: 6 }}>{d.latest.revision}<StatusBadge status={d.latest.status} /></span> : <span className="muted">n/a</span>}</td>
                    <td className="small">
                      <div className="stack" style={{ gap: 4 }}>
                        <Link to={`/demands/${d.id}`}>Details</Link>
                        {d.origin && d.latest && d.latest.revision !== d.origin.revision && (
                          <Link to={comparePath(d.project, d.origin.revision, d.latest.revision)}>Compare {d.origin.revision} to {d.latest.revision}</Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {dialog && <CreateDemandDialog projects={projectNames} onClose={() => setDialog(false)} onCreated={demands.reload} />}
    </div>
  )
}
