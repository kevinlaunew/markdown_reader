// 目录（TOC）提取：与 Preview 渲染用的 remark 解析结果同源，纯函数，便于回归测试。
//   node --test scripts/test-toc.ts
// 标题 id 用「标题在原文里的起始 offset」生成，渲染组件与这里各算一次，结果必然一致，
// 不依赖「渲染时侧录 + effect 再回传」那套时序（以前因为 effect 清空顺序把目录弄丢过）。
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'

export interface TocItem {
  id: string
  level: number
  text: string
}

/** 目录只收 h1–h4，与 Preview 里带锚点的标题一致 */
export const TOC_MAX_LEVEL = 4

interface MdastNode {
  type?: string
  depth?: number
  value?: string
  children?: MdastNode[]
  position?: { start?: { offset?: number } }
}

export interface PositionedNode {
  position?: { start?: { offset?: number } }
}

/** 标题锚点 id：由标题起始 offset 决定，同源解析两次结果相同 */
export function headingId(node: PositionedNode | undefined): string {
  const offset = node?.position?.start?.offset
  return `heading-${typeof offset === 'number' ? offset : 'unknown'}`
}

function nodeText(node: MdastNode): string {
  if (typeof node.value === 'string') return node.value
  if (Array.isArray(node.children)) return node.children.map(nodeText).join('')
  return ''
}

function walk(node: MdastNode, items: TocItem[]) {
  if (node.type === 'heading' && (node.depth ?? 0) >= 1 && (node.depth ?? 0) <= TOC_MAX_LEVEL) {
    items.push({ id: headingId(node), level: node.depth!, text: nodeText(node).trim() })
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) walk(child, items)
  }
}

/** 从 Markdown 原文提取目录条目（按文档顺序；代码块里的 # 不算标题） */
export function collectToc(markdown: string): TocItem[] {
  if (!markdown) return []
  const tree = unified().use(remarkParse).use(remarkGfm).parse(markdown) as MdastNode
  const items: TocItem[] = []
  walk(tree, items)
  return items
}