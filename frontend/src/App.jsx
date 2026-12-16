import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigationType, useParams, useSearchParams } from 'react-router-dom'
import { api } from './api.js'
import { useApi } from './useApi.js'
import { useTheme } from './theme.js'
import { projectPath, rangeText, trimNumber } from './format.js'
import { CrossIcon, MonitorIcon, MoonIcon, SunIcon, TrayIcon, WaveIcon } from './components/icons.jsx'
import { EmptyState, Menu, StatusDot, useSlidingIndicator } from './components/ui.jsx'
import { preloadCharts } from './components/LazyCharts.jsx'
import OverviewPage from './pages/OverviewPage.jsx'
import ImportsPage from './pages/ImportsPage.jsx'
import ProjectPage from './pages/ProjectPage.jsx'
import DemandsPage from './pages/DemandsPage.jsx'
import DemandDetailPage from './pages/DemandDetailPage.jsx'

const AppContext = createContext(null)
export const useApp = () => useContext(AppContext)

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const update = () => setMatches(m.matches)
    m.addEventListener('change', update)
    return () => m.removeEventListener('change', update)
  }, [query])
  return matches
}

/** Safari has no requestIdleCallback. */
const whenIdle = (cb) => ('requestIdleCallback' in window ? window.requestIdleCallback(cb, { timeout: 2000 }) : setTimeout(cb, 200))

/**
 * A list of links with one sliding bubble behind the current item. The bubble lives inside
 * the same container as the links, so it scrolls with them. On a phone the list runs
 * sideways and the bubble stretches to each item's width instead.
 */
function SideNav({ label, title, items, current, className = '', horizontal = false }) {
  const ref = useRef(null)
  const place = useSlidingIndicator(ref, '[aria-current="page"]', `${current}|${items.map((i) => i.key).join()}`, { horizontalScale: horizontal })
  return (
    <nav className={`nav ${className}`} aria-label={label} ref={ref}>
      {title && <div className="nav-title">{title}</div>}
      {place && (
        <span className={`nav-indicator${horizontal ? ' horizontal' : ''}${place.animate ? '' : ' no-anim'}`}
          style={{ transform: place.transform }} aria-hidden="true" />
      )}
      {items.map((item) => (
        <Link key={item.key} to={item.to} className="nav-item" aria-current={current === item.key ? 'page' : undefined}>
          {item.icon}{item.label}
          {/* aria-label on a plain span is ignored by most screen readers: spell it out in hidden text. */}
          {item.count ? <span className="nav-count"><span className="visually-hidden">, </span>{item.count}<span className="visually-hidden"> open</span></span> : null}
        </Link>
      ))}
    </nav>
  )
}

const THEME_OPTIONS = [
  { value: 'system', label: <><MonitorIcon /><span className="theme-word">System</span></> },
  { value: 'light', label: <><SunIcon /><span className="theme-word">Light</span></> },
  { value: 'dark', label: <><MoonIcon /><span className="theme-word">Dark</span></> },
]

function Sidebar({ projects, themeChoice, setThemeChoice }) {
  const { pathname } = useLocation()
  // Same width as the sidebar-to-top-bar switch in styles.css: below it the 240 px sidebar
  // left too little room for the tables (they scrolled sideways at 901-1140 px).
  const narrow = useMediaQuery('(max-width: 1200px)')
  const list = projects ?? []
  const openDemands = list.reduce((n, p) => n + p.open_demands, 0)
  const section = pathname.startsWith('/demands') ? 'demands' : pathname.startsWith('/imports') ? 'imports'
    : pathname === '/' ? 'overview' : null
  const projectMatch = pathname.match(/^\/projects\/([^/]+)/)
  const currentProject = projectMatch ? decodeURIComponent(projectMatch[1]) : null
  const theme = THEME_OPTIONS.find((o) => o.value === themeChoice) ?? THEME_OPTIONS[0]
  return (
    <aside className="sidebar">
      <Link to="/" className="brand" aria-label="Simulation Review, overview">
        <WaveIcon size={24} />
        <span className="brand-text"><span className="brand-name">Simulation Review</span><span className="brand-sub">Frequency response</span></span>
      </Link>
      <SideNav label="Main" className="main-nav" current={section} horizontal={narrow} items={[
        { key: 'overview', to: '/', label: 'Overview' },
        { key: 'demands', to: '/demands', label: 'Demands', count: openDemands },
        { key: 'imports', to: '/imports', label: 'Imports' },
      ]} />
      {list.length > 0 && !narrow && (
        <SideNav label="Projects" title="Projects" className="nav-projects" current={currentProject}
          items={list.map((p) => ({ key: p.name, to: projectPath(p.name), label: p.name, icon: <StatusDot status={p.latest?.status} label /> }))} />
      )}
      <div className="sidebar-foot">
        <span className="caption muted">Theme</span>
        <Menu label="Colour theme" value={themeChoice} onChange={setThemeChoice} options={THEME_OPTIONS}
          className="btn ghost compact" align={narrow ? 'right' : 'left'}
          buttonLabel={<span className="row tight">{theme.label}</span>} />
      </div>
    </aside>
  )
}

function CriterionBar({ request }) {
  const criterion = request.data
  // Without the criterion no chart can draw its limit, so say so and offer a retry (it was a blank bar).
  if (request.error) {
    return (
      <div className="criterion-bar" role="alert">
        <span className="label">Review criterion</span>
        <span>Could not load the criterion, so charts and comparisons are hidden. {request.error.message}</span>
        <button type="button" className="btn outline compact" onClick={request.reload}>Try again</button>
      </div>
    )
  }
  if (!criterion) return <div className="criterion-bar" />
  return (
    <div className="criterion-bar" role="note" aria-label="Review criterion">
      <span className="label">Review criterion</span>
      <span>
        Peak displacement at or below <strong>{trimNumber(criterion.limit_mm)}&nbsp;mm</strong> from{' '}
        <strong>{rangeText(criterion.range_min_hz, criterion.range_max_hz)}</strong> (inclusive).
        Above {trimNumber(criterion.range_max_hz)}&nbsp;Hz is shown for context only.
      </span>
      <span className="note">A data-review check, not a safety or release assessment</span>
    </div>
  )
}

/** A new project starts with a fresh page, so nothing from the previous project stays on screen. */
function ProjectRoute() {
  const { project } = useParams()
  return <ProjectPage key={project} />
}

/** Old /compare links (bookmarks, demand pages) now open the comparison on the project page. */
function CompareRedirect() {
  const { project } = useParams()
  const [params] = useSearchParams()
  const next = new URLSearchParams()
  if (params.get('target')) next.set('rev', params.get('target'))
  if (params.get('base')) next.set('base', params.get('base'))
  return <Navigate replace to={`/projects/${encodeURIComponent(project)}?${next}`} />
}

/**
 * New page: start at the top. Back/Forward: return to where the user was on that page,
 * retried while the page's data loads and the content grows back to that height.
 */
function useScrollRestoration() {
  const location = useLocation()
  const navType = useNavigationType()
  const positions = useRef(new Map())
  const lastPath = useRef(location.pathname)
  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
    let frame = 0
    const save = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => positions.current.set(window.history.state?.key, window.scrollY))
    }
    window.addEventListener('scroll', save, { passive: true })
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', save) }
  }, [])
  useEffect(() => {
    const pathChanged = location.pathname !== lastPath.current
    lastPath.current = location.pathname   // before any early return, or the next filter click scrolls to the top
    const target = positions.current.get(location.key)
    if (navType === 'POP' && target !== undefined) {
      // Retried while the page's data loads and grows back; the user scrolling cancels it.
      const timers = [0, 120, 300, 600].map((ms) => setTimeout(() => window.scrollTo(0, target), ms))
      const cancel = () => timers.forEach(clearTimeout)
      const inputs = ['wheel', 'touchstart', 'keydown']
      inputs.forEach((e) => window.addEventListener(e, cancel, { passive: true, once: true }))
      return () => { cancel(); inputs.forEach((e) => window.removeEventListener(e, cancel)) }
    }
    if (pathChanged) window.scrollTo(0, 0)
  }, [location, navType])
}

function NotFound() {
  return (
    <div className="page">
      <div className="card">
        <EmptyState icon={<TrayIcon />} title="Page not found" action={<Link className="btn primary" to="/">Back to the overview</Link>}>
          The address may be from an older version of the dashboard.
        </EmptyState>
      </div>
    </div>
  )
}

export default function App() {
  const criterion = useApi(() => api.criterion(), [])
  const projects = useApi(() => api.projects(), [])
  const [themeChoice, theme, setThemeChoice] = useTheme()
  const [toasts, setToasts] = useState([])
  useScrollRestoration()

  // Once the first screen is up, fetch the chart code while the browser is idle.
  // A failed early download is fine to ignore: it is forgotten, and the first chart tries again.
  useEffect(() => { whenIdle(() => preloadCharts().catch(() => {})) }, [])

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), [])
  const toast = useCallback((message, kind = 'info') => {
    const id = crypto.randomUUID?.() ?? String(Math.random())
    setToasts((t) => [...t.slice(-2), { id, message, kind }])   // at most three on screen
    // Errors stay until dismissed; other messages leave after 4 s.
    if (kind !== 'error') setTimeout(() => dismiss(id), 4000)
  }, [dismiss])

  return (
    <AppContext.Provider value={{ criterion: criterion.data, projects, toast, theme }}>
      <a className="skip-link" href="#main">Skip to content</a>
      <div className="shell">
        <Sidebar projects={projects.data} themeChoice={themeChoice} setThemeChoice={setThemeChoice} />
        <div className="main">
          <CriterionBar request={criterion} />
          <main id="main" tabIndex={-1}>
            <Routes>
              <Route path="/" element={<OverviewPage />} />
              <Route path="/imports" element={<ImportsPage />} />
              <Route path="/projects/:project" element={<ProjectRoute />} />
              <Route path="/projects/:project/compare" element={<CompareRedirect />} />
              <Route path="/demands" element={<DemandsPage />} />
              <Route path="/demands/:id" element={<DemandDetailPage />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </main>
        </div>
      </div>
      <div className="toast-area" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast" role={t.kind === 'error' ? 'alert' : 'status'}>
            <StatusDot status={t.kind === 'error' ? 'FAIL' : t.kind === 'success' ? 'PASS' : ''} />
            <span className="toast-text">{t.message}</span>
            <button type="button" className="btn ghost icon compact" aria-label="Dismiss message" onClick={() => dismiss(t.id)}><CrossIcon size={12} /></button>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  )
}
