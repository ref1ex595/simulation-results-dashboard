import { createContext, useCallback, useContext, useRef, useState } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router-dom'
import { api } from './api.js'
import { useApi } from './useApi.js'
import { useSlidingIndicator } from './components/ui.jsx'
import OverviewPage from './pages/OverviewPage.jsx'
import ProjectPage from './pages/ProjectPage.jsx'
import ComparePage from './pages/ComparePage.jsx'
import DemandsPage from './pages/DemandsPage.jsx'
import DemandDetailPage from './pages/DemandDetailPage.jsx'

const AppContext = createContext(null)
export const useApp = () => useContext(AppContext)

function TopNav() {
  const { pathname } = useLocation()
  const ref = useRef(null)
  const current = pathname.startsWith('/demands') ? 'demands' : 'overview'
  const indicator = useSlidingIndicator(ref, '[aria-current="page"]', current)
  const items = [
    { key: 'overview', to: '/', label: 'Results' },
    { key: 'demands', to: '/demands', label: 'Demands' },
  ]
  return (
    <nav className="seg bare" aria-label="Main" ref={ref}>
      {indicator && <span className={`seg-indicator${indicator.animate ? '' : ' no-anim'}`} style={{ transform: indicator.transform }} aria-hidden="true" />}
      {items.map((item) => (
        <Link key={item.key} to={item.to} className="seg-item" aria-current={current === item.key ? 'page' : undefined}>
          {item.label}
        </Link>
      ))}
    </nav>
  )
}

export default function App() {
  const criterion = useApi(() => api.criterion(), [])
  const [toasts, setToasts] = useState([])

  const toast = useCallback((message, kind = 'info') => {
    const id = Math.random()
    setToasts((t) => [...t.slice(-2), { id, message, kind }])
    // Errors stay until clicked; other messages leave after 4 s.
    if (kind !== 'error') setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000)
  }, [])

  return (
    <AppContext.Provider value={{ criterion: criterion.data, toast }}>
      <header className="topbar">
        <Link to="/" className="brand">Simulation Review</Link>
        <TopNav />
      </header>
      <main>
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/projects/:project" element={<ProjectPage />} />
          <Route path="/projects/:project/compare" element={<ComparePage />} />
          <Route path="/demands" element={<DemandsPage />} />
          <Route path="/demands/:id" element={<DemandDetailPage />} />
          <Route path="*" element={<div className="page"><div className="card empty"><h3>Page not found</h3><Link to="/">Back to results</Link></div></div>} />
        </Routes>
      </main>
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
