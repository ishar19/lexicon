/**
 * Tiny promise wrapper over IndexedDB. Everything lives on the user's machine:
 * document blobs, annotations, notes, links, extracted text and settings.
 */
import type { Annotation, DocMeta, DocText, Link, Note } from './types'

const DB_NAME = 'lexicon'
const DB_VERSION = 1

export type StoreName = 'docs' | 'blobs' | 'annotations' | 'notes' | 'links' | 'text' | 'kv'

let dbp: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs')
      if (!db.objectStoreNames.contains('annotations')) {
        const s = db.createObjectStore('annotations', { keyPath: 'id' })
        s.createIndex('docId', 'docId')
      }
      if (!db.objectStoreNames.contains('notes')) {
        const s = db.createObjectStore('notes', { keyPath: 'id' })
        s.createIndex('docId', 'docId')
      }
      if (!db.objectStoreNames.contains('links')) db.createObjectStore('links', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('text')) db.createObjectStore('text', { keyPath: 'docId' })
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbp
}

async function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  const db = await open()
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode)
    const s = t.objectStore(store)
    let req: IDBRequest | void
    try { req = fn(s) } catch (e) { reject(e); return }
    t.oncomplete = () => resolve((req && 'result' in (req as IDBRequest) ? (req as IDBRequest).result : undefined) as T)
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error)
  })
}

export const dbGet = <T>(store: StoreName, key: IDBValidKey) => tx<T>(store, 'readonly', (s) => s.get(key))
export const dbAll = <T>(store: StoreName) => tx<T[]>(store, 'readonly', (s) => s.getAll())
export const dbPut = (store: StoreName, value: any, key?: IDBValidKey) =>
  tx<void>(store, 'readwrite', (s) => (key !== undefined ? s.put(value, key) : s.put(value)))
export const dbDel = (store: StoreName, key: IDBValidKey) => tx<void>(store, 'readwrite', (s) => s.delete(key))
export const dbClear = (store: StoreName) => tx<void>(store, 'readwrite', (s) => s.clear())

export async function dbPutMany(store: StoreName, values: any[]) {
  if (!values.length) return
  const db = await open()
  return new Promise<void>((resolve, reject) => {
    const t = db.transaction(store, 'readwrite')
    const s = t.objectStore(store)
    for (const v of values) s.put(v)
    t.oncomplete = () => resolve()
    t.onerror = () => reject(t.error)
  })
}

export async function dbDelWhere(store: StoreName, pred: (v: any) => boolean) {
  const db = await open()
  return new Promise<number>((resolve, reject) => {
    const t = db.transaction(store, 'readwrite')
    const s = t.objectStore(store)
    let n = 0
    const cur = s.openCursor()
    cur.onsuccess = () => {
      const c = cur.result
      if (!c) return
      if (pred(c.value)) { c.delete(); n++ }
      c.continue()
    }
    t.oncomplete = () => resolve(n)
    t.onerror = () => reject(t.error)
  })
}

/* ---------- typed helpers ---------- */

export const loadAll = async () => {
  const [docs, annotations, notes, links] = await Promise.all([
    dbAll<DocMeta>('docs'),
    dbAll<Annotation>('annotations'),
    dbAll<Note>('notes'),
    dbAll<Link>('links'),
  ])
  return { docs, annotations, notes, links }
}

export const getBlob = (docId: string) => dbGet<Blob>('blobs', docId)
export const putBlob = (docId: string, blob: Blob) => dbPut('blobs', blob, docId)
export const getText = (docId: string) => dbGet<DocText>('text', docId)
export const putText = (t: DocText) => dbPut('text', t)
export const allText = () => dbAll<DocText>('text')

export const getKV = <T>(k: string) => dbGet<T>('kv', k)
export const setKV = (k: string, v: any) => dbPut('kv', v, k)

export async function estimateStorage() {
  try {
    const e = await navigator.storage?.estimate?.()
    return { usage: e?.usage ?? 0, quota: e?.quota ?? 0 }
  } catch { return { usage: 0, quota: 0 } }
}

export async function wipeDoc(docId: string) {
  await Promise.all([
    dbDel('docs', docId),
    dbDel('blobs', docId),
    dbDel('text', docId),
    dbDelWhere('annotations', (a) => a.docId === docId),
    dbDelWhere('notes', (n) => n.docId === docId),
  ])
}

export async function wipeAll() {
  for (const s of ['docs', 'blobs', 'annotations', 'notes', 'links', 'text'] as StoreName[]) await dbClear(s)
}
