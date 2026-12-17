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
