// Small inline SVG icons (no icon font, no emoji). They inherit the text colour.

const base = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }

export const CheckIcon = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" strokeWidth="2" {...base}><path d="M2.5 6.5l2.3 2.3L9.5 3.5" /></svg>
)

export const CrossIcon = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" strokeWidth="2" {...base}><path d="M3 3l6 6M9 3l-6 6" /></svg>
)

export const QuestionIcon = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" strokeWidth="1.8" {...base}><path d="M4.3 4.4a1.8 1.8 0 113 1.4c-.6.4-1.3.8-1.3 1.6M6 9.4h.01" /></svg>
)

export const ArrowIcon = ({ dir = 'down', size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" strokeWidth="1.8" {...base}
    style={{ transform: dir === 'up' ? 'rotate(180deg)' : dir === 'right' ? 'rotate(-90deg)' : undefined }}>
    <path d="M6 2v8M2.8 6.8L6 10l3.2-3.2" />
  </svg>
)

export const ChevronIcon = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" strokeWidth="1.6" {...base}><path d="M3 4.5L6 7.5l3-3" /></svg>
)

/** Empty states: a quiet tray. */
export const TrayIcon = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="1.5" {...base}>
    <path d="M3 13l2.5-7h13L21 13M3 13v5h18v-5M3 13h5l1.5 2h5L16 13h5" />
  </svg>
)

export const UploadIcon = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="1.5" {...base}>
    <path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M4 15v4h16v-4" />
  </svg>
)

export const SunIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" strokeWidth="1.5" {...base}>
    <circle cx="8" cy="8" r="3" /><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
  </svg>
)

export const MoonIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" strokeWidth="1.5" {...base}>
    <path d="M13.5 9.5A5.5 5.5 0 016.5 2.5a5.5 5.5 0 107 7z" />
  </svg>
)

export const MonitorIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" strokeWidth="1.5" {...base}>
    <rect x="2" y="2.5" width="12" height="8.5" rx="1.5" /><path d="M5.5 14h5M8 11v3" />
  </svg>
)

/** Brand mark: a frequency response curve. */
export const WaveIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" strokeWidth="1.8" {...base}>
    <path d="M2 14c2 0 2.6-1 3.4-3.2S7 4 8.5 4s1.8 6.8 2.7 9.2S12.8 16 14 16s2-1.2 4-1.2" />
  </svg>
)
