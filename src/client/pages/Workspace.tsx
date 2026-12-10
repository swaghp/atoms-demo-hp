import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { generateProject, getProject, type Project } from '../api'
import ChatPanel, {
  type ChatMessage,
  type GeneratePhase,
  type GenerateStatus,
} from '../components/ChatPanel'
import PreviewPane from '../components/PreviewPane'

type Model = 'deepseek-chat' | 'deepseek-reasoner'

export default function Workspace() {
  const { id } = useParams<{ id: string }>()
  const location = useLocation()
  const [project, setProject] = useState<Project | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(true)
  const [streaming, setStreaming] = useState(false)
  const [streamText, setStreamText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const [status, setStatus] = useState<GenerateStatus>('idle')
  const [phase, setPhase] = useState<GeneratePhase>('planning')
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [model, setModel] = useState<Model>('deepseek-chat')
  const [lastPrompt, setLastPrompt] = useState('')

  const abortRef = useRef<AbortController | null>(null)
  const startTimeRef = useRef(0)

  const initialPrompt = (location.state as { prompt?: string } | null)?.prompt

  useEffect(() => {
    if (!id) return
    let cancelled = false
    setLoading(true)
    setError(null)

    getProject(id)
      .then((data) => {
        if (cancelled) return
        setProject(data.project)
        setMessages(data.messages)
        setCode(data.project.code)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [id])

  // 生成中每秒刷新耗时
  useEffect(() => {
    if (!streaming) return
    const timer = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startTimeRef.current) / 1000))
    }, 1000)
    return () => clearInterval(timer)
  }, [streaming])

  // 规划中超过 1.5s 且未收到 delta 时切到编码中
  useEffect(() => {
    if (!streaming || phase !== 'planning') return
    const timer = setTimeout(() => setPhase('coding'), 1500)
    return () => clearTimeout(timer)
  }, [streaming, phase])

  const handleSend = useCallback(
    async (prompt: string, isRetry = false) => {
      if (!id || streaming) return

      const controller = new AbortController()
      abortRef.current = controller
      setLastPrompt(prompt)

      // 重试不重复追加用户气泡（服务端也会去重）
      if (!isRetry) {
        const userMsg: ChatMessage = {
          id: `local-user-${Date.now()}`,
          project_id: id,
          role: 'user',
          content: prompt,
          created_at: Date.now(),
        }
        setMessages((prev) => [...prev, userMsg])
      }
      setStreamText('')
      setError(null)
      setStreaming(true)
      setStatus('generating')
      setPhase('planning')
      setElapsedSeconds(0)
      startTimeRef.current = Date.now()

      let acc = ''
      let completed = false
      try {
        await generateProject(
          id,
          prompt,
          {
            onDelta: (text) => {
              acc += text
              setStreamText(acc)
              setPhase('coding')
            },
            onRestart: () => {
              // 校验失败进入修正轮：清空首轮累计文本
              acc = ''
              setStreamText('')
              setPhase('coding')
            },
            onDone: (newCode, usage) => {
              completed = true
              setCode(newCode)
              const assistantMsg: ChatMessage = {
                id: `local-assistant-${Date.now()}`,
                project_id: id,
                role: 'assistant',
                content: acc,
                created_at: Date.now(),
                usage,
                elapsedMs: Date.now() - startTimeRef.current,
              }
              setMessages((prev) => [...prev, assistantMsg])
              setStreamText('')
            },
            onError: (_code, message) => {
              setError(message)
              setStatus('error')
            },
          },
          { model, signal: controller.signal },
        )
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') {
          // 用户主动停止
          setStreamText('')
          setStatus('idle')
        } else {
          setError(e instanceof Error ? e.message : String(e))
          setStatus('error')
        }
      } finally {
        setStreaming(false)
        abortRef.current = null
      }

      if (completed) {
        setStatus('success')
        setPhase('done')
      }
    },
    [id, streaming, model],
  )

  const handleStop = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const handleRetry = useCallback(() => {
    if (lastPrompt && !streaming) void handleSend(lastPrompt, true)
  }, [lastPrompt, streaming, handleSend])

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950">
        <div className="text-sm text-slate-500">加载中…</div>
      </div>
    )
  }

  if (!project) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-slate-950">
        <p className="text-sm text-slate-400">{error ?? '项目不存在'}</p>
        <Link
          to="/"
          className="rounded-lg border border-slate-700 px-4 py-1.5 text-sm text-slate-300 transition hover:border-slate-500"
        >
          返回项目列表
        </Link>
      </div>
    )
  }

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
            title="返回项目列表"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-slate-100">{project.name}</h1>
            <p className="truncate text-xs text-slate-500">Atoms Demo</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className={`h-2 w-2 rounded-full ${streaming ? 'animate-pulse bg-emerald-400' : 'bg-slate-600'}`} />
          {streaming ? '生成中' : '就绪'}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <div className="w-full max-w-md shrink-0">
          <ChatPanel
            messages={messages}
            streaming={streaming}
            streamText={streamText}
            error={error}
            status={status}
            phase={phase}
            elapsedSeconds={elapsedSeconds}
            model={model}
            onModelChange={(m) => setModel(m as Model)}
            onSend={handleSend}
            onStop={handleStop}
            onRetry={handleRetry}
            initialPrompt={initialPrompt}
          />
        </div>
        <div className="min-w-0 flex-1">
          <PreviewPane code={code} />
        </div>
      </div>
    </div>
  )
}
