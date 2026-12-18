import regularUrl from '@/assets/fonts/NotoSansSC-Regular.ttf?url'
import boldUrl from '@/assets/fonts/NotoSansSC-Bold.ttf?url'
import monoUrl from '@/assets/fonts/JetBrainsMono-Regular.ttf?url'
import type { TFontDictionary, TVirtualFileSystem } from 'pdfmake/interfaces'

export interface PdfEngine {
  createPdf(doc: unknown, options?: Record<string, unknown>): { getBlob(): Promise<Blob> }
}

interface PdfMakeModule extends PdfEngine {
  addVirtualFileSystem(vfs: TVirtualFileSystem): void
  addFonts(fonts: TFontDictionary): void
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

async function fetchFont(url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`字体加载失败（${res.status}）`)
  return arrayBufferToBase64(await res.arrayBuffer())
}

let enginePromise: Promise<PdfMakeModule> | null = null

/** 动态加载 pdfmake 引擎并注册随包字体；同一会话只加载一次，失败后允许下次重试 */
export function loadPdfEngine(): Promise<PdfMakeModule> {
  if (!enginePromise) {
    enginePromise = (async () => {
      const [mod, regular, bold, mono] = await Promise.all([
        import('pdfmake/build/pdfmake'),
        fetchFont(regularUrl),
        fetchFont(boldUrl),
        fetchFont(monoUrl),
      ])
      const loaded = mod as unknown as Partial<PdfMakeModule> & { default?: Partial<PdfMakeModule> }
      const pm = (loaded.createPdf ? loaded : loaded.default) as PdfMakeModule | undefined
      if (!pm || typeof pm.createPdf !== 'function') {
        throw new Error('PDF 引擎加载失败')
      }
      pm.addVirtualFileSystem({
        'NotoSansSC-Regular.ttf': regular,
        'NotoSansSC-Bold.ttf': bold,
        'JetBrainsMono-Regular.ttf': mono,
      })
      pm.addFonts({
        NotoSansSC: { normal: 'NotoSansSC-Regular.ttf', bold: 'NotoSansSC-Bold.ttf' },
        Mono: { normal: 'JetBrainsMono-Regular.ttf' },
      })
      return pm
    })()
    enginePromise.catch(() => {
      enginePromise = null
    })
  }
  return enginePromise
}
