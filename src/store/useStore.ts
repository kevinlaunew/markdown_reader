import { create } from 'zustand'
import { baseName, classifyReadError, findFileByContent, getFileByPath, ReadFailure } from '@/lib/folder'
import { compareDisk, DiskSnapshot, isNoticeSuppressed, noticeKey } from '@/lib/diskChange'
import {
  clearRootHandle, loadRootHandle, queryRootPermission, requestRootPermission, saveRootHandle,
} from '@/lib/handleStore'

export type ViewMode = 'edit' | 'preview' | 'split'
export type RootPermission = 'granted' | 'prompt' | 'denied' | 'none'

export interface RecentFile {
  name: string
  lastOpened: number
  content: string
  /** 相对已授权文件夹的路径，用来重新读取文件、让图片跟着出来 */
  relPath?: string
  /** 上一次按路径读取失败；缺省视为 false，兼容旧数据 */
  stale?: boolean
}

export type FileNoticeKind = 'updated' | 'conflict' | 'stale' | 'unreadable' | 'cached'
export interface FileNotice {
  kind: FileNoticeKind
  name: string
}

/** 一次读磁盘的结果：拿到 snapshot 就是成功，否则 failure 说明为什么读不到 */
interface DiskRead {
  snapshot?: DiskSnapshot
  failure?: ReadFailure | 'nosource'
}

interface DiskSource {
  fileHandle: FileSystemFileHandle | null
  rootHandle: FileSystemDirectoryHandle | null
  relPath: string | null
}

interface AppState {
  // 文件状态
  fileName: string | null
  content: string
  fileHandle: FileSystemFileHandle | null
  isDirty: boolean

  // 磁盘基线：判断「编辑器里的内容是不是已经过时」只认它
  diskBaseline: string | null
  diskMtime: number | null
  /** 冲突时暂存磁盘新版本，等用户在提示条上点「用磁盘版本覆盖」 */
  pendingDisk: DiskSnapshot | null

  // 资源根目录：只有「打开文件夹」才有，用来解析 md 里的相对图片
  rootHandle: FileSystemDirectoryHandle | null
  rootName: string | null
  relPath: string | null

  // 上次授权的文件夹：记在 IndexedDB 里，下次打开只差一次「允许」
  rootPermission: RootPermission
  savedRootName: string | null

  // 视图状态
  viewMode: ViewMode
  sidebarOpen: boolean
  tocOpen: boolean

  // 最近文件
  recentFiles: RecentFile[]
  /** 当前文档上方的提示条，切换文件即清空，不持久化 */
  fileNotice: FileNotice | null
  /** 已经按过「知道了」的那条提示；定时检查据此不再重复弹，读到磁盘后自动清除 */
  suppressedNotice: string | null

  // 操作
  setContent: (content: string) => void
  setFileName: (name: string | null) => void
  setFileHandle: (handle: FileSystemFileHandle | null) => void
  setDirty: (dirty: boolean) => void
  setViewMode: (mode: ViewMode) => void
  toggleSidebar: () => void
  toggleToc: () => void
  addRecentFile: (name: string, content: string, relPath?: string) => void
  removeRecentFile: (name: string) => void
  markRecentStale: (name: string, stale: boolean) => void
  showNotice: (notice: FileNotice | null) => void
  setFileNotice: (notice: FileNotice | null) => void
  dismissNotice: () => void
  openFile: (name: string, content: string, handle: FileSystemFileHandle | null) => void
  restoreRoot: () => Promise<void>
  grantRoot: () => Promise<void>
  openFolder: (handle: FileSystemDirectoryHandle) => void
  openFromFolder: (handle: FileSystemDirectoryHandle, relPath: string, content: string, mtime?: number) => void
  closeFolder: () => void
  newFile: () => void
  /** 保存成功后把基线挪到刚写下去的内容 */
  markSaved: (text: string, mtime: number | null) => void
  /** 对一次磁盘读取做判定：没过时就静默，过了就刷新或提示 */
  checkDiskChange: (force?: boolean) => Promise<void>
  /** 用磁盘版本覆盖编辑器（冲突时由用户点按钮触发） */
  reloadFromDisk: () => Promise<void>
  /** 保留本地改动，把基线挪到磁盘现状，之后不再反复提示 */
  keepLocalEdits: () => void
  /** 「最近文件」点击入口：有可复读来源就以磁盘为准 */
  openRecentFile: (file: RecentFile) => Promise<void>
}

const MAX_RECENT = 10
/** 聚焦 / 切标签页会连着触发多次，1.5s 内只查一次磁盘 */
const CHECK_MIN_INTERVAL = 1500
let lastDiskCheck = 0

const loadRecentFiles = (): RecentFile[] => {
  try {
    const data = localStorage.getItem('recentFiles')
    return data ? JSON.parse(data) : []
  } catch {
    return []
  }
}

const saveRecentFiles = (files: RecentFile[]) => {
  try {
    localStorage.setItem('recentFiles', JSON.stringify(files.slice(0, MAX_RECENT)))
  } catch { /* ignore */ }
}

/** 从磁盘读一份快照。句柄优先（单文件打开的路径），其次是「已授权文件夹 + 相对路径」。 */
async function readDisk(source: DiskSource): Promise<DiskRead> {
  if (source.fileHandle) {
    try {
      const file = await source.fileHandle.getFile()
      return { snapshot: { text: await file.text(), lastModified: file.lastModified } }
    } catch (error) {
      // 编辑器「原子保存」（写临时文件再改名）会让单文件句柄指向一个已经不存在的 inode，
      // 此后每次读都抛 NotFoundError——文件其实还在。只要这份文件属于已授权文件夹，
      // 就按路径重新找一次，别把「刚被改过」误报成「已失效」。
      if (!(source.rootHandle && source.relPath)) return { failure: classifyReadError(error) }
    }
  }
  if (source.rootHandle && source.relPath) {
    try {
      const file = await getFileByPath(source.rootHandle, source.relPath)
      return { snapshot: { text: await file.text(), lastModified: file.lastModified } }
    } catch (error) {
      return { failure: classifyReadError(error) }
    }
  }
  return { failure: 'nosource' }
}

/** 最近文件里的这一条，是不是当前正在看的那份文档 */
function isCurrentDocument(state: AppState, file: RecentFile): boolean {
  if (!state.fileName) return false
  if (file.relPath) {
    return state.fileName === file.relPath || (!!state.relPath && state.relPath === file.relPath)
  }
  return state.fileName === file.name
}

export const useStore = create<AppState>((set, get) => ({
  fileName: null,
  content: '',
  fileHandle: null,
  isDirty: false,
  diskBaseline: null,
  diskMtime: null,
  pendingDisk: null,
  rootHandle: null,
  rootName: null,
  relPath: null,
  rootPermission: 'none',
  savedRootName: null,
  viewMode: 'split',
  sidebarOpen: true,
  tocOpen: false,
  recentFiles: loadRecentFiles(),
  fileNotice: null,
  suppressedNotice: null,

  setContent: (content) => set({ content, isDirty: true }),
  setFileName: (name) => set({ fileName: name }),
  setFileHandle: (handle) => set({ fileHandle: handle }),
  setDirty: (dirty) => set({ isDirty: dirty }),
  setViewMode: (mode) => set({ viewMode: mode }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  toggleToc: () => set((s) => ({ tocOpen: !s.tocOpen })),

  addRecentFile: (name, content, relPath: string | undefined) => {
    const files = get().recentFiles.filter((f) => f.name !== name)
    files.unshift({ name, lastOpened: Date.now(), content, relPath })
    const updated = files.slice(0, MAX_RECENT)
    saveRecentFiles(updated)
    set({ recentFiles: updated })
  },

  removeRecentFile: (name) => {
    const state = get()
    const target = state.recentFiles.find((f) => f.name === name)
    const updated = state.recentFiles.filter((f) => f.name !== name)
    saveRecentFiles(updated)
    const notice = state.fileNotice
    // 关掉的正好是当前打开的文件（文件夹打开时 fileName 是相对路径），就一并把编辑器清空
    if (target && isCurrentDocument(state, target)) {
      set({
        recentFiles: updated,
        fileName: null,
        content: '',
        fileHandle: null,
        isDirty: false,
        relPath: null,
        diskBaseline: null,
        diskMtime: null,
        pendingDisk: null,
        fileNotice: notice?.name === name ? null : notice,
      })
    } else {
      set({ recentFiles: updated, fileNotice: notice?.name === name ? null : notice })
    }
  },

  markRecentStale: (name, stale) => {
    const updated = get().recentFiles.map((f) => (f.name === name ? { ...f, stale } : f))
    saveRecentFiles(updated)
    set({ recentFiles: updated })
  },

  // 同一条提示反复触发时不要重渲染
  showNotice: (notice) => {
    const current = get().fileNotice
    if (notice && current && current.kind === notice.kind && current.name === notice.name) return
    if (!notice && !current) return
    set({ fileNotice: notice })
  },

  setFileNotice: (notice) => set({ fileNotice: notice }),

  dismissNotice: () => {
    const current = get().fileNotice
    // 记下按掉的是哪条：3s 轮询看到同样的失效/读不到时不要再弹回来
    set({ fileNotice: null, suppressedNotice: current ? noticeKey(current.kind, current.name) : get().suppressedNotice })
  },

  openFile: (name, content, handle) => {
    set({
      fileName: name,
      content,
      fileHandle: handle,
      isDirty: false,
      relPath: null,
      // 内容刚才是从磁盘读出来的，它就是基线
      diskBaseline: content,
      diskMtime: null,
      pendingDisk: null,
      suppressedNotice: null,
      fileNotice: null,
    })
    get().addRecentFile(name, content)
    // 已经授权过文件夹：自动认领同名同内容的文件，图片就不用再选一次目录
    const root = get().rootHandle
    if (root) {
      void findFileByContent(root, name, content)
        .then((relPath) => {
          if (relPath && get().content === content) {
            set({ relPath, fileName: relPath })
            get().addRecentFile(name, content, relPath)
          }
        })
        .catch(() => { /* 认领失败就保持单文件模式 */ })
    }
  },

  restoreRoot: async () => {
    const handle = await loadRootHandle()
    if (!handle) return
    const permission = await queryRootPermission(handle)
    set({ savedRootName: handle.name, rootPermission: permission })
    if (permission === 'granted') {
      set({ rootHandle: handle, rootName: handle.name })
    }
  },

  grantRoot: async () => {
    const handle = (await loadRootHandle()) || get().rootHandle
    if (!handle) return
    const permission = await requestRootPermission(handle)
    set({ rootPermission: permission })
    if (permission === 'granted') {
      set({ rootHandle: handle, rootName: handle.name })
    }
  },

  openFolder: (handle) => {
    set({ rootHandle: handle, rootName: handle.name, rootPermission: 'granted', savedRootName: handle.name })
    void saveRootHandle(handle)
  },

  openFromFolder: (handle, relPath, content, mtime) => {
    set({
      rootHandle: handle,
      rootName: handle.name,
      relPath,
      fileName: relPath,
      content,
      fileHandle: null,
      isDirty: false,
      diskBaseline: content,
      diskMtime: mtime ?? null,
      pendingDisk: null,
      fileNotice: null,
      suppressedNotice: null,
    })
    get().addRecentFile(baseName(relPath), content, relPath)
  },

  closeFolder: () => {
    set({ rootHandle: null, rootName: null, relPath: null, rootPermission: 'none', savedRootName: null })
    void clearRootHandle()
  },

  newFile: () => {
    set({
      fileName: null,
      content: '',
      fileHandle: null,
      isDirty: false,
      relPath: null,
      diskBaseline: null,
      diskMtime: null,
      pendingDisk: null,
      fileNotice: null,
      suppressedNotice: null,
    })
  },

  markSaved: (text, mtime) => {
    set({
      content: text,
      isDirty: false,
      diskBaseline: text,
      diskMtime: mtime,
      pendingDisk: null,
      fileNotice: null,
    })
  },

  checkDiskChange: async (force = false) => {
    const before = get()
    if (!before.fileName) return
    const now = Date.now()
    if (!force && now - lastDiskCheck < CHECK_MIN_INTERVAL) return
    lastDiskCheck = now

    const read = await readDisk(before)
    const state = get()
    // 读的这段时间里换过文件、保存过或重新对齐过，这次结果不算数
    if (state.fileName !== before.fileName || state.diskBaseline !== before.diskBaseline) return

    if (!read.snapshot) {
      const name = baseName(state.fileName || '')
      // 用户已经按掉过同一条（同原因 + 同文件），定时检查不要每 3s 把它弹回来
      const quiet = (kind: FileNoticeKind) => isNoticeSuppressed(state.suppressedNotice, kind, name)
      if (read.failure === 'stale') {
        state.markRecentStale(name, true)
        if (!quiet('stale')) state.showNotice({ kind: 'stale', name })
      } else if (read.failure === 'unreadable') {
        // 读不到磁盘就没法判断新鲜度，也要说出来，不能装作是最新的
        if (!quiet('unreadable')) state.showNotice({ kind: 'unreadable', name })
      }
      return
    }
    // 又能读到磁盘了：之前按掉的那条失效提示作废，下次真失效要能重新提示
    if (state.suppressedNotice) set({ suppressedNotice: null })

    const verdict = compareDisk({
      baseline: state.diskBaseline,
      editor: state.content,
      dirty: state.isDirty,
      disk: read.snapshot.text,
    })

    if (verdict === 'none') return

    const name = baseName(state.fileName || '')
    if (verdict === 'conflict') {
      set({ pendingDisk: read.snapshot })
      state.showNotice({ kind: 'conflict', name })
      return
    }

    // 没有本地改动：直接跟磁盘对齐，再告诉用户刷新过了
    set({
      content: read.snapshot.text,
      isDirty: false,
      diskBaseline: read.snapshot.text,
      diskMtime: read.snapshot.lastModified,
      pendingDisk: null,
    })
    state.addRecentFile(name, read.snapshot.text, state.relPath ?? undefined)
    state.markRecentStale(name, false)
    state.showNotice({ kind: 'updated', name })
  },

  reloadFromDisk: async () => {
    const state = get()
    if (!state.fileName) return
    const read: DiskRead = state.pendingDisk
      ? { snapshot: state.pendingDisk }
      : await readDisk(state)
    if (!read.snapshot) return

    const name = baseName(state.fileName)
    set({
      content: read.snapshot.text,
      isDirty: false,
      diskBaseline: read.snapshot.text,
      diskMtime: read.snapshot.lastModified,
      pendingDisk: null,
    })
    state.addRecentFile(name, read.snapshot.text, state.relPath ?? undefined)
    state.markRecentStale(name, false)
    // 换成磁盘版本，本地改动已被覆盖：提示内容和自动刷新时一致
    state.showNotice({ kind: 'updated', name })
  },

  keepLocalEdits: () => {
    const state = get()
    const pending = state.pendingDisk
    if (!pending) {
      set({ fileNotice: null })
      return
    }
    // 基线挪到磁盘现状：本地改动仍算未保存，但不会每次聚焦都弹冲突
    set({
      diskBaseline: pending.text,
      diskMtime: pending.lastModified,
      pendingDisk: null,
      isDirty: state.content !== pending.text,
    })
    state.showNotice(null)
  },

  openRecentFile: async (file) => {
    const state = get()
    const same = isCurrentDocument(state, file)
    // 句柄只在「点的就是当前这份」时可信：别的文件没有句柄可用
    const source: DiskSource = {
      fileHandle: same ? state.fileHandle : null,
      rootHandle: state.rootHandle,
      relPath: file.relPath ?? (same ? state.relPath : null),
    }
    const canRead = !!source.fileHandle || !!(source.rootHandle && source.relPath)
    const read: DiskRead = canRead ? await readDisk(source) : { failure: 'nosource' }

    if (!read.snapshot) {
      // 同一份文件、本地还有未保存改动：别拿缓存盖掉它，只报失效
      if (same && state.isDirty && read.failure === 'stale') {
        state.markRecentStale(file.name, true)
        state.showNotice({ kind: 'stale', name: file.name })
        return
      }
      // 读不到磁盘：先把缓存内容给出来，再明确告诉用户这不是磁盘上的
      state.openFile(file.name, file.content, same ? state.fileHandle : null)
      if (read.failure === 'stale') {
        state.markRecentStale(file.name, true)
        state.showNotice({ kind: 'stale', name: file.name })
      } else if (read.failure === 'unreadable') {
        state.showNotice({ kind: 'unreadable', name: file.name })
      } else {
        state.showNotice({ kind: 'cached', name: file.name })
      }
      return
    }

    const snapshot = read.snapshot

    if (same) {
      // 同一份文件再点一次：以磁盘为准，有本地改动就先问
      const verdict = compareDisk({
        baseline: state.diskBaseline,
        editor: state.content,
        dirty: state.isDirty,
        disk: snapshot.text,
      })
      if (verdict === 'conflict') {
        set({ pendingDisk: snapshot })
        state.showNotice({ kind: 'conflict', name: file.name })
        return
      }
      set({
        content: snapshot.text,
        isDirty: false,
        diskBaseline: snapshot.text,
        diskMtime: snapshot.lastModified,
        pendingDisk: null,
      })
      state.addRecentFile(file.name, snapshot.text, file.relPath)
      state.showNotice(verdict === 'updated' ? { kind: 'updated', name: file.name } : null)
      return
    }

    if (file.relPath && state.rootHandle) {
      state.openFromFolder(state.rootHandle, file.relPath, snapshot.text, snapshot.lastModified)
      state.markRecentStale(file.name, false)
      return
    }

    // 单文件：手上有句柄就用句柄（这份文件还能继续被监视）
    state.openFile(file.name, snapshot.text, source.fileHandle)
    set({ diskMtime: snapshot.lastModified })
  },
}))
