// 验收脚本（headless Chrome + CDP）：验证「文件在磁盘上被改过，回到页面能被发现」
// 用法：npm run verify:disk
// 前提：dev 容器在 http://localhost:8080 跑着（docker compose -f docker-compose.dev.yml up -d）
// 覆盖七种情况：聚焦自动刷新、冲突不覆盖、点按钮才覆盖、侧栏点开同一文件、文件被删失效、
// 无来源缓存提示、保存后基线跟上、以及「谁都不点只等轮询」（后台改文件的真实场景）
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

console.log('\n===== 验收结果 =====')
for (const [name, ok, detail] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}\n      ${detail}`)
if (consoleErrors.length) console.log('\n页面报错:\n' + consoleErrors.join('\n'))
const failed = results.filter(([, ok]) => !ok)
console.log(`\n合计 ${results.length} 项，失败 ${failed.length} 项`)

ws.close()
chrome.kill()
process.exit(failed.length === 0 && consoleErrors.length === 0 ? 0 : 1)
