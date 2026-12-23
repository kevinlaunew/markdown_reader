// 目录（TOC）提取回归测试
//   node --test scripts/test-toc.ts
// 起因：点「目录导航」面板不出现——标题目录在渲染时侧录、又被另一条 effect 提前清空，
// 回传永远是空数组。现在改为从原文解析，这里锁住提取规则。
import assert from 'node:assert/strict'
import test from 'node:test'
import { collectToc, headingId } from '../src/lib/toc.ts'

const DOC = [
  '# 一级标题',
  '',
  '正文',
  '',
  '## 二级 `code`',
  '',
  '```js',
  '# 代码块里的井号不是标题',
  '',
  '## 也不是标题',
  '```',
  '',
  '### 三级 *斜体*',
  '',
  '#### 四级',
  '',
  '##### 五级不收',
  '',
].join('\n')

test('带标题的文档 → 按顺序提取 h1–h4，代码块内的不算', () => {
  const items = collectToc(DOC)
  assert.deepEqual(items.map((i) => [i.level, i.text]), [
    [1, '一级标题'],
    [2, '二级 code'],
    [3, '三级 斜体'],
    [4, '四级'],
  ])
})

test('每个标题的 id 唯一，且由标题在原文中的 offset 决定', () => {
  const items = collectToc(DOC)
  assert.equal(new Set(items.map((i) => i.id)).size, items.length)
  const first = collectToc('# 开头\n\n## 第二个\n')
  assert.equal(first[0].id, headingId({ position: { start: { offset: 0 } } }))
  assert.equal(first[0].id, 'heading-0')
  // 与 react-markdown 给到标题组件的 node.position.start.offset 是同一套坐标
  assert.equal(first[1].id, headingId({ position: { start: { offset: '# 开头\n\n'.length } } }))
})

test('没有标题 → 空数组（切到无标题文档时父组件会把旧目录清掉）', () => {
  assert.deepEqual(collectToc('只有正文\n\n- 列表项\n'), [])
  assert.deepEqual(collectToc(''), [])
})

test('引用块里的标题也能进目录', () => {
  const items = collectToc('> ## 引用里的标题\n')
  assert.deepEqual(items.map((i) => [i.level, i.text]), [[2, '引用里的标题']])
})