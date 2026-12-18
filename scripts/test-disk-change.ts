// 磁盘新鲜度的判定规则（回归测试）
//   node --test scripts/test-disk-change.ts
// 起因：看 md 时文件被外部更新，再切回来没有任何「已更新 / 已过时」提示。
import assert from 'node:assert/strict'
import test from 'node:test'
import { compareDisk, isNoticeSuppressed, noticeKey } from '../src/lib/diskChange.ts'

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
import { getFileByPath, readFileByPath } from '../src/lib/folder.ts'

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
