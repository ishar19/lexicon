import { create } from 'zustand'
import { dbDel, dbPut, getBlob, getKV, getText, loadAll, putBlob, putText, setKV, wipeDoc } from './db'
import type { Annotation, Anchor, DocMeta, Link, Note, Outline, RefTarget, Settings } from './types'
import { DEFAULT_SETTINGS } from './types'
import { uid } from './util'

export type Tool = 'select' | 'highlight' | 'underline' | 'strike' | 'area' | 'ink' | 'erase'
export type LeftPanel = 'library' | 'outline' | 'thumbs' | 'anns' | 'search' | 'notes' | 'links' | 'info' | null
export type MainView = 'library' | 'reader' | 'graph'

export interface JumpCmd {
  nonce: number
  page?: number
  section?: number
  href?: string
  anchor?: Anchor
  annId?: string
  progress?: number
  highlightQuery?: string
}

export interface Toast { id: string; msg: string; kind?: 'ok' | 'err'; action?: { label: string; run: () => void } }

/**
 * Undo is a stack of inverse operations rather than snapshots of the whole
 * library, so it stays cheap with thousands of annotations. Entries sharing a
 * `key` inside COALESCE_MS merge into one step — typing a note, or the several
 * annotations one multi-page selection creates, undo as a single action.
 */
export interface HistoryEntry {
  label: string
  at: number
  key?: string
  undo: () => void
  redo: () => void
}

const HISTORY_MAX = 150
const COALESCE_MS = 1400

/** doc fields written by reading itself — never worth an undo step */
const TRANSIENT_DOC_FIELDS = new Set(['location', 'progress', 'openedAt', 'readingSeconds', 'pageCount', 'mtimeMs'])

interface ReaderRuntime {
  loading: boolean
  error?: string
  page: number
  pageCount: number
  outline: Outline[]
  label: string
  progress: number
  zoomLevel: number
  /** in-document search, shared between the search panel and the readers */
  searchQuery?: string
  searchOpts?: { caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean }
  /** text the reader should start reading aloud */
  speakFrom?: string
  /** flow readers report their section here */
  section?: number
  sectionCount?: number
  /** pdf page rotation in degrees */
  rotation?: number
}

interface AppState {
  ready: boolean
  docs: DocMeta[]
  anns: Annotation[]
  notes: Note[]
  links: Link[]
  settings: Settings

  view: MainView
  activeDocId: string | null
  compareDocId: string | null
  leftPanel: LeftPanel
  notesOpen: boolean
  focusMode: boolean
  activeAnnId: string | null
  activeNoteId: string | null
  tool: Tool
  color: string
  toasts: Toast[]
  /** when set, the next annotation/note click completes a cross-reference */
  linkSource: RefTarget | null
  jump: JumpCmd | null
  reader: ReaderRuntime
  modal: null | { kind: string; payload?: any }
  history: { past: HistoryEntry[]; future: HistoryEntry[] }

  init: () => Promise<void>
  set: <K extends keyof AppState>(patch: Pick<AppState, K> | Partial<AppState>) => void
  patchSettings: (p: Partial<Settings>) => void

  /* raw writes used by undo/redo — they never touch history themselves */
  _putAnn: (a: Annotation) => void
  _delAnn: (id: string) => void
  _putNote: (n: Note) => void
  _delNote: (id: string) => void
  _putLink: (l: Link) => void
  _delLink: (id: string) => void
  _putDoc: (d: DocMeta) => void

  record: (e: Omit<HistoryEntry, 'at'> & { at?: number }) => void
  undo: () => void
  redo: () => void
  revert: (e: HistoryEntry) => void

  addDoc: (d: DocMeta) => void
  updateDoc: (id: string, p: Partial<DocMeta>) => void
  deleteDoc: (id: string) => Promise<void>

  addAnn: (
    a: Omit<Annotation, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Annotation, 'id'>>,
    opts?: { group?: string },
  ) => Annotation
  updateAnn: (id: string, p: Partial<Annotation>) => void
  deleteAnn: (id: string) => void

  addNote: (n?: Partial<Note>) => Note
  updateNote: (id: string, p: Partial<Note>) => void
  deleteNote: (id: string) => void

  addLink: (from: RefTarget, to: RefTarget, kind?: string, note?: string) => Link | null
  deleteLink: (id: string) => void

  openDoc: (id: string, opts?: { compare?: boolean }) => void
  jumpTo: (cmd: Omit<JumpCmd, 'nonce'>) => void
  toast: (msg: string, kind?: 'ok' | 'err', action?: Toast['action']) => void
  dropToast: (id: string) => void
  setReader: (p: Partial<ReaderRuntime>) => void
  startLink: (t: RefTarget) => void
}

let saveTimer: any
const saveSettings = (s: Settings) => {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => setKV('settings', s), 200)
}

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  docs: [],
  anns: [],
  notes: [],
  links: [],
  settings: DEFAULT_SETTINGS,

  view: 'library',
  activeDocId: null,
  compareDocId: null,
  leftPanel: 'outline',
  notesOpen: true,
  focusMode: false,
  activeAnnId: null,
  activeNoteId: null,
  tool: 'select',
  color: 'yellow',
  toasts: [],
  linkSource: null,
  jump: null,
  modal: null,
  reader: { loading: false, page: 1, pageCount: 0, outline: [], label: '', progress: 0, zoomLevel: 1, searchQuery: '' },
  history: { past: [], future: [] },

  async init() {
    const [{ docs, annotations, notes, links }, saved] = await Promise.all([loadAll(), getKV<Settings>('settings')])
    const settings = { ...DEFAULT_SETTINGS, ...(saved || {}) }
    set({
      docs, anns: annotations, notes, links, settings, ready: true,
      color: settings.defaultColor, notesOpen: settings.autoOpenNotes,
    })
    document.documentElement.dataset.theme = settings.theme
  },

  set(patch) { set(patch as any) },

  patchSettings(p) {
    const settings = { ...get().settings, ...p }
    set({ settings })
    if (p.theme) document.documentElement.dataset.theme = p.theme
    saveSettings(settings)
  },

  /* ---------------- raw writes: no history, no side effects ------------- */

  _putAnn(a) {
    const list = get().anns
    const i = list.findIndex((x) => x.id === a.id)
    set({ anns: i === -1 ? [...list, a] : list.map((x) => (x.id === a.id ? a : x)) })
    dbPut('annotations', a)
  },
  _delAnn(id) {
    set({
      anns: get().anns.filter((a) => a.id !== id),
      activeAnnId: get().activeAnnId === id ? null : get().activeAnnId,
    })
    dbDel('annotations', id)
  },
  _putNote(n) {
    const list = get().notes
    const i = list.findIndex((x) => x.id === n.id)
    set({ notes: i === -1 ? [n, ...list] : list.map((x) => (x.id === n.id ? n : x)) })
    dbPut('notes', n)
  },
  _delNote(id) {
    set({
      notes: get().notes.filter((n) => n.id !== id),
      activeNoteId: get().activeNoteId === id ? null : get().activeNoteId,
    })
    dbDel('notes', id)
  },
  _putLink(l) {
    const list = get().links
    const i = list.findIndex((x) => x.id === l.id)
    set({ links: i === -1 ? [...list, l] : list.map((x) => (x.id === l.id ? l : x)) })
    dbPut('links', l)
  },
  _delLink(id) {
    set({ links: get().links.filter((l) => l.id !== id) })
    dbDel('links', id)
  },
  _putDoc(d) {
    const list = get().docs
    const i = list.findIndex((x) => x.id === d.id)
    set({ docs: i === -1 ? [d, ...list] : list.map((x) => (x.id === d.id ? d : x)) })
    dbPut('docs', d)
  },

  /* --------------------------- undo history ---------------------------- */

  record(entry) {
    const { past } = get().history
    const top = past[past.length - 1]
    const at = entry.at ?? Date.now()
    // callers that keep a reference (toast "Undo" buttons) get the same object
    const stored = (entry.at ? entry : { ...entry, at }) as HistoryEntry
    if (top && entry.key && top.key === entry.key && at - top.at < COALESCE_MS) {
      // one undo step for a burst of related edits: oldest state, newest value
      const merged: HistoryEntry = {
        key: top.key,
        at,
        label: entry.label,
        undo: () => { entry.undo(); top.undo() },
        redo: () => { top.redo(); entry.redo() },
      }
      set({ history: { past: [...past.slice(0, -1), merged], future: [] } })
      return
    }
    set({ history: { past: [...past, stored].slice(-HISTORY_MAX), future: [] } })
  },

  undo() {
    const { past } = get().history
    const entry = past[past.length - 1]
    if (!entry) { get().toast('Nothing left to undo'); return }
    entry.undo()
    const h = get().history
    set({ history: { past: h.past.slice(0, -1), future: [...h.future, entry] } })
    get().toast(`Undid ${entry.label}`)
  },

  redo() {
    const { future } = get().history
    const entry = future[future.length - 1]
    if (!entry) { get().toast('Nothing to redo'); return }
    entry.redo()
    const h = get().history
    set({ history: { past: [...h.past, entry], future: h.future.slice(0, -1) } })
    get().toast(`Redid ${entry.label}`)
  },

  /** undo one specific change wherever it sits in the stack (toast buttons) */
  revert(entry) {
    entry.undo()
    const h = get().history
    set({ history: { past: h.past.filter((e) => e !== entry), future: h.future } })
  },

  /* ----------------------------- documents ----------------------------- */

  addDoc(d) { set({ docs: [d, ...get().docs.filter((x) => x.id !== d.id)] }) },

  updateDoc(id, p) {
    const before = get().docs.find((d) => d.id === id)
    if (!before) return
    const next = { ...before, ...p }
    get()._putDoc(next)
    // reading position, progress and timers are not user edits
    if (Object.keys(p).some((k) => !TRANSIENT_DOC_FIELDS.has(k))) {
      get().record({
        label: 'document details', key: `doc:${id}`,
        undo: () => get()._putDoc(before),
        redo: () => get()._putDoc(next),
      })
    }
  },

  async deleteDoc(id) {
    const doc = get().docs.find((d) => d.id === id)
    if (!doc) return
    const anns = get().anns.filter((a) => a.docId === id)
    const notes = get().notes.filter((n) => n.docId === id)
    const links = get().links.filter((l) => l.from.docId === id || l.to.docId === id)
    const text = await getText(id).catch(() => undefined)
    const blob = doc.path ? undefined : await getBlob(id).catch(() => undefined)

    const drop = () => {
      set({
        docs: get().docs.filter((d) => d.id !== id),
        anns: get().anns.filter((a) => a.docId !== id),
        notes: get().notes.filter((n) => n.docId !== id),
        links: get().links.filter((l) => l.from.docId !== id && l.to.docId !== id),
        activeDocId: get().activeDocId === id ? null : get().activeDocId,
        compareDocId: get().compareDocId === id ? null : get().compareDocId,
        view: get().activeDocId === id ? 'library' : get().view,
      })
      void wipeDoc(id)
    }

    const restore = () => {
      set({
        docs: [doc, ...get().docs.filter((d) => d.id !== id)],
        anns: [...get().anns.filter((a) => a.docId !== id), ...anns],
        notes: [...notes, ...get().notes.filter((n) => n.docId !== id)],
        links: [...get().links.filter((l) => !links.includes(l)), ...links],
      })
      dbPut('docs', doc)
      anns.forEach((a) => dbPut('annotations', a))
      notes.forEach((n) => dbPut('notes', n))
      links.forEach((l) => dbPut('links', l))
      if (text) void putText(text)
      if (blob) void putBlob(id, blob)
    }

    drop()
    get().record({ label: `“${doc.title}”`, undo: restore, redo: drop })
  },

  /* ---------------------------- annotations ---------------------------- */

  addAnn(a, opts) {
    const now = Date.now()
    const ann: Annotation = {
      id: a.id || uid('a_'),
      docId: a.docId,
      type: a.type,
      color: a.color,
      anchor: a.anchor,
      text: a.text || '',
      note: a.note || '',
      tags: a.tags || [],
      image: a.image,
      ink: a.ink,
      favorite: a.favorite,
      createdAt: now,
      updatedAt: now,
    }
    get()._putAnn(ann)
    get().record({
      label: ann.type === 'bookmark' ? 'bookmark' : ann.type === 'ink' ? 'drawing' : 'highlight',
      // one selection can produce several annotations; undo them together
      key: opts?.group ? `ann-add:${opts.group}` : undefined,
      undo: () => get()._delAnn(ann.id),
      redo: () => get()._putAnn(ann),
    })
    return ann
  },

  updateAnn(id, p) {
    const before = get().anns.find((a) => a.id === id)
    if (!before) return
    const next = { ...before, ...p, updatedAt: Date.now() }
    get()._putAnn(next)
    get().record({
      label: 'highlight edit', key: `ann:${id}`,
      undo: () => get()._putAnn(before),
      redo: () => get()._putAnn(next),
    })
  },

  deleteAnn(id) {
    const victim = get().anns.find((a) => a.id === id)
    if (!victim) return
    const orphaned = get().links.filter(
      (l) => (l.from.type === 'annotation' && l.from.id === id) || (l.to.type === 'annotation' && l.to.id === id),
    )
    const drop = () => { get()._delAnn(id); orphaned.forEach((l) => get()._delLink(l.id)) }
    const restore = () => { get()._putAnn(victim); orphaned.forEach((l) => get()._putLink(l)) }
    drop()
    const entry: HistoryEntry = { label: 'deleting a highlight', at: Date.now(), undo: restore, redo: drop }
    get().record(entry)
    get().toast(
      orphaned.length ? `Highlight and ${orphaned.length} reference${orphaned.length === 1 ? '' : 's'} deleted` : 'Highlight deleted',
      'ok',
      { label: 'Undo', run: () => get().revert(entry) },
    )
  },

  /* ------------------------------- notes ------------------------------- */

  addNote(n) {
    const now = Date.now()
    const note: Note = {
      id: n?.id || uid('n_'),
      docId: n?.docId ?? get().activeDocId ?? null,
      title: n?.title || 'Untitled note',
      body: n?.body || '',
      tags: n?.tags || [],
      anchor: n?.anchor,
      pinned: n?.pinned,
      createdAt: now,
      updatedAt: now,
    }
    get()._putNote(note)
    set({ activeNoteId: note.id })
    get().record({
      label: 'a new note',
      undo: () => get()._delNote(note.id),
      redo: () => get()._putNote(note),
    })
    return note
  },

  updateNote(id, p) {
    const before = get().notes.find((n) => n.id === id)
    if (!before) return
    const next = { ...before, ...p, updatedAt: Date.now() }
    get()._putNote(next)
    get().record({
      label: 'note edit', key: `note:${id}`,
      undo: () => get()._putNote(before),
      redo: () => get()._putNote(next),
    })
  },

  deleteNote(id) {
    const victim = get().notes.find((n) => n.id === id)
    if (!victim) return
    const orphaned = get().links.filter(
      (l) => (l.from.type === 'note' && l.from.id === id) || (l.to.type === 'note' && l.to.id === id),
    )
    const drop = () => { get()._delNote(id); orphaned.forEach((l) => get()._delLink(l.id)) }
    const restore = () => { get()._putNote(victim); orphaned.forEach((l) => get()._putLink(l)) }
    drop()
    const entry: HistoryEntry = { label: 'deleting a note', at: Date.now(), undo: restore, redo: drop }
    get().record(entry)
    get().toast('Note deleted', 'ok', { label: 'Undo', run: () => get().revert(entry) })
  },

  /* ----------------------------- references ---------------------------- */

  addLink(from, to, kind = 'relates to', note) {
    if (from.type === to.type && from.id === to.id) { get().toast('Cannot link something to itself', 'err'); return null }
    const dupe = get().links.find((l) => l.from.id === from.id && l.to.id === to.id && l.kind === kind)
    if (dupe) { get().toast('That reference already exists'); return dupe }
    const link: Link = { id: uid('l_'), from, to, kind, note, createdAt: Date.now() }
    get()._putLink(link)
    set({ linkSource: null })
    get().record({
      label: 'a cross-reference',
      undo: () => get()._delLink(link.id),
      redo: () => get()._putLink(link),
    })
    return link
  },

  deleteLink(id) {
    const victim = get().links.find((l) => l.id === id)
    if (!victim) return
    get()._delLink(id)
    get().record({
      label: 'deleting a reference',
      undo: () => get()._putLink(victim),
      redo: () => get()._delLink(id),
    })
  },

  openDoc(id, opts) {
    if (opts?.compare) { set({ compareDocId: id }); return }
    const doc = get().docs.find((d) => d.id === id)
    set({
      activeDocId: id,
      view: 'reader',
      activeAnnId: null,
      leftPanel: get().leftPanel === 'library' ? 'outline' : get().leftPanel,
      reader: { ...get().reader, loading: true, page: 1, pageCount: doc?.pageCount || 0, outline: [], error: undefined },
    })
    get().updateDoc(id, { openedAt: Date.now() })
  },

  jumpTo(cmd) { set({ jump: { ...cmd, nonce: Date.now() + Math.random() } }) },

  toast(msg, kind, action) {
    const t: Toast = { id: uid('t_'), msg, kind, action }
    set({ toasts: [...get().toasts, t] })
    setTimeout(() => get().dropToast(t.id), action ? 7000 : 3600)
  },

  dropToast(id) { set({ toasts: get().toasts.filter((t) => t.id !== id) }) },

  setReader(p) { set({ reader: { ...get().reader, ...p } }) },

  startLink(t) {
    set({ linkSource: t })
    get().toast('Now pick the target highlight or note to link to  ·  Esc to cancel')
  },
}))

/* ----------------------------- selectors ----------------------------- */

export const annsForDoc = (s: AppState, docId?: string | null) =>
  s.anns
    .filter((a) => a.docId === docId)
    .sort((x, y) => (x.anchor.page ?? 0) - (y.anchor.page ?? 0) || (x.anchor.progress ?? 0) - (y.anchor.progress ?? 0) || (x.anchor.offset ?? 0) - (y.anchor.offset ?? 0))

export const notesForDoc = (s: AppState, docId?: string | null) =>
  s.notes.filter((n) => n.docId === docId).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt)

export const linksFor = (s: AppState, t: RefTarget) =>
  s.links.filter((l) => (l.from.type === t.type && l.from.id === t.id) || (l.to.type === t.type && l.to.id === t.id))

export const docById = (s: AppState, id?: string | null) => s.docs.find((d) => d.id === id)
export const annById = (s: AppState, id?: string | null) => s.anns.find((a) => a.id === id)
export const noteById = (s: AppState, id?: string | null) => s.notes.find((n) => n.id === id)

export const allTags = (s: AppState) => {
  const m = new Map<string, number>()
  const bump = (t: string) => m.set(t, (m.get(t) || 0) + 1)
  s.anns.forEach((a) => a.tags.forEach(bump))
  s.notes.forEach((n) => n.tags.forEach(bump))
  s.docs.forEach((d) => d.tags.forEach(bump))
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

export const allCollections = (s: AppState) => {
  const m = new Map<string, number>()
  s.docs.forEach((d) => d.collections.forEach((c) => m.set(c, (m.get(c) || 0) + 1)))
  return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]))
}

export const targetLabel = (s: AppState, t: RefTarget): { title: string; sub: string } => {
  if (t.type === 'doc') {
    const d = docById(s, t.id)
    return { title: d?.title || 'Missing document', sub: d?.author || 'document' }
  }
  if (t.type === 'note') {
    const n = noteById(s, t.id)
    const d = docById(s, n?.docId)
    return { title: n?.title || 'Missing note', sub: d ? `note · ${d.title}` : 'standalone note' }
  }
  const a = annById(s, t.id)
  const d = docById(s, a?.docId)
  return {
    title: a ? (a.text?.slice(0, 90) || a.note.slice(0, 90) || '(area highlight)') : 'Missing highlight',
    sub: [a?.anchor.label, d?.title].filter(Boolean).join(' · ') || 'highlight',
  }
}
