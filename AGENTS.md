# 项目规则 · markdown_reader

本文件继承 `~/work/_shared/AGENTS.base.md`，**请先完整读取母版**。

## 状态与知识不在本代码库

- 看板：`~/work/markdown_reader/TASKS.md`
- 交接卡：`~/work/markdown_reader/.handoff/`
- 记忆：`~/work/markdown_reader/memory/`
- 知识：`~/work/markdown_reader/knowledge/`
- 归档：`~/work/markdown_reader/archive/`
- 数据查法：`~/work/markdown_reader/data-guide.md`

## 项目差异

常用命令（`docker` 不在默认 PATH，先 `export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"`）：

- `npm run dev` —— 开发服务器；带 `?demo=1` 会打开内置示例文档（流程图 / 图片 / 表格 / 公式，仅 DEV 生效）
- `npm run build`（`tsc -b && vite build`）、`npm run check`（`tsc -b --noEmit`）、`npm run lint`
- 容器（日常开发用这个，改代码不重建）：`docker compose -f docker-compose.dev.yml up -d`，源码挂载 + Vite HMR，仍走 8080，容器名 `markdown-reader-dev`；两套容器都占 8080，起一个先停另一个
- 容器（发版）：`docker compose up -d --build`；镜像与容器名都是 `markdown_reader-markdown-reader`，宿主 8080 → 容器 80
- Docker Hub 会卡在 `load metadata for docker.io/library/...`：先从 `docker.m.daocloud.io/library/<镜像>` 拉下来、`docker tag` 成本地名，再 `docker compose build --pull=false`

本地图片：md 里的相对路径只能靠目录句柄读（File System Access）。句柄存在 IndexedDB（`src/lib/handleStore.ts`），启动时 `restoreRoot` 恢复；权限过期时工具栏出钥匙图标、点它走 `grantRoot`（侧栏只列最近文件，不显示文件夹名与文件列表）。打开单个 md 时 `openFile` 会用「同名 + 内容一致」自动认领 `relPath`，别把它简化成按文件名匹配——同名 README 很多，会认错。

四处非显而易见的约束，改之前先读：

- mermaid 必须在 `src/components/Preview.tsx` 的 `pre` 层拦截，放 `code` 层会把组件塞进 `<pre>`（非法结构）
- 本地图片只能靠 File System Access 的**目录句柄**解析，单文件句柄拿不到父目录；单文件打开时只给占位卡
- 「内容是不是过时」只认 store 里的 `diskBaseline`（上次读到/保存到的磁盘内容），判定逻辑在 `src/lib/diskChange.ts`；不要拿最近文件的 localStorage 缓存去比，那份缓存只在「没法读磁盘」时兜底显示。自动刷新只在 `dirty === false` 时发生，有未保存改动一律走冲突提示，不允许静默覆盖。发现的触发点：`Home.tsx` 里 `window.focus` / `visibilitychange` / `pageshow` + **页面可见时 3s 轮询**（后台脚本改文件时焦点不会变，只靠 focus 会一直停在旧内容）。轮询还有个副作用：被按掉的失效/读不到提示会被每 3s 弹回来，所以 `dismissNotice` 记 `suppressedNotice`（kind+文件名），`checkDiskChange` 读到磁盘就清掉。单文件句柄在编辑器原子保存（改名换 inode）后失效时，只要 `rootHandle + relPath` 在就按路径回退，别直接判失效

`.trae/` 被 `.gitignore` 忽略，clone 后需重跑 `~/work/_shared/tools/adopt-project.sh --bridge-only` 恢复 Trae 指针。
