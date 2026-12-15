// Light / dark / system theme. index.html applies it before the first paint; this module
// keeps it in step when the user changes the choice or the operating system switches.
import { useEffect, useState } from 'react'

const media = window.matchMedia('(prefers-color-scheme: dark)')
const META = { light: '#ffffff', dark: '#0e0e11' }   // must match --bg in styles.css

function readChoice() {
  try { return localStorage.getItem('theme') || 'system' } catch { return 'system' }
}

function apply(choice) {
  const resolved = choice === 'dark' || (choice === 'system' && media.matches) ? 'dark' : 'light'
  document.documentElement.dataset.theme = resolved
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META[resolved])
  return resolved
}

/** Returns [choice, resolved theme, setChoice]. Charts read `resolved` to recolour. */
export function useTheme() {
  const [choice, setChoice] = useState(readChoice)
  const [resolved, setResolved] = useState(() => document.documentElement.dataset.theme || apply(readChoice()))
  useEffect(() => {
    setResolved(apply(choice))
    try { localStorage.setItem('theme', choice) } catch { /* private mode: the choice lasts this visit */ }
    const follow = () => choice === 'system' && setResolved(apply('system'))
    media.addEventListener('change', follow)
    return () => media.removeEventListener('change', follow)
  }, [choice])
  return [choice, resolved, setChoice]
}
