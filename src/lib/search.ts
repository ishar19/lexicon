import { allText, getText } from './db'
import type { Annotation, DocMeta, Note } from './types'
import { escapeRe, squish } from './util'

export interface SearchOpts {
  caseSensitive?: boolean
  wholeWord?: boolean
  regex?: boolean
}

export interface TextHit {
  /** page (pdf) or section (flow) index — pdf pages are 1-based, sections 0-based */
  page: number
  start: number
  end: number
  before: string
  match: string
  after: string
}

/** one line, single spaces, but leading/trailing space preserved */
const flatten = (s: string) => s.replace(/\s+/g, ' ')

export function buildMatcher(q: string, o: SearchOpts = {}) {
  let src = o.regex ? q : escapeRe(q)
  if (!o.regex && o.wholeWord) src = `\\b${src}\\b`
  try { return new RegExp(src, o.caseSensitive ? 'g' : 'gi') } catch { return null }
}

export function searchPages(pages: string[], q: string, o: SearchOpts = {}, pageOffset = 0, limit = 3000): TextHit[] {
  const re = buildMatcher(q, o)
  if (!re || !q) return []
  const out: TextHit[] = []
  for (let i = 0; i < pages.length; i++) {
    const text = pages[i] || ''
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) {
      if (m[0] === '') { re.lastIndex++; continue }
      out.push({
        page: i + pageOffset,
        start: m.index,
        end: m.index + m[0].length,
        // collapse whitespace but keep the space next to the match, or the
        // snippet reads "…acataloguethat…" once the pieces are joined
        before: flatten(text.slice(Math.max(0, m.index - 90), m.index)).replace(/^\s+/, ''),
        match: m[0],
        after: flatten(text.slice(m.index + m[0].length, m.index + m[0].length + 90)).replace(/\s+$/, ''),
      })
      if (out.length >= limit) return out
    }
  }
  return out
}

export const searchDocText = async (docId: string, q: string, o: SearchOpts = {}, isPdf = false) => {
  const t = await getText(docId)
  if (!t) return []
  return searchPages(t.pages, q, o, isPdf ? 1 : 0)
}

export interface LibHit {
  kind: 'doc' | 'annotation' | 'note'
  docId?: string
  id: string
  title: string
  snippet: string
  page?: number
  score: number
}

/** Search everything: document text, highlights, notes, metadata. */
export async function searchLibrary(
  q: string,
  docs: DocMeta[],
  anns: Annotation[],
  notes: Note[],
  o: SearchOpts = {},
  perDocLimit = 4,
): Promise<LibHit[]> {
  const query = q.trim()
  if (!query) return []
  const re = buildMatcher(query, o)
  if (!re) return []
  const out: LibHit[] = []
  const test = (s: string) => { re.lastIndex = 0; return re.test(s || '') }

  for (const d of docs) {
    if (test(d.title) || test(d.author || '') || test(d.tags.join(' ')) || test(d.abstract || '')) {
      out.push({ kind: 'doc', id: d.id, docId: d.id, title: d.title, snippet: [d.author, d.year].filter(Boolean).join(' · '), score: 100 })
    }
  }
  for (const a of anns) {
    if (test(a.text) || test(a.note) || test(a.tags.join(' '))) {
      const d = docs.find((x) => x.id === a.docId)
      out.push({
        kind: 'annotation', id: a.id, docId: a.docId, page: a.anchor.page,
        title: d?.title || 'Document',
        snippet: squish(a.text || a.note).slice(0, 200),
        score: 80,
      })
    }
  }
  for (const n of notes) {
    if (test(n.title) || test(n.body) || test(n.tags.join(' '))) {
      out.push({
        kind: 'note', id: n.id, docId: n.docId || undefined,
        title: n.title, snippet: squish(n.body).slice(0, 200), score: 90,
      })
    }
  }

  const texts = await allText()
  const isPdf = new Map(docs.map((d) => [d.id, d.kind === 'pdf']))
  for (const t of texts) {
    const d = docs.find((x) => x.id === t.docId)
    if (!d) continue
    const hits = searchPages(t.pages, query, o, isPdf.get(t.docId) ? 1 : 0, perDocLimit)
    for (const h of hits) {
      out.push({
        kind: 'doc', id: `${t.docId}:${h.page}:${h.start}`, docId: t.docId, page: h.page,
        title: d.title,
        snippet: `${h.before} ⟦${h.match}⟧ ${h.after}`,
        score: 40,
      })
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 400)
}

/** Highlight every match inside a plain string, returning html. */
export function markMatches(text: string, q: string, o: SearchOpts = {}) {
  const re = buildMatcher(q, o)
  if (!re) return text
  return text.replace(re, (m) => `${m}`)
}
