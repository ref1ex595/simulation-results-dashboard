// The chart library is most of the JavaScript. Loading it lazily lets the first screen
// appear without it; preloadCharts() fetches it while the browser is idle after start-up,
// so the first chart usually needs no wait at all. Until it arrives, a chart-shaped
// skeleton holds the space (no layout jump).
import { lazy, Suspense } from 'react'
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
const LazyResponse = pick('ResponseChart')
const LazyDifference = pick('DifferenceChart')
const LazyPeakTrend = pick('PeakTrendChart')

/** Height of each chart's legend plus plot, so the skeleton matches what replaces it. */
const wrap = (Component, height) => function ChartLoader(props) {
  return (
    <Suspense fallback={<ChartPlaceholder height={height} />}>
      <Component {...props} />
    </Suspense>
  )
}

export const ResponseChart = wrap(LazyResponse, 432)
export const DifferenceChart = wrap(LazyDifference, 280)
export const PeakTrendChart = wrap(LazyPeakTrend, 220)
