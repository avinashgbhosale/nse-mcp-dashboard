import { useEffect, useState } from 'react'

export interface ToolInfo {
  name: string
  description: string
  input_schema: {
    properties?: Record<string, { type?: string; description?: string; items?: { type?: string } }>
    required?: string[]
  }
}

export type Args = Record<string, unknown>

async function parse(res: Response) {
  const body = await res.json().catch(() => null)
  if (res.ok) return body
  const detail = body?.detail
  if (typeof detail === 'string') throw new Error(detail)
  if (detail?.errors) {
    throw new Error(
      detail.errors
        .map((e: { field?: string; message: string }) => (e.field ? `${e.field}: ${e.message}` : e.message))
        .join('; '),
    )
  }
  throw new Error(`Request failed (${res.status})`)
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function callTool<T = any>(name: string, args: Args = {}): Promise<T> {
  const res = await fetch(`/api/tools/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  const data = (await parse(res)).data
  // The upstream reports problems such as an unknown symbol as a successful result with an `error` field.
  if (data && typeof data.error === 'string') throw new Error([data.error, data.hint].filter(Boolean).join('. '))
  return data
}

export async function listTools(): Promise<ToolInfo[]> {
  return (await parse(await fetch('/api/tools'))).tools
}

export async function health() {
  return parse(await fetch('/api/health'))
}

export interface ToolState<T> {
  data: T | null
  error: string | null
  loading: boolean
}

/** Calls a tool whenever its arguments change. Pass null to skip the call. */
export function useTool<T = any>(name: string, args: Args | null): ToolState<T> {
  const key = args === null ? null : JSON.stringify(args)
  const [state, setState] = useState<ToolState<T> & { key: string | null }>({
    data: null,
    error: null,
    loading: false,
    key: null,
  })

  useEffect(() => {
    if (key === null) return
    let stale = false
    callTool<T>(name, JSON.parse(key)).then(
      (data) => !stale && setState({ data, error: null, loading: false, key }),
      (err: Error) => !stale && setState({ data: null, error: err.message, loading: false, key }),
    )
    return () => {
      stale = true
    }
  }, [name, key])

  if (key === null) return { data: null, error: null, loading: false }
  if (state.key !== key) return { data: null, error: null, loading: true }
  return state
}
