import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, Link2, Quote, Star, Trash2, X, StickyNote, ArrowRight } from 'lucide-react'
import { useApp, annsForDoc, docById, linksFor, targetLabel } from '../lib/store'
import { PALETTE, colorHex } from '../lib/types'
import { copy, squish } from '../lib/util'

const squishQuote = (t: string) => squish(t || '')
import { blockQuote, inText } from '../lib/citations'
import { ColorRow, TagEditor } from './common'

interface Props {
  annId: string
  x: number
  y: number
  onClose: () => void
}

/** Floating editor for a single annotation: note, colour, tags, references. */
export function AnnPopover({ annId, x, y, onClose }: Props) {
  const s = useApp()
  const ann = s.anns.find((a) => a.id === annId)
  const doc = docById(s, ann?.docId)
  const [note, setNote] = useState(ann?.note || '')
  const ref = useRef<HTMLDivElement>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { setNote(ann?.note || '') }, [annId])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) commitAndClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); commitAndClose() }
    }
    setTimeout(() => window.addEventListener('mousedown', onDown), 0)
    window.addEventListener('keydown', onKey, true)
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey, true) }
  }, [note, annId])

  /** never lose what was typed: every exit path writes the note first */
  const commit = () => {
    if (ann && note !== ann.note) { s.updateAnn(ann.id, { note }); return note }
    return ann?.note || ''
  }
  const commitAndClose = () => { commit(); onClose() }

  const links = useMemo(() => (ann ? linksFor(s, { type: 'annotation', id: ann.id }) : []), [s.links, annId])
  if (!ann) return null

  const W = 330
  const left = Math.max(8, Math.min(window.innerWidth - W - 8, x - W / 2))
  const top = Math.max(8, Math.min(window.innerHeight - 300, y + 12))
  const tagPool = Array.from(new Set(s.anns.flatMap((a) => a.tags))).slice(0, 40)

  return (
    <div className="ann-pop" ref={ref} style={{ left, top, width: W }}>
      <div className="hrow" style={{ padding: '8px 10px 0' }}>
        <span className="a-loc faint" style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '.06em' }}>
          {ann.anchor.label || (ann.anchor.page != null ? `p. ${ann.anchor.page}` : 'note')} · {PALETTE[ann.color]?.name || ann.color}
        </span>
        <div className="spacer" />
        <button className="btn sm icon" title={ann.favorite ? 'Unstar' : 'Star'}
          onClick={() => s.updateAnn(ann.id, { favorite: !ann.favorite })}>
          <Star size={13} fill={ann.favorite ? 'var(--hl-yellow)' : 'none'} color={ann.favorite ? 'var(--hl-yellow)' : 'currentColor'} />
        </button>
        <button className="btn sm icon" title="Save and close (Esc)" onClick={commitAndClose}><X size={13} /></button>
      </div>

      {ann.image && (
        <img src={ann.image} alt="area capture"
          style={{ maxWidth: 'calc(100% - 24px)', margin: '10px 12px 0', borderRadius: 4, border: '1px solid var(--border)' }} />
      )}
      {ann.text ? (
        <div className="quote" style={{ borderColor: colorHex(ann.color) }}>{ann.text}</div>
      ) : ann.image ? null : (
        <div className="quote" style={{ borderColor: colorHex(ann.color), fontStyle: 'italic', color: 'var(--text-faint)' }}>
          {ann.type === 'ink' ? 'Freehand drawing' : 'No captured text'}
        </div>
      )}

      <textarea
        ref={taRef} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="Write a note…  ((ref)) to cite another highlight, [[link]] to a note"
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) commitAndClose()
        }}
      />

      <div style={{ padding: '0 12px 8px' }}>
        <TagEditor tags={ann.tags} onChange={(tags) => s.updateAnn(ann.id, { tags })} suggestions={tagPool} />
      </div>

      <div className="colors" style={{ padding: '0 12px 10px' }}>
        <ColorRow value={ann.color} onPick={(c) => s.updateAnn(ann.id, { color: c })} size={17} />
      </div>

      {!!links.length && (
        <div style={{ padding: '0 12px 10px' }}>
          <div className="faint" style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.08em', marginBottom: 4 }}>
            References
          </div>
          {links.map((l) => {
            const other = l.from.id === ann.id ? l.to : l.from
            const info = targetLabel(s, other)
            const outgoing = l.from.id === ann.id
            return (
              <div key={l.id} className="hrow" style={{ fontSize: 11.5, marginBottom: 3 }}>
                <span className="faint" style={{ flex: '0 0 auto' }}>{outgoing ? '→' : '←'}</span>
                <span className="chip plain" style={{ maxWidth: 200 }}>{l.kind}</span>
                <span className="nowrap" style={{ flex: 1, cursor: 'pointer' }} title={info.title}
                  onClick={() => {
                    if (other.type === 'annotation') {
                      const target = s.anns.find((a) => a.id === other.id)
                      if (target) {
                        if (target.docId !== s.activeDocId) s.openDoc(target.docId)
                        setTimeout(() => s.jumpTo({ anchor: target.anchor, annId: target.id, page: target.anchor.page }), 60)
                      }
                    } else if (other.type === 'note') {
                      s.set({ activeNoteId: other.id, leftPanel: 'notes', notesOpen: true })
                    } else if (other.type === 'doc') s.openDoc(other.id)
                    onClose()
                  }}>{info.title}</span>
                <button className="btn sm icon" title="Remove reference" onClick={() => s.deleteLink(l.id)}><Trash2 size={11} /></button>
              </div>
            )
          })}
        </div>
      )}

      <div className="pop-foot">
        <button className="btn sm" title="Copy quote" onClick={() => { copy(ann.text); s.toast('Quote copied') }}><Copy size={13} /></button>
        <button className="btn sm" title="Copy with citation"
          onClick={() => { copy(doc ? blockQuote(ann, doc, s.settings.citationStyle) : ann.text); s.toast('Quote + citation copied') }}>
          <Quote size={13} />
        </button>
        <button className="btn sm" title="Link this to another highlight or note"
          onClick={() => { commit(); s.startLink({ type: 'annotation', id: ann.id, docId: ann.docId }); onClose() }}>
          <Link2 size={13} />
        </button>
        <button className="btn sm" title="Turn into a full note"
          onClick={() => {
            const body = commit()
            const quote = squishQuote(ann.text)
            const n = s.addNote({
              docId: ann.docId,
              title: (quote || 'Note').slice(0, 60),
              body: [
                quote ? `> ${quote}` : '',
                doc ? `>\n> — ${inText(doc, s.settings.citationStyle, ann.anchor.label)}` : '',
                '',
                `((${ann.id}))`,
                '',
                body,
              ].filter((l) => l !== null).join('\n'),
              anchor: ann.anchor,
              tags: ann.tags,
            })
            s.addLink({ type: 'annotation', id: ann.id, docId: ann.docId }, { type: 'note', id: n.id, docId: ann.docId }, 'expands on')
            s.set({ notesOpen: true, activeNoteId: n.id })
            s.toast('Note created from highlight')
            onClose()
          }}>
          <StickyNote size={13} />
        </button>
        <div className="spacer" />
        <button className="btn sm danger" title="Delete" onClick={() => { s.deleteAnn(ann.id); onClose() }}><Trash2 size={13} /></button>
      </div>
    </div>
  )
}
