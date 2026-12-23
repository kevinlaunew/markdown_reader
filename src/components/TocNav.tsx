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
    const heading = document.getElementById(id)
    // 只滚预览容器：scrollIntoView 会把所有可滚动祖先（含 window）一起滚，
    // 整页被滚出 h-screen 容器后底部会露出空白
    const scroller = document.getElementById('preview-content')?.parentElement
    if (!heading || !scroller) return
    const top = heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    scroller.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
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
