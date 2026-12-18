import { useEffect, useId, useRef, useState } from 'react'
import { Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react'
import { cleanupGhostNodes, getMermaid } from '@/lib/mermaid'

interface MermaidBlockProps {
  code: string
}

export default function MermaidBlock({ code }: MermaidBlockProps) {
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const renderId = `mermaid-${rawId}`
  const [svg, setSvg] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [zoomOpen, setZoomOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    setSvg('')
    setError(null)

    const run = async () => {
      try {
        const mermaid = await getMermaid()
        await mermaid.parse(code)
        const result = await mermaid.render(renderId, code)
        if (!cancelled) setSvg(result.svg)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      } finally {
        cleanupGhostNodes(renderId)
      }
    }

    // 边打字边渲染会把主线程拖住，等 250ms 没新输入再画
    const timer = window.setTimeout(run, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [code, renderId])

  if (error) {
    return (
      <div className="mermaid-block mermaid-block-error">
        <div className="mermaid-error-head">流程图语法有问题，下面是原文</div>
        <pre>
          <code>{code}</code>
        </pre>
        <div className="mermaid-error-msg">{error.split('\n').slice(0, 4).join(' ')}</div>
      </div>
    )
  }

  if (!svg) {
    return <div className="mermaid-block mermaid-block-loading">正在渲染流程图…</div>
  }

  return (
    <div className="mermaid-block" data-mermaid-code={code}>
      <div className="mermaid-toolbar">
        <button type="button" className="mermaid-btn" onClick={() => setZoomOpen(true)} title="放大查看">
          <Maximize2 size={14} />
        </button>
      </div>
      <div className="mermaid-canvas" dangerouslySetInnerHTML={{ __html: svg }} />
      {zoomOpen && <MermaidZoom svg={svg} onClose={() => setZoomOpen(false)} />}
    </div>
  )
}

function MermaidZoom({ svg, onClose }: { svg: string; onClose: () => void }) {
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const clamp = (value: number) => Math.min(6, Math.max(0.4, value))

  return (
    <div className="mermaid-overlay" onClick={onClose}>
      <div className="mermaid-overlay-bar" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="mermaid-btn" onClick={() => setScale((s) => clamp(s - 0.2))} title="缩小">
          <ZoomOut size={16} />
        </button>
        <span className="mermaid-zoom-label">{Math.round(scale * 100)}%</span>
        <button type="button" className="mermaid-btn" onClick={() => setScale((s) => clamp(s + 0.2))} title="放大">
          <ZoomIn size={16} />
        </button>
        <button
          type="button"
          className="mermaid-btn"
          onClick={() => {
            setScale(1)
            setOffset({ x: 0, y: 0 })
          }}
          title="复位"
        >
          1:1
        </button>
        <button type="button" className="mermaid-btn" onClick={onClose} title="关闭">
          <X size={16} />
        </button>
      </div>
      <div
        className="mermaid-overlay-stage"
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => {
          setScale((s) => clamp(s + (e.deltaY > 0 ? -0.1 : 0.1)))
        }}
        onPointerDown={(e) => {
          dragRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }
          ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
        }}
        onPointerMove={(e) => {
          const drag = dragRef.current
          if (!drag) return
          setOffset({ x: drag.ox + (e.clientX - drag.x), y: drag.oy + (e.clientY - drag.y) })
        }}
        onPointerUp={() => {
          dragRef.current = null
        }}
      >
        <div
          className="mermaid-zoomed"
          style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>
    </div>
  )
}
