// mermaid 单例与主题配置：预览用深色主题，导出时浅色复渲复用同一实例
type MermaidApi = typeof import('mermaid')['default']

let loader: Promise<MermaidApi> | null = null

// 与 index.css 里的 Catppuccin Mocha 对齐，否则 mermaid 默认白底在深色预览里刺眼
export const THEME_VARIABLES = {
  darkMode: true,
  background: '#1e1e2e',
  primaryColor: '#313244',
  primaryTextColor: '#cdd6f4',
  primaryBorderColor: '#585b70',
  secondaryColor: '#181825',
  secondaryTextColor: '#cdd6f4',
  secondaryBorderColor: '#45475a',
  tertiaryColor: '#11111b',
  tertiaryTextColor: '#cdd6f4',
  tertiaryBorderColor: '#45475a',
  lineColor: '#89b4fa',
  textColor: '#cdd6f4',
  mainBkg: '#313244',
  nodeBorder: '#585b70',
  clusterBkg: '#181825',
  clusterBorder: '#45475a',
  edgeLabelBackground: '#1e1e2e',
  labelBackground: '#1e1e2e',
  noteBkgColor: '#313244',
  noteTextColor: '#cdd6f4',
  noteBorderColor: '#585b70',
  actorBkg: '#313244',
  actorBorder: '#585b70',
  actorTextColor: '#cdd6f4',
  signalColor: '#89b4fa',
  signalTextColor: '#cdd6f4',
  fontSize: '14px',
}

export const MERMAID_BASE_OPTIONS: NonNullable<Parameters<MermaidApi['initialize']>[0]> = {
  startOnLoad: false,
  theme: 'base',
  securityLevel: 'loose',
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
  themeVariables: THEME_VARIABLES,
  flowchart: { useMaxWidth: true, htmlLabels: true, curve: 'basis' },
  sequence: { useMaxWidth: true },
  gantt: { useMaxWidth: true },
  er: { useMaxWidth: true },
  class: { useMaxWidth: true },
}

export async function getMermaid(): Promise<MermaidApi> {
  if (!loader) {
    loader = import('mermaid')
      .then((mod) => {
        const mermaid = mod.default
        mermaid.initialize(MERMAID_BASE_OPTIONS)
        return mermaid
      })
      .catch((error) => {
        loader = null
        throw error
      })
  }
  return loader
}

export function cleanupGhostNodes(id: string) {
  // mermaid.render 失败时会把半成品 <div id="d…"> 挂在 body 上，不清理会留下一片空白
  ;[`d${id}`, id].forEach((ghostId) => {
    const el = document.getElementById(ghostId)
    if (el && el.parentElement === document.body) el.remove()
  })
}

