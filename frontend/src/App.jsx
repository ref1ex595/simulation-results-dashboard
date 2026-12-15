import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { api } from './api.js'
import { useApi } from './useApi.js'
import { projectPath, trimNumber } from './format.js'
import { WaveIcon } from './components/icons.jsx'
import { StatusDot } from './components/ui.jsx'
import OverviewPage from './pages/OverviewPage.jsx'
import ImportsPage from './pages/ImportsPage.jsx'
import ProjectPage from './pages/ProjectPage.jsx'
import DemandsPage from './pages/DemandsPage.jsx'
import DemandDetailPage from './pages/DemandDetailPage.jsx'

const AppContext = createContext(null)
export const useApp = () => useContext(AppContext)

/** A vertical list of links with one sliding highlight behind the current item. */
function SideNav({ label, title, items, current, className = '' }) {
  const ref = useRef(null)
  const [place, setPlace] = useState(null)
  const placed = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current?.querySelector('[aria-current="page"]')
    setPlace(el ? { y: el.offsetTop, animate: placed.current } : null)
    if (el) placed.current = true
  }, [current, items.length])
  return (
    <nav className={`nav ${className}`} aria-label={label} ref={ref}>
      {title && <div className="nav-title">{title}</div>}
      {place && <span className={`nav-indicator${place.animate ? '' : ' no-anim'}`} style={{ transform: `translateY(${place.y}px)` }} aria-hidden="true" />}
      {items.map((item) => (
        <Link key={item.key} to={item.to} className="nav-item" aria-current={current === item.key ? 'page' : undefined}>
          {item.icon}{item.label}{item.count ? <span className="nav-count" aria-label={`${item.count} open`}>{item.count}</span> : null}
        </Link>
      ))}
    </nav>
  )
}

function Sidebar({ projects }) {
  const { pathname } = useLocation()
  const list = projects ?? []
  const openDemands = list.reduce((n, p) => n + p.open_demands, 0)
  const section = pathname.startsWith('/demands') ? 'demands' : pathname.startsWith('/imports') ? 'imports'
    : pathname === '/' ? 'overview' : null
  const projectMatch = pathname.match(/^\/projects\/([^/]+)/)
  const currentProject = projectMatch ? decodeURIComponent(projectMatch[1]) : null
  return (
    <aside className="sidebar">
      <Link to="/" className="brand">
        <span className="brand-mark"><WaveIcon /></span>
        <span><span className="brand-name">Simulation Review</span><br /><span className="brand-sub">Frequency response</span></span>
      </Link>
      <SideNav label="Main" className="main-nav" current={section} items={[
        { key: 'overview', to: '/', label: 'Overview' },
        { key: 'demands', to: '/demands', label: 'Demands', count: openDemands },
        { key: 'imports', to: '/imports', label: 'Imports' },
      ]} />
      {list.length > 0 && (
        <SideNav label="Projects" title="Projects" className="nav-projects" current={currentProject}
          items={list.map((p) => ({
            key: p.name, to: projectPath(p.name), label: p.name,
            icon: <StatusDot status={p.latest?.status} />,
          }))} />
      )}
    </aside>
  )
}

function CriterionBar({ criterion }) {
  if (!criterion) return <div className="criterion-bar" />
  return (
    <div className="criterion-bar" role="note">
      <span className="tag">Review criterion</span>
      <span>
        Peak displacement at or below <strong>{trimNumber(criterion.limit_mm)} mm</strong> for{' '}
        <strong>{trimNumber(criterion.range_min_hz)} to {trimNumber(criterion.range_max_hz)} Hz</strong> (inclusive).
        Responses above {trimNumber(criterion.range_max_hz)} Hz are shown for context only.
      </span>
      <span className="note">Data-review criterion, not a safety or release assessment</span>
    </div>
  )
}

/** Old /compare links (bookmarks, demand pages) now open the comparison on the project page. */
/** A new project starts with a fresh page, so nothing from the previous project stays on screen. */
function ProjectRoute() {
  const { project } = useParams()
  return <ProjectPage key={project} />
}

function CompareRedirect() {
  const { project } = useParams()
  const [params] = useSearchParams()
  const next = new URLSearchParams()
  if (params.get('target')) next.set('rev', params.get('target'))
  if (params.get('base')) next.set('base', params.get('base'))
  return <Navigate replace to={`/projects/${encodeURIComponent(project)}?${next}`} />
}

export default function App() {
  const criterion = useApi(() => api.criterion(), [])
  const projects = useApi(() => api.projects(), [])
  const [toasts, setToasts] = useState([])

  const toast = useCallback((message, kind = 'info') => {
    const id = Math.random()
    setToasts((t) => [...t.slice(-2), { id, message, kind }])
    // Errors stay until clicked; other messages leave after 4 s.
    if (kind !== 'error') setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000)
  }, [])

  return (
    <AppContext.Provider value={{ criterion: criterion.data, projects, toast }}>
      <div className="shell">
        <Sidebar projects={projects.data} />
        <div className="main">
          <CriterionBar criterion={criterion.data} />
          <main>
            <Routes>
              <Route path="/" element={<OverviewPage />} />
              <Route path="/imports" element={<ImportsPage />} />
              <Route path="/projects/:project" element={<ProjectRoute />} />
              <Route path="/projects/:project/compare" element={<CompareRedirect />} />
              <Route path="/demands" element={<DemandsPage />} />
              <Route path="/demands/:id" element={<DemandDetailPage />} />
              <Route path="*" element={<div className="page"><div className="card empty"><h3>Page not found</h3><Link to="/">Back to the overview</Link></div></div>} />
            </Routes>
          </main>
        </div>
      </div>
      <div className="toast-area" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}
            onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}>
            {t.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  )
}
