import React from 'react'
import {
  Highlighter, Images, Info, Library as LibIcon, ListTree, Network, Search, StickyNote, Link2, X, Plus,
} from 'lucide-react'
import { useApp, annsForDoc, docById } from '../lib/store'
import type { LeftPanel } from '../lib/store'
import { cx, fmtDuration, modKey } from '../lib/util'
import { speaker } from '../lib/tts'
import { inPages } from '../lib/types'

const PANELS: { id: Exclude<LeftPanel, null>; icon: React.ReactNode; label: string; key?: string }[] = [
  { id: 'library', icon: <LibIcon size={16} />, label: 'Library' },
  { id: 'outline', icon: <ListTree size={16} />, label: 'Contents' },
  { id: 'thumbs', icon: <Images size={16} />, label: 'Pages' },
  { id: 'anns', icon: <Highlighter size={16} />, label: 'Annotations' },
  { id: 'notes', icon: <StickyNote size={16} />, label: 'Notes' },
  { id: 'links', icon: <Link2 size={16} />, label: 'References' },
  { id: 'search', icon: <Search size={16} />, label: 'Search' },
  { id: 'info', icon: <Info size={16} />, label: 'Document info' },
]

export function LeftRail() {
  const s = useApp()
  const annCount = s.activeDocId ? annsForDoc(s, s.activeDocId).length : 0
  const noteCount = s.notes.filter((n) => n.docId === s.activeDocId).length
  const linkCount = s.links.filter((l) => l.from.docId === s.activeDocId || l.to.docId === s.activeDocId).length

  const badge = (id: string) =>
    id === 'anns' ? annCount : id === 'notes' ? noteCount : id === 'links' ? linkCount : 0

  return (
    <div className="rail">
      {PANELS.map((p) => (
        <button
          key={p.id}
          className={cx('rail-btn', s.leftPanel === p.id && 'on')}
          title={p.label}
          onClick={() => {
            if (p.id === 'library') { s.set({ view: 'library' }); return }
            s.set({ leftPanel: s.leftPanel === p.id ? null : p.id })
          }}
        >
          {p.icon}
          {!!badge(p.id) && <span className="badge">{badge(p.id) > 99 ? '99+' : badge(p.id)}</span>}
        </button>
      ))}
      <div className="rail-gap" />
      <button className={cx('rail-btn', s.view === 'graph' && 'on')} title="Reference map"
        onClick={() => s.set({ view: s.view === 'graph' ? (s.activeDocId ? 'reader' : 'library') : 'graph' })}>
        <Network size={16} />
      </button>
    </div>
  )
}

export function StatusBar() {
  const s = useApp()
  const doc = docById(s, s.activeDocId)
  const pct = Math.round((s.reader.progress || doc?.progress || 0) * 100)

  return (
    <div className="statusbar">
      {doc ? (
        <>
          <span className="sb-item tabular">
            {`${inPages(doc.kind) ? 'Page' : 'Section'} ${s.reader.page} of ${s.reader.pageCount || '?'}`}
          </span>
          <div className="progressline"><i style={{ width: `${pct}%` }} /></div>
          <span className="sb-item tabular">{pct}%</span>
          <span className="sb-item">{fmtDuration(doc.readingSeconds || 0)} read</span>
          {s.tool !== 'select' && (
            <span className="sb-item" style={{ color: 'var(--accent)' }}>
              {s.tool} tool — press V for normal selection
            </span>
          )}
          {speaker.speaking && <span className="sb-item" style={{ color: 'var(--accent)' }}>reading aloud…</span>}
        </>
      ) : (
        <span className="sb-item">{s.docs.length} documents · {s.anns.length} annotations · {s.notes.length} notes</span>
      )}
      <div className="spacer" />
      {s.linkSource && (
        <span className="sb-item" style={{ color: 'var(--accent)' }}>
          Linking — click a highlight or note to finish
          <button className="btn sm icon" title="Cancel linking (Esc)" onClick={() => s.set({ linkSource: null })}><X size={11} /></button>
        </span>
      )}
      <span className="sb-item sb-btn" title="All keyboard shortcuts (⌘/)" onClick={() => s.set({ modal: { kind: 'shortcuts' } })}>Shortcuts</span>
      <span className="sb-item faint">{modKey}K for commands</span>
    </div>
  )
}

export function Toasts() {
  const s = useApp()
  return (
    <div className="toasts">
      {s.toasts.map((t) => (
        <div key={t.id} className={cx('toast', t.kind === 'err' && 'err')}>
          <span>{t.msg}</span>
          {t.action && (
            <button className="btn sm outline" onClick={() => { t.action!.run(); s.dropToast(t.id) }}>{t.action.label}</button>
          )}
          <button className="btn sm icon" title="Dismiss" onClick={() => s.dropToast(t.id)}><X size={11} /></button>
        </div>
      ))}
    </div>
  )
}
