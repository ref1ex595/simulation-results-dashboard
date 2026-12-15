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

/** Brand mark: a frequency response curve. */
export const WaveIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" strokeWidth="1.8" {...base}>
    <path d="M2 14c2 0 2.6-1 3.4-3.2S7 4 8.5 4s1.8 6.8 2.7 9.2S12.8 16 14 16s2-1.2 4-1.2" />
  </svg>
)
