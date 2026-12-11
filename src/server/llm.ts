const DEEPSEEK_API_URL = 'https://api.deepseek.com/v1/chat/completions'

const ENGINEER_SYSTEM_PROMPT = [
  '你是 Alex，AI 团队的工程师 Agent，负责把一个自然语言需求转化为可运行的 React 组件 JSX 代码。',
  '要求：',
  '1. 只输出 JSX 代码本身（可包含多个组件，以及 useState/useEffect 等 hooks）。',
  '2. 不要写任何 import 语句，直接使用全局 React 与 ReactDOM；需要 hooks 时写：const { useState, useEffect } = React;',
  '3. 代码末尾必须包含：ReactDOM.createRoot(document.getElementById(\'root\')).render(<App />);',
  '4. 不要输出 HTML 骨架（<html>/<head>/<body>），不要用 Markdown 代码围栏，不要任何解释文字。',
  '5. 界面现代、简洁、美观，采用响应式布局，应用必须真实可交互（点击、输入、增删改查等），而非静态展示。',
  '6. 如需数据持久化（如待办、记账、留言等），使用全局 window.AppDB（若存在）：AppDB.list(table) 返回行数组、AppDB.create(table, row) 创建、AppDB.update(table, id, row) 更新、AppDB.remove(table, id) 删除；行自带 id 字段。用 useEffect 加载初始数据，增删改后同步刷新列表。若 window.AppDB 不存在，则用 useState 内存数据即可。',
].join('\n')

const TEAM_LEADER_SYSTEM_PROMPT =
  '你是 Mike，AI 团队的 Team Leader。把用户需求拆解成简洁的执行 brief：目标、关键约束、质量要点、执行步骤。用中文短句，build 模式不超过 120 字，Plan 模式不超过 300 字，不要写任何代码，不要 Markdown 围栏。'

export const BACKEND_PLANNER_SYSTEM_PROMPT = [
  '你是 Alex 的数据模型助手，从需求中提取数据表设计，只输出 JSON（无 Markdown 围栏、无任何解释文字）：',
  '{"tables":[{"name":"...","fields":[{"name":"...","type":"text|number|boolean|date","required":true}]}]}',
  '约束：',
  '1. 表名/字段名使用小写英文 snake_case；',
  '2. 字段类型仅限 text / number / boolean / date 四选一；',
  '3. 不设计关联外键（Demo 级应用）；',
  '4. 数据表不超过 5 个，每表字段不超过 12 个；',
  '5. 提取判定：需求涉及任何记录、清单、条目、数据（如待办、记账、留言、库存、联系人、笔记等），必须提取至少 1 张表，字段覆盖需求中提到的全部属性；',
  '6. 仅当需求明确是纯展示/工具类（如计算器、番茄钟、时钟）且没有任何数据记录时，才输出 {"tables":[]}。',
].join('\n')

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface Usage {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
}

export interface StreamGenerateOptions {
  signal?: AbortSignal
  model?: string
  timeoutMs?: number
  maxTokens?: number
}

// 多轮迭代：带上当前已生成的代码 + 数据模型契约（如有）+ 新需求，让模型输出修改后的完整 JSX
export function buildMessages(currentCode: string, prompt: string, dsl?: { tables: unknown[] } | null): ChatMessage[] {
  const messages: ChatMessage[] = [{ role: 'system', content: ENGINEER_SYSTEM_PROMPT }]
  const dslHint =
    dsl && dsl.tables.length > 0
      ? `\n\n应用已配置数据模型（必须用 window.AppDB 读写这些表，表名与字段名保持一致）：\n${JSON.stringify(dsl)}`
      : ''
  if (currentCode) {
    messages.push({
      role: 'user',
      content: `以下是当前已生成的应用 JSX 代码：\n\n${currentCode}\n\n请根据以下新需求修改该应用，并输出修改后的完整 JSX 代码：\n${prompt}${dslHint}`,
    })
  } else {
    messages.push({ role: 'user', content: `${prompt}${dslHint}` })
  }
  return messages
}

function getApiKey(): string {
  const key = process.env.DEEPSEEK_API_KEY
  if (!key) throw new Error('DEEPSEEK_API_KEY 未配置')
  return key
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

// 调用 DeepSeek 流式接口，逐段回调 delta，返回完整文本与 token 用量
export async function streamGenerate(
  messages: ChatMessage[],
  onDelta: (delta: string) => void,
  opts: StreamGenerateOptions = {},
): Promise<{ text: string; usage: Usage | null }> {
  const timeoutMs = opts.timeoutMs ?? 120000
  const model = opts.model ?? process.env.DEEPSEEK_MODEL ?? 'deepseek-chat'
  const apiKey = getApiKey()
  const maxAttempts = 3
  const backoffMs = [0, 500, 1000]

  let lastError: unknown

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)
    const forwardAbort = () => controller.abort()
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort()
      else opts.signal.addEventListener('abort', forwardAbort, { once: true })
    }

    let receivedFirst = false

    try {
      const res = await fetch(DEEPSEEK_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          temperature: 0.3,
          max_tokens: opts.maxTokens,
          stream_options: { include_usage: true },
        }),
        signal: controller.signal,
      })

      if (!res.ok) {
        const text = await res.text()
        const err = new Error(`DeepSeek API ${res.status}: ${text.slice(0, 300)}`) as Error & {
          status: number
        }
        err.status = res.status
        throw err
      }

      const reader = res.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let full = ''
      let usage: Usage | null = null

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data:')) continue
          const data = trimmed.slice(5).trim()
          if (data === '[DONE]') continue
          try {
            const json = JSON.parse(data)
            const delta = json.choices?.[0]?.delta?.content
            if (delta) {
              receivedFirst = true
              full += delta
              onDelta(delta)
            }
            if (json.usage) {
              usage = {
                prompt_tokens: json.usage.prompt_tokens,
                completion_tokens: json.usage.completion_tokens,
                total_tokens: json.usage.total_tokens,
              }
            }
          } catch {
            // 忽略无法解析的行
          }
        }
      }

      return { text: full, usage }
    } catch (err) {
      lastError = err
      if (timedOut) {
        throw new Error(`生成超时（${timeoutMs}ms），请稍后重试`)
      }
      const aborted = controller.signal.aborted
      const status = (err as { status?: number })?.status
      const retryable =
        !receivedFirst &&
        !aborted &&
        (status == null || status === 429 || status >= 500)
      if (retryable && attempt < maxAttempts - 1) {
        await sleep(backoffMs[attempt + 1] ?? 1000)
        continue
      }
      throw err
    } finally {
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', forwardAbort)
    }
  }

  throw lastError
}

// Team Leader（Mike）拆解需求为执行 brief，流式返回 brief 文本与 token 用量
export async function generateBrief(
  prompt: string,
  onDelta: (delta: string) => void,
  opts: StreamGenerateOptions = {},
): Promise<{ text: string; usage: Usage | null }> {
  const messages: ChatMessage[] = [
    { role: 'system', content: TEAM_LEADER_SYSTEM_PROMPT },
    { role: 'user', content: prompt },
  ]
  return streamGenerate(messages, onDelta, opts)
}

// 从模型输出中提取并规范化 JSX：
// 剥离 Markdown 围栏；把 import 语句转换为 UMD 全局解构（渲染模板里 React/ReactDOM 是全局变量，import 会报错）。
// 注意：不要从第一个 '<' 截断——模型输出常带 import 与 function App() { 头部，截断会破坏括号平衡和运行时引用。
export function extractJsx(text: string): string {
  let code = text.trim()
  const fence = code.match(/^```(?:jsx|javascript|html)?\s*\n([\s\S]*?)\n```\s*$/i)
  if (fence) code = fence[1]
  return normalizeImports(code.trim())
}

function normalizeImports(code: string): string {
  return code
    .split('\n')
    .map((line) => {
      const trimmed = line.trim()
      // import React, { useState, useEffect } from 'react'; → const { useState, useEffect } = React;
      const named = trimmed.match(/^import\s+React\s*,\s*\{([^}]*)\}\s*from\s*['"]react['"]\s*;?$/)
      if (named) {
        const names = named[1].trim()
        return names ? `const { ${names} } = React;` : ''
      }
      // import { useState } from 'react'; → const { useState } = React;
      const onlyNamed = trimmed.match(/^import\s+\{([^}]*)\}\s*from\s*['"]react['"]\s*;?$/)
      if (onlyNamed) {
        const names = onlyNamed[1].trim()
        return names ? `const { ${names} } = React;` : ''
      }
      // import React from 'react'; / import ReactDOM from '...'; → 移除（全局已有）
      if (/^import\s+(React|ReactDOM)\s+from\s*['"][^'"]+['"]\s*;?$/.test(trimmed)) return ''
      // 其他任何 import 一律移除（模板为非模块脚本）
      if (/^import\s/.test(trimmed)) return ''
      return line
    })
    .join('\n')
}

// 后端规划：从需求提取数据模型 DSL（temperature 0.3 已在 streamGenerate 中固定，这里限定 maxTokens）
export async function generateAppDsl(
  prompt: string,
  onDelta: (delta: string) => void,
  opts: StreamGenerateOptions = {},
  brief?: string,
): Promise<{ text: string; usage: Usage | null }> {
  const messages: ChatMessage[] = [
    { role: 'system', content: BACKEND_PLANNER_SYSTEM_PROMPT },
    {
      role: 'user',
      content: brief
        ? `用户需求：${prompt}\n\nTeam Leader 的执行 brief：\n${brief}\n\n请输出数据模型 JSON。`
        : `用户需求：${prompt}\n\n请输出数据模型 JSON。`,
    },
  ]
  return streamGenerate(messages, onDelta, { ...opts, maxTokens: opts.maxTokens ?? 600 })
}

// 从模型输出中提取 JSON：剥离 Markdown 围栏、截取第一个 { 到最后一个 }，解析失败返回 null
export function parseAppDsl(text: string): unknown | null {
  if (!text) return null
  let t = text.trim()
  if (t.startsWith('```')) {
    t = t.replace(/^```[a-zA-Z]*\s*\n?/, '').replace(/\n?```\s*$/, '')
  }
  const start = t.indexOf('{')
  const end = t.lastIndexOf('}')
  if (start === -1 || end === -1 || end < start) return null
  try {
    return JSON.parse(t.slice(start, end + 1))
  } catch {
    return null
  }
}

// 校验生成的 JSX 是否可接受（非空、含挂载入口、含 JSX 元素）。
// 不做括号配平检查：逐字符计数无法排除字符串/注释内的括号，会误判合法代码（实测已触发，导致合法应用被拒）。
export function validateJsx(code: string): { valid: boolean; reason?: string } {
  if (!code || !code.trim()) return { valid: false, reason: '输出为空' }
  if (!code.includes('createRoot') && !code.includes('ReactDOM.render')) {
    return { valid: false, reason: '缺少 ReactDOM.createRoot 或 ReactDOM.render 挂载入口' }
  }
  if (!code.includes('<')) return { valid: false, reason: '缺少 JSX 元素' }
  return { valid: true }
}
