import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CaseSensitive, ChevronDown, ChevronUp, Library, Regex, Search, WholeWord, X, FileText, Highlighter, StickyNote } from 'lucide-react'
import { getText } from '../../lib/db'
import { searchLibrary, searchPages, type LibHit, type SearchOpts, type TextHit } from '../../lib/search'
import { useApp, docById } from '../../lib/store'
import { cx, debounce, truncate } from '../../lib/util'
import { Empty } from '../common'
import { inPages, type DocKind } from '../../lib/types'

const locatorLabel = (kind: DocKind | undefined, page: number) =>
  kind === 'pdf' ? `page ${page}` : `${inPages(kind) ? 'page' : 'section'} ${page + 1}`

/** library snippets arrive with the match wrapped in ⟦…⟧ */
function renderSnippet(snippet: string) {
  const parts = snippet.split(/⟦|⟧/)
  if (parts.length < 3) return snippet
  return (
    <>
      <span className="faint">{parts[0]}</span>
      <mark style={{ background: 'var(--accent-soft)', color: 'var(--accent)', fontWeight: 600, padding: '0 2px', borderRadius: 3 }}>{parts[1]}</mark>
      <span className="faint">{parts.slice(2).join('')}</span>
    </>
  )
}

export function SearchPanel() {
  const s = useApp()
  const doc = docById(s, s.activeDocId)
  const isPdf = doc?.kind === 'pdf'
  const [q, setQ] = useState(s.reader.searchQuery || '')
  const [opts, setOpts] = useState<SearchOpts>(s.reader.searchOpts || {})
  const [scope, setScope] = useState<'doc' | 'library'>('doc')
  const [hits, setHits] = useState<TextHit[]>([])
  const [libHits, setLibHits] = useState<LibHit[]>([])
  const [cursor, setCursor] = useState(0)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { inputRef.current?.focus(); inputRef.current?.select() }, [])
  useEffect(() => { setQ(s.reader.searchQuery || '') }, [s.reader.searchQuery])

  const run = useMemo(() => debounce(async (query: string, o: SearchOpts, sc: 'doc' | 'library') => {
    s.setReader({ searchQuery: query, searchOpts: o })
    if (!query.trim()) { setHits([]); setLibHits([]); return }
    setBusy(true)
    try {
      if (sc === 'doc') {
        if (!s.activeDocId) { setHits([]); return }
        const t = await getText(s.activeDocId)
        setHits(t ? searchPages(t.pages, query, o, isPdf ? 1 : 0) : [])
        setLibHits([])
      } else {
        setLibHits(await searchLibrary(query, s.docs, s.anns, s.notes, o))
        setHits([])
      }
    } finally { setBusy(false) }
  }, 240), [s.activeDocId, isPdf, s.docs.length, s.anns.length, s.notes.length])

  useEffect(() => { run(q, opts, scope) }, [q, opts, scope])

  const jumpToHit = (i: number) => {
    const h = hits[i]
    if (!h) return
    setCursor(i)
    if (isPdf) s.jumpTo({ page: h.page })
    else s.jumpTo({ section: h.page })
  }

  const groups = useMemo(() => {
    const m = new Map<number, TextHit[]>()
    for (const h of hits) {
      if (!m.has(h.page)) m.set(h.page, [])
      m.get(h.page)!.push(h)
    }
    return Array.from(m.entries())
  }, [hits])

  return (
    <>
      <div className="panel-tools" style={{ flexWrap: 'wrap' }}>
        <Search size={13} className="faint" />
        <input
          ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search"
          style={{ height: 24 }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); jumpToHit(e.shiftKey ? Math.max(0, cursor - 1) : Math.min(hits.length - 1, cursor + 1)) }
            if (e.key === 'Escape') { setQ(''); s.setReader({ searchQuery: '' }) }
          }}
        />
        {q && <button className="btn sm icon" title="Clear the search (Esc)" onClick={() => { setQ(''); s.setReader({ searchQuery: '' }) }}><X size={12} /></button>}
      </div>
      <div className="panel-tools" style={{ gap: 4 }}>
        <button className={cx('btn sm icon', opts.caseSensitive && 'active')} title="Match case"
          onClick={() => setOpts((o) => ({ ...o, caseSensitive: !o.caseSensitive }))}><CaseSensitive size={13} /></button>
        <button className={cx('btn sm icon', opts.wholeWord && 'active')} title="Whole word"
          onClick={() => setOpts((o) => ({ ...o, wholeWord: !o.wholeWord }))}><WholeWord size={13} /></button>
        <button className={cx('btn sm icon', opts.regex && 'active')} title="Regular expression"
          onClick={() => setOpts((o) => ({ ...o, regex: !o.regex }))}><Regex size={13} /></button>
        <div className="sep" />
        <button className={cx('btn sm', scope === 'doc' && 'active')} title="Search inside this document" onClick={() => setScope('doc')} disabled={!s.activeDocId}>
          <FileText size={12} /> This doc
        </button>
        <button className={cx('btn sm', scope === 'library' && 'active')} title="Search every document, highlight and note" onClick={() => setScope('library')}>
          <Library size={12} /> Library
        </button>
      </div>

      {scope === 'doc' && !!hits.length && (
        <div className="panel-tools" style={{ justifyContent: 'space-between' }}>
          <span className="faint tabular">{hits.length} match{hits.length === 1 ? '' : 'es'} · {cursor + 1}/{hits.length}</span>
          <div className="hrow" style={{ gap: 2 }}>
            <button className="btn sm icon" title="Previous match (⇧⏎)" onClick={() => jumpToHit(Math.max(0, cursor - 1))}><ChevronUp size={13} /></button>
            <button className="btn sm icon" title="Next match (⏎)" onClick={() => jumpToHit(Math.min(hits.length - 1, cursor + 1))}><ChevronDown size={13} /></button>
          </div>
        </div>
      )}

      <div className="panel-body">
        {busy && <div className="pad faint">Searching…</div>}
        {!busy && !q.trim() && (
          <Empty icon={<Search size={22} />} title="Search" hint="Find text in this document, or search every document, highlight and note in your library." />
        )}
        {!busy && q.trim() && scope === 'doc' && !hits.length && <Empty title="No matches" hint="Try a different spelling, or search the whole library." />}

        {scope === 'doc' && groups.map(([page, list]) => (
          <div key={page}>
            <div className="section-label">{isPdf ? `Page ${page}` : `Section ${page + 1}`} · {list.length}</div>
            {list.map((h) => {
              const idx = hits.indexOf(h)
              return (
                <div key={`${h.page}-${h.start}`} className={cx('row', idx === cursor && 'on')} onClick={() => jumpToHit(idx)}>
                  <div className="r-main">
                    <div className="r-snip" style={{ fontFamily: 'var(--font-serif)' }}>
                      <span className="faint">…{truncate(h.before, 60)}</span>
                      <mark style={{ background: 'var(--accent-soft)', color: 'var(--accent)', fontWeight: 600, padding: '0 2px', borderRadius: 3 }}>{h.match}</mark>
                      <span className="faint">{truncate(h.after, 60)}…</span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        ))}

        {scope === 'library' && libHits.map((h) => (
          <div key={h.id} className="row" onClick={() => {
            if (h.kind === 'note') { s.set({ activeNoteId: h.id, notesOpen: true, leftPanel: 'notes' }); if (h.docId) s.openDoc(h.docId); return }
            if (h.kind === 'annotation') {
              const a = s.anns.find((x) => x.id === h.id)
              if (a) { if (a.docId !== s.activeDocId) s.openDoc(a.docId); setTimeout(() => s.jumpTo({ annId: a.id, anchor: a.anchor, page: a.anchor.page }), 380) }
              return
            }
            if (h.docId) {
              if (h.docId !== s.activeDocId) s.openDoc(h.docId)
              if (h.page != null) setTimeout(() => s.jumpTo(s.docs.find((d) => d.id === h.docId)?.kind === 'pdf' ? { page: h.page } : { section: h.page }), 420)
            }
          }}>
            <div style={{ paddingTop: 2 }}>
              {h.kind === 'note' ? <StickyNote size={13} className="faint" /> : h.kind === 'annotation' ? <Highlighter size={13} className="faint" /> : <FileText size={13} className="faint" />}
            </div>
            <div className="r-main">
              <div className="r-title">{h.title}</div>
              <div className="r-snip">{renderSnippet(h.snippet)}</div>
              {h.page != null && <div className="r-sub">{locatorLabel(s.docs.find((d) => d.id === h.docId)?.kind, h.page)}</div>}
            </div>
          </div>
        ))}
        {scope === 'library' && q.trim() && !libHits.length && !busy && <Empty title="Nothing found" />}
      </div>
    </>
  )
}
