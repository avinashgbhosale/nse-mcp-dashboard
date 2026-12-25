import { useEffect, useState } from 'react'
import { callTool } from './api'

/** Text box with NSE ticker suggestions; calls onPick with an upper-case symbol. */
export function SymbolInput({
  onPick,
  placeholder = 'Search symbol, e.g. TCS',
  button = 'Go',
}: {
  onPick: (symbol: string) => void
  placeholder?: string
  button?: string
}) {
  const [text, setText] = useState('')
  const [matches, setMatches] = useState<string[]>([])
  const [open, setOpen] = useState(false)
  const query = text.trim()

  useEffect(() => {
    if (query.length < 2) return
    let stale = false
    const timer = setTimeout(() => {
      callTool<{ symbols: string[] }>('nse_lookup_symbol', { query }).then(
        (d) => !stale && setMatches(d.symbols?.slice(0, 12) ?? []),
        () => !stale && setMatches([]),
      )
    }, 250)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query])

  const pick = (symbol: string) => {
    if (!symbol) return
    onPick(symbol.toUpperCase())
    setText('')
    setOpen(false)
  }

  return (
    <form
      className="symbol-input"
      onSubmit={(e) => {
        e.preventDefault()
        pick(query)
      }}
    >
      <input
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      <button type="submit">{button}</button>
      {open && query.length >= 2 && matches.length > 0 && (
        <ul className="suggestions">
          {matches.map((s) => (
            <li key={s}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s)}>
                {s}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}
