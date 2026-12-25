import { useState } from 'react'
import { useTool } from '../api'
import { num } from '../format'
import { PriceChart } from '../PriceChart'
import { Card, Loaded, Pct, Segmented, Stat, Table } from '../ui'

const MONTHS = [1, 3, 6, 12] as const

function Ratio({ label, r }: { label: string; r: any }) {
  if (!r) return null
  return (
    <Stat
      label={label}
      value={num(r.current)}
      sub={`range ${num(r.min)} – ${num(r.max)} · higher than ${num(r.percentile)}% of days`}
    />
  )
}

export function Indices({ index, onIndex }: { index: string; onIndex: (name: string) => void }) {
  const [months, setMonths] = useState<(typeof MONTHS)[number]>(6)
  const [filter, setFilter] = useState('')

  const snapshot = useTool('get_index_snapshot', { date: 'today', filter: '' })
  const history = useTool('get_index_history', { indexName: index, months, endDate: 'today' })
  const perf = useTool('get_index_performance', { indexName: index, date: 'today' })
  const valuation = useTool('get_index_valuation', { indexName: index, months: 12, date: 'today' })

  return (
    <div className="grid side">
      <Card
        title="All indices"
        extra={
          <input
            value={filter}
            placeholder="Filter, e.g. bank"
            aria-label="Filter indices"
            onChange={(e) => setFilter(e.target.value)}
          />
        }
      >
        <Loaded state={snapshot}>
          {(s) => (
            <div className="scroll">
              <Table
                rows={(s.indices ?? []).filter((r: any) =>
                  r.indexName.toLowerCase().includes(filter.trim().toLowerCase()),
                )}
                onRowClick={(r: any) => onIndex(r.indexName)}
                columns={[
                  {
                    header: 'Index',
                    cell: (r: any) => (r.indexName === index ? <strong>{r.indexName}</strong> : r.indexName),
                  },
                  { header: 'Close', cell: (r: any) => num(r.close), numeric: true },
                  { header: 'Change', cell: (r: any) => <Pct value={r.pctChange} />, numeric: true },
                ]}
              />
            </div>
          )}
        </Loaded>
      </Card>

      <div>
        <Card
          title={index}
          extra={
            <Segmented
              options={MONTHS.map((m) => ({ value: m, label: m === 12 ? '1Y' : `${m}M` }))}
              value={months}
              onChange={setMonths}
            />
          }
        >
          <Loaded state={history}>
            {(h) => (
              <>
                <PriceChart rows={h.data ?? []} />
                <div className="stats">
                  <Stat label="Last close" value={num(h.summary?.last_close)} />
                  <Stat label="Period return" value={<Pct value={h.summary?.return_pct} />} />
                  <Stat label="Period high" value={num(h.summary?.period_high)} />
                  <Stat label="Period low" value={num(h.summary?.period_low)} />
                  <Stat label="Turnover (last day)" value={`₹${num(h.data?.at(-1)?.turnoverCr)} Cr`} />
                </div>
              </>
            )}
          </Loaded>
        </Card>

        <Card title="Returns">
          <Loaded state={perf}>
            {(p) => (
              <>
                <div className="stats">
                  {Object.entries<any>(p.returns ?? {}).map(([label, v]) => (
                    <Stat key={label} label={label} value={<Pct value={v.return_pct} />} />
                  ))}
                </div>
                {p.high_low_52w && (
                  <div className="stats">
                    <Stat
                      label="52-week high"
                      value={num(p.high_low_52w.high)}
                      sub={<><Pct value={p.high_low_52w.pct_below_high} /> · {p.high_low_52w.high_date}</>}
                    />
                    <Stat
                      label="52-week low"
                      value={num(p.high_low_52w.low)}
                      sub={<><Pct value={p.high_low_52w.pct_above_low} /> · {p.high_low_52w.low_date}</>}
                    />
                  </div>
                )}
                {p.warning && <p className="error">{p.warning}</p>}
              </>
            )}
          </Loaded>
        </Card>

        <Card title="Valuation (1-year window)">
          <Loaded state={valuation}>
            {(v) => (
              <div className="stats">
                <Ratio label="P/E" r={v.pe} />
                <Ratio label="P/B" r={v.pb} />
                <Ratio label="Dividend yield %" r={v.div_yield_pct} />
              </div>
            )}
          </Loaded>
        </Card>
      </div>
    </div>
  )
}
