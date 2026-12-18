import { useCallback, useEffect, useState } from 'react'
import { useStore } from '@/store/useStore'
import Toolbar from '@/components/Toolbar'
import FileNotice from '@/components/FileNotice'
import Sidebar from '@/components/Sidebar'
import Editor from '@/components/Editor'
import Preview, { TocItem } from '@/components/Preview'
import TocNav from '@/components/TocNav'

export default function Home() {
  const { viewMode, openFile, restoreRoot } = useStore()
  const [tocItems, setTocItems] = useState<TocItem[]>([])

  // 上次授权过的文件夹：权限还在就直接用，只差一次「允许」就给出按钮
  useEffect(() => {
    void restoreRoot()
  }, [restoreRoot])

  // 回到这个页面就把当前文件跟磁盘对一次：切走再切回来、从别处改完文件，
  // 都会在这里被发现（没有本地改动就自动刷新，有改动就出冲突提示）。
  useEffect(() => {
    const check = () => { void useStore.getState().checkDiskChange() }
    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const handleTocUpdate = useCallback((items: TocItem[]) => {
    setTocItems(items)
  }, [])

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault()
    const files = Array.from(e.dataTransfer.files)
    const mdFile = files.find((f) => f.name.endsWith('.md') || f.name.endsWith('.markdown'))
    if (mdFile) {
      const text = await mdFile.text()
      openFile(mdFile.name, text, null)
    }
  }, [openFile])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
  }, [])

  return (
    <div
      className="h-screen w-screen flex flex-col bg-[#1e1e2e] text-[#cdd6f4] overflow-hidden"
      onDrop={handleDrop}
      onDragOver={handleDragOver}
    >
      <Toolbar />
      <FileNotice />

      <div className="flex-1 flex overflow-hidden">
        <Sidebar />

        <div className="flex-1 flex overflow-hidden">
          {viewMode !== 'preview' && (
            <div className={`${viewMode === 'split' ? 'w-1/2' : 'w-full'} border-r border-[#313244] overflow-hidden`}>
              <Editor />
            </div>
          )}

          {viewMode !== 'edit' && (
            <div className={`${viewMode === 'split' ? 'w-1/2' : 'w-full'} overflow-auto`}>
              <Preview onTocUpdate={handleTocUpdate} />
            </div>
          )}
        </div>

        <TocNav items={tocItems} />
      </div>
    </div>
  )
}
