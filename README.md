# Markdown Reader

一款专为 macOS 设计的本地 Markdown 阅读与编辑器，提供极致的 Markdown 渲染体验，特别是表格展示效果。

## ✨ 功能特性

- **Markdown 编辑**：基于 CodeMirror 的代码编辑器，支持语法高亮、行号、自动换行
- **实时预览**：实时渲染 Markdown 内容，支持 GitHub Flavored Markdown (GFM)
- **表格渲染优化**：圆角边框、斑马纹行背景、表头吸顶、hover 高亮效果
- **三种视图模式**：编辑模式、分屏模式、预览模式，一键切换
- **文件操作**：新建、打开、保存、导出 HTML
- **拖拽打开**：直接拖拽 `.md` 文件到窗口即可打开
- **最近文件**：自动记录最近打开的文件，快速切换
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

## 📁 项目结构

```
src/
├── components/          # 组件目录
│   ├── Editor.tsx       # Markdown 编辑器组件
│   ├── Preview.tsx      # 预览组件
│   ├── Toolbar.tsx      # 工具栏组件
│   ├── Sidebar.tsx      # 侧栏组件（最近文件）
│   └── TocNav.tsx       # 目录导航组件
├── store/               # 状态管理
│   └── useStore.ts      # Zustand store
├── pages/               # 页面目录
│   └── Home.tsx         # 主页面
├── App.tsx              # 应用入口
├── main.tsx             # React 入口
└── index.css            # 全局样式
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
