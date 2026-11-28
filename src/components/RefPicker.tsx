import React, { useMemo, useState } from 'react'
import { FileText, Highlighter, StickyNote } from 'lucide-react'
import { useApp, docById } from '../lib/store'
import type { RefTarget } from '../lib/types'
import { colorHex } from '../lib/types'
import { cx, squish } from '../lib/util'
import { Modal } from './common'

/** Searchable picker over every highlight, note and document. */
export function RefPicker({ title, onPick, onClose, kinds = ['annotation', 'note', 'doc'] }: {
  title: string
  onPick: (t: RefTarget) => void
  onClose: () => void
  kinds?: ('annotation' | 'note' | 'doc')[]
}) {
  const s = useApp()
  const [q, setQ] = useState('')
  const [scope, setScope] = useState<'all' | 'doc'>('all')

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const out: { t: RefTarget; title: string; sub: string; icon: React.ReactNode; color?: string }[] = []
    if (kinds.includes('annotation')) {
      for (const a of s.anns) {
        if (scope === 'doc' && a.docId !== s.activeDocId) continue
        const d = docById(s, a.docId)
        const text = squish(a.text || a.note || '(area)')
        if (needle && !(text.toLowerCase().includes(needle) || a.note.toLowerCase().includes(needle) || (d?.title || '').toLowerCase().includes(needle))) continue
        out.push({
          t: { type: 'annotation', id: a.id, docId: a.docId },
          title: text.slice(0, 110),
          sub: [a.anchor.label, d?.title].filter(Boolean).join(' · '),
          icon: <Highlighter size={13} />,
          color: a.color,
        })
      }
    }
    if (kinds.includes('note')) {
      for (const n of s.notes) {
        if (scope === 'doc' && n.docId !== s.activeDocId) continue
        if (needle && !(n.title.toLowerCase().includes(needle) || n.body.toLowerCase().includes(needle))) continue
        out.push({
          t: { type: 'note', id: n.id, docId: n.docId },
          title: n.title || 'Untitled note',
          sub: ['note', docById(s, n.docId)?.title].filter(Boolean).join(' · '),
          icon: <StickyNote size={13} />,
        })
      }
    }
    if (kinds.includes('doc')) {
      for (const d of s.docs) {
        if (needle && !(d.title.toLowerCase().includes(needle) || (d.author || '').toLowerCase().includes(needle))) continue
        out.push({
          t: { type: 'doc', id: d.id, docId: d.id },
          title: d.title,
          sub: [d.author, d.kind.toUpperCase()].filter(Boolean).join(' · '),
          icon: <FileText size={13} />,
        })
      }
    }
    return out.slice(0, 300)
  }, [q, s.anns, s.notes, s.docs, scope, kinds])

  return (
    <Modal title={title} onClose={onClose}>
      <div className="hrow" style={{ marginBottom: 8 }}>
        <input autoFocus placeholder="Search highlights, notes and documents" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className={cx('btn sm', scope === 'all' && 'active')} onClick={() => setScope('all')}>All</button>
        <button className={cx('btn sm', scope === 'doc' && 'active')} onClick={() => setScope('doc')}>This doc</button>
      </div>
      <div style={{ maxHeight: '50vh', overflow: 'auto', margin: '0 -14px' }}>
        {items.map((it) => (
          <div key={`${it.t.type}-${it.t.id}`} className="row" onClick={() => onPick(it.t)}>
            <div style={{ paddingTop: 2, color: it.color ? colorHex(it.color) : 'var(--text-faint)' }}>{it.icon}</div>
            <div className="r-main">
              <div className="r-title" style={{ fontFamily: it.t.type === 'annotation' ? 'var(--font-serif)' : undefined }}>{it.title}</div>
              <div className="r-sub">{it.sub}</div>
            </div>
          </div>
        ))}
        {!items.length && <div className="empty">Nothing matches “{q}”.</div>}
      </div>
    </Modal>
  )
}
