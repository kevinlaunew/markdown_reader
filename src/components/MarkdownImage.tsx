import { useEffect, useState } from 'react'
import { ImageOff, FolderOpen } from 'lucide-react'
import { useStore } from '@/store/useStore'
import { ImageResolveError, resolveLocalImage, type ImageFailReason } from '@/lib/localImage'

interface MarkdownImageProps {
  src?: string
  alt?: string
  title?: string
}

export default function MarkdownImage({ src, alt, title }: MarkdownImageProps) {
  const rootHandle = useStore((s) => s.rootHandle)
  const relPath = useStore((s) => s.relPath)
  const openFolder = useStore((s) => s.openFolder)

  const [url, setUrl] = useState<string | null>(null)
  const [reason, setReason] = useState<ImageFailReason | null>(null)
  const [detail, setDetail] = useState('')

  useEffect(() => {
    let cancelled = false
    setUrl(null)
    setReason(null)
    setDetail('')

    if (!src) {
      setReason('invalid')
      setDetail('图片地址为空')
      return
    }

    resolveLocalImage(src, rootHandle, relPath)
      .then((resolved) => {
        if (!cancelled) setUrl(resolved)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        const resolveError = error instanceof ImageResolveError ? error : null
        setReason(resolveError?.reason || 'not-found')
        setDetail(resolveError?.message || String(error))
      })

    return () => {
      cancelled = true
    }
  }, [src, rootHandle, relPath])

  const pickFolder = async () => {
    try {
      const handle = await window.showDirectoryPicker({ id: 'md-images', mode: 'read' })
      openFolder(handle)
    } catch {
      /* 取消选择 */
    }
  }

  if (url) {
    return <img src={url} alt={alt || ''} title={title} className="md-image" loading="lazy" />
  }

  if (!reason) {
    return <div className="md-image-placeholder md-image-loading">图片加载中…</div>
  }

  return (
    <div className="md-image-placeholder">
      <ImageOff size={18} className="shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="md-image-placeholder-title">
          {alt ? `${alt}（图片未显示）` : '图片未显示'}
        </div>
        <div className="md-image-placeholder-path">{src || '（空地址）'}</div>
        <div className="md-image-placeholder-hint">
          {reason === 'no-root'
            ? '本地相对路径需要先打开 md 所在的文件夹，图片才能读到'
            : detail}
        </div>
      </div>
      <button type="button" className="md-image-placeholder-btn" onClick={pickFolder}>
        <FolderOpen size={14} />
        选文件夹
      </button>
    </div>
  )
}
