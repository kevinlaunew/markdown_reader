import type { ViewMode } from '@/store/useStore'
import { renderMermaidLight } from '@/lib/mermaidLight'
import { buildPdfDocDefinition, preparePdfMedia } from '@/lib/pdfDocument'
import { loadPdfEngine } from '@/lib/pdfFonts'

export type ExportFormat = 'html' | 'pdf'

export interface ExportOptions {
  fileName: string | null
  content: string
  viewMode: ViewMode
  /** 编辑视图下预览未挂载，导出前需要切到预览（AC-5） */
  switchToPreview: () => void
}

// 导出正文内容宽（CSS px，96dpi）：A4 210mm 宽减去左右各 15mm 页边距 → 680px（对应 PDF 510.24pt）
const PAGE_WIDTH_PX = 794
const PAGE_MARGIN_PX = 57
const CONTENT_WIDTH_PX = PAGE_WIDTH_PX - PAGE_MARGIN_PX * 2 // 680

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
    // 字体/引擎加载与图片、mermaid、公式预处理并行
    const [,] = await Promise.all([loadPdfEngine(), preparePdfMedia(root)])
    const docDefinition = buildPdfDocDefinition(root, baseName)
    const engine = await loadPdfEngine()
    const pdf = engine.createPdf(docDefinition, { unbreakableOverflow: 'allowBreak' })
    const blob = await pdf.getBlob()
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