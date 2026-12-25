import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { num } from './format'

export function PriceChart({ rows }: { rows: { date: string; close: number }[] }) {
  if (!rows.length) return <p className="muted">No price data.</p>
  const rising = rows[rows.length - 1].close >= rows[0].close
  const color = rising ? '#22c55e' : '#ef4444'
  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#263043" vertical={false} />
          <XAxis dataKey="date" tick={{ fill: '#8b97ab', fontSize: 11 }} minTickGap={48} tickLine={false} />
          <YAxis
            domain={['auto', 'auto']}
            tick={{ fill: '#8b97ab', fontSize: 11 }}
            tickFormatter={(v: number) => num(v)}
            width={70}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            contentStyle={{ background: '#111827', border: '1px solid #263043', borderRadius: 8 }}
            labelStyle={{ color: '#8b97ab' }}
            formatter={(v) => [num(v), 'Close']}
          />
          <Area type="monotone" dataKey="close" stroke={color} strokeWidth={2} fill="url(#fill)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
