// 开发期示例文档（?demo=1），覆盖流程图、图片、表格、公式几类渲染
export const DEMO_MARKDOWN = `# 渲染自检

这段文档用来确认：流程图能出图、本地图片会给出提示、表格与公式照旧。

## 流程图

\`\`\`mermaid
flowchart LR
  A[打开 md] --> B{有 mermaid 代码块?}
  B -- 有 --> C[渲染成 SVG]
  B -- 没有 --> D[按普通代码块显示]
  C --> E[点击放大 / 缩放]
\`\`\`

## 时序图

\`\`\`mermaid
sequenceDiagram
  participant U as 用户
  participant R as 阅读器
  U->>R: 打开文件夹
  R->>R: 解析相对图片路径
  R-->>U: 显示图片
\`\`\`

## 语法写错时

\`\`\`mermaid
flowchart LR
  A[未闭合
\`\`\`

## 图片

![不存在的图](./images/not-here.png)

## 表格与公式

| 能力 | 状态 |
|---|---|
| Mermaid | 已接入 |
| 本地图片 | 已接入 |

$E = mc^2$
`
