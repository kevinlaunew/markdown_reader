// 记住用户授权过的文件夹句柄（IndexedDB 能存 FileSystemHandle）。
// 下次打开应用时先问一次权限：已授权就直接用，需要授权就弹一次「允许」，不用再选目录。

const DB_NAME = 'markdown-reader'
const STORE = 'handles'
const KEY = 'root'

type PermissionLike = 'granted' | 'prompt' | 'denied'

interface PermissionCapable {
  queryPermission?: (desc: { mode: 'read' }) => Promise<PermissionLike>
  requestPermission?: (desc: { mode: 'read' }) => Promise<PermissionLike>
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function saveRootHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(handle, KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    /* 无痕模式或浏览器不支持，忽略即可 */
  }
}

export async function loadRootHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openDb()
    return await new Promise<FileSystemDirectoryHandle | null>((resolve) => {
      const tx = db.transaction(STORE, 'readonly')
      const request = tx.objectStore(STORE).get(KEY)
      request.onsuccess = () => resolve((request.result as FileSystemDirectoryHandle) || null)
      request.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

export async function clearRootHandle(): Promise<void> {
  try {
    const db = await openDb()
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  } catch {
    /* ignore */
  }
}

/** 不弹窗，只查当前权限；浏览器不支持时按已授权处理。 */
export async function queryRootPermission(handle: FileSystemDirectoryHandle): Promise<PermissionLike> {
  const capable = handle as unknown as PermissionCapable
  if (typeof capable.queryPermission !== 'function') return 'granted'
  try {
    return await capable.queryPermission({ mode: 'read' })
  } catch {
    return 'prompt'
  }
}

/** 必须在用户手势里调用，浏览器会弹一次「允许访问」而不是目录选择框。 */
export async function requestRootPermission(handle: FileSystemDirectoryHandle): Promise<PermissionLike> {
  const capable = handle as unknown as PermissionCapable
  if (typeof capable.requestPermission !== 'function') return 'granted'
  try {
    return await capable.requestPermission({ mode: 'read' })
  } catch {
    return 'denied'
  }
}
