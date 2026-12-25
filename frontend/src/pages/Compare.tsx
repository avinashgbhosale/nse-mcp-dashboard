import { useState } from 'react'
import { Bar, BarChart, Cell, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useTool } from '../api'
import { num } from '../format'
import { SymbolInput } from '../SymbolInput'
import { Card, Loaded, Pct, Segmented, Table } from '../ui'

const MONTHS = [1, 3, 6, 12, 24] as const
const INDEX_CHOICES = [
  'Nifty 50', 'Nifty Next 50', 'Nifty 500', 'Nifty Bank', 'Nifty IT', 'Nifty Auto', 'Nifty Pharma',
  'Nifty FMCG', 'Nifty Metal', 'Nifty Energy', 'Nifty Realty', 'NIFTY Midcap 100', 'NIFTY Smallcap 100',
]

function ReturnBars({ rows }: { rows: { name: string; return_pct: number }[] }) {
  return (
    <div className="chart short">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="#263043" vertical={false} />
          <XAxis dataKey="name" tick={{ fill: '#8b97ab', fontSize: 11 }} tickLine={false} />
          <YAxis tick={{ fill: '#8b97ab', fontSize: 11 }} unit="%" width={50} tickLine={false} axisLine={false} />
          <Tooltip
            cursor={{ fill: '#1b2333' }}
            contentStyle={{ background: '#111827', border: '1px solid #263043', borderRadius: 8 }}
            formatter={(v) => [`${num(v)}%`, 'Return']}
          />
          <Bar dataKey="return_pct" radius={4} isAnimationActive={false}>
            {rows.map((r) => (
              <Cell key={r.name} fill={r.return_pct >= 0 ? '#22c55e' : '#ef4444'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Returns are unadjusted, so flag splits/bonuses that fall inside the compared window. */
function ActionFlag({ symbol, from, to }: { symbol: string; from: string; to: string }) {
  const actions = useTool('get_corporate_actions', { symbol, fromDate: from, toDate: to })
  const distorting = (actions.data?.actions ?? []).filter(
    (a: any) => typeof a.adjustmentFactor === 'number' && a.adjustmentFactor !== 1,
  )
  if (!distorting.length) return <span className="muted">—</span>
  return (
    <span className="error">
      {distorting.map((a: any) => `${a.actionType} ${a.exDate}`).join(', ')} — return is distorted
    </span>
  )
}

/** The compare tools silently drop names they have no data for. */
function Missing({ asked, found }: { asked: string[]; found: string[] }) {
  const have = new Set(found.map((s) => s.toLowerCase()))
  const missing = asked.filter((s) => !have.has(s.toLowerCase()))
  if (!missing.length) return null
  return <p className="error">No data for {missing.join(', ')} in this period.</p>
}

function Chips({ items, onRemove }: { items: string[]; onRemove: (item: string) => void }) {
  return (
    <div className="chips">
      {items.map((s) => (
        <span key={s} className="chip">
          {s}
          <button type="button" aria-label={`Remove ${s}`} onClick={() => onRemove(s)}>
            ×
          </button>
        </span>
      ))}
    </div>
  )
}

export function Compare() {
  const [mode, setMode] = useState<'stocks' | 'indices'>('stocks')
  const [months, setMonths] = useState<(typeof MONTHS)[number]>(6)
  const [symbols, setSymbols] = useState(['TCS', 'INFY', 'WIPRO', 'HCLTECH'])
  const [indices, setIndices] = useState(['Nifty 50', 'Nifty Bank', 'Nifty IT'])

  const stocks = useTool('compare_stocks', mode === 'stocks' && symbols.length >= 2 ? { symbols, months } : null)
  const idx = useTool(
    'compare_indices',
    mode === 'indices' && indices.length >= 2 ? { indexNames: indices, months, date: 'today' } : null,
  )
  const add = (list: string[], item: string) => (list.includes(item) || list.length >= 10 ? list : [...list, item])

  return (
    <Card
      title="Compare"
      extra={
        <>
          <Segmented
            options={[
              { value: 'stocks', label: 'Stocks' },
              { value: 'indices', label: 'Indices' },
            ]}
            value={mode}
            onChange={setMode}
          />
          <Segmented
            options={MONTHS.map((m) => ({ value: m, label: m >= 12 ? `${m / 12}Y` : `${m}M` }))}
            value={months}
            onChange={setMonths}
          />
        </>
      }
    >
      {mode === 'stocks' ? (
        <>
          <div className="toolbar">
            <SymbolInput onPick={(s) => setSymbols((l) => add(l, s))} placeholder="Add a stock" button="Add" />
            <Chips items={symbols} onRemove={(s) => setSymbols((l) => l.filter((x) => x !== s))} />
          </div>
          {symbols.length < 2 && <p className="muted">Add at least two stocks (up to 10).</p>}
          <Loaded state={stocks}>
            {(d) => (
              <>
                <Missing asked={symbols} found={(d.stocks ?? []).map((s: any) => s.symbol)} />
                <ReturnBars
                  rows={(d.stocks ?? [])
                    .filter((s: any) => !(s.trading_days < 2))
                    .map((s: any) => ({ name: s.symbol, return_pct: s.return_pct }))}
                />
                <Table
                  rows={d.stocks ?? []}
                  columns={[
                    { header: 'Symbol', cell: (r: any) => <strong>{r.symbol}</strong> },
                    { header: 'Start', cell: (r: any) => num(r.start_price), numeric: true },
                    { header: 'End', cell: (r: any) => num(r.end_price), numeric: true },
                    { header: 'Return', cell: (r: any) => <Pct value={r.return_pct} />, numeric: true },
                    { header: 'Max drawdown', cell: (r: any) => `${num(r.max_drawdown)}%`, numeric: true },
                    {
                      header: 'Trading days',
                      cell: (r: any) => {
                        const full = Math.max(...(d.stocks ?? []).map((s: any) => s.trading_days ?? 0))
                        return r.trading_days < full * 0.9 ? (
                          <span className="error">{num(r.trading_days)} of {num(full)} — partial period</span>
                        ) : (
                          num(r.trading_days)
                        )
                      },
                      numeric: true,
                    },
                    {
                      header: 'Splits / bonuses in period',
                      cell: (r: any) => <ActionFlag symbol={r.symbol} from={d.from_date} to={d.to_date} />,
                    },
                  ]}
                />
                <p className="muted note">
                  {d.from_date} to {d.to_date}. Prices are not adjusted for splits or bonus issues.
                </p>
              </>
            )}
          </Loaded>
        </>
      ) : (
        <>
          <div className="toolbar">
            <select
              value=""
              aria-label="Add an index"
              onChange={(e) => setIndices((l) => add(l, e.target.value))}
            >
              <option value="" disabled>
                Add an index…
              </option>
              {INDEX_CHOICES.filter((n) => !indices.includes(n)).map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
            <Chips items={indices} onRemove={(s) => setIndices((l) => l.filter((x) => x !== s))} />
          </div>
          {indices.length < 2 && <p className="muted">Add at least two indices (up to 10).</p>}
          <Loaded state={idx}>
            {(d) => (
              <>
                <Missing asked={indices} found={(d.indices ?? []).map((s: any) => s.index)} />
                <ReturnBars rows={(d.indices ?? []).map((s: any) => ({ name: s.index, return_pct: s.return_pct }))} />
                <Table
                  rows={d.indices ?? []}
                  columns={[
                    { header: 'Index', cell: (r: any) => <strong>{r.index}</strong> },
                    { header: 'Close', cell: (r: any) => num(r.close), numeric: true },
                    { header: 'Return', cell: (r: any) => <Pct value={r.return_pct} />, numeric: true },
                    { header: 'Volatility (annual)', cell: (r: any) => `${num(r.volatility_annualised_pct)}%`, numeric: true },
                    { header: 'Max drawdown', cell: (r: any) => `${num(r.max_drawdown_pct)}%`, numeric: true },
                    { header: 'P/E', cell: (r: any) => num(r.pe), numeric: true },
                    { header: 'P/B', cell: (r: any) => num(r.pb), numeric: true },
                    { header: 'Div yield', cell: (r: any) => `${num(r.div_yield_pct)}%`, numeric: true },
                  ]}
                />
                <p className="muted note">
                  {d.base_date} to {d.date}. Price returns only; dividends excluded.
                </p>
              </>
            )}
          </Loaded>
        </>
      )}
    </Card>
  )
}
