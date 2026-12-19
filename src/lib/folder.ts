export interface FolderDoc {
  name: string
  path: string
  handle: FileSystemFileHandle
}

const MD_EXT = /\.(md|markdown|mdx)$/i
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.cache'])

/**
 * 列出目录里的 Markdown 文件（含子目录，限深度与总数，避免误选家目录时卡死）。
 */
export async function listMarkdownFiles(
  root: FileSystemDirectoryHandle,
  options: { maxDepth?: number; maxFiles?: number } = {},
): Promise<FolderDoc[]> {
  const maxDepth = options.maxDepth ?? 4
  const maxFiles = options.maxFiles ?? 800
  const found: FolderDoc[] = []

  async function walk(dir: FileSystemDirectoryHandle, prefix: string, depth: number) {
    if (found.length >= maxFiles || depth > maxDepth) return
    const entries: [string, FileSystemFileHandle | FileSystemDirectoryHandle][] = []
    const iterable = (dir as unknown as { entries?: () => AsyncIterableIterator<[string, FileSystemFileHandle | FileSystemDirectoryHandle]> }).entries
    if (!iterable) return
    for await (const entry of iterable.call(dir)) {
      entries.push(entry)
    }
    entries.sort((a, b) => a[0].localeCompare(b[0], 'zh-CN'))

    for (const [name, handle] of entries) {
      if (found.length >= maxFiles) return
      if (name.startsWith('.')) continue
      const path = prefix ? `${prefix}/${name}` : name
      if (handle.kind === 'file') {
        if (MD_EXT.test(name)) found.push({ name, path, handle: handle as FileSystemFileHandle })
      } else if (!SKIP_DIRS.has(name)) {
        await walk(handle as FileSystemDirectoryHandle, path, depth + 1)
      }
    }
  }

  await walk(root, '', 1)
  found.sort((a, b) => a.path.localeCompare(b.path, 'zh-CN'))
  return found
}

export function indentLevel(path: string) {
  return path.split('/').length - 1
}

export function baseName(path: string) {
  return path.split('/').pop() || path
}

/** 按相对路径拿到 File 对象（要 lastModified 时用这个，不然只能拿到文本）。 */
export async function getFileByPath(
  root: FileSystemDirectoryHandle,
  relPath: string,
): Promise<File> {
  const segments = relPath.split('/').filter(Boolean)
  if (segments.length === 0) throw new Error('路径为空')
  let dir = root
  for (let i = 0; i < segments.length - 1; i++) {
    dir = await dir.getDirectoryHandle(segments[i])
  }
  const handle = await dir.getFileHandle(segments[segments.length - 1])
  return handle.getFile()
}

/** 按相对路径读文件内容（用于「最近文件」按路径重新读取）。 */
export async function readFileByPath(
  root: FileSystemDirectoryHandle,
  relPath: string,
): Promise<string> {
  return (await getFileByPath(root, relPath)).text()
}

/** 读取失败的三类：文件不见了、权限/安全拒绝、其他未知 */
export type ReadFailure = 'stale' | 'unreadable' | 'other'

export function classifyReadError(error: unknown): ReadFailure {
  const name = error instanceof DOMException
    ? error.name
    : (error as { name?: string } | null)?.name
  if (name === 'NotFoundError' || name === 'TypeMismatchError') return 'stale'
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'unreadable'
  return 'other'
}

/**
 * 在已授权的文件夹里找「这个 md」的相对路径：
 * 只认同名且内容一致的命中，而且必须唯一——同名不同内容（如别处的 README.md）
 * 或多份同名同内容都不认领，避免把当前文档对到别的文件上。
 */
export async function findFileByContent(
  root: FileSystemDirectoryHandle,
  name: string,
  content: string,
): Promise<string | null> {
  const docs = await listMarkdownFiles(root)
  const sameName = docs.filter((doc) => doc.name === name)
  const hits: string[] = []
  for (const doc of sameName) {
    try {
      const text = await (await doc.handle.getFile()).text()
      if (text === content) hits.push(doc.path)
    } catch {
      /* 读不了就跳过 */
    }
  }
  return hits.length === 1 ? hits[0] : null
}
