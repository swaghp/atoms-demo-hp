import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { generateProject, getProject, type AgentInfo, type Project } from '../api'
import ChatPanel, {
  type ChatMessage,
  type GeneratePhase,
  type GenerateStatus,
} from '../components/ChatPanel'
import PreviewPane from '../components/PreviewPane'

type Model = 'deepseek-chat' | 'deepseek-reasoner'
type Mode = 'build' | 'plan'

interface RouterState {
  prompt?: string
  mode?: Mode
}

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

  // AI 团队流式状态
  const [currentAgent, setCurrentAgent] = useState<AgentInfo | null>(null)
  const [briefText, setBriefText] = useState('')
  const [steps, setSteps] = useState<string[]>([])
  const [stepProgress, setStepProgress] = useState(-1)

  const abortRef = useRef<AbortController | null>(null)
  const startTimeRef = useRef(0)
  const autoSentRef = useRef(false)

  const routerState = (location.state as RouterState | null) ?? null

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

  const resetStreamingState = useCallback(() => {
    setStreamText('')
    setBriefText('')
    setCurrentAgent(null)
    setSteps([])
    setStepProgress(-1)
  }, [])

  const handleSend = useCallback(
    async (prompt: string, isRetry = false, mode: Mode = 'build') => {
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
          agent: null,
        }
        setMessages((prev) => [...prev, userMsg])
      }
      resetStreamingState()
      setError(null)
      setStreaming(true)
      setStatus('generating')
      setPhase('planning')
      setElapsedSeconds(0)
      startTimeRef.current = Date.now()

      // 本轮流式累计文本（闭包内维护，避免依赖 state 时序）
      let agentId: AgentInfo['id'] | null = null
      let briefAcc = ''
      let codeAcc = ''
      let codeDeltaCount = 0
      let completed = false

      try {
        await generateProject(
          id,
          prompt,
          {
            onAgent: (agent) => {
              agentId = agent.id
              setCurrentAgent(agent)
              if (agent.id === 'engineer') {
                // 委派：冻结 Mike 的 brief，切换到 Alex 的执行步骤
                setBriefText(briefAcc)
                setStreamText('')
                setSteps(agent.steps ?? [])
                setStepProgress(0)
                setPhase('coding')
              } else {
                setPhase('planning')
              }
            },
            onDelta: (text) => {
              if (agentId === 'engineer') {
                codeAcc += text
                setStreamText(codeAcc)
                codeDeltaCount++
                if (codeDeltaCount === 1) {
                  // 收到第一批代码：前置步骤视为已完成
                  setStepProgress(2)
                }
              } else {
                briefAcc += text
                setStreamText(briefAcc)
              }
            },
            onRestart: () => {
              // 校验失败进入修正轮：清空首轮代码，步骤重置
              codeAcc = ''
              setStreamText('')
              codeDeltaCount = 0
              setStepProgress(0)
              setPhase('coding')
            },
            onDone: (newCode, usage, plan) => {
              completed = true
              const elapsedMs = Date.now() - startTimeRef.current
              const newMessages: ChatMessage[] = []

              if (mode === 'plan') {
                // Plan 模式：只有 Mike 的方案消息
                newMessages.push({
                  id: `local-plan-${Date.now()}`,
                  project_id: id,
                  role: 'assistant',
                  content: plan ?? briefAcc,
                  created_at: Date.now(),
                  agent: 'team_leader',
                  usage,
                  elapsedMs,
                })
              } else {
                const brief = plan ?? briefAcc
                if (brief) {
                  newMessages.push({
                    id: `local-brief-${Date.now()}`,
                    project_id: id,
                    role: 'assistant',
                    content: brief,
                    created_at: Date.now(),
                    agent: 'team_leader',
                    usage: null,
                  })
                }
                setCode(newCode)
                newMessages.push({
                  id: `local-assistant-${Date.now()}`,
                  project_id: id,
                  role: 'assistant',
                  content: codeAcc || newCode,
                  created_at: Date.now(),
                  agent: 'engineer',
                  usage,
                  elapsedMs,
                })
              }

              setMessages((prev) => [...prev, ...newMessages])
              setStreamText('')
              setBriefText('')
              setSteps([])
              setStepProgress(-1)
            },
            onError: (_code, message) => {
              setError(message)
              setStatus('error')
            },
          },
          { model, mode, signal: controller.signal },
        )
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') {
          // 用户主动停止
          resetStreamingState()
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
    [id, streaming, model, resetStreamingState],
  )

  // 首页 composer 带 prompt 跳转进来时，自动开始生成
  useEffect(() => {
    if (!project || autoSentRef.current) return
    const prompt = routerState?.prompt
    if (!prompt) return
    autoSentRef.current = true
    void handleSend(prompt, false, routerState?.mode ?? 'build')
  }, [project, routerState, handleSend])

  const handleStop = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const handleRetry = useCallback(() => {
    if (lastPrompt && !streaming) void handleSend(lastPrompt, true)
  }, [lastPrompt, streaming, handleSend])

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#f8f8f6]">
        <div className="text-sm text-[#9c9c99]">加载中…</div>
      </div>
    )
  }

  if (!project) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-[#f8f8f6]">
        <p className="text-sm text-[#7a7a7a]">{error ?? '项目不存在'}</p>
        <Link
          to="/"
          className="rounded-lg border border-[#d4d4d1] bg-white px-4 py-1.5 text-sm text-[#4a4a48] transition hover:border-[#bdbdb9]"
        >
          返回项目列表
        </Link>
      </div>
    )
  }

  return (
    <div className="flex h-screen flex-col bg-[#f8f8f6] text-[#171717]">
      <header className="flex items-center justify-between border-b border-[#e8e8e5] bg-white px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/"
            className="rounded-lg p-1.5 text-[#7a7a7a] transition hover:bg-[#f0f0ed] hover:text-[#171717]"
            title="返回项目列表"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-[#171717]">{project.name}</h1>
            <p className="truncate text-xs text-[#9c9c99]">Atoms Demo · AI 团队</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-[#9c9c99]">
          <span className={`h-2 w-2 rounded-full ${streaming ? 'animate-pulse bg-emerald-500' : 'bg-[#bdbdb9]'}`} />
          {streaming ? '生成中' : '就绪'}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <div className="w-full max-w-md shrink-0">
          <ChatPanel
            messages={messages}
            streaming={streaming}
            currentAgent={currentAgent}
            briefText={briefText}
            streamText={streamText}
            steps={steps}
            stepProgress={stepProgress}
            error={error}
            status={status}
            phase={phase}
            elapsedSeconds={elapsedSeconds}
            model={model}
            onModelChange={(m) => setModel(m as Model)}
            onSend={(p) => void handleSend(p)}
            onStop={handleStop}
            onRetry={handleRetry}
          />
        </div>
        <div className="min-w-0 flex-1">
          <PreviewPane code={code} />
        </div>
      </div>
    </div>
  )
}
