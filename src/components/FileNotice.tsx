import { AlertTriangle, Info, RotateCw } from 'lucide-react'
import { useStore, type FileNoticeKind } from '@/store/useStore'

interface KindStyle {
  color: string
  message: string
  icon: typeof Info
}

// 五种情况共用一条提示带：颜色和一句话说明按「严重程度」区分
const STYLES: Record<FileNoticeKind, KindStyle> = {
  updated: {
    color: '#89b4fa',
    message: '检测到文件已在磁盘上更新，内容已刷新为最新',
    icon: Info,
  },
  conflict: {
    color: '#f9e2af',
    message: '磁盘上的文件变了，而你还有未保存的修改',
    icon: AlertTriangle,
  },
  stale: {
    color: '#f9e2af',
    message: '本地文件已失效或已被移动，当前显示最后一次缓存的内容',
    icon: Info,
  },
  unreadable: {
    color: '#f38ba8',
    message: '无法读取文件（权限或文件系统错误），当前显示缓存的内容',
    icon: AlertTriangle,
  },
  cached: {
    color: '#6c7086',
    message: '显示的是上次缓存的内容，这次没有重新读取磁盘',
    icon: Info,
  },
}

/** 当前文档上方的提示条：说明看到的内容是不是磁盘上的最新版本 */
export default function FileNotice() {
  const notice = useStore((s) => s.fileNotice)
  const dismissNotice = useStore((s) => s.dismissNotice)
  const reloadFromDisk = useStore((s) => s.reloadFromDisk)
  const keepLocalEdits = useStore((s) => s.keepLocalEdits)
  if (!notice) return null

  const style = STYLES[notice.kind]
  const Icon = style.icon

  return (
    <div
      role="status"
      className="flex items-center gap-2 px-4 py-1.5 text-xs border-b"
      style={{
        backgroundColor: `${style.color}1a`,
        borderBottomColor: `${style.color}4d`,
        color: style.color,
      }}
    >
      <Icon size={14} className="shrink-0" />
      <span className="shrink-0">{style.message}</span>
      <span className="truncate text-[#6c7086]">{notice.name}</span>

      <div className="ml-auto flex items-center gap-1 shrink-0">
        {notice.kind === 'conflict' ? (
          <>
            <button
              type="button"
              onClick={() => void reloadFromDisk()}
              className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] hover:bg-white/10 transition-colors"
              title="放弃本地未保存的修改，显示磁盘上的版本"
            >
              <RotateCw size={11} />
              用磁盘版本
            </button>
            <button
              type="button"
              onClick={keepLocalEdits}
              className="rounded px-2 py-0.5 text-[11px] hover:bg-white/10 transition-colors"
              title="保留本地修改（之后照常保存即可覆盖磁盘）"
            >
              保留我的修改
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={dismissNotice}
            className="rounded px-2 py-0.5 text-[11px] hover:bg-white/10 transition-colors"
          >
            知道了
          </button>
        )}
      </div>
    </div>
  )
}
