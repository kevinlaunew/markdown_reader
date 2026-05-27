import { X } from 'lucide-react'
import { TocItem } from './Preview'
import { useStore } from '@/store/useStore'

interface TocNavProps {
  items: TocItem[]
}

export default function TocNav({ items }: TocNavProps) {
  const { tocOpen, toggleToc } = useStore()

  if (!tocOpen || items.length === 0) return null

  const scrollToHeading = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="toc-panel">
      <div className="toc-header">
        <span className="text-xs font-semibold text-[#6c7086] uppercase tracking-wider">目录</span>
        <button onClick={toggleToc} className="sidebar-icon-btn" title="关闭目录">
          <X size={14} />
        </button>
      </div>
      <nav className="toc-content">
        {items.map((item) => (
          <button
            key={item.id}
            onClick={() => scrollToHeading(item.id)}
            className="toc-item"
            style={{ paddingLeft: `${(item.level - 1) * 12 + 8}px` }}
          >
            {item.text}
          </button>
        ))}
      </nav>
    </div>
  )
}
