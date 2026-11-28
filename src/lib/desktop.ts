/**
 * Everything the Mac app sends into the renderer: menu commands, documents
 * opened from Finder, fullscreen changes. Menu items and the in-app command
 * palette end up in the same actions.
 */
import { useEffect } from 'react'
import { useApp } from './store'
import { importFile } from './importers'
import { PALETTE } from './types'
import {
  desktopReady, fileFromPath, isDesktop, onDesktopCommand, onFullscreen, onOpenPaths,
  relocateFile, revealInFinder, setWindowTitle,
} from './platform'
import { exportBackup } from './exporter'
import { copy } from './util'
import { inText } from './citations'
import { speaker } from './tts'

const nextTheme = (t: string) => {
  const order = ['light', 'sepia', 'dark', 'nocturne']
  return order[(order.indexOf(t) + 1) % order.length] as any
}

/** Import (or re-open) documents handed over by Finder. */
export async function openPaths(paths: string[]) {
  const st = useApp.getState()
  let lastId: string | null = null
  for (const path of paths) {
    const existing = st.docs.find((d) => d.path === path)
    if (existing) { lastId = existing.id; continue }
    try {
      const { file, mtimeMs } = await fileFromPath(path)
      const { meta, warning } = await importFile(file, undefined, { path, mtimeMs })
      useApp.getState().addDoc(meta)
      lastId = meta.id
      if (warning) useApp.getState().toast(warning, 'err')
    } catch (e: any) {
      useApp.getState().toast(`Could not open ${path.split('/').pop()}: ${e?.message || e}`, 'err')
    }
  }
  if (lastId) useApp.getState().openDoc(lastId)
}

/** The file behind a library entry moved: ask the user where it went. */
export async function relocateDoc(docId: string) {
  const st = useApp.getState()
  const doc = st.docs.find((d) => d.id === docId)
  if (!doc) return
  const path = await relocateFile(doc.fileName)
  if (!path) return
  try {
    const { file, mtimeMs } = await fileFromPath(path)
    st.updateDoc(doc.id, { path, mtimeMs, fileName: file.name, size: file.size })
    st.toast('Relinked — your annotations are still attached')
    st.openDoc(doc.id)
  } catch (e: any) {
    st.toast(e?.message || 'Could not read that file', 'err')
  }
}

function runCommand(id: string, arg?: any) {
  const st = useApp.getState()
  const doc = st.docs.find((d) => d.id === st.activeDocId)
  const isPdf = doc?.kind === 'pdf'

  switch (id) {
    case 'undo': {
      // a menu click while a text field has focus should still undo the text
      const el = document.activeElement as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) {
        document.execCommand('undo')
        return
      }
      return st.undo()
    }
    case 'redo': {
      const el = document.activeElement as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) {
        document.execCommand('redo')
        return
      }
      return st.redo()
    }
    case 'settings': return st.set({ modal: { kind: 'settings' } })
    case 'shortcuts': return st.set({ modal: { kind: 'shortcuts' } })
    case 'palette': return st.set({ modal: { kind: 'palette' } })
    case 'library': return st.set({ view: 'library' })
    case 'graph': return st.set({ view: st.view === 'graph' ? (st.activeDocId ? 'reader' : 'library') : 'graph' })
    case 'compare': return st.set({ modal: { kind: 'compare' } })
    case 'find': return st.set({ leftPanel: 'search' })
    case 'find-library': return st.set({ leftPanel: 'search', view: st.view })
    case 'panel': return st.set({ leftPanel: st.leftPanel === arg ? null : arg })
    case 'notes-pane': return st.set({ notesOpen: !st.notesOpen })
    case 'new-note': {
      const n = st.addNote({ docId: st.activeDocId })
      return st.set({ activeNoteId: n.id, notesOpen: true })
    }
    case 'theme': return st.patchSettings({ theme: arg })
    case 'theme-cycle': return st.patchSettings({ theme: nextTheme(st.settings.theme) })
    case 'focus': return st.set({ focusMode: !st.focusMode })
    case 'ruler': return st.patchSettings({ showRuler: !st.settings.showRuler })
    case 'spread': return st.patchSettings({ spread: !st.settings.spread })
    case 'rotate': return st.setReader({ rotation: ((st.reader.rotation || 0) + 90) % 360 })
    case 'tool': return st.set({ tool: arg })
    case 'mark':
      return window.dispatchEvent(new CustomEvent('lex:mark', {
        detail: { type: 'highlight', color: Object.keys(PALETTE)[Number(arg) || 0] },
      }))
    case 'mark-note':
      return window.dispatchEvent(new CustomEvent('lex:mark', { detail: { type: 'highlight', color: st.color, withNote: true } }))
    case 'link':
      return window.dispatchEvent(new CustomEvent('lex:mark', { detail: { type: 'highlight', color: st.color, thenLink: true } }))
    case 'bookmark': return window.dispatchEvent(new CustomEvent('lex:bookmark'))
    case 'copy-citation': {
      if (!doc) return st.toast('Open a document first', 'err')
      copy(inText(doc, st.settings.citationStyle, st.reader.label))
      return st.toast('Citation copied')
    }
    case 'export':
      if (!doc) return st.toast('Open a document first', 'err')
      return st.set({ modal: { kind: 'export', payload: doc.id } })
    case 'backup': return exportBackup(st.docs, st.anns, st.notes, st.links, st.settings)
    case 'restore': return st.set({ modal: { kind: 'restore' } })
    case 'reveal':
      if (!doc?.path) return st.toast(doc ? 'This document has no linked file on disk' : 'Open a document first', 'err')
      return void revealInFinder(doc.path)
    case 'speak': return st.setReader({ speakFrom: ' ' })
    case 'zoom':
      if (arg === 'fit-width' || arg === 'fit-page') return st.patchSettings({ pdfZoom: arg })
      if (isPdf) {
        const cur = typeof st.settings.pdfZoom === 'number' ? st.settings.pdfZoom : st.reader.zoomLevel || 1
        return st.patchSettings({ pdfZoom: Math.max(0.2, Math.min(6, cur + (arg as number) * 0.2)) })
      }
      return st.patchSettings({ fontSize: Math.max(11, Math.min(40, st.settings.fontSize + (arg as number))) })
    case 'page': {
      if (arg === 'start') return st.jumpTo(isPdf ? { page: 1 } : { section: 0 })
      if (arg === 'end') return st.jumpTo(isPdf ? { page: st.reader.pageCount || 1 } : { section: Math.max(0, (st.reader.pageCount || 1) - 1) })
      const d = Number(arg)
      return st.jumpTo(isPdf
        ? { page: Math.max(1, st.reader.page + d) }
        : { section: Math.max(0, st.reader.page - 1 + d) })
    }
    default:
      return
  }
}

/** Wire the app up to the surrounding application. No-op in a browser. */
export function useDesktopBridge() {
  useEffect(() => {
    if (!isDesktop) return
    const offCmd = onDesktopCommand(({ id, arg }) => runCommand(id, arg))
    const offOpen = onOpenPaths((paths) => { void openPaths(paths) })
    const offFs = onFullscreen((v) => document.body.classList.toggle('fullscreen', v))

    desktopReady().then((info) => {
      if (!info) return
      document.body.classList.add('desktop')
      if (info.platform === 'darwin') document.body.classList.add('mac')
      document.body.classList.toggle('fullscreen', info.fullscreen)
      if (info.openPaths?.length) void openPaths(info.openPaths)
    })

    return () => { offCmd?.(); offOpen?.(); offFs?.(); speaker.stop() }
  }, [])

  // the window title follows what is being read
  const activeDocId = useApp((s) => s.activeDocId)
  const docs = useApp((s) => s.docs)
  const view = useApp((s) => s.view)
  useEffect(() => {
    if (!isDesktop) return
    const doc = docs.find((d) => d.id === activeDocId)
    setWindowTitle(view === 'reader' && doc ? doc.title : view === 'graph' ? 'Reference Map' : 'Library')
  }, [activeDocId, docs, view])
}
