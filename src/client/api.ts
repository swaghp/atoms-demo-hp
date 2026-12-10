export interface Project {
  id: string
  name: string
  code: string
  created_at: number
  updated_at: number
  message_count: number
}

export interface Message {
  id: string
  project_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: number
}

export interface Usage {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
}

function parseErrorMessage(data: unknown, fallback: string): string {
  if (data && typeof data === 'object') {
    const err = (data as { error?: unknown }).error
    if (err && typeof err === 'object') {
      const message = (err as { message?: unknown }).message
      if (typeof message === 'string' && message) return message
    }
    if (typeof err === 'string' && err) return err
  }
  return fallback
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (!res.ok) {
    let message = `请求失败 (${res.status})`
    try {
      const data = await res.json()
      message = parseErrorMessage(data, message)
    } catch {
      // 忽略非 JSON 响应体
    }
    throw new Error(message)
  }
  return res.json() as Promise<T>
}

export function listProjects() {
  return request<{ projects: Project[] }>('/api/projects')
}

export function createProject(name: string) {
  return request<{ project: Project }>('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
}

export function getProject(id: string) {
  return request<{ project: Project; messages: Message[] }>(`/api/projects/${id}`)
}

export function renameProject(id: string, name: string) {
  return request<{ project: Project }>(`/api/projects/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
}

export function deleteProject(id: string) {
  return request<{ ok: boolean }>(`/api/projects/${id}`, { method: 'DELETE' })
}

export type GenerateEvent =
  | { type: 'delta'; text: string }
  | { type: 'restart' }
  | { type: 'done'; code: string; usage: Usage | null }
  | { type: 'error'; code: string; message: string }

export interface GenerateHandlers {
  onDelta?: (text: string) => void
  onRestart?: () => void
  onDone?: (code: string, usage: Usage | null) => void
  onError?: (code: string, message: string) => void
}

export interface GenerateOptions {
  model?: string
  signal?: AbortSignal
}

/**
 * 通过 POST + ReadableStream 消费后端 SSE 流。
 * 事件形如 `data: {"type":"delta","text":"..."}`。
 */
export async function generateProject(
  projectId: string,
  prompt: string,
  handlers: GenerateHandlers = {},
  opts: GenerateOptions = {},
): Promise<void> {
  const res = await fetch(`/api/projects/${projectId}/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, ...(opts.model ? { model: opts.model } : {}) }),
    signal: opts.signal,
  })

  if (!res.ok || !res.body) {
    let message = `生成失败 (${res.status})`
    try {
      const data = await res.json()
      message = parseErrorMessage(data, message)
    } catch {
      // 忽略非 JSON 响应体
    }
    throw new Error(message)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    if (opts.signal?.aborted) {
      throw new DOMException('The operation was aborted.', 'AbortError')
    }
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (!payload) continue

      let event: GenerateEvent
      try {
        event = JSON.parse(payload) as GenerateEvent
      } catch {
        continue
      }

      if (event.type === 'delta') handlers.onDelta?.(event.text)
      else if (event.type === 'restart') handlers.onRestart?.()
      else if (event.type === 'done') handlers.onDone?.(event.code, event.usage ?? null)
      else if (event.type === 'error') handlers.onError?.(event.code ?? '', event.message)
    }
  }
}
