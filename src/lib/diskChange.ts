// 判断「编辑器里的内容」和「磁盘上的内容」是不是同一份。
// 只做纯比较，不碰文件系统，方便单测（scripts/test-disk-change.ts）。

/** 一次从磁盘读到的快照 */
export interface DiskSnapshot {
  text: string
  /** File.lastModified，仅用于展示与调试 */
  lastModified: number
}

/**
 * - none：磁盘没变（或还没和磁盘对齐过，无从判断）
 * - updated：磁盘变了，但编辑器没有本地改动 → 可以放心刷新成磁盘版本
 * - conflict：磁盘变了，同时编辑器里有本地改动 → 只能让用户决定
 */
export type DiskChangeVerdict = 'none' | 'updated' | 'conflict'

export interface DiskComparison {
  /** 上次从磁盘读到、或保存到磁盘的内容；null 表示还没对齐过 */
  baseline: string | null
  /** 编辑器里当前的内容 */
  editor: string
  /** 编辑器里是否有未保存的改动 */
  dirty: boolean
  /** 现在磁盘上的内容 */
  disk: string
}

export function compareDisk(input: DiskComparison): DiskChangeVerdict {
  const { baseline, editor, dirty, disk } = input
  if (baseline === null) return 'none'
  if (disk === baseline) return 'none'
  // 编辑器里的内容已经等于磁盘上的新内容：没有「过时」可提示
  if (editor === disk) return 'none'
  // 只有「编辑器内容就是上次磁盘版本、且没有未保存改动」时才算可以自动刷新
  if (!dirty && editor === baseline) return 'updated'
  return 'conflict'
}
