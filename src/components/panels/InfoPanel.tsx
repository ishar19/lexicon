import React, { useEffect, useState } from 'react'
import { Copy, Download, FileDown, FolderOpen, Star, Trash2, BookMarked, Clock, Highlighter, StickyNote, Link2 } from 'lucide-react'
import { isDesktop, revealInFinder } from '../../lib/platform'
import { relocateDoc } from '../../lib/desktop'
import { useApp, annsForDoc, docById, notesForDoc } from '../../lib/store'
import { CITE_STYLES, bibliography, bibtex, inText, ris } from '../../lib/citations'
import { exportBibtex, exportOriginalFile, exportRis } from '../../lib/exporter'
import { copy, cx, fmtBytes, fmtDate, fmtDuration } from '../../lib/util'
import { Confirm, Empty, TagEditor } from '../common'
import { makeCiteKey } from '../../lib/importers'
import { inPages } from '../../lib/types'

const FIELDS: { key: string; label: string; placeholder?: string }[] = [
  { key: 'title', label: 'Title' },
  { key: 'author', label: 'Author(s)', placeholder: 'Last, First; Last, First' },
  { key: 'year', label: 'Year' },
  { key: 'publisher', label: 'Publisher' },
  { key: 'journal', label: 'Journal / container' },
  { key: 'volume', label: 'Volume / issue' },
  { key: 'pages', label: 'Pages' },
  { key: 'edition', label: 'Edition' },
  { key: 'doi', label: 'DOI' },
  { key: 'isbn', label: 'ISBN' },
  { key: 'url', label: 'URL' },
  { key: 'citeKey', label: 'Citation key' },
]

export function InfoPanel() {
  const s = useApp()
  const doc = docById(s, s.activeDocId)
  const [confirm, setConfirm] = useState(false)
  const [style, setStyle] = useState(s.settings.citationStyle)

  if (!doc) return <Empty title="No document open" hint="Open something from your library." />

  const anns = annsForDoc(s, doc.id)
  const notes = notesForDoc(s, doc.id)
  const links = s.links.filter((l) => l.from.docId === doc.id || l.to.docId === doc.id)

  return (
    <div className="panel-body">
      {doc.cover && (
        <div style={{ padding: 12, display: 'flex', justifyContent: 'center' }}>
          <img src={doc.cover} alt="" style={{ maxWidth: 130, borderRadius: 4, boxShadow: 'var(--shadow-2)' }} />
        </div>
      )}

      <div className="pad">
        <div className="hrow" style={{ marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
          <span className="pill"><BookMarked size={11} /> {doc.kind.toUpperCase()}</span>
          <span className="pill"><Highlighter size={11} /> {anns.length}</span>
          <span className="pill"><StickyNote size={11} /> {notes.length}</span>
          <span className="pill"><Link2 size={11} /> {links.length}</span>
          <span className="pill"><Clock size={11} /> {fmtDuration(doc.readingSeconds || 0)}</span>
          <button className={cx('btn sm icon', doc.starred && 'active')} title="Star this document"
            onClick={() => s.updateDoc(doc.id, { starred: !doc.starred })}>
            <Star size={13} fill={doc.starred ? 'var(--hl-yellow)' : 'none'} color={doc.starred ? 'var(--hl-yellow)' : 'currentColor'} />
          </button>
        </div>

        <div className="progressline" style={{ maxWidth: '100%', marginBottom: 12 }}>
          <i style={{ width: `${Math.round((doc.progress || 0) * 100)}%` }} />
        </div>

        {FIELDS.map((f) => (
          <label className="field" key={f.key}>
            <span>{f.label}</span>
            <input
              value={(doc as any)[f.key] || ''}
              placeholder={f.placeholder}
              onChange={(e) => s.updateDoc(doc.id, { [f.key]: e.target.value } as any)}
              onBlur={() => { if (!doc.citeKey) s.updateDoc(doc.id, { citeKey: makeCiteKey(doc) }) }}
            />
          </label>
        ))}

        <label className="field">
          <span>Abstract / summary</span>
          <textarea rows={4} value={doc.abstract || ''} onChange={(e) => s.updateDoc(doc.id, { abstract: e.target.value })} />
        </label>

        <label className="field">
          <span>Tags</span>
          <TagEditor tags={doc.tags} onChange={(tags) => s.updateDoc(doc.id, { tags })}
            suggestions={Array.from(new Set(s.docs.flatMap((d) => d.tags)))} />
        </label>

        <label className="field">
          <span>Collections</span>
          <TagEditor tags={doc.collections} onChange={(collections) => s.updateDoc(doc.id, { collections })}
            suggestions={Array.from(new Set(s.docs.flatMap((d) => d.collections)))} />
        </label>
      </div>

      <div className="pad" style={{ borderTop: '1px solid var(--border)' }}>
        <div className="hrow" style={{ marginBottom: 6 }}>
          <b style={{ fontSize: 11.5 }}>Citation</b>
          <div className="spacer" />
          <select value={style} onChange={(e) => setStyle(e.target.value as any)} style={{ width: 110, height: 22, fontSize: 11 }}>
            {CITE_STYLES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="cite-box">{bibliography(doc, style)}</div>
        <div className="hrow" style={{ gap: 5, flexWrap: 'wrap' }}>
          <button className="btn sm outline" onClick={() => { copy(bibliography(doc, style)); s.toast('Bibliography copied') }}><Copy size={12} /> Bibliography</button>
          <button className="btn sm outline" onClick={() => { copy(inText(doc, style)); s.toast('In-text citation copied') }}><Copy size={12} /> In-text</button>
          <button className="btn sm outline" onClick={() => { copy(bibtex(doc)); s.toast('BibTeX copied') }}>BibTeX</button>
          <button className="btn sm outline" onClick={() => { copy(ris(doc)); s.toast('RIS copied') }}>RIS</button>
        </div>
        <div className="hint">In-text example: {inText(doc, style, 'p. 42')}</div>
      </div>

      <div className="pad" style={{ borderTop: '1px solid var(--border)' }}>
        <dl className="kv">
          <dt>File</dt>
          <dd className="mono">
            {doc.fileName}
            {isDesktop && doc.path && (
              <>
                <div className="faint" style={{ fontSize: 10.5, wordBreak: 'break-all', marginTop: 2 }}>{doc.path}</div>
                <div className="hrow" style={{ gap: 4, marginTop: 4 }}>
                  <button className="btn sm outline" onClick={() => revealInFinder(doc.path)}>
                    <FolderOpen size={11} /> Reveal in Finder
                  </button>
                  <button className="btn sm outline" title="The file moved — point Lexicon at it again"
                    onClick={() => relocateDoc(doc.id)}>Relink…</button>
                </div>
              </>
            )}
            {isDesktop && !doc.path && <div className="faint" style={{ fontSize: 10.5 }}>stored inside Lexicon</div>}
          </dd>
          <dt>Size</dt><dd>{fmtBytes(doc.size)}</dd>
          <dt>{inPages(doc.kind) ? 'Pages' : 'Sections'}</dt><dd>{doc.pageCount ?? '—'}</dd>
          <dt>Added</dt><dd>{fmtDate(doc.addedAt)}</dd>
          <dt>Last opened</dt><dd>{fmtDate(doc.openedAt)}</dd>
          <dt>Progress</dt><dd>{Math.round((doc.progress || 0) * 100)}%</dd>
        </dl>
        <div className="hrow" style={{ gap: 5, marginTop: 10, flexWrap: 'wrap' }}>
          <button className="btn sm outline" onClick={() => exportBibtex([doc])}><FileDown size={12} /> .bib</button>
          <button className="btn sm outline" onClick={() => exportRis([doc])}><FileDown size={12} /> .ris</button>
          <button className="btn sm outline" onClick={() => exportOriginalFile(doc).catch((e) => s.toast(e.message, 'err'))}>
            <Download size={12} /> Original file
          </button>
          <button className="btn sm danger" onClick={() => setConfirm(true)}><Trash2 size={12} /> Remove</button>
        </div>
      </div>

      {confirm && (
        <Confirm
          title="Remove this document?"
          danger
          body={<>“{doc.title}” and its {anns.length} annotation{anns.length === 1 ? '' : 's'} and {notes.length} note{notes.length === 1 ? '' : 's'} will be deleted from this browser. Export first if you want to keep them.</>}
          onClose={() => setConfirm(false)}
          onYes={() => { s.deleteDoc(doc.id); s.toast('Document removed') }}
        />
      )}
    </div>
  )
}
