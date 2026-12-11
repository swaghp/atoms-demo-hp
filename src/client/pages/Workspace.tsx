import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import {
  generateProject,
  getProject,
  type AgentInfo,
  type AppDsl,
  type Project,
  type Usage,
} from '../api'
import ChatPanel, {
  type ChatMessage,
  type GeneratePhase,
  type GenerateStatus,
} from '../components/ChatPanel'
import PreviewPane from '../components/PreviewPane'
import VersionHistoryModal from '../components/VersionHistoryModal'
import { useToast } from '../components/Toast'
import { renderExportHtml } from '../renderTemplate'

type Model = 'deepseek-chat' | 'deepseek-reasoner'
type Mode = 'build' | 'plan'

interface RouterState {
  prompt?: string
  mode?: Mode
}

const README_TEMPLATE = `# Atoms 导出的应用

## 文件清单
- \`index.html\`：自包含入口页面，双击即可在浏览器中打开预览（依赖 unpkg CDN 提供 React / ReactDOM / Babel，需联网）。
- \`app.jsx\`：应用源码（JSX）。
- \`schema.json\`：数据模型定义（如无数据模型则为空表结构）。

## 部署
将整个文件夹上传到任意静态托管服务（如 Vercel、Netlify、GitHub Pages、Nginx 等）即可访问 \`index.html\`。
`

export default function Workspace() {
  const { id } = useParams<{ id: string }>()
  const location = useLocation()
  const toast = useToast()
  const [project, setProject] = useState<Project | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [code, setCode] = useState('')
  const [appDsl, setAppDsl] = useState<AppDsl | null>(null)
  const [briefUsage, setBriefUsage] = useState<Usage | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [loading, setLoading] = useState(true)
  const [streaming, setStreaming] = useState(false)
  const [streamText, setStreamText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const [status, setStatus] = useState<GenerateStatus>('idle')
  const [phase, setPhase] = useState<GeneratePhase>('planning')
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [model, setModel] = useState<Model>('deepseek-chat')
  const [lastPrompt, setLastPrompt] = useState('')
  const [mobileView, setMobileView] = useState<'chat' | 'preview'>('chat')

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
        try {
          setAppDsl(data.project.app_dsl ? (JSON.parse(data.project.app_dsl) as AppDsl) : null)
        } catch {
          setAppDsl(null)
        }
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

  // 生成完成自动切到预览（移动端 Tab）
  useEffect(() => {
    if (status === 'success') setMobileView('preview')
  }, [status])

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
            onDone: (newCode, usage, plan, briefUsage, app) => {
              completed = true
              const elapsedMs = Date.now() - startTimeRef.current
              const newMessages: ChatMessage[] = []
              setAppDsl(app?.dsl ?? null)
              setBriefUsage(briefUsage ?? null)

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
                  briefUsage: briefUsage ?? null,
                  appDsl: app?.dsl ?? null,
                  model,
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

  const handleShare = useCallback(async () => {
    if (!code) {
      toast.show('error', '还没有生成内容')
      return
    }
    if (!id) return
    const url = `${window.location.origin}/apps/${id}`
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      // 剪贴板不可用时静默失败
    }
    window.open(url, '_blank', 'noopener')
    toast.show('success', '分享链接已复制，新窗口已打开')
  }, [code, id, toast])

  const handleExport = useCallback(async () => {
    if (!code) {
      toast.show('error', '还没有生成内容')
      return
    }
    toast.show('success', '正在导出…')
    try {
      const JSZip = (await import('jszip')).default
      const zip = new JSZip()
      zip.file('index.html', renderExportHtml(code))
      zip.file('app.jsx', code)
      zip.file('schema.json', JSON.stringify(appDsl ?? { tables: [] }, null, 2))
      zip.file('README.md', README_TEMPLATE)
      const blob = await zip.generateAsync({ type: 'blob' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${project?.name || 'atoms-app'}-export.zip`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.show('success', '导出完成')
    } catch (e) {
      toast.show('error', e instanceof Error ? e.message : String(e))
    }
  }, [code, appDsl, project?.name, toast])

  const handleHistory = useCallback(() => {
    setShowHistory(true)
  }, [])

  const handleRestored = useCallback(
    (p: Project) => {
      setCode(p.code)
      try {
        setAppDsl(p.app_dsl ? (JSON.parse(p.app_dsl) as AppDsl) : null)
      } catch {
        setAppDsl(null)
      }
      toast.show('success', '已还原历史版本')
    },
    [toast],
  )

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
    <div className="flex h-dvh flex-col bg-[#f8f8f6] text-[#171717] md:h-screen">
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

      {/* 移动端分段 Tab：对话 / 预览 */}
      <div className="flex items-center border-b border-[#e8e8e5] bg-white md:hidden">
        {(['chat', 'preview'] as const).map((v) => (
          <button
            key={v}
            onClick={() => setMobileView(v)}
            className={`flex-1 border-b-2 py-2.5 text-sm font-medium transition ${
              mobileView === v
                ? 'border-[#6e56cf] text-[#171717]'
                : 'border-transparent text-[#9c9c99]'
            }`}
          >
            {v === 'chat' ? '对话' : '预览'}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div
          className={`${mobileView === 'chat' ? 'flex' : 'hidden'} min-h-0 w-full flex-1 md:flex md:w-[448px] md:max-w-md md:shrink-0 md:flex-none`}
        >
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
        <div
          className={`${mobileView === 'preview' ? 'block' : 'hidden'} min-h-0 min-w-0 flex-1 md:block`}
        >
          <PreviewPane
            code={code}
            appId={id}
            onShare={handleShare}
            onExport={handleExport}
            onHistory={handleHistory}
          />
        </div>
      </div>

      {showHistory && id && (
        <VersionHistoryModal
          projectId={id}
          onClose={() => setShowHistory(false)}
          onRestored={handleRestored}
        />
      )}
    </div>
  )
}
