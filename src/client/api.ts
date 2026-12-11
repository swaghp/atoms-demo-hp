export interface Project {
  id: string
  name: string
  code: string
  app_dsl: string | null
  created_at: number
  updated_at: number
  message_count: number
}

export interface AppDsl {
  tables: {
    name: string
    fields: {
      name: string
      type: 'text' | 'number' | 'boolean' | 'date'
      required?: boolean
    }[]
  }[]
}

export interface ProjectVersion {
  id: string
  message: string | null
  created_at: number
}

export type AgentId = 'team_leader' | 'engineer'

export interface AgentInfo {
  id: AgentId
  name: string
  role: string
  steps?: string[]
}

export interface Message {
  id: string
  project_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: number
  agent: AgentId | null
}

export interface Usage {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
}

/** 后端 messages 表返回的原始行：用量为扁平列 */
interface RawMessage {
  id: string
  project_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: number
  agent: string | null
  usage_prompt_tokens: number | null
  usage_completion_tokens: number | null
  usage_total_tokens: number | null
}

function toMessage(row: RawMessage): Message & { usage: Usage | null } {
  const usage =
    row.usage_total_tokens != null
      ? {
          prompt_tokens: row.usage_prompt_tokens ?? 0,
          completion_tokens: row.usage_completion_tokens ?? 0,
          total_tokens: row.usage_total_tokens,
        }
      : null
  return {
    id: row.id,
    project_id: row.project_id,
    role: row.role,
    content: row.content,
    created_at: row.created_at,
    agent: row.agent === 'team_leader' || row.agent === 'engineer' ? row.agent : null,
    usage,
  }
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

export async function getProject(id: string) {
  const data = await request<{ project: Project; messages: RawMessage[] }>(`/api/projects/${id}`)
  return { project: data.project, messages: data.messages.map(toMessage) }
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

export function listProjectVersions(id: string) {
  return request<{ versions: ProjectVersion[] }>(`/api/projects/${id}/versions`)
}

export function restoreProjectVersion(id: string, versionId: string) {
  return request<{ project: Project }>(`/api/projects/${id}/versions/${versionId}/restore`, {
    method: 'POST',
  })
}

export type GenerateEvent =
  | { type: 'agent'; id: string; name: string; role: string; steps?: string[] }
  | { type: 'delta'; text: string }
  | { type: 'restart' }
  | {
      type: 'done'
      code: string
      usage: Usage | null
      plan?: string
      brief_usage?: Usage | null
      app?: { name: string; dsl: AppDsl } | null
    }
  | { type: 'error'; code: string; message: string }

export interface GenerateHandlers {
  onAgent?: (agent: AgentInfo) => void
  onDelta?: (text: string) => void
  onRestart?: () => void
  onDone?: (
    code: string,
    usage: Usage | null,
    plan?: string,
    briefUsage?: Usage | null,
    app?: { name: string; dsl: AppDsl } | null,
  ) => void
  onError?: (code: string, message: string) => void
}

export interface GenerateOptions {
  model?: string
  mode?: 'build' | 'plan'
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
    body: JSON.stringify({
      prompt,
      ...(opts.model ? { model: opts.model } : {}),
      ...(opts.mode ? { mode: opts.mode } : {}),
    }),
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

      if (event.type === 'agent') {
        handlers.onAgent?.({
          id: event.id as AgentId,
          name: event.name,
          role: event.role,
          steps: event.steps,
        })
      } else if (event.type === 'delta') handlers.onDelta?.(event.text)
      else if (event.type === 'restart') handlers.onRestart?.()
      else if (event.type === 'done')
        handlers.onDone?.(
          event.code,
          event.usage ?? null,
          event.plan,
          event.brief_usage ?? null,
          event.app ?? null,
        )
      else if (event.type === 'error') handlers.onError?.(event.code ?? '', event.message)
    }
  }
}
