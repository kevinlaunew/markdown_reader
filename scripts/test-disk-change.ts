// 磁盘新鲜度的判定规则（回归测试）
//   node --test scripts/test-disk-change.ts
// 起因：看 md 时文件被外部更新，再切回来没有任何「已更新 / 已过时」提示。
import assert from 'node:assert/strict'
import test from 'node:test'
import { compareDisk, isNoticeSuppressed, noticeKey } from '../src/lib/diskChange.ts'
import { imagePathCandidates } from '../src/lib/localImage.ts'

const OLD = '# 旧内容\n'
const NEW = '# 新内容\n'

test('磁盘没变 → none', () => {
  const v = compareDisk({ baseline: OLD, editor: OLD, dirty: false, disk: OLD })
  assert.equal(v, 'none')
})

test('从未和磁盘对齐过 → none（无从判断，不误报）', () => {
  const v = compareDisk({ baseline: null, editor: OLD, dirty: false, disk: NEW })
  assert.equal(v, 'none')
})

test('磁盘变了、编辑器没改动 → updated（可自动刷新）', () => {
  const v = compareDisk({ baseline: OLD, editor: OLD, dirty: false, disk: NEW })
  assert.equal(v, 'updated')
})

test('磁盘变了、编辑器有未保存改动 → conflict（必须问用户）', () => {
  const v = compareDisk({ baseline: OLD, editor: '# 我改的\n', dirty: true, disk: NEW })
  assert.equal(v, 'conflict')
})

test('编辑器内容已等于磁盘新内容 → none（不提示过时）', () => {
  const v = compareDisk({ baseline: OLD, editor: NEW, dirty: true, disk: NEW })
  assert.equal(v, 'none')
})

test('dirty 标记丢了但编辑器内容不是基线 → 仍判 conflict，不自动覆盖', () => {
  const v = compareDisk({ baseline: OLD, editor: '# 别的\n', dirty: false, disk: NEW })
  assert.equal(v, 'conflict')
})

// —— 按相对路径读磁盘（真实代码路径，用假句柄跑）——
import { findFileByContent, getFileByPath, readFileByPath } from '../src/lib/folder.ts'

function fakeRoot(tree: Record<string, string>) {
  const file = (text: string) => ({
    getFile: async () => new File([text], 'x.md', { lastModified: 1700000000000 }),
  })
  const dir = (prefix: string): unknown => ({
    kind: 'directory',
    getFileHandle: async (name: string) => {
      const key = prefix ? `${prefix}/${name}` : name
      if (!(key in tree)) { const e = new Error('nope'); e.name = 'NotFoundError'; throw e }
      return file(tree[key])
    },
    getDirectoryHandle: async (name: string) => {
      const key = prefix ? `${prefix}/${name}` : name
      const hasChild = Object.keys(tree).some((k) => k.startsWith(key + '/'))
      if (!hasChild) { const e = new Error('nope'); e.name = 'NotFoundError'; throw e }
      return dir(key)
    },
  })
  return dir('') as FileSystemDirectoryHandle
}

test('相对路径多级目录能读到文本与 lastModified', async () => {
  const root = fakeRoot({ 'a/b/c.md': '# c\n' })
  const file = await getFileByPath(root, 'a/b/c.md')
  assert.equal(await file.text(), '# c\n')
  assert.equal(file.lastModified, 1700000000000)
})

test('readFileByPath 仍返回文本（旧调用点不变）', async () => {
  const root = fakeRoot({ 'a/b/c.md': '# c\n' })
  assert.equal(await readFileByPath(root, 'a/b/c.md'), '# c\n')
})

test('路径不存在时抛 NotFoundError（上层据此判「已失效」）', async () => {
  const root = fakeRoot({ 'a/b/c.md': '# c\n' })
  await assert.rejects(() => getFileByPath(root, 'a/gone.md'), (e: Error & { name?: string }) => e.name === 'NotFoundError')
})

test('「知道了」按掉的提示按 kind+文件名 记住，不会被定时检查弹回来', () => {
  const key = noticeKey('stale', 'note.md')
  assert.equal(key, 'stale:note.md')
  assert.equal(isNoticeSuppressed(key, 'stale', 'note.md'), true)
  // 换了原因或换了文件都要重新提示
  assert.equal(isNoticeSuppressed(key, 'unreadable', 'note.md'), false)
  assert.equal(isNoticeSuppressed(key, 'stale', 'other.md'), false)
  assert.equal(isNoticeSuppressed(null, 'stale', 'note.md'), false)
})

// —— findFileByContent：只认同名 + 内容一致 + 唯一命中（同名文件串台回归）——
function fakeTree(tree: Record<string, string>) {
  const dir = (prefix: string): unknown => ({
    kind: 'directory',
    name: prefix ? prefix.split('/').pop() : 'root',
    async *entries() {
      const seen = new Set<string>()
      for (const key of Object.keys(tree)) {
        if (prefix && !key.startsWith(prefix + '/')) continue
        const rest = prefix ? key.slice(prefix.length + 1) : key
        const [head, ...tail] = rest.split('/')
        if (!head || seen.has(head)) continue
        seen.add(head)
        const childPath = prefix ? `${prefix}/${head}` : head
        if (tail.length > 0) {
          yield [head, dir(childPath)]
        } else {
          yield [head, {
            kind: 'file',
            name: head,
            getFile: async () => new File([tree[key]], head, { lastModified: 1700000000000 }),
          }]
        }
      }
    },
  })
  return dir('') as FileSystemDirectoryHandle
}

test('findFileByContent：同名异内容（根目录里只有这一份）也不认领 → null', async () => {
  const root = fakeTree({ 'cat-dog-pets/README.md': '# 猫狗伙伴\n' })
  assert.equal(await findFileByContent(root, 'README.md', '# 精简版一人研发团队\n'), null)
})

test('findFileByContent：同名同内容唯一命中 → 返回它的路径', async () => {
  const root = fakeTree({ 'solo-dev-team/README.md': '# 团队\n', 'other/README.md': '# 别的\n' })
  assert.equal(await findFileByContent(root, 'README.md', '# 团队\n'), 'solo-dev-team/README.md')
})

test('findFileByContent：多个同名且内容都一致 → 不认领（无法确定是哪一份）', async () => {
  const root = fakeTree({ 'a/README.md': '# 同\n', 'b/README.md': '# 同\n' })
  assert.equal(await findFileByContent(root, 'README.md', '# 同\n'), null)
})

test('findFileByContent：多个同名只有一份内容一致 → 返回那一份', async () => {
  const root = fakeTree({ 'a/README.md': '# 甲\n', 'b/README.md': '# 乙\n' })
  assert.equal(await findFileByContent(root, 'README.md', '# 乙\n'), 'b/README.md')
})

// —— imagePathCandidates：授权图片所在文件夹时的路径后缀回退 ——
test('imagePathCandidates：无 relPath 时，相对路径先原样再逐级去掉前导目录', () => {
  assert.deepEqual(imagePathCandidates('docs-文档/flowchart-全景流程图.svg', null), [
    ['docs-文档', 'flowchart-全景流程图.svg'],
    ['flowchart-全景流程图.svg'],
  ])
})

test('imagePathCandidates：md 在子目录时先拼 md 目录，再列后缀候选', () => {
  assert.deepEqual(imagePathCandidates('docs/a.png', 'team/README.md'), [
    ['team', 'docs', 'a.png'],
    ['docs', 'a.png'],
    ['a.png'],
  ])
})

test('imagePathCandidates：../ 先规范化，候选仍限制在授权根内', () => {
  assert.deepEqual(imagePathCandidates('../docs/a.png', 'team/README.md'), [
    ['docs', 'a.png'],
    ['a.png'],
  ])
})

test('imagePathCandidates：绝对路径相对授权根解析，也列后缀', () => {
  assert.deepEqual(imagePathCandidates('/a/b/c.png', 'team/README.md'), [
    ['a', 'b', 'c.png'],
    ['b', 'c.png'],
    ['c.png'],
  ])
})

test('imagePathCandidates：URL 编码、query/hash 与空路径边界', () => {
  assert.deepEqual(imagePathCandidates('docs/%E6%96%87%E6%A1%A3/a.png?v=1#x', null), [
    ['docs', '文档', 'a.png'],
    ['文档', 'a.png'],
    ['a.png'],
  ])
  assert.deepEqual(imagePathCandidates('', null), [])
  assert.deepEqual(imagePathCandidates('..', null), [])
  assert.deepEqual(imagePathCandidates('./a.png', null), [['a.png']])
})
