import { useEffect, useState } from 'react'
import { health } from './api'
import { Compare } from './pages/Compare'
import { Explorer } from './pages/Explorer'
import { Indices } from './pages/Indices'
import { Market } from './pages/Market'
import { Stock } from './pages/Stock'

const TABS = ['Market', 'Stock', 'Indices', 'Compare', 'Tool explorer'] as const
type Tab = (typeof TABS)[number]

export default function App() {
  const [tab, setTab] = useState<Tab>('Market')
  const [symbol, setSymbol] = useState('RELIANCE')
  const [index, setIndex] = useState('Nifty 50')
  const [status, setStatus] = useState<'checking' | 'ok' | 'down'>('checking')

  useEffect(() => {
    const check = () =>
      health().then(
        () => setStatus('ok'),
        () => setStatus('down'),
      )
    void check()
    const timer = setInterval(check, 60_000)
    return () => clearInterval(timer)
  }, [])

  const openStock = (s: string) => {
    setSymbol(s)
    setTab('Stock')
  }
  const openIndex = (name: string) => {
    setIndex(name)
    setTab('Indices')
  }

  return (
    <>
      <header className="topbar">
        <span className="brand">NSE Market Dashboard</span>
        <nav>
          {TABS.map((t) => (
            <button key={t} type="button" className={t === tab ? 'active' : ''} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </nav>
        <span className={`status ${status}`}>
          {status === 'ok' ? 'NSE MCP connected' : status === 'down' ? 'NSE MCP unreachable' : 'Connecting…'}
        </span>
      </header>
      <main>
        {tab === 'Market' && <Market onStock={openStock} onIndex={openIndex} />}
        {tab === 'Stock' && <Stock key={symbol} symbol={symbol} onSymbol={setSymbol} />}
        {tab === 'Indices' && <Indices index={index} onIndex={setIndex} />}
        {tab === 'Compare' && <Compare />}
        {tab === 'Tool explorer' && <Explorer />}
      </main>
      <footer>
        End-of-day data from the official NSE Bhavcopy MCP server. For educational and research purposes only; not
        investment advice.
      </footer>
    </>
  )
}
