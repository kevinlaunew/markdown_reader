import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

// 开发期示例文档：http://localhost:5173/?demo=1
// 用来回归「流程图 / 图片 / 表格」这几类渲染，生产构建里不生效
async function loadDemoIfRequested() {
  if (!import.meta.env.DEV) return
  const { useStore } = await import('./store/useStore')
  // 开发期把 store 挂到 window，方便用控制台/自动化造数据（生产不生效）
  ;(window as unknown as { __mdStore?: typeof useStore }).__mdStore = useStore
  if (!new URLSearchParams(window.location.search).has('demo')) return
  const { DEMO_MARKDOWN } = await import('./lib/demo')
  useStore.getState().openFile('示例文档.md', DEMO_MARKDOWN, null)
}

loadDemoIfRequested()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
