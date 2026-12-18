import { FileText, Clock, PanelLeftClose, X } from 'lucide-react'
import { useStore, RecentFile } from '@/store/useStore'
import { classifyReadError, readFileByPath } from '@/lib/folder'

export default function Sidebar() {
  const {
    sidebarOpen, toggleSidebar, recentFiles, openFile, fileName, removeRecentFile,
    rootHandle, openFromFolder, markRecentStale, setFileNotice,
  } = useStore()

  const handleOpenRecent = async (file: RecentFile) => {
    // 没有路径或没有授权目录：只能开缓存，谈不上「失效」，不标记也不提示
    if (!file.relPath || !rootHandle) {
      openFile(file.name, file.content, null)
      return
    }
    try {
      const text = await readFileByPath(rootHandle, file.relPath)
      openFromFolder(rootHandle, file.relPath, text)
      // 读成功即清掉旧标记，用户能看出文件放回来了
      if (file.stale) markRecentStale(file.name, false)
    } catch (error) {
      const failure = classifyReadError(error)
      // 打开缓存副本，先把内容保住，再告诉用户这份不是磁盘上的
      openFile(file.name, file.content, null)
      if (failure === 'stale') markRecentStale(file.name, true)
      setFileNotice({ kind: failure === 'stale' ? 'stale' : 'unreadable', name: file.name })
      if (failure === 'other') console.warn('[最近文件] 读取失败', error)
    }
  }

  const handleCloseRecent = (file: RecentFile) => {
    const { fileName: current, isDirty: dirty } = useStore.getState()
    if (current === file.name && dirty && !confirm('当前文件未保存，关闭后修改会丢失，确定关闭？')) {
      return
    }
    removeRecentFile(file.name)
  }

  const formatTime = (ts: number) => {
    const d = new Date(ts)
    const now = new Date()
    const diffMs = now.getTime() - d.getTime()
    const diffMin = Math.floor(diffMs / 60000)
    if (diffMin < 1) return '刚刚'
    if (diffMin < 60) return `${diffMin}分钟前`
    const diffHr = Math.floor(diffMin / 60)
    if (diffHr < 24) return `${diffHr}小时前`
    return d.toLocaleDateString('zh-CN')
  }

  return (
    <div className={`sidebar ${sidebarOpen ? 'open' : 'closed'}`}>
      <div className="sidebar-header">
        <span className="text-xs font-semibold text-[#6c7086] uppercase tracking-wider">
          最近文件
        </span>
        <button onClick={toggleSidebar} className="sidebar-icon-btn" title="关闭侧栏">
          <PanelLeftClose size={16} />
        </button>
      </div>

      <div className="sidebar-content">
        {recentFiles.length === 0 ? (
          <div className="text-center text-[#6c7086] text-xs py-6">暂无最近文件</div>
        ) : (
          recentFiles.map((file) => {
            const active = fileName === file.name
            const stale = file.stale === true
            return (
              <div
                key={file.name + file.lastOpened}
                className={`sidebar-file-item group pr-1 ${active ? 'active' : ''}`}
              >
                <button
                  onClick={() => handleOpenRecent(file)}
                  className={`flex flex-1 min-w-0 items-center gap-2 text-left ${stale ? 'opacity-60' : ''}`}
                  title={stale ? `本地文件已失效：${file.relPath || file.name}` : (file.relPath || file.name)}
                >
                  <FileText size={14} className={`shrink-0 ${stale ? 'text-[#f38ba8]' : 'text-[#a6e3a1]'}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm text-[#cdd6f4] truncate">{file.name}</span>
                      {stale && (
                        <span className="shrink-0 rounded bg-[#f38ba8]/15 px-1 text-[10px] leading-4 text-[#f38ba8]">
                          已失效
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 text-[10px] text-[#6c7086]">
                      <Clock size={10} />
                      {formatTime(file.lastOpened)}
                    </div>
                  </div>
                </button>
                <button
                  onClick={() => handleCloseRecent(file)}
                  className="sidebar-close-btn"
                  title="关闭文件（从最近文件中移除）"
                  aria-label={`关闭 ${file.name}`}
                >
                  <X size={13} />
                </button>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
