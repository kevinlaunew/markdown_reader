import { useCallback, useEffect, useRef, useState } from 'react'
import {
  FilePlus, FolderOpen, FolderTree, Save, Download, KeyRound,
  PanelLeft, Columns2, Eye, List, BookOpen, FileCode, FileText,
} from 'lucide-react'
import { useStore, ViewMode } from '@/store/useStore'
import { exportDocument, type ExportFormat } from '@/lib/exportDocument'

const viewModes: { mode: ViewMode; icon: typeof Columns2; label: string }[] = [
  { mode: 'edit', icon: BookOpen, label: '编辑' },
  { mode: 'split', icon: Columns2, label: '分屏' },
  { mode: 'preview', icon: Eye, label: '预览' },
]

export default function Toolbar() {
  const { viewMode, setViewMode, sidebarOpen, toggleSidebar, tocOpen, toggleToc } = useStore()
  const { fileName, content, fileHandle, isDirty, setFileName, setFileHandle, openFile, newFile, openFolder } = useStore()
  const { rootPermission, savedRootName, rootHandle, grantRoot } = useStore()

  const handleOpen = useCallback(async () => {
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [{
          description: 'Markdown 文件',
          accept: { 'text/markdown': ['.md', '.markdown', '.mdx'] },
        }],
        multiple: false,
      })
      const file = await handle.getFile()
      const text = await file.text()
      openFile(file.name, text, handle)
    } catch { /* cancelled */ }
  }, [openFile])

  const handleOpenFolder = useCallback(async () => {
    try {
      const handle = await window.showDirectoryPicker({ id: 'markdown-reader-folder', mode: 'read' })
      openFolder(handle)
    } catch { /* cancelled */ }
  }, [openFolder])

  const handleSave = useCallback(async () => {
    try {
      let handle = fileHandle
      if (!handle) {
        handle = await window.showSaveFilePicker({
          suggestedName: fileName || 'untitled.md',
          types: [{
            description: 'Markdown 文件',
            accept: { 'text/markdown': ['.md'] },
          }],
        })
        setFileHandle(handle)
        setFileName(handle.name)
      }
      const writable = await handle.createWritable()
      await writable.write(content)
      await writable.close()
      // 刚写下去的就是磁盘基线，之后判断「是否过时」以它为准
      const saved = await handle.getFile()
      useStore.getState().markSaved(content, saved.lastModified)
    } catch { /* cancelled */ }
  }, [fileHandle, fileName, content, setFileHandle, setFileName])

  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [exporting, setExporting] = useState<ExportFormat | null>(null)
  const exportRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!exportMenuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [exportMenuOpen])

  const handleExport = useCallback(async (format: ExportFormat) => {
    setExportMenuOpen(false)
    if (exporting) return
    setExporting(format)
    try {
      await exportDocument(format, {
        fileName,
        content,
        viewMode,
        switchToPreview: () => setViewMode('preview'),
      })
    } catch (err) {
      console.error('导出失败', err)
      window.alert(`导出失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setExporting(null)
    }
  }, [exporting, fileName, content, viewMode, setViewMode])

  const handleNew = useCallback(() => {
    if (isDirty && !confirm('当前文件未保存，是否新建？')) return
    newFile()
  }, [isDirty, newFile])

  return (
    <div className="h-11 bg-[#181825] border-b border-[#313244] flex items-center px-3 gap-1 shrink-0">
      {/* 左侧：侧栏切换 + 文件操作 */}
      <button onClick={toggleSidebar} className={`toolbar-btn ${sidebarOpen ? 'active' : ''}`} title="侧栏">
        <PanelLeft size={18} />
      </button>

      <div className="w-px h-5 bg-[#313244] mx-1" />

      <button onClick={handleNew} className="toolbar-btn" title="新建文件">
        <FilePlus size={18} />
      </button>
      <button onClick={handleOpen} className="toolbar-btn" title="打开文件">
        <FolderOpen size={18} />
      </button>
      <button onClick={handleOpenFolder} className="toolbar-btn" title="打开文件夹（md 里的相对图片要这样才能显示）">
        <FolderTree size={18} />
      </button>
      {/* 上次授权过文件夹、这次还差一下允许：只放一个图标，不显示目录名 */}
      {rootPermission === 'prompt' && savedRootName && !rootHandle && (
        <button
          onClick={() => void grantRoot()}
          className="toolbar-btn relative text-[#f9e2af]"
          title="恢复上次的文件夹授权（读图片用），点一下即可"
        >
          <KeyRound size={18} />
          <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[#f9e2af]" />
        </button>
      )}
      <button onClick={handleSave} className="toolbar-btn" title="保存文件">
        <Save size={18} />
        {isDirty && <span className="ml-1 w-1.5 h-1.5 rounded-full bg-[#f38ba8]" />}
      </button>
      <div className="relative" ref={exportRef}>
        <button
          onClick={() => setExportMenuOpen((open) => !open)}
          className={`toolbar-btn ${exportMenuOpen ? 'active' : ''}`}
          title="导出"
          aria-haspopup="menu"
          aria-expanded={exportMenuOpen}
        >
          <Download size={18} />
        </button>
        {exportMenuOpen && (
          <div
            role="menu"
            className="absolute left-0 top-full mt-1 z-50 w-36 rounded-md border border-[#313244] bg-[#181825] py-1 shadow-lg"
          >
            <button
              type="button"
              role="menuitem"
              disabled={exporting !== null}
              onClick={() => void handleExport('html')}
              className="flex items-center gap-2 w-full px-3 py-1.5 text-left text-xs text-[#cdd6f4] hover:bg-[#313244] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <FileCode size={14} />
              {exporting === 'html' ? '导出中…' : '导出 HTML'}
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={exporting !== null}
              onClick={() => void handleExport('pdf')}
              className="flex items-center gap-2 w-full px-3 py-1.5 text-left text-xs text-[#cdd6f4] hover:bg-[#313244] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <FileText size={14} />
              {exporting === 'pdf' ? '导出中…' : '导出 PDF'}
            </button>
          </div>
        )}
      </div>

      {/* 中间：文件名 */}
      <div className="flex-1 text-center text-sm text-[#cdd6f4] truncate px-4">
        {fileName ? (
          <span>{fileName}{isDirty ? ' ·' : ''}</span>
        ) : (
          <span className="text-[#6c7086]">未打开文件</span>
        )}
      </div>

      {/* 右侧：视图模式 + 目录 */}
      <div className="flex items-center gap-0.5 bg-[#11111b] rounded-lg p-0.5">
        {viewModes.map(({ mode, icon: Icon, label }) => (
          <button
            key={mode}
            onClick={() => setViewMode(mode)}
            className={`view-mode-btn ${viewMode === mode ? 'active' : ''}`}
            title={label}
          >
            <Icon size={16} />
          </button>
        ))}
      </div>

      <div className="w-px h-5 bg-[#313244] mx-1" />

      <button onClick={toggleToc} className={`toolbar-btn ${tocOpen ? 'active' : ''}`} title="目录导航">
        <List size={18} />
      </button>
    </div>
  )
}
