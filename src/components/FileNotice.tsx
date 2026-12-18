import { AlertTriangle, Info } from 'lucide-react'
import { useStore } from '@/store/useStore'

/** 最近文件读取失败时的常驻提示条：说明看到的不是磁盘上的内容 */
export default function FileNotice() {
  const notice = useStore((s) => s.fileNotice)
  if (!notice) return null

  const stale = notice.kind === 'stale'
  return (
    <div
      role="status"
      className={`flex items-center gap-2 px-4 py-1.5 text-xs border-b ${
        stale
          ? 'bg-[#f9e2af]/10 border-[#f9e2af]/30 text-[#f9e2af]'
          : 'bg-[#f38ba8]/10 border-[#f38ba8]/30 text-[#f38ba8]'
      }`}
    >
      {stale ? <Info size={14} className="shrink-0" /> : <AlertTriangle size={14} className="shrink-0" />}
      <span className="shrink-0">
        {stale ? '本地文件已失效，当前显示最后一次缓存的内容' : '无法读取文件（权限或文件系统错误）'}
      </span>
      <span className="truncate text-[#6c7086]">{notice.name}</span>
    </div>
  )
}
