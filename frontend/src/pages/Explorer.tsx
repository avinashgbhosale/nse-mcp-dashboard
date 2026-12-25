import { useEffect, useRef, useState } from 'react'
import { callTool, listTools, type Args, type ToolInfo } from '../api'
import { Card } from '../ui'

function toArgs(tool: ToolInfo, values: Record<string, string>): Args {
  const args: Args = {}
  for (const [name, spec] of Object.entries(tool.input_schema.properties ?? {})) {
    const raw = (values[name] ?? '').trim()
    if (spec.type === 'integer' || spec.type === 'number') {
      // Non-numeric text is sent as typed so the validation error names what was entered.
      if (raw !== '') args[name] = Number.isNaN(Number(raw)) ? raw : Number(raw)
    } else if (spec.type === 'array') {
      const items = raw.split(',').map((s) => s.trim()).filter(Boolean)
      if (items.length) args[name] = items
    } else if (spec.type === 'boolean') {
      if (raw !== '') args[name] = raw === 'true'
    } else if (raw !== '' || tool.input_schema.required?.includes(name)) {
      // An empty string is a valid value for a required text field (e.g. an empty index filter).
      args[name] = raw
    }
  }
  return args
}

export function Explorer() {
  const [tools, setTools] = useState<ToolInfo[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selected, setSelected] = useState('')
  const [values, setValues] = useState<Record<string, string>>({})
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    listTools().then(
      (list) => {
        setTools(list)
        setSelected((current) => current || list[0]?.name || '')
      },
      (err: Error) => setLoadError(err.message),
    )
  }, [])

  const tool = tools.find((t) => t.name === selected)

  // Bumped on every run and tool switch so a slow response cannot land under another tool.
  const runId = useRef(0)

  const run = async () => {
    if (!tool) return
    const id = ++runId.current
    const props = tool.input_schema.properties ?? {}
    const missing = (tool.input_schema.required ?? []).filter(
      (name) => props[name]?.type !== 'string' && !(values[name] ?? '').trim(),
    )
    if (missing.length) {
      setResult({ ok: false, text: `Required: ${missing.join(', ')}` })
      return
    }
    setRunning(true)
    let next: { ok: boolean; text: string }
    try {
      const data = await callTool(tool.name, toArgs(tool, values))
      next = { ok: true, text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }
    } catch (err) {
      next = { ok: false, text: (err as Error).message }
    }
    if (id !== runId.current) return
    setResult(next)
    setRunning(false)
  }

  if (loadError) return <p className="error">{loadError}</p>

  return (
    <div className="grid side">
      <Card title={`Tools (${tools.length})`}>
        <ul className="tool-list scroll">
          {tools.map((t) => (
            <li key={t.name}>
              <button
                type="button"
                className={t.name === selected ? 'active' : ''}
                onClick={() => {
                  runId.current++
                  setSelected(t.name)
                  setValues({})
                  setResult(null)
                  setRunning(false)
                }}
              >
                {t.name}
              </button>
            </li>
          ))}
        </ul>
      </Card>

      {tool && (
        <div>
          <Card title={tool.name}>
            <p className="description">{tool.description}</p>
            <form
              className="tool-form"
              onSubmit={(e) => {
                e.preventDefault()
                void run()
              }}
            >
              {Object.entries(tool.input_schema.properties ?? {}).map(([name, spec]) => (
                <label key={name}>
                  <span>
                    {name}
                    {tool.input_schema.required?.includes(name) ? ' *' : ''} <em>{spec.type === 'array' ? 'comma-separated list' : spec.type}</em>
                  </span>
                  <input
                    value={values[name] ?? ''}
                    inputMode={spec.type === 'integer' ? 'numeric' : undefined}
                    onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))}
                  />
                  {spec.description && <small>{spec.description}</small>}
                </label>
              ))}
              <button type="submit" disabled={running}>
                {running ? 'Running…' : 'Run tool'}
              </button>
            </form>
          </Card>
          {result && (
            <Card title={result.ok ? 'Result' : 'Error'}>
              <pre className={result.ok ? 'result' : 'result error'}>{result.text}</pre>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}
