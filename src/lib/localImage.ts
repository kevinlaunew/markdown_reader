// 本地图片解析：把 md 里的相对路径落到「打开文件夹」拿到的目录句柄上。
// 单文件 showOpenFilePicker 拿不到父目录，所以只有目录句柄这条路。

const blobCache = new Map<string, string>()

export type ImageFailReason = 'no-root' | 'not-found' | 'denied' | 'invalid'

export class ImageResolveError extends Error {
  reason: ImageFailReason

  constructor(reason: ImageFailReason, message: string) {
    super(message)
    this.reason = reason
  }
}

const REMOTE = /^(https?:|data:|blob:|mailto:)/i

export function isRemoteSrc(src: string): boolean {
  return REMOTE.test(src)
}

function cleanSrc(src: string): string {
  const noHash = src.split('#')[0]
  const noQuery = noHash.split('?')[0]
  try {
    return decodeURI(noQuery)
  } catch {
    return noQuery
  }
}

function normalize(segments: string[]): string[] {
  const out: string[] = []
  for (const raw of segments) {
    const seg = raw.trim()
    if (!seg || seg === '.') continue
    if (seg === '..') {
      out.pop()
      continue
    }
    out.push(seg)
  }
  return out
}

export function dirSegments(relPath: string | null): string[] {
  if (!relPath) return []
  const segs = relPath.split('/')
  segs.pop()
  return segs.filter(Boolean)
}

function cacheKey(root: FileSystemDirectoryHandle, relPath: string | null, src: string) {
  return `${root.name}::${relPath || ''}::${src}`
}

/**
 * 列出相对图片在授权根里的候选路径：主路径优先，主路径目录对不上时
 * 依次去掉前导目录（授权的是图片所在文件夹时靠这个兜底）。
 */
export function imagePathCandidates(src: string, relPath: string | null): string[][] {
  const cleaned = cleanSrc(src)
  if (!cleaned) return []
  const isAbsolute = cleaned.startsWith('/')
  const rawSegments = cleaned.split(/[\\/]+/)
  const primary = normalize(isAbsolute ? rawSegments : [...dirSegments(relPath), ...rawSegments])
  const out: string[][] = []
  const seen = new Set<string>()
  for (let i = 0; i < primary.length; i++) {
    const candidate = primary.slice(i)
    const key = candidate.join('/')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(candidate)
  }
  return out
}

async function readAsBlobUrl(
  root: FileSystemDirectoryHandle,
  segments: string[],
): Promise<string> {
  let dir = root
  for (let i = 0; i < segments.length - 1; i++) {
    dir = await dir.getDirectoryHandle(segments[i])
  }
  const fileHandle = await dir.getFileHandle(segments[segments.length - 1])
  const file = await fileHandle.getFile()
  return URL.createObjectURL(file)
}

/**
 * 把 md 里写的图片地址解析成浏览器能显示的地址。
 * - 网络图 / data: / blob: 原样返回
 * - `./a.png`、`a/b.png` 相对当前 md 所在目录
 * - `/a.png` 相对打开的根目录
 */
export async function resolveLocalImage(
  src: string,
  root: FileSystemDirectoryHandle | null,
  relPath: string | null,
): Promise<string> {
  if (!src) throw new ImageResolveError('invalid', '图片地址为空')
  if (isRemoteSrc(src)) return src

  if (!root) {
    throw new ImageResolveError('no-root', '未打开所在文件夹，读不到本地图片')
  }

  const cleaned = cleanSrc(src)
  const isAbsolute = cleaned.startsWith('/')
  const candidates = imagePathCandidates(src, relPath)
  const segments = candidates[0]
  if (!segments || segments.length === 0) {
    throw new ImageResolveError('invalid', `图片地址无效：${src}`)
  }

  const key = cacheKey(root, isAbsolute ? null : relPath, src)
  const cached = blobCache.get(key)
  if (cached) return cached

  for (const candidate of candidates) {
    try {
      const url = await readAsBlobUrl(root, candidate)
      blobCache.set(key, url)
      return url
    } catch (error) {
      const name = (error as { name?: string } | null)?.name
      if (name === 'NotFoundError' || name === 'TypeMismatchError') continue
      if (name === 'NotAllowedError') {
        throw new ImageResolveError('denied', '没有这个文件夹的读取权限')
      }
      throw new ImageResolveError('invalid', `图片读取失败：${src}`)
    }
  }
  throw new ImageResolveError('not-found', `找不到图片：${segments.join('/')}`)
}

export function clearImageCache() {
  blobCache.forEach((url) => URL.revokeObjectURL(url))
  blobCache.clear()
}
