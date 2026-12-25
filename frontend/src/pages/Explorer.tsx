import { useEffect, useState } from 'react'
import { callTool, listTools, type Args, type ToolInfo } from '../api'
import { Card } from '../ui'

function toArgs(tool: ToolInfo, values: Record<string, string>): Args {
  const args: Args = {}
  for (const [name, spec] of Object.entries(tool.input_schema.properties ?? {})) {
    const raw = (values[name] ?? '').trim()
    if (spec.type === 'integer' || spec.type === 'number') {
      if (raw !== '') args[name] = Number(raw)
    } else if (spec.type === 'array') {
      args[name] = raw.split(',').map((s) => s.trim()).filter(Boolean)
    } else if (spec.type === 'boolean') {
      args[name] = raw === 'true'
    } else {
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

  const run = async () => {
    if (!tool) return
    setRunning(true)
    try {
      const data = await callTool(tool.name, toArgs(tool, values))
      setResult({ ok: true, text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) })
    } catch (err) {
      setResult({ ok: false, text: (err as Error).message })
    } finally {
      setRunning(false)
    }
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
                  setSelected(t.name)
                  setValues({})
                  setResult(null)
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
                    {name} <em>{spec.type === 'array' ? 'comma-separated list' : spec.type}</em>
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
