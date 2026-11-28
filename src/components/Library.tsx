import React, { useMemo, useRef, useState } from 'react'
import {
  BookOpen, FileDown, FilePlus2, Grid2x2, Loader2, Rows3, Search, SlidersHorizontal, Star, Trash2, Upload, X, Columns2,
} from 'lucide-react'
import { ACCEPT, importFile } from '../lib/importers'
import { isDesktop, pathOfDrop, pickFiles, type OpenedFile } from '../lib/platform'
import { useApp, allCollections, allTags } from '../lib/store'
import type { DocMeta } from '../lib/types'
import { cx, fmtBytes, fmtDate, hashColor, sortBy } from '../lib/util'
import { exportBackup, exportBibtex } from '../lib/exporter'
import { Confirm, Empty } from './common'

type Sort = 'recent' | 'added' | 'title' | 'author' | 'progress' | 'annotations'

export function Library() {
  const s = useApp()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('recent')
  const [collection, setCollection] = useState<string | null>(null)
  const [tag, setTag] = useState<string | null>(null)
  const [kind, setKind] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState<DocMeta | null>(null)
  const [showFilters, setShowFilters] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const annCount = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of s.anns) m.set(a.docId, (m.get(a.docId) || 0) + 1)
    return m
  }, [s.anns])

  const docs = useMemo(() => {
    let out = s.docs.filter((d) => {
      if (collection && !d.collections.includes(collection)) return false
      if (tag && !d.tags.includes(tag)) return false
      if (kind && d.kind !== kind) return false
      if (q.trim()) {
        const n = q.toLowerCase()
        return d.title.toLowerCase().includes(n) || (d.author || '').toLowerCase().includes(n) ||
          d.tags.join(' ').toLowerCase().includes(n) || (d.publisher || '').toLowerCase().includes(n)
      }
      return true
    })
    if (sort === 'recent') out = sortBy(out, (d) => d.openedAt || d.addedAt, -1)
    else if (sort === 'added') out = sortBy(out, (d) => d.addedAt, -1)
    else if (sort === 'title') out = sortBy(out, (d) => d.title.toLowerCase())
    else if (sort === 'author') out = sortBy(out, (d) => (d.author || 'zzz').toLowerCase())
    else if (sort === 'progress') out = sortBy(out, (d) => d.progress || 0, -1)
    else out = sortBy(out, (d) => annCount.get(d.id) || 0, -1)
    return out
  }, [s.docs, q, sort, collection, tag, kind, annCount])

  const ingest = async (files: (File | OpenedFile)[]) => {
    const list = files.map((f) => ('file' in (f as OpenedFile) ? (f as OpenedFile) : { file: f as File, path: pathOfDrop(f as File) }))
    let ok = 0
    let firstId: string | null = null
    for (const { file, path, mtimeMs } of list) {
      setBusy(`Importing ${file.name}`)
      try {
        // already in the library? just open it again
        const existing = path && s.docs.find((d) => d.path === path)
        if (existing) { firstId = existing.id; ok++; continue }
        const { meta, warning } = await importFile(file, (stage) => setBusy(`${stage}: ${file.name}`), { path, mtimeMs })
        s.addDoc(meta)
        if (!firstId) firstId = meta.id
        ok++
        if (warning) s.toast(warning, 'err')
      } catch (e: any) {
        s.toast(`${file.name}: ${e?.message || e}`, 'err')
      }
    }
    setBusy(null)
    if (ok) s.toast(`Added ${ok} document${ok === 1 ? '' : 's'}${isDesktop ? ' — files stay where they are' : ''}`)
    if (ok === 1 && firstId) s.openDoc(firstId)
  }

  const addFiles = async () => {
    const picked = await pickFiles(ACCEPT)
    if (picked.length) ingest(picked)
  }

  // the command palette and the menu bar both ask for the file picker
  React.useEffect(() => {
    const onAsk = () => { void addFiles() }
    window.addEventListener('lex:add-files', onAsk)
    return () => window.removeEventListener('lex:add-files', onAsk)
  }, [s.docs])

  const collections = allCollections(s)
  const tags = allTags(s)
  const kinds = Array.from(new Set(s.docs.map((d) => d.kind)))

  return (
    <div
      className="library"
      onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => { e.preventDefault(); setDragOver(false); if (e.dataTransfer.files.length) ingest(Array.from(e.dataTransfer.files)) }}
    >
      <div className="lib-head">
        <div>
          <h1>Library</h1>
          <p>
            {s.docs.length} document{s.docs.length === 1 ? '' : 's'} · {s.anns.length} annotation{s.anns.length === 1 ? '' : 's'} · {s.notes.length} note{s.notes.length === 1 ? '' : 's'} · {s.links.length} cross-reference{s.links.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="spacer" />
        <button className="btn primary" title="Add documents — they stay where they are on disk (⌘O)" onClick={addFiles}><FilePlus2 size={14} /> Add documents</button>
        {!isDesktop && (
          <input ref={fileRef} type="file" hidden multiple accept={ACCEPT}
            onChange={(e) => { if (e.target.files?.length) ingest(Array.from(e.target.files)); e.currentTarget.value = '' }} />
        )}
      </div>

      <div className="lib-toolbar">
        <div className="hrow" style={{ flex: '1 1 260px', maxWidth: 420 }}>
          <Search size={14} className="faint" style={{ marginRight: -28, zIndex: 1, marginLeft: 8 }} />
          <input placeholder="Search titles, authors, tags" value={q} onChange={(e) => setQ(e.target.value)} style={{ paddingLeft: 30 }} />
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} style={{ width: 150 }} title="Sort the library">
          <option value="recent">Recently opened</option>
          <option value="added">Recently added</option>
          <option value="title">Title A–Z</option>
          <option value="author">Author A–Z</option>
          <option value="progress">Progress</option>
          <option value="annotations">Most annotated</option>
        </select>
        <button className={cx('btn outline', showFilters && 'active')} title="Filter by type, collection or tag" onClick={() => setShowFilters((v) => !v)}>
          <SlidersHorizontal size={13} /> Filter
        </button>
        <div className="btn-group">
          <button className={cx('btn icon', s.settings.libraryView === 'grid' && 'active')} title="Grid"
            onClick={() => s.patchSettings({ libraryView: 'grid' })}><Grid2x2 size={13} /></button>
          <button className={cx('btn icon', s.settings.libraryView === 'list' && 'active')} title="List"
            onClick={() => s.patchSettings({ libraryView: 'list' })}><Rows3 size={13} /></button>
        </div>
        <div className="spacer" />
        <button className="btn outline" title="Export all citations as BibTeX" onClick={() => exportBibtex(s.docs)}><FileDown size={13} /> .bib</button>
        <button className="btn outline" title="Back up annotations, notes and references"
          onClick={() => exportBackup(s.docs, s.anns, s.notes, s.links, s.settings)}><FileDown size={13} /> Backup</button>
      </div>

      {showFilters && (
        <div className="lib-toolbar" style={{ gap: 5 }}>
          {!!kinds.length && (
            <>
              <span className="faint" style={{ fontSize: 11 }}>Type</span>
              {kinds.map((k) => (
                <button key={k} className={cx('chip', kind !== k && 'plain')} onClick={() => setKind(kind === k ? null : k)}>{k.toUpperCase()}</button>
              ))}
            </>
          )}
          {!!collections.length && (
            <>
              <span className="faint" style={{ fontSize: 11, marginLeft: 10 }}>Collections</span>
              {collections.map(([c, n]) => (
                <button key={c} className={cx('chip', collection !== c && 'plain')} onClick={() => setCollection(collection === c ? null : c)}>{c} · {n}</button>
              ))}
            </>
          )}
          {!!tags.length && (
            <>
              <span className="faint" style={{ fontSize: 11, marginLeft: 10 }}>Tags</span>
              {tags.slice(0, 18).map(([t, n]) => (
                <button key={t} className={cx('chip', tag !== t && 'plain')} onClick={() => setTag(tag === t ? null : t)}>#{t} · {n}</button>
              ))}
            </>
          )}
          {(kind || collection || tag) && (
            <button className="btn sm outline" onClick={() => { setKind(null); setCollection(null); setTag(null) }}><X size={12} /> Clear</button>
          )}
        </div>
      )}

      {busy && (
        <div className="lib-toolbar">
          <span className="pill"><Loader2 size={12} className="spin" /> {busy}</span>
        </div>
      )}

      {!s.docs.length ? (
        <div className={cx('dropzone', dragOver && 'over')} onClick={addFiles} style={{ marginTop: 20 }}>
          <Upload size={26} style={{ opacity: 0.5, marginBottom: 8 }} />
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>Drop PDFs, EPUBs, Word files, Markdown or text here</div>
          <div style={{ marginTop: 4 }}>
            {isDesktop
              ? 'Documents are read where they live — Lexicon keeps your highlights, notes and references beside them, never a copy of the file.'
              : "Everything stays on this machine — files, highlights and notes live in your browser's local storage."}
          </div>
        </div>
      ) : s.settings.libraryView === 'grid' ? (
        <div className="lib-grid">
          {docs.map((d) => <BookCard key={d.id} d={d} anns={annCount.get(d.id) || 0} onDelete={() => setConfirmDel(d)} />)}
          <div className={cx('dropzone', dragOver && 'over')} style={{ margin: 0, aspectRatio: '3/4.2', display: 'grid', placeItems: 'center', padding: 12 }}
            onClick={addFiles}>
            <div><Upload size={20} style={{ opacity: 0.5 }} /><div style={{ marginTop: 6 }}>Add files</div></div>
          </div>
        </div>
      ) : (
        <div className="lib-list">
          {docs.map((d) => <BookRow key={d.id} d={d} anns={annCount.get(d.id) || 0} onDelete={() => setConfirmDel(d)} />)}
        </div>
      )}

      {!!s.docs.length && !docs.length && <Empty title="Nothing matches those filters" />}

      {dragOver && (
        <div style={{
          position: 'fixed', inset: 0, background: 'var(--accent-soft)', border: '3px dashed var(--accent)',
          pointerEvents: 'none', zIndex: 90, display: 'grid', placeItems: 'center',
        }}>
          <div style={{ background: 'var(--bg-2)', padding: '14px 22px', borderRadius: 12, boxShadow: 'var(--shadow-2)', fontSize: 15, fontWeight: 600 }}>
            Drop to add to your library
          </div>
        </div>
      )}

      {confirmDel && (
        <Confirm
          title="Remove document?"
          danger
          body={<>“{confirmDel.title}” and everything you wrote on it will be deleted from this browser.</>}
          onClose={() => setConfirmDel(null)}
          onYes={() => { s.deleteDoc(confirmDel.id); s.toast('Document removed') }}
        />
      )}
    </div>
  )
}

function Cover({ d }: { d: DocMeta }) {
  if (d.cover) return <img src={d.cover} alt="" loading="lazy" />
  const c = hashColor(d.title)
  return (
    <div className="gen" style={{ background: `linear-gradient(155deg, ${c.a}, ${c.b})` }}>
      <div className="gt">{d.title}</div>
      <div className="ga">{d.author || d.kind.toUpperCase()}</div>
    </div>
  )
}

function BookCard({ d, anns, onDelete }: { d: DocMeta; anns: number; onDelete: () => void }) {
  const s = useApp()
  return (
    <div className="book" onClick={() => s.openDoc(d.id)} onContextMenu={(e) => { e.preventDefault(); onDelete() }}>
      <div className="cover">
        <Cover d={d} />
        <span className="kindtag">{d.kind}</span>
        {d.starred && <Star size={13} className="star" fill="var(--hl-yellow)" />}
        {!!d.progress && <div className="prog"><i style={{ width: `${Math.round(d.progress * 100)}%` }} /></div>}
      </div>
      <div className="b-title" title={d.title}>{d.title}</div>
      <div className="b-sub nowrap">{d.author || '—'}</div>
      <div className="b-meta">
        {!!anns && <span>▍{anns}</span>}
        {!!d.pageCount && <span>{d.pageCount}p</span>}
        <span>{fmtDate(d.openedAt || d.addedAt)}</span>
      </div>
    </div>
  )
}

function BookRow({ d, anns, onDelete }: { d: DocMeta; anns: number; onDelete: () => void }) {
  const s = useApp()
  return (
    <div className="book listrow" onClick={() => s.openDoc(d.id)}>
      <div className="cover"><Cover d={d} /></div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="b-title nowrap">{d.title}</div>
        <div className="b-sub nowrap">{[d.author, d.year, d.publisher].filter(Boolean).join(' · ') || '—'}</div>
      </div>
      <div className="hrow faint" style={{ fontSize: 11, gap: 12 }}>
        <span>{d.kind.toUpperCase()}</span>
        <span>{anns} ▍</span>
        <span>{Math.round((d.progress || 0) * 100)}%</span>
        <span>{fmtBytes(d.size)}</span>
        <span style={{ width: 70, textAlign: 'right' }}>{fmtDate(d.openedAt || d.addedAt)}</span>
      </div>
      <div className="hrow" onClick={(e) => e.stopPropagation()}>
        <button className="btn sm icon" title="Open beside the current document"
          onClick={() => { s.set({ compareDocId: d.id }); if (!s.activeDocId) s.openDoc(d.id); s.toast('Opened in the compare pane') }}>
          <Columns2 size={13} />
        </button>
        <button className="btn sm icon" title="Open" onClick={() => s.openDoc(d.id)}><BookOpen size={13} /></button>
        <button className="btn sm icon danger" title="Remove" onClick={onDelete}><Trash2 size={13} /></button>
      </div>
    </div>
  )
}
