import { useMemo, useEffect } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeHighlight from 'rehype-highlight'
import rehypeKatex from 'rehype-katex'
import { useStore } from '@/store/useStore'
import MermaidBlock from '@/components/MermaidBlock'
import MarkdownImage from '@/components/MarkdownImage'
import { collectToc, headingId, type PositionedNode, type TocItem } from '@/lib/toc'

export type { TocItem }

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

  // 目录直接从原文解析（与渲染同一个 remark 解析器），标题锚点 id 由标题所在 offset 决定；
  // 渲染端和这里各算一次、必然一致，不再靠「渲染时侧录 + effect 回传」那套时序。
  const tocItems = useMemo(() => collectToc(content), [content])

  useEffect(() => {
    onTocUpdate?.(tocItems)
  }, [tocItems, onTocUpdate])

  const components = useMemo(() => ({
    h1: ({ children, node, ...props }: React.HTMLAttributes<HTMLHeadingElement> & { node?: PositionedNode }) => (
      <h1 id={headingId(node)} {...props}>{children}</h1>
    ),
    h2: ({ children, node, ...props }: React.HTMLAttributes<HTMLHeadingElement> & { node?: PositionedNode }) => (
      <h2 id={headingId(node)} {...props}>{children}</h2>
    ),
    h3: ({ children, node, ...props }: React.HTMLAttributes<HTMLHeadingElement> & { node?: PositionedNode }) => (
      <h3 id={headingId(node)} {...props}>{children}</h3>
    ),
    h4: ({ children, node, ...props }: React.HTMLAttributes<HTMLHeadingElement> & { node?: PositionedNode }) => (
      <h4 id={headingId(node)} {...props}>{children}</h4>
    ),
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
