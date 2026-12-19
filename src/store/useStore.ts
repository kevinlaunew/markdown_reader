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
  /** relPath 是在哪个目录句柄下认出来的：只有与 rootHandle 是同一个句柄才按路径读盘 */
  relPathRoot: FileSystemDirectoryHandle | null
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
  /** relPath 的归属目录：换授权文件夹后旧路径立即失效，不按新根读旧路径 */
  relPathRoot: FileSystemDirectoryHandle | null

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
const RECENT_SCHEMA_KEY = 'recentFilesSchema'
const RECENT_SCHEMA_VERSION = '2'
let lastDiskCheck = 0
/** 文档身份 / 来源每变一次就 +1：所有 await 后再落地的异步结果靠它判断「还是不是同一份文档」 */
let docSeq = 0

function bumpDocSeq(): number {
  docSeq += 1
  return docSeq
}

const loadRecentFiles = (): RecentFile[] => {
  try {
    const data = localStorage.getItem('recentFiles')
    const files: RecentFile[] = data ? JSON.parse(data) : []
    if (!Array.isArray(files)) return []
    // v2 一次性迁移：旧版本可能把别处的同名文件认错成 relPath（如 README.md）；
    // 无法验证来源的路径一律剥掉，只保留可重建的缓存内容，重新打开一次即恢复路径身份。
    if (localStorage.getItem(RECENT_SCHEMA_KEY) === RECENT_SCHEMA_VERSION) return files
    const cleaned: RecentFile[] = files.map((f) => ({ name: f.name, lastOpened: f.lastOpened, content: f.content }))
    try {
      localStorage.setItem('recentFiles', JSON.stringify(cleaned.slice(0, MAX_RECENT)))
      localStorage.setItem(RECENT_SCHEMA_KEY, RECENT_SCHEMA_VERSION)
    } catch { /* marker 写不了也无妨：内存里已经按清洗后的用 */ }
    return cleaned
  } catch {
    return []
  }
}

const saveRecentFiles = (files: RecentFile[]) => {
  try {
    localStorage.setItem('recentFiles', JSON.stringify(files.slice(0, MAX_RECENT)))
  } catch { /* ignore */ }
}

/** relPath 只有在本轮授权根下认出来时才可信；换过根就当没有路径来源 */
function hasBoundRelPath(source: Pick<DiskSource, 'rootHandle' | 'relPath' | 'relPathRoot'>): boolean {
  return !!(source.rootHandle && source.relPath && source.relPathRoot === source.rootHandle)
}

/** 从磁盘读一份快照。句柄优先（单文件打开的路径），其次是「已授权文件夹 + 相对路径」。 */
async function readDisk(source: DiskSource): Promise<DiskRead> {
  if (source.fileHandle) {
    try {
      const file = await source.fileHandle.getFile()
      return { snapshot: { text: await file.text(), lastModified: file.lastModified } }
    } catch (error) {
      // 编辑器「原子保存」（写临时文件再改名）会让单文件句柄指向一个已经不存在的 inode，
      // 此后每次读都抛 NotFoundError——文件其实还在。只要这份文件属于已授权文件夹
      // 且 relPath 归属这个根，就按路径重新找一次，别把「刚被改过」误报成「已失效」。
      if (!hasBoundRelPath(source)) return { failure: classifyReadError(error) }
    }
  }
  if (hasBoundRelPath(source) && source.rootHandle && source.relPath) {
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

/** 当前文档的 relPath 是否仍归属当前授权根；不属于就当没有路径来源 */
function activeRelPath(state: AppState): string | undefined {
  return state.relPath && state.relPathRoot === state.rootHandle ? state.relPath : undefined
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
  relPathRoot: null,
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
      bumpDocSeq()
      set({
        recentFiles: updated,
        fileName: null,
        content: '',
        fileHandle: null,
        isDirty: false,
        relPath: null,
        relPathRoot: null,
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
    bumpDocSeq()
    set({
      fileName: name,
      content,
      fileHandle: handle,
      isDirty: false,
      relPath: null,
      relPathRoot: null,
      // 内容刚才是从磁盘读出来的，它就是基线
      diskBaseline: content,
      diskMtime: null,
      pendingDisk: null,
      suppressedNotice: null,
      fileNotice: null,
    })
    get().addRecentFile(name, content)
    // 已经授权过文件夹：自动认领同名同内容（且唯一）的文件，图片就不用再选一次目录
    const root = get().rootHandle
    if (root) {
      const seq = docSeq
      void findFileByContent(root, name, content)
        .then((relPath) => {
          const now = get()
          // 扫描是异步的：期间切过/关过文档、换过授权根或改过内容，结果都不算数
          if (!relPath || docSeq !== seq || now.content !== content || now.rootHandle !== root) return
          set({ relPath, relPathRoot: root, fileName: relPath })
          get().addRecentFile(name, content, relPath)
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
    const seq = bumpDocSeq()
    const current = get()
    const subjectName = current.fileName
    const subjectBase = subjectName ? baseName(subjectName) : null
    const subjectContent = current.content
    // 换授权根：当前文档的 relPath 是相对旧根认出来的，绝不按新根去读旧路径，降级为无路径来源
    set({
      rootHandle: handle,
      rootName: handle.name,
      rootPermission: 'granted',
      savedRootName: handle.name,
      relPath: null,
      relPathRoot: null,
    })
    void saveRootHandle(handle)
    if (!subjectName || !subjectBase) return
    // 新授权目录里恰好有当前这份文档（同名 + 内容一致且唯一）时自动认领，恢复按路径读盘
    void findFileByContent(handle, subjectBase, subjectContent)
      .then((relPath) => {
        if (!relPath) return
        const now = get()
        if (docSeq !== seq || now.rootHandle !== handle || now.fileName !== subjectName || now.content !== subjectContent) return
        set({ relPath, relPathRoot: handle, fileName: relPath })
        get().addRecentFile(baseName(relPath), subjectContent, relPath)
        void get().checkDiskChange(true)
      })
      .catch(() => { /* 认领失败就保持无路径来源 */ })
  },

  openFromFolder: (handle, relPath, content, mtime) => {
    bumpDocSeq()
    set({
      rootHandle: handle,
      rootName: handle.name,
      relPath,
      relPathRoot: handle,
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
    bumpDocSeq()
    set({
      rootHandle: null,
      rootName: null,
      relPath: null,
      relPathRoot: null,
      rootPermission: 'none',
      savedRootName: null,
    })
    void clearRootHandle()
  },

  newFile: () => {
    bumpDocSeq()
    set({
      fileName: null,
      content: '',
      fileHandle: null,
      isDirty: false,
      relPath: null,
      relPathRoot: null,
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
    const seq = docSeq

    const read = await readDisk(before)
    // 读的这段时间里换过文件 / 关过文件 / 换过授权根：旧结果直接丢弃
    if (docSeq !== seq) return
    const state = get()
    // 保存过或重新对齐过，这次结果同样不算数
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

    if (verdict === 'none') {
      if (get().fileNotice?.kind === 'cached') set({ fileNotice: null })
      return
    }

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
    state.addRecentFile(name, read.snapshot.text, activeRelPath(state))
    state.markRecentStale(name, false)
    state.showNotice({ kind: 'updated', name })
  },

  reloadFromDisk: async () => {
    const before = get()
    if (!before.fileName) return
    const seq = docSeq
    const read: DiskRead = before.pendingDisk
      ? { snapshot: before.pendingDisk }
      : await readDisk(before)
    if (docSeq !== seq) return
    if (!read.snapshot) return
    const state = get()
    if (state.fileName !== before.fileName || state.diskBaseline !== before.diskBaseline) return

    const name = baseName(state.fileName)
    set({
      content: read.snapshot.text,
      isDirty: false,
      diskBaseline: read.snapshot.text,
      diskMtime: read.snapshot.lastModified,
      pendingDisk: null,
    })
    state.addRecentFile(name, read.snapshot.text, activeRelPath(state))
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
    const state0 = get()
    const seq = bumpDocSeq() // 每次点最近文件都算一次新的打开请求，之前挂起的异步结果一律作废
    const same = isCurrentDocument(state0, file)
    // 句柄只在「点的就是当前这份」时可信：别的文件没有句柄可用
    const fileRelPath = file.relPath ?? (same ? state0.relPath : null)
    const source: DiskSource = {
      fileHandle: same ? state0.fileHandle : null,
      rootHandle: state0.rootHandle,
      relPath: fileRelPath,
      // 最近文件里的 relPath 沿用「相对当前授权根」的既有语义；当前文档自带的 relPath 看它自己的归属
      relPathRoot: file.relPath ? state0.rootHandle : (same ? state0.relPathRoot : null),
    }
    const canRead = !!source.fileHandle || !!(source.rootHandle && source.relPath && source.relPathRoot === source.rootHandle)
    const read: DiskRead = canRead ? await readDisk(source) : { failure: 'nosource' }
    // 读盘期间又点了别的文件 / 切了文档：以更新的那一次为准
    if (docSeq !== seq) return
    const state = get()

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
