import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bold, Code, Copy, Download, Eye, Heading2, Italic, Link2, List, ListChecks, MapPin, Pin,
  Plus, Quote, StickyNote, Trash2, Columns2, PanelTop, Hash, Table, X,
} from 'lucide-react'
import { useApp, docById, notesForDoc } from '../../lib/store'
import { inPages, type Note } from '../../lib/types'
import { copy, cx, fmtDate, slug } from '../../lib/util'
import { saveAs } from '../../lib/platform'
import { prefixLines, renderMarkdown, toggleWrap } from '../../lib/md'
import { Empty, TagEditor } from '../common'
import { RefPicker } from '../RefPicker'

export function NotesPane() {
  const s = useApp()
  const doc = docById(s, s.activeDocId)
  const [scope, setScope] = useState<'doc' | 'all'>('doc')
  const [mode, setMode] = useState<'edit' | 'preview' | 'split'>('edit')
  const [picker, setPicker] = useState<null | 'insert' | 'link'>(null)
  const [q, setQ] = useState('')

  const notes = useMemo(() => {
    const base = scope === 'doc' ? notesForDoc(s, s.activeDocId ?? null) : [...s.notes].sort((a, b) => b.updatedAt - a.updatedAt)
    if (!q.trim()) return base
    const n = q.toLowerCase()
    return base.filter((x) => x.title.toLowerCase().includes(n) || x.body.toLowerCase().includes(n) || x.tags.join(' ').toLowerCase().includes(n))
  }, [s.notes, s.activeDocId, scope, q])

  const active = s.notes.find((n) => n.id === s.activeNoteId) || null
  const [listOpen, setListOpen] = useState(true)

  useEffect(() => {
    if (!active && notes.length) s.set({ activeNoteId: notes[0].id })
  }, [notes.length, active])

  return (
    <div className="notes-pane">
      <div className="panel-head">
        <h3>Notes</h3>
        <div className="spacer" />
        <button className={cx('btn sm', scope === 'doc' && 'active')} onClick={() => setScope('doc')} title="Only notes on this document">Doc</button>
        <button className={cx('btn sm', scope === 'all' && 'active')} onClick={() => setScope('all')} title="Every note">All</button>
        <button className="btn sm icon" title="New note (⌘⇧N)"
          onClick={() => { const n = s.addNote({ docId: scope === 'all' ? null : s.activeDocId, title: 'Untitled note' }); s.set({ activeNoteId: n.id }) }}>
          <Plus size={13} />
        </button>
        {s.leftPanel === 'notes' && (
          <button className="btn sm icon" title="Close panel" onClick={() => s.set({ leftPanel: null })}><X size={13} /></button>
        )}
      </div>

      <div className={cx('stack')} style={{ flex: listOpen ? '0 0 auto' : '0 0 auto', maxHeight: listOpen ? '38%' : 26, overflow: 'hidden', borderBottom: '1px solid var(--border)' }}>
        <div className="panel-tools" style={{ borderBottom: 0, paddingBottom: 4 }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Filter ${notes.length} note${notes.length === 1 ? '' : 's'}`} style={{ height: 22, fontSize: 11.5 }} />
          <button className="btn sm icon" onClick={() => setListOpen((v) => !v)} title={listOpen ? 'Collapse list' : 'Expand list'}>
            <PanelTop size={12} />
          </button>
        </div>
        {listOpen && (
          <div style={{ overflow: 'auto' }}>
            {!notes.length && <Empty icon={<StickyNote size={20} />} title="No notes yet" hint="Notes live beside the text. Create one, or send a highlight here." />}
            {notes.map((n) => (
              <div key={n.id} className={cx('row', n.id === s.activeNoteId && 'on')} onClick={() => {
                if (s.linkSource) { s.addLink(s.linkSource, { type: 'note', id: n.id, docId: n.docId }, 'relates to'); s.toast('Reference created'); return }
                s.set({ activeNoteId: n.id })
                if (n.docId && n.docId !== s.activeDocId) s.openDoc(n.docId)
              }}>
                <div className="r-main">
                  <div className="r-title">{n.pinned ? '📌 ' : ''}{n.title || 'Untitled'}</div>
                  <div className="r-sub">
                    {fmtDate(n.updatedAt)}
                    {scope === 'all' && n.docId ? ` · ${docById(s, n.docId)?.title?.slice(0, 22) || 'doc'}` : ''}
                    {n.anchor ? ' · 📍' : ''}
                  </div>
                  {!!n.body && <div className="r-snip">{n.body.slice(0, 140)}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {active ? (
        <NoteEditor
          key={active.id}
          note={active}
          mode={mode}
          setMode={setMode}
          onPick={(k) => setPicker(k)}
        />
      ) : (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
          <Empty icon={<StickyNote size={22} />} title="No note selected"
            action={<button className="btn primary" onClick={() => s.addNote({ docId: s.activeDocId })}>New note</button>} />
        </div>
      )}

      {picker && active && (
        <RefPicker
          title={picker === 'insert' ? 'Insert a reference into this note' : 'Link this note to…'}
          onClose={() => setPicker(null)}
          onPick={(t) => {
            if (picker === 'link') {
              s.addLink({ type: 'note', id: active.id, docId: active.docId }, t, 'relates to')
              s.toast('Reference created')
            } else {
              const token = t.type === 'annotation' ? `((${t.id}))` : t.type === 'doc' ? `{{${t.id}}}` : `[[${s.notes.find((n) => n.id === t.id)?.title || 'note'}]]`
              s.updateNote(active.id, { body: `${active.body}${active.body.endsWith('\n') || !active.body ? '' : '\n'}${token} ` })
            }
            setPicker(null)
          }}
        />
      )}
    </div>
  )
}

/* ==================================================================== */

function NoteEditor({ note, mode, setMode, onPick }: {
  note: Note
  mode: 'edit' | 'preview' | 'split'
  setMode: (m: 'edit' | 'preview' | 'split') => void
  onPick: (k: 'insert' | 'link') => void
}) {
  const s = useApp()
  const [title, setTitle] = useState(note.title)
  const [body, setBody] = useState(note.body)
  const ta = useRef<HTMLTextAreaElement>(null)
  const savedRef = useRef({ title: note.title, body: note.body })

  useEffect(() => { setTitle(note.title); setBody(note.body); savedRef.current = { title: note.title, body: note.body } }, [note.id])

  // adopt edits that came from elsewhere (inserted references, quotes sent
  // over from the reader) without clobbering what is being typed here
  useEffect(() => {
    if (note.body !== savedRef.current.body) { savedRef.current.body = note.body; setBody(note.body) }
    if (note.title !== savedRef.current.title) { savedRef.current.title = note.title; setTitle(note.title) }
  }, [note.body, note.title])

  // autosave
  useEffect(() => {
    const t = setTimeout(() => {
      if (title !== savedRef.current.title || body !== savedRef.current.body) {
        s.updateNote(note.id, { title, body })
        savedRef.current = { title, body }
      }
    }, 450)
    return () => clearTimeout(t)
  }, [title, body, note.id])

  const ctx = useMemo(() => ({
    noteTitles: new Map(s.notes.map((n) => [n.title.toLowerCase(), n.id])),
    annotations: new Map(s.anns.map((a) => [a.id, { text: a.text, label: a.anchor.label, docTitle: docById(s, a.docId)?.title }])),
    docTitles: new Map(s.docs.map((d) => [d.id, d.title])),
  }), [s.notes, s.anns, s.docs])

  const html = useMemo(() => renderMarkdown(body, ctx), [body, ctx])

  const apply = (fn: (v: string, a: number, b: number) => { value: string; start: number; end: number }) => {
    const el = ta.current
    if (!el) return
    const r = fn(body, el.selectionStart, el.selectionEnd)
    setBody(r.value)
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(r.start, r.end) })
  }

  const onPreviewClick = (e: React.MouseEvent) => {
    const t = (e.target as HTMLElement).closest('a')
    if (!t) return
    e.preventDefault()
    const annId = t.getAttribute('data-ann')
    const noteId = t.getAttribute('data-note')
    const docId = t.getAttribute('data-doc')
    const wanted = t.getAttribute('data-title')
    if (annId) {
      const a = s.anns.find((x) => x.id === annId)
      if (a) {
        if (a.docId !== s.activeDocId) s.openDoc(a.docId)
        setTimeout(() => s.jumpTo({ annId: a.id, anchor: a.anchor, page: a.anchor.page }), a.docId !== s.activeDocId ? 420 : 0)
      } else s.toast('That highlight no longer exists', 'err')
      return
    }
    if (noteId) { s.set({ activeNoteId: noteId }); return }
    if (docId) { s.openDoc(docId); return }
    if (wanted) {
      const created = s.addNote({ docId: note.docId, title: wanted, body: '' })
      s.toast(`Created note “${wanted}”`)
      s.set({ activeNoteId: created.id })
      return
    }
    const href = t.getAttribute('href')
    if (href && /^https?:/.test(href)) window.open(href, '_blank', 'noreferrer')
  }

  const backlinks = s.links.filter((l) => l.to.type === 'note' && l.to.id === note.id)
  const outlinks = s.links.filter((l) => l.from.type === 'note' && l.from.id === note.id)

  return (
    <div className="note-editor">
      <div className="hrow" style={{ padding: '7px 10px 4px', gap: 6 }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Note title"
          style={{ border: 0, background: 'transparent', fontSize: 14, fontWeight: 600, padding: 0 }} />
        <button className="btn sm icon" title={note.pinned ? 'Unpin' : 'Pin to top'} onClick={() => s.updateNote(note.id, { pinned: !note.pinned })}>
          <Pin size={13} fill={note.pinned ? 'currentColor' : 'none'} />
        </button>
        <button className="btn sm icon" title="Delete note" onClick={() => s.deleteNote(note.id)}><Trash2 size={13} /></button>
      </div>

      <div style={{ padding: '0 10px 6px' }}>
        <TagEditor tags={note.tags} onChange={(tags) => s.updateNote(note.id, { tags })}
          suggestions={Array.from(new Set(s.notes.flatMap((n) => n.tags)))} />
      </div>

      <div className="toolbar">
        <button className="btn sm icon" title="Bold (⌘B)" onClick={() => apply((v, a, b) => toggleWrap(v, a, b, '**'))}><Bold size={13} /></button>
        <button className="btn sm icon" title="Italic (⌘I)" onClick={() => apply((v, a, b) => toggleWrap(v, a, b, '*'))}><Italic size={13} /></button>
        <button className="btn sm icon" title="Code" onClick={() => apply((v, a, b) => toggleWrap(v, a, b, '`'))}><Code size={13} /></button>
        <button className="btn sm icon" title="Heading" onClick={() => apply((v, a, b) => prefixLines(v, a, b, '## '))}><Heading2 size={13} /></button>
        <button className="btn sm icon" title="Quote" onClick={() => apply((v, a, b) => prefixLines(v, a, b, '> '))}><Quote size={13} /></button>
        <button className="btn sm icon" title="Bullet list" onClick={() => apply((v, a, b) => prefixLines(v, a, b, '- '))}><List size={13} /></button>
        <button className="btn sm icon" title="Task list" onClick={() => apply((v, a, b) => prefixLines(v, a, b, '- [ ] '))}><ListChecks size={13} /></button>
        <button className="btn sm icon" title="Table" onClick={() => apply((v, a, b) => ({
          value: v.slice(0, a) + '\n| Column | Column |\n| --- | --- |\n|  |  |\n' + v.slice(b), start: a + 1, end: a + 1,
        }))}><Table size={13} /></button>
        <div className="sep" />
        <button className="btn sm icon" title="Insert a reference to a highlight, note or document" onClick={() => onPick('insert')}><Hash size={13} /></button>
        <button className="btn sm icon" title="Link this note to something" onClick={() => onPick('link')}><Link2 size={13} /></button>
        <button className="btn sm icon" title="Pin this note to the current reading position"
          onClick={() => {
            const page = s.reader.page
            const kind = docById(s, s.activeDocId)?.kind
            const isPdf = kind === 'pdf'
            s.updateNote(note.id, {
              anchor: { kind: isPdf ? 'pdf-text' : 'dom', page: isPdf ? page : page - 1, label: inPages(kind) ? `p. ${page}` : `§ ${page}` },
              docId: s.activeDocId,
            })
            s.toast('Note pinned to this position')
          }}><MapPin size={13} /></button>
        <div className="spacer" />
        <button className={cx('btn sm icon', mode === 'edit' && 'active')} title="Edit" onClick={() => setMode('edit')}><Bold size={13} style={{ opacity: 0 }} /><span style={{ position: 'absolute', fontSize: 10 }}>M↓</span></button>
        <button className={cx('btn sm icon', mode === 'split' && 'active')} title="Split" onClick={() => setMode('split')}><Columns2 size={13} /></button>
        <button className={cx('btn sm icon', mode === 'preview' && 'active')} title="Preview" onClick={() => setMode('preview')}><Eye size={13} /></button>
        <button className="btn sm icon" title="Copy markdown" onClick={() => { copy(`# ${title}\n\n${body}`); s.toast('Note copied') }}><Copy size={13} /></button>
        <button className="btn sm icon" title="Save as Markdown…" onClick={() => saveAs(`${slug(title) || 'note'}.md`, `# ${title}\n\n${body}`, 'text/markdown')}><Download size={13} /></button>
      </div>

      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {mode !== 'preview' && (
          <textarea
            ref={ta} value={body} onChange={(e) => setBody(e.target.value)}
            placeholder={'Write freely.\n\n**bold**, *italic*, - lists, > quotes\n[[Another note]] links notes together\n((highlight-id)) cites a passage — use the # button'}
            style={{ flex: 1, minWidth: 0 }}
            onKeyDown={(e) => {
              e.stopPropagation()
              const mod = e.metaKey || e.ctrlKey
              if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); apply((v, a, b) => toggleWrap(v, a, b, '**')) }
              if (mod && e.key.toLowerCase() === 'i') { e.preventDefault(); apply((v, a, b) => toggleWrap(v, a, b, '*')) }
              if (e.key === 'Tab') {
                e.preventDefault()
                apply((v, a, b) => ({ value: v.slice(0, a) + '  ' + v.slice(b), start: a + 2, end: a + 2 }))
              }
            }}
          />
        )}
        {mode !== 'edit' && (
          <div className="note-preview" onClick={onPreviewClick}
            style={{ borderLeft: mode === 'split' ? '1px solid var(--border)' : undefined, flex: 1, minWidth: 0 }}
            dangerouslySetInnerHTML={{ __html: html }} />
        )}
      </div>

      {(!!backlinks.length || !!outlinks.length || note.anchor) && (
        <div style={{ borderTop: '1px solid var(--border)', padding: '6px 10px', maxHeight: 130, overflow: 'auto' }}>
          {note.anchor && (
            <button className="chip" onClick={() => s.jumpTo({ anchor: note.anchor, page: note.anchor?.page, section: note.anchor?.page })}>
              <MapPin size={9} /> {note.anchor.label || 'pinned position'}
            </button>
          )}
          {[...outlinks.map((l) => ({ l, other: l.to, dir: '→' })), ...backlinks.map((l) => ({ l, other: l.from, dir: '←' }))].map(({ l, other, dir }) => {
            const label = other.type === 'annotation'
              ? s.anns.find((a) => a.id === other.id)?.text?.slice(0, 60)
              : other.type === 'note' ? s.notes.find((n) => n.id === other.id)?.title
                : docById(s, other.id)?.title
            return (
              <div key={l.id + dir} className="hrow" style={{ fontSize: 11.5, marginTop: 3 }}>
                <span className="faint">{dir}</span>
                <span className="chip plain">{l.kind}</span>
                <span className="nowrap" style={{ flex: 1, cursor: 'pointer' }} onClick={() => {
                  if (other.type === 'annotation') {
                    const a = s.anns.find((x) => x.id === other.id)
                    if (a) { if (a.docId !== s.activeDocId) s.openDoc(a.docId); setTimeout(() => s.jumpTo({ annId: a.id, anchor: a.anchor, page: a.anchor.page }), 300) }
                  } else if (other.type === 'note') s.set({ activeNoteId: other.id })
                  else s.openDoc(other.id)
                }}>{label || 'missing'}</span>
                <button className="btn sm icon" title="Remove this reference" onClick={() => s.deleteLink(l.id)}><Trash2 size={10} /></button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
