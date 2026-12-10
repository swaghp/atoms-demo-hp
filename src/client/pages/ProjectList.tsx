import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  createProject,
  deleteProject,
  listProjects,
  renameProject,
  type Project,
} from '../api'
import { useToast } from '../components/Toast'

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
  { name: '待办清单', emoji: '✅', prompt: '一个可增删改查的待办清单，支持标记完成，深色主题，简洁美观' },
  { name: '计算器', emoji: '🧮', prompt: '一个简洁美观的计算器，支持加减乘除、百分号和清除，圆角大按钮' },
  { name: '记账本', emoji: '💰', prompt: '一个记账本应用，可记录收入与支出并统计结余，按日期排序' },
  { name: '番茄钟', emoji: '🍅', prompt: '一个番茄钟计时器，25 分钟工作 + 5 分钟休息，可开始、暂停与重置' },
]

export default function ProjectList() {
  const navigate = useNavigate()
  const toast = useToast()
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [showCreate, setShowCreate] = useState(false)
  const [createName, setCreateName] = useState('')
  const [creating, setCreating] = useState(false)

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

  const handleExample = async (example: (typeof EXAMPLES)[number]) => {
    if (creating) return
    setCreating(true)
    try {
      const { project } = await createProject(example.name)
      toast.show('success', `已创建「${project.name}」`)
      navigate(`/p/${project.id}`, { state: { prompt: example.prompt } })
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
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-5xl px-6 py-10">
        <header className="mb-8 flex items-end justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Atoms Demo</h1>
            <p className="mt-1 text-sm text-slate-400">
              用自然语言描述，AI 帮你生成可交互的 React 应用
            </p>
          </div>
          <button
            onClick={() => setShowCreate(true)}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 5v14" />
              <path d="M5 12h14" />
            </svg>
            新建项目
          </button>
        </header>

        {error && (
          <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-300">
            {error}
          </div>
        )}

        <section className="mb-8">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
            快速开始 · 点击示例直接生成
          </h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {EXAMPLES.map((ex) => (
              <button
                key={ex.name}
                onClick={() => void handleExample(ex)}
                disabled={creating}
                className="group flex flex-col items-start rounded-xl border border-slate-800 bg-slate-900 p-4 text-left transition hover:border-indigo-500/60 hover:bg-slate-800/70 disabled:opacity-50"
              >
                <span className="mb-2 text-2xl">{ex.emoji}</span>
                <span className="mb-1 text-sm font-medium text-slate-100">{ex.name}</span>
                <span className="line-clamp-2 text-xs leading-relaxed text-slate-500">
                  {ex.prompt}
                </span>
              </button>
            ))}
          </div>
        </section>

        {loading ? (
          <div className="py-20 text-center text-sm text-slate-500">加载中…</div>
        ) : projects.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 py-24">
            <p className="mb-3 text-4xl">🧪</p>
            <p className="mb-1 text-base font-medium text-slate-200">还没有项目</p>
            <p className="mb-5 text-sm text-slate-500">创建第一个项目，开始用 AI 生成应用</p>
            <button
              onClick={() => setShowCreate(true)}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500"
            >
              新建项目
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p) => (
              <div
                key={p.id}
                onClick={() => navigate(`/p/${p.id}`)}
                className="group cursor-pointer rounded-xl border border-slate-800 bg-slate-900 p-4 transition hover:border-slate-600 hover:bg-slate-800/70"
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
                        className="w-full rounded-md border border-indigo-500 bg-slate-950 px-2 py-1 text-sm text-slate-100 outline-none"
                      />
                    ) : (
                      <h3 className="truncate text-sm font-semibold text-slate-100">{p.name}</h3>
                    )}
                  </div>
                  <div className="flex shrink-0 gap-1 opacity-0 transition group-hover:opacity-100">
                    <button
                      title="重命名"
                      onClick={(e) => {
                        e.stopPropagation()
                        startEdit(p)
                      }}
                      className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-700 hover:text-slate-100"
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
                      className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-500/20 hover:text-rose-300"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 6h18" />
                        <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                        <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                      </svg>
                    </button>
                  </div>
                </div>
                <p className="flex items-center gap-1.5 text-xs text-slate-500">
                  <span>{formatRelativeTime(p.updated_at)}</span>
                  <span className="text-slate-700">·</span>
                  <span>{(p.message_count ?? 0) > 0 ? `${p.message_count} 条消息` : '暂无对话'}</span>
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {showCreate && (
        <Modal onClose={() => setShowCreate(false)}>
          <h2 className="mb-1 text-base font-semibold">新建项目</h2>
          <p className="mb-4 text-sm text-slate-400">给项目起个名字</p>
          <input
            autoFocus
            value={createName}
            onChange={(e) => setCreateName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreate()
              if (e.key === 'Escape') setShowCreate(false)
            }}
            placeholder="例如：待办清单"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
          />
          <div className="mt-4 flex justify-end gap-2">
            <button
              onClick={() => setShowCreate(false)}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 transition hover:border-slate-500"
            >
              取消
            </button>
            <button
              onClick={() => void handleCreate()}
              disabled={creating || !createName.trim()}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-40"
            >
              {creating ? '创建中…' : '创建'}
            </button>
          </div>
        </Modal>
      )}

      {deleting && (
        <Modal onClose={() => setDeleting(null)}>
          <h2 className="mb-1 text-base font-semibold">删除项目</h2>
          <p className="mb-4 text-sm text-slate-400">
            确定要删除「{deleting.name}」吗？该操作不可撤销。
          </p>
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setDeleting(null)}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 transition hover:border-slate-500"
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

function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-xl border border-slate-800 bg-slate-900 p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  )
}
