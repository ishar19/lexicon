import React, { useMemo, useRef, useState } from 'react'
import {
  BookOpen, Download, FileDown, HardDrive, Loader2, Search, Trash2, Upload, Volume2,
} from 'lucide-react'
import { useApp, annsForDoc, docById, notesForDoc } from '../lib/store'
import { CITE_STYLES } from '../lib/citations'
import {
  exportBackup, exportCsv, exportCslJson, exportFullArchive, exportHtml, exportJson, exportMarkdown,
  restoreBackup,
} from '../lib/exporter'
import { estimateStorage, wipeAll } from '../lib/db'
import { PALETTE } from '../lib/types'
import { cx, fmtBytes, modKey, readText } from '../lib/util'
import { speaker } from '../lib/tts'
import { Confirm, Modal, Slider, Toggle } from './common'

export function ModalHost() {
  const s = useApp()
  const m = s.modal
  const close = () => s.set({ modal: null })
  if (!m) return null
  switch (m.kind) {
    case 'settings': return <SettingsModal onClose={close} />
    case 'export': return <ExportModal docId={m.payload} onClose={close} />
    case 'restore': return <RestoreModal onClose={close} />
    case 'lookup': return <LookupModal text={m.payload} onClose={close} />
    case 'compare': return <CompareModal onClose={close} />
    case 'shortcuts': return <ShortcutsModal onClose={close} />
    default: return null
  }
}

/* ---------------------------- settings ---------------------------- */

function SettingsModal({ onClose }: { onClose: () => void }) {
  const s = useApp()
  const st = s.settings
  const [tab, setTab] = useState<'reading' | 'annotation' | 'citations' | 'storage'>('reading')
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null)
  const [wipe, setWipe] = useState(false)
  const voices = useMemo(() => speaker.voices(), [tab])

  React.useEffect(() => { estimateStorage().then(setUsage) }, [])

  return (
    <Modal title="Settings" onClose={onClose} wide>
      <div className="tabs" style={{ margin: '-14px -14px 14px' }}>
        {(['reading', 'annotation', 'citations', 'storage'] as const).map((t) => (
          <button key={t} className={cx('tab', tab === t && 'on')} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>

      {tab === 'reading' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 24px' }}>
          <div>
            <label className="field">
              <span>Theme</span>
              <select value={st.theme} onChange={(e) => s.patchSettings({ theme: e.target.value as any })}>
                <option value="light">Paper (light)</option>
                <option value="sepia">Sepia</option>
                <option value="dark">Graphite (dark)</option>
                <option value="nocturne">Nocturne (blue dark)</option>
              </select>
            </label>
            <label className="field">
              <span>Reading typeface (reflowable documents)</span>
              <select value={st.flowFont} onChange={(e) => s.patchSettings({ flowFont: e.target.value as any })}>
                <option value="serif">Serif</option>
                <option value="sans">Sans</option>
              </select>
            </label>
            <Slider label="Text size" value={st.fontSize} min={12} max={34} onChange={(v) => s.patchSettings({ fontSize: v })} format={(v) => `${v}px`} />
            <Slider label="Line height" value={st.lineHeight} min={1.2} max={2.4} step={0.05} onChange={(v) => s.patchSettings({ lineHeight: v })} format={(v) => v.toFixed(2)} />
            <Slider label="Column width" value={st.measure} min={420} max={1100} step={10} onChange={(v) => s.patchSettings({ measure: v })} format={(v) => `${v}px`} />
          </div>
          <div>
            <label className="field">
              <span>Reading mode (reflowable)</span>
              <select value={st.scrollMode} onChange={(e) => s.patchSettings({ scrollMode: e.target.value as any })}>
                <option value="continuous">Continuous scroll</option>
                <option value="page">One section at a time</option>
              </select>
            </label>
            <div className="stack" style={{ gap: 10, marginBottom: 14 }}>
              <Toggle on={st.invertFlow} onChange={(v) => s.patchSettings({ invertFlow: v })} label="Dark page for reflowable text" />
              <Toggle on={st.smoothScroll} onChange={(v) => s.patchSettings({ smoothScroll: v })} label="Smooth scrolling when jumping" />
              <Toggle on={st.showRuler} onChange={(v) => s.patchSettings({ showRuler: v })} label="Reading ruler follows the cursor" />
              <Toggle on={st.spread} onChange={(v) => s.patchSettings({ spread: v })} label="Two-page spread for PDFs" />
              <Toggle on={st.autoOpenNotes} onChange={(v) => s.patchSettings({ autoOpenNotes: v })} label="Open the notes pane with a document" />
            </div>
            <Slider label="Read-aloud speed" value={st.ttsRate} min={0.5} max={2} step={0.05} onChange={(v) => s.patchSettings({ ttsRate: v })} format={(v) => `${v.toFixed(2)}×`} />
            <label className="field">
              <span>Voice</span>
              <select value={st.ttsVoice} onChange={(e) => s.patchSettings({ ttsVoice: e.target.value })}>
                <option value="">System default</option>
                {voices.map((v) => <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>)}
              </select>
            </label>
            <button className="btn outline" onClick={() => speaker.speak(['Lexicon reads your documents aloud at this speed.'], { rate: st.ttsRate, voice: st.ttsVoice })}>
              <Volume2 size={13} /> Test voice
            </button>
          </div>
        </div>
      )}

      {tab === 'annotation' && (
        <div>
          <label className="field">
            <span>Default highlight colour</span>
            <div className="hrow" style={{ gap: 6 }}>
              {Object.entries(PALETTE).map(([k, v]) => (
                <button key={k} title={v.name} onClick={() => { s.patchSettings({ defaultColor: k }); s.set({ color: k }) }}
                  style={{
                    width: 24, height: 24, borderRadius: '50%', background: v.hex, cursor: 'pointer',
                    border: st.defaultColor === k ? '2.5px solid var(--text)' : '1.5px solid rgba(0,0,0,.15)',
                  }} />
              ))}
            </div>
          </label>
          <p className="hint" style={{ marginTop: 14 }}>
            Colour is just a label — use them however you like. A common scheme: yellow for key claims,
            blue for definitions, green for evidence, pink for disagreement, purple for things to follow up.
          </p>
          <div className="shortcut-grid" style={{ marginTop: 18 }}>
            <div className="sc">Highlight the selection <kbd>1</kbd></div>
            <div className="sc">…in the second colour <kbd>2</kbd></div>
            <div className="sc">Highlight + note <kbd>N</kbd></div>
            <div className="sc">Start a cross-reference <kbd>L</kbd></div>
            <div className="sc">Copy with citation <kbd>{modKey}⇧C</kbd></div>
            <div className="sc">Bookmark this page <kbd>B</kbd></div>
          </div>
        </div>
      )}

      {tab === 'citations' && (
        <div>
          <label className="field">
            <span>Citation style</span>
            <select value={st.citationStyle} onChange={(e) => s.patchSettings({ citationStyle: e.target.value as any })}>
              {CITE_STYLES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <p className="hint">
            Used whenever you copy a quote with its citation, export annotations, or read the citation box in
            document info. Per-document details (journal, volume, DOI…) live in the info panel.
          </p>
          <div className="hrow" style={{ gap: 6, marginTop: 14, flexWrap: 'wrap' }}>
            <button className="btn outline" onClick={() => import('../lib/exporter').then((m) => m.exportBibtex(s.docs))}><FileDown size={13} /> Export library as BibTeX</button>
            <button className="btn outline" onClick={() => import('../lib/exporter').then((m) => m.exportRis(s.docs))}><FileDown size={13} /> RIS</button>
            <button className="btn outline" onClick={() => exportCslJson(s.docs)}><FileDown size={13} /> CSL-JSON</button>
          </div>
        </div>
      )}

      {tab === 'storage' && (
        <div>
          <div className="hrow" style={{ marginBottom: 12 }}>
            <HardDrive size={16} className="faint" />
            <div>
              <div style={{ fontWeight: 600 }}>{usage ? fmtBytes(usage.usage) : '—'} used</div>
              <div className="faint" style={{ fontSize: 11 }}>
                {usage?.quota ? `of about ${fmtBytes(usage.quota)} available to this browser` : 'stored locally in IndexedDB'}
              </div>
            </div>
          </div>
          <div className="progressline" style={{ maxWidth: '100%', marginBottom: 16 }}>
            <i style={{ width: `${usage?.quota ? Math.min(100, (usage.usage / usage.quota) * 100) : 0}%` }} />
          </div>
          <dl className="kv" style={{ marginBottom: 16 }}>
            <dt>Documents</dt><dd>{s.docs.length}</dd>
            <dt>Annotations</dt><dd>{s.anns.length}</dd>
            <dt>Notes</dt><dd>{s.notes.length}</dd>
            <dt>References</dt><dd>{s.links.length}</dd>
          </dl>
          <div className="hrow" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button className="btn outline" onClick={() => exportBackup(s.docs, s.anns, s.notes, s.links, s.settings)}>
              <Download size={13} /> Back up annotations & notes
            </button>
            <button className="btn outline" onClick={async () => {
              s.toast('Packing every file — this can take a moment')
              await exportFullArchive(s.docs, s.anns, s.notes, s.links, s.settings, (i, n) => { if (i === n) s.toast('Archive ready') })
            }}>
              <Download size={13} /> Full archive (with files)
            </button>
            <button className="btn outline" onClick={() => s.set({ modal: { kind: 'restore' } })}><Upload size={13} /> Restore…</button>
            <div className="spacer" />
            <button className="btn danger" onClick={() => setWipe(true)}><Trash2 size={13} /> Erase everything</button>
          </div>
          <p className="hint">Nothing here is uploaded anywhere. Back up if you care about your annotations — clearing browser data deletes them.</p>
        </div>
      )}

      {wipe && (
        <Confirm title="Erase the whole library?" danger yesLabel="Erase everything"
          body="Every document, annotation, note and reference stored in this browser will be deleted. This cannot be undone."
          onClose={() => setWipe(false)}
          onYes={async () => { await wipeAll(); location.reload() }} />
      )}
    </Modal>
  )
}

/* ----------------------------- export ----------------------------- */

function ExportModal({ docId, onClose }: { docId: string; onClose: () => void }) {
  const s = useApp()
  const doc = docById(s, docId)
  const [includeNotes, setIncludeNotes] = useState(true)
  const [includeCitation, setIncludeCitation] = useState(true)
  const [groupByColor, setGroupByColor] = useState(false)
  if (!doc) return null
  const anns = annsForDoc(s, docId)
  const notes = notesForDoc(s, docId)
  const bundle = { doc, anns, notes, links: s.links, docs: s.docs, settings: s.settings }

  return (
    <Modal title={`Export “${doc.title}”`} onClose={onClose} footer={<button className="btn outline" onClick={onClose}>Done</button>}>
      <p className="faint" style={{ marginTop: 0 }}>{anns.length} annotations · {notes.length} notes</p>
      <div className="stack" style={{ gap: 9, marginBottom: 16 }}>
        <Toggle on={includeNotes} onChange={setIncludeNotes} label="Include full notes" />
        <Toggle on={includeCitation} onChange={setIncludeCitation} label="Include the bibliography entry" />
        <Toggle on={groupByColor} onChange={setGroupByColor} label="Group by colour instead of location" />
      </div>
      <div className="hrow" style={{ gap: 6, flexWrap: 'wrap' }}>
        <button className="btn primary" onClick={() => exportMarkdown(bundle, { includeNotes, includeCitation, groupByColor })}>
          <FileDown size={13} /> Markdown
        </button>
        <button className="btn outline" onClick={() => exportHtml(bundle)}><FileDown size={13} /> HTML</button>
        <button className="btn outline" onClick={() => exportCsv(bundle)}><FileDown size={13} /> CSV</button>
        <button className="btn outline" onClick={() => exportJson(bundle)}><FileDown size={13} /> JSON</button>
      </div>
      <p className="hint" style={{ marginTop: 14 }}>
        Markdown keeps quotes, notes, tags, locators and cross-references — it pastes cleanly into Obsidian,
        Notion or a manuscript.
      </p>
    </Modal>
  )
}

/* ----------------------------- restore ---------------------------- */

function RestoreModal({ onClose }: { onClose: () => void }) {
  const s = useApp()
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  return (
    <Modal title="Restore from a backup" onClose={onClose}>
      <p style={{ marginTop: 0 }}>
        Pick a Lexicon backup (<span className="mono">.json</span>). Documents, annotations, notes and
        references are merged into what you already have — matching entries are overwritten.
      </p>
      <input ref={ref} type="file" accept=".json,application/json" onChange={async (e) => {
        const f = e.target.files?.[0]
        if (!f) return
        setBusy(true)
        try {
          const data = JSON.parse(await readText(f))
          const r = await restoreBackup(data)
          await s.init()
          s.toast(`Restored ${r.docs} documents, ${r.anns} annotations, ${r.notes} notes, ${r.links} references${r.files ? `, ${r.files} files` : ''}`)
          onClose()
        } catch (err: any) {
          s.toast(err?.message || 'Could not read that backup', 'err')
        } finally { setBusy(false) }
      }} />
      {busy && <div className="hrow" style={{ marginTop: 12 }}><Loader2 className="spin" size={14} /> Restoring…</div>}
      <p className="hint">
        A plain backup restores your work but not the source files — re-import those, and annotations will
        re-attach by their stored text when the file matches.
      </p>
    </Modal>
  )
}

/* ------------------------------ lookup ---------------------------- */

function LookupModal({ text, onClose }: { text: string; onClose: () => void }) {
  const term = (text || '').trim().slice(0, 200)
  const short = term.split(/\s+/).length <= 3
  const links: { label: string; url: string }[] = [
    ...(short ? [
      { label: 'Wiktionary definition', url: `https://en.wiktionary.org/wiki/${encodeURIComponent(term)}` },
      { label: 'Wikipedia article', url: `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(term)}` },
      { label: 'Etymology', url: `https://www.etymonline.com/search?q=${encodeURIComponent(term)}` },
    ] : []),
    { label: 'Google Scholar', url: `https://scholar.google.com/scholar?q=${encodeURIComponent(term)}` },
    { label: 'Semantic Scholar', url: `https://www.semanticscholar.org/search?q=${encodeURIComponent(term)}` },
    { label: 'arXiv', url: `https://arxiv.org/a/search?query=${encodeURIComponent(term)}` },
    { label: 'Crossref (find the DOI)', url: `https://search.crossref.org/?q=${encodeURIComponent(term)}` },
    { label: 'Web search', url: `https://duckduckgo.com/?q=${encodeURIComponent(term)}` },
  ]
  return (
    <Modal title="Look up" onClose={onClose} icon={<Search size={15} />}>
      <div className="cite-box" style={{ marginBottom: 14 }}>{term}</div>
      <div className="stack" style={{ gap: 5 }}>
        {links.map((l) => (
          <a key={l.label} className="btn outline" style={{ justifyContent: 'flex-start' }} href={l.url} target="_blank" rel="noreferrer">
            <BookOpen size={13} /> {l.label}
          </a>
        ))}
      </div>
      <p className="hint">Opens in a new tab — Lexicon itself never sends your documents anywhere.</p>
    </Modal>
  )
}

/* ----------------------------- compare ---------------------------- */

function CompareModal({ onClose }: { onClose: () => void }) {
  const s = useApp()
  const [q, setQ] = useState('')
  const docs = s.docs.filter((d) => d.id !== s.activeDocId && (!q || d.title.toLowerCase().includes(q.toLowerCase())))
  return (
    <Modal title="Open a second document beside this one" onClose={onClose}>
      <input autoFocus placeholder="Search your library" value={q} onChange={(e) => setQ(e.target.value)} />
      <div style={{ maxHeight: '46vh', overflow: 'auto', margin: '10px -14px 0' }}>
        {docs.map((d) => (
          <div key={d.id} className="row" onClick={() => { s.set({ compareDocId: d.id, modal: null }) }}>
            <div className="r-main">
              <div className="r-title">{d.title}</div>
              <div className="r-sub">{[d.author, d.kind.toUpperCase()].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
        ))}
        {!docs.length && <div className="empty">No other documents yet.</div>}
      </div>
      <p className="hint">Highlights and notes work in both panes — perfect for citing one text from another.</p>
    </Modal>
  )
}

/* ---------------------------- shortcuts --------------------------- */

const SHORTCUTS: [string, string][] = [
  [`${modKey}Z`, 'Undo — highlights, notes, references, deletions'],
  [`${modKey}⇧Z`, 'Redo'],
  [`${modKey}K`, 'Command palette'],
  [`${modKey}F`, 'Search in document'],
  [`${modKey}⇧F`, 'Search the whole library'],
  [`${modKey}⇧N`, 'New note'],
  [`${modKey}⇧E`, 'Toggle the notes pane'],
  ['1 – 8', 'Highlight the selection in colour 1–8'],
  ['H / U / S', 'Marker modes: mark on release, no pop-up'],
  ['A / D / E', 'Area capture / draw / erase tool'],
  ['V', 'Select text — the pop-up offers every action'],
  ['N', 'Highlight the selection and open a note'],
  ['L', 'Start a cross-reference from the selection'],
  ['B', 'Bookmark the current position'],
  ['C', 'Copy the selection with a citation'],
  ['F', 'Focus mode'],
  ['R', 'Reading ruler'],
  ['T', 'Cycle theme'],
  ['← / →', 'Previous / next page'],
  ['Space / ⇧Space', 'Page down / up'],
  ['G then G', 'Go to the beginning'],
  [`${modKey}+ / ${modKey}-`, 'Zoom in / out'],
  ['O', 'Contents panel'],
  ['P', 'Pages panel'],
  ['I', 'Document info'],
  ['Esc', 'Close popovers, cancel linking'],
]

function ShortcutsModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} wide>
      <div className="shortcut-grid">
        {SHORTCUTS.map(([k, v]) => (
          <div className="sc" key={k + v}><span>{v}</span><kbd>{k}</kbd></div>
        ))}
      </div>
    </Modal>
  )
}
