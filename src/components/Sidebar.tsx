import { useCallback, useEffect, useState } from 'react'
import {
  FileText, Clock, PanelLeftClose, FolderTree, RefreshCw, X, Loader2,
} from 'lucide-react'
import { useStore, RecentFile } from '@/store/useStore'
import { listMarkdownFiles, readFileByPath, indentLevel, type FolderDoc } from '@/lib/folder'

export default function Sidebar() {
  const {
    sidebarOpen, toggleSidebar, recentFiles, openFile, fileName, removeRecentFile,
    rootHandle, rootName, relPath, openFromFolder, closeFolder, setFileHandle,
    rootPermission, savedRootName, grantRoot,
  } = useStore()

  const [folderDocs, setFolderDocs] = useState<FolderDoc[]>([])
  const [listLoading, setListLoading] = useState(false)
  const [listError, setListError] = useState('')

  const refreshFolder = useCallback(async () => {
    if (!rootHandle) {
      setFolderDocs([])
      return
    }
    setListLoading(true)
    setListError('')
    try {
      setFolderDocs(await listMarkdownFiles(rootHandle))
    } catch (error) {
      setListError(error instanceof Error ? error.message : String(error))
    } finally {
      setListLoading(false)
    }
  }, [rootHandle])

  useEffect(() => {
    refreshFolder()
  }, [refreshFolder])

  const handleOpenRecent = async (file: RecentFile) => {
    // 记住过路径就直接按路径重读，图片跟着出来；读不到再退回缓存内容
    if (file.relPath && rootHandle) {
      try {
        const text = await readFileByPath(rootHandle, file.relPath)
        openFromFolder(rootHandle, file.relPath, text)
        return
      } catch { /* 文件被移动或删掉 */ }
    }
    openFile(file.name, file.content, null)
  }

  const handleGrantRoot = async () => {
    await grantRoot()
  }

  const handleCloseRecent = (file: RecentFile) => {
    const { fileName: current, isDirty: dirty } = useStore.getState()
    if (current === file.name && dirty && !confirm('当前文件未保存，关闭后修改会丢失，确定关闭？')) {
      return
    }
    removeRecentFile(file.name)
  }

  const handleOpenDoc = async (doc: FolderDoc) => {
    if (!rootHandle) return
    const text = await (await doc.handle.getFile()).text()
    openFromFolder(rootHandle, doc.path, text)
    setFileHandle(doc.handle)
  }

  const formatTime = (ts: number) => {
    const d = new Date(ts)
    const now = new Date()
    const diffMs = now.getTime() - d.getTime()
    const diffMin = Math.floor(diffMs / 60000)
    if (diffMin < 1) return '刚刚'
    if (diffMin < 60) return `${diffMin}分钟前`
    const diffHr = Math.floor(diffMin / 60)
    if (diffHr < 24) return `${diffHr}小时前`
    return d.toLocaleDateString('zh-CN')
  }

  return (
    <div className={`sidebar ${sidebarOpen ? 'open' : 'closed'}`}>
      <div className="sidebar-header">
        {/* 文件夹名放在标题栏当上下文，不再作为列表里的一条 */}
        {rootName ? (
          <div className="flex flex-1 min-w-0 items-center gap-1 mr-1">
            <FolderTree size={13} className="shrink-0 text-[#f9e2af]" />
            <span className="flex-1 min-w-0 truncate text-[11px] text-[#a6adc8]" title={rootName}>
              {rootName}
            </span>
            <button className="sidebar-icon-btn" onClick={refreshFolder} title="重新扫描">
              <RefreshCw size={12} className={listLoading ? 'animate-spin' : ''} />
            </button>
            <button className="sidebar-icon-btn" onClick={closeFolder} title="关闭文件夹">
              <X size={12} />
            </button>
          </div>
        ) : (
          <span className="text-xs font-semibold text-[#6c7086] uppercase tracking-wider">
            最近文件
          </span>
        )}
        <button onClick={toggleSidebar} className="sidebar-icon-btn" title="关闭侧栏">
          <PanelLeftClose size={16} />
        </button>
      </div>

      <div className="sidebar-content">
        {rootPermission === 'prompt' && savedRootName && !rootHandle && (
          <div className="folder-bar mb-2">
            <FolderTree size={13} className="shrink-0 text-[#f9e2af]" />
            <span className="flex-1 min-w-0 truncate text-[11px] text-[#a6adc8]" title={savedRootName}>
              上次的文件夹：{savedRootName}
            </span>
            <button className="sidebar-grant-btn" onClick={handleGrantRoot} title="点击允许读取这个文件夹">
              允许访问
            </button>
          </div>
        )}

        {rootName && (
          <>
            {listError && <div className="px-2 py-1 text-[10px] text-[#f38ba8]">{listError}</div>}

            {!listError && listLoading && folderDocs.length === 0 && (
              <div className="flex items-center gap-1 px-2 py-2 text-[11px] text-[#6c7086]">
                <Loader2 size={12} className="animate-spin" />
                正在扫描…
              </div>
            )}

            {!listError && !listLoading && folderDocs.length === 0 && (
              <div className="px-2 py-2 text-[11px] text-[#6c7086]">这个文件夹下没有 .md 文件</div>
            )}

            {folderDocs.map((doc) => {
              const active = doc.path === relPath
              return (
                <button
                  key={doc.path}
                  onClick={() => handleOpenDoc(doc)}
                  className={`sidebar-file-item ${active ? 'active' : ''}`}
                  style={{ paddingLeft: 8 + indentLevel(doc.path) * 12 }}
                  title={doc.path}
                >
                  <FileText size={13} className="shrink-0 text-[#89b4fa]" />
                  <span className="truncate text-[12px] text-[#cdd6f4]">{doc.name}</span>
                </button>
              )
            })}
            {folderDocs.length > 0 && <div className="my-2 border-t border-[#313244]" />}
          </>
        )}

        {rootName && (
          <div className="px-2 pb-1 pt-1 text-[10px] uppercase tracking-wider text-[#585b70]">
            最近文件
          </div>
        )}

        {recentFiles.length === 0 ? (
          <div className="text-center text-[#6c7086] text-xs py-6">暂无最近文件</div>
        ) : (
          recentFiles.map((file) => {
            const active = fileName === file.name
            return (
              <div
                key={file.name + file.lastOpened}
                className={`sidebar-file-item group pr-1 ${active ? 'active' : ''}`}
              >
                <button
                  onClick={() => handleOpenRecent(file)}
                  className="flex flex-1 min-w-0 items-center gap-2 text-left"
                  title={file.name}
                >
                  <FileText size={14} className="shrink-0 text-[#a6e3a1]" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-[#cdd6f4] truncate">{file.name}</div>
                    <div className="flex items-center gap-1 text-[10px] text-[#6c7086]">
                      <Clock size={10} />
                      {formatTime(file.lastOpened)}
                    </div>
                  </div>
                </button>
                <button
                  onClick={() => handleCloseRecent(file)}
                  className="sidebar-close-btn"
                  title="关闭文件（从最近文件中移除）"
                  aria-label={`关闭 ${file.name}`}
                >
                  <X size={13} />
                </button>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
