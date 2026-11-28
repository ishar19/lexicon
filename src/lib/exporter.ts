import { bibtex, bibliography, cslJson, inText, ris } from './citations'
import { dbPut, dbPutMany } from './db'
import { loadDocFile } from './docfile'
import { saveAs } from './platform'
import type { Annotation, DocMeta, Link, Note, Settings } from './types'
import { PALETTE, colorHex } from './types'
import { escapeHtml, fmtDate, slug, squish } from './util'

interface Bundle {
  doc: DocMeta
  anns: Annotation[]
  notes: Note[]
  links: Link[]
  docs: DocMeta[]
  settings: Settings
}

const locOf = (a: Annotation) => a.anchor.label || (a.anchor.page != null ? `p. ${a.anchor.page}` : '')

/* ------------------------------ markdown ------------------------------ */

export function annotationsMarkdown(b: Bundle, opts: { includeNotes?: boolean; includeCitation?: boolean; groupByColor?: boolean } = {}) {
  const { doc, anns, notes, links, docs, settings } = b
  const L: string[] = []
  L.push(`# ${doc.title}`)
  const sub = [doc.author, doc.year, doc.publisher].filter(Boolean).join(' · ')
  if (sub) L.push(`*${sub}*`)
  L.push('')
  if (opts.includeCitation !== false) {
    L.push('> ' + bibliography(doc, settings.citationStyle))
    L.push('')
  }
  if (doc.abstract) { L.push(`**Abstract.** ${squish(doc.abstract)}`); L.push('') }
  L.push(`*${anns.length} annotation${anns.length === 1 ? '' : 's'} · ${notes.length} note${notes.length === 1 ? '' : 's'} · exported ${new Date().toLocaleString()}*`)
  L.push('')
  L.push('---')
  L.push('')

  const groups = new Map<string, Annotation[]>()
  for (const a of anns) {
    const k = opts.groupByColor ? PALETTE[a.color]?.name || a.color : locOf(a) || '—'
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(a)
  }

  for (const [key, list] of groups) {
    L.push(`## ${key}`)
    L.push('')
    for (const a of list) {
      const marker = a.type === 'bookmark' ? '🔖' : a.type === 'note' ? '📝' : a.type === 'ink' ? '✍️' : '▍'
      if (a.text) {
        L.push(`> ${squish(a.text).replace(/\n/g, ' ')}`)
      } else if (a.image) {
        L.push(`> *(area capture)*`)
      } else if (a.type === 'bookmark') {
        L.push(`> *(bookmark)*`)
      }
      const bits: string[] = [marker]
      if (locOf(a)) bits.push(locOf(a))
      bits.push(PALETTE[a.color]?.name || a.color)
      if (a.tags.length) bits.push(a.tags.map((t) => `#${t}`).join(' '))
      L.push(`  <sub>${bits.join(' · ')} · ${inText(doc, settings.citationStyle, a.anchor.label)}</sub>`)
      if (a.note) L.push('', a.note.split('\n').map((l) => `  ${l}`).join('\n'))
      const rel = links.filter((l) => l.from.id === a.id || l.to.id === a.id)
      if (rel.length) {
        L.push('')
        for (const l of rel) {
          const other = l.from.id === a.id ? l.to : l.from
          const oa = b.anns.find((x) => x.id === other.id)
          const on = notes.find((x) => x.id === other.id)
          const od = docs.find((x) => x.id === other.id)
          const label = oa ? `“${squish(oa.text).slice(0, 70)}” (${locOf(oa)})` : on ? on.title : od ? od.title : 'missing'
          L.push(`  ↳ *${l.kind}* → ${label}${l.note ? ` — ${l.note}` : ''}`)
        }
      }
      L.push('')
    }
  }

  if (opts.includeNotes !== false && notes.length) {
    L.push('---', '', '## Notes', '')
    for (const n of notes) {
      L.push(`### ${n.title}`)
      if (n.tags.length) L.push(`*${n.tags.map((t) => `#${t}`).join(' ')}*`)
      L.push('', n.body || '_empty_', '')
    }
  }
  return L.join('\n')
}

/* -------------------------------- html -------------------------------- */

export function annotationsHtml(b: Bundle) {
  const { doc, anns, notes, settings } = b
  const card = (a: Annotation) => `
    <div class="a" style="--c:${colorHex(a.color)}">
      <div class="loc">${escapeHtml(locOf(a))} · ${escapeHtml(PALETTE[a.color]?.name || a.color)}</div>
      ${a.text ? `<blockquote>${escapeHtml(squish(a.text))}</blockquote>` : ''}
      ${a.image ? `<img src="${a.image}" alt="area capture"/>` : ''}
      ${a.note ? `<div class="note">${escapeHtml(a.note)}</div>` : ''}
      ${a.tags.length ? `<div class="tags">${a.tags.map((t) => `<span>#${escapeHtml(t)}</span>`).join('')}</div>` : ''}
      <div class="cite">${escapeHtml(inText(doc, settings.citationStyle, a.anchor.label))}</div>
    </div>`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(doc.title)} — annotations</title>
<style>
  :root{color-scheme:light dark}
  body{font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;max-width:820px;margin:40px auto;padding:0 20px;color:#1c1a17;background:#faf8f3}
  @media (prefers-color-scheme:dark){body{background:#16181c;color:#e6e3dc}.a{background:#1d2025}blockquote{color:#ddd}}
  h1{font-family:Georgia,serif;font-size:30px;margin:0 0 4px}
  .sub{color:#888;margin-bottom:24px}
  .bib{border-left:3px solid #999;padding:8px 12px;background:rgba(128,128,128,.1);font-family:Georgia,serif;margin-bottom:28px}
  .a{background:#fff;border:1px solid rgba(128,128,128,.25);border-left:4px solid var(--c);border-radius:8px;padding:12px 14px;margin:0 0 14px}
  .loc{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#999;margin-bottom:6px}
  blockquote{margin:0;font-family:Georgia,serif;font-size:16px;line-height:1.5}
  .note{margin-top:10px;padding:8px 10px;background:rgba(128,128,128,.12);border-radius:6px;white-space:pre-wrap;font-size:14px}
  .tags span{font-size:11px;background:rgba(128,128,128,.18);padding:1px 7px;border-radius:20px;margin-right:5px}
  .tags{margin-top:8px}
  .cite{font-size:11px;color:#999;margin-top:8px}
  img{max-width:100%;border-radius:6px;margin-top:8px}
  h2{margin-top:36px;border-bottom:1px solid rgba(128,128,128,.3);padding-bottom:6px}
</style></head><body>
<h1>${escapeHtml(doc.title)}</h1>
<div class="sub">${escapeHtml([doc.author, doc.year, doc.publisher].filter(Boolean).join(' · '))}</div>
<div class="bib">${escapeHtml(bibliography(doc, settings.citationStyle))}</div>
<h2>Annotations (${anns.length})</h2>
${anns.map(card).join('')}
${notes.length ? `<h2>Notes (${notes.length})</h2>${notes.map((n) => `<div class="a"><div class="loc">${escapeHtml(fmtDate(n.updatedAt))}</div><h3>${escapeHtml(n.title)}</h3><div class="note">${escapeHtml(n.body)}</div></div>`).join('')}` : ''}
</body></html>`
}

/* -------------------------------- csv --------------------------------- */

const csvCell = (v: any) => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function annotationsCsv(b: Bundle) {
  const rows = [['type', 'locator', 'color', 'quote', 'note', 'tags', 'created', 'document', 'author', 'citation']]
  for (const a of b.anns) {
    rows.push([
      a.type, locOf(a), PALETTE[a.color]?.name || a.color, squish(a.text), a.note.replace(/\n/g, ' '),
      a.tags.join(' '), new Date(a.createdAt).toISOString(), b.doc.title, b.doc.author || '',
      inText(b.doc, b.settings.citationStyle, a.anchor.label),
    ])
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n')
}

/* ------------------------------- backup ------------------------------- */

export interface Backup {
  app: 'lexicon'
  version: 1
  exportedAt: number
  docs: DocMeta[]
  annotations: Annotation[]
  notes: Note[]
  links: Link[]
  settings?: Settings
  files?: { docId: string; name: string; type: string; data: string }[]
}

export function makeBackup(docs: DocMeta[], anns: Annotation[], notes: Note[], links: Link[], settings?: Settings): Backup {
  return { app: 'lexicon', version: 1, exportedAt: Date.now(), docs, annotations: anns, notes, links, settings }
}

export async function restoreBackup(data: Backup) {
  if (data?.app !== 'lexicon') throw new Error('Not a Lexicon backup file')
  await dbPutMany('docs', data.docs || [])
  await dbPutMany('annotations', data.annotations || [])
  await dbPutMany('notes', data.notes || [])
  await dbPutMany('links', data.links || [])
  if (data.files?.length) {
    for (const f of data.files) {
      const bin = await (await fetch(f.data)).blob()
      await dbPut('blobs', new Blob([bin], { type: f.type }), f.docId)
    }
  }
  return {
    docs: data.docs?.length || 0,
    anns: data.annotations?.length || 0,
    notes: data.notes?.length || 0,
    links: data.links?.length || 0,
    files: data.files?.length || 0,
  }
}

/* ------------------------------ downloads ----------------------------- */

export const exportMarkdown = (b: Bundle, opts?: Parameters<typeof annotationsMarkdown>[1]) =>
  saveAs(`${slug(b.doc.title)}-annotations.md`, annotationsMarkdown(b, opts), 'text/markdown')

export const exportHtml = (b: Bundle) =>
  saveAs(`${slug(b.doc.title)}-annotations.html`, annotationsHtml(b), 'text/html')

export const exportCsv = (b: Bundle) =>
  saveAs(`${slug(b.doc.title)}-annotations.csv`, annotationsCsv(b), 'text/csv')

export const exportJson = (b: Bundle) =>
  saveAs(`${slug(b.doc.title)}-annotations.json`, JSON.stringify({ doc: b.doc, annotations: b.anns, notes: b.notes, links: b.links }, null, 2), 'application/json')

export const exportBibtex = (docs: DocMeta[]) =>
  saveAs(docs.length === 1 ? `${slug(docs[0].title)}.bib` : 'lexicon-library.bib', docs.map(bibtex).join('\n\n'), 'application/x-bibtex')

export const exportRis = (docs: DocMeta[]) =>
  saveAs(docs.length === 1 ? `${slug(docs[0].title)}.ris` : 'lexicon-library.ris', docs.map(ris).join('\n'), 'application/x-research-info-systems')

export const exportCslJson = (docs: DocMeta[]) =>
  saveAs('lexicon-library.csl.json', JSON.stringify(docs.map(cslJson), null, 2), 'application/json')

export const exportBackup = (docs: DocMeta[], anns: Annotation[], notes: Note[], links: Link[], settings: Settings) =>
  saveAs(`lexicon-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(makeBackup(docs, anns, notes, links, settings)), 'application/json')

/** Save a copy of the source file somewhere else. */
export async function exportOriginalFile(doc: DocMeta) {
  const blob = await loadDocFile(doc)
  await saveAs(doc.fileName || doc.title, blob)
}

/** Everything, including the source files, base64-encoded. Can be large. */
export async function exportFullArchive(docs: DocMeta[], anns: Annotation[], notes: Note[], links: Link[], settings: Settings, onProgress?: (i: number, n: number) => void) {
  const files: Backup['files'] = []
  for (let i = 0; i < docs.length; i++) {
    onProgress?.(i + 1, docs.length)
    let blob: Blob|null = null
    try { blob = await loadDocFile(docs[i]) } catch { continue }
    if (!blob) continue
    const data = await new Promise<string>((res, rej) => {
      const fr = new FileReader()
      fr.onload = () => res(String(fr.result))
      fr.onerror = rej
      fr.readAsDataURL(blob)
    })
    files.push({ docId: docs[i].id, name: docs[i].fileName, type: blob.type, data })
  }
  const b = makeBackup(docs, anns, notes, links, settings)
  b.files = files
  saveAs(`lexicon-archive-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(b), 'application/json')
}
