import { useEffect, useState } from 'react'
import { listProjectVersions, restoreProjectVersion, type Project, type ProjectVersion } from '../api'

interface VersionHistoryModalProps {
  projectId: string
  onClose: () => void
  onRestored: (project: Project) => void
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatRelative(ts: number): string {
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

export default function VersionHistoryModal({
  projectId,
  onClose,
  onRestored,
}: VersionHistoryModalProps) {
  const [versions, setVersions] = useState<ProjectVersion[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [restoringId, setRestoringId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setError(null)
    listProjectVersions(projectId)
      .then((data) => {
        if (!cancelled) setVersions(data.versions)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [projectId])

  // 锁定背景滚动，卸载时恢复
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  const handleRestore = async (version: ProjectVersion) => {
    if (restoringId) return
    if (!window.confirm('确定要还原到这个历史版本吗？当前内容会先自动保存为快照。')) return
    setRestoringId(version.id)
    try {
      const { project } = await restoreProjectVersion(projectId, version.id)
      onRestored(project)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setRestoringId(null)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-sm flex-col rounded-2xl border border-[#e5e5e2] bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-1 text-base font-semibold text-[#171717]">历史版本</h2>
        <p className="mb-4 text-sm text-[#7a7a7a]">选择一个版本还原，当前内容会自动保存为快照</p>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {error && (
            <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-600">
              {error}
            </div>
          )}

          {!versions ? (
            <div className="py-10 text-center text-sm text-[#9c9c99]">
              {error ? '加载失败' : '加载中…'}
            </div>
          ) : versions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10">
              <p className="mb-2 text-3xl">🕘</p>
              <p className="text-sm text-[#4a4a48]">还没有历史版本</p>
              <p className="mt-1 text-xs text-[#9c9c99]">每次成功生成应用后会自动保存一个版本</p>
            </div>
          ) : (
            <ul className="space-y-2">
              {versions.map((v) => (
                <li
                  key={v.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#e5e5e2] bg-white px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm text-[#4a4a48]">
                      {v.message || '（无描述）'}
                    </p>
                    <p className="mt-0.5 text-xs text-[#9c9c99]">{formatRelative(v.created_at)}</p>
                  </div>
                  <button
                    onClick={() => void handleRestore(v)}
                    disabled={restoringId != null}
                    className="shrink-0 rounded-md border border-[#e5e5e2] px-2.5 py-1 text-xs text-[#4a4a48] transition hover:border-[#bdbdb9] disabled:opacity-50"
                  >
                    {restoringId === v.id ? '还原中…' : '还原'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-4 flex justify-end">
          <button
            onClick={onClose}
            className="rounded-lg border border-[#e5e5e2] bg-white px-3 py-1.5 text-sm text-[#4a4a48] transition hover:border-[#bdbdb9]"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
