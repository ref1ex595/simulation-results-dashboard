// Small shared building blocks: status badge, trend text, segmented control, menu, dialog, skeleton.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { signedMm, TREND_TEXT } from '../format.js'
import { ArrowIcon, CheckIcon, ChevronIcon, CrossIcon, QuestionIcon } from './icons.jsx'

const STATUS_LABEL = { PASS: 'Pass', FAIL: 'Fail', INCONCLUSIVE: 'Inconclusive' }
const STATUS_ICON = { PASS: CheckIcon, FAIL: CrossIcon, INCONCLUSIVE: QuestionIcon }

/** Status is an icon plus a word, never colour alone. */
export function StatusBadge({ status, large = false }) {
  const Icon = STATUS_ICON[status]
  return (
    <span className={`badge ${(status || '').toLowerCase()}${large ? ' lg' : ''}`}>
      {Icon && <Icon size={large ? 14 : 11} />}
      {STATUS_LABEL[status] ?? status}
    </span>
  )
}

export function DemandStatusBadge({ status }) {
  return <span className="badge neutral">{status}</span>
}

/** "Improved, -1.9 mm". Lower displacement is better, so an improvement points down. */
export function TrendText({ trend, delta }) {
  if (!trend || trend === 'not comparable') return <span className="muted">{TREND_TEXT['not comparable']}</span>
  return (
    <span className={`trend num ${trend}`}>
      {trend !== 'unchanged' && <><ArrowIcon dir={trend === 'improved' ? 'down' : 'up'} /> </>}
      {TREND_TEXT[trend]}
      {delta !== undefined && delta !== null ? `, ${signedMm(delta)}` : ''}
    </span>
  )
}

/** Part picture from the input folder, or the first letter when there is none. */
export function PartThumb({ name, src, large = false }) {
  const [broken, setBroken] = useState(null)   // the src that failed to load, so a new src gets a fresh try
  return (
    <span className={`thumb${large ? ' lg' : ''}`} aria-hidden="true">
      {src && broken !== src ? <img key={src} src={src} alt="" onError={() => setBroken(src)} /> : <span className="initial">{name?.[0]}</span>}
    </span>
  )
}

export function StatusDot({ status }) {
  return <span className={`status-dot ${(status || '').toLowerCase()}`} aria-hidden="true" />
}

/**
 * One sliding selection indicator shared by all items (it moves, it doesn't blink).
 * The first placement has no transition so it doesn't fly in from the corner.
 */
export function useSlidingIndicator(containerRef, selector, key) {
  const [style, setStyle] = useState(null)
  const placed = useRef(false)
  useLayoutEffect(() => {
    const measure = () => {
      const box = containerRef.current
      const el = box?.querySelector(selector)
      if (!box || !el) return setStyle(null)
      setStyle({
        transform: `translate(${el.offsetLeft}px, ${el.offsetTop}px) scaleX(${el.offsetWidth / 100})`,
        animate: placed.current,
      })
      placed.current = true
    }
    measure()
    const observer = new ResizeObserver(measure)
    if (containerRef.current) observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [containerRef, selector, key])
  return style
}

export function Segmented({ options, value, onChange, label, className = '' }) {
  const ref = useRef(null)
  const indicator = useSlidingIndicator(ref, '[aria-selected="true"]', value)
  const onKeyDown = (e) => {
    const i = options.findIndex((o) => o.value === value)
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      const next = options[(i + (e.key === 'ArrowRight' ? 1 : options.length - 1)) % options.length]
      onChange(next.value)
      ref.current?.querySelector(`[data-value="${CSS.escape(String(next.value))}"]`)?.focus()
    }
  }
  return (
    <div className={`seg ${className}`} role="tablist" aria-label={label} ref={ref} onKeyDown={onKeyDown}>
      {indicator && (
        <span className={`seg-indicator${indicator.animate ? '' : ' no-anim'}`} style={{ transform: indicator.transform }} aria-hidden="true" />
      )}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          data-value={o.value}
          className="seg-item"
          aria-selected={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** App-drawn dropdown (no native <select>): Enter/Space/arrows/Esc work, click outside closes. */
export function Menu({ label, value, options, onChange, buttonLabel, align = 'left' }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [place, setPlace] = useState(null)
  const ref = useRef(null)
  const current = options.find((o) => o.value === value)

  // The list is positioned against the window (position: fixed), so a scrolling table
  // around the button cannot clip it. It closes on scroll or resize instead of drifting.
  useLayoutEffect(() => {
    if (!open) return
    const rect = ref.current.querySelector('button').getBoundingClientRect()
    const listHeight = options.length * 40 + 10
    const below = rect.bottom + 4 + listHeight <= window.innerHeight
    setPlace({
      top: below ? rect.bottom + 4 : Math.max(8, rect.top - 4 - listHeight),
      left: align === 'right' ? 'auto' : rect.left,
      right: align === 'right' ? window.innerWidth - rect.right : undefined,
      minWidth: rect.width,
    })
  }, [open, align, options.length])

  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const dismiss = () => setOpen(false)
    document.addEventListener('pointerdown', close)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', dismiss, true)
    return () => {
      document.removeEventListener('pointerdown', close)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', dismiss, true)
    }
  }, [open])

  const choose = (option) => {
    setOpen(false)
    ref.current?.querySelector('button')?.focus()
    if (option.value !== value) onChange(option.value)
  }

  const onKeyDown = (e) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      setActive(Math.max(0, options.findIndex((o) => o.value === value)))
      setOpen(true)
    } else if (open) {
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false) }
      else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % options.length) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + options.length) % options.length) }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(options[active]) }
      else if (e.key === 'Tab') setOpen(false)
    }
  }

  return (
    <div className="menu" ref={ref} onKeyDown={onKeyDown}>
      <button
        type="button" className="btn" aria-haspopup="listbox" aria-expanded={open} aria-label={label}
        onClick={() => { setActive(Math.max(0, options.findIndex((o) => o.value === value))); setOpen((o) => !o) }}
      >
        {buttonLabel ?? current?.label ?? label}
        <span className="muted" style={{ display: 'inline-flex' }}><ChevronIcon /></span>
      </button>
      {open && place && (
        <ul className="menu-list" role="listbox" aria-label={label} style={{ position: 'fixed', ...place }}>
          {options.map((o, i) => (
            <li
              key={String(o.value)} role="option" aria-selected={o.value === value}
              className={i === active ? 'active' : ''}
              onPointerEnter={() => setActive(i)} onClick={() => choose(o)}
            >
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function Dialog({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="row between">
          <h3>{title}</h3>
          <button type="button" className="btn ghost" aria-label="Close" onClick={onClose}><CrossIcon size={14} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Skeleton({ height = 48, count = 1 }) {
  return (
    <div className="stack" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => <div key={i} className="skeleton" style={{ height }} />)}
    </div>
  )
}

export function ErrorNotice({ error, onRetry }) {
  if (!error) return null
  return (
    <div className="notice error row between" role="alert">
      <span>{error.message}</span>
      {onRetry && <button type="button" className="btn" onClick={onRetry}>Try again</button>}
    </div>
  )
}
