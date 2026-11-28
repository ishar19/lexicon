/**
 * Anchoring: turning a live DOM selection into something durable, and back.
 *
 * Two families:
 *  - flow documents (epub / docx / md / txt / html) are anchored by
 *    (section index, character offset range) inside the section's textContent,
 *    with a text-quote (prefix/quote/suffix) fallback so an anchor survives a
 *    re-render, a font change, or lightly edited source.
 *  - PDFs are anchored by (page, normalized rects) plus the quoted text.
 *
 * Character offsets are computed over textContent, which is unaffected by the
 * wrapper <span>s we inject when painting highlights — so painting never
 * invalidates anchors.
 */
import type { Anchor, Rect } from './types'
import { squish } from './util'

/* ------------------------------------------------------------------ */
/* text index                                                          */
/* ------------------------------------------------------------------ */

export interface TextIndex {
  text: string
  nodes: Text[]
  starts: number[]
}

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'])

export function buildTextIndex(root: Node): TextIndex {
  const nodes: Text[] = []
  const starts: number[] = []
  let text = ''
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n: Node) {
      const p = n.parentElement
      if (p && SKIP.has(p.tagName)) return NodeFilter.FILTER_REJECT
      if (p && p.closest('[data-lex-synthetic]')) return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    },
  } as any)
  let n: Node | null
  while ((n = walker.nextNode())) {
    const t = n as Text
    nodes.push(t)
    starts.push(text.length)
    text += t.data
  }
  return { text, nodes, starts }
}

function locate(idx: TextIndex, pos: number): { node: Text; offset: number } | null {
  if (!idx.nodes.length) return null
  // binary search for the node containing pos
  let lo = 0, hi = idx.nodes.length - 1, ans = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (idx.starts[mid] <= pos) { ans = mid; lo = mid + 1 } else hi = mid - 1
  }
  const node = idx.nodes[ans]
  const offset = Math.min(pos - idx.starts[ans], node.data.length)
  return { node, offset }
}

/** offset of a (node, offset) pair inside the index's flat text */
function flatOffset(idx: TextIndex, node: Node, offset: number): number | null {
  if (node.nodeType === Node.TEXT_NODE) {
    const i = idx.nodes.indexOf(node as Text)
    if (i >= 0) return idx.starts[i] + offset
    return null
  }
  // element container: offset is a child index
  const el = node as Element
  const child = el.childNodes[offset]
  if (child) {
    const walker = document.createTreeWalker(child, NodeFilter.SHOW_TEXT)
    const first = walker.nextNode() as Text | null
    if (first) {
      const i = idx.nodes.indexOf(first)
      if (i >= 0) return idx.starts[i]
    }
  }
  // fall back: end of the last text node inside el
  const prev = el.childNodes[offset - 1]
  if (prev) {
    const walker = document.createTreeWalker(prev, NodeFilter.SHOW_TEXT)
    let last: Text | null = null, t: Node | null
    while ((t = walker.nextNode())) last = t as Text
    if (last) {
      const i = idx.nodes.indexOf(last)
      if (i >= 0) return idx.starts[i] + last.data.length
    }
  }
  return null
}

/* ------------------------------------------------------------------ */
/* whitespace-tolerant search                                          */
/* ------------------------------------------------------------------ */

function normalizeWithMap(s: string) {
  let norm = ''
  const map: number[] = []
  let prevWs = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (/\s/.test(c)) {
      if (prevWs || norm.length === 0) continue
      norm += ' '
      map.push(i)
      prevWs = true
    } else {
      norm += c
      map.push(i)
      prevWs = false
    }
  }
  while (norm.endsWith(' ')) { norm = norm.slice(0, -1); map.pop() }
  return { norm, map }
}

const foldQuotes = (s: string) =>
  s.replace(/[‘’‛ʼ]/g, "'").replace(/[“”‟]/g, '"')
   .replace(/[–—]/g, '-').replace(/­/g, '')

function allIndexes(hay: string, needle: string) {
  const out: number[] = []
  if (!needle) return out
  let i = hay.indexOf(needle)
  while (i !== -1 && out.length < 400) { out.push(i); i = hay.indexOf(needle, i + 1) }
  return out
}

export interface QuoteHit { start: number; end: number; score: number }

/** Locate quote inside `text` using prefix/suffix context and an optional hint position. */
export function findQuote(text: string, quote: string, prefix = '', suffix = '', hint?: number): QuoteHit | null {
  if (!quote) return null
  const { norm, map } = normalizeWithMap(foldQuotes(text))
  const q = squish(foldQuotes(quote))
  if (!q) return null
  let hits = allIndexes(norm, q)
  if (!hits.length) {
    // try a case-insensitive pass
    const lower = norm.toLowerCase()
    hits = allIndexes(lower, q.toLowerCase())
  }
  if (!hits.length && q.length > 24) {
    // partial: first ~half of the quote
    const half = q.slice(0, Math.max(16, Math.floor(q.length / 2)))
    hits = allIndexes(norm, half)
    if (hits.length) {
      const best = pick(hits, half.length)
      return best
    }
  }
  if (!hits.length) return null
  return pick(hits, q.length)

  function pick(hits: number[], len: number): QuoteHit {
    const pre = squish(foldQuotes(prefix)).slice(-32)
    const suf = squish(foldQuotes(suffix)).slice(0, 32)
    let best = hits[0], bestScore = -1
    for (const h of hits) {
      let score = 0
      if (pre) {
        const before = norm.slice(Math.max(0, h - pre.length - 4), h)
        score += overlap(before, pre)
      }
      if (suf) {
        const after = norm.slice(h + len, h + len + suf.length + 4)
        score += overlap(after, suf)
      }
      if (hint != null) score += Math.max(0, 8 - Math.abs(h - hint) / 400)
      if (score > bestScore) { bestScore = score; best = h }
    }
    const rawStart = map[best] ?? 0
    const lastIdx = Math.min(best + len - 1, map.length - 1)
    const rawEnd = (map[lastIdx] ?? rawStart) + 1
    return { start: rawStart, end: rawEnd, score: bestScore }
  }

  function overlap(a: string, b: string) {
    let n = 0
    const la = a.length, lb = b.length
    for (let i = 1; i <= Math.min(la, lb); i++) {
      if (a.slice(la - i) === b.slice(0, i) || a.endsWith(b.slice(lb - i))) n = i
    }
    return n
  }
}

/* ------------------------------------------------------------------ */
/* flow (DOM) anchors                                                  */
/* ------------------------------------------------------------------ */

export interface FlowAnchorInput {
  section: number
  sectionEl: Element
  range: Range
  progress?: number
  label?: string
}

export function anchorFromRange(input: FlowAnchorInput): Anchor | null {
  const { section, sectionEl, range } = input
  const idx = buildTextIndex(sectionEl)
  const start = flatOffset(idx, range.startContainer, range.startOffset)
  const end = flatOffset(idx, range.endContainer, range.endOffset)
  if (start == null || end == null || end <= start) return null
  const quote = idx.text.slice(start, end)
  return {
    kind: 'dom',
    page: section,
    offset: start,
    endOffset: end,
    quote,
    prefix: idx.text.slice(Math.max(0, start - 48), start),
    suffix: idx.text.slice(end, end + 48),
    progress: input.progress,
    label: input.label,
  }
}

/** Resolve a flow anchor back to a live Range inside `sectionEl`. */
export function rangeFromAnchor(sectionEl: Element, a: Anchor): Range | null {
  const idx = buildTextIndex(sectionEl)
  if (!idx.nodes.length) return null
  const tryMake = (s: number, e: number) => {
    const A = locate(idx, s), B = locate(idx, e)
    if (!A || !B) return null
    try {
      const r = document.createRange()
      r.setStart(A.node, A.offset)
      r.setEnd(B.node, B.offset)
      return r.collapsed ? null : r
    } catch { return null }
  }
  // 1. exact offsets, verified against the stored quote
  if (a.offset != null && a.endOffset != null) {
    const slice = idx.text.slice(a.offset, a.endOffset)
    if (!a.quote || squish(slice) === squish(a.quote)) {
      const r = tryMake(a.offset, a.endOffset)
      if (r) return r
    }
  }
  // 2. quote search with context
  if (a.quote) {
    const hit = findQuote(idx.text, a.quote, a.prefix, a.suffix, a.offset)
    if (hit) return tryMake(hit.start, hit.end)
  }
  return null
}

/** Every text node segment covered by a range. */
export function segmentsInRange(range: Range): { node: Text; start: number; end: number }[] {
  const out: { node: Text; start: number; end: number }[] = []
  const root = range.commonAncestorContainer
  if (root.nodeType === Node.TEXT_NODE) {
    return [{ node: root as Text, start: range.startOffset, end: range.endOffset }]
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n: Node) {
      const p = n.parentElement
      if (p && SKIP.has(p.tagName)) return NodeFilter.FILTER_REJECT
      return range.intersectsNode(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    },
  } as any)
  let n: Node | null
  while ((n = walker.nextNode())) {
    const t = n as Text
    if (!t.data.length) continue
    const s = t === range.startContainer ? range.startOffset : 0
    const e = t === range.endContainer ? range.endOffset : t.data.length
    if (e > s) out.push({ node: t, start: s, end: e })
  }
  return out
}

/** Wrap a range in <mark>-ish spans. Returns the created elements. */
export function paintRange(range: Range, className: string, dataset: Record<string, string> = {}) {
  const segs = segmentsInRange(range)
  const made: HTMLElement[] = []
  for (const seg of segs) {
    let node = seg.node
    if (seg.end < node.data.length) node.splitText(seg.end)
    if (seg.start > 0) node = node.splitText(seg.start)
    const span = document.createElement('span')
    span.className = className
    for (const [k, v] of Object.entries(dataset)) span.dataset[k] = v
    node.parentNode?.insertBefore(span, node)
    span.appendChild(node)
    made.push(span)
  }
  return made
}

/** Remove painted spans of a given class, merging text back together. */
export function unpaint(root: Element, selector: string) {
  root.querySelectorAll(selector).forEach((el) => {
    const parent = el.parentNode
    if (!parent) return
    while (el.firstChild) parent.insertBefore(el.firstChild, el)
    parent.removeChild(el)
    parent.normalize()
  })
}

/** Live Ranges for every regex match inside a container (used to paint search hits). */
export function rangesForRegex(root: Element, re: RegExp, limit = 500): Range[] {
  const idx = buildTextIndex(root)
  const out: Range[] = []
  re.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(idx.text)) && out.length < limit) {
    if (!m[0]) { re.lastIndex++; continue }
    const A = locate(idx, m.index)
    const B = locate(idx, m.index + m[0].length)
    if (!A || !B) continue
    try {
      const r = document.createRange()
      r.setStart(A.node, A.offset)
      r.setEnd(B.node, B.offset)
      if (!r.collapsed) out.push(r)
    } catch { /* skip */ }
  }
  return out
}

/** Range for a character span inside a container. */
export function rangeForOffsets(root: Element, start: number, end: number): Range | null {
  const idx = buildTextIndex(root)
  const A = locate(idx, start), B = locate(idx, end)
  if (!A || !B) return null
  try {
    const r = document.createRange()
    r.setStart(A.node, A.offset)
    r.setEnd(B.node, B.offset)
    return r.collapsed ? null : r
  } catch { return null }
}

/** Character offset of a point in the container's flat text. */
export function offsetOfPoint(root: Element, node: Node, offset: number): number | null {
  return flatOffset(buildTextIndex(root), node, offset)
}

/* ------------------------------------------------------------------ */
/* PDF anchors                                                         */
/* ------------------------------------------------------------------ */

/** Normalized rects (0..1) of a selection range relative to a page element. */
export function normalizedRects(range: Range, pageEl: HTMLElement): Rect[] {
  const box = pageEl.getBoundingClientRect()
  const raw = Array.from(range.getClientRects()).filter((r) => r.width > 0.4 && r.height > 0.4)
  const merged: Rect[] = []
  for (const r of raw) {
    const rect = {
      x: (r.left - box.left) / box.width,
      y: (r.top - box.top) / box.height,
      w: r.width / box.width,
      h: r.height / box.height,
    }
    if (rect.x < -0.05 || rect.x > 1.05) continue
    // merge rects that sit on the same visual line
    const last = merged[merged.length - 1]
    if (last && Math.abs(last.y - rect.y) < 0.004 && Math.abs(last.h - rect.h) < 0.006 &&
        rect.x >= last.x && rect.x - (last.x + last.w) < 0.02) {
      last.w = Math.max(last.w, rect.x + rect.w - last.x)
    } else merged.push(rect)
  }
  return merged.map((r) => ({
    x: +r.x.toFixed(5), y: +r.y.toFixed(5), w: +r.w.toFixed(5), h: +r.h.toFixed(5),
  }))
}

/**
 * Text of a selection inside a PDF text layer. Each line of a PDF is its own
 * <span> with no trailing space, so a naive range.toString() glues the last
 * word of one line to the first word of the next.
 */
export function pdfRangeText(range: Range) {
  const segs = segmentsInRange(range)
  let out = ''
  let lastParent: Node | null = null
  for (const seg of segs) {
    const piece = seg.node.data.slice(seg.start, seg.end)
    if (!piece) continue
    const parent = seg.node.parentElement
    if (out && parent !== lastParent && !/\s$/.test(out) && !/^\s/.test(piece)) out += ' '
    out += piece
    lastParent = parent
  }
  return squish(out || range.toString())
}

export function pdfAnchorFromSelection(range: Range, pageEl: HTMLElement, page: number, pageCount: number): Anchor | null {
  const rects = normalizedRects(range, pageEl)
  if (!rects.length) return null
  const quote = pdfRangeText(range)
  const ctx = pageEl.querySelector('.textLayer')?.textContent || ''
  let prefix = '', suffix = ''
  const at = ctx.indexOf(range.toString().slice(0, 40))
  if (at > -1) {
    prefix = ctx.slice(Math.max(0, at - 48), at)
    suffix = ctx.slice(at + range.toString().length, at + range.toString().length + 48)
  }
  return {
    kind: 'pdf-text',
    page,
    rects,
    quote,
    prefix,
    suffix,
    progress: pageCount ? (page - 0.5) / pageCount : 0,
    label: `p. ${page}`,
  }
}

export const boundingRect = (rects: Rect[] = []): Rect => {
  if (!rects.length) return { x: 0, y: 0, w: 0, h: 0 }
  const x1 = Math.min(...rects.map((r) => r.x))
  const y1 = Math.min(...rects.map((r) => r.y))
  const x2 = Math.max(...rects.map((r) => r.x + r.w))
  const y2 = Math.max(...rects.map((r) => r.y + r.h))
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}
