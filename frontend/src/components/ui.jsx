// Shared building blocks. Every one has its states designed: hover, keyboard focus, pressed,
// disabled, busy, empty and error. Pop-ups (menus, dialogs, toasts) are drawn by the app.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { signedMm, STATUS_TEXT, TREND_TEXT } from '../format.js'
import { ArrowIcon, ChevronIcon, CrossIcon } from './icons.jsx'

/* ---------- status ---------- */

/**
 * Pass is a round dot, fail a diamond, inconclusive a ring: the shape differs, not only the
 * colour. With `label`, screen readers hear the status word too.
 */
export function StatusDot({ status, label = false }) {
  return (
    <>
      <span className={`status-dot ${(status || '').toLowerCase()}`} aria-hidden="true" />
      {/* The comma keeps the word apart from the text that follows ("Fail, Lens", not "FailLens"). */}
      {label && status && <span className="visually-hidden">{STATUS_TEXT[status] ?? status}, </span>}
    </>
  )
}

/** Status is a coloured dot plus the word, never colour alone. */
export function StatusBadge({ status, large = false }) {
  return (
    <span className={`badge ${(status || '').toLowerCase()}${large ? ' lg' : ''}`}>
      <StatusDot status={status} />
      {STATUS_TEXT[status] ?? status}
    </span>
  )
}

export function DemandStatusBadge({ status }) {
  return <span className="badge">{status}</span>
}

/** "Improved, -1.9 mm". Lower displacement is better, so an improvement points down. */
export function TrendText({ trend, delta }) {
  if (!trend || trend === 'not comparable') return <span className="muted">{TREND_TEXT['not comparable']}</span>
  return (
    <span className={`trend num ${trend}`}>
      {trend !== 'unchanged' && <ArrowIcon dir={trend === 'improved' ? 'down' : 'up'} />}
      {TREND_TEXT[trend]}
      {delta !== undefined && delta !== null ? `, ${signedMm(delta)}` : ''}
    </span>
  )
}

/** Part picture from the input folder, or the first letter when there is none. */
export function PartThumb({ name, src, large = false }) {
  const [broken, setBroken] = useState(null)   // the src that failed to load, so a new src gets a fresh try
  const size = large ? 72 : 40
  return (
    <span className={`thumb${large ? ' lg' : ''}`} aria-hidden="true">
      {src && broken !== src
        ? <img key={src} src={src} alt="" width={size} height={size} onError={() => setBroken(src)} />
        : <span className="initial">{name?.[0]}</span>}
    </span>
  )
}

/* ---------- the page does not move under the user ---------- */

/**
 * Call right before a tab or filter swaps the content below `anchor`.
 * It freezes the page height, keeps the anchor at the same place on screen while the new
 * content arrives and lays out, then trims the frozen height to what is still needed.
 */
export function holdPosition(anchor) {
  const page = anchor?.closest('.page')
  if (!page) return
  const token = Symbol('hold')
  page.holdToken = token   // a newer hold on the same page replaces this one
  const startTop = anchor.getBoundingClientRect().top
  page.style.minHeight = `${page.offsetHeight}px`
  const settleAt = performance.now() + 900
  // The user scrolling takes over at once: never fight their hand.
  let userScrolled = false
  const stop = () => { userScrolled = true }
  const inputs = ['wheel', 'touchstart', 'keydown']
  inputs.forEach((e) => window.addEventListener(e, stop, { passive: true, once: true }))
  const finish = () => {
    inputs.forEach((e) => window.removeEventListener(e, stop))
    if (page.holdToken === token) page.style.minHeight = ''
  }
  const keep = () => {
    // Anchor gone (its row was filtered out), page left, or a newer hold: stop here.
    if (!anchor.isConnected || !page.isConnected || page.holdToken !== token || userScrolled) return finish()
    const drift = anchor.getBoundingClientRect().top - startTop
    if (Math.abs(drift) > 0.5) window.scrollBy(0, drift)
    if (performance.now() < settleAt) requestAnimationFrame(keep)
    else {
      inputs.forEach((e) => window.removeEventListener(e, stop))
      // Keep only the height that holds the anchor where it is; the rest goes.
      const pageTop = page.getBoundingClientRect().top + window.scrollY
      page.style.minHeight = `${Math.max(0, window.scrollY + window.innerHeight - pageTop)}px`
      const content = [...page.children].reduce((h, el) => Math.max(h, el.offsetTop + el.offsetHeight), 0)
      if (content >= window.scrollY + window.innerHeight - pageTop) page.style.minHeight = ''
    }
  }
  requestAnimationFrame(keep)
}

/* ---------- one sliding selection indicator ---------- */

/**
 * Measures the selected item inside `containerRef` and returns the transform for one shared
 * indicator that lives in the same container (so it scrolls with the items, never lags).
 * The first placement has no transition, so it doesn't fly in from the corner.
 */
export function useSlidingIndicator(containerRef, selector, key, { horizontalScale = true } = {}) {
  const [place, setPlace] = useState(null)
  const placed = useRef(false)
  const last = useRef(null)
  useLayoutEffect(() => {
    const measure = (animate) => {
      const box = containerRef.current
      const el = box?.querySelector(selector)
      if (!box || !el) { last.current = null; return setPlace(null) }
      const transform = horizontalScale
        ? `translate(${el.offsetLeft}px, ${el.offsetTop}px) scaleX(${el.offsetWidth / 100})`
        : `translateY(${el.offsetTop}px)`
      // The observer also reports once when it starts: nothing moved, so leave a running slide alone.
      if (transform === last.current) return
      last.current = transform
      setPlace({ transform, animate: animate && placed.current })
      placed.current = true
    }
    measure(true)   // a new selection slides
    // Watch every item too, not only the box: a count badge or a late font widens one item and
    // shifts the rest while the box keeps its size (the top bar's bubble stayed behind, 46 px off).
    // A size change only jumps: the user did not ask for anything to move.
    const observer = new ResizeObserver(() => measure(false))
    const box = containerRef.current
    if (box) [box, ...box.children].forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [containerRef, selector, key, horizontalScale])
  return place
}

/** Segmented control / tabs. Arrow keys move the selection; the bubble slides. */
export function Segmented({ options, value, onChange, label, className = '' }) {
  const ref = useRef(null)
  const indicator = useSlidingIndicator(ref, '[aria-selected="true"]', value)
  // When the strip is wider than the screen, keep the selected item in view. Only the strip
  // scrolls sideways; scrollIntoView would also move the page.
  // Runs again when the item changes size (the web font arriving makes labels wider).
  useEffect(() => {
    const box = ref.current
    const el = box?.querySelector('[aria-selected="true"]')
    if (!box || !el) return
    const reveal = () => {
      if (box.scrollWidth <= box.clientWidth) return
      const left = el.offsetLeft - 8
      const right = el.offsetLeft + el.offsetWidth + 8
      if (left < box.scrollLeft) box.scrollLeft = left
      else if (right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(el)
    return () => observer.disconnect()
  }, [value])
  const select = (next) => {
    if (next === value) return
    holdPosition(ref.current)
    onChange(next)
  }
  const onKeyDown = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const i = options.findIndex((o) => o.value === value)
    const next = options[(i + (e.key === 'ArrowRight' ? 1 : options.length - 1)) % options.length]
    select(next.value)
    ref.current?.querySelector(`[data-value="${CSS.escape(String(next.value))}"]`)?.focus()
  }
  return (
    <div className={`seg ${className}`} role="tablist" aria-label={label} ref={ref} onKeyDown={onKeyDown}>
      {indicator && (
        <span className={`seg-indicator${indicator.animate ? '' : ' no-anim'}`} style={{ transform: indicator.transform }} aria-hidden="true" />
      )}
      {options.map((o) => (
        <button
          key={o.value} type="button" role="tab" data-value={o.value} className="seg-item"
          aria-selected={o.value === value} tabIndex={o.value === value ? 0 : -1}
          onClick={() => select(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/* ---------- menu (app-drawn dropdown, never a native <select>) ---------- */

const EXIT_MS = { menu: 100, dialog: 150 }

export function Menu({ label, value, options, onChange, buttonLabel, align = 'left', className = 'btn outline compact' }) {
  const [state, setState] = useState('closed')   // closed | open | closing
  const [active, setActive] = useState(0)
  const [place, setPlace] = useState(null)
  const ref = useRef(null)
  const listRef = useRef(null)
  const timer = useRef(0)
  const id = useId()
  const current = options.find((o) => o.value === value)
  const open = state === 'open'
  const activeIndex = Math.min(active, options.length - 1)   // the list may shrink while open

  const close = useCallback(() => {
    clearTimeout(timer.current)
    setState((s) => (s === 'open' ? 'closing' : s))
    timer.current = setTimeout(() => setState((s) => (s === 'closing' ? 'closed' : s)), EXIT_MS.menu)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])

  // Positioned against the window, so a scrolling table around the button cannot clip it,
  // and kept 8 px inside both screen edges. It closes when the page scrolls or resizes
  // instead of drifting away from its button.
  useLayoutEffect(() => {
    if (!open) return
    const rect = ref.current.querySelector('button').getBoundingClientRect()
    const listHeight = Math.min(320, options.length * 40 + 10)
    const below = rect.bottom + 4 + listHeight <= window.innerHeight
    const width = Math.min(Math.max(rect.width, 160), window.innerWidth - 16)
    const left = align === 'right' ? rect.right - width : rect.left
    setPlace({
      top: below ? rect.bottom + 4 : Math.max(8, rect.top - 4 - listHeight),
      left: Math.min(Math.max(8, left), window.innerWidth - 8 - width),
      minWidth: width,
      maxWidth: 'calc(100vw - 16px)',
      transformOrigin: `${align === 'right' ? 'right' : 'left'} ${below ? 'top' : 'bottom'}`,
    })
  }, [open, align, options.length])

  useEffect(() => {
    if (!open) return
    const outside = (e) => { if (!ref.current?.contains(e.target)) close() }
    const scrolled = (e) => { if (!listRef.current?.contains(e.target)) close() }   // scrolling the list itself is fine
    window.addEventListener('pointerdown', outside)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', scrolled, true)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', scrolled, true)
    }
  }, [open, close])

  // Arrow keys move the highlight: keep it in view in a long list.
  useEffect(() => {
    if (open) listRef.current?.children[activeIndex]?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex])

  const choose = (option) => {
    if (!option) return
    close()
    ref.current?.querySelector('button')?.focus()
    if (option.value === value) return
    holdPosition(ref.current)   // a filter that shortens the list must not move the page
    onChange(option.value)
  }

  const openList = () => {
    clearTimeout(timer.current)
    setActive(Math.max(0, options.findIndex((o) => o.value === value)))
    setState('open')
  }

  const onKeyDown = (e) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openList() }
    else if (open) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
      else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % options.length) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + options.length) % options.length) }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(options[activeIndex]) }
      else if (e.key === 'Tab') close()
    }
  }

  // Focus stays on the button; aria-activedescendant tells screen readers which option is highlighted.
  return (
    <div className="menu" ref={ref} onKeyDown={onKeyDown}>
      <button type="button" className={`menu-trigger ${className}`} aria-haspopup="listbox" aria-expanded={open} aria-label={label}
        aria-controls={open ? `${id}-list` : undefined} aria-activedescendant={open ? `${id}-${activeIndex}` : undefined}
        onClick={() => (open ? close() : openList())}>
        {buttonLabel ?? current?.label ?? label}
        <span className="chev"><ChevronIcon /></span>
      </button>
      {state !== 'closed' && place && (
        <ul id={`${id}-list`} ref={listRef} className={`menu-list${state === 'closing' ? ' closing' : ''}`} role="listbox" aria-label={label} style={place}>
          {options.map((o, i) => (
            <li key={String(o.value)} id={`${id}-${i}`} role="option" aria-selected={o.value === value}
              className={i === activeIndex ? 'active' : ''} onPointerEnter={() => setActive(i)} onClick={() => choose(o)}>
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/* ---------- dialog ---------- */

const FOCUSABLE = 'button:not([disabled]), [href], textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Closable with X, Esc and a click on the backdrop. Focus stays inside while it is open
 * and returns to where it was afterwards. `children` is a function that gets `close`, so a
 * Cancel button plays the same exit animation as Esc.
 */
export function Dialog({ title, onClose, onCloseStart, children, width }) {
  const [closing, setClosing] = useState(false)
  const box = useRef(null)
  const timer = useRef(0)
  const startRef = useRef(onCloseStart)
  startRef.current = onCloseStart
  const close = useCallback(() => {
    startRef.current?.()
    setClosing(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(onClose, EXIT_MS.dialog)
  }, [onClose])

  useEffect(() => {
    const before = document.activeElement
    const first = box.current?.querySelector('[data-autofocus]') ?? box.current?.querySelector(FOCUSABLE)
    first?.focus()
    document.body.style.overflow = 'hidden'
    return () => {
      clearTimeout(timer.current)
      document.body.style.overflow = ''
      before?.focus?.()
    }
  }, [])

  // On the document, so Esc and the Tab trap still work if focus ever ends up outside the box.
  // A menu inside the dialog stops its own Esc first, so Esc closes the menu, not the dialog.
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') { close(); return }
      if (e.key !== 'Tab' || !box.current) return
      const items = [...box.current.querySelectorAll(FOCUSABLE)]
      if (!items.length) return
      const [first, last] = [items[0], items[items.length - 1]]
      const inside = box.current.contains(document.activeElement)
      if (!inside) { e.preventDefault(); (e.shiftKey ? last : first).focus() }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [close])

  return (
    <div className={`overlay${closing ? ' closing' : ''}`} onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" ref={box} style={width ? { width: `min(${width}px, 100%)` } : undefined}>
        <div className="row between">
          <h2 id="dialog-title">{title}</h2>
          <button type="button" className="btn ghost icon" aria-label="Close" onClick={close}><CrossIcon size={14} /></button>
        </div>
        {children(close)}
      </div>
    </div>
  )
}

/* ---------- loading: never blank for long, never a spinner ---------- */

/**
 * True while a skeleton should show: only after 120 ms of waiting (fast loads never flash
 * it), and once shown it stays at least 300 ms so it doesn't blink on and off.
 */
export function useSkeleton(waiting) {
  const [show, setShow] = useState(false)
  const shownAt = useRef(0)
  useEffect(() => {
    if (waiting && !show) {
      const t = setTimeout(() => { shownAt.current = performance.now(); setShow(true) }, 120)
      return () => clearTimeout(t)
    }
    if (!waiting && show) {
      const t = setTimeout(() => setShow(false), Math.max(0, 300 - (performance.now() - shownAt.current)))
      return () => clearTimeout(t)
    }
  }, [waiting, show])
  return show
}

/** Shows `skeleton` while the first load is slow, then the content with a short fade. */
export function Loading({ waiting, skeleton, minHeight = 0, children }) {
  const showSkeleton = useSkeleton(waiting)
  if (showSkeleton) return <div className="sk-fade" aria-busy="true" aria-label="Loading">{skeleton}</div>
  if (waiting) return <div style={{ minHeight }} aria-busy="true" />
  return <div className="content-in">{children()}</div>
}

export function TableSkeleton({ rows = 4, cols = [2, 1, 1, 1] }) {
  const template = cols.map((c) => `${c}fr`).join(' ')
  return (
    <div className="skeleton-wrap">
      <div className="sk sk-head" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="sk-row" style={{ '--cols': template }}>
          {cols.map((_, j) => <div key={j} className="sk" style={{ width: `${60 + ((i * 7 + j * 13) % 35)}%` }} />)}
        </div>
      ))}
    </div>
  )
}

export function BlockSkeleton({ height = 400 }) {
  return <div className="sk" style={{ height }} />
}

export function LinesSkeleton({ lines = 5 }) {
  return (
    <div className="skeleton-wrap" style={{ gap: 18 }}>
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="stack tight">
          <div className="sk" style={{ height: 10, width: '40%' }} />
          <div className="sk" style={{ height: 18, width: `${55 + ((i * 17) % 35)}%` }} />
        </div>
      ))}
    </div>
  )
}

/* ---------- messages ---------- */

export function ErrorNotice({ error, onRetry }) {
  if (!error) return null
  return (
    <div className="notice error row between" role="alert">
      <span className="notice-body">{error.message} Check that the server is running, then try again.</span>
      {onRetry && <button type="button" className="btn outline compact" onClick={onRetry}>Try again</button>}
    </div>
  )
}

/** Centred: one quiet icon, a heading, one line, at most one call to action. */
export function EmptyState({ icon, title, children, action }) {
  return (
    <div className="empty">
      {icon}
      <h3>{title}</h3>
      {children && <p className="small">{children}</p>}
      {action}
    </div>
  )
}

/**
 * A button that keeps its label while busy, adds a small spinner and ends with "…".
 * While busy it ignores clicks but stays focusable (aria-disabled, not disabled), so keyboard
 * focus is not thrown out of a dialog in the middle of a save.
 */
export function BusyButton({ busy, busyLabel, children, className = 'btn primary', onClick, ...rest }) {
  return (
    <button className={className} aria-disabled={busy || undefined} aria-busy={busy || undefined}
      onClick={(e) => { if (busy) { e.preventDefault(); return } onClick?.(e) }} {...rest}>
      {busy && <span className="spinner" aria-hidden="true" />}
      {busy ? busyLabel : children}
    </button>
  )
}
