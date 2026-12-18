import { create } from 'zustand'
import { findFileByContent } from '@/lib/folder'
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

export type FileNoticeKind = 'stale' | 'unreadable'
export interface FileNotice {
  kind: FileNoticeKind
  name: string
}

interface AppState {
  // 文件状态
  fileName: string | null
  content: string
  fileHandle: FileSystemFileHandle | null
  isDirty: boolean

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
  setFileNotice: (notice: FileNotice | null) => void
  openFile: (name: string, content: string, handle: FileSystemFileHandle | null) => void
  restoreRoot: () => Promise<void>
  grantRoot: () => Promise<void>
  openFolder: (handle: FileSystemDirectoryHandle) => void
  openFromFolder: (handle: FileSystemDirectoryHandle, relPath: string, content: string) => void
  closeFolder: () => void
  newFile: () => void
}

const MAX_RECENT = 10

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

export const useStore = create<AppState>((set, get) => ({
  fileName: null,
  content: '',
  fileHandle: null,
  isDirty: false,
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
    const updated = get().recentFiles.filter((f) => f.name !== name)
    saveRecentFiles(updated)
    const notice = get().fileNotice
    // 关掉的正好是当前打开的文件，就一并把编辑器清空
    if (get().fileName === name) {
      set({
        recentFiles: updated,
        fileName: null,
        content: '',
        fileHandle: null,
        isDirty: false,
        relPath: null,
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

  setFileNotice: (notice) => set({ fileNotice: notice }),

  openFile: (name, content, handle) => {
    set({
      fileName: name,
      content,
      fileHandle: handle,
      isDirty: false,
      relPath: null,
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

  openFromFolder: (handle, relPath, content) => {
    set({
      rootHandle: handle,
      rootName: handle.name,
      relPath,
      fileName: relPath,
      content,
      fileHandle: null,
      isDirty: false,
      fileNotice: null,
    })
    get().addRecentFile(relPath.split('/').pop() || relPath, content, relPath)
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
      fileNotice: null,
    })
  },
}))
