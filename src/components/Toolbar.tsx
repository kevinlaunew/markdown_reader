import { useCallback } from 'react'
import {
  FilePlus, FolderOpen, FolderTree, Save, Download, KeyRound,
  PanelLeft, Columns2, Eye, List, BookOpen,
} from 'lucide-react'
import { useStore, ViewMode } from '@/store/useStore'

const viewModes: { mode: ViewMode; icon: typeof Columns2; label: string }[] = [
  { mode: 'edit', icon: BookOpen, label: '编辑' },
  { mode: 'split', icon: Columns2, label: '分屏' },
  { mode: 'preview', icon: Eye, label: '预览' },
]

export default function Toolbar() {
  const { viewMode, setViewMode, sidebarOpen, toggleSidebar, tocOpen, toggleToc } = useStore()
  const { fileName, content, fileHandle, isDirty, setFileName, setFileHandle, setDirty, openFile, newFile, openFolder } = useStore()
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
      setDirty(false)
    } catch { /* cancelled */ }
  }, [fileHandle, fileName, content, setFileHandle, setFileName, setDirty])

  const handleExportHtml = useCallback(() => {
    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="UTF-8"><title>${fileName || 'document'}</title>
<style>body{font-family:system-ui;max-width:800px;margin:2em auto;padding:0 1em;line-height:1.6}
table{border-collapse:collapse;width:100%;margin:1em 0}th,td{border:1px solid #ddd;padding:8px 12px;text-align:left}
th{background:#f5f5f5;font-weight:600}tr:nth-child(even){background:#fafafa}code{background:#f0f0f0;padding:2px 6px;border-radius:3px}
pre{background:#1e1e2e;color:#cdd6f4;padding:1em;border-radius:8px;overflow-x:auto}pre code{background:none;padding:0}
blockquote{border-left:4px solid #a6e3a1;margin:1em 0;padding:0.5em 1em;color:#666}</style>
</head><body>${document.getElementById('preview-content')?.innerHTML || ''}</body></html>`
    const blob = new Blob([html], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = (fileName || 'document').replace(/\.md$/, '') + '.html'
    a.click()
    URL.revokeObjectURL(url)
  }, [fileName])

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
      <button onClick={handleExportHtml} className="toolbar-btn" title="导出 HTML">
        <Download size={18} />
      </button>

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
