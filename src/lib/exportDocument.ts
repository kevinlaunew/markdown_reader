import type { ViewMode } from '@/store/useStore'
import { renderMermaidLight } from '@/lib/mermaidLight'

export type ExportFormat = 'html' | 'pdf'

export interface ExportOptions {
  fileName: string | null
  content: string
  viewMode: ViewMode
  /** 编辑视图下预览未挂载，导出前需要切到预览（AC-5） */
  switchToPreview: () => void
}

// A4 纵向 96dpi 下的像素换算：210mm = 794px，297mm = 1123px；页边距 15mm = 57px
const PAGE_WIDTH_PX = 794
const PAGE_HEIGHT_PX = 1123
const PAGE_MARGIN_PX = 57
const CONTENT_WIDTH_PX = PAGE_WIDTH_PX - PAGE_MARGIN_PX * 2 // 680
const CONTENT_HEIGHT_PX = PAGE_HEIGHT_PX - PAGE_MARGIN_PX * 2 // 1009
const PAGE_MARGIN_MM = 15
const CONTENT_WIDTH_MM = 180
const CONTENT_HEIGHT_MM = 267
const HEADING_KEEP_PX = 56
const CUT_EPSILON = 2

export const EXPORT_CSS = `
.export-document{box-sizing:border-box;background:#ffffff;color:#1f2328;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC","Microsoft YaHei",Helvetica,Arial,sans-serif;font-size:15px;line-height:1.75;word-wrap:break-word;text-align:left;}
.export-document *{box-sizing:border-box;}
body.export-document{max-width:${CONTENT_WIDTH_PX}px;margin:0 auto;padding:32px 16px;}
.export-document[data-export-root]{width:${CONTENT_WIDTH_PX}px;padding:0;}
.export-document h1,.export-document h2,.export-document h3,.export-document h4{color:#1f2328;font-weight:700;line-height:1.35;margin:1.3em 0 .6em;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC",sans-serif;}
.export-document h1:first-child,.export-document h2:first-child{margin-top:0;}
.export-document h1{font-size:27px;padding-bottom:8px;border-bottom:1px solid #d0d7de;}
.export-document h2{font-size:22px;padding-bottom:6px;border-bottom:1px solid #e5e8eb;}
.export-document h3{font-size:18px;}
.export-document h4{font-size:16px;}
.export-document p{margin:0 0 12px;color:#1f2328;}
.export-document a{color:#0969da;text-decoration:underline;}
.export-document strong{font-weight:600;color:#1f2328;}
.export-document em{color:#1f2328;}
.export-document blockquote{margin:12px 0;padding:6px 14px;border-left:4px solid #d0d7de;background:#f6f8fa;color:#57606a;}
.export-document blockquote p{margin:4px 0;color:#57606a;}
.export-document ul,.export-document ol{margin:0 0 12px;padding-left:1.7em;}
.export-document ul{list-style:disc;}
.export-document ol{list-style:decimal;}
.export-document li{margin:2px 0;color:#1f2328;}
.export-document li > ul,.export-document li > ol{margin:2px 0;}
.export-document hr{border:none;border-top:1px solid #d0d7de;margin:18px 0;height:0;}
.export-document img{max-width:100%;height:auto;display:block;margin:10px 0;border-radius:4px;}
.export-document code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;font-size:13px;background:#f6f8fa;color:#cf222e;padding:1px 5px;border-radius:4px;}
.export-document pre{background:#f6f8fa;border:1px solid #d0d7de;border-radius:6px;padding:12px 14px;margin:12px 0;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;overflow:visible;}
.export-document pre code{display:block;background:transparent;color:#1f2328;padding:0;font-size:12.5px;line-height:1.6;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;}
.export-document .table-wrapper{margin:12px 0;overflow:visible;border:1px solid #d0d7de;border-radius:6px;}
.export-document table{width:100%;border-collapse:collapse;font-size:13.5px;table-layout:auto;}
.export-document thead{display:table-header-group;}
.export-document th{background:#f6f8fa;color:#1f2328;font-weight:600;text-align:left;padding:8px 12px;border-bottom:1px solid #d0d7de;vertical-align:top;}
.export-document td{padding:7px 12px;border-bottom:1px solid #d0d7de;color:#1f2328;vertical-align:top;word-break:break-word;overflow-wrap:anywhere;}
.export-document tbody tr{background:#ffffff;}
.export-document tbody tr:last-child td{border-bottom:none;}
.export-document td code{font-size:12px;}
.export-document .mermaid-block{margin:14px 0;padding:10px;border:1px solid #d0d7de;border-radius:8px;background:#ffffff;overflow:visible;}
.export-document .mermaid-canvas{overflow:visible;padding:0;text-align:center;}
.export-document .mermaid-canvas svg{display:block;margin:0 auto;max-width:100%;height:auto;}
.export-document .mermaid-toolbar{display:none;}
.export-document .mermaid-block-error{border-color:#cf222e;background:#fff8f8;}
.export-document .mermaid-error-head{color:#cf222e;padding:4px 0;font-size:12px;}
.export-document .mermaid-error-msg{color:#57606a;font-size:12px;padding:4px 0;}
.export-document .md-image-placeholder{display:flex;gap:10px;margin:10px 0;padding:10px 12px;border:1px dashed #d0d7de;border-radius:6px;background:#f6f8fa;color:#57606a;font-size:12px;}
.export-document .md-image-placeholder-btn{display:none;}
.export-document .katex{color:#1f2328;}
.export-document .katex-display{margin:12px 0;overflow-x:auto;overflow-y:hidden;}
.export-document .hljs{background:transparent;color:#1f2328;}
.export-document .hljs-keyword{color:#cf222e;}
.export-document .hljs-string{color:#0a3069;}
.export-document .hljs-number{color:#0550ae;}
.export-document .hljs-comment{color:#6e7781;font-style:italic;}
.export-document .hljs-function,.export-document .hljs-title{color:#8250df;}
.export-document .hljs-params{color:#1f2328;}
.export-document .hljs-built_in,.export-document .hljs-type,.export-document .hljs-selector-class{color:#953800;}
.export-document .hljs-literal,.export-document .hljs-symbol,.export-document .hljs-attr{color:#0550ae;}
.export-document .hljs-selector-tag{color:#cf222e;}
.export-document .hljs-variable{color:#1f2328;}
.export-document .hljs-meta{color:#6e7781;}
`

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

async function waitUntil(check: () => boolean, timeoutMs: number): Promise<boolean> {
  const start = performance.now()
  while (performance.now() - start < timeoutMs) {
    if (check()) return true
    await sleep(50)
  }
  return check()
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function baseNameOf(fileName: string | null): string {
  return (fileName || 'document').replace(/\.md$/i, '') || 'document'
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'))
    reader.readAsDataURL(blob)
  })
}

function triggerDownload(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 编辑视图先切到预览，并等预览挂载、图片加载完、mermaid 渲染完（AC-5） */
async function ensurePreviewReady(opts: ExportOptions): Promise<HTMLElement> {
  if (opts.viewMode === 'edit') {
    opts.switchToPreview()
  }
  const mounted = await waitUntil(() => {
    const el = document.getElementById('preview-content')
    return !!el && el.childElementCount > 0
  }, 3000)
  if (!mounted) {
    throw new Error('预览未能加载，无法导出')
  }
  await waitUntil(() => {
    const root = document.getElementById('preview-content')
    if (!root) return false
    if (root.querySelector('.mermaid-block-loading, .md-image-loading')) return false
    const imgs = Array.from(root.querySelectorAll('img'))
    return imgs.every((img) => img.complete)
  }, 5000)
  const preview = document.getElementById('preview-content')
  if (!preview) throw new Error('预览未能加载，无法导出')
  return preview
}

async function inlineImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'))
  await Promise.all(imgs.map(async (img) => {
    const src = img.getAttribute('src') || ''
    if (!src.startsWith('blob:')) return
    try {
      const response = await fetch(src)
      const blob = await response.blob()
      img.setAttribute('src', await blobToDataUrl(blob))
    } catch {
      // 单张图片内联失败不阻塞整份导出，降级为 alt 文本
      img.removeAttribute('src')
    }
  }))
}

async function rerenderMermaidLight(root: HTMLElement): Promise<void> {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('.mermaid-block'))
  for (const block of blocks) {
    const code = block.dataset.mermaidCode
    const canvas = block.querySelector('.mermaid-canvas')
    if (!code || !canvas) continue
    try {
      const svg = await renderMermaidLight(code)
      canvas.innerHTML = svg
    } catch {
      // 浅色复渲失败就保留预览里已经画好的 SVG，不让整份导出失败
    }
  }
}

/** mermaid 的 svg 带 width="100%" / max-width 内联样式，栅格化时会按 100% 放大被裁；按 viewBox 定成像素尺寸 */
function normalizeMermaidSvgs(root: HTMLElement): void {
  root.querySelectorAll('.mermaid-canvas svg').forEach((node) => {
    const svg = node as SVGSVGElement
    const vb = svg.viewBox?.baseVal
    if (!vb || vb.width <= 0 || vb.height <= 0) return
    const scale = Math.min(1, CONTENT_WIDTH_PX / vb.width)
    const width = Math.round(vb.width * scale)
    const height = Math.round(vb.height * scale)
    svg.setAttribute('width', String(width))
    svg.setAttribute('height', String(height))
    svg.style.width = `${width}px`
    svg.style.height = `${height}px`
    svg.style.maxWidth = '100%'
  })
}

/** 取预览正文的独立副本：去界面元素、内联图片、mermaid 浅色复渲、空文档兜底 */
async function collectExportBody(opts: ExportOptions): Promise<{ baseName: string; root: HTMLElement }> {
  const baseName = baseNameOf(opts.fileName)
  const preview = await ensurePreviewReady(opts)
  const clone = preview.cloneNode(true) as HTMLElement
  clone.removeAttribute('id')
  clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'))
  clone.querySelectorAll('.mermaid-toolbar, .empty-preview').forEach((el) => el.remove())

  const text = (clone.textContent || '').trim()
  const hasRich = clone.querySelector('img, svg, table, pre, .katex') !== null
  if (!text && !hasRich) {
    // AC-6：没打开文件 / 空文档时不产出空白页
    clone.innerHTML = `<h1>${escapeHtml(baseName)}</h1>`
  }

  await inlineImages(clone)
  await rerenderMermaidLight(clone)
  normalizeMermaidSvgs(clone)

  const root = document.createElement('div')
  root.className = 'export-document'
  root.setAttribute('data-export-root', '')
  root.innerHTML = clone.innerHTML
  return { baseName, root }
}

function buildStandaloneHtml(baseName: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(baseName)}</title>
<style>${EXPORT_CSS}</style>
</head>
<body class="export-document">
${bodyHtml}
</body>
</html>`
}

export async function exportHtml(opts: ExportOptions): Promise<void> {
  const { baseName, root } = await collectExportBody(opts)
  const html = buildStandaloneHtml(baseName, root.innerHTML)
  triggerDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), `${baseName}.html`)
}

interface PageSlice {
  top: number
  height: number
}

interface BlockRect {
  top: number
  bottom: number
  height: number
}

function measure(el: HTMLElement, root: HTMLElement): BlockRect {
  const rect = el.getBoundingClientRect()
  const rootRect = root.getBoundingClientRect()
  const top = rect.top - rootRect.top
  const bottom = rect.bottom - rootRect.top
  return { top, bottom, height: bottom - top }
}

function isHeadingBlock(el: HTMLElement): boolean {
  return /^H[1-6]$/.test(el.tagName)
}

function textLineTops(el: HTMLElement, root: HTMLElement): number[] {
  const rootTop = root.getBoundingClientRect().top
  const range = document.createRange()
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const raw: number[] = []
  let node = walker.nextNode()
  while (node) {
    if (node.textContent && node.textContent.trim()) {
      range.selectNodeContents(node)
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.height > 0 && rect.width > 0) raw.push(rect.top - rootTop)
      }
    }
    node = walker.nextNode()
  }
  raw.sort((a, b) => a - b)
  const merged: number[] = []
  for (const top of raw) {
    if (!merged.length || top - merged[merged.length - 1] > 3) merged.push(top)
  }
  return merged
}

/** 块内部允许下刀的位置（绝对 y）：表格按行、代码 / 列表 / 段落按文本行框 */
function internalCuts(block: HTMLElement, root: HTMLElement, rect: BlockRect): number[] {
  const cuts: number[] = []
  if (block.tagName === 'TABLE' || block.querySelector('.table-wrapper, table')) {
    // 表格可能被 .table-wrapper 包着：只在 tbody 第 2 行起的行顶下刀，页首至少保留表头 + 1 行
    const rows = Array.from(block.querySelectorAll<HTMLElement>('tbody tr'))
    for (const row of rows.slice(1)) cuts.push(measure(row, root).top)
    return cuts
  }
  if (block.tagName === 'PRE' || block.tagName === 'P' || block.tagName === 'UL' || block.tagName === 'OL' || block.tagName === 'BLOCKQUOTE') {
    for (const top of textLineTops(block, root)) {
      if (top > rect.top + CUT_EPSILON && top < rect.bottom - CUT_EPSILON) cuts.push(top)
    }
  }
  cuts.sort((a, b) => a - b)
  return cuts
}

function pickCut(cuts: number[], limit: number, pageTop: number): number {
  let best = -1
  for (const cut of cuts) {
    if (cut > pageTop + CUT_EPSILON && cut <= limit + 0.5) best = Math.max(best, cut)
    if (cut > limit) break
  }
  return best
}

/** DOM 层分页：按块与行边界切页，标题不单独留在页尾、表格行不被拦腰切断（AC-4） */
export function paginate(root: HTMLElement): PageSlice[] {
  const blocks = Array.from(root.children) as HTMLElement[]
  const totalHeight = Math.max(1, Math.ceil(root.scrollHeight))
  if (!blocks.length) return [{ top: 0, height: Math.min(CONTENT_HEIGHT_PX, totalHeight) }]

  const pageStarts: number[] = [0]
  let pageTop = 0
  const breakBefore = (y: number) => {
    if (y - pageTop < 1) return
    pageStarts.push(y)
    pageTop = y
  }

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i]
    let placed = false
    let guard = 0
    while (!placed && guard < 500) {
      guard += 1
      const rect = measure(block, root)
      const limit = pageTop + CONTENT_HEIGHT_PX

      if (rect.bottom <= limit) {
        // 标题保持与后文同页：后面至少能放下两行 / 56px，否则标题一起挪到下一页
        if (isHeadingBlock(block) && rect.top > pageTop + CUT_EPSILON) {
          const next = blocks[i + 1]
          if (next) {
            const nextRect = measure(next, root)
            const nextFullyFits = nextRect.bottom <= limit
            // 下一块整块放不下、且它本身能在一页内放下 → 会被整体挪到下一页，标题必须跟着走
            const nextMovesWhole = !nextFullyFits && nextRect.height <= CONTENT_HEIGHT_PX
            const nextChunkFits = nextRect.top + Math.min(nextRect.height, HEADING_KEEP_PX) <= limit
            if (nextMovesWhole || !nextChunkFits) {
              breakBefore(rect.top)
              continue
            }
          }
        }
        placed = true
        break
      }

      if (rect.height <= CONTENT_HEIGHT_PX) {
        // 整块能放进一页：整体挪到下一页，不拆
        if (rect.top > pageTop + CUT_EPSILON) {
          breakBefore(rect.top)
          continue
        }
        // 已经在页顶仍放不下（页顶留白差异），兜底直接放
        placed = true
        break
      }

      // 块比一整页还高：在当前页按内部安全切点续排；本页没有安全切点才挪到下一页
      const cuts = internalCuts(block, root, rect)
      const cut = pickCut(cuts, limit, pageTop)
      if (cut > 0) {
        if (cut >= rect.bottom - CUT_EPSILON) {
          placed = true
          break
        }
        breakBefore(cut)
        continue
      }
      if (rect.top > pageTop + CUT_EPSILON) {
        breakBefore(rect.top)
        continue
      }
      // 已经在页顶仍找不到安全切点（单行 / 单张图高于一页）：只能硬切
      breakBefore(limit)
    }
  }

  const pages: PageSlice[] = pageStarts.map((start, idx) => {
    const end = idx + 1 < pageStarts.length ? pageStarts[idx + 1] : totalHeight
    return { top: start, height: Math.min(CONTENT_HEIGHT_PX, Math.max(1, end - start)) }
  })
  return pages
}

/** html2canvas 对带负起点 viewBox 的内联 SVG 栅格化会错位裁切；PDF 管线里先转成 data URL 图片再画 */
function svgToDataUrl(svg: SVGSVGElement): string {
  const copy = svg.cloneNode(true) as SVGSVGElement
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  const xml = new XMLSerializer().serializeToString(copy)
  const bytes = new TextEncoder().encode(xml)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `data:image/svg+xml;base64,${btoa(binary)}`
}

async function rasterizeMermaidSvgs(root: HTMLElement): Promise<void> {
  const jobs: Promise<void>[] = []
  root.querySelectorAll('.mermaid-canvas svg').forEach((node) => {
    const svg = node as SVGSVGElement
    const vb = svg.viewBox?.baseVal
    const rect = svg.getBoundingClientRect()
    const width = Math.round(vb && vb.width > 0 ? Math.min(vb.width, CONTENT_WIDTH_PX) : rect.width)
    const height = Math.round(vb && vb.width > 0 && vb.height > 0 ? (vb.height * width) / vb.width : rect.height)
    const img = document.createElement('img')
    img.alt = ''
    img.setAttribute('width', String(width))
    img.setAttribute('height', String(height))
    img.style.cssText = `display:block;margin:0 auto;width:${width}px;max-width:100%;height:auto;`
    img.src = svgToDataUrl(svg)
    svg.replaceWith(img)
    jobs.push(img.decode().catch(() => undefined))
  })
  await Promise.all(jobs)
}

async function renderPagesToPdf(root: HTMLElement, pages: PageSlice[]): Promise<Blob> {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([
    import('jspdf'),
    import('html2canvas'),
  ])
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })
  const host = document.createElement('div')
  host.setAttribute('data-export-pages', '')
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:0;height:0;overflow:hidden;background:#ffffff;'

  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i]
    const pageEl = document.createElement('div')
    pageEl.style.cssText = `width:${CONTENT_WIDTH_PX}px;height:${page.height}px;overflow:hidden;background:#ffffff;position:relative;`
    const inner = root.cloneNode(true) as HTMLElement
    inner.style.transform = `translateY(-${page.top}px)`
    pageEl.appendChild(inner)
    host.appendChild(pageEl)
    document.body.appendChild(host)
    try {
      const canvas = await html2canvas(pageEl, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      })
      const imageData = canvas.toDataURL('image/jpeg', 0.92)
      const heightMm = Math.min(CONTENT_HEIGHT_MM, (page.height / CONTENT_HEIGHT_PX) * CONTENT_HEIGHT_MM)
      if (i > 0) pdf.addPage()
      pdf.addImage(imageData, 'JPEG', PAGE_MARGIN_MM, PAGE_MARGIN_MM, CONTENT_WIDTH_MM, heightMm, undefined, 'FAST')
    } finally {
      host.remove()
    }
  }
  return pdf.output('blob')
}

export async function exportPdf(opts: ExportOptions): Promise<void> {
  const { baseName, root } = await collectExportBody(opts)
  const host = document.createElement('div')
  host.setAttribute('data-export-host', '')
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${CONTENT_WIDTH_PX}px;pointer-events:none;background:#ffffff;`
  const style = document.createElement('style')
  style.textContent = EXPORT_CSS
  host.appendChild(style)
  host.appendChild(root)
  document.body.appendChild(host)
  try {
    await rasterizeMermaidSvgs(root)
    const pages = paginate(root)
    const blob = await renderPagesToPdf(root, pages)
    triggerDownload(blob, `${baseName}.pdf`)
  } finally {
    host.remove()
  }
}

export async function exportDocument(format: ExportFormat, opts: ExportOptions): Promise<void> {
  if (format === 'html') {
    await exportHtml(opts)
    return
  }
  await exportPdf(opts)
}