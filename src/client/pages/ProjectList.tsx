import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  createProject,
  deleteProject,
  listProjects,
  renameProject,
  type Project,
} from '../api'
import { useToast } from '../components/Toast'

type Mode = 'build' | 'plan'

function formatTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts
  const sec = Math.floor(diff / 1000)
  if (sec < 60) return '刚刚'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  const day = Math.floor(hour / 24)
  if (day < 30) return `${day} 天前`
  return formatTime(ts)
}

const EXAMPLES = [
  { name: '待办清单', emoji: '✅', bg: 'bg-[#ffe3a7]', prompt: '一个可增删改查的待办清单，支持标记完成，深色主题，简洁美观' },
  { name: '计算器', emoji: '🧮', bg: 'bg-[#cfc8f8]', prompt: '一个简洁美观的计算器，支持加减乘除、百分号和清除，圆角大按钮' },
  { name: '记账本', emoji: '💰', bg: 'bg-[#c8e8d0]', prompt: '一个记账本应用，可记录收入与支出并统计结余，按日期排序' },
  { name: '番茄钟', emoji: '🍅', bg: 'bg-[#f5c8c4]', prompt: '一个番茄钟计时器，25 分钟工作 + 5 分钟休息，可开始、暂停与重置' },
]

const GAME_EXAMPLE = {
  name: '贪吃蛇',
  prompt: '一个经典的贪吃蛇小游戏，方向键控制移动，吃到食物变长，撞墙或撞到自己则游戏结束，记录最高分',
}

const MODES: { value: Mode; label: string; desc: string }[] = [
  { value: 'build', label: '构建', desc: '直接生成可运行的应用' },
  { value: 'plan', label: '先做方案', desc: '只出拆解方案，不写代码' },
]

const AGENTS = [
  { name: 'Mike', role: 'Team Leader', desc: '拆解需求为执行 brief', avatarCls: 'bg-gradient-to-br from-violet-500 to-purple-600' },
  { name: 'Alex', role: 'Engineer', desc: '把 brief 变成可运行的代码', avatarCls: 'bg-gradient-to-br from-sky-500 to-blue-600' },
]

export default function ProjectList() {
  const navigate = useNavigate()
  const toast = useToast()
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState<Mode>('build')
  const [modeOpen, setModeOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [showBanner, setShowBanner] = useState(true)
  const [showNotice, setShowNotice] = useState(true)

  const [showCreate, setShowCreate] = useState(false)
  const [createName, setCreateName] = useState('')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')

  const [deleting, setDeleting] = useState<Project | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await listProjects()
      setProjects(data.projects)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  /** 发送 composer：用 prompt 建项目并跳转工作区自动开始生成 */
  const handleComposerSend = async (sendMode: Mode = mode) => {
    const text = prompt.trim()
    if (!text || creating) return
    setCreating(true)
    try {
      const name = text.replace(/\s+/g, ' ').slice(0, 20) || '未命名应用'
      const { project } = await createProject(name)
      toast.show('success', `已创建「${project.name}」，AI 团队开始工作`)
      navigate(`/p/${project.id}`, { state: { prompt: text, mode: sendMode } })
    } catch (e) {
      toast.show('error', e instanceof Error ? e.message : String(e))
    } finally {
      setCreating(false)
    }
  }

  const handleExample = async (example: { name: string; prompt: string }) => {
    if (creating) return
    setCreating(true)
    try {
      const { project } = await createProject(example.name)
      toast.show('success', `已创建「${project.name}」，AI 团队开始工作`)
      navigate(`/p/${project.id}`, { state: { prompt: example.prompt, mode: 'build' } })
    } catch (e) {
      toast.show('error', e instanceof Error ? e.message : String(e))
    } finally {
      setCreating(false)
    }
  }

  const handleCreate = async () => {
    const name = createName.trim()
    if (!name || creating) return
    setCreating(true)
    try {
      const { project } = await createProject(name)
      setShowCreate(false)
      setCreateName('')
      toast.show('success', `已创建「${project.name}」`)
      navigate(`/p/${project.id}`)
    } catch (e) {
      toast.show('error', e instanceof Error ? e.message : String(e))
    } finally {
      setCreating(false)
    }
  }

  const startEdit = (p: Project) => {
    setEditingId(p.id)
    setEditingName(p.name)
  }

  const commitEdit = async () => {
    if (!editingId) return
    const name = editingName.trim()
    if (!name) {
      setEditingId(null)
      return
    }
    try {
      const { project } = await renameProject(editingId, name)
      setProjects((prev) => prev.map((p) => (p.id === project.id ? project : p)))
      toast.show('success', '已重命名')
    } catch (e) {
      toast.show('error', e instanceof Error ? e.message : String(e))
    } finally {
      setEditingId(null)
    }
  }

  const handleDelete = async () => {
    if (!deleting) return
    try {
      await deleteProject(deleting.id)
      setProjects((prev) => prev.filter((p) => p.id !== deleting.id))
      setDeleting(null)
      toast.show('success', `已删除「${deleting.name}」`)
    } catch (e) {
      toast.show('error', e instanceof Error ? e.message : String(e))
      setDeleting(null)
    }
  }

  return (
    <div className="min-h-screen bg-[#f8f8f6] text-[#171717]">
      {/* 顶部品牌栏（Atoms 风格：Logo + 公告胶囊） */}
      <header className="sticky top-0 z-40 border-b border-[#e8e8e5] bg-[#f3f3f0]/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-4 px-4 md:px-6">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#020617] text-sm font-bold text-white">
              A
            </span>
            <span className="text-base font-bold tracking-tight">Atoms</span>
            <span className="text-sm text-[#9c9c99]">Demo</span>
          </div>
          {showNotice && (
            <div className="hidden flex-1 justify-center md:flex">
              <div className="flex items-center gap-2 rounded-full bg-[#d1d1cf]/70 px-3.5 py-1.5 text-xs text-[#4a4a48]">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                生成应用带真实数据库 · 可分享 / 可回滚 / 可导出
                <button
                  onClick={() => setShowNotice(false)}
                  className="ml-1 text-[#7a7a7a] transition hover:text-[#171717]"
                  title="关闭"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 6 6 18" />
                    <path d="m6 6 12 12" />
                  </svg>
                </button>
              </div>
            </div>
          )}
          <div className="ml-auto flex items-center gap-2 text-xs text-[#9c9c99]">
            <span className="hidden rounded-full border border-[#e5e5e2] bg-white px-2.5 py-1 sm:inline">
              v0.2 · AI 团队版
            </span>
          </div>
        </div>
      </header>

      {/* 浅蓝演示横幅（模仿 Atoms「Wait… Atoms built this game?」） */}
      {showBanner && (
        <div className="mx-auto mt-4 max-w-5xl px-4 md:px-6">
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#b0c6fe] px-4 py-3">
            <span className="min-w-0 truncate text-sm font-medium text-[#1e2a4a]">
              🎮 Wait… 连小游戏都能让 Alex 生成？
            </span>
            <div className="flex shrink-0 items-center gap-2">
              <button
                onClick={() => void handleExample(GAME_EXAMPLE)}
                disabled={creating}
                className="rounded-lg bg-white px-3.5 py-1.5 text-sm font-semibold text-[#1e2a4a] shadow-sm transition hover:bg-[#f8f8f6] disabled:opacity-50"
              >
                Play now
              </button>
              <button
                onClick={() => setShowBanner(false)}
                className="rounded-md p-1 text-[#1e2a4a]/60 transition hover:bg-white/50 hover:text-[#1e2a4a]"
                title="关闭"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-5xl px-4 pb-20 md:px-6">
        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-600">
            {error}
          </div>
        )}

        {/* 大标题 */}
        <h1 className="mt-8 text-3xl font-bold tracking-tight sm:text-4xl md:mt-12">
          你的下一个产品从这里开始
        </h1>
        <p className="mt-3 text-sm text-[#7a7a7a] sm:text-base">
          用一句话描述需求，AI 团队会先拆解方案，再由工程师 Alex 生成可运行的应用
        </p>

        {/* Atoms 式大 composer：@Alex 高亮提及 + Build/Plan 下拉 */}
        <div className="mt-8 rounded-2xl border border-[#e5e5e2] bg-white p-4 shadow-[0_2px_16px_rgba(0,0,0,0.04)]">
          <div className="relative">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void handleComposerSend()
                }
              }}
              rows={3}
              autoFocus
              placeholder=" "
              className="min-h-[84px] w-full resize-none bg-transparent text-base leading-relaxed text-[#171717] outline-none placeholder-transparent md:text-lg"
            />
            {!prompt && (
              <div className="pointer-events-none absolute inset-0 text-base leading-relaxed text-[#9c9c99] md:text-lg">
                请{' '}
                <span className="rounded-md bg-[#cfc8f8]/70 px-1.5 py-0.5 font-medium text-[#5b4bb8]">
                  Alex
                </span>{' '}
                构建一个 Web 应用。
              </div>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#f0f0ed] pt-3">
            <span className="text-xs text-[#9c9c99]">
              Enter 发送 · Shift+Enter 换行 · 自动创建新项目
            </span>
            <div className="flex items-center gap-2">
              <ModeDropdown
                mode={mode}
                open={modeOpen}
                onToggle={() => setModeOpen((v) => !v)}
                onSelect={(m) => {
                  setMode(m)
                  setModeOpen(false)
                }}
              />
              <button
                onClick={() => void handleComposerSend()}
                disabled={!prompt.trim() || creating}
                className="flex items-center gap-1.5 rounded-lg bg-[#020617] px-5 py-2 text-sm font-medium text-white transition hover:bg-[#1a1a2e] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {creating ? (
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                ) : (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
                  </svg>
                )}
                {creating ? '创建中…' : '构建'}
              </button>
            </div>
          </div>
        </div>

        {/* AI 团队展示（对应 Atoms 的「连接工具」区） */}
        <section className="mt-10">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#7a7a7a]">
            你的 AI 团队
          </h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {AGENTS.map((a) => (
              <div
                key={a.name}
                className="flex items-center gap-2.5 rounded-full border border-[#e5e5e2] bg-white py-1.5 pl-1.5 pr-4 shadow-sm"
              >
                <span className={`grid h-7 w-7 place-items-center rounded-full text-xs font-bold text-white ${a.avatarCls}`}>
                  {a.name[0]}
                </span>
                <span className="text-sm font-semibold">{a.name}</span>
                <span className="rounded-full bg-[#f0f0ed] px-2 py-0.5 text-xs text-[#7a7a7a]">
                  {a.role}
                </span>
                <span className="hidden text-xs text-[#9c9c99] sm:inline">{a.desc}</span>
              </div>
            ))}
          </div>
        </section>

        {/* 能力亮点（生成应用后可用） */}
        <section className="mt-10">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#7a7a7a]">
            能力亮点 · 生成后即可体验
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { icon: '🔗', name: '独立分享链接', desc: '每个应用都有专属 URL，打开即用' },
              { icon: '🕐', name: '版本回滚', desc: '每次生成自动快照，一键回到任意版本' },
              { icon: '📦', name: '导出代码包', desc: '下载 zip，脱离平台也能跑' },
              { icon: '⚡', name: '生成报告', desc: '分段 token、耗时与成本一目了然' },
            ].map((f) => (
              <div
                key={f.name}
                className="rounded-xl border border-[#e5e5e2] bg-white p-4"
              >
                <span className="mb-2 block text-lg">{f.icon}</span>
                <span className="mb-0.5 block text-sm font-semibold text-[#171717]">
                  {f.name}
                </span>
                <span className="block text-xs leading-relaxed text-[#9c9c99]">{f.desc}</span>
              </div>
            ))}
          </div>
        </section>

        {/* 示例模板卡 */}
        <section className="mt-10">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#7a7a7a]">
            快速开始 · 点击示例直接生成
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {EXAMPLES.map((ex) => (
              <button
                key={ex.name}
                onClick={() => void handleExample(ex)}
                disabled={creating}
                className="group rounded-xl border border-[#e5e5e2] bg-white p-3 text-left transition hover:-translate-y-0.5 hover:shadow-md disabled:opacity-50 md:p-4"
              >
                <span className={`mb-3 grid h-10 w-10 place-items-center rounded-lg text-xl ${ex.bg}`}>
                  {ex.emoji}
                </span>
                <span className="mb-1 block text-sm font-semibold text-[#171717]">{ex.name}</span>
                <span className="line-clamp-2 text-xs leading-relaxed text-[#9c9c99]">
                  {ex.prompt}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* 项目列表 */}
        <section className="mt-12">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#7a7a7a]">
              项目 {projects.length > 0 ? `· ${projects.length}` : ''}
            </h2>
            <button
              onClick={() => setShowCreate(true)}
              className="flex items-center gap-1 rounded-lg border border-[#e5e5e2] bg-white px-3 py-1.5 text-xs font-medium text-[#4a4a48] transition hover:border-[#bdbdb9]"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 5v14" />
                <path d="M5 12h14" />
              </svg>
              新建空项目
            </button>
          </div>

          {loading ? (
            <div className="py-16 text-center text-sm text-[#9c9c99]">加载中…</div>
          ) : projects.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#d4d4d1] bg-white/50 py-16">
              <p className="mb-2 text-3xl">🧪</p>
              <p className="mb-1 text-sm font-medium text-[#4a4a48]">还没有项目</p>
              <p className="text-xs text-[#9c9c99]">在上方描述需求，或在左侧点击示例开始</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((p) => (
                <div
                  key={p.id}
                  onClick={() => navigate(`/p/${p.id}`)}
                  className="group cursor-pointer rounded-xl border border-[#e5e5e2] bg-white p-4 transition hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div className="mb-3 flex items-start justify-between">
                    <div className="min-w-0">
                      {editingId === p.id ? (
                        <input
                          autoFocus
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitEdit()
                            if (e.key === 'Escape') setEditingId(null)
                          }}
                          onBlur={() => void commitEdit()}
                          onClick={(e) => e.stopPropagation()}
                          className="w-full rounded-md border border-[#6e56cf] bg-white px-2 py-1 text-sm text-[#171717] outline-none"
                        />
                      ) : (
                        <h3 className="truncate text-sm font-semibold text-[#171717]">{p.name}</h3>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-1 opacity-100 transition md:opacity-0 md:group-hover:opacity-100">
                      <button
                        title="重命名"
                        onClick={(e) => {
                          e.stopPropagation()
                          startEdit(p)
                        }}
                        className="rounded-md p-1.5 text-[#9c9c99] transition hover:bg-[#f0f0ed] hover:text-[#171717]"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                        </svg>
                      </button>
                      <button
                        title="删除"
                        onClick={(e) => {
                          e.stopPropagation()
                          setDeleting(p)
                        }}
                        className="rounded-md p-1.5 text-[#9c9c99] transition hover:bg-rose-50 hover:text-rose-600"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3 6h18" />
                          <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                          <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                        </svg>
                      </button>
                    </div>
                  </div>
                  <p className="flex items-center gap-1.5 text-xs text-[#9c9c99]">
                    <span>{formatRelativeTime(p.updated_at)}</span>
                    <span className="text-[#d4d4d1]">·</span>
                    <span>{(p.message_count ?? 0) > 0 ? `${p.message_count} 条消息` : '暂无对话'}</span>
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {showCreate && (
        <Modal onClose={() => setShowCreate(false)}>
          <h2 className="mb-1 text-base font-semibold text-[#171717]">新建空项目</h2>
          <p className="mb-4 text-sm text-[#7a7a7a]">给项目起个名字，稍后在对话中描述需求</p>
          <input
            autoFocus
            value={createName}
            onChange={(e) => setCreateName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreate()
              if (e.key === 'Escape') setShowCreate(false)
            }}
            placeholder="例如：待办清单"
            className="w-full rounded-lg border border-[#d4d4d1] bg-white px-3 py-2 text-sm text-[#171717] outline-none focus:border-[#6e56cf]"
          />
          <div className="mt-4 flex justify-end gap-2">
            <button
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-[#e5e5e2] bg-white px-3 py-1.5 text-sm text-[#4a4a48] transition hover:border-[#bdbdb9]"
            >
              取消
            </button>
            <button
              onClick={() => void handleCreate()}
              disabled={creating || !createName.trim()}
              className="rounded-lg bg-[#020617] px-3 py-1.5 text-sm font-medium text-white transition hover:bg-[#1a1a2e] disabled:opacity-40"
            >
              {creating ? '创建中…' : '创建'}
            </button>
          </div>
        </Modal>
      )}

      {deleting && (
        <Modal onClose={() => setDeleting(null)}>
          <h2 className="mb-1 text-base font-semibold text-[#171717]">删除项目</h2>
          <p className="mb-4 text-sm text-[#7a7a7a]">
            确定要删除「{deleting.name}」吗？该操作不可撤销。
          </p>
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setDeleting(null)}
              className="rounded-lg border border-[#e5e5e2] bg-white px-3 py-1.5 text-sm text-[#4a4a48] transition hover:border-[#bdbdb9]"
            >
              取消
            </button>
            <button
              onClick={() => void handleDelete()}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-rose-500"
            >
              删除
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function ModeDropdown({
  mode,
  open,
  onToggle,
  onSelect,
}: {
  mode: Mode
  open: boolean
  onToggle: () => void
  onSelect: (mode: Mode) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const current = MODES.find((m) => m.value === mode) ?? MODES[0]

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onToggle()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open, onToggle])

  return (
    <div ref={ref} className="relative">
      <button
        onClick={onToggle}
        className="flex items-center gap-1.5 rounded-lg border border-[#e5e5e2] bg-white px-3 py-2 text-sm font-medium text-[#4a4a48] transition hover:border-[#bdbdb9]"
      >
        {current.label}
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`transition-transform ${open ? 'rotate-180' : ''}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="absolute bottom-full right-0 z-50 mb-1.5 w-56 max-w-[calc(100vw_-_2rem)] rounded-xl border border-[#e5e5e2] bg-white p-1.5 shadow-lg">
          {MODES.map((m) => (
            <button
              key={m.value}
              onClick={() => onSelect(m.value)}
              className={`flex w-full items-start justify-between gap-2 rounded-lg px-3 py-2 text-left transition hover:bg-[#f5f5f2] ${
                m.value === mode ? 'bg-[#f5f5f2]' : ''
              }`}
            >
              <span>
                <span className="block text-sm font-medium text-[#171717]">{m.label}</span>
                <span className="block text-xs text-[#9c9c99]">{m.desc}</span>
              </span>
              {m.value === mode && (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6e56cf" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-[#e5e5e2] bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  )
}
