import { FileText, Clock, Trash2, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useStore, RecentFile } from '@/store/useStore'

export default function Sidebar() {
  const { sidebarOpen, toggleSidebar, recentFiles, openFile } = useStore()

  const handleOpenRecent = (file: RecentFile) => {
    openFile(file.name, file.content, null)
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
        <span className="text-xs font-semibold text-[#6c7086] uppercase tracking-wider">最近文件</span>
        <button onClick={toggleSidebar} className="sidebar-icon-btn" title="关闭侧栏">
          <PanelLeftClose size={16} />
        </button>
      </div>

      <div className="sidebar-content">
        {recentFiles.length === 0 ? (
          <div className="text-center text-[#6c7086] text-xs py-8">
            暂无最近文件
          </div>
        ) : (
          recentFiles.map((file) => (
            <button
              key={file.name + file.lastOpened}
              onClick={() => handleOpenRecent(file)}
              className="sidebar-file-item"
            >
              <FileText size={14} className="shrink-0 text-[#a6e3a1]" />
              <div className="flex-1 min-w-0">
                <div className="text-sm text-[#cdd6f4] truncate">{file.name}</div>
                <div className="flex items-center gap-1 text-[10px] text-[#6c7086]">
                  <Clock size={10} />
                  {formatTime(file.lastOpened)}
                </div>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  )
}
