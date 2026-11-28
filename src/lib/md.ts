/**
 * Markdown for notes, with two Lexicon-specific inline forms:
 *   [[Note title]]   → a link to another note (created on click if missing)
 *   ((ann_id))       → a citation chip pointing at a highlight in a document
 *   {{doc_id}}       → a link to a document
 */
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { escapeHtml } from './util'

marked.setOptions({ gfm: true, breaks: true })

export interface MdContext {
  noteTitles?: Map<string, string>          // lowercase title -> note id
  annotations?: Map<string, { text: string; label?: string; docTitle?: string }>
  docTitles?: Map<string, string>
}

export function renderMarkdown(src: string, ctx: MdContext = {}) {
  const withTokens = (src || '')
    .replace(/\(\(([A-Za-z0-9_-]{3,40})\)\)/g, (_m, id) => {
      const a = ctx.annotations?.get(id)
      const label = a ? `${a.label ? a.label + ' · ' : ''}${(a.text || '').slice(0, 60)}${(a.text || '').length > 60 ? '…' : ''}` : 'missing reference'
      return `<a class="citelink" data-ann="${escapeHtml(id)}" title="${escapeHtml(a?.docTitle || '')}">${escapeHtml(label)}</a>`
    })
    .replace(/\{\{([A-Za-z0-9_-]{3,40})\}\}/g, (_m, id) => {
      const t = ctx.docTitles?.get(id)
      return `<a class="wikilink${t ? '' : ' missing'}" data-doc="${escapeHtml(id)}">${escapeHtml(t || 'missing document')}</a>`
    })
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, alias?: string) => {
      const id = ctx.noteTitles?.get(target.trim().toLowerCase())
      return `<a class="wikilink${id ? '' : ' missing'}" data-note="${escapeHtml(id || '')}" data-title="${escapeHtml(target.trim())}">${escapeHtml(alias || target.trim())}</a>`
    })

  const html = marked.parse(withTokens, { async: false }) as string
  return DOMPurify.sanitize(html, {
    ADD_ATTR: ['data-ann', 'data-note', 'data-doc', 'data-title', 'target', 'class'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|data):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  })
}

export const wikiLinkTargets = (src: string) =>
  Array.from((src || '').matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)).map((m) => m[1].trim())

export const annRefTargets = (src: string) =>
  Array.from((src || '').matchAll(/\(\(([A-Za-z0-9_-]{3,40})\)\)/g)).map((m) => m[1])

export const docRefTargets = (src: string) =>
  Array.from((src || '').matchAll(/\{\{([A-Za-z0-9_-]{3,40})\}\}/g)).map((m) => m[1])

/** wrap/unwrap markdown emphasis around a textarea selection */
export function toggleWrap(value: string, start: number, end: number, before: string, after = before) {
  const sel = value.slice(start, end)
  const pre = value.slice(0, start)
  const post = value.slice(end)
  if (pre.endsWith(before) && post.startsWith(after)) {
    return { value: pre.slice(0, -before.length) + sel + post.slice(after.length), start: start - before.length, end: end - before.length }
  }
  return { value: pre + before + sel + after + post, start: start + before.length, end: end + before.length }
}

export function prefixLines(value: string, start: number, end: number, prefix: string | ((i: number) => string)) {
  const lineStart = value.lastIndexOf('\n', start - 1) + 1
  const lineEnd = value.indexOf('\n', end) === -1 ? value.length : value.indexOf('\n', end)
  const block = value.slice(lineStart, lineEnd)
  const lines = block.split('\n')
  const p = typeof prefix === 'function' ? prefix : () => prefix
  const allHave = lines.every((l, i) => l.startsWith(p(i)))
  const next = lines.map((l, i) => (allHave ? l.slice(p(i).length) : p(i) + l)).join('\n')
  return {
    value: value.slice(0, lineStart) + next + value.slice(lineEnd),
    start: lineStart,
    end: lineStart + next.length,
  }
}
