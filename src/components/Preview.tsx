import { useMemo, useEffect, useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeHighlight from 'rehype-highlight'
import rehypeKatex from 'rehype-katex'
import { useStore } from '@/store/useStore'
import MermaidBlock from '@/components/MermaidBlock'
import MarkdownImage from '@/components/MarkdownImage'

export interface TocItem {
  id: string
  level: number
  text: string
}

interface PreviewProps {
  onTocUpdate?: (items: TocItem[]) => void
}

function extractText(children: React.ReactNode): string {
  if (typeof children === 'string') return children
  if (typeof children === 'number') return String(children)
  if (Array.isArray(children)) return children.map(extractText).join('')
  if (children && typeof children === 'object' && 'props' in children) {
    return extractText((children as React.ReactElement).props.children)
  }
  return ''
}

export default function Preview({ onTocUpdate }: PreviewProps) {
  const content = useStore((s) => s.content)
  const headingCounterRef = useRef(0)
  const tocItemsRef = useRef<TocItem[]>([])
  const prevContentRef = useRef('')

  useEffect(() => {
    if (content !== prevContentRef.current) {
      prevContentRef.current = content
      
      const timer = setTimeout(() => {
        if (tocItemsRef.current.length > 0 && onTocUpdate) {
          onTocUpdate([...tocItemsRef.current])
        }
      }, 0)

      return () => clearTimeout(timer)
    }
  }, [content, onTocUpdate])

  useEffect(() => {
    headingCounterRef.current = 0
    tocItemsRef.current = []
  }, [content])

  const components = useMemo(() => ({
    h1: ({ children, ...props }: React.HTMLAttributes<HTMLHeadingElement> & { node?: unknown }) => {
      const id = `heading-${headingCounterRef.current++}`
      const text = extractText(children)
      tocItemsRef.current.push({ id, level: 1, text })
      return <h1 id={id} {...props}>{children}</h1>
    },
    h2: ({ children, ...props }: React.HTMLAttributes<HTMLHeadingElement> & { node?: unknown }) => {
      const id = `heading-${headingCounterRef.current++}`
      const text = extractText(children)
      tocItemsRef.current.push({ id, level: 2, text })
      return <h2 id={id} {...props}>{children}</h2>
    },
    h3: ({ children, ...props }: React.HTMLAttributes<HTMLHeadingElement> & { node?: unknown }) => {
      const id = `heading-${headingCounterRef.current++}`
      const text = extractText(children)
      tocItemsRef.current.push({ id, level: 3, text })
      return <h3 id={id} {...props}>{children}</h3>
    },
    h4: ({ children, ...props }: React.HTMLAttributes<HTMLHeadingElement> & { node?: unknown }) => {
      const id = `heading-${headingCounterRef.current++}`
      const text = extractText(children)
      tocItemsRef.current.push({ id, level: 4, text })
      return <h4 id={id} {...props}>{children}</h4>
    },
    table: ({ children, ...props }: React.HTMLAttributes<HTMLTableElement>) => (
      <div className="table-wrapper">
        <table {...props}>{children}</table>
      </div>
    ),
    pre: ({ children, node: _node, ...props }: React.HTMLAttributes<HTMLPreElement> & { node?: unknown }) => {
      void _node // 只是从 props 里摘掉，避免 node 被 spread 到 DOM 上
      const child = (Array.isArray(children) ? children[0] : children) as
        | React.ReactElement<{ className?: string; children?: React.ReactNode }>
        | undefined
      const className = child?.props?.className || ''
      // ```mermaid 代码块：在 pre 这一层拦下来，否则 MermaidBlock 会嵌进 <pre> 里
      if (/\blanguage-mermaid\b/.test(className)) {
        const source = extractText(child?.props?.children).replace(/\n$/, '')
        return <MermaidBlock code={source} />
      }
      return <pre {...props}>{children}</pre>
    },
    img: ({ src, alt, title }: React.ImgHTMLAttributes<HTMLImageElement>) => (
      <MarkdownImage src={typeof src === 'string' ? src : undefined} alt={alt} title={title} />
    ),
    a: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
      <a href={href} target="_blank" rel="noopener noreferrer" {...props}>{children}</a>
    ),
  }), [])

  return (
    <div className="preview-container" id="preview-content">
      {content ? (
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[rehypeHighlight, rehypeKatex]}
          components={components}
        >
          {content}
        </ReactMarkdown>
      ) : (
        <div className="empty-preview">
          <div className="empty-icon">📝</div>
          <p>打开或创建一个 Markdown 文件开始</p>
          <p className="text-sm text-[#6c7086]">支持拖拽 .md 文件到窗口</p>
        </div>
      )}
    </div>
  )
}
