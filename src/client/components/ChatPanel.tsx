import { useEffect, useRef, useState } from 'react'
import type { Message, Usage } from '../api'

export interface ChatMessage extends Message {
  usage?: Usage | null
  elapsedMs?: number
}

export type GenerateStatus = 'idle' | 'generating' | 'success' | 'error'
export type GeneratePhase = 'planning' | 'coding' | 'done'

interface ChatPanelProps {
  messages: ChatMessage[]
  streaming: boolean
  streamText: string
  error: string | null
  status: GenerateStatus
  phase: GeneratePhase
  elapsedSeconds: number
  model: string
  onModelChange: (model: string) => void
  onSend: (prompt: string) => void
  onStop: () => void
  onRetry: () => void
  initialPrompt?: string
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

function isCode(content: string): boolean {
  return content.includes('<') && (content.includes('createRoot') || content.includes('render('))
}

const PHASE_META: Record<GeneratePhase, { icon: string; label: string; cls: string }> = {
  planning: { icon: '⚙️', label: '规划中', cls: 'text-amber-400' },
  coding: { icon: '⌨️', label: '编码中', cls: 'text-sky-400' },
  done: { icon: '✅', label: '完成', cls: 'text-emerald-400' },
}

export default function ChatPanel({
  messages,
  streaming,
  streamText,
  error,
  status,
  phase,
  elapsedSeconds,
  model,
  onModelChange,
  onSend,
  onStop,
  onRetry,
  initialPrompt,
}: ChatPanelProps) {
  const [input, setInput] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (initialPrompt) setInput(initialPrompt)
  }, [initialPrompt])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streamText, streaming, error])

  const submit = () => {
    const text = input.trim()
    if (!text || streaming) return
    onSend(text)
    setInput('')
  }

  const phaseMeta = PHASE_META[phase]

  return (
    <div className="flex h-full flex-col border-r border-slate-800 bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-200">对话</h2>
        <div className="flex items-center gap-2 text-xs">
          {streaming ? (
            <>
              <span className={`flex items-center gap-1 ${phaseMeta.cls}`}>
                <span>{phaseMeta.icon}</span>
                {phaseMeta.label}
              </span>
              <span className="font-mono text-slate-400">{formatSeconds(elapsedSeconds)}</span>
            </>
          ) : status === 'error' ? (
            <span className="text-rose-400">生成失败</span>
          ) : status === 'success' ? (
            <span className="text-emerald-400">✅ 完成</span>
          ) : (
            <span className="text-slate-500">就绪</span>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && !streaming && (
          <div className="mt-8 text-center text-sm text-slate-500">
            <p className="mb-1 text-lg">✨</p>
            <p>描述你想构建的应用</p>
            <p className="mt-1 text-xs text-slate-600">
              例如：「一个可增删改查的待办清单，深色主题」
            </p>
          </div>
        )}

        {messages.map((msg) =>
          msg.role === 'user' ? (
            <div key={msg.id} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-3.5 py-2 text-sm leading-relaxed text-white">
                {msg.content}
              </div>
            </div>
          ) : (
            <AssistantBubble key={msg.id} msg={msg} />
          ),
        )}

        {streaming && (
          <div className="flex justify-start">
            <div className="max-w-full rounded-2xl rounded-bl-sm border border-slate-700 bg-slate-950 px-1 py-1">
              {streamText ? (
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-xs leading-relaxed text-slate-300">
                  {streamText}
                  <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-emerald-400" />
                </pre>
              ) : (
                <div className="flex items-center gap-2 px-3 py-2.5 text-sm text-slate-400">
                  <span className="h-2 w-2 animate-bounce rounded-full bg-slate-500 [animation-delay:-0.3s]" />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-slate-500 [animation-delay:-0.15s]" />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-slate-500" />
                  <span className="ml-1">{phase === 'planning' ? '正在规划…' : '正在生成代码…'}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
            <p className="whitespace-pre-wrap break-words">{error}</p>
            {status === 'error' && (
              <button
                onClick={onRetry}
                className="mt-2 inline-flex items-center gap-1 rounded-md border border-rose-400/40 px-2.5 py-1 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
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

      <div className="border-t border-slate-800 p-3">
        <div className="mb-2 flex items-center justify-between">
          <label className="flex items-center gap-1.5 text-xs text-slate-400">
            模型
            <select
              value={model}
              onChange={(e) => onModelChange(e.target.value)}
              disabled={streaming}
              className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 outline-none focus:border-indigo-500 disabled:opacity-50"
            >
              <option value="deepseek-chat">deepseek-chat</option>
              <option value="deepseek-reasoner">deepseek-reasoner</option>
            </select>
          </label>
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
          rows={3}
          disabled={streaming}
          placeholder="描述需求，回车发送，Shift+Enter 换行…"
          className="w-full resize-none rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 placeholder-slate-500 outline-none transition focus:border-indigo-500 disabled:opacity-50"
        />
        <div className="mt-2 flex justify-end gap-2">
          {streaming ? (
            <button
              onClick={onStop}
              className="rounded-lg border border-rose-500/40 px-4 py-1.5 text-sm font-medium text-rose-300 transition hover:bg-rose-500/20"
            >
              ■ 停止
            </button>
          ) : (
            <button
              onClick={submit}
              disabled={!input.trim()}
              className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              发送
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function AssistantBubble({ msg }: { msg: ChatMessage }) {
  const [collapsed, setCollapsed] = useState(false)
  const [copied, setCopied] = useState(false)
  const code = isCode(msg.content)
  const text = stripFence(msg.content)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // 剪贴板不可用时静默失败
    }
  }

  const meta = [
    msg.usage?.total_tokens != null ? `${msg.usage.total_tokens} tokens` : null,
    msg.elapsedMs != null ? `耗时 ${formatSeconds(Math.floor(msg.elapsedMs / 1000))}` : null,
  ].filter(Boolean)

  return (
    <div className="flex justify-start">
      <div className="max-w-full rounded-2xl rounded-bl-sm border border-slate-800 bg-slate-950">
        {code ? (
          <div>
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-3 py-1.5">
              <button
                onClick={() => setCollapsed((v) => !v)}
                className="flex items-center gap-1 text-xs text-slate-400 transition hover:text-slate-200"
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
                className="flex items-center gap-1 rounded px-2 py-0.5 text-xs text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
              >
                {copied ? (
                  <span className="text-emerald-400">已复制</span>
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
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs leading-relaxed text-slate-300">
                {text}
              </pre>
            )}
          </div>
        ) : (
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-xs leading-relaxed text-slate-300">
            {text}
          </pre>
        )}
        {meta.length > 0 && (
          <div className="flex items-center gap-3 border-t border-slate-800 px-3 py-1.5 text-xs text-slate-500">
            {meta.map((m) => (
              <span key={m}>{m}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
