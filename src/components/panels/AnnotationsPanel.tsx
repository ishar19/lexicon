import React, { useMemo, useState } from 'react'
import {
  ArrowDownUp, Copy, Download, Highlighter, Link2, Quote, Star, Tag, Trash2, X, Filter,
} from 'lucide-react'
import { useApp, annsForDoc, docById } from '../../lib/store'
import { PALETTE, colorHex, type Annotation } from '../../lib/types'
import { copy, cx, fmtDate, squish } from '../../lib/util'
import { blockQuote } from '../../lib/citations'
import { exportCsv, exportHtml, exportJson, exportMarkdown } from '../../lib/exporter'
import { Empty } from '../common'

type Sort = 'position' | 'newest' | 'oldest' | 'color'

export function AnnotationsPanel({ scope = 'doc' }: { scope?: 'doc' | 'all' }) {
  const s = useApp()
  const doc = docById(s, s.activeDocId)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('position')
  const [colors, setColors] = useState<string[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [onlyNotes, setOnlyNotes] = useState(false)
  const [onlyStars, setOnlyStars] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const [expanded, setExpanded] = useState<string | null>(null)

  const base = scope === 'all' ? s.anns : annsForDoc(s, s.activeDocId)
  const tagPool = useMemo(() => Array.from(new Set(base.flatMap((a) => a.tags))).sort(), [base])

  const list = useMemo(() => {
    let out = base.filter((a) => {
      if (colors.length && !colors.includes(a.color)) return false
      if (tags.length && !tags.some((t) => a.tags.includes(t))) return false
      if (onlyNotes && !a.note.trim()) return false
      if (onlyStars && !a.favorite) return false
      if (q.trim()) {
        const needle = q.toLowerCase()
        if (!(a.text.toLowerCase().includes(needle) || a.note.toLowerCase().includes(needle) || a.tags.join(' ').toLowerCase().includes(needle))) return false
      }
      return true
    })
    if (sort === 'newest') out = [...out].sort((a, b) => b.createdAt - a.createdAt)
    else if (sort === 'oldest') out = [...out].sort((a, b) => a.createdAt - b.createdAt)
    else if (sort === 'color') out = [...out].sort((a, b) => a.color.localeCompare(b.color) || (a.anchor.page ?? 0) - (b.anchor.page ?? 0))
    return out
  }, [base, colors, tags, onlyNotes, onlyStars, q, sort])

  const bundle = () => ({
    doc: doc!, anns: list, notes: s.notes.filter((n) => n.docId === doc?.id),
    links: s.links, docs: s.docs, settings: s.settings,
  })

  return (
    <>
      <div className="panel-tools" style={{ flexWrap: 'wrap' }}>
        <input placeholder={`Filter ${base.length} annotation${base.length === 1 ? '' : 's'}`} value={q} onChange={(e) => setQ(e.target.value)} style={{ height: 24 }} />
        <button className={cx('btn sm icon', showFilters && 'active')} title="Filters" onClick={() => setShowFilters((v) => !v)}><Filter size={13} /></button>
        <button className="btn sm icon" title={`Sort: ${sort}`} onClick={() => setSort(sort === 'position' ? 'newest' : sort === 'newest' ? 'oldest' : sort === 'oldest' ? 'color' : 'position')}>
          <ArrowDownUp size={13} />
        </button>
        {doc && (
          <div style={{ position: 'relative' }}>
            <button className="btn sm icon" title="Export annotations" onClick={() => s.set({ modal: { kind: 'export', payload: doc.id } })}>
              <Download size={13} />
            </button>
          </div>
        )}
      </div>

      {showFilters && (
        <div className="panel-tools" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 7 }}>
          <div className="hrow" style={{ gap: 5, flexWrap: 'wrap' }}>
            {Object.entries(PALETTE).map(([k, v]) => (
              <button key={k} title={v.name} onClick={() => setColors((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]))}
                style={{
                  width: 18, height: 18, borderRadius: '50%', background: v.hex, cursor: 'pointer',
                  border: colors.includes(k) ? '2px solid var(--text)' : '1.5px solid rgba(0,0,0,.15)',
                  opacity: colors.length && !colors.includes(k) ? 0.35 : 1,
                }} />
            ))}
            <div className="spacer" />
            <button className={cx('chip', !onlyNotes && 'plain')} onClick={() => setOnlyNotes((v) => !v)}>with notes</button>
            <button className={cx('chip', !onlyStars && 'plain')} onClick={() => setOnlyStars((v) => !v)}>starred</button>
          </div>
          {!!tagPool.length && (
            <div className="hrow" style={{ gap: 4, flexWrap: 'wrap' }}>
              <Tag size={11} className="faint" />
              {tagPool.map((t) => (
                <button key={t} className={cx('chip', !tags.includes(t) && 'plain')}
                  onClick={() => setTags((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]))}>#{t}</button>
              ))}
            </div>
          )}
          {(colors.length || tags.length || onlyNotes || onlyStars) ? (
            <button className="btn sm outline" onClick={() => { setColors([]); setTags([]); setOnlyNotes(false); setOnlyStars(false) }}>
              <X size={12} /> Clear filters
            </button>
          ) : null}
        </div>
      )}

      <div className="panel-body">
        {!list.length && (
          <Empty icon={<Highlighter size={22} />} title="No annotations yet"
            hint={scope === 'all' ? 'Highlight something in a document and it will show up here.' : 'Select text in the document, then pick a colour.'} />
        )}
        {list.map((a) => (
          <AnnCard key={a.id} a={a} expanded={expanded === a.id} onExpand={() => setExpanded(expanded === a.id ? null : a.id)} showDoc={scope === 'all'} />
        ))}
      </div>
    </>
  )
}

export function AnnCard({ a, expanded, onExpand, showDoc }: { a: Annotation; expanded?: boolean; onExpand?: () => void; showDoc?: boolean }) {
  const s = useApp()
  const doc = docById(s, a.docId)
  const active = s.activeAnnId === a.id
  const links = s.links.filter((l) => l.from.id === a.id || l.to.id === a.id).length

  const go = () => {
    if (s.linkSource) {
      s.addLink(s.linkSource, { type: 'annotation', id: a.id, docId: a.docId }, 'relates to')
      s.toast('Cross-reference created')
      return
    }
    if (a.docId !== s.activeDocId) s.openDoc(a.docId)
    setTimeout(() => s.jumpTo({ annId: a.id, anchor: a.anchor, page: a.anchor.page }), a.docId !== s.activeDocId ? 420 : 0)
    s.set({ activeAnnId: a.id })
  }

  return (
    <div className={cx('acard', active && 'on', expanded && 'expanded')} onClick={go}>
      <i className="bar" style={{ background: colorHex(a.color) }} />
      <div className="a-head">
        <span className="a-loc">{a.anchor.label || (a.anchor.page != null ? `p. ${a.anchor.page}` : '')}</span>
        {a.favorite && <Star size={9} fill="var(--hl-yellow)" color="var(--hl-yellow)" />}
        {!!links && <span className="a-loc" title={`${links} reference(s)`}><Link2 size={9} /> {links}</span>}
        {a.type !== 'highlight' && <span className="a-loc">{a.type}</span>}
        <div className="spacer" />
        {showDoc && doc && <span className="a-loc nowrap" style={{ maxWidth: 110 }}>{doc.title}</span>}
      </div>
      {a.image && <img className="thumb" src={a.image} alt="" />}
      {a.text ? (
        <div className="a-quote" style={{ borderLeft: `2px solid ${colorHex(a.color)}` }} onClick={(e) => { if (onExpand) { e.stopPropagation(); onExpand() } }}>{squish(a.text)}</div>
      ) : !a.image && (
        <div className="a-quote faint" style={{ borderLeft: `2px solid ${colorHex(a.color)}`, fontStyle: 'italic' }}>
          {a.type === 'bookmark' ? 'Bookmark' : a.type === 'ink' ? 'Freehand drawing' : 'Area capture'}
        </div>
      )}
      {a.note && <div className="a-note">{a.note}</div>}
      {!!a.tags.length && <div className="a-tags">{a.tags.map((t) => <span key={t} className="chip plain">#{t}</span>)}</div>}
      <div className="a-actions" onClick={(e) => e.stopPropagation()}>
        <button className="btn sm icon" title="Copy quote" onClick={() => { copy(a.text); s.toast('Copied') }}><Copy size={11} /></button>
        <button className="btn sm icon" title="Copy with citation"
          onClick={() => { copy(doc ? blockQuote(a, doc, s.settings.citationStyle) : a.text); s.toast('Quote + citation copied') }}><Quote size={11} /></button>
        <button className="btn sm icon" title="Link to…" onClick={() => s.startLink({ type: 'annotation', id: a.id, docId: a.docId })}><Link2 size={11} /></button>
        <button className="btn sm icon" title={a.favorite ? 'Unstar' : 'Star'} onClick={() => s.updateAnn(a.id, { favorite: !a.favorite })}><Star size={11} /></button>
        <button className="btn sm icon danger" title="Delete" onClick={() => s.deleteAnn(a.id)}><Trash2 size={11} /></button>
      </div>
    </div>
  )
}
