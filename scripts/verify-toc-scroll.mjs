// 验收脚本（headless Chrome + CDP）：T-005 含公式文档点目录跳转后整页被滚高、底部露白
// 用法：npm run verify:toc
// 前提：dev 容器在 http://localhost:8080 跑着（docker compose -f docker-compose.dev.yml up -d）
// 断言：含 KaTeX 公式的文档在预览/分屏下 documentElement.scrollHeight <= innerHeight；
//       点目录条目只滚预览容器、window.scrollY === 0、工具栏留在视口顶部；无公式/空文档/编辑模式同样不可滚。
import { spawn } from 'node:child_process'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PORT = 9337
const APP_URL = 'http://localhost:8080/'
const PROFILE = '/tmp/mr-toc-scroll-profile'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const FILLER = Array.from({ length: 60 }, (_, i) => `段落 ${i + 1}：填充内容用于让预览容器产生滚动。`).join('\n\n')
const FORMULA_DOC = [
  '# 验收演示文档',
  '',
  '用于 T-005 回归：目录跳转后整页不能被滚高、不能露白。',
  '',
  '## 1. 列表',
  '',
  '- 项一',
  '- 项二',
  '',
  '## 2. 表格',
  '',
  '| 列 A | 列 B |',
  '| --- | --- |',
  '| 1 | 2 |',
  '',
  '## 3. 代码',
  '',
  '```js',
  'const a = 1',
  '```',
  '',
  '## 4. 公式',
  '',
  '行内公式 $E = mc^2$。',
  '',
  '$$',
  '\\int_0^1 x^2 \\, dx = \\frac{1}{3}',
  '$$',
  '',
  '## 5. 长文',
  '',
  FILLER,
  '',
  '## 6. 引用',
  '',
  '> 引用一段。',
  '',
].join('\n')
const PLAIN_DOC = [
  '# 无公式文档',
  '',
  '## 小节一',
  '',
  FILLER,
  '',
  '## 小节二',
  '',
  '结尾。',
  '',
].join('\n')

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
  '--window-size=1280,820',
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

let ready = false
for (let i = 0; i < 80; i++) {
  ready = await evaluate(`!!document.querySelector('.sidebar')`)
  if (ready) break
  await sleep(250)
}
if (!ready) { console.error('FAIL: 应用没起来'); ws.close(); chrome.kill(); process.exit(1) }

const results = []

async function snapshot() {
  return evaluate(`(() => {
    const scroller = document.getElementById('preview-content')?.parentElement || null
    const toolbar = document.querySelector('.toolbar-btn')
    return {
      innerHeight: window.innerHeight,
      docScrollHeight: document.documentElement.scrollHeight,
      bodyScrollHeight: document.body.scrollHeight,
      scrollY: window.scrollY,
      toolbarTop: toolbar ? toolbar.getBoundingClientRect().top : null,
      scrollerTop: scroller ? scroller.scrollTop : null,
      scrollerScrollHeight: scroller ? scroller.scrollHeight : null,
      scrollerClientHeight: scroller ? scroller.clientHeight : null,
      hasPreview: !!document.getElementById('preview-content'),
      katexCount: document.querySelectorAll('#preview-content .katex').length,
      tocPanel: !!document.querySelector('.toc-panel'),
      tocItems: [...document.querySelectorAll('.toc-item')].map(e => e.textContent),
      headingIds: [...document.querySelectorAll('#preview-content h1, #preview-content h2, #preview-content h3, #preview-content h4')]
        .map(e => ({ id: e.id, text: e.textContent })),
    }
  })()`)
}

async function openDoc(name, markdown) {
  await evaluate(`(async () => {
    window.__mdStore.getState().openFile(${JSON.stringify(name)}, ${JSON.stringify(markdown)}, null)
    await new Promise((r) => setTimeout(r, 700))
    return true
  })()`)
}

async function clickViewMode(label) {
  await evaluate(`(() => {
    const btn = [...document.querySelectorAll('.view-mode-btn')].find(b => b.title === ${JSON.stringify(label)})
    btn?.click()
    return !!btn
  })()`)
  await sleep(350)
}

async function clickTocButton(open) {
  const snap = await snapshot()
  if (snap.tocPanel === open) return true
  await evaluate(`(() => {
    const btn = [...document.querySelectorAll('.toolbar-btn')].find(b => b.title === '目录导航')
    btn?.click()
    return !!btn
  })()`)
  await sleep(350)
  return true
}

async function clickTocItem(index) {
  const ok = await evaluate(`(() => {
    const items = [...document.querySelectorAll('.toc-item')]
    items[${index}]?.click()
    return !!items[${index}]
  })()`)
  await sleep(1200) // 等 smooth 滚动结束
  return ok
}

/** 目标标题是否落在预览容器可视区内（±6px 容差） */
async function headingVisible(id) {
  return evaluate(`(() => {
    const scroller = document.getElementById('preview-content')?.parentElement
    const el = document.getElementById(${JSON.stringify(id)})
    if (!scroller || !el) return false
    const s = scroller.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    return r.top >= s.top - 6 && r.top <= s.bottom - 6
  })()`)
}

const pageLocked = (s) => s.docScrollHeight <= s.innerHeight && s.bodyScrollHeight <= s.innerHeight && s.scrollY === 0
const lockDetail = (s) => `innerHeight=${s.innerHeight} docScrollHeight=${s.docScrollHeight} bodyScrollHeight=${s.bodyScrollHeight} scrollY=${s.scrollY}`

// —— 场景 1：含公式文档（分屏）——
await openDoc('toc-scroll.md', FORMULA_DOC)
await clickViewMode('分屏')
let s = await snapshot()
results.push(['1 公式文档（分屏）：KaTeX 已渲染且整页未被撑高',
  s.katexCount >= 2 && pageLocked(s),
  `katex=${s.katexCount} ${lockDetail(s)}`])

// —— 场景 2：打开目录，条目与标题对应 ——
await clickTocButton(true)
s = await snapshot()
const allHeadingIds = s.headingIds.every((h) => /^heading-\d+$/.test(h.id))
const tocMatchesHeadings = s.tocItems.length === 7 && s.headingIds.length === 7
  && s.tocItems.every((t, i) => t === s.headingIds[i].text)
results.push(['2 打开目录：面板出现、7 条条目与标题一一对应（锚点 id 未回归）',
  s.tocPanel && tocMatchesHeadings && allHeadingIds,
  `panel=${s.tocPanel} items=${JSON.stringify(s.tocItems)} ids=${JSON.stringify(s.headingIds.map(h => h.id))}`])

// —— 场景 3：点「4. 公式」——
const formulaIdx = s.tocItems.indexOf('4. 公式')
const formulaHeadingId = s.headingIds[formulaIdx]?.id
const clickedFormula = await clickTocItem(formulaIdx)
s = await snapshot()
const formulaVisible = await headingVisible(formulaHeadingId)
const formulaScrollTop = s.scrollerTop
results.push(['3 点目录「4. 公式」：预览容器滚到位，window 未滚，工具栏仍在视口顶部',
  clickedFormula && formulaIdx === 4 && s.scrollerTop > 0 && pageLocked(s) && s.toolbarTop >= 0 && formulaVisible,
  `scrollerTop=${s.scrollerTop} toolbarTop=${s.toolbarTop} headingVisible=${formulaVisible} ${lockDetail(s)}`])

// —— 场景 4：点第一条回顶 ——
const firstHeadingId = s.headingIds[0]?.id
await clickTocItem(0)
s = await snapshot()
const firstVisible = await headingVisible(firstHeadingId)
results.push(['4 点目录首条「验收演示文档」：预览容器回到顶部标题处，window 仍不滚',
  s.scrollerTop < formulaScrollTop && pageLocked(s) && firstVisible,
  `scrollerTop=${formulaScrollTop}->${s.scrollerTop} headingVisible=${firstVisible} ${lockDetail(s)}`])

// —— 场景 5：点最后一条 ——
const lastIdx = s.tocItems.length - 1
const lastHeadingId = s.headingIds[lastIdx]?.id
await clickTocItem(lastIdx)
s = await snapshot()
const lastVisible = await headingVisible(lastHeadingId)
results.push(['5 点目录末条「6. 引用」：预览容器滚下去，window 仍不滚',
  s.scrollerTop > 0 && pageLocked(s) && lastVisible,
  `scrollerTop=${s.scrollerTop} headingVisible=${lastVisible} ${lockDetail(s)}`])

// —— 场景 6：预览模式 ——
await clickViewMode('预览')
s = await snapshot()
results.push(['6 切「预览」模式：页面仍不可滚，公式仍在',
  pageLocked(s) && s.katexCount >= 2 && s.docScrollHeight <= s.innerHeight,
  `katex=${s.katexCount} ${lockDetail(s)}`])

// —— 场景 7：编辑模式 ——
await clickViewMode('编辑')
s = await snapshot()
results.push(['7 切「编辑」模式：预览卸载，页面不可滚',
  !s.hasPreview && pageLocked(s),
  `hasPreview=${s.hasPreview} ${lockDetail(s)}`])

// —— 场景 8：切回分屏，目录与条目仍在 ——
await clickViewMode('分屏')
s = await snapshot()
results.push(['8 切回「分屏」：页面不可滚，目录面板与 7 条条目仍在',
  pageLocked(s) && s.tocPanel && s.tocItems.length === 7 && s.katexCount >= 2,
  `panel=${s.tocPanel} items=${s.tocItems.length} katex=${s.katexCount} ${lockDetail(s)}`])

// —— 场景 9：无公式文档 ——
await openDoc('plain.md', PLAIN_DOC)
s = await snapshot()
const plainAligned = s.tocItems.length === s.headingIds.length && s.headingIds.length >= 3
const plainScrollBefore = s.scrollerTop
await clickTocItem(s.tocItems.length - 1)
const s2 = await snapshot()
results.push(['9 无公式文档：页面不可滚，目录条目与标题对应且点击只滚预览容器',
  pageLocked(s) && plainAligned && s2.scrollerTop > plainScrollBefore && pageLocked(s2),
  `items=${s.tocItems.length} headings=${s.headingIds.length} scrollerTop=${plainScrollBefore}->${s2.scrollerTop} ${lockDetail(s2)}`])

// —— 场景 10：空文档 ——
await openDoc('empty.md', '')
s = await snapshot()
results.push(['10 空文档：页面不可滚，目录面板清空',
  pageLocked(s) && s.hasPreview && !s.tocPanel,
  `panel=${s.tocPanel} ${lockDetail(s)}`])

// —— 场景 11：导出菜单仍可展开、页面仍不可滚（全局 overflow:hidden 回归）——
await openDoc('toc-scroll.md', FORMULA_DOC)
const exportOpened = await evaluate(`(() => {
  const btn = [...document.querySelectorAll('.toolbar-btn')].find(b => b.title === '导出')
  btn?.click()
  return !!btn
})()`)
await sleep(300)
const exportState = await evaluate(`(() => {
  const text = document.body.innerText
  return { hasHtml: text.includes('导出 HTML'), hasPdf: text.includes('导出 PDF') }
})()`)
s = await snapshot()
results.push(['11 导出菜单可展开（含导出 HTML / 导出 PDF），页面仍不可滚',
  exportOpened && exportState.hasHtml && exportState.hasPdf && pageLocked(s),
  `exportOpened=${exportOpened} hasHtml=${exportState.hasHtml} hasPdf=${exportState.hasPdf} ${lockDetail(s)}`])

console.log('\n===== 验收结果（T-005 目录跳转整页露白）=====')
for (const [name, ok, detail] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}\n      ${detail}`)
const realErrors = consoleErrors.filter((msg) => !(msg.includes('validateDOMNesting') && msg.includes('MarkdownImage')))
if (realErrors.length) console.log('\n页面报错:\n' + realErrors.join('\n'))
if (realErrors.length < consoleErrors.length) console.log('\n已忽略既有 MarkdownImage 占位卡 <div> 嵌在 <p> 的 React 嵌套警告（非本单引入）')
const failed = results.filter(([, ok]) => !ok)
console.log(`\n合计 ${results.length} 项，失败 ${failed.length} 项`)

ws.close()
chrome.kill()
process.exit(failed.length === 0 && realErrors.length === 0 ? 0 : 1)