# Markdown Reader

一款专为 macOS 设计的本地 Markdown 阅读与编辑器，提供极致的 Markdown 渲染体验：表格、数学公式、Mermaid 流程图、本地图片，并能导出可复制的文字版 PDF。

## ✨ 功能特性

- **Markdown 编辑**：基于 CodeMirror 的代码编辑器，支持语法高亮、行号、自动换行
- **实时预览**：实时渲染 Markdown 内容，支持 GitHub Flavored Markdown (GFM)
- **表格渲染优化**：圆角边框、斑马纹行背景、表头吸顶、hover 高亮效果
- **Mermaid 流程图**：代码块标 `mermaid` 就渲染成流程图，深色预览与浅色 PDF 各一套主题
- **本地图片**：md 里用相对路径写的图片靠浏览器「文件夹授权」读取，句柄存 IndexedDB，下次打开自动恢复
- **导出 HTML / PDF**：HTML 会把本地图片内联进去（挪目录、换机器都还能看）；PDF 用 pdfmake 输出真实文本，正文、表格、代码块都能选中复制
- **三种视图模式**：编辑模式、分屏模式、预览模式，一键切换
- **文件操作**：新建、打开、保存、导出
- **拖拽打开**：直接拖拽 `.md` 文件到窗口即可打开
- **最近文件**：自动记录最近打开的文件，快速切换；原文件被删或权限丢失时，顶部常驻提示条会说明「看到的是缓存内容」
- **磁盘变更提示**：文件在别处被改过，切回页面会自动刷新并提示「已更新」；本地有未保存改动时给冲突提示，不会静默覆盖
- **目录导航**：自动提取文档标题生成大纲，点击快速跳转
- **代码高亮**：支持多种编程语言语法着色
- **数学公式**：支持 LaTeX 数学公式渲染（KaTeX）
- **深色主题**：采用 Catppuccin Mocha 配色方案

## 🛠️ 技术栈

- **前端框架**: React 18 + TypeScript
- **构建工具**: Vite 6
- **样式框架**: Tailwind CSS 3
- **状态管理**: Zustand
- **编辑器**: @uiw/react-codemirror
- **Markdown 解析**: react-markdown + remark-gfm
- **代码高亮**: rehype-highlight
- **数学公式**: rehype-katex + remark-math
- **流程图**: mermaid 11
- **PDF 导出**: pdfmake（正文与表格）+ html2canvas（只用来把 Mermaid 图、公式截成图片放进去）
- **图标库**: lucide-react

## 📦 安装与运行

### 前置要求

- Node.js >= 18.0.0
- npm >= 9.0.0

### 安装依赖

```bash
npm install
```

### 开发模式

```bash
npm run dev
```

访问 http://localhost:5173/ 即可使用。

### 生产构建

```bash
npm run build
```

构建产物将输出到 `dist` 目录。

### 预览构建结果

```bash
npm run preview
```

### Docker Compose 部署

多阶段构建：`node:20-alpine` 里 `npm run build`，产物 `dist` 拷进 `nginx:alpine`，由仓库里的 `nginx.conf` 提供静态服务（SPA 回退 + gzip）。

**前置要求**：Docker >= 20.10、Docker Compose >= 2.0。macOS 上 `docker` 不在默认 PATH：

```bash
export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
```

**构建并启动**（代码改了也是这一条）：

```bash
docker compose up -d --build
```

服务在 http://localhost:8080/ （宿主 8080 → 容器 80，`restart: unless-stopped`）。
镜像与容器名由 compose 生成：`markdown_reader-markdown-reader`。

### 开发模式（改代码不重建镜像）

日常改代码用 `docker-compose.dev.yml`：`node:20-alpine` 直接跑 Vite dev server，源码目录挂载进容器，保存即热更新（HMR），不用 `--build`。

```bash
docker compose down                          # 正式容器占着 8080，先停
docker compose -f docker-compose.dev.yml up -d
```

还是 http://localhost:8080/ ，但后台是 Vite（HMR、`?demo=1` 可用）。容器名 `markdown-reader-dev`。

- 首次启动在容器内 `npm ci`（Linux 版依赖），依赖装在 `mdreader_node_modules` 卷里，之后秒起
- `package.json` / `package-lock.json` 变了要重装：`docker compose -f docker-compose.dev.yml down -v` 再 up
- 改文件后浏览器没自动刷新（bind mount 丢文件事件）：`CHOKIDAR_USEPOLLING=true docker compose -f docker-compose.dev.yml up -d`
- 改完要发版，回到正式镜像：`docker compose -f docker-compose.dev.yml down && docker compose up -d --build`

**验证**：

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8080/
docker ps --format '{{.Names}}\t{{.Status}}' | grep markdown
```

**日志 / 停止**：

```bash
docker compose logs -f --tail 50
docker compose down
```

**构建卡在拉 Docker Hub 怎么办**：若停在 `load metadata for docker.io/library/node:20-alpine`，先从国内镜像站取基础镜像再打成本地名：

```bash
docker pull docker.m.daocloud.io/library/node:20-alpine
docker pull docker.m.daocloud.io/library/nginx:alpine
docker tag docker.m.daocloud.io/library/node:20-alpine node:20-alpine
docker tag docker.m.daocloud.io/library/nginx:alpine nginx:alpine
docker compose build --pull=false
```

**访问限制**：打开本地文件依赖 File System Access API，只在安全上下文可用 —— `http://localhost:8080` 可以，局域网 IP 不行，要跨机器用得先上 HTTPS。

**本地图片与「记住文件夹」**：md 里的相对图片要靠目录句柄才能读，浏览器不给网页按路径直接读磁盘的权限。

- 第一次：工具栏「打开文件夹」选一次 md 所在的目录（或图片占位卡上的「选文件夹」），句柄会存进 IndexedDB
- 之后：打开应用时如果权限还在，直接自动恢复这个文件夹；只剩权限过期时，工具栏会多出一个钥匙图标（带小黄点），点一下就是允许框，不是目录选择框。文件夹名不会显示在任何地方
- 打开单个 md（拖拽/最近文件）时，会在已授权文件夹里按「同名 + 内容一致」自动认领路径，图片跟着出来；认领不到才退回占位卡
- 想换目录：再点一次「打开文件夹」即可覆盖；侧栏只列最近文件，不列文件夹里的文件

## 🚀 使用说明

### 基本操作

1. **打开文件**：点击工具栏的「打开文件」按钮，或直接拖拽 `.md` 文件到窗口
2. **编辑内容**：在左侧编辑区输入 Markdown 内容，右侧实时预览渲染效果
3. **保存文件**：点击工具栏的「保存文件」按钮，未保存的修改会显示红点标记
4. **视图切换**：点击工具栏的「编辑」「分屏」「预览」按钮切换视图模式
5. **目录导航**：点击工具栏的「目录」按钮展开目录面板，点击标题快速跳转

### 导出

工具栏的「导出」是下拉菜单，两个选项：

- **导出 HTML**：把预览内容连同样式存成一个 `.html`；md 里的相对路径图片会被内联成 base64，所以这个文件拿到别处、脱离原目录也能正常显示
- **导出 PDF**：直接下载 `.pdf`，不弹打印对话框。正文、标题、列表、表格单元格、代码块都是真实文本，能搜索和复制；版式固定为浅色（白底深色字），不受当前主题影响

### 文件被外部改动时

文件在磁盘上被改过（别的编辑器、脚本、Codex/Agent 写入）之后再回到这个页面，会重新读一次磁盘：

- **没有未保存改动**：内容直接刷新成磁盘版本，顶部提示「检测到文件已在磁盘上更新，内容已刷新为最新」
- **有未保存改动**：只提示「磁盘上的文件变了，而你还有未保存的修改」，不动编辑器；点「用磁盘版本」才覆盖，点「保留我的修改」则把磁盘现状记为基线、之后照常保存
- **文件被删或移走**：提示「本地文件已失效或已被移动」，侧栏那条也会标「已失效」；点「知道了」之后同一条不会每 3 秒再弹（磁盘重新读得到、或换了文件，下次真失效还会提示）
- **编辑器用「原子保存」换了文件**（写临时文件再改名，vim 默认就这样）：旧句柄会指向已经不存在的 inode；只要这份文件在已授权文件夹里，就按路径重新找到它，照常判断成「已更新」，不会误报失效

检查时机：页面可见时每 3 秒自动对一次磁盘（文件可能是后台的编辑器 / 脚本 / Agent 改的，窗口焦点一直没变也能发现），另外窗口重新获得焦点、标签页切回来、点侧栏里的那份文件时会立刻再查一次（1.5 秒节流）。

监视不了的情况（已知边界，不是 bug）：拖拽进来的单文件没有可复读的句柄，只能看到打开那一刻的内容；「打开文件」选中的单文件在本会话内可以监视，刷新页面后句柄丢失，只能从最近文件里看到缓存副本（会明确提示「显示的是上次缓存的内容」）；纯粹的单文件（不在任何已授权文件夹里）被原子保存换掉 inode 后无法再按路径找回来，只能提示失效——授权文件夹再打开即可避免。

PDF 里的取舍（已知边界，不是 bug）：

- Mermaid 流程图和数学公式按图片保留，图内文字不能选中复制
- 中文用随包的 GB2312 子集字体（`scripts/subset-fonts.sh` 生成），生僻字可能缺字形
- 表格里超高的行、整块代码放不下时会整块移到下一页，页尾留白

### 快捷键提示

- **Cmd/Ctrl + S**: 保存文件
- **Cmd/Ctrl + N**: 新建文件
- **Cmd/Ctrl + O**: 打开文件

### 支持的 Markdown 语法

- **标题**: `# 一级标题` 到 `###### 六级标题`
- **加粗**: `**粗体文本**`
- **斜体**: `*斜体文本*`
- **删除线**: `~~删除文本~~`
- **链接**: `[链接文本](URL)`
- **图片**: `![图片描述](图片URL)`
- **代码**: `` `行内代码` `` 或 ```代码块```
- **表格**: 标准 Markdown 表格语法
- **列表**: 有序列表和无序列表
- **引用**: `> 引用文本`
- **分割线**: `---`
- **任务列表**: `- [x] 已完成` `- [ ] 未完成`
- **数学公式**: `$E=mc^2$`（行内）或 `$$E=mc^2$$`（块级）
- **流程图**: ```` ```mermaid ```` 代码块，例如 `graph TD; A-->B`

## 📁 项目结构

```
src/
├── components/          # 组件目录
│   ├── Editor.tsx       # Markdown 编辑器组件
│   ├── Preview.tsx      # 预览组件（在 pre 层拦截 mermaid）
│   ├── MermaidBlock.tsx # Mermaid 渲染块
│   ├── MarkdownImage.tsx# 图片：本地相对路径 / 占位卡
│   ├── Toolbar.tsx      # 工具栏组件（含导出下拉）
│   ├── Sidebar.tsx      # 侧栏组件（最近文件）
│   ├── FileNotice.tsx   # 最近文件失效 / 读取失败的提示条
│   ├── Empty.tsx        # 空状态
│   └── TocNav.tsx       # 目录导航组件
├── lib/                 # 与 UI 无关的逻辑
│   ├── diskChange.ts    # 磁盘新鲜度判定（纯函数：none / updated / conflict）
│   ├── exportDocument.ts# 导出入口（html / pdf）
│   ├── pdfDocument.ts   # DOM → pdfmake docDefinition
│   ├── pdfFonts.ts      # 随包中文字体注册
│   ├── folder.ts        # 文件夹授权的选取与权限恢复
│   ├── handleStore.ts   # 目录句柄存 IndexedDB
│   ├── localImage.ts    # 相对路径 → 目录句柄读文件
│   ├── mermaid.ts       # Mermaid 初始化与深色主题
│   ├── mermaidLight.ts  # 导出 PDF 时用的浅色主题（SVG 字符串）
│   ├── demo.ts          # 内置示例文档（DEV + ?demo=1）
│   └── utils.ts
├── hooks/
│   └── useTheme.ts      # 主题切换
├── store/               # 状态管理
│   └── useStore.ts      # Zustand store
├── pages/               # 页面目录
│   └── Home.tsx         # 主页面
├── assets/fonts/        # 子集字体（PDF 用）
├── App.tsx              # 应用入口
├── main.tsx             # React 入口
└── index.css            # 全局样式

scripts/
├── subset-fonts.sh          # 生成 PDF 用的中文子集字体
├── test-disk-change.ts      # 磁盘新鲜度判定的回归测试（npm test）
└── verify-disk-refresh.mjs  # 无头 Chrome 走一遍「改磁盘→切回页面」的验收（npm run verify:disk，需 dev 容器在 8080）
```

## 📝 配置说明

### 主题颜色

应用使用 Catppuccin Mocha 配色方案：

- 背景色: `#1e1e2e`
- 前景色: `#cdd6f4`
- 强调色: `#a6e3a1`（绿色）
- 边框色: `#313244`

### 字体

- **编辑区**: JetBrains Mono（等宽字体）
- **预览区**: Noto Serif SC（中文衬线字体）

## 📄 License

MIT
