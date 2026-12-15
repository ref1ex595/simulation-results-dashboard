import { useCallback, useEffect, useRef, useState } from 'react'

// Loads data from an API call and re-runs when `deps` change.
// While a refetch runs, the previous data stays on screen (no flash of empty content).
// A new attempt clears the old error, so "Try again" shows loading instead of the same error.
// If loading for new deps fails, the old data goes too: it belongs to other filters.
export function useApi(load, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const [tick, setTick] = useState(0)
  const loadRef = useRef(load)
  loadRef.current = load
  const dataKey = useRef(null)   // which deps the shown data was loaded for

  useEffect(() => {
    let alive = true
    const key = JSON.stringify(deps)
    setState((s) => ({ ...s, error: null, loading: true }))
    loadRef.current()
      .then((data) => { if (alive) { dataKey.current = key; setState({ data, error: null, loading: false }) } })
      .catch((error) => alive && setState((s) => ({ data: dataKey.current === key ? s.data : null, error, loading: false })))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, reload }
}
