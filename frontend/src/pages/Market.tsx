import { useState } from 'react'
import { useTool } from '../api'
import { big, num } from '../format'
import { Card, Loaded, Pct, Segmented, Stat, Table } from '../ui'

interface Props {
  onStock: (symbol: string) => void
  onIndex: (name: string) => void
}

const PERIODS = ['1D', '1W', '1M', '3M', '6M', '1Y'] as const

export function Market({ onStock, onIndex }: Props) {
  const [picked, setPicked] = useState('')
  const [sortBy, setSortBy] = useState<'volume' | 'value'>('value')
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('1D')
  const date = picked || 'today'

  const mood = useTool('get_market_mood', { date })
  // Stock tools need a real date; the mood call resolves "today" to the last trading day.
  const day: string | null = mood.data?.date ?? null
  const breadth = useTool('get_market_breadth', day ? { date: day } : null)
  const gainers = useTool('get_top_movers', day ? { date: day, n: 10, direction: 'gain' } : null)
  const losers = useTool('get_top_movers', day ? { date: day, n: 10, direction: 'loss' } : null)
  const active = useTool('get_top_by_volume', day ? { date: day, n: 10, sortBy } : null)
  const indexMovers = useTool('get_index_movers', { date, period, n: 8, scope: 'equity' })

  const moverColumns = [
    { header: 'Symbol', cell: (r: any) => <strong>{r.symbol}</strong> },
    { header: 'Close', cell: (r: any) => num(r.close), numeric: true },
    { header: 'Change', cell: (r: any) => <Pct value={r.pct_change} />, numeric: true },
    { header: 'Volume', cell: (r: any) => big(r.volume), numeric: true },
  ]
  const indexColumns = [
    { header: 'Index', cell: (r: any) => r.index },
    { header: 'Close', cell: (r: any) => num(r.close), numeric: true },
    { header: 'Return', cell: (r: any) => <Pct value={r.return_pct} />, numeric: true },
  ]

  return (
    <>
      <div className="toolbar">
        <label>
          Trading date{' '}
          <input type="date" value={picked} onChange={(e) => setPicked(e.target.value)} />
        </label>
        {picked && (
          <button type="button" className="ghost" onClick={() => setPicked('')}>
            Latest
          </button>
        )}
        {day && <span className="muted">Showing data for {day}</span>}
      </div>

      {mood.data?.warning && <p className="error">{mood.data.warning}</p>}

      <Card title="Market mood">
        <Loaded state={mood}>
          {(m) => (
            <>
              <div className="stats">
                {Object.entries<any>(m.benchmarks ?? {}).map(([name, b]) => (
                  <button key={name} type="button" className="stat clickable" onClick={() => onIndex(name)}>
                    <span className="label">{name}</span>
                    <span className="value">{num(b.close)}</span>
                    <span className="sub">
                      <Pct value={b.change_pct} />
                    </span>
                  </button>
                ))}
              </div>
              <div className="stats">
                {m.india_vix && (
                  <Stat
                    label="India VIX"
                    value={num(m.india_vix.level)}
                    sub={
                      <>
                        <Pct value={m.india_vix.change_1d_pct} /> today ·{' '}
                        <Pct value={m.india_vix.vs_1m_ago?.change_pct} /> in 1M
                      </>
                    }
                  />
                )}
                {m.stock_breadth && (
                  <Stat
                    label="Stocks up / down"
                    value={`${m.stock_breadth.up} / ${m.stock_breadth.down}`}
                    sub={m.stock_breadth.reading}
                  />
                )}
                {m.index_breadth && (
                  <Stat
                    label="Indices up / down"
                    value={`${m.index_breadth.up} / ${m.index_breadth.down}`}
                    sub={m.index_breadth.reading}
                  />
                )}
                <Loaded state={breadth}>
                  {(b) => (
                    <>
                      <Stat label="Advance / decline ratio" value={num(b.ad_ratio)} sub={`${b.total_stocks} stocks`} />
                      <Stat label="Total volume" value={big(b.total_volume)} sub="shares" />
                    </>
                  )}
                </Loaded>
              </div>
            </>
          )}
        </Loaded>
      </Card>

      <div className="grid two">
        <Card title="Top gainers">
          <Loaded state={gainers}>
            {(d) => <Table rows={d.stocks ?? []} columns={moverColumns} onRowClick={(r: any) => onStock(r.symbol)} />}
          </Loaded>
        </Card>
        <Card title="Top losers">
          <Loaded state={losers}>
            {(d) => <Table rows={d.stocks ?? []} columns={moverColumns} onRowClick={(r: any) => onStock(r.symbol)} />}
          </Loaded>
        </Card>
      </div>
      <p className="muted note">
        Prices are unadjusted: a very large move can be a split, bonus or other corporate action rather than a real
        gain or loss. Open the stock to see its corporate actions.
      </p>

      <div className="grid two">
        <Card
          title="Most active"
          extra={
            <Segmented
              options={[
                { value: 'value', label: 'By turnover' },
                { value: 'volume', label: 'By volume' },
              ]}
              value={sortBy}
              onChange={setSortBy}
            />
          }
        >
          <Loaded state={active}>
            {(d) => (
              <Table
                rows={d.stocks ?? []}
                onRowClick={(r: any) => onStock(r.symbol)}
                columns={[
                  { header: 'Symbol', cell: (r: any) => <strong>{r.symbol}</strong> },
                  { header: 'Close', cell: (r: any) => num(r.close), numeric: true },
                  { header: 'Change', cell: (r: any) => <Pct value={r.pct_change} />, numeric: true },
                  { header: 'Volume', cell: (r: any) => big(r.volume), numeric: true },
                  { header: 'Turnover ₹ Cr', cell: (r: any) => num(Math.round(r.traded_value / 1e7)), numeric: true },
                ]}
              />
            )}
          </Loaded>
        </Card>
        <Card title="Index movers" extra={<Segmented options={PERIODS} value={period} onChange={setPeriod} />}>
          <Loaded state={indexMovers}>
            {(d) => (
              <div className="grid tight">
                <Table rows={d.gainers ?? []} columns={indexColumns} onRowClick={(r: any) => onIndex(r.index)} />
                <Table rows={d.losers ?? []} columns={indexColumns} onRowClick={(r: any) => onIndex(r.index)} />
              </div>
            )}
          </Loaded>
        </Card>
      </div>
    </>
  )
}
