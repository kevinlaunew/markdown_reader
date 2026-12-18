import type { CustomTableLayout, TDocumentDefinitions } from 'pdfmake/interfaces'

/** A4 纵向 15mm 页边距下的内容区（pt）：180mm × 267mm */
const PAGE_MARGIN_PT = 42.52
export const PDF_CONTENT_WIDTH_PT = 510.24
const PDF_CONTENT_HEIGHT_PT = 756.85
const PT_PER_PX = 0.75
const BODY_FONT_PT = 10.5
const BODY_LINE_HEIGHT = 1.55
const MAX_IMAGE_HEIGHT_PT = 600

const COLOR_TEXT = '#1f2328'
const COLOR_MUTED = '#57606a'
const COLOR_LINK = '#0969da'
const COLOR_CODE = '#cf222e'
const COLOR_BORDER = '#d0d7de'
const COLOR_TABLE_HEAD = '#f6f8fa'
const COLOR_CODE_BG = '#f6f8fa'

type PdfNode = Record<string, unknown>
type PdfRun = Record<string, unknown>
type PdfCell = Record<string, unknown>

interface InlineCtx {
  bold?: boolean
  italics?: boolean
  color?: string
  decoration?: string
  link?: string
  inCode?: boolean
  preserveWhitespace?: boolean
}

interface BlockCtx {
  color?: string
}

const HEADING_STYLE: Record<string, { size: number; marginTop: number; marginBottom: number }> = {
  H1: { size: 21, marginTop: 4, marginBottom: 10 },
  H2: { size: 16.5, marginTop: 14, marginBottom: 7 },
  H3: { size: 14, marginTop: 12, marginBottom: 6 },
  H4: { size: 12.5, marginTop: 10, marginBottom: 5 },
  H5: { size: 11.5, marginTop: 9, marginBottom: 4 },
  H6: { size: 10.5, marginTop: 8, marginBottom: 4 },
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function imageDims(img: HTMLImageElement): { width: number; height: number } {
  const wCss = Number(img.dataset.pdfW || 0) || img.naturalWidth || 400
  const hCss = Number(img.dataset.pdfH || 0) || img.naturalHeight || 300
  let width = wCss * PT_PER_PX
  let height = hCss * PT_PER_PX
  if (width > PDF_CONTENT_WIDTH_PT) {
    const k = PDF_CONTENT_WIDTH_PT / width
    width *= k
    height *= k
  }
  if (height > MAX_IMAGE_HEIGHT_PT) {
    const k = MAX_IMAGE_HEIGHT_PT / height
    width *= k
    height *= k
  }
  return { width: round2(Math.max(1, width)), height: round2(Math.max(1, height)) }
}

function styleOf(ctx: InlineCtx): PdfRun {
  const style: PdfRun = {}
  if (ctx.bold) style.bold = true
  if (ctx.italics) style.italics = true
  if (ctx.color) style.color = ctx.color
  if (ctx.decoration) style.decoration = ctx.decoration
  if (ctx.link) style.link = ctx.link
  return style
}

function sameStyle(a: PdfRun, b: PdfRun): boolean {
  const keys = ['bold', 'italics', 'color', 'decoration', 'link', 'font']
  return keys.every((k) => a[k] === b[k])
}

function mergeRuns(runs: PdfRun[]): PdfRun[] {
  const merged: PdfRun[] = []
  for (const run of runs) {
    if (typeof run.text === 'string' && run.text.length === 0) continue
    const prev = merged[merged.length - 1]
    if (prev && typeof prev.text === 'string' && typeof run.text === 'string' && sameStyle(prev, run)) {
      prev.text = `${prev.text as string}${run.text}`
    } else {
      merged.push({ ...run })
    }
  }
  // 去掉首尾空白 run 的空白，避免段落莫名多一行
  while (merged.length && typeof merged[0].text === 'string' && !(merged[0].text as string).trim() && !merged[0].image) {
    merged.shift()
  }
  while (merged.length) {
    const last = merged[merged.length - 1]
    if (typeof last.text === 'string' && !(last.text as string).trim() && !last.image) merged.pop()
    else break
  }
  if (merged.length && typeof merged[0].text === 'string' && !merged[0].image) {
    merged[0].text = (merged[0].text as string).replace(/^\s+/, '')
  }
  if (merged.length) {
    const last = merged[merged.length - 1]
    if (typeof last.text === 'string' && !last.image) last.text = (last.text as string).replace(/\s+$/, '')
  }
  return merged
}

function collectInline(node: Node, ctx: InlineCtx, out: PdfRun[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    let text = node.textContent || ''
    if (!text) return
    if (!ctx.inCode && !ctx.preserveWhitespace) text = text.replace(/\s+/g, ' ')
    if (!text) return
    out.push({ text, ...styleOf(ctx) })
    return
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return
  const el = node as HTMLElement
  const tag = el.tagName
  if (tag === 'BR') {
    out.push({ text: '\n' })
    return
  }
  if (tag === 'STRONG' || tag === 'B') {
    collectInlineChildren(el, { ...ctx, bold: true }, out)
    return
  }
  if (tag === 'EM' || tag === 'I') {
    collectInlineChildren(el, { ...ctx, italics: true }, out)
    return
  }
  if (tag === 'DEL' || tag === 'S') {
    collectInlineChildren(el, { ...ctx, decoration: 'lineThrough' }, out)
    return
  }
  if (tag === 'A') {
    const href = el.getAttribute('href') || undefined
    collectInlineChildren(el, { ...ctx, color: COLOR_LINK, decoration: 'underline', link: href }, out)
    return
  }
  if (tag === 'CODE') {
    collectInlineChildren(el, { ...ctx, color: ctx.color ?? COLOR_CODE, inCode: true }, out)
    return
  }
  if (tag === 'IMG') {
    // 行内图片（夹在文字里）无法放进 pdfmake 文本流，退成替代文字；独占一段的图片在 P 分支按块图处理
    const alt = el.getAttribute('alt') || ''
    if (alt) out.push({ text: alt, ...styleOf(ctx) })
    return
  }
  if (tag === 'INPUT') {
    const input = el as HTMLInputElement
    const checked = input.checked || input.hasAttribute('checked')
    out.push({ text: checked ? '☑ ' : '☐ ', ...styleOf(ctx) })
    return
  }
  if (tag === 'SPAN' && (el.classList.contains('katex') || el.classList.contains('katex-mathml'))) {
    // 公式图片化失败时的文本降级
    if (el.classList.contains('katex-mathml')) return
    const fallback = (el.querySelector('.katex-html')?.textContent || el.textContent || '').trim()
    if (fallback) out.push({ text: fallback, ...styleOf(ctx) })
    return
  }
  if (tag === 'SVG' || tag === 'svg') return
  collectInlineChildren(el, ctx, out)
}

function collectInlineChildren(el: HTMLElement, ctx: InlineCtx, out: PdfRun[]): void {
  el.childNodes.forEach((child) => collectInline(child, ctx, out))
}

function inlineRuns(el: Node, ctx: InlineCtx): PdfRun[] {
  const out: PdfRun[] = []
  if (el.nodeType === Node.ELEMENT_NODE) {
    (el as HTMLElement).childNodes.forEach((child) => collectInline(child, ctx, out))
  } else {
    collectInline(el, ctx, out)
  }
  return mergeRuns(out)
}

function paraNode(runs: PdfRun[], opts: { color?: string; fontSize?: number; marginBottom?: number; lineHeight?: number } = {}): PdfNode {
  const node: PdfNode = {
    text: runs,
    margin: [0, 0, 0, opts.marginBottom ?? 8],
    lineHeight: opts.lineHeight ?? BODY_LINE_HEIGHT,
  }
  if (opts.color) node.color = opts.color
  if (opts.fontSize) node.fontSize = opts.fontSize
  return node
}

function headingNode(el: HTMLElement, ctx: BlockCtx): PdfNode {
  const style = HEADING_STYLE[el.tagName] ?? HEADING_STYLE.H4
  const runs = inlineRuns(el, { bold: true, color: ctx.color })
  return {
    text: runs.length ? runs : ' ',
    fontSize: style.size,
    bold: true,
    color: COLOR_TEXT,
    margin: [0, style.marginTop, 0, style.marginBottom],
    lineHeight: 1.35,
  }
}

function listNode(el: HTMLElement, ctx: BlockCtx): PdfNode {
  const ordered = el.tagName === 'OL'
  const items: Array<PdfNode | PdfNode[]> = []
  const lis = Array.from(el.children).filter((c): c is HTMLElement => c.tagName === 'LI')
  for (const li of lis) {
    const parts: PdfNode[] = []
    let buffer: Node[] = []
    const flush = () => {
      if (!buffer.length) return
      const runs: PdfRun[] = []
      buffer.forEach((n) => collectInline(n, { color: ctx.color }, runs))
      const merged = mergeRuns(runs)
      if (merged.length) parts.push({ text: merged, margin: [0, 0, 3, 0], lineHeight: BODY_LINE_HEIGHT })
      buffer = []
    }
    li.childNodes.forEach((child) => {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const childEl = child as HTMLElement
        if (childEl.tagName === 'UL' || childEl.tagName === 'OL') {
          flush()
          parts.push(listNode(childEl, ctx))
          return
        }
        if (childEl.tagName === 'P') {
          flush()
          const runs = inlineRuns(childEl, { color: ctx.color })
          if (runs.length) parts.push({ text: runs, margin: [0, 0, 3, 0], lineHeight: BODY_LINE_HEIGHT })
          return
        }
        if (childEl.tagName === 'PRE' || childEl.tagName === 'TABLE' || childEl.tagName === 'BLOCKQUOTE' || childEl.tagName === 'DIV') {
          flush()
          parts.push(...convertElement(childEl, ctx))
          return
        }
      }
      buffer.push(child)
    })
    flush()
    items.push(parts.length ? parts : [{ text: ' ' }])
  }
  const node: PdfNode = {
    [ordered ? 'ol' : 'ul']: items,
    margin: [0, 0, 8, 0],
  }
  if (ctx.color) node.color = ctx.color
  return node
}

function splitCodeFontRuns(line: string): PdfRun[] {
  const runs: PdfRun[] = []
  let buf = ''
  let mode: 'mono' | 'cjk' | '' = ''
  const flush = () => {
    if (!buf) return
    runs.push({ text: buf, font: mode === 'cjk' ? 'NotoSansSC' : 'Mono' })
    buf = ''
  }
  for (const ch of line) {
    const code = ch.codePointAt(0) ?? 0
    const isCjk = (code >= 0x2e80 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xff00 && code <= 0xffef) || (code >= 0x3000 && code <= 0x303f)
    const next = isCjk ? 'cjk' : 'mono'
    if (next !== mode) {
      flush()
      mode = next
    }
    buf += ch
  }
  flush()
  return runs
}

function codeBlockNode(pre: HTMLElement): PdfNode {
  const raw = (pre.textContent || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/\n+$/, '')
  const lines = raw ? raw.split('\n') : ['']
  const runs: PdfRun[] = []
  lines.forEach((line, idx) => {
    if (idx > 0) runs.push({ text: '\n' })
    runs.push(...splitCodeFontRuns(line))
  })
  if (!runs.length) runs.push({ text: ' ' })
  const cell: PdfCell = {
    text: runs,
    fontSize: 9,
    lineHeight: 1.38,
    color: COLOR_TEXT,
    preserveLeadingSpaces: true,
    margin: [0, 0, 0, 0],
  }
  const layout: CustomTableLayout = {
    hLineWidth: () => 0.8,
    vLineWidth: () => 0.8,
    hLineColor: () => COLOR_BORDER,
    vLineColor: () => COLOR_BORDER,
    paddingLeft: () => 9,
    paddingRight: () => 9,
    paddingTop: () => 8,
    paddingBottom: () => 8,
    fillColor: () => COLOR_CODE_BG,
  }
  return {
    table: { widths: [PDF_CONTENT_WIDTH_PT], body: [[cell]] },
    layout,
    margin: [0, 4, 0, 10],
    unbreakable: true,
  }
}

function normalizeShares(weights: number[], minShare = 0.07, maxShare = 0.62): number[] {
  const w = weights.map((x) => Math.max(1, x))
  const sum = w.reduce((a, b) => a + b, 0)
  let shares = w.map((x) => x / sum)
  for (let i = 0; i < 8; i += 1) {
    shares = shares.map((s) => Math.min(maxShare, Math.max(minShare, s)))
    const total = shares.reduce((a, b) => a + b, 0)
    shares = shares.map((s) => s / total)
  }
  return shares.map((s) => round2(s * PDF_CONTENT_WIDTH_PT))
}

function tableNode(table: HTMLTableElement, ctx: BlockCtx): PdfNode {
  const rows = Array.from(table.querySelectorAll('tr')).filter((tr) => tr.closest('table') === table)
  const thead = table.tHead
  const headerRows = thead ? thead.rows.length : 0
  const grid: PdfCell[][] = []
  const colLen: number[] = []

  rows.forEach((tr, rIdx) => {
    if (!grid[rIdx]) grid[rIdx] = []
    let col = 0
    Array.from(tr.children).forEach((cellEl) => {
      const cell = cellEl as HTMLTableCellElement
      if (cell.tagName !== 'TD' && cell.tagName !== 'TH') return
      while (grid[rIdx][col] !== undefined) col += 1
      const isHeader = cell.tagName === 'TH' || rIdx < headerRows
      const runs = inlineRuns(cell, { bold: isHeader || undefined, color: ctx.color })
      const len = Math.max(1, (cell.textContent || '').trim().length)
      const colSpan = Math.max(1, Number(cell.getAttribute('colspan') || 1))
      const rowSpan = Math.max(1, Number(cell.getAttribute('rowspan') || 1))
      for (let c = col; c < col + colSpan; c += 1) {
        colLen[c] = Math.max(colLen[c] || 4, Math.min(60, len / colSpan))
      }
      const cellNode: PdfCell = {
        text: runs.length ? runs : ' ',
        fontSize: 9.5,
        lineHeight: 1.45,
        margin: [0, 1, 0, 1],
      }
      if (isHeader) cellNode.bold = true
      if (colSpan > 1) cellNode.colSpan = colSpan
      if (rowSpan > 1) cellNode.rowSpan = rowSpan
      grid[rIdx][col] = cellNode
      for (let rr = rIdx; rr < rIdx + rowSpan; rr += 1) {
        if (!grid[rr]) grid[rr] = []
        for (let cc = col; cc < col + colSpan; cc += 1) {
          if (rr === rIdx && cc === col) continue
          grid[rr][cc] = {}
        }
      }
      col += colSpan
    })
  })

  const colCount = Math.max(1, colLen.length, ...grid.map((r) => r.length))
  grid.forEach((row) => {
    for (let i = 0; i < colCount; i += 1) {
      if (row[i] === undefined) row[i] = {}
    }
  })
  const weights = Array.from({ length: colCount }, (_, i) => colLen[i] || 4)
  const widths = normalizeShares(weights)

  const layout: CustomTableLayout = {
    hLineWidth: (i, node) => (i === 0 || i === node.table.body.length ? 1 : 0.5),
    vLineWidth: () => 0.5,
    hLineColor: () => COLOR_BORDER,
    vLineColor: () => COLOR_BORDER,
    paddingLeft: () => 6,
    paddingRight: () => 6,
    paddingTop: () => 4,
    paddingBottom: () => 4,
    fillColor: (rowIndex) => (headerRows > 0 && rowIndex < headerRows ? COLOR_TABLE_HEAD : null),
  }
  return {
    table: {
      headerRows,
      dontBreakRows: true,
      widths,
      body: grid,
    },
    layout,
    margin: [0, 4, 0, 10],
  }
}

function quoteNode(el: HTMLElement, ctx: BlockCtx): PdfNode {
  const inner = convertBlocks(el, { color: ctx.color ?? COLOR_MUTED })
  const layout: CustomTableLayout = {
    hLineWidth: () => 0,
    vLineWidth: (i) => (i === 0 ? 3 : 0),
    vLineColor: () => COLOR_BORDER,
    paddingLeft: () => 10,
    paddingRight: () => 8,
    paddingTop: () => 6,
    paddingBottom: () => 6,
    fillColor: () => '#f6f8fa',
  }
  return {
    table: {
      widths: [PDF_CONTENT_WIDTH_PT],
      body: [[{ stack: inner.length ? inner : [{ text: ' ' }], margin: [0, 0, 0, 0] }]],
    },
    layout,
    margin: [0, 6, 0, 10],
  }
}

function imageBlockNode(img: HTMLImageElement): PdfNode | null {
  const src = img.getAttribute('src') || ''
  if (!src.startsWith('data:image/')) return null
  const { width, height } = imageDims(img)
  return { image: src, width, height, alignment: 'center', margin: [0, 4, 0, 10] }
}

function convertElement(el: HTMLElement, ctx: BlockCtx): PdfNode[] {
  const tag = el.tagName
  if (/^H[1-6]$/.test(tag)) return [headingNode(el, ctx)]
  if (tag === 'P') {
    const imgs = Array.from(el.querySelectorAll('img'))
    if (imgs.length) {
      if (!(el.textContent || '').trim()) {
        const nodes: PdfNode[] = []
        imgs.forEach((img) => {
          const node = imageBlockNode(img as HTMLImageElement)
          if (node) nodes.push(node)
          else {
            const alt = img.getAttribute('alt') || ''
            if (alt) nodes.push(paraNode([{ text: alt, color: COLOR_MUTED }], { color: COLOR_MUTED, fontSize: 9 }))
          }
        })
        if (nodes.length) return nodes
      }
    }
    const runs = inlineRuns(el, { color: ctx.color })
    return runs.length ? [paraNode(runs, { color: ctx.color })] : []
  }
  if (tag === 'UL' || tag === 'OL') return [listNode(el, ctx)]
  if (tag === 'PRE') return [codeBlockNode(el)]
  if (tag === 'BLOCKQUOTE') return [quoteNode(el, ctx)]
  if (tag === 'HR') {
    return [{
      canvas: [{ type: 'line', x1: 0, y1: 0, x2: PDF_CONTENT_WIDTH_PT, y2: 0, lineWidth: 0.8, lineColor: COLOR_BORDER }],
      margin: [0, 8, 0, 8],
    }]
  }
  if (tag === 'TABLE') return [tableNode(el as HTMLTableElement, ctx)]
  if (tag === 'IMG') {
    const node = imageBlockNode(el as HTMLImageElement)
    return node ? [node] : []
  }
  if (tag === 'DIV') {
    if (el.classList.contains('table-wrapper')) {
      const table = el.querySelector('table')
      return table ? [tableNode(table, ctx)] : []
    }
    if (el.classList.contains('mermaid-block-error')) {
      const nodes: PdfNode[] = []
      Array.from(el.children).forEach((child) => {
        nodes.push(...convertElement(child as HTMLElement, ctx))
      })
      return nodes
    }
    if (el.classList.contains('mermaid-block')) {
      const img = el.querySelector('img')
      if (img) {
        const node = imageBlockNode(img)
        if (node) return [node]
      }
      const clean = el.cloneNode(true) as HTMLElement
      clean.querySelectorAll('style, script, svg').forEach((n) => n.remove())
      const fallback = (clean.textContent || '').trim()
      return fallback ? [paraNode([{ text: fallback, color: COLOR_MUTED }], { color: COLOR_MUTED, fontSize: 9 })] : []
    }
    if (el.classList.contains('katex-display')) {
      const img = el.querySelector('img')
      if (img && img.dataset.pdfW) {
        const node = imageBlockNode(img)
        if (node) return [node]
      }
      const fallback = (el.querySelector('.katex-html')?.textContent || el.textContent || '').trim()
      return fallback ? [paraNode([{ text: fallback }], { color: ctx.color })] : []
    }
    if (el.classList.contains('md-image-placeholder')) {
      const fallback = (el.textContent || '').trim()
      return fallback ? [paraNode([{ text: fallback, color: COLOR_MUTED }], { color: COLOR_MUTED, fontSize: 9, marginBottom: 6 })] : []
    }
    const elementChildren = Array.from(el.children) as HTMLElement[]
    if (!elementChildren.length) {
      const runs = inlineRuns(el, { color: ctx.color })
      return runs.length ? [paraNode(runs, { color: ctx.color })] : []
    }
    const nodes: PdfNode[] = []
    for (const child of elementChildren) {
      nodes.push(...convertElement(child, ctx))
    }
    return nodes
  }
  const runs = inlineRuns(el, { color: ctx.color })
  return runs.length ? [paraNode(runs, { color: ctx.color })] : []
}

function convertBlocks(container: HTMLElement, ctx: BlockCtx): PdfNode[] {
  const nodes: PdfNode[] = []
  Array.from(container.children).forEach((child) => {
    nodes.push(...convertElement(child as HTMLElement, ctx))
  })
  return nodes
}

function estimateUnits(text: string): number {
  let units = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    units += code > 0x2e80 ? 1 : 0.55
  }
  return units
}

function estimateParagraph(text: string): number {
  const units = estimateUnits(text)
  const perLine = PDF_CONTENT_WIDTH_PT / BODY_FONT_PT
  const lines = Math.max(1, Math.ceil(units / perLine))
  return lines * BODY_FONT_PT * BODY_LINE_HEIGHT + 8
}

function estimateBlockHeight(el: HTMLElement): number {
  const tag = el.tagName
  if (/^H[1-6]$/.test(tag)) {
    const style = HEADING_STYLE[tag] ?? HEADING_STYLE.H4
    return style.size * 1.5 + style.marginTop + style.marginBottom
  }
  if (tag === 'P') return estimateParagraph(el.textContent || '')
  if (tag === 'PRE') {
    const lines = Math.max(1, (el.textContent || '').split('\n').length)
    return lines * 9 * 1.38 + 34
  }
  if (tag === 'UL' || tag === 'OL') {
    const lis = Array.from(el.children)
    return lis.reduce((sum, li) => sum + estimateParagraph(li.textContent || '') + 2, 12)
  }
  if (tag === 'HR') return 18
  if (tag === 'BLOCKQUOTE') {
    return Array.from(el.children).reduce((sum, child) => sum + estimateBlockHeight(child as HTMLElement), 20)
  }
  if (tag === 'TABLE' || el.classList.contains('table-wrapper')) {
    const trs = el.querySelectorAll('tr').length
    return trs * 27 + 22
  }
  if (tag === 'IMG') {
    const dims = imageDims(el as HTMLImageElement)
    return dims.height + 18
  }
  if (el.classList.contains('mermaid-block')) {
    const img = el.querySelector('img')
    return img ? imageDims(img).height + 20 : 44
  }
  if (el.classList.contains('katex-display')) {
    const img = el.querySelector('img')
    return img && img.dataset.pdfW ? imageDims(img).height + 18 : 44
  }
  const text = (el.textContent || '').trim()
  return text ? estimateParagraph(text) : 20
}

/** 顶层块：标题与后文绑定，避免小标题单独留在页尾（AC-4） */
function buildTopLevel(root: HTMLElement, baseName: string): PdfNode[] {
  const blocks: Array<{ node: PdfNode; isHeading: boolean; est: number }> = []
  Array.from(root.children).forEach((child) => {
    const el = child as HTMLElement
    const nodes = convertElement(el, {})
    if (!nodes.length) return
    nodes.forEach((node) => {
      blocks.push({ node, isHeading: /^H[1-6]$/.test(el.tagName), est: estimateBlockHeight(el) })
    })
  })
  if (!blocks.length) {
    return [{ text: baseName, fontSize: 21, bold: true, color: COLOR_TEXT }]
  }
  const content: PdfNode[] = []
  for (let i = 0; i < blocks.length; i += 1) {
    const cur = blocks[i]
    if (!cur.isHeading) {
      content.push(cur.node)
      continue
    }
    const next = blocks[i + 1]
    if (!next) {
      content.push(cur.node)
      continue
    }
    if (next.est > PDF_CONTENT_HEIGHT_PT * 0.8) {
      // 后文块本身就超过一页：标题直接从新页开始，后文紧接其后（长表由 pdfmake 重复表头续页）
      cur.node.pageBreak = 'before'
      content.push(cur.node)
      continue
    }
    if (cur.est + next.est <= PDF_CONTENT_HEIGHT_PT - 10) {
      content.push({ stack: [cur.node, next.node], unbreakable: true })
      i += 1
      continue
    }
    content.push(cur.node)
  }
  return content
}

export function buildPdfDocDefinition(root: HTMLElement, baseName: string): TDocumentDefinitions {
  const content = buildTopLevel(root, baseName)
  return {
    pageSize: 'A4',
    pageOrientation: 'portrait',
    pageMargins: [PAGE_MARGIN_PT, PAGE_MARGIN_PT, PAGE_MARGIN_PT, PAGE_MARGIN_PT],
    info: { title: baseName, creator: 'markdown_reader' },
    defaultStyle: {
      font: 'NotoSansSC',
      fontSize: BODY_FONT_PT,
      lineHeight: BODY_LINE_HEIGHT,
      color: COLOR_TEXT,
    },
    content: content as unknown as TDocumentDefinitions['content'],
  }
}

/* ------------------------- 媒体预处理：图片 / mermaid / 公式 ------------------------- */

type Html2CanvasFn = (el: HTMLElement, options?: Record<string, unknown>) => Promise<HTMLCanvasElement>

let html2canvasPromise: Promise<Html2CanvasFn> | null = null

async function getHtml2Canvas(): Promise<Html2CanvasFn> {
  if (!html2canvasPromise) {
    html2canvasPromise = import('html2canvas').then((mod) => mod.default)
    html2canvasPromise.catch(() => {
      html2canvasPromise = null
    })
  }
  return html2canvasPromise
}

/** 无 foreignObject 的 SVG 直接画进 canvas（html2canvas 截 sequence 会裁掉右侧）；返回 null 表示需要走 html2canvas */
async function rasterizeSvgElement(svg: SVGSVGElement, scale = 2): Promise<HTMLImageElement | null> {
  if (svg.querySelector('foreignObject')) return null
  const vb = svg.viewBox?.baseVal
  const rect = svg.getBoundingClientRect()
  const w = Math.max(1, Math.round(vb && vb.width > 0 ? vb.width : rect.width || 400))
  const h = Math.max(1, Math.round(vb && vb.height > 0 ? vb.height : rect.height || 300))
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(w))
  clone.setAttribute('height', String(h))
  const markup = new XMLSerializer().serializeToString(clone)
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = new Image()
    img.decoding = 'async'
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('svg image load failed'))
      img.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const out = document.createElement('img')
    out.src = canvas.toDataURL('image/png')
    out.alt = ''
    out.setAttribute('data-pdf-w', String(w))
    out.setAttribute('data-pdf-h', String(h))
    return out
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** flowchart 含 foreignObject，画进 canvas 会被污染，改用 html2canvas 截节点；其余 SVG 直接栅格化 */
async function rasterizeMermaidBlocks(root: HTMLElement): Promise<void> {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('.mermaid-block'))
  if (!blocks.length) return
  let html2canvas: Html2CanvasFn | null = null
  for (const block of blocks) {
    if (block.classList.contains('mermaid-block-error')) continue
    const canvasEl = block.querySelector<HTMLElement>('.mermaid-canvas')
    const svg = canvasEl?.querySelector('svg') as SVGSVGElement | null
    if (!canvasEl || !svg) continue
    try {
      let img: HTMLImageElement | null = null
      try {
        img = await rasterizeSvgElement(svg)
      } catch {
        img = null
      }
      if (!img) {
        if (!html2canvas) html2canvas = await getHtml2Canvas()
        const scale = 2
        // html2canvas 不套用 SVG 的 viewBox 缩放：容器宽于 viewBox 时 foreignObject 里的 HTML 会按原始坐标画，导致图被推右并裁掉。截前把容器与 svg 拉回 1:1 自然尺寸
        const vb = svg.viewBox?.baseVal
        const rect = svg.getBoundingClientRect()
        const naturalW = Math.max(1, Math.round(vb && vb.width > 0 ? vb.width : rect.width || 600))
        const naturalH = Math.max(1, Math.round(vb && vb.height > 0 ? vb.height : rect.height || 300))
        const prevCanvasStyle = canvasEl.getAttribute('style')
        const prevSvgStyle = svg.getAttribute('style')
        const prevSvgW = svg.getAttribute('width')
        const prevSvgH = svg.getAttribute('height')
        canvasEl.style.width = `${naturalW}px`
        canvasEl.style.height = `${naturalH}px`
        canvasEl.style.overflow = 'visible'
        svg.setAttribute('width', String(naturalW))
        svg.setAttribute('height', String(naturalH))
        svg.style.width = `${naturalW}px`
        svg.style.height = `${naturalH}px`
        svg.style.maxWidth = 'none'
        let canvas: HTMLCanvasElement
        try {
          canvas = await html2canvas(canvasEl, {
            scale,
            backgroundColor: '#ffffff',
            logging: false,
            useCORS: true,
          })
        } finally {
          if (prevCanvasStyle === null) canvasEl.removeAttribute('style')
          else canvasEl.setAttribute('style', prevCanvasStyle)
          if (prevSvgStyle === null) svg.removeAttribute('style')
          else svg.setAttribute('style', prevSvgStyle)
          if (prevSvgW === null) svg.removeAttribute('width')
          else svg.setAttribute('width', prevSvgW)
          if (prevSvgH === null) svg.removeAttribute('height')
          else svg.setAttribute('height', prevSvgH)
        }
        img = document.createElement('img')
        img.src = canvas.toDataURL('image/png')
        img.alt = ''
        img.setAttribute('data-pdf-w', String(canvas.width / scale))
        img.setAttribute('data-pdf-h', String(canvas.height / scale))
      }
      block.innerHTML = ''
      block.appendChild(img)
    } catch {
      // 单张图失败不阻塞整份导出，walker 会降级处理
    }
  }
}

async function convertImageFormats(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'))
  for (const img of imgs) {
    const src = img.getAttribute('src') || ''
    if (!src.startsWith('data:image/')) continue
    if (/^data:image\/(png|jpeg|jpg);/i.test(src)) continue
    try {
      await img.decode().catch(() => undefined)
      const w = img.naturalWidth || 400
      const h = img.naturalHeight || Math.round((w * 3) / 4)
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) continue
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      img.setAttribute('src', canvas.toDataURL('image/png'))
    } catch {
      // 转码失败保留原样，交给后续处理
    }
  }
}

async function rasterizeKatex(root: HTMLElement): Promise<void> {
  const displays = Array.from(root.querySelectorAll<HTMLElement>('.katex-display'))
  const onlyChild = (p: HTMLElement, k: HTMLElement) =>
    Array.from(p.childNodes).every((n) => n === k || (n.nodeType === Node.TEXT_NODE && !(n.textContent || '').trim()))
  const standalone = Array.from(root.querySelectorAll<HTMLElement>('.katex')).filter((k) => {
    if (k.closest('.katex-display')) return false
    const p = k.parentElement
    return !!p && p.tagName === 'P' && onlyChild(p, k)
  })
  if (!displays.length && !standalone.length) return
  const html2canvas = await getHtml2Canvas()
  const trimWhite = (source: HTMLCanvasElement): HTMLCanvasElement => {
    const ctx = source.getContext('2d')
    if (!ctx) return source
    const { width, height } = source
    const data = ctx.getImageData(0, 0, width, height).data
    let minX = width
    let minY = height
    let maxX = -1
    let maxY = -1
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4
        const a = data[i + 3]
        if (a > 8 && (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245)) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    if (maxX < minX || maxY < minY) return source
    const pad = 2
    minX = Math.max(0, minX - pad)
    minY = Math.max(0, minY - pad)
    maxX = Math.min(width - 1, maxX + pad)
    maxY = Math.min(height - 1, maxY + pad)
    const out = document.createElement('canvas')
    out.width = maxX - minX + 1
    out.height = maxY - minY + 1
    const octx = out.getContext('2d')
    if (!octx) return source
    octx.fillStyle = '#ffffff'
    octx.fillRect(0, 0, out.width, out.height)
    octx.drawImage(source, minX, minY, out.width, out.height, 0, 0, out.width, out.height)
    return out
  }
  const shot = async (el: HTMLElement): Promise<HTMLImageElement> => {
    const scale = 3
    // KaTeX 的字形会超出行盒，截前临时加内边距，截完裁掉白边，避免上下被裁
    const prevStyle = el.getAttribute('style')
    el.style.display = el.style.display === 'inline' || el.tagName === 'SPAN' ? 'inline-block' : el.style.display
    el.style.padding = '8px'
    el.style.boxSizing = 'content-box'
    el.style.background = '#ffffff'
    let canvas: HTMLCanvasElement
    try {
      canvas = await html2canvas(el, {
        scale,
        backgroundColor: '#ffffff',
        logging: false,
        useCORS: true,
      })
    } finally {
      if (prevStyle === null) el.removeAttribute('style')
      else el.setAttribute('style', prevStyle)
    }
    canvas = trimWhite(canvas)
    const img = document.createElement('img')
    img.src = canvas.toDataURL('image/png')
    img.alt = ''
    img.setAttribute('data-pdf-w', String(canvas.width / scale))
    img.setAttribute('data-pdf-h', String(canvas.height / scale))
    return img
  }
  for (const el of displays) {
    try {
      el.replaceWith(await shot(el))
    } catch {
      // 失败保留原节点，walker 退回文本
    }
  }
  for (const el of standalone) {
    if (!el.isConnected) continue
    const p = el.parentElement
    if (!p) continue
    try {
      const img = await shot(el)
      const wrap = document.createElement('div')
      wrap.className = 'katex-display'
      wrap.appendChild(img)
      p.replaceWith(wrap)
    } catch {
      // 保留原节点，walker 退回文本
    }
  }
}

/** 把图片、mermaid、公式准备好给 pdfmake：图片解码、SVG/公式转 PNG，并写好 data-pdf-w/h 尺寸 */
export async function preparePdfMedia(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'))
  await Promise.all(imgs.map((img) => img.decode().catch(() => undefined)))
  await convertImageFormats(root)
  await rasterizeMermaidBlocks(root)
  await rasterizeKatex(root)
}
