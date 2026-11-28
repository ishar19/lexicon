import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen, Download, FileText, Highlighter, Moon, Network, Palette, Search, StickyNote, Sun,
  Type, Volume2, Link2, Maximize2, Columns2, Trash2, Upload, Settings as Cog, Hash, ListTree,
  Undo2, Redo2,
} from 'lucide-react'
import { useApp, annsForDoc, docById } from '../lib/store'
import { cx, squish, truncate } from '../lib/util'
import { exportBackup } from '../lib/exporter'

interface Cmd {
  id: string
  label: string
  hint?: string
  icon?: React.ReactNode
  group: string
  run: () => void
  keys?: string
}

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const s = useApp()
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const doc = docById(s, s.activeDocId)

  const cmds = useMemo<Cmd[]>(() => {
    const out: Cmd[] = []

    for (const d of s.docs.slice(0, 200)) {
      out.push({
        id: `doc-${d.id}`, group: 'Documents', label: d.title, hint: [d.author, d.kind.toUpperCase()].filter(Boolean).join(' · '),
        icon: <FileText size={14} />, run: () => s.openDoc(d.id),
      })
    }
    for (const n of s.notes.slice(0, 200)) {
      out.push({
        id: `note-${n.id}`, group: 'Notes', label: n.title || 'Untitled note', hint: truncate(squish(n.body), 50),
        icon: <StickyNote size={14} />,
        run: () => { s.set({ activeNoteId: n.id, notesOpen: true, leftPanel: 'notes' }); if (n.docId) s.openDoc(n.docId) },
      })
    }
    if (doc) {
      for (const a of annsForDoc(s, doc.id).slice(0, 300)) {
        out.push({
          id: `ann-${a.id}`, group: 'Highlights in this document',
          label: truncate(squish(a.text || a.note || '(area)'), 70), hint: a.anchor.label,
          icon: <Highlighter size={14} />,
          run: () => s.jumpTo({ annId: a.id, anchor: a.anchor, page: a.anchor.page }),
        })
      }
      for (const o of s.reader.outline.slice(0, 300)) {
        out.push({
          id: `toc-${o.title}-${o.page}`, group: 'Contents', label: o.title, hint: o.page != null ? `page ${o.page}` : undefined,
          icon: <ListTree size={14} />,
          run: () => (doc.kind === 'pdf' ? s.jumpTo({ page: o.page }) : s.jumpTo({ href: o.href })),
        })
      }
    }

    const A = (id: string, label: string, group: string, icon: React.ReactNode, run: () => void, keys?: string, hint?: string) =>
      out.push({ id, label, group, icon, run, keys, hint })

    const lastUndo = s.history.past[s.history.past.length - 1]
    const lastRedo = s.history.future[s.history.future.length - 1]
    if (lastUndo) A('undo', `Undo ${lastUndo.label}`, 'Navigate', <Undo2 size={14} />, () => s.undo(), '⌘Z')
    if (lastRedo) A('redo', `Redo ${lastRedo.label}`, 'Navigate', <Redo2 size={14} />, () => s.redo(), '⌘⇧Z')
    A('lib', 'Go to library', 'Navigate', <BookOpen size={14} />, () => s.set({ view: 'library' }))
    A('graph', 'Open the reference map', 'Navigate', <Network size={14} />, () => s.set({ view: 'graph' }))
    A('search', 'Search this document', 'Navigate', <Search size={14} />, () => s.set({ leftPanel: 'search' }), '⌘F')
    A('newnote', 'New note', 'Notes', <StickyNote size={14} />, () => { const n = s.addNote({ docId: s.activeDocId }); s.set({ activeNoteId: n.id, notesOpen: true, leftPanel: 'notes' }) }, '⌘⇧N')
    A('notespane', s.notesOpen ? 'Hide the notes pane' : 'Show the notes pane', 'Notes', <StickyNote size={14} />, () => s.set({ notesOpen: !s.notesOpen }), '⌘⇧E')
    A('linkstart', 'Start a cross-reference from the selected highlight', 'References', <Link2 size={14} />, () => {
      if (s.activeAnnId) s.startLink({ type: 'annotation', id: s.activeAnnId, docId: s.activeDocId })
      else s.toast('Select a highlight first', 'err')
    })
    A('links', 'Show references for this document', 'References', <Link2 size={14} />, () => s.set({ leftPanel: 'links' }))
    A('focus', s.focusMode ? 'Leave focus mode' : 'Enter focus mode', 'View', <Maximize2 size={14} />, () => s.set({ focusMode: !s.focusMode }), 'F')
    A('ruler', s.settings.showRuler ? 'Hide the reading ruler' : 'Show the reading ruler', 'View', <Type size={14} />, () => s.patchSettings({ showRuler: !s.settings.showRuler }))
    A('compare', 'Compare with another document', 'View', <Columns2 size={14} />, () => s.set({ modal: { kind: 'compare' } }))
    for (const t of ['light', 'sepia', 'dark', 'nocturne'] as const) {
      A(`theme-${t}`, `Theme: ${t}`, 'View', t === 'light' ? <Sun size={14} /> : <Moon size={14} />, () => s.patchSettings({ theme: t }))
    }
    A('speak', 'Read aloud', 'Reading', <Volume2 size={14} />, () => s.setReader({ speakFrom: ' ' }))
    A('settings', 'Settings', 'App', <Cog size={14} />, () => s.set({ modal: { kind: 'settings' } }))
    A('import', 'Add documents…', 'App', <Upload size={14} />, () => {
      s.set({ view: 'library' })
      setTimeout(() => window.dispatchEvent(new CustomEvent('lex:add-files')), 60)
    })
    if (doc) A('export', 'Export annotations from this document', 'App', <Download size={14} />, () => s.set({ modal: { kind: 'export', payload: doc.id } }))
    A('backup', 'Back up everything to a file', 'App', <Download size={14} />, () => exportBackup(s.docs, s.anns, s.notes, s.links, s.settings))
    A('restore', 'Restore from a backup file', 'App', <Upload size={14} />, () => s.set({ modal: { kind: 'restore' } }))
    A('shortcuts', 'Keyboard shortcuts', 'App', <Hash size={14} />, () => s.set({ modal: { kind: 'shortcuts' } }))
    for (const [k, label] of [['highlight', 'Highlight'], ['underline', 'Underline'], ['strike', 'Strikethrough'], ['area', 'Capture an area'], ['ink', 'Draw'], ['erase', 'Erase'], ['select', 'Select text']] as const) {
      A(`tool-${k}`, `Tool: ${label}`, 'Tools', <Palette size={14} />, () => s.set({ tool: k as any }))
    }
    return out
  }, [s.docs, s.notes, s.anns, s.reader.outline, s.activeDocId, s.notesOpen, s.focusMode, s.settings, s.history])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) {
      const groups = ['Navigate', 'Documents', 'Notes', 'Notes', 'View', 'App']
      return cmds
        .filter((c) => groups.includes(c.group))
        .sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group))
        .slice(0, 40)
    }
    const words = needle.split(/\s+/)
    return cmds
      .map((c) => {
        const hay = `${c.label} ${c.hint || ''} ${c.group}`.toLowerCase()
        let score = 0
        for (const w of words) {
          const at = hay.indexOf(w)
          if (at === -1) return null
          score += at === 0 ? 8 : at < 12 ? 4 : 1
        }
        if (c.label.toLowerCase().startsWith(needle)) score += 10
        return { c, score }
      })
      .filter(Boolean)
      .sort((a: any, b: any) => b.score - a.score)
      .slice(0, 60)
      .map((x: any) => x.c)
  }, [cmds, q])

  useEffect(() => setI(0), [q])
  useEffect(() => {
    const el = listRef.current?.querySelector('.palette-item.on')
    el?.scrollIntoView({ block: 'nearest' })
  }, [i])

  const runAt = (idx: number) => {
    const c = filtered[idx]
    if (!c) return
    onClose()
    setTimeout(c.run, 0)
  }

  let lastGroup = ''
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxHeight: '68vh' }}>
        <input
          className="palette-input" autoFocus value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Jump to a document, highlight, note or command…"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((n) => Math.min(filtered.length - 1, n + 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setI((n) => Math.max(0, n - 1)) }
            if (e.key === 'Enter') { e.preventDefault(); runAt(i) }
            if (e.key === 'Escape') { e.preventDefault(); onClose() }
          }}
        />
        <div className="palette-list" ref={listRef}>
          {filtered.map((c, idx) => {
            const showGroup = c.group !== lastGroup
            lastGroup = c.group
            return (
              <React.Fragment key={c.id}>
                {showGroup && <div className="section-label" style={{ background: 'var(--bg-2)' }}>{c.group}</div>}
                <div className={cx('palette-item', idx === i && 'on')} onMouseEnter={() => setI(idx)} onClick={() => runAt(idx)}>
                  {c.icon}
                  <span className="nowrap" style={{ flex: 1 }}>{c.label}</span>
                  {c.hint && <span className="pi-sub nowrap" style={{ maxWidth: 200 }}>{c.hint}</span>}
                  {c.keys && <kbd>{c.keys}</kbd>}
                </div>
              </React.Fragment>
            )
          })}
          {!filtered.length && <div className="empty">Nothing matches “{q}”.</div>}
        </div>
      </div>
    </div>
  )
}
