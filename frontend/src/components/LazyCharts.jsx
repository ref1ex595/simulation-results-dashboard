// The chart library is most of the JavaScript. Loading it lazily lets the first screen
// appear without it; preloadCharts() fetches it while the browser is idle after start-up,
// so the first chart usually needs no wait at all. Until it arrives, a chart-shaped
// skeleton holds the space (no layout jump).
import { Component, lazy, Suspense, useState } from 'react'
import { BlockSkeleton, useSkeleton } from './ui.jsx'

const load = () => import('./charts.jsx')
let preloaded = null
// A failed download (network blip) is forgotten, so the next attempt tries again.
export const preloadCharts = () => (preloaded ??= load().catch((err) => { preloaded = null; throw err }))

/** Same rule as every other skeleton: an empty box of the right height first, the shimmer only after 120 ms. */
function ChartPlaceholder({ height }) {
  const show = useSkeleton(true)
  return show ? <BlockSkeleton height={height} /> : <div style={{ height }} aria-busy="true" />
}

const pick = (name) => lazy(() => preloadCharts().then((m) => ({ default: m[name] })))

/**
 * If the chart code cannot be downloaded, only the chart's place shows the problem. Without this
 * the error reached the top of the app and React cleared the whole page.
 */
class ChartBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div style={{ minHeight: this.props.height }}>
        <div className="notice error row between" role="alert">
          <span className="notice-body">The chart could not be loaded. Check the connection, then try again.</span>
          <button type="button" className="btn outline compact"
            onClick={() => { this.props.onRetry(); this.setState({ failed: false }) }}>Try again</button>
        </div>
      </div>
    )
  }
}

/** Height of each chart's legend plus plot, so the skeleton matches what replaces it. */
const wrap = (name, height) => {
  let shared = pick(name)   // one per chart type, so a chart already loaded never shows a skeleton again
  return function ChartLoader(props) {
    // A lazy component that failed stays failed, so a retry makes a fresh one (and later charts use it too).
    const [Chart, setChart] = useState(() => shared)
    const retry = () => { shared = pick(name); setChart(() => shared) }
    return (
      <ChartBoundary height={height} onRetry={retry}>
        <Suspense fallback={<ChartPlaceholder height={height} />}>
          <Chart {...props} />
        </Suspense>
      </ChartBoundary>
    )
  }
}

export const ResponseChart = wrap('ResponseChart', 432)
export const DifferenceChart = wrap('DifferenceChart', 280)
export const PeakTrendChart = wrap('PeakTrendChart', 220)
