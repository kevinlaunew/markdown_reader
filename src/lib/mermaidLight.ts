import { cleanupGhostNodes, getMermaid, MERMAID_BASE_OPTIONS, THEME_VARIABLES } from '@/lib/mermaid'

// 导出用的浅色 mermaid 主题：白底深色字，只覆盖颜色项，其余形状配置沿用预览的
const LIGHT_THEME_VARIABLES = {
  darkMode: false,
  background: '#ffffff',
  primaryColor: '#eef1f5',
  primaryTextColor: '#1f2328',
  primaryBorderColor: '#8c959f',
  secondaryColor: '#f6f8fa',
  secondaryTextColor: '#1f2328',
  secondaryBorderColor: '#d0d7de',
  tertiaryColor: '#ffffff',
  tertiaryTextColor: '#1f2328',
  tertiaryBorderColor: '#d0d7de',
  lineColor: '#57606a',
  textColor: '#1f2328',
  mainBkg: '#eef1f5',
  nodeBorder: '#8c959f',
  clusterBkg: '#f6f8fa',
  clusterBorder: '#d0d7de',
  edgeLabelBackground: '#ffffff',
  labelBackground: '#ffffff',
  noteBkgColor: '#fff8c5',
  noteTextColor: '#1f2328',
  noteBorderColor: '#d0d7de',
  actorBkg: '#eef1f5',
  actorBorder: '#8c959f',
  actorTextColor: '#1f2328',
  signalColor: '#57606a',
  signalTextColor: '#1f2328',
  fontSize: '14px',
}

let queue: Promise<unknown> = Promise.resolve()
let seq = 0

/**
 * 用浅色主题把 mermaid 源码重新渲染成 SVG 字符串。
 * mermaid 是单例、主题只能全局 initialize，所以串行执行，并在 finally 里恢复预览的深色配置。
 */
export function renderMermaidLight(code: string): Promise<string> {
  const task = async (): Promise<string> => {
    const mermaid = await getMermaid()
    mermaid.initialize({
      ...MERMAID_BASE_OPTIONS,
      themeVariables: { ...THEME_VARIABLES, ...LIGHT_THEME_VARIABLES },
    })
    seq += 1
    const id = `mermaid-export-${Date.now()}-${seq}`
    try {
      const { svg } = await mermaid.render(id, code)
      return svg
    } finally {
      mermaid.initialize(MERMAID_BASE_OPTIONS)
      cleanupGhostNodes(id)
    }
  }
  const run = queue.then(task, task)
  queue = run.catch(() => undefined)
  return run
}