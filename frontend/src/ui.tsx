import type { ReactNode } from 'react'
import type { ToolState } from './api'
import { pct, tone } from './format'

export function Card({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <header>
        <h2>{title}</h2>
        {extra}
      </header>
      {children}
    </section>
  )
}

/** Renders loading / error states for a tool call, and the content once data is in. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export function Loaded<T = any>({ state, children }: { state: ToolState<T>; children: (data: T) => ReactNode }) {
  if (state.loading) return <p className="muted">Loading…</p>
  if (state.error) return <p className="error">{state.error}</p>
  if (state.data === null) return null
  return <>{children(state.data)}</>
}

export function Pct({ value }: { value: unknown }) {
  return <span className={tone(value)}>{pct(value)}</span>
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      {sub && <span className="sub">{sub}</span>}
    </div>
  )
}

export interface Column<R> {
  header: string
  cell: (row: R) => ReactNode
  numeric?: boolean
}

export function Table<R>({
  rows,
  columns,
  onRowClick,
}: {
  rows: R[]
  columns: Column<R>[]
  onRowClick?: (row: R) => void
}) {
  if (!rows.length) return <p className="muted">No data.</p>
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.header} className={c.numeric ? 'num' : ''}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className={onRowClick ? 'clickable' : ''} onClick={() => onRowClick?.(row)}>
              {columns.map((c) => (
                <td key={c.header} className={c.numeric ? 'num' : ''}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: readonly T[] | { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="segmented">
      {options.map((o) => {
        const opt = typeof o === 'object' ? o : { value: o, label: String(o) }
        return (
          <button
            key={opt.value}
            type="button"
            className={opt.value === value ? 'active' : ''}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
