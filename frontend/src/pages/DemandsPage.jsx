import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { useApi } from '../useApi.js'
import { comparePath, hz, mm, mmNumber, projectPath, rangeText, trimNumber } from '../format.js'
import CreateDemandDialog from '../components/CreateDemandDialog.jsx'
import { TrayIcon } from '../components/icons.jsx'
import { EmptyState, ErrorNotice, Loading, Menu, Segmented, StatusBadge, TableSkeleton } from '../components/ui.jsx'

export const DEMAND_STATUSES = ['Open', 'In Progress', 'Resolved']

export function OriginText({ demand }) {
  const o = demand.origin
  if (!o) return <span className="muted">Created manually</span>
  return (
    <span className="num">
      <Link to={projectPath(demand.project, o.revision)}>{o.revision}</Link>: {o.status.toLowerCase()}, peak {mm(o.value_mm)} at {hz(o.frequency_hz)}
      <span className="muted"> (limit {trimNumber(o.limit_mm)}&nbsp;mm, {rangeText(o.range_min_hz, o.range_max_hz)})</span>
    </span>
  )
}

export function HistoryChips({ demand }) {
  return (
    <div className="chips">
      {demand.history.map((h) => (
        <Link key={h.revision} to={projectPath(demand.project, h.revision)} className="history-chip"
          aria-label={`${h.revision}: ${h.status.toLowerCase()}, peak ${mm(h.peak_magnitude_mm)}`}>
          <span>{h.revision}</span><StatusBadge status={h.status} /><span className="num">{mmNumber(h.peak_magnitude_mm)}</span>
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
    // The address bar, not `params` (last redraw's copy): two quick clicks must not undo each other.
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const changeStatus = async (demand, status) => {
    try {
      await api.updateDemand(demand.id, { status })
      toast(`Demand ${demand.id} set to ${status}`, 'success')
      demands.reload()
      projectsApi.reload()   // open-demand counts
    } catch (err) {
      toast(`Demand ${demand.id} was not changed: ${err.message} Try again in a moment.`, 'error')
    }
  }

  const list = demands.data ?? []
  const active = Object.entries(filters).filter(([, v]) => v)
  const filterRow = useRef(null)
  // The Clear button disappears once clicked, which would drop keyboard focus to the page top:
  // hand it to the status filter's "All" tab, which is now the selected one.
  const clearFilters = () => {
    filterRow.current?.querySelector('[role="tab"][data-value=""]')?.focus()
    setParams({}, { replace: true })
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Demands</h1>
        <p>Follow-up items linked to the result that triggered them. Each keeps its origin and shows the component in every later revision. Only an engineer resolves a demand; a passing result does not close it.</p>
      </div>

      <section className="card" aria-labelledby="demands-table-title">
        <div className="card-head">
          <div>
            <h2 id="demands-table-title">Engineering follow-up items</h2>
            <p>Filter by status, project or the latest result. The filters are part of the address, so a link keeps them.</p>
          </div>
          <button type="button" className="btn primary"
            onClick={() => (projectNames.length ? setDialog(true) : toast('Import results first: a demand belongs to a project.', 'error'))}>
            New manual demand…
          </button>
        </div>
        <div className="row" ref={filterRow}>
          <Segmented label="Status filter" value={filters.status} onChange={setFilter('status')}
            options={[{ value: '', label: 'All' }, ...DEMAND_STATUSES.map((s) => ({ value: s, label: s }))]} />
          <Menu label="Project filter" value={filters.project} onChange={setFilter('project')}
            buttonLabel={filters.project ? `Project: ${filters.project}` : 'All projects'}
            options={[{ value: '', label: 'All projects' }, ...projectNames.map((p) => ({ value: p, label: p }))]} />
          <Menu label="Latest result filter" value={filters.latest_status} onChange={setFilter('latest_status')}
            buttonLabel={filters.latest_status ? `Latest: ${filters.latest_status.toLowerCase()}` : 'Any latest result'}
            options={[{ value: '', label: 'Any latest result' }, { value: 'PASS', label: 'Latest passes' }, { value: 'FAIL', label: 'Latest fails' }, { value: 'INCONCLUSIVE', label: 'Latest inconclusive' }]} />
          {active.length > 0 && <button type="button" className="btn ghost compact" onClick={clearFilters}>Clear filters</button>}
        </div>
        <ErrorNotice error={demands.error} onRetry={demands.reload} />
        <Loading waiting={!demands.data && !demands.error} minHeight={240} skeleton={<TableSkeleton rows={3} cols={[1, 2, 4, 2, 4, 3, 2]} />}>
          {/* A failed load is not "no demands": the error above says what happened. */}
          {() => !demands.data ? null : list.length === 0 ? (
            <EmptyState icon={<TrayIcon />} title={`No demands ${active.length ? 'match these filters' : 'yet'}`}
              action={active.length ? <button type="button" className="btn outline" onClick={clearFilters}>Clear filters</button> : null}>
              {active.length ? 'Clear a filter to see more.' : 'Open a failed result and choose Create demand.'}
            </EmptyState>
          ) : (
            <div className="table-wrap fit">
              <table>
                <thead>
                  <tr>
                    <th scope="col" className="r">ID</th><th scope="col">Project</th><th scope="col">Description</th>
                    <th scope="col">Status</th><th scope="col" className="col-origin">Origin</th><th scope="col">Result per revision [mm]</th>
                    <th scope="col" className="col-latest">Latest</th><th scope="col"><span className="visually-hidden">Links</span></th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((d) => (
                    <tr key={d.id} className="hoverable">
                      <td className="r"><Link to={`/demands/${d.id}`}>{d.id}</Link></td>
                      <td><Link to={projectPath(d.project)}>{d.project}</Link></td>
                      <td className="col-desc">{d.description}</td>
                      <td>
                        <Menu label={`Status of demand ${d.id}`} value={d.status} onChange={(s) => changeStatus(d, s)}
                          options={DEMAND_STATUSES.map((s) => ({ value: s, label: s }))} />
                      </td>
                      <td className="small col-origin" style={{ minWidth: 220 }}><OriginText demand={d} /></td>
                      <td><HistoryChips demand={d} /></td>
                      <td className="col-latest">{d.latest ? <span className="row tight nowrap">{d.latest.revision}<StatusBadge status={d.latest.status} /></span> : <span className="muted">n/a</span>}</td>
                      <td className="small">
                        <div className="cell-links">
                          <Link to={`/demands/${d.id}`}>Details</Link>
                          {d.origin && d.latest && d.latest.revision !== d.origin.revision && (
                            <Link to={comparePath(d.project, d.origin.revision, d.latest.revision)}>Compare {d.origin.revision} with {d.latest.revision}</Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Loading>
      </section>
      {dialog && <CreateDemandDialog projects={projectNames} onClose={() => setDialog(false)} onCreated={demands.reload} />}
    </div>
  )
}
