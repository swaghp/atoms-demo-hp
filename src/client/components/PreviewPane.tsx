import { useEffect, useRef, useState, type ReactNode } from 'react'
import { renderTemplate } from '../renderTemplate'

interface PreviewPaneProps {
  code: string
  /** 应用 ID（=项目 ID）：注入 AppDB SDK 让生成应用可读写数据 */
  appId?: string
  onShare?: () => void
  onExport?: () => void
  onHistory?: () => void
}

export default function PreviewPane({ code, appId, onShare, onExport, onHistory }: PreviewPaneProps) {
  const [frameKey, setFrameKey] = useState(0)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const openInNewWindow = () => {
    const html = renderTemplate(code)
    const blob = new Blob([html], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank', 'noopener')
    // 留出足够时间让新窗口加载后再释放 Blob URL
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else {
      void containerRef.current?.requestFullscreen()
    }
  }

  if (!code) {
    return (
      <div className="flex h-full items-center justify-center bg-[#f8f8f6]">
        <div className="max-w-sm text-center">
          <p className="mb-2 text-3xl">🖥️</p>
          <p className="text-sm text-[#7a7a7a]">还没有生成内容</p>
          <p className="mt-1 text-xs text-[#bdbdb9]">
            在左侧描述你的需求，AI 团队生成的应用将在这里实时预览
          </p>
        </div>
      </div>
    )
  }

  return (
    <div ref={containerRef} className="flex h-full flex-col bg-[#f8f8f6]">
      <div className="flex items-center justify-between border-b border-[#e8e8e5] bg-white px-3 py-2">
        <span className="text-xs font-medium text-[#4a4a48]">预览</span>
        <div className="flex items-center gap-1">
          {onShare && (
            <ToolbarButton
              title="分享"
              label="分享"
              onClick={onShare}
              icon={
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                </svg>
              }
            />
          )}
          {onExport && (
            <ToolbarButton
              title="导出代码包"
              label="导出"
              onClick={onExport}
              icon={
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <path d="m7 10 5 5 5-5" />
                  <path d="M12 15V3" />
                </svg>
              }
            />
          )}
          {onHistory && (
            <ToolbarButton
              title="历史版本"
              label="历史"
              onClick={onHistory}
              icon={
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 6v6l4 2" />
                </svg>
              }
            />
          )}
          <ToolbarButton
            title="刷新"
            onClick={() => setFrameKey((k) => k + 1)}
            icon={
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            }
          />
          <ToolbarButton
            title="新窗口打开"
            onClick={openInNewWindow}
            icon={
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 3h6v6" />
                <path d="M10 14 21 3" />
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              </svg>
            }
          />
          <ToolbarButton
            title={isFullscreen ? '退出全屏' : '全屏'}
            onClick={toggleFullscreen}
            icon={
              isFullscreen ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M8 3v3a2 2 0 0 1-2 2H3" />
                  <path d="M21 8h-3a2 2 0 0 1-2-2V3" />
                  <path d="M3 16h3a2 2 0 0 1 2 2v3" />
                  <path d="M16 21v-3a2 2 0 0 1 2-2h3" />
                </svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M8 3H5a2 2 0 0 0-2 2v3" />
                  <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
                  <path d="M3 16v3a2 2 0 0 0 2 2h3" />
                  <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
                </svg>
              )
            }
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 bg-white">
        <iframe
          key={frameKey}
          title="preview"
          className="h-full w-full border-0 bg-white"
          sandbox="allow-scripts allow-same-origin allow-modals"
          srcDoc={renderTemplate(code, { appId })}
        />
      </div>
    </div>
  )
}

function ToolbarButton({
  title,
  onClick,
  icon,
  label,
}: {
  title: string
  onClick: () => void
  icon: ReactNode
  label?: string
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className="flex items-center gap-1 rounded-md p-1.5 text-[#7a7a7a] transition hover:bg-[#f0f0ed] hover:text-[#171717] active:bg-[#e8e8e5]"
    >
      {icon}
      {label && <span className="hidden text-xs md:inline">{label}</span>}
    </button>
  )
}
