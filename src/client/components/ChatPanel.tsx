import { useEffect, useRef, useState } from 'react'
import type { AgentInfo, AppDsl, Message, Usage } from '../api'

export interface ChatMessage extends Message {
  usage?: Usage | null
  elapsedMs?: number
  briefUsage?: Usage | null
  appDsl?: AppDsl | null
  model?: string
}

export type GenerateStatus = 'idle' | 'generating' | 'success' | 'error'
export type GeneratePhase = 'planning' | 'coding' | 'done'

interface ChatPanelProps {
  messages: ChatMessage[]
  streaming: boolean
  /** 当前正在流式输出的 agent（Mike/Alex） */
  currentAgent: AgentInfo | null
  /** Mike 已流完的 brief（委派给 Alex 时冻结展示） */
  briefText: string
  /** 当前 agent 的流式文本 */
  streamText: string
  /** Alex 的执行步骤（来自 agent 事件） */
  steps: string[]
  /** 当前进行中的步骤下标；等于 steps.length 表示全部完成 */
  stepProgress: number
  error: string | null
  status: GenerateStatus
  phase: GeneratePhase
  elapsedSeconds: number
  model: string
  onModelChange: (model: string) => void
  onSend: (prompt: string) => void
  onStop: () => void
  onRetry: () => void
}

function stripFence(text: string): string {
  return text
    .replace(/^\s*```(?:html|jsx|javascript)?\s*\n?/i, '')
    .replace(/\n?```\s*$/, '')
    .trim()
}

function formatSeconds(total: number): string {
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** 每百万 tokens 价格（¥） */
const MODEL_PRICES: Record<string, { input: number; output: number }> = {
  'deepseek-chat': { input: 2, output: 8 },
  'deepseek-reasoner': { input: 4, output: 16 },
}

function estimateCost(model: string, usage: Usage): string {
  const price = MODEL_PRICES[model] ?? MODEL_PRICES['deepseek-chat']
  const cost = (usage.prompt_tokens * price.input + usage.completion_tokens * price.output) / 1_000_000
  return `约 ¥${cost.toFixed(4)}`
}

function isCode(content: string): boolean {
  return content.includes('<') && (content.includes('createRoot') || content.includes('render('))
}

const PHASE_META: Record<GeneratePhase, { icon: string; label: string; cls: string }> = {
  planning: { icon: '⚙️', label: 'Mike 规划中', cls: 'text-amber-600' },
  coding: { icon: '⌨️', label: 'Alex 编码中', cls: 'text-sky-600' },
  done: { icon: '✅', label: '完成', cls: 'text-emerald-600' },
}

const AGENT_META: Record<string, { initial: string; avatarCls: string; label: string }> = {
  team_leader: {
    initial: 'M',
    avatarCls: 'bg-gradient-to-br from-violet-500 to-purple-600',
    label: 'Team Leader',
  },
  engineer: {
    initial: 'A',
    avatarCls: 'bg-gradient-to-br from-sky-500 to-blue-600',
    label: 'Engineer',
  },
}

export default function ChatPanel({
  messages,
  streaming,
  currentAgent,
  briefText,
  streamText,
  steps,
  stepProgress,
  error,
  status,
  phase,
  elapsedSeconds,
  model,
  onModelChange,
  onSend,
  onStop,
  onRetry,
}: ChatPanelProps) {
  const [input, setInput] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streamText, briefText, streaming, error])

  const submit = () => {
    const text = input.trim()
    if (!text || streaming) return
    onSend(text)
    setInput('')
  }

  const phaseMeta = PHASE_META[phase]

  return (
    <div className="flex h-full flex-col border-r border-[#e8e8e5] bg-[#f3f3f0]">
      <div className="flex items-center justify-between border-b border-[#e8e8e5] bg-white px-4 py-3">
        <h2 className="text-sm font-semibold text-[#171717]">对话</h2>
        <div className="flex items-center gap-2 text-xs">
          {streaming ? (
            <>
              <span className={`flex items-center gap-1 ${phaseMeta.cls}`}>
                <span>{phaseMeta.icon}</span>
                {phaseMeta.label}
              </span>
              <span className="font-mono text-[#9c9c99]">{formatSeconds(elapsedSeconds)}</span>
            </>
          ) : status === 'error' ? (
            <span className="text-rose-600">生成失败</span>
          ) : status === 'success' ? (
            <span className="text-emerald-600">✅ 完成</span>
          ) : (
            <span className="text-[#9c9c99]">就绪</span>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && !streaming && (
          <div className="mt-8 text-center text-sm text-[#9c9c99]">
            <p className="mb-1 text-lg">✨</p>
            <p>描述你想构建的应用</p>
            <p className="mt-1 text-xs text-[#bdbdb9]">
              例如：「一个可增删改查的待办清单」
            </p>
          </div>
        )}

        {messages.map((msg, i) => {
          const prev = i > 0 ? messages[i - 1] : null
          const delegated =
            msg.agent === 'engineer' &&
            prev?.role === 'assistant' &&
            prev.agent === 'team_leader'
          return (
            <div key={msg.id}>
              {delegated && <DelegationRow />}
              {msg.role === 'user' ? (
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#6e56cf] px-3.5 py-2 text-sm leading-relaxed text-white">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <AgentBubble msg={msg} />
              )}
            </div>
          )
        })}

        {streaming && (
          <div className="space-y-4">
            {/* Alex 阶段：先冻结展示 Mike 的 brief 与委派行 */}
            {currentAgent?.id === 'engineer' && briefText && (
              <>
                <AgentBubble msg={{ content: briefText, agent: 'team_leader' } as ChatMessage} />
                <DelegationRow />
              </>
            )}
            <StreamingBubble
              agent={currentAgent}
              text={streamText}
              steps={steps}
              stepProgress={stepProgress}
              phase={phase}
            />
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-600">
            <p className="whitespace-pre-wrap break-words">{error}</p>
            {status === 'error' && (
              <button
                onClick={onRetry}
                className="mt-2 inline-flex items-center gap-1 rounded-md border border-rose-300 px-2.5 py-1 text-xs font-medium text-rose-600 transition hover:bg-rose-100"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                  <path d="M3 3v5h5" />
                </svg>
                重试
              </button>
            )}
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      <div className="border-t border-[#e8e8e5] bg-white p-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom))]">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-xs text-[#7a7a7a]">
            模型
            <select
              value={model}
              onChange={(e) => onModelChange(e.target.value)}
              disabled={streaming}
              className="rounded-md border border-[#d4d4d1] bg-white px-2 py-1 text-xs text-[#171717] outline-none focus:border-[#6e56cf] disabled:opacity-50"
            >
              <option value="deepseek-chat">deepseek-chat</option>
              <option value="deepseek-reasoner">deepseek-reasoner</option>
            </select>
          </label>
          <span className="text-xs text-[#bdbdb9]">后续消息默认为「构建」模式</span>
        </div>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
          rows={2}
          disabled={streaming}
          placeholder="继续描述修改需求，回车发送，Shift+Enter 换行…"
          className="w-full resize-none rounded-xl border border-[#d4d4d1] bg-white px-3 py-2 text-sm text-[#171717] placeholder-[#bdbdb9] outline-none transition focus:border-[#6e56cf] disabled:opacity-50 md:min-h-[78px]"
        />
        <div className="mt-2 flex justify-end gap-2">
          {streaming ? (
            <button
              onClick={onStop}
              className="rounded-lg border border-rose-300 px-4 py-1.5 text-sm font-medium text-rose-600 transition hover:bg-rose-50"
            >
              ■ 停止
            </button>
          ) : (
            <button
              onClick={submit}
              disabled={!input.trim()}
              className="rounded-lg bg-[#020617] px-4 py-1.5 text-sm font-medium text-white transition hover:bg-[#1a1a2e] disabled:cursor-not-allowed disabled:opacity-40"
            >
              发送
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** 头像 + 名字行 + 气泡内容（按 agent 区分布局） */
function AgentBubble({ msg }: { msg: ChatMessage }) {
  const agent = msg.agent ?? ''
  const meta = AGENT_META[agent]
  const isEngineer = agent === 'engineer'
  const isLeader = agent === 'team_leader'
  const code = isEngineer && isCode(msg.content)
  const text = isLeader || isEngineer ? stripFence(msg.content) : msg.content

  const bubble = (
    <div className="max-w-full rounded-2xl rounded-bl-sm border border-[#e5e5e2] bg-white shadow-sm">
      {isEngineer && code ? (
        <CodeBlock text={text} />
      ) : (
        <div className="whitespace-pre-wrap break-words rounded-xl px-3.5 py-2.5 text-sm leading-relaxed text-[#3f3f46]">
          {text}
        </div>
      )}
      {isEngineer && msg.usage?.total_tokens != null ? (
        <GenerateReport msg={msg} />
      ) : msg.usage?.total_tokens != null ? (
        <div className="flex items-center gap-3 border-t border-[#f0f0ed] px-3 py-1.5 text-xs text-[#bdbdb9]">
          <span>{msg.usage.total_tokens} tokens</span>
          {msg.elapsedMs != null && (
            <span>耗时 {formatSeconds(Math.floor(msg.elapsedMs / 1000))}</span>
          )}
        </div>
      ) : null}
    </div>
  )

  if (!meta) {
    // 历史兼容：无 agent 标记的旧消息
    return (
      <div className="flex justify-start gap-2.5">
        <span className="mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#d4d4d1] text-xs font-bold text-[#4a4a48]">
          AI
        </span>
        <div className="min-w-0">{bubble}</div>
      </div>
    )
  }

  return (
    <div className="flex justify-start gap-2.5">
      <span className={`mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${meta.avatarCls}`}>
        {meta.initial}
      </span>
      <div className="min-w-0">
        <div className="mb-1 flex items-center gap-1.5 text-xs">
          <span className="font-semibold text-[#171717]">{msg.agent === 'engineer' ? 'Alex' : 'Mike'}</span>
          <span className="rounded-full bg-[#e8e8e5] px-1.5 py-0.5 text-[10px] text-[#7a7a7a]">
            {meta.label}
          </span>
        </div>
        {bubble}
      </div>
    </div>
  )
}

/** 工程师生成报告：规划/编码 tokens + 耗时 + 估算成本 + 数据模型徽章 */
function GenerateReport({ msg }: { msg: ChatMessage }) {
  const usage = msg.usage!
  const briefTok = msg.briefUsage?.total_tokens
  const elapsedStr =
    msg.elapsedMs != null ? `耗时 ${formatSeconds(Math.floor(msg.elapsedMs / 1000))}` : null
  const cost = estimateCost(msg.model ?? 'deepseek-chat', usage)

  const parts = [
    '⚡ 本次生成',
    briefTok != null ? `规划 ${briefTok} tok` : null,
    `编码 ${usage.total_tokens} tok`,
    elapsedStr,
  ].filter(Boolean)

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#f0f0ed] px-3 py-2 text-xs text-[#9c9c99]">
      <span>{parts.join(' · ')}</span>
      <span>{cost}</span>
      {msg.appDsl && (
        <span className="rounded-full bg-[#f0f0ed] px-2 py-0.5 text-[#9c9c99]">🗄 数据模型已生成</span>
      )}
    </div>
  )
}

/** Alex 代码块：折叠 + 复制 */
function CodeBlock({ text }: { text: string }) {
  const [collapsed, setCollapsed] = useState(false)
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // 剪贴板不可用时静默失败
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-2 border-b border-[#f0f0ed] px-3 py-1.5">
        <button
          onClick={() => setCollapsed((v) => !v)}
          className="flex items-center gap-1 text-xs text-[#7a7a7a] transition hover:text-[#171717]"
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`transition-transform ${collapsed ? '-rotate-90' : ''}`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
          代码
        </button>
        <button
          onClick={() => void copy()}
          className="flex items-center gap-1 rounded px-2 py-0.5 text-xs text-[#7a7a7a] transition hover:bg-[#f0f0ed] hover:text-[#171717]"
        >
          {copied ? (
            <span className="text-emerald-600">已复制</span>
          ) : (
            <>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              复制
            </>
          )}
        </button>
      </div>
      {!collapsed && (
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs leading-relaxed text-[#3f3f46]">
          {text}
        </pre>
      )}
    </div>
  )
}

/** 流式气泡：Mike 文本 / Alex activity card + 代码流 */
function StreamingBubble({
  agent,
  text,
  steps,
  stepProgress,
  phase,
}: {
  agent: AgentInfo | null
  text: string
  steps: string[]
  stepProgress: number
  phase: GeneratePhase
}) {
  if (!agent) {
    // 后端异常降级：无 agent 事件时的通用流式提示
    return (
      <div className="flex justify-start gap-2.5">
        <span className="mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#d4d4d1] text-xs font-bold text-[#4a4a48]">
          AI
        </span>
        <div className="flex items-center gap-2 rounded-2xl rounded-bl-sm border border-[#e5e5e2] bg-white px-3.5 py-2.5 text-sm text-[#7a7a7a] shadow-sm">
          <span className="h-2 w-2 animate-bounce rounded-full bg-[#bdbdb9] [animation-delay:-0.3s]" />
          <span className="h-2 w-2 animate-bounce rounded-full bg-[#bdbdb9] [animation-delay:-0.15s]" />
          <span className="h-2 w-2 animate-bounce rounded-full bg-[#bdbdb9]" />
          <span className="ml-1">正在准备…</span>
        </div>
      </div>
    )
  }

  const meta = AGENT_META[agent.id] ?? AGENT_META.engineer
  const isEngineer = agent.id === 'engineer'

  return (
    <div className="flex justify-start gap-2.5">
      <span className={`mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${meta.avatarCls}`}>
        {meta.initial}
      </span>
      <div className="min-w-0">
        <div className="mb-1 flex items-center gap-1.5 text-xs">
          <span className="font-semibold text-[#171717]">{agent.name}</span>
          <span className="rounded-full bg-[#e8e8e5] px-1.5 py-0.5 text-[10px] text-[#7a7a7a]">
            {agent.role}
          </span>
        </div>
        <div className="max-w-full rounded-2xl rounded-bl-sm border border-[#e5e5e2] bg-white shadow-sm">
          {isEngineer && steps.length > 0 && (
            <div className="border-b border-[#f0f0ed] p-2">
              <ActivityCard steps={steps} progress={stepProgress} />
            </div>
          )}
          <div className="px-3.5 py-2.5">
            {text ? (
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[#3f3f46]">
                {text}
                <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-[#6e56cf]" />
              </pre>
            ) : (
              <div className="flex items-center gap-2 text-sm text-[#7a7a7a]">
                <span className="h-2 w-2 animate-bounce rounded-full bg-[#bdbdb9] [animation-delay:-0.3s]" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-[#bdbdb9] [animation-delay:-0.15s]" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-[#bdbdb9]" />
                <span className="ml-1">
                  {isEngineer ? '正在生成代码…' : phase === 'planning' ? '正在拆解需求…' : '正在规划…'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Alex 的执行步骤 activity card：随事件推进打勾/高亮，可折叠 */
function ActivityCard({ steps, progress }: { steps: string[]; progress: number }) {
  const [open, setOpen] = useState(true)
  const done = progress >= steps.length

  return (
    <div className="rounded-lg border border-[#e5e5e2] bg-[#f5f5f2] px-2.5 py-2">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between text-xs font-medium text-[#4a4a48]"
      >
        <span className="flex items-center gap-1.5">
          {done ? (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          ) : (
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#6e56cf] border-t-transparent" />
          )}
          工作进度
        </span>
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`text-[#9c9c99] transition-transform ${open ? '' : '-rotate-90'}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul className="mt-1.5 space-y-1">
          {steps.map((s, i) => {
            const state = done || i < progress ? 'done' : i === progress ? 'active' : 'pending'
            return (
              <li
                key={s}
                className={`flex items-center gap-2 rounded-md px-1.5 py-1 text-xs ${
                  state === 'active' ? 'bg-white font-medium text-[#171717]' : 'text-[#7a7a7a]'
                }`}
              >
                {state === 'done' ? (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                ) : state === 'active' ? (
                  <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#6e56cf] border-t-transparent" />
                ) : (
                  <span className="h-3 w-3 rounded-full border border-[#d4d4d1]" />
                )}
                {s}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Mike → Alex 委派分隔行 */
function DelegationRow() {
  return (
    <div className="flex items-center gap-2 px-1">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#9c9c99" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12h14" />
        <path d="m12 5 7 7-7 7" />
      </svg>
      <span className="text-xs text-[#9c9c99]">
        <span className="font-medium text-[#5b4bb8]">Mike</span> 将任务委派给{' '}
        <span className="font-medium text-[#2563eb]">@Alex</span> · 工程师
      </span>
    </div>
  )
}
