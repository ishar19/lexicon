import React, { useEffect, useRef, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { useApp, docById } from './lib/store'
import { cx } from './lib/util'
import { TopBar } from './components/TopBar'
import { LeftRail, StatusBar, Toasts } from './components/Shell'
import { Library } from './components/Library'
import { GraphView } from './components/GraphView'
import { PdfView } from './components/reader/PdfView'
import { FlowView } from './components/reader/FlowView'
import { OutlinePanel, ThumbsPanel } from './components/panels/OutlinePanel'
import { AnnotationsPanel } from './components/panels/AnnotationsPanel'
import { SearchPanel } from './components/panels/SearchPanel'
import { NotesPane } from './components/panels/NotesPanel'
import { LinksPanel } from './components/panels/LinksPanel'
import { InfoPanel } from './components/panels/InfoPanel'
import { CommandPalette } from './components/CommandPalette'
import { ModalHost } from './components/Modals'
import { TooltipHost } from './components/Tooltip'
import { Boundary, useResizer } from './components/common'
import { PALETTE } from './lib/types'
import { speaker } from './lib/tts'
import { useDesktopBridge } from './lib/desktop'
import { setWindowTheme } from './lib/platform'

const PANEL_TITLES: Record<string, string> = {
  outline: 'Contents',
  thumbs: 'Pages',
  anns: 'Annotations',
  notes: 'Notes',
  links: 'References',
  search: 'Search',
  info: 'Document',
}

export default function App() {
  const s = useApp()
  const [ready, setReady] = useState(false)
  const [rulerY, setRulerY] = useState(-100)

  useEffect(() => { s.init().then(() => setReady(true)) }, [])

  // only while a test run is driving the app (see electron/preload.cjs)
  useEffect(() => { if ((window as any).__lexTest) (window as any).__lexStore = useApp }, [])

  // menus, Finder hand-offs and the window title, when running as an app
  useDesktopBridge()
  useEffect(() => { setWindowTheme(s.settings.theme === 'dark' || s.settings.theme === 'nocturne') }, [s.settings.theme])

  /* ------------------------- reading timer ------------------------- */
  useEffect(() => {
    if (s.view !== 'reader' || !s.activeDocId) return
    const id = setInterval(() => {
      if (!document.hasFocus()) return
      const st = useApp.getState()
      const d = docById(st, st.activeDocId)
      if (d) st.updateDoc(d.id, { readingSeconds: (d.readingSeconds || 0) + 15 })
    }, 15000)
    return () => clearInterval(id)
  }, [s.view, s.activeDocId])

  /* ---------------------------- ruler ----------------------------- */
  useEffect(() => {
    if (!s.settings.showRuler) return
    const onMove = (e: MouseEvent) => setRulerY(e.clientY - s.settings.rulerHeight / 2)
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [s.settings.showRuler, s.settings.rulerHeight])

  /* --------------------------- hotkeys ---------------------------- */
  useEffect(() => {
    let gPressed = 0
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
      const st = useApp.getState()
      const mod = e.metaKey || e.ctrlKey
      const key = e.key
      const lower = key.toLowerCase()

      // ⌘Z inside a text field is the field's own undo; elsewhere it is the app's
      if (mod && lower === 'z') {
        if (typing) return
        e.preventDefault()
        if (e.shiftKey) st.redo()
        else st.undo()
        return
      }
      if (mod && lower === 'k') { e.preventDefault(); st.set({ modal: { kind: 'palette' } }); return }
      if (mod && lower === 'f') { e.preventDefault(); st.set({ leftPanel: 'search' }); return }
      if (mod && e.shiftKey && lower === 'n') { e.preventDefault(); const n = st.addNote({ docId: st.activeDocId }); st.set({ activeNoteId: n.id, notesOpen: true, leftPanel: 'notes' }); return }
      if (mod && e.shiftKey && lower === 'e') { e.preventDefault(); st.set({ notesOpen: !st.notesOpen }); return }
      if (mod && e.shiftKey && lower === 'c') { e.preventDefault(); window.dispatchEvent(new CustomEvent('lex:cite')); return }
      if (mod && (key === '=' || key === '+')) { e.preventDefault(); zoom(1); return }
      if (mod && key === '-') { e.preventDefault(); zoom(-1); return }
      if (mod && key === '0') { e.preventDefault(); st.patchSettings({ pdfZoom: 'fit-width' }); return }

      if (key === 'Escape') {
        if (st.linkSource) { st.set({ linkSource: null }); return }
        if (st.modal) { st.set({ modal: null }); return }
        if (st.focusMode) { st.set({ focusMode: false }); return }
      }

      if (typing || mod || e.altKey) return
      if (st.view !== 'reader') {
        if (lower === 't') st.patchSettings({ theme: nextTheme(st.settings.theme) })
        return
      }

      const isPdf = docById(st, st.activeDocId)?.kind === 'pdf'
      const colors = Object.keys(PALETTE)

      if (/^[1-8]$/.test(key)) {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('lex:mark', { detail: { type: 'highlight', color: colors[Number(key) - 1] } }))
        return
      }
      switch (lower) {
        case 'v': st.set({ tool: 'select' }); break
        case 'h': st.set({ tool: 'highlight' }); break
        case 'u': st.set({ tool: 'underline' }); break
        case 's': st.set({ tool: 'strike' }); break
        case 'a': st.set({ tool: 'area' }); break
        case 'd': st.set({ tool: 'ink' }); break
        case 'e': st.set({ tool: 'erase' }); break
        case 'n': window.dispatchEvent(new CustomEvent('lex:mark', { detail: { type: 'highlight', color: st.color, withNote: true } })); break
        case 'l': window.dispatchEvent(new CustomEvent('lex:mark', { detail: { type: 'highlight', color: st.color, thenLink: true } })); break
        case 'b': window.dispatchEvent(new CustomEvent('lex:bookmark')); break
        case 'c': window.dispatchEvent(new CustomEvent('lex:cite')); break
        case 'f': st.set({ focusMode: !st.focusMode }); break
        case 'r': st.patchSettings({ showRuler: !st.settings.showRuler }); break
        case 't': st.patchSettings({ theme: nextTheme(st.settings.theme) }); break
        case 'o': st.set({ leftPanel: st.leftPanel === 'outline' ? null : 'outline' }); break
        case 'p': st.set({ leftPanel: st.leftPanel === 'thumbs' ? null : 'thumbs' }); break
        case 'i': st.set({ leftPanel: st.leftPanel === 'info' ? null : 'info' }); break
        case 'g':
          if (Date.now() - gPressed < 600) { st.jumpTo(isPdf ? { page: 1 } : { section: 0 }); gPressed = 0 }
          else gPressed = Date.now()
          break
      }
      if (key === 'ArrowRight' || key === 'PageDown') {
        e.preventDefault()
        st.jumpTo(isPdf ? { page: st.reader.page + 1 } : { section: st.reader.page })
      }
      if (key === 'ArrowLeft' || key === 'PageUp') {
        e.preventDefault()
        st.jumpTo(isPdf ? { page: Math.max(1, st.reader.page - 1) } : { section: Math.max(0, st.reader.page - 2) })
      }
    }
    const zoom = (dir: 1 | -1) => {
      const st = useApp.getState()
      const cur = typeof st.settings.pdfZoom === 'number' ? st.settings.pdfZoom : st.reader.zoomLevel || 1
      st.patchSettings({ pdfZoom: Math.max(0.2, Math.min(6, cur + dir * 0.2)) })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => () => speaker.stop(), [])

  const sidebar = useResizer(s.settings.sidebarWidth, (w) => s.patchSettings({ sidebarWidth: w }), { min: 210, max: 620 })
  const notes = useResizer(s.settings.notesWidth, (w) => s.patchSettings({ notesWidth: w }), { min: 260, max: 760, invert: true })

  if (!ready) {
    return (
      <div style={{ height: '100%', display: 'grid', placeItems: 'center' }}>
        <div style={{ textAlign: 'center', color: 'var(--text-faint)' }}>
          <Loader2 className="spin" size={22} />
          <div style={{ marginTop: 8 }}>Opening your library…</div>
        </div>
      </div>
    )
  }

  const doc = docById(s, s.activeDocId)
  const compare = docById(s, s.compareDocId)
  // contents, pages and document info only mean something with a document open
  const GLOBAL_PANELS = ['anns', 'notes', 'links', 'search']
  const showPanel = s.leftPanel && s.leftPanel !== 'library' &&
    (s.view === 'reader' || GLOBAL_PANELS.includes(s.leftPanel))

  const readerFor = (id: string, kind?: string, compact?: boolean) => (
    <Boundary key={id} label="The reader" onReset={() => s.set({ view: 'library' })}>
      {kind === 'pdf' ? <PdfView docId={id} compact={compact} /> : <FlowView docId={id} compact={compact} />}
    </Boundary>
  )

  return (
    <div className={cx('app', s.focusMode && 'focus-mode')}>
      <TopBar />
      <div className="app-body">
        <LeftRail />

        {showPanel && (
          <div className="side" style={{ width: sidebar.width }}>
            {s.leftPanel !== 'notes' && (
              <div className="panel-head">
                <h3>{PANEL_TITLES[s.leftPanel!]}</h3>
                <div className="spacer" />
                <button className="btn sm icon" title="Close this panel" onClick={() => s.set({ leftPanel: null })}><X size={13} /></button>
              </div>
            )}
            <Boundary label={PANEL_TITLES[s.leftPanel!] || 'Panel'} onReset={() => s.set({ leftPanel: null })}>
              {s.leftPanel === 'outline' && <OutlinePanel />}
              {s.leftPanel === 'thumbs' && <ThumbsPanel />}
              {s.leftPanel === 'anns' && <AnnotationsPanel scope={s.view === 'library' ? 'all' : 'doc'} />}
              {s.leftPanel === 'search' && <SearchPanel />}
              {s.leftPanel === 'links' && <LinksPanel />}
              {s.leftPanel === 'info' && <InfoPanel />}
              {s.leftPanel === 'notes' && <NotesPane />}
            </Boundary>
            <div className={cx('resizer e', sidebar.dragging && 'dragging')} onMouseDown={sidebar.onMouseDown} />
          </div>
        )}

        {s.view === 'library' && <Boundary label="The library"><Library /></Boundary>}
        {s.view === 'graph' && <Boundary label="The reference map" onReset={() => s.set({ view: 'library' })}><GraphView /></Boundary>}
        {s.view === 'reader' && (
          doc ? (
            compare ? (
              <div className="split">
                {readerFor(doc.id, doc.kind)}
                <div className="split-divider" />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, position: 'relative' }}>
                  <div className="panel-head">
                    <h3 className="nowrap">{compare.title}</h3>
                    <div className="spacer" />
                    <button className="btn sm" title="Swap which document is on the left" onClick={() => { const id = compare.id; s.set({ compareDocId: doc.id }); s.openDoc(id) }}>Swap</button>
                    <button className="btn sm icon" title="Close the comparison pane" onClick={() => s.set({ compareDocId: null })}><X size={13} /></button>
                  </div>
                  {readerFor(compare.id, compare.kind, true)}
                </div>
              </div>
            ) : readerFor(doc.id, doc.kind)
          ) : (
            <div className="reader" style={{ display: 'grid', placeItems: 'center' }}>
              <div className="faint">Nothing open. Pick something from the library.</div>
            </div>
          )
        )}

        {s.notesOpen && s.view !== 'library' && s.leftPanel !== 'notes' && (
          <div className="side right" style={{ width: notes.width }}>
            <div className={cx('resizer w', notes.dragging && 'dragging')} onMouseDown={notes.onMouseDown} />
            <NotesPane />
          </div>
        )}
      </div>

      <StatusBar />
      <Toasts />
      <TooltipHost />
      <ModalHost />
      {s.modal?.kind === 'palette' && <CommandPalette onClose={() => s.set({ modal: null })} />}
      {s.settings.showRuler && s.view === 'reader' && (
        <div className="ruler" style={{ top: rulerY, height: s.settings.rulerHeight }} />
      )}
    </div>
  )
}

const nextTheme = (t: string) => {
  const order = ['light', 'sepia', 'dark', 'nocturne']
  return order[(order.indexOf(t) + 1) % order.length] as any
}
