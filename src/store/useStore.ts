import { create } from 'zustand'

export type ViewMode = 'edit' | 'preview' | 'split'

export interface RecentFile {
  name: string
  lastOpened: number
  content: string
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

  // 视图状态
  viewMode: ViewMode
  sidebarOpen: boolean
  tocOpen: boolean

  // 最近文件
  recentFiles: RecentFile[]

  // 操作
  setContent: (content: string) => void
  setFileName: (name: string | null) => void
  setFileHandle: (handle: FileSystemFileHandle | null) => void
  setDirty: (dirty: boolean) => void
  setViewMode: (mode: ViewMode) => void
  toggleSidebar: () => void
  toggleToc: () => void
  addRecentFile: (name: string, content: string) => void
  removeRecentFile: (name: string) => void
  openFile: (name: string, content: string, handle: FileSystemFileHandle | null) => void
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
  viewMode: 'split',
  sidebarOpen: true,
  tocOpen: false,
  recentFiles: loadRecentFiles(),

  setContent: (content) => set({ content, isDirty: true }),
  setFileName: (name) => set({ fileName: name }),
  setFileHandle: (handle) => set({ fileHandle: handle }),
  setDirty: (dirty) => set({ isDirty: dirty }),
  setViewMode: (mode) => set({ viewMode: mode }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  toggleToc: () => set((s) => ({ tocOpen: !s.tocOpen })),

  addRecentFile: (name, content) => {
    const files = get().recentFiles.filter((f) => f.name !== name)
    files.unshift({ name, lastOpened: Date.now(), content })
    const updated = files.slice(0, MAX_RECENT)
    saveRecentFiles(updated)
    set({ recentFiles: updated })
  },

  removeRecentFile: (name) => {
    const updated = get().recentFiles.filter((f) => f.name !== name)
    saveRecentFiles(updated)
    // 关掉的正好是当前打开的文件，就一并把编辑器清空
    if (get().fileName === name) {
      set({
        recentFiles: updated,
        fileName: null,
        content: '',
        fileHandle: null,
        isDirty: false,
        relPath: null,
      })
    } else {
      set({ recentFiles: updated })
    }
  },

  openFile: (name, content, handle) => {
    set({
      fileName: name,
      content,
      fileHandle: handle,
      isDirty: false,
      relPath: null,
    })
    get().addRecentFile(name, content)
  },

  openFolder: (handle) => set({ rootHandle: handle, rootName: handle.name }),

  openFromFolder: (handle, relPath, content) => {
    set({
      rootHandle: handle,
      rootName: handle.name,
      relPath,
      fileName: relPath,
      content,
      fileHandle: null,
      isDirty: false,
    })
    get().addRecentFile(relPath, content)
  },

  closeFolder: () => set({ rootHandle: null, rootName: null, relPath: null }),

  newFile: () => {
    set({
      fileName: null,
      content: '',
      fileHandle: null,
      isDirty: false,
      relPath: null,
    })
  },
}))
