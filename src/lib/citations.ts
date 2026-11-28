import type { Annotation, DocMeta, Settings } from './types'
import { squish } from './util'

export type CiteStyle = Settings['citationStyle']
export const CITE_STYLES: { id: CiteStyle; name: string }[] = [
  { id: 'apa', name: 'APA 7' },
  { id: 'mla', name: 'MLA 9' },
  { id: 'chicago', name: 'Chicago' },
  { id: 'harvard', name: 'Harvard' },
  { id: 'ieee', name: 'IEEE' },
]

interface Person { first: string; last: string }

function parseAuthors(raw?: string): Person[] {
  if (!raw) return []
  return raw
    .split(/;|,\s*(?=[A-Z][a-z]+\s)| and |&/)
    .map((s) => squish(s))
    .filter(Boolean)
    .slice(0, 8)
    .map((name) => {
      if (name.includes(',')) {
        const [last, first] = name.split(',').map((s) => squish(s))
        return { first: first || '', last: last || '' }
      }
      const parts = name.split(/\s+/)
      return { last: parts.pop() || name, first: parts.join(' ') }
    })
}

const initials = (first: string) =>
  first
    .split(/[\s.-]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + '.')
    .join(' ')

const yearOf = (d: DocMeta) => d.year || 'n.d.'

export function authorList(d: DocMeta, style: CiteStyle): string {
  const a = parseAuthors(d.author)
  if (!a.length) return ''
  switch (style) {
    case 'apa': {
      const fmt = (p: Person) => `${p.last}${p.first ? ', ' + initials(p.first) : ''}`
      if (a.length === 1) return fmt(a[0])
      if (a.length <= 20) return a.slice(0, -1).map(fmt).join(', ') + ', & ' + fmt(a[a.length - 1])
      return a.slice(0, 19).map(fmt).join(', ') + ', … ' + fmt(a[a.length - 1])
    }
    case 'mla': {
      const first = `${a[0].last}${a[0].first ? ', ' + a[0].first : ''}`
      if (a.length === 1) return first
      if (a.length === 2) return `${first}, and ${a[1].first} ${a[1].last}`.trim()
      return `${first}, et al.`
    }
    case 'chicago': {
      const first = `${a[0].last}${a[0].first ? ', ' + a[0].first : ''}`
      if (a.length === 1) return first
      return `${first}, ${a.slice(1).map((p) => `${p.first} ${p.last}`.trim()).join(', ')}`
    }
    case 'harvard': {
      const fmt = (p: Person) => `${p.last}${p.first ? ', ' + initials(p.first) : ''}`
      return a.length === 1 ? fmt(a[0]) : a.slice(0, -1).map(fmt).join(', ') + ' and ' + fmt(a[a.length - 1])
    }
    case 'ieee':
      return a.map((p) => `${initials(p.first)} ${p.last}`.trim()).join(', ')
  }
}

/** Full bibliography entry. */
export function bibliography(d: DocMeta, style: CiteStyle = 'apa'): string {
  const A = authorList(d, style)
  const T = d.title
  const y = yearOf(d)
  const pub = d.publisher
  const j = d.journal
  const vol = d.volume
  const pp = d.pages
  const url = d.url || (d.doi ? `https://doi.org/${d.doi}` : '')
  const bits = (arr: (string | undefined)[], sep = '. ') => arr.filter(Boolean).join(sep)

  switch (style) {
    case 'apa':
      return bits([
        A ? `${A} (${y}).` : `${T}. (${y}).`,
        A ? (j ? `${T}.` : `${T}${d.edition ? ` (${d.edition} ed.)` : ''}.`) : undefined,
        j ? `${j}${vol ? `, ${vol}` : ''}${pp ? `, ${pp}` : ''}.` : pub ? `${pub}.` : undefined,
        url || undefined,
      ], ' ')
    case 'mla':
      return bits([
        A ? `${A}.` : undefined,
        j ? `"${T}."` : `${T}.`,
        j ? `${j}${vol ? `, vol. ${vol}` : ''}, ${y}${pp ? `, pp. ${pp}` : ''}.` : `${pub ? pub + ', ' : ''}${y}.`,
        url || undefined,
      ], ' ')
    case 'chicago':
      return bits([
        A ? `${A}.` : undefined,
        j ? `"${T}."` : `${T}.`,
        j ? `${j} ${vol || ''} (${y})${pp ? `: ${pp}` : ''}.` : `${pub ? pub + ', ' : ''}${y}.`,
        url || undefined,
      ], ' ')
    case 'harvard':
      return bits([
        A ? `${A} ${y}.` : undefined,
        `${T}.`,
        j ? `${j}, ${vol || ''}${pp ? `, pp. ${pp}` : ''}.` : pub ? `${pub}.` : undefined,
        url ? `Available at: ${url}` : undefined,
      ], ' ')
    case 'ieee':
      return bits([
        A ? `${A},` : undefined,
        `"${T},"`,
        j ? `${j}${vol ? `, vol. ${vol}` : ''}${pp ? `, pp. ${pp}` : ''}, ${y}.` : `${pub ? pub + ', ' : ''}${y}.`,
        url || undefined,
      ], ' ')
  }
}

/**
 * Short in-text citation. The locator may be a page ("p. 42") or, for
 * reflowable documents that have no pages, a section title — which is cited as
 * a quoted section name rather than a fake page number.
 */
export function inText(d: DocMeta, style: CiteStyle = 'apa', locator?: string): string {
  const a = parseAuthors(d.author)
  const name = a.length === 0 ? shortTitle(d.title) : a.length === 1 ? a[0].last : a.length === 2 ? `${a[0].last} & ${a[1].last}` : `${a[0].last} et al.`
  const y = yearOf(d)
  const raw = squish(locator || '')
  const num = raw.replace(/^(p+|pp|§|sec\.?|ch\.?)\.?\s*/i, '')
  const paged = !!num && /^[\dxivlcm]+([-–,]\s*[\dxivlcm]+)*$/i.test(num)
  const loc = paged ? num : num ? `“${num}”` : ''
  const page = (sep: string) => (loc ? (paged ? `${sep}p. ${loc}` : `${sep}${loc}`) : '')
  switch (style) {
    case 'apa': return `(${name}, ${y}${page(', ')})`
    case 'mla': return `(${name}${loc ? ` ${loc}` : ''})`
    case 'chicago': return `(${name} ${y}${loc ? `, ${loc}` : ''})`
    case 'harvard': return `(${name} ${y}${page(', ')})`
    case 'ieee': return `[${name}${page(', ')}]`
  }
}

const shortTitle = (t: string) => {
  const words = t.split(/\s+/).slice(0, 4).join(' ')
  return words.length < t.length ? `"${words}…"` : `"${t}"`
}

const bibType = (d: DocMeta) => (d.journal ? 'article' : d.kind === 'pdf' && d.doi ? 'article' : 'book')

export function bibtex(d: DocMeta): string {
  const key = d.citeKey || 'lexicon'
  const f: [string, string | undefined][] = [
    ['title', d.title],
    ['author', normalizeBibAuthors(d.author)],
    ['year', d.year],
    ['publisher', d.publisher],
    ['journal', d.journal],
    ['volume', d.volume],
    ['pages', d.pages],
    ['doi', d.doi],
    ['isbn', d.isbn],
    ['url', d.url],
    ['edition', d.edition],
    ['note', d.abstract ? squish(d.abstract).slice(0, 200) : undefined],
  ]
  const body = f.filter(([, v]) => v).map(([k, v]) => `  ${k} = {${v}}`).join(',\n')
  return `@${bibType(d)}{${key},\n${body}\n}`
}

function normalizeBibAuthors(raw?: string) {
  const a = parseAuthors(raw)
  if (!a.length) return undefined
  return a.map((p) => (p.first ? `${p.last}, ${p.first}` : p.last)).join(' and ')
}

export function ris(d: DocMeta): string {
  const lines = [
    `TY  - ${d.journal ? 'JOUR' : 'BOOK'}`,
    ...parseAuthors(d.author).map((p) => `AU  - ${p.last}${p.first ? ', ' + p.first : ''}`),
    `TI  - ${d.title}`,
    d.year ? `PY  - ${d.year}` : '',
    d.publisher ? `PB  - ${d.publisher}` : '',
    d.journal ? `JO  - ${d.journal}` : '',
    d.volume ? `VL  - ${d.volume}` : '',
    d.pages ? `SP  - ${d.pages}` : '',
    d.doi ? `DO  - ${d.doi}` : '',
    d.isbn ? `SN  - ${d.isbn}` : '',
    d.url ? `UR  - ${d.url}` : '',
    'ER  - ',
  ]
  return lines.filter(Boolean).join('\n')
}

export function cslJson(d: DocMeta) {
  return {
    id: d.citeKey || d.id,
    type: d.journal ? 'article-journal' : 'book',
    title: d.title,
    author: parseAuthors(d.author).map((p) => ({ family: p.last, given: p.first })),
    issued: d.year ? { 'date-parts': [[Number(d.year)]] } : undefined,
    publisher: d.publisher,
    'container-title': d.journal,
    volume: d.volume,
    page: d.pages,
    DOI: d.doi,
    ISBN: d.isbn,
    URL: d.url,
  }
}

/** A pull-quote with its citation, ready to paste into a manuscript. */
export function quoteWithCitation(a: Annotation, d: DocMeta, style: CiteStyle = 'apa') {
  const q = squish(a.text)
  return `"${q}" ${inText(d, style, a.anchor.label)}`
}

export function blockQuote(a: Annotation, d: DocMeta, style: CiteStyle = 'apa') {
  return `> ${squish(a.text)}\n>\n> — ${inText(d, style, a.anchor.label)}`
}
