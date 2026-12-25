import { useEffect, useState } from 'react'
import { callTool, useTool, type ToolState } from '../api'
import { big, num } from '../format'
import { PriceChart } from '../PriceChart'
import { SymbolInput } from '../SymbolInput'
import { Card, Loaded, Pct, Segmented, Stat, Table } from '../ui'

const MONTHS = [1, 3, 6, 12] as const
const iso = (d: Date) => d.toISOString().slice(0, 10)
const localIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function lastFiveYears() {
  const to = new Date()
  const from = new Date(to)
  from.setFullYear(to.getFullYear() - 5)
  return { fromDate: iso(from), toDate: iso(to) }
}

interface Bar {
  date: string
  close: number
  high: number
  low: number
  volume: number
}

/** The history tool returns at most 3 months per call, so longer ranges are fetched in chunks. */
async function fetchHistory(symbol: string, months: number): Promise<Bar[]> {
  let rows: Bar[] = []
  let endDate = 'today'
  for (let left = months; left > 0; left -= 3) {
    const chunk = await callTool('get_stock_history', { symbol, months: Math.min(3, left), endDate })
    rows = [...(chunk.data ?? []), ...rows]
    if (!chunk.next_end_date || !chunk.data?.length) break
    endDate = chunk.next_end_date
  }
  // Each chunk starts three months before the previous cursor, so the pages overshoot the window.
  const cutoff = new Date()
  cutoff.setMonth(cutoff.getMonth() - months)
  const from = localIso(cutoff)
  return rows.filter((r) => r.date >= from)
}

function useHistory(symbol: string, months: number): ToolState<Bar[]> {
  const key = `${symbol}|${months}`
  const [state, setState] = useState<ToolState<Bar[]> & { key: string }>({
    data: null,
    error: null,
    loading: true,
    key: '',
  })
  useEffect(() => {
    let stale = false
    fetchHistory(symbol, months).then(
      (data) => !stale && setState({ data, error: null, loading: false, key }),
      (err: Error) => !stale && setState({ data: null, error: err.message, loading: false, key }),
    )
    return () => {
      stale = true
    }
  }, [symbol, months, key])
  return state.key === key ? state : { data: null, error: null, loading: true }
}

function HistorySummary({ rows }: { rows: Bar[] }) {
  if (!rows.length) return null
  const first = rows[0].close
  const last = rows[rows.length - 1].close
  return (
    <>
      <Stat label="Period return" value={<Pct value={(last / first - 1) * 100} />} />
      <Stat label="Period high" value={num(Math.max(...rows.map((r) => r.high)))} />
      <Stat label="Period low" value={num(Math.min(...rows.map((r) => r.low)))} />
      <Stat label="Avg daily volume" value={big(rows.reduce((sum, r) => sum + r.volume, 0) / rows.length)} />
    </>
  )
}

function Sma({ symbol, days }: { symbol: string; days: number }) {
  const sma = useTool<number>('moving_average', { symbol, days })
  return <Stat label={`${days}-day average`} value={sma.loading ? '…' : sma.error ? '—' : num(sma.data)} />
}

export function Stock({ symbol, onSymbol }: { symbol: string; onSymbol: (s: string) => void }) {
  const [months, setMonths] = useState<(typeof MONTHS)[number]>(6)
  const [benchmark, setBenchmark] = useState('Nifty 50')

  const [actionWindow] = useState(lastFiveYears)

  const history = useHistory(symbol, months)
  const quote = useTool('get_bulk_quote', { symbols: [symbol] })
  const perf = useTool('get_price_performance', { symbol })
  const range = useTool('get_52_week_high_low', { symbol })
  const volatility = useTool('get_volatility', { symbol, days: 30 })
  const volume = useTool('get_volume_analysis', { symbol, days: 20 })
  const actions = useTool('get_corporate_actions', { symbol, ...actionWindow })
  const versus = useTool('get_stock_vs_index', { symbol, indexName: benchmark, months, date: 'today' })

  if (quote.data?.quotes?.[0]?.error) {
    return (
      <>
        <div className="toolbar">
          <SymbolInput onPick={onSymbol} />
        </div>
        <p className="error">
          Symbol not found: {symbol}. Type a company name in the search box to find its NSE symbol.
        </p>
      </>
    )
  }

  return (
    <>
      <div className="toolbar">
        <SymbolInput onPick={onSymbol} />
        <Loaded state={quote}>
          {(d) => {
            const q = d.quotes?.[0]
            if (!q) return <p className="error">No quote found for {symbol}.</p>
            return (
              <div className="quote">
                <h1>{q.symbol}</h1>
                <span className="price">₹{num(q.close)}</span>
                <Pct value={q.pct_change} />
                <span className="muted">
                  {q.date} · O {num(q.open)} · H {num(q.high)} · L {num(q.low)} · Vol {big(q.volume)}
                </span>
              </div>
            )
          }}
        </Loaded>
      </div>

      <Card
        title="Price history"
        extra={
          <Segmented
            options={MONTHS.map((m) => ({ value: m, label: m === 12 ? '1Y' : `${m}M` }))}
            value={months}
            onChange={setMonths}
          />
        }
      >
        <Loaded state={history}>
          {(rows) => (
            <>
              <PriceChart rows={rows} />
              <div className="stats">
                <HistorySummary rows={rows} />
                <Sma symbol={symbol} days={20} />
                <Sma symbol={symbol} days={50} />
                <Sma symbol={symbol} days={200} />
              </div>
            </>
          )}
        </Loaded>
      </Card>

      <div className="grid two">
        <Card title="Returns">
          <Loaded state={perf}>
            {(p) => (
              <div className="stats">
                {Object.entries<any>(p.performance ?? {}).map(([label, v]) => (
                  <Stat key={label} label={label} value={<Pct value={v.return_pct} />} sub={`from ${num(v.start_price)}`} />
                ))}
              </div>
            )}
          </Loaded>
        </Card>
        <Card title="52-week range">
          <Loaded state={range}>
            {(r) => (
              <>
                <div className="range">
                  <span>{num(r['52w_low'])}</span>
                  <div className="bar">
                    <div className="dot" style={{ left: `${Math.min(100, Math.max(0, r.position_in_range_pct))}%` }} />
                  </div>
                  <span>{num(r['52w_high'])}</span>
                </div>
                <div className="stats">
                  <Stat label="From high" value={<Pct value={r.from_52w_high_pct} />} sub={r['52w_high_date']} />
                  <Stat label="From low" value={<Pct value={r.from_52w_low_pct} />} sub={r['52w_low_date']} />
                </div>
              </>
            )}
          </Loaded>
        </Card>
      </div>

      <div className="grid two">
        <Card title="Volatility and volume">
          <div className="stats">
            <Loaded state={volatility}>
              {(v) => (
                <>
                  <Stat label="Daily volatility (30d)" value={`${num(v.daily_volatility_pct)}%`} />
                  <Stat label="Annualised" value={`${num(v.annualized_volatility_pct)}%`} sub={v.interpretation} />
                </>
              )}
            </Loaded>
            <Loaded state={volume}>
              {(v) => (
                <>
                  <Stat label="Avg volume (20d)" value={big(v.avg_volume)} />
                  <Stat label="Last volume" value={big(v.last_volume)} sub={<Pct value={v.last_vs_avg_pct} />} />
                  <Stat label="Volume spike days" value={v.volume_spike_days} />
                </>
              )}
            </Loaded>
          </div>
        </Card>
        <Card
          title={`Versus index (${months === 12 ? '1Y' : `${months}M`})`}
          extra={
            <select value={benchmark} onChange={(e) => setBenchmark(e.target.value)} aria-label="Benchmark index">
              {['Nifty 50', 'Nifty Bank', 'Nifty IT', 'Nifty 500', 'Nifty Next 50'].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          }
        >
          <Loaded state={versus}>
            {(v) => (
              <>
                <div className="stats">
                  <Stat label={v.stock?.symbol} value={<Pct value={v.stock?.return_pct} />} />
                  <Stat label={v.index?.index} value={<Pct value={v.index?.return_pct} />} />
                  <Stat label="Outperformance" value={<Pct value={v.outperformance_pct_points} />} sub="percentage points" />
                  <Stat label="Beta" value={num(v.beta)} />
                  <Stat label="Correlation" value={num(v.correlation)} />
                </div>
                {(v.warnings ?? (v.warning ? [v.warning] : [])).map((w: string) => (
                  <p key={w} className="error">
                    {w}
                  </p>
                ))}
              </>
            )}
          </Loaded>
        </Card>
      </div>

      <Card title="Corporate actions (last 5 years)">
        <Loaded state={actions}>
          {(a) => (
            <Table
              rows={[...(a.actions ?? [])].reverse()}
              columns={[
                { header: 'Ex-date', cell: (r: any) => r.exDate },
                { header: 'Type', cell: (r: any) => r.actionType },
                { header: 'Purpose', cell: (r: any) => r.purpose },
                { header: 'Price factor', cell: (r: any) => num(r.adjustmentFactor), numeric: true },
              ]}
            />
          )}
        </Loaded>
      </Card>
    </>
  )
}
