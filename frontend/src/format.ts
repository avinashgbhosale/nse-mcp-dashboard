const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 2 })

export const num = (v: unknown) => (typeof v === 'number' ? inr.format(v) : '—')
export const big = (v: unknown) => (typeof v === 'number' ? compact.format(v) : '—')
export const pct = (v: unknown) =>
  typeof v === 'number' ? `${v > 0 ? '+' : ''}${v.toFixed(2)}%` : '—'
export const tone = (v: unknown) =>
  typeof v !== 'number' || v === 0 ? '' : v > 0 ? 'up' : 'down'
