// 验收脚本（headless Chrome + CDP）：验证「文件在磁盘上被改过，回到页面能被发现」
// 用法：npm run verify:disk
// 前提：dev 容器在 http://localhost:8080 跑着（docker compose -f docker-compose.dev.yml up -d）
// 覆盖：聚焦自动刷新、冲突不覆盖、点按钮才覆盖、侧栏点开同一文件、文件被删失效、无来源缓存提示、
// 保存后基线跟上、「谁都不点只等轮询」、目录授权模式（真 FileSystemDirectoryHandle）后台写盘、
// 目录模式文件被删后重建（原子保存）、页面隐藏时不轮询、冲突点「保留我的修改」后不再复弹、
// 失效点「知道了」后不再复弹；T-003 同名文件串台回归（A 报告场景 / B 句柄失效 / C 正向认领刷新 /
// D 多命中不认领 / E 认领竞态 / F 读盘竞态 / G 换授权根）。
//
// 关于「真实目录」：浏览器目录选择器无法脚本化，场景 8–9 用同源 OPFS 目录句柄——它和用户授权的文件夹
// 是同一个 FileSystemDirectoryHandle 类型，走完全一样的 getFileByPath 代码路径；写入由页面内 Worker
// （独立 JS 上下文，不是应用自己保存）完成，等价于「应用之外的东西改了盘」。
//
// 注意：必须拿到「应用自己加载的那个 store 模块」。dev 下 Vite 会给被 HMR 失效过的模块加 ?t= 查询串，
// 直接 import '/src/store/useStore.ts' 会拿到另一个实例（状态不共享，测试就变成自欺欺人）。
import { spawn } from 'node:child_process'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PORT = 9333
const APP_URL = 'http://localhost:8080/'
const PROFILE = '/tmp/mr-cdp-profile'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  APP_URL,
], { stdio: 'ignore' })

let target = null
for (let i = 0; i < 60; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    target = list.find((t) => t.type === 'page' && t.url.includes('localhost:8080'))
    if (target) break
  } catch { /* chrome 还没起来 */ }
  await sleep(250)
}
if (!target) { console.error('FAIL: 没拿到页面 target'); chrome.kill(); process.exit(1) }

const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })

let seq = 0
const pending = new Map()
const consoleErrors = []
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data)
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id)
    pending.delete(msg.id)
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
  } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '))
  } else if (msg.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description ?? ''))
  }
}
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq
  pending.set(id, { resolve, reject })
  ws.send(JSON.stringify({ id, method, params }))
})

async function evaluate(expression) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true,
  })
  if (exceptionDetails) throw new Error(exceptionDetails.text + ' ' + (exceptionDetails.exception?.description ?? ''))
  return result.value
}

await send('Runtime.enable')
await send('Page.enable')

// 等应用挂载
let ready = false
for (let i = 0; i < 80; i++) {
  ready = await evaluate(`!!document.querySelector('.sidebar')`)
  if (ready) break
  await sleep(250)
}
if (!ready) { console.error('FAIL: 应用没起来'); ws.close(); chrome.kill(); process.exit(1) }

// 抓到应用真正加载的 store 模块 URL（dev 下带 ?t=）
const storeUrl = await evaluate(`(async () => {
  const src = await (await fetch('/src/pages/Home.tsx', { cache: 'no-store' })).text()
  const m = src.match(/["'](\\/src\\/store\\/useStore\\.ts[^"']*)["']/)
  return m ? m[1] : '/src/store/useStore.ts'
})()`)
const storeReady = await evaluate(`(async () => {
  try { window.__mrStore = (await import(${JSON.stringify(storeUrl)})).useStore; return true } catch (e) { return String(e) }
})()`)
if (storeReady !== true) { console.error('FAIL: 拿不到 store：' + storeReady); ws.close(); chrome.kill(); process.exit(1) }
console.log('store 模块：' + storeUrl)

const results = []
const V1 = '# 第一版\n\n磁盘上的原始内容。\n'
const V2 = '# 第二版\n\n外部改过的内容。\n'
const V3 = '# 第三版\n\n又改了一次。\n'
const LOCAL = '# 我本地写的\n'

// —— 场景 1：没有本地改动，磁盘被改 → 自动刷新 + 「已更新」提示 ——
await evaluate(`(() => {
  window.__watchDisk = { text: ${JSON.stringify(V1)} }
  const store = window.__mrStore
  const handle = {
    kind: 'file',
    name: '__watch-test.md',
    getFile: async () => new File([window.__watchDisk.text], '__watch-test.md', { lastModified: Date.now() }),
  }
  store.getState().openFile('__watch-test.md', window.__watchDisk.text, handle)
  return true
})()`)
await sleep(300)

// 外部把磁盘内容改成第二版，然后「切回页面」——改与派发放在同一个同步任务里，
// 免得后台 3s 轮询抢在前面（那样测的就不是 focus 这条路了）
await sleep(1600)
await evaluate(`(() => { window.__watchDisk.text = ${JSON.stringify(V2)}; window.dispatchEvent(new Event('focus')); return true })()`)
// focus 可能正好撞上 1.5s 的检查节流（后台 3s 轮询也在跑），最多等 4s 看它自己发现
let afterFocus = null
for (let i = 0; i < 8; i++) {
  await sleep(500)
  afterFocus = await evaluate(`(() => {
    const s = window.__mrStore.getState()
    return { content: s.content, dirty: s.isDirty, notice: s.fileNotice && s.fileNotice.kind,
      bar: (document.querySelector('[role=status]') || {}).innerText || '' }
  })()`)
  if (afterFocus.content === V2) break
}
results.push(['磁盘更新 + 无本地改动 → 自动刷新并提示',
  afterFocus.content === V2 && afterFocus.dirty === false && afterFocus.notice === 'updated' && afterFocus.bar.includes('已刷新为最新'),
  JSON.stringify(afterFocus)])

// —— 场景 2：有未保存改动，磁盘又变了 → 冲突提示，不覆盖 ——
await sleep(1600) // 等 1.5s 的检查节流过去
await evaluate(`(() => {
  window.__mrStore.getState().setContent(${JSON.stringify(LOCAL)})
  window.__watchDisk.text = ${JSON.stringify(V3)}
  window.dispatchEvent(new Event('focus'))
  return true
})()`)
await sleep(600)
const conflict = await evaluate(`(() => {
  const s = window.__mrStore.getState()
  const bar = document.querySelector('[role=status]')
  return {
    content: s.content, dirty: s.isDirty, notice: s.fileNotice && s.fileNotice.kind,
    bar: bar ? bar.innerText : '',
    hasDiskBtn: !!(bar && [...bar.querySelectorAll('button')].find((b) => b.innerText.includes('用磁盘版本'))),
  }
})()`)
results.push(['磁盘更新 + 有本地改动 → 冲突提示且不覆盖',
  conflict.content === LOCAL && conflict.dirty === true && conflict.notice === 'conflict'
  && conflict.bar.includes('未保存的修改') && conflict.hasDiskBtn,
  JSON.stringify(conflict)])

// 点「用磁盘版本」→ 内容换成磁盘版本
const afterClick = await evaluate(`(async () => {
  const bar = document.querySelector('[role=status]')
  const btn = bar && [...bar.querySelectorAll('button')].find((b) => b.innerText.includes('用磁盘版本'))
  btn && btn.click()
  await new Promise((r) => setTimeout(r, 300))
  const s = window.__mrStore.getState()
  return { content: s.content, dirty: s.isDirty, notice: s.fileNotice && s.fileNotice.kind }
})()`)
results.push(['点「用磁盘版本」→ 显示磁盘内容且不再是未保存状态',
  afterClick.content === V3 && afterClick.dirty === false, JSON.stringify(afterClick)])

// —— 场景 3：文件被删/移走 → 「已失效」提示 ——
await evaluate(`(() => {
  const s = window.__mrStore.getState()
  window.__mrStore.setState({
    fileHandle: { kind: 'file', name: '__watch-test.md', getFile: async () => { const e = new Error('be gone'); e.name = 'NotFoundError'; throw e } },
    diskBaseline: s.content,
  })
  return true
})()`)
await sleep(1600)
await evaluate(`window.dispatchEvent(new Event('focus')); true`)
await sleep(600)
const gone = await evaluate(`(() => {
  const s = window.__mrStore.getState()
  const item = [...document.querySelectorAll('.sidebar-file-item')].find((el) => el.innerText.includes('__watch-test.md'))
  return { notice: s.fileNotice && s.fileNotice.kind, bar: (document.querySelector('[role=status]') || {}).innerText || '',
    sidebarStale: !!(item && item.innerText.includes('已失效')) }
})()`)
results.push(['文件被删/移走 → 失效提示 + 侧栏标记已失效',
  gone.notice === 'stale' && gone.bar.includes('已失效') && gone.sidebarStale, JSON.stringify(gone)])

// —— 场景 4：点侧栏里的当前这份文件 → 也按磁盘刷新并提示（侧栏那条要高亮）——
const V4 = '# 第四版\n\n侧栏点开时的磁盘内容。\n'
const sidebarClick = await evaluate(`(async () => {
  // 恢复成能读的句柄；改磁盘与点击放在同一个同步任务里，避免轮询抢先
  window.__mrStore.setState({
    fileHandle: { kind: 'file', name: '__watch-test.md',
      getFile: async () => new File([window.__watchDisk.text], '__watch-test.md', { lastModified: Date.now() }) },
  })
  window.__mrStore.getState().markRecentStale('__watch-test.md', false)
  window.__watchDisk.text = ${JSON.stringify(V4)}
  const item = [...document.querySelectorAll('.sidebar-file-item')].find((el) => el.innerText.includes('__watch-test.md'))
  const btn = item && item.querySelector('button')
  btn && btn.click()
  await new Promise((r) => setTimeout(r, 600))
  const s = window.__mrStore.getState()
  const bar = document.querySelector('[role=status]')
  const itemAfter = [...document.querySelectorAll('.sidebar-file-item')].find((el) => el.innerText.includes('__watch-test.md'))
  return { clicked: !!btn, content: s.content, notice: s.fileNotice && s.fileNotice.kind,
    bar: bar ? bar.innerText : '', active: !!(itemAfter && itemAfter.className.includes('active')) }
})()`)
results.push(['点侧栏同一文件 → 按磁盘刷新、提示已更新、侧栏高亮',
  sidebarClick.clicked && sidebarClick.content === V4 && sidebarClick.notice === 'updated'
  && sidebarClick.bar.includes('已刷新为最新') && sidebarClick.active,
  JSON.stringify(sidebarClick)])

// —— 场景 5：保存后基线跟着走，聚焦不再误报冲突/过时 ——
const SAVE = '# 保存后\n'
const BEFORE = '# 保存前\n'
const CACHE = '# 只有缓存\n'
await evaluate(`(() => {
  window.__watchDisk.text = ${JSON.stringify(BEFORE)}
  window.__written = null
  const store = window.__mrStore
  const handle = {
    kind: 'file', name: '__save-test.md',
    createWritable: async () => ({
      write: async (t) => { window.__written = t; window.__watchDisk.text = t },
      close: async () => {},
    }),
    getFile: async () => new File([window.__watchDisk.text], '__save-test.md', { lastModified: Date.now() }),
  }
  store.getState().openFile('__save-test.md', window.__watchDisk.text, handle)
  store.getState().setContent(${JSON.stringify(SAVE)})
  return true
})()`)
const saved = await evaluate(`(async () => {
  const btn = document.querySelector('button[title="保存文件"]')
  btn && btn.click()
  await new Promise((r) => setTimeout(r, 500))
  const s = window.__mrStore.getState()
  return { clicked: !!btn, dirty: s.isDirty, content: s.content, baseline: s.diskBaseline,
    disk: window.__watchDisk.text, written: window.__written, notice: s.fileNotice }
})()`)
await sleep(1600)
await evaluate(`window.dispatchEvent(new Event('focus')); true`)
await sleep(600)
const afterSave = await evaluate(`(() => {
  const s = window.__mrStore.getState()
  return { content: s.content, dirty: s.isDirty, notice: s.fileNotice && s.fileNotice.kind }
})()`)
results.push(['保存后基线跟上磁盘，聚焦不误报冲突/过时',
  saved.clicked && saved.dirty === false && saved.content === SAVE && saved.baseline === SAVE
  && saved.written === SAVE && saved.disk === SAVE
  && afterSave.notice === null && afterSave.dirty === false,
  JSON.stringify({ saved, afterSave })])

// —— 场景 6：没有任何可复读来源（拖拽单文件）→ 点侧栏只能说清是缓存 ——
await evaluate(`(() => {
  const store = window.__mrStore
  store.setState({ fileHandle: null, relPath: null })
  store.getState().openFile('__cache-only.md', ${JSON.stringify(CACHE)}, null)
  return true
})()`)
await sleep(300)
const cached = await evaluate(`(async () => {
  const item = [...document.querySelectorAll('.sidebar-file-item')].find((el) => el.innerText.includes('__cache-only.md'))
  const btn = item && item.querySelector('button')
  btn && btn.click()
  await new Promise((r) => setTimeout(r, 400))
  const s = window.__mrStore.getState()
  const bar = document.querySelector('[role=status]')
  return { clicked: !!btn, notice: s.fileNotice && s.fileNotice.kind, bar: bar ? bar.innerText : '', content: s.content }
})()`)
results.push(['没有可复读来源 → 明确标注「显示的是缓存内容」',
  cached.clicked && cached.notice === 'cached' && cached.bar.includes('缓存的内容'),
  JSON.stringify(cached)])

// —— 场景 7：谁都不点、不切窗口，只等页面自己轮询（用户报的那个场景）——
const P1 = '# 轮询前\n'
const P2 = '# 后台改完，没切窗口\n'
await evaluate(`(() => {
  window.__watchDisk.text = ${JSON.stringify(P1)}
  const store = window.__mrStore
  const handle = {
    kind: 'file', name: '__poll-test.md',
    getFile: async () => new File([window.__watchDisk.text], '__poll-test.md', { lastModified: Date.now() }),
  }
  store.getState().openFile('__poll-test.md', window.__watchDisk.text, handle)
  return true
})()`)
await sleep(300)
await evaluate(`(() => { window.__watchDisk.text = ${JSON.stringify(P2)}; return true })()`)
await sleep(4200) // 不派发 focus、不改可见性，等 3s 轮询自己跑
const polled = await evaluate(`(() => {
  const s = window.__mrStore.getState()
  const bar = document.querySelector('[role=status]')
  return { content: s.content, dirty: s.isDirty, notice: s.fileNotice && s.fileNotice.kind, bar: bar ? bar.innerText : '' }
})()`)
results.push(['不切窗口、只等轮询 → 自己刷新并提示（后台改文件场景）',
  polled.content === P2 && polled.notice === 'updated' && polled.bar.includes('已刷新为最新'),
  JSON.stringify(polled)])

// —— 场景 8：目录授权模式（真 FileSystemDirectoryHandle）+ 另一个上下文写盘，不切窗口 ——
// 用户最可能的用法：授权一个文件夹 → 点 md 看 → 后台编辑器改。
const WORKER_SRC = `self.onmessage = async (e) => {
  try {
    const root = await navigator.storage.getDirectory()
    const segs = (e.data.path || 'docs/note.md').split('/')
    let dir = root
    for (let i = 0; i < segs.length - 1; i++) dir = await dir.getDirectoryHandle(segs[i], { create: true })
    const fileName = segs[segs.length - 1]
    if (e.data.mode === 'replace') { try { await dir.removeEntry(fileName) } catch (err) {} }
    const fh = await dir.getFileHandle(fileName, { create: true })
    const w = await fh.createWritable()
    await w.write(e.data.text)
    await w.close()
    self.postMessage('ok')
  } catch (err) { self.postMessage('err:' + err) }
}`

async function writeOutsideApp(text, mode = 'overwrite', path = 'docs/note.md') {
  return evaluate(`(async () => {
    const src = ${JSON.stringify(WORKER_SRC)}
    const worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })))
    const res = await new Promise((resolve) => {
      worker.onmessage = (ev) => resolve(ev.data)
      worker.postMessage({ text: ${JSON.stringify(text)}, mode: ${JSON.stringify(mode)}, path: ${JSON.stringify(path)} })
    })
    worker.terminate()
    return res
  })()`)
}

const snapshot = () => evaluate(`(() => {
  const s = window.__mrStore.getState()
  const bar = document.querySelector('[role=status]')
  return { content: s.content, dirty: s.isDirty, notice: s.fileNotice && s.fileNotice.kind,
    bar: bar ? bar.innerText : '', fileName: s.fileName,
    buttons: bar ? [...bar.querySelectorAll('button')].map((b) => b.innerText.trim()) : [] }
})()`)

const D1 = '# 目录版 第一版\n'
const D2 = '# 目录版 第二版（后台写的）\n'
const D3 = '# 目录版 第三版（删了重建）\n'
const D4 = '# 目录版 第四版（隐藏期间写的）\n'

const dirSetup = await evaluate(`(async () => {
  const root = await navigator.storage.getDirectory()
  try { await root.removeEntry('docs', { recursive: true }) } catch (err) {}
  const docs = await root.getDirectoryHandle('docs', { create: true })
  const fh = await docs.getFileHandle('note.md', { create: true })
  const w = await fh.createWritable()
  await w.write(${JSON.stringify(D1)})
  await w.close()
  window.__mrStore.getState().openFromFolder(root, 'docs/note.md', ${JSON.stringify(D1)})
  return { ok: true, kind: root.kind, name: root.name }
})()`)
await sleep(300)
const writeA = await writeOutsideApp(D2)
await sleep(4300)
const dirPoll = await snapshot()
results.push(['目录授权模式（真 FSA 目录句柄）+ 后台写盘、不切窗口 → 3s 内自己刷新',
  dirSetup.kind === 'directory' && writeA === 'ok' && dirPoll.content === D2
  && dirPoll.notice === 'updated' && dirPoll.bar.includes('已刷新为最新'),
  JSON.stringify({ dirSetup, writeA, dirPoll })])

// —— 场景 9：目录模式下文件被「删掉再重建」（原子保存 / vim 换文件）——
const writeB = await writeOutsideApp(D3, 'replace')
await sleep(4300)
const replaced = await snapshot()
results.push(['目录模式文件被删后重建（原子保存）→ 认作已更新，不误报失效',
  writeB === 'ok' && replaced.content === D3 && replaced.notice === 'updated'
  && replaced.bar.includes('已刷新为最新'),
  JSON.stringify({ writeB, replaced })])

// —— 场景 10：页面隐藏时不轮询；回到可见立刻查一次 ——
await evaluate(`(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
  return document.visibilityState
})()`)
const writeC = await writeOutsideApp(D4)
await sleep(4000)
const whileHidden = await snapshot()
await evaluate(`(() => {
  delete document.visibilityState
  document.dispatchEvent(new Event('visibilitychange'))
  return document.visibilityState
})()`)
await sleep(1200)
const afterShow = await snapshot()
results.push(['页面隐藏时不轮询、回到可见立刻刷新（不白烧 CPU，回来也不漏）',
  writeC === 'ok' && whileHidden.content === D3 && afterShow.content === D4
  && afterShow.notice === 'updated',
  JSON.stringify({ writeC, whileHidden: whileHidden.content, afterShow: { content: afterShow.content, notice: afterShow.notice } })])

// —— 场景 11：冲突条点「保留我的修改」后，3s 轮询不再反复弹冲突 ——
const LOCAL2 = '# 我本地写的第二段\n'
const D5 = '# 目录版 第五版\n'
await evaluate(`window.__mrStore.getState().setContent(${JSON.stringify(LOCAL2)}); true`)
const writeD = await writeOutsideApp(D5)
await sleep(4300)
const conflictAgain = await snapshot()
await evaluate(`(() => {
  const bar = document.querySelector('[role=status]')
  const btn = bar && [...bar.querySelectorAll('button')].find((b) => b.innerText.includes('保留我的修改'))
  btn && btn.click()
  return !!btn
})()`)
await sleep(4500)
const afterKeep = await snapshot()
results.push(['冲突点「保留我的修改」后，轮询不再反复弹冲突、本地改动不丢',
  writeD === 'ok' && conflictAgain.notice === 'conflict' && conflictAgain.content === LOCAL2
  && afterKeep.notice === null && afterKeep.content === LOCAL2 && afterKeep.dirty === true,
  JSON.stringify({ conflictAgain: { notice: conflictAgain.notice, content: conflictAgain.content },
    afterKeep: { notice: afterKeep.notice, content: afterKeep.content, dirty: afterKeep.dirty } })])

// —— 场景 12：失效提示点「知道了」后，3s 轮询不再把它弹回来 ——
await evaluate(`(() => {
  const s = window.__mrStore.getState()
  window.__mrStore.setState({
    fileHandle: { kind: 'file', name: 'note.md', getFile: async () => { const e = new Error('gone'); e.name = 'NotFoundError'; throw e } },
    rootHandle: null,
    relPath: null,
    relPathRoot: null,
    diskBaseline: s.content,
  })
  return true
})()`)
await sleep(4300)
const staleShown = await snapshot()
const dismissed = await evaluate(`(() => {
  const bar = document.querySelector('[role=status]')
  const btn = bar && [...bar.querySelectorAll('button')].find((b) => b.innerText.includes('知道了'))
  btn && btn.click()
  return !!btn
})()`)
await sleep(4500)
const afterDismiss = await snapshot()
results.push(['失效提示点「知道了」后，轮询不再反复弹回来（读错误也不该打断轮询）',
  staleShown.notice === 'stale' && dismissed && afterDismiss.notice === null,
  JSON.stringify({ staleShown: staleShown.notice, dismissed,
    afterDismiss: { notice: afterDismiss.notice, bar: afterDismiss.bar } })])


// —— 场景 13：单文件句柄被「原子保存」弄失效、但文件在已授权文件夹里 → 按路径读回 ——
// 编辑器写临时文件再改名（vim 默认、很多工具都这样）会让旧句柄指向不存在的 inode，
// 以前这种情况会被误报成「已失效」，之后再也不刷新。
const D6 = '# 目录版 第六版\n'
const D7 = '# 目录版 第七版（原子保存后的新文件）\n'
await evaluate(`(async () => {
  const root = await navigator.storage.getDirectory()
  const docs = await root.getDirectoryHandle('docs')
  const fh = await docs.getFileHandle('note.md')
  const w = await fh.createWritable()
  await w.write(${JSON.stringify(D6)})
  await w.close()
  window.__mrStore.setState({
    fileName: 'docs/note.md',
    content: ${JSON.stringify(D6)},
    isDirty: false,
    diskBaseline: ${JSON.stringify(D6)},
    fileNotice: null,
    suppressedNotice: null,
    pendingDisk: null,
    rootHandle: root,
    relPath: 'docs/note.md',
    relPathRoot: root,
    fileHandle: { kind: 'file', name: 'note.md',
      getFile: async () => { const e = new Error('gone'); e.name = 'NotFoundError'; throw e } },
  })
  return true
})()`)
await sleep(300)
const writeE = await writeOutsideApp(D7, 'replace')
await sleep(4300)
const fallback = await snapshot()
results.push(['单文件句柄被原子保存弄失效、但文件在已授权文件夹 → 按路径读回，认作已更新',
  writeE === 'ok' && fallback.content === D7 && fallback.notice === 'updated'
  && fallback.bar.includes('已刷新为最新'),
  JSON.stringify({ writeE, fallback })])



// ===== T-003 同名文件串台回归（技术方案 v2 §7 场景 A–G）=====
await evaluate(`(() => {
  window.__t003 = {}
  window.__t003MakeRoot = async (key, files) => {
    const base = await navigator.storage.getDirectory()
    const rootName = 't003-' + key
    try { await base.removeEntry(rootName, { recursive: true }) } catch (err) {}
    const root = await base.getDirectoryHandle(rootName, { create: true })
    for (const [rel, text] of Object.entries(files)) {
      const segs = rel.split('/')
      let dir = root
      for (let i = 0; i < segs.length - 1; i++) dir = await dir.getDirectoryHandle(segs[i], { create: true })
      const fh = await dir.getFileHandle(segs[segs.length - 1], { create: true })
      const w = await fh.createWritable()
      await w.write(text)
      await w.close()
    }
    window.__t003[key] = root
    return true
  }
  return true
})()`)

const t003Snap = () => evaluate(`(() => {
  const s = window.__mrStore.getState()
  const bar = document.querySelector('[role=status]')
  return {
    content: s.content, fileName: s.fileName, dirty: s.isDirty, baseline: s.diskBaseline,
    relPath: s.relPath, relPathRootNull: s.relPathRoot === null,
    relPathRootIsRoot: s.relPathRoot !== null && s.relPathRoot === s.rootHandle,
    rootKey: Object.keys(window.__t003).find((k) => window.__t003[k] === s.rootHandle) || null,
    notice: s.fileNotice && s.fileNotice.kind, bar: bar ? bar.innerText : '',
  }
})()`)

// —— 场景 A（报告场景）：已授权 cat-dog-pets 根里有 README.md(B)，拖入另一份同名 README.md(A) ——
// 以前会因「根里恰好一份同名」被认成 cat-dog-pets/README.md，3s 后被 B 自动刷新掉。
const A_TEXT = '# 精简版一人研发团队 README（A）\n'
const B_TEXT = '# 猫狗伙伴 README（B）\n'
await evaluate(`(async () => {
  await window.__t003MakeRoot('a', { 'cat-dog-pets/README.md': ${JSON.stringify(B_TEXT)} })
  const store = window.__mrStore
  store.getState().openFolder(window.__t003.a)
  store.getState().openFile('README.md', ${JSON.stringify(A_TEXT)}, null)
  return true
})()`)
await sleep(4300)
const snapA = await t003Snap()
results.push(['A 报告场景：授权根里有同名异内容 README，拖入的 README 不被认领、不被自动刷新',
  snapA.content === A_TEXT && snapA.fileName === 'README.md' && snapA.relPath === null
  && snapA.relPathRootNull && snapA.rootKey === 'a' && snapA.notice === null,
  JSON.stringify(snapA)])

// —— 场景 B：句柄已失效 + 未认领 relPath → 只报「已失效」，内容不被换掉 ——
await evaluate(`(() => {
  const store = window.__mrStore
  store.getState().openFile('README.md', ${JSON.stringify(A_TEXT)}, {
    kind: 'file', name: 'README.md',
    getFile: async () => { const e = new Error('gone'); e.name = 'NotFoundError'; throw e },
  })
  return true
})()`)
await sleep(4300)
const snapB = await t003Snap()
results.push(['B 句柄失效且没有 relPath 来源：内容保持 A，只提示已失效，不拿授权根里的 B 顶替',
  snapB.content === A_TEXT && snapB.relPath === null && snapB.notice === 'stale' && snapB.bar.includes('已失效'),
  JSON.stringify(snapB)])

// —— 场景 C（正向回归）：根里唯一同名同内容 → 认领 relPath，后台写盘 3s 内自动刷新 ——
const C1 = '# 指南 第一版\n'
const C2 = '# 指南 第二版（后台写的）\n'
await evaluate(`(async () => {
  await window.__t003MakeRoot('c', { 'solo-src/guide.md': ${JSON.stringify(C1)} })
  const store = window.__mrStore
  store.getState().openFolder(window.__t003.c)
  store.getState().openFile('guide.md', ${JSON.stringify(C1)}, null)
  return true
})()`)
await sleep(1200)
const claimedC = await t003Snap()
const writeT003C = await writeOutsideApp(C2, 'overwrite', 't003-c/solo-src/guide.md')
await sleep(4300)
const refreshedC = await t003Snap()
results.push(['C 正向回归：唯一同名同内容认领 relPath，后台写盘后自动刷新并提示',
  claimedC.relPath === 'solo-src/guide.md' && claimedC.relPathRootIsRoot && claimedC.rootKey === 'c'
  && writeT003C === 'ok' && refreshedC.content === C2 && refreshedC.notice === 'updated' && refreshedC.bar.includes('已刷新为最新'),
  JSON.stringify({ claimedC, writeT003C, refreshedC })])

// —— 场景 D：多份同名且内容都一致 → 无法确定是哪一份，不认领 ——
const DUP = '# 重复内容\n'
await evaluate(`(async () => {
  await window.__t003MakeRoot('d', { 'a/dup.md': ${JSON.stringify(DUP)}, 'b/dup.md': ${JSON.stringify(DUP)} })
  const store = window.__mrStore
  store.getState().openFolder(window.__t003.d)
  store.getState().openFile('dup.md', ${JSON.stringify(DUP)}, null)
  return true
})()`)
await sleep(1500)
const snapD = await t003Snap()
results.push(['D 多命中同内容：同名同内容不止一份 → 不认领 relPath',
  snapD.content === DUP && snapD.fileName === 'dup.md' && snapD.relPath === null && snapD.relPathRootNull && snapD.rootKey === 'd',
  JSON.stringify(snapD)])

// —— 场景 E：认领竞态 —— 先开 race.md 触发认领，同 tick 又开 other.md（内容相同） ——
// 旧结果回来时文档已换，不能把 race.md 的 relPath / fileName 贴到 other.md 上。
const RACE = '# 同名同内容（竞态用例）\n'
await evaluate(`(async () => {
  await window.__t003MakeRoot('e', { 'x/race.md': ${JSON.stringify(RACE)} })
  const store = window.__mrStore
  store.getState().openFolder(window.__t003.e)
  store.getState().openFile('race.md', ${JSON.stringify(RACE)}, null)
  store.getState().openFile('other.md', ${JSON.stringify(RACE)}, null)
  return true
})()`)
await sleep(1500)
const snapE = await t003Snap()
results.push(['E 认领竞态：连续打开同名同内容的两份文件，前一次的认领结果不落到后一份上',
  snapE.content === RACE && snapE.fileName === 'other.md' && snapE.relPath === null && snapE.relPathRootNull,
  JSON.stringify(snapE)])

// —— 场景 F：读盘竞态（checkDiskChange）—— 同名同内容 A 的读盘挂起，期间打开 B，A 的旧结果回来 ——
// 旧守卫只比 fileName/diskBaseline，两者相同会放行，导致 B 被 A 读到的 X 覆盖。
const FSAME = '# 同名同内容 F\n'
const FX = '# 另一份磁盘内容 X（不该落到新文档上）\n'
await evaluate(`(() => {
  let release
  const gate = new Promise((r) => { release = r })
  window.__t003.releaseF = release
  const handle = { kind: 'file', name: 'same.md',
    getFile: async () => { await gate; return new File([${JSON.stringify(FX)}], 'same.md', { lastModified: Date.now() }) } }
  const store = window.__mrStore
  store.setState({ rootHandle: null, rootName: null, relPath: null, relPathRoot: null })
  store.getState().openFile('same.md', ${JSON.stringify(FSAME)}, handle)
  window.__t003.pendingF = store.getState().checkDiskChange(true)
  return true
})()`)
await sleep(150)
const beforeSwitchF = await t003Snap()
await evaluate(`(() => {
  const store = window.__mrStore
  store.getState().openFile('same.md', ${JSON.stringify(FSAME)}, null)
  window.__t003.releaseF()
  return true
})()`)
await evaluate(`(async () => { await window.__t003.pendingF; return true })()`)
await sleep(100)
const snapF = await t003Snap()
results.push(['F 读盘竞态：挂起的旧读盘结果在换文档后丢弃，同名同内容的新文档不被覆盖',
  beforeSwitchF.content === FSAME && snapF.content === FSAME && snapF.baseline === FSAME
  && snapF.fileName === 'same.md' && snapF.notice !== 'updated' && snapF.dirty === false,
  JSON.stringify({ beforeSwitchF, snapF })])

// —— 场景 G1：换授权文件夹竞态 —— 认领扫描挂起期间 openFolder 换到新根 ——
const G_GOOD = '# 旧根里的 claim\n'
const G_WRONG = '# 新根里同路径的文件（不该被当成当前文档去读）\n'
await evaluate(`(async () => {
  await window.__t003MakeRoot('g1', { 'pkg/claim.md': ${JSON.stringify(G_GOOD)} })
  await window.__t003MakeRoot('g2', { 'pkg/claim.md': ${JSON.stringify(G_WRONG)} })
  const store = window.__mrStore
  store.getState().openFolder(window.__t003.g1)
  store.getState().openFile('claim.md', ${JSON.stringify(G_GOOD)}, null)
  store.getState().openFolder(window.__t003.g2)
  return true
})()`)
await sleep(4300)
const snapG1 = await t003Snap()
results.push(['G1 换授权文件夹竞态：挂起的认领不落到新根上，轮询不读新根里的同名路径',
  snapG1.content === G_GOOD && snapG1.fileName === 'claim.md' && snapG1.relPath === null
  && snapG1.relPathRootNull && snapG1.rootKey === 'g2' && snapG1.notice === null,
  JSON.stringify(snapG1)])

// —— 场景 G2：openFromFolder 认领好 relPath 后，openFolder 换根 → 当前文档旧 relPath 立即清空 ——
await evaluate(`(async () => {
  const store = window.__mrStore
  store.getState().openFolder(window.__t003.g1)
  store.getState().openFile('claim.md', ${JSON.stringify(G_GOOD)}, null)
  return true
})()`)
await sleep(1200)
const boundG2 = await t003Snap()
await evaluate(`(() => { window.__mrStore.getState().openFolder(window.__t003.g2); return true })()`)
const switchedG2 = await t003Snap()
await sleep(4300)
const polledG2 = await t003Snap()
results.push(['G2 换授权文件夹：当前文档旧 relPath 立即清空，轮询不按新根里的同路径文件刷新',
  boundG2.relPath === 'pkg/claim.md' && boundG2.relPathRootIsRoot && boundG2.rootKey === 'g1'
  && switchedG2.relPath === null && switchedG2.relPathRootNull && switchedG2.rootKey === 'g2' && switchedG2.content === G_GOOD
  && polledG2.content === G_GOOD && polledG2.notice !== 'updated' && polledG2.relPath === null,
  JSON.stringify({ boundG2, switchedG2, polledG2 })])

// ===== T-004 授权图片所在文件夹 / 拖入文档 / 自动认领（技术方案 v2 §7 场景 H–L）=====
const FLOW_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#4a90e2"/></svg>'
const H_MD = '# solo-dev-team README（拖入测试）\n\n![一张卡怎么走到上线：标准流程图](docs-文档/flowchart-全景流程图.svg)\n'

const imageSnap = () => evaluate(`(() => {
  const s = window.__mrStore.getState()
  const img = document.querySelector('img.md-image')
  const ph = document.querySelector('.md-image-placeholder')
  return {
    content: s.content, fileName: s.fileName, relPath: s.relPath,
    relPathRootNull: s.relPathRoot === null,
    relPathRootIsRoot: s.relPathRoot !== null && s.relPathRoot === s.rootHandle,
    rootKey: Object.keys(window.__t003).find((k) => window.__t003[k] === s.rootHandle) || null,
    rootName: s.rootName,
    notice: s.fileNotice && s.fileNotice.kind,
    bar: (document.querySelector('[role=status]') || {}).innerText || '',
    hasImg: !!img, imgWidth: img ? img.naturalWidth : 0, placeholder: ph ? ph.innerText : '',
  }
})()`)

// —— 场景 H：真实 drop 拖入 README（无句柄/relPath）→ 占位卡授权图片目录 docs-文档 → 图片显示 ——
const dropH = await evaluate(`(async () => {
  await window.__t003MakeRoot('h', {
    'README.md': ${JSON.stringify(H_MD)},
    'docs-文档/flowchart-全景流程图.svg': ${JSON.stringify(FLOW_SVG)},
  })
  const store = window.__mrStore
  store.getState().closeFolder()
  store.getState().newFile()
  store.setState({ rootHandle: null, rootName: null, relPath: null, relPathRoot: null })
  const dt = new DataTransfer()
  dt.items.add(new File([${JSON.stringify(H_MD)}], 'README.md', { type: 'text/markdown' }))
  const rootEl = document.querySelector('.h-screen')
  rootEl.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
  await new Promise((r) => setTimeout(r, 600))
  window.__t004 = {
    docsH: await window.__t003.h.getDirectoryHandle('docs-文档'),
    rootH: window.__t003.h,
  }
  const s = store.getState()
  return { fileName: s.fileName, contentOk: s.content === ${JSON.stringify(H_MD)}, relPath: s.relPath, rootNull: s.rootHandle === null }
})()`)
await evaluate(`(async () => {
  window.__mrStore.getState().openFolder(window.__t004.docsH)
  await new Promise((r) => setTimeout(r, 1500))
  return true
})()`)
const snapH = await imageSnap()
results.push(['H 拖入 README 后授权图片目录 docs-文档 → 图片自动显示（后缀回退）',
  dropH.fileName === 'README.md' && dropH.contentOk && dropH.relPath === null && dropH.rootNull
  && snapH.hasImg && snapH.imgWidth > 0 && snapH.placeholder === '' && snapH.relPath === null && snapH.relPathRootNull && snapH.rootName === 'docs-文档',
  JSON.stringify({ dropH, snapH })])

// —— 场景 I：同夹具单文件打开后授权仓库根 → 图片正常显示并自动认领 README.md ——
await evaluate(`(async () => {
  const store = window.__mrStore
  store.getState().closeFolder()
  store.getState().newFile()
  store.setState({ rootHandle: null, rootName: null, relPath: null, relPathRoot: null })
  store.getState().openFile('README.md', ${JSON.stringify(H_MD)}, null)
  store.getState().openFolder(window.__t003.h)
  await new Promise((r) => setTimeout(r, 1500))
  return true
})()`)
const snapI = await imageSnap()
results.push(['I 授权仓库根目录 → 图片正常显示，README.md 被认领',
  snapI.hasImg && snapI.imgWidth > 0 && snapI.placeholder === '' && snapI.fileName === 'README.md'
  && snapI.relPath === 'README.md' && snapI.relPathRootIsRoot && snapI.rootKey === 'h',
  JSON.stringify(snapI)])

// —— 场景 J：缓存文档（无句柄/relPath）→ 授权含同内容 README 的根 → 认领 relPath、清 cached 提示、后台改盘自动刷新 ——
const JH1 = '# 缓存文档\n\n最初的内容。\n'
const JH2 = '# 缓存文档\n\n后台改过的内容。\n'
await evaluate(`(async () => {
  await window.__t003MakeRoot('j', { 'README.md': ${JSON.stringify(JH1)} })
  const store = window.__mrStore
  store.getState().closeFolder()
  store.getState().newFile()
  store.setState({ rootHandle: null, rootName: null, relPath: null, relPathRoot: null })
  store.getState().openFile('README.md', ${JSON.stringify(JH1)}, null)
  store.setState({ fileNotice: { kind: 'cached', name: 'README.md' } })
  store.getState().openFolder(window.__t003.j)
  await new Promise((r) => setTimeout(r, 1300))
  return true
})()`)
const snapJ = await imageSnap()
const writeJ = await writeOutsideApp(JH2, 'overwrite', 't003-j/README.md')
await sleep(4300)
const snapJAfter = await imageSnap()
results.push(['J 缓存文档授权目录后自动认领 relPath、清 cached 提示，后台改盘自动刷新',
  snapJ.relPath === 'README.md' && snapJ.relPathRootIsRoot && snapJ.rootKey === 'j'
  && snapJ.notice === null && !snapJ.bar.includes('缓存的内容') && snapJ.content === JH1
  && writeJ === 'ok' && snapJAfter.content === JH2 && snapJAfter.notice === 'updated' && snapJAfter.bar.includes('已刷新为最新'),
  JSON.stringify({ snapJ, writeJ, snapJAfter })])

// —— 场景 K：嵌套 team/README.md 引用 ../docs-文档/... → 授权仓库根后认领并显示图片 ——
const K_MD = '# 嵌套 README\n\n![流程图](../docs-文档/flowchart-全景流程图.svg)\n'
await evaluate(`(async () => {
  await window.__t003MakeRoot('k', {
    'team/README.md': ${JSON.stringify(K_MD)},
    'docs-文档/flowchart-全景流程图.svg': ${JSON.stringify(FLOW_SVG)},
  })
  const store = window.__mrStore
  store.getState().closeFolder()
  store.getState().newFile()
  store.setState({ rootHandle: null, rootName: null, relPath: null, relPathRoot: null })
  store.getState().openFile('README.md', ${JSON.stringify(K_MD)}, null)
  store.getState().openFolder(window.__t003.k)
  await new Promise((r) => setTimeout(r, 1500))
  return true
})()`)
const snapK = await imageSnap()
results.push(['K 嵌套 team/README.md + 相对图片 → 授权仓库根后认领路径并显示图片',
  snapK.relPath === 'team/README.md' && snapK.relPathRootIsRoot && snapK.rootKey === 'k'
  && snapK.hasImg && snapK.imgWidth > 0 && snapK.placeholder === '',
  JSON.stringify(snapK)])

// —— 场景 L：真实拖入 README → 只授权图片目录不误认领 README（relPath 保持 null）；切回仓库根则认领 ——
const dropL = await evaluate(`(async () => {
  await window.__t003MakeRoot('l', {
    'README.md': ${JSON.stringify(H_MD)},
    'docs-文档/flowchart-全景流程图.svg': ${JSON.stringify(FLOW_SVG)},
  })
  const store = window.__mrStore
  store.getState().closeFolder()
  store.getState().newFile()
  store.setState({ rootHandle: null, rootName: null, relPath: null, relPathRoot: null })
  const dt = new DataTransfer()
  dt.items.add(new File([${JSON.stringify(H_MD)}], 'README.md', { type: 'text/markdown' }))
  document.querySelector('.h-screen').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
  await new Promise((r) => setTimeout(r, 600))
  window.__t004.docsL = await window.__t003.l.getDirectoryHandle('docs-文档')
  window.__t004.rootL = window.__t003.l
  store.getState().openFolder(window.__t004.docsL)
  await new Promise((r) => setTimeout(r, 1500))
  const s = store.getState()
  const img = document.querySelector('img.md-image')
  return {
    fileName: s.fileName, relPath: s.relPath, relPathRootNull: s.relPathRoot === null,
    rootKey: Object.keys(window.__t003).find((k) => window.__t003[k] === s.rootHandle) || null,
    rootName: s.rootName,
    hasImg: !!img, imgWidth: img ? img.naturalWidth : 0,
    placeholder: (document.querySelector('.md-image-placeholder') || {}).innerText || '',
  }
})()`)
await evaluate(`(async () => {
  window.__mrStore.getState().openFolder(window.__t004.rootL)
  await new Promise((r) => setTimeout(r, 1500))
  return true
})()`)
const snapL = await imageSnap()
results.push(['L 拖入 + 只授权图片目录：图片显示且不误认领 README；再授权仓库根 → 认领成功',
  dropL.fileName === 'README.md' && dropL.relPath === null && dropL.relPathRootNull && dropL.rootName === 'docs-文档'
  && dropL.hasImg && dropL.imgWidth > 0 && dropL.placeholder === ''
  && snapL.relPath === 'README.md' && snapL.relPathRootIsRoot && snapL.rootKey === 'l'
  && snapL.hasImg && snapL.imgWidth > 0 && snapL.placeholder === '',
  JSON.stringify({ dropL, snapL })])

console.log('\n===== 验收结果 =====')
for (const [name, ok, detail] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}\n      ${detail}`)
// 既有现象：MarkdownImage 占位卡用 <div>，被 react-markdown 包在 <p> 里会触发 React 嵌套警告（本单不改该组件）
const realErrors = consoleErrors.filter((msg) => !(msg.includes('validateDOMNesting') && msg.includes('MarkdownImage')))
if (realErrors.length) console.log('\n页面报错:\n' + realErrors.join('\n'))
if (realErrors.length < consoleErrors.length) console.log('\n已忽略既有 MarkdownImage 占位卡 <div> 嵌在 <p> 的 React 嵌套警告（非本单引入）')
const failed = results.filter(([, ok]) => !ok)
console.log(`\n合计 ${results.length} 项，失败 ${failed.length} 项`)

ws.close()
chrome.kill()
process.exit(failed.length === 0 && realErrors.length === 0 ? 0 : 1)
