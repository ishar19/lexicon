import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Loader2, Lock } from 'lucide-react'
import { loadDocFile } from '../../lib/docfile'
import { openPdf, pdfOutline, pdfPageLinks, pdfjs, setLivePdf, type PDFDoc } from '../../lib/pdf'
import { boundingRect, paintRange, pdfAnchorFromSelection, pdfRangeText, rangesForRegex, unpaint } from '../../lib/anchors'
import { useApp, annsForDoc, docById } from '../../lib/store'
import type { Annotation, Rect } from '../../lib/types'
import { colorHex } from '../../lib/types'
import { buildMatcher } from '../../lib/search'
import { clamp, cx, offsetWithin, scrollTo, scrollToSettling, squish, throttle } from '../../lib/util'
import { SelectionToolbar } from '../SelectionToolbar'
import { AnnPopover } from '../AnnPopover'
import { ReaderError } from './ReaderError'

const GAP = 16

/* rotate a normalized rect into the rendered orientation */
function rotateRect(r: Rect, rot: number): Rect {
  const k = ((rot % 360) + 360) % 360
  if (k === 90) return { x: 1 - r.y - r.h, y: r.x, w: r.h, h: r.w }
  if (k === 180) return { x: 1 - r.x - r.w, y: 1 - r.y - r.h, w: r.w, h: r.h }
  if (k === 270) return { x: r.y, y: 1 - r.x - r.w, w: r.h, h: r.w }
  return r
}
function unrotatePoint(x: number, y: number, rot: number) {
  const k = ((rot % 360) + 360) % 360
  if (k === 90) return { x: y, y: 1 - x }
  if (k === 180) return { x: 1 - x, y: 1 - y }
  if (k === 270) return { x: 1 - y, y: x }
  return { x, y }
}

/** Split a selection that crosses page boundaries into one range per page. */
function splitByPage(range: Range): { pageEl: HTMLElement; page: number; range: Range }[] {
  const root = (range.commonAncestorContainer as Element).nodeType === 1
    ? (range.commonAncestorContainer as Element)
    : range.commonAncestorContainer.parentElement!
  const own = root.closest?.('.pdf-page') as HTMLElement | null
  if (own) return [{ pageEl: own, page: Number(own.dataset.page), range }]
  const pages = Array.from(root.querySelectorAll('.pdf-page')) as HTMLElement[]
  const out: { pageEl: HTMLElement; page: number; range: Range }[] = []
  for (const pageEl of pages) {
    const tl = pageEl.querySelector('.textLayer')
    if (!tl || !range.intersectsNode(tl)) continue
    const r = range.cloneRange()
    try {
      if (!tl.contains(range.startContainer)) r.setStart(tl, 0)
      if (!tl.contains(range.endContainer)) r.setEnd(tl, tl.childNodes.length)
    } catch { continue }
    if (!r.collapsed && squish(r.toString())) out.push({ pageEl, page: Number(pageEl.dataset.page), range: r })
  }
  return out
}

interface Props { docId: string; compact?: boolean }

export function PdfView({ docId, compact }: Props) {
  const s = useApp()
  const doc = docById(s, docId)
  const anns = useMemo(() => annsForDoc(s, docId), [s.anns, docId])
  const scrollRef = useRef<HTMLDivElement>(null)
  const pdfRef = useRef<PDFDoc | null>(null)

  const [pdf, setPdf] = useState<PDFDoc | null>(null)
  const [err, setErr] = useState<string>()
  const [needsPassword, setNeedsPassword] = useState(false)
  const [password, setPassword] = useState('')
  const [base, setBase] = useState({ w: 612, h: 792 })
  const [sizes, setSizes] = useState<Record<number, { w: number; h: number }>>({})
  const [box, setBox] = useState({ w: 900, h: 800 })
  const rotation = s.reader.rotation || 0
  const [visible, setVisible] = useState<Set<number>>(() => new Set([1, 2]))
  const [sel, setSel] = useState<{ x: number; y: number; bottom?: number; text: string; parts: { page: number; anchor: any }[] } | null>(null)
  const [pop, setPop] = useState<{ annId: string; x: number; y: number } | null>(null)
  const [area, setArea] = useState<{ page: number; x0: number; y0: number; x1: number; y1: number } | null>(null)
  const pageEls = useRef(new Map<number, HTMLDivElement>())
  const ioRef = useRef<IntersectionObserver | null>(null)
  const io2Ref = useRef<IntersectionObserver | null>(null)
  const linksRef = useRef(new Map<number, { rect: Rect; url?: string; page?: number }[]>())
  const [linkTick, setLinkTick] = useState(0)

  const pageCount = pdf?.numPages || doc?.pageCount || 0
  const searchRe = useMemo(
    () => (s.reader.searchQuery ? buildMatcher(s.reader.searchQuery, s.reader.searchOpts) : null),
    [s.reader.searchQuery, s.reader.searchOpts],
  )

  /* ------------------------------- load ------------------------------- */
  useEffect(() => {
    let dead = false
    setErr(undefined); setNeedsPassword(false); setPdf(null); setSizes({}); setVisible(new Set([1, 2]))
    s.setReader({ loading: true, error: undefined, page: 1, outline: [] })
    ;(async () => {
      if (!doc) throw new Error('That document is not in the library any more.')
      const blob = await loadDocFile(doc)
      const buf = await blob.arrayBuffer()
      let d: PDFDoc
      try {
        d = await openPdf(buf, password || undefined)
      } catch (e: any) {
        if (e?.name === 'PasswordException' || /password/i.test(e?.message || '')) {
          if (!dead) { setNeedsPassword(true); s.setReader({ loading: false }) }
          return
        }
        throw e
      }
      if (dead) { d.destroy?.(); return }
      pdfRef.current = d
      setPdf(d)
      setLivePdf(docId, d)
      const p1 = await d.getPage(1)
      const vp = p1.getViewport({ scale: 1 })
      if (dead) return
      setBase({ w: vp.width, h: vp.height })
      setSizes({ 1: { w: vp.width, h: vp.height } })
      const outline = await pdfOutline(d)
      if (dead) return
      s.setReader({ loading: false, pageCount: d.numPages, outline })
      if (doc && doc.pageCount !== d.numPages) s.updateDoc(docId, { pageCount: d.numPages })
      const start = Number(doc?.location)
      if (start > 1) {
        const jumpAtLoad = useApp.getState().jump?.nonce ?? 0
        setTimeout(() => {
          if ((useApp.getState().jump?.nonce ?? 0) !== jumpAtLoad) return
          scrollToPage(start, false)
        }, 120)
      }

      // index the text if it was never indexed (e.g. restored from a backup)
      void (async () => {
        const [{ getText, putText }, { pdfAllText }, { TEXT_INDEX_VERSION }] = await Promise.all([
          import('../../lib/db'), import('../../lib/pdf'), import('../../lib/types'),
        ])
        const existing = await getText(docId).catch(() => undefined)
        if (existing?.pages?.length) return
        const pages = await pdfAllText(d)
        if (!dead) await putText({ docId, pages, v: TEXT_INDEX_VERSION })
      })()
    })().catch((e: any) => {
      if (dead) return
      setErr(e?.message || String(e))
      s.setReader({ loading: false, error: e?.message })
    })
    return () => {
      dead = true
      settleRef.current?.()
      const d = pdfRef.current
      pdfRef.current = null
      setLivePdf(docId, null)
      setTimeout(() => d?.destroy?.().catch?.(() => {}), 0)
    }
  }, [docId, password])

  /* ---------------------------- measuring ---------------------------- */
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setBox({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  const rotated = rotation % 180 !== 0
  const scale = useMemo(() => {
    const z = s.settings.pdfZoom
    const bw = rotated ? base.h : base.w
    const bh = rotated ? base.w : base.h
    const cols = s.settings.spread ? 2 : 1
    const pad = 40 + (cols - 1) * GAP
    if (z === 'fit-width') return clamp((box.w - pad) / (bw * cols), 0.1, 8)
    if (z === 'fit-page') return clamp(Math.min((box.w - pad) / (bw * cols), (box.h - 32) / bh), 0.1, 8)
    return z as number
  }, [s.settings.pdfZoom, s.settings.spread, base, box, rotated])

  useEffect(() => { s.setReader({ zoomLevel: scale }) }, [scale])

  const sizeOf = useCallback((n: number) => {
    const raw = sizes[n] || base
    const w = (rotated ? raw.h : raw.w) * scale
    const h = (rotated ? raw.w : raw.h) * scale
    return { w: Math.round(w), h: Math.round(h) }
  }, [sizes, base, scale, rotated])

  /* --------------------------- observers ----------------------------- */
  useEffect(() => {
    const root = scrollRef.current
    if (!root || !pdf) return
    const io = new IntersectionObserver((entries) => {
      setVisible((prev) => {
        const next = new Set(prev)
        let changed = false
        for (const e of entries) {
          const n = Number((e.target as HTMLElement).dataset.page)
          if (e.isIntersecting) { if (!next.has(n)) { next.add(n); changed = true } }
          else if (next.has(n)) { next.delete(n); changed = true }
        }
        return changed ? next : prev
      })
    }, { root, rootMargin: '1200px 0px' })
    const io2 = new IntersectionObserver((entries) => {
      let best: { n: number; ratio: number } | null = null
      for (const e of entries) {
        if (!e.isIntersecting) continue
        const n = Number((e.target as HTMLElement).dataset.page)
        if (!best || e.intersectionRatio > best.ratio) best = { n, ratio: e.intersectionRatio }
      }
      if (best) {
        const p = best.n
        if (p !== useApp.getState().reader.page) {
          s.setReader({ page: p, progress: pageCount ? p / pageCount : 0, label: `p. ${p}` })
        }
      }
    }, { root, rootMargin: '-45% 0px -45% 0px', threshold: [0, 0.2, 0.6, 1] })
    ioRef.current = io
    io2Ref.current = io2
    pageEls.current.forEach((el) => { io.observe(el); io2.observe(el) })
    return () => { io.disconnect(); io2.disconnect(); ioRef.current = null; io2Ref.current = null }
  }, [pdf, pageCount])

  const setPageEl = useCallback((n: number, el: HTMLDivElement | null) => {
    const m = pageEls.current
    const old = m.get(n)
    if (old && old !== el) { ioRef.current?.unobserve(old); io2Ref.current?.unobserve(old) }
    if (el) { m.set(n, el); ioRef.current?.observe(el); io2Ref.current?.observe(el) }
    else m.delete(n)
  }, [])

  /* --------------------------- persistence --------------------------- */
  const savePos = useMemo(() => throttle((page: number) => {
    if (!doc) return
    useApp.getState().updateDoc(docId, { location: String(page), progress: pageCount ? page / pageCount : 0 })
  }, 1500), [docId, pageCount, doc])
  useEffect(() => { if (s.reader.page > 0) savePos(s.reader.page) }, [s.reader.page])

  /* ------------------------------ jumps ------------------------------ */
  const settleRef = useRef<null | (() => void)>(null)
  const scrollToPage = useCallback((n: number, smooth = true, yFrac?: number) => {
    const page = clamp(n, 1, pageCount || n)
    const root = scrollRef.current
    if (!root) return
    // pages are placeholders until their canvas renders, so the target keeps
    // moving for a moment after a jump — recompute and correct
    const target = () => {
      const el = pageEls.current.get(page)
      if (!el) { const { h } = sizeOf(page); return (page - 1) * (h + GAP) }
      return Math.max(0, offsetWithin(el, root) - 12 + (yFrac ? yFrac * el.offsetHeight - 80 : 0))
    }
    settleRef.current?.()
    settleRef.current = scrollToSettling(root, target, smooth && s.settings.smoothScroll)
  }, [pageCount, sizeOf, s.settings.smoothScroll])

  useEffect(() => {
    const j = s.jump
    if (!j) return
    if (j.annId) {
      const a = s.anns.find((x) => x.id === j.annId)
      if (a?.anchor.page) {
        const br = boundingRect(a.anchor.rects || [])
        scrollToPage(a.anchor.page, true, Math.max(0, br.y - 0.12))
        s.set({ activeAnnId: a.id })
        return
      }
    }
    if (j.anchor?.page) {
      const br = boundingRect(j.anchor.rects || [])
      scrollToPage(j.anchor.page, true, Math.max(0, br.y - 0.12))
      return
    }
    if (j.page) scrollToPage(j.page)
    else if (j.progress != null && pageCount) scrollToPage(Math.max(1, Math.round(j.progress * pageCount)))
  }, [s.jump?.nonce])

  /* --------------------------- selection ----------------------------- */
  const clearSel = () => { setSel(null); window.getSelection()?.removeAllRanges() }

  const makeAnns = (parts: { page: number; anchor: any }[], type: 'highlight' | 'underline' | 'strike', color: string, note = '') => {
    let first: Annotation | null = null
    const group = `sel-${Date.now()}`
    for (const p of parts) {
      const a = s.addAnn({ docId, type, color, anchor: p.anchor, text: p.anchor.quote || '', note, tags: [] }, { group })
      if (!first) first = a
    }
    clearSel()
    return first
  }

  const partsFromSelection = () => {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null
    const range = selection.getRangeAt(0)
    if (!squish(range.toString())) return null
    const parts = splitByPage(range)
      .map((p) => ({ page: p.page, anchor: pdfAnchorFromSelection(p.range, p.pageEl, p.page, pageCount) }))
      .filter((p) => p.anchor) as { page: number; anchor: any }[]
    if (!parts.length) return null
    return { parts, text: pdfRangeText(range), rect: range.getBoundingClientRect() }
  }

  /* keyboard-driven marking, bookmarking and citing */
  useEffect(() => {
    const onMark = (e: any) => {
      const got = partsFromSelection()
      if (!got) { s.toast('Select some text first', 'err'); return }
      const a = makeAnns(got.parts, e.detail?.type || 'highlight', e.detail?.color || s.color)
      if (a && e.detail?.withNote) setPop({ annId: a.id, x: got.rect.left + got.rect.width / 2, y: got.rect.bottom })
      if (a && e.detail?.thenLink) s.startLink({ type: 'annotation', id: a.id, docId })
    }
    const onBookmark = () => {
      const page = useApp.getState().reader.page
      s.addAnn({
        docId, type: 'bookmark', color: s.color,
        anchor: { kind: 'pdf-text', page, rects: [], progress: pageCount ? (page - 0.5) / pageCount : 0, label: `p. ${page}` },
        text: '', note: '', tags: [],
      })
      s.toast(`Bookmarked page ${page}`)
    }
    const onCite = async () => {
      const got = partsFromSelection()
      if (!got || !doc) { s.toast('Select some text first', 'err'); return }
      const { inText } = await import('../../lib/citations')
      navigator.clipboard?.writeText(`"${got.text}" ${inText(doc, s.settings.citationStyle, `p. ${got.parts[0].page}`)}`)
      s.toast('Quote with citation copied')
    }
    window.addEventListener('lex:mark', onMark)
    window.addEventListener('lex:bookmark', onBookmark)
    window.addEventListener('lex:cite', onCite)
    return () => {
      window.removeEventListener('lex:mark', onMark)
      window.removeEventListener('lex:bookmark', onBookmark)
      window.removeEventListener('lex:cite', onCite)
    }
  }, [docId, pageCount, s.color, doc, s.settings.citationStyle])

  const onMouseUp = (e: React.MouseEvent) => {
    if (s.tool === 'area' || s.tool === 'ink') return
    const got = partsFromSelection()
    if (!got) { setSel(null); return }
    const { parts, text } = got
    const range = window.getSelection()!.getRangeAt(0)

    if (s.tool === 'highlight' || s.tool === 'underline' || s.tool === 'strike') {
      makeAnns(parts, s.tool, s.color)
      return
    }
    const r = range.getBoundingClientRect()
    setSel({ x: r.left + r.width / 2, y: r.top, bottom: r.bottom, text, parts })
  }

  /* ----------------------- clicking annotations ---------------------- */
  /* the pdf.js text layer sits above the annotation layer so that text stays
     selectable, so clicks are hit-tested against the stored rects instead. */
  const openAnn = (a: Annotation, x: number, y: number) => {
    const st = useApp.getState()
    if (st.tool === 'erase') { st.deleteAnn(a.id); return }
    if (st.linkSource) {
      st.addLink(st.linkSource, { type: 'annotation', id: a.id, docId: a.docId }, 'relates to')
      st.toast('Cross-reference created')
      return
    }
    st.set({ activeAnnId: a.id })
    setPop({ annId: a.id, x, y })
  }

  const handlePageClick = (page: number, e: React.MouseEvent, list: Annotation[]) => {
    const tool = useApp.getState().tool
    if (tool === 'area' || tool === 'ink') return
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && squish(selection.toString())) return
    const el = pageEls.current.get(page)
    if (!el) return
    const b = el.getBoundingClientRect()
    const nx = (e.clientX - b.left) / b.width
    const ny = (e.clientY - b.top) / b.height
    const pad = 0.004
    const hits = list.filter((a) =>
      (a.anchor.rects || []).some((r0) => {
        const r = rotateRect(r0, rotation)
        return nx >= r.x - pad && nx <= r.x + r.w + pad && ny >= r.y - pad && ny <= r.y + r.h + pad
      }),
    )
    if (!hits.length) { setPop(null); return }
    // prefer the smallest matching shape, so a note inside a big area still wins
    const best = hits.sort((a, b2) => {
      const area = (x: Annotation) => (x.anchor.rects || []).reduce((n, r) => n + r.w * r.h, 0)
      return area(a) - area(b2)
    })[0]
    openAnn(best, e.clientX, e.clientY)
  }

  /* ------------------------------ area ------------------------------- */
  const beginArea = (e: React.MouseEvent, page: number) => {
    if (s.tool !== 'area') return
    const el = pageEls.current.get(page)
    if (!el) return
    e.preventDefault()
    const b = el.getBoundingClientRect()
    const x0 = (e.clientX - b.left) / b.width
    const y0 = (e.clientY - b.top) / b.height
    setArea({ page, x0, y0, x1: x0, y1: y0 })
    const move = (ev: MouseEvent) => {
      setArea({ page, x0, y0, x1: clamp((ev.clientX - b.left) / b.width, 0, 1), y1: clamp((ev.clientY - b.top) / b.height, 0, 1) })
    }
    const up = async (ev: MouseEvent) => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      const x1 = clamp((ev.clientX - b.left) / b.width, 0, 1)
      const y1 = clamp((ev.clientY - b.top) / b.height, 0, 1)
      setArea(null)
      const rect = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }
      if (rect.w < 0.01 || rect.h < 0.01) return
      const canvas = el.querySelector('canvas') as HTMLCanvasElement | null
      let image: string | undefined
      if (canvas) {
        const c2 = document.createElement('canvas')
        c2.width = Math.max(8, Math.round(rect.w * canvas.width))
        c2.height = Math.max(8, Math.round(rect.h * canvas.height))
        const ctx = c2.getContext('2d')!
        ctx.drawImage(canvas, rect.x * canvas.width, rect.y * canvas.height, rect.w * canvas.width, rect.h * canvas.height, 0, 0, c2.width, c2.height)
        image = c2.toDataURL('image/png')
      }
      // text under the area, if any
      const tl = el.querySelector('.textLayer')
      let text = ''
      if (tl) {
        const bb = el.getBoundingClientRect()
        const px = { l: bb.left + rect.x * bb.width, t: bb.top + rect.y * bb.height, r: bb.left + (rect.x + rect.w) * bb.width, b: bb.top + (rect.y + rect.h) * bb.height }
        text = Array.from(tl.querySelectorAll('span'))
          .filter((sp) => {
            const r = sp.getBoundingClientRect()
            return r.left < px.r && r.right > px.l && r.top < px.b && r.bottom > px.t
          })
          .map((sp) => sp.textContent)
          .join(' ')
        text = squish(text)
      }
      const unrot = rotation
      const norm = unrot === 0 ? rect : rotateRect(rect, 360 - unrot)
      const ann = s.addAnn({
        docId, type: 'box', color: s.color,
        anchor: { kind: 'pdf-area', page, rects: [norm], quote: text, progress: pageCount ? (page - 0.5) / pageCount : 0, label: `p. ${page}` },
        text, note: '', tags: [], image,
      })
      s.set({ activeAnnId: ann.id, tool: 'select' })
      const bb2 = el.getBoundingClientRect()
      setPop({ annId: ann.id, x: bb2.left + (rect.x + rect.w / 2) * bb2.width, y: bb2.top + (rect.y + rect.h) * bb2.height })
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  /* ------------------------------- ink ------------------------------- */
  const inkRef = useRef<{ page: number; pts: number[] } | null>(null)
  const beginInk = (e: React.PointerEvent, page: number) => {
    if (s.tool !== 'ink') return
    const el = pageEls.current.get(page)
    const canvas = e.currentTarget as HTMLCanvasElement
    if (!el) return
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    const b = el.getBoundingClientRect()
    const pt = (ev: { clientX: number; clientY: number }) => [
      clamp((ev.clientX - b.left) / b.width, 0, 1),
      clamp((ev.clientY - b.top) / b.height, 0, 1),
    ]
    const start = pt(e)
    inkRef.current = { page, pts: [...start] }
    const ctx = canvas.getContext('2d')!
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = colorHex(s.color)
    ctx.lineWidth = 2.5
    ctx.globalAlpha = 0.85
    ctx.beginPath()
    ctx.moveTo(start[0] * canvas.width, start[1] * canvas.height)
    const move = (ev: PointerEvent) => {
      if (!inkRef.current) return
      const p = pt(ev)
      inkRef.current.pts.push(...p)
      ctx.lineTo(p[0] * canvas.width, p[1] * canvas.height)
      ctx.stroke()
    }
    const up = () => {
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      const draft = inkRef.current
      inkRef.current = null
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      if (!draft || draft.pts.length < 6) return
      const xs = draft.pts.filter((_, i) => i % 2 === 0)
      const ys = draft.pts.filter((_, i) => i % 2 === 1)
      const rect = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
      s.addAnn({
        docId, type: 'ink', color: s.color,
        anchor: { kind: 'pdf-ink', page: draft.page, rects: [rect], progress: pageCount ? (draft.page - 0.5) / pageCount : 0, label: `p. ${draft.page}` },
        text: '', note: '', tags: [],
        ink: [{ pts: draft.pts, color: s.color, width: 2.5 }],
      })
    }
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
  }

  /* --------------------------- read aloud ---------------------------- */
  useEffect(() => {
    const from = s.reader.speakFrom
    if (!from) return
    s.setReader({ speakFrom: undefined })
    ;(async () => {
      const { getText } = await import('../../lib/db')
      const { sentences, speaker } = await import('../../lib/tts')
      const t = await getText(docId)
      const startPage = useApp.getState().reader.page
      if (!t?.pages?.length) { s.toast('No text layer in this document to read aloud', 'err'); return }
      const rest = t.pages.slice(startPage - 1).join('\n')
      let text = rest
      if (from.trim().length > 3) {
        const at = rest.indexOf(from.trim().slice(0, 40))
        if (at > -1) text = rest.slice(at)
      }
      const list = sentences(text)
      if (!list.length) { s.toast('Nothing to read from here', 'err'); return }
      speaker.speak(list, {
        rate: useApp.getState().settings.ttsRate,
        voice: useApp.getState().settings.ttsVoice,
        onDone: () => s.set({}),
      })
      s.toast(`Reading aloud from page ${startPage} — press the speaker again to stop`)
    })()
  }, [s.reader.speakFrom, docId])

  /* ---------------------------- pdf links ---------------------------- */
  useEffect(() => {
    if (!pdf) return
    let dead = false
    ;(async () => {
      for (const n of Array.from(visible)) {
        if (linksRef.current.has(n)) continue
        const l = await pdfPageLinks(pdf, n)
        if (dead) return
        linksRef.current.set(n, l)
        setLinkTick((t) => t + 1)
      }
    })()
    return () => { dead = true }
  }, [pdf, Array.from(visible).join(',')])

  /* ------------------------------ render ----------------------------- */
  if (needsPassword) {
    return (
      <div className="reader">
        <div style={{ display: 'grid', placeItems: 'center', flex: 1 }}>
          <form style={{ width: 320, textAlign: 'center' }} onSubmit={(e) => { e.preventDefault(); const v = (e.currentTarget.elements[0] as HTMLInputElement).value; setPassword(v) }}>
            <Lock size={26} style={{ opacity: 0.5, marginBottom: 10 }} />
            <h3 style={{ margin: '0 0 4px' }}>This PDF is encrypted</h3>
            <p className="faint" style={{ marginTop: 0 }}>Enter the password to open it.</p>
            <input type="password" placeholder="Password" autoFocus />
            <button className="btn primary" style={{ marginTop: 10, width: '100%' }} type="submit">Unlock</button>
          </form>
        </div>
      </div>
    )
  }

  if (err) return <ReaderError docId={docId} message={err} />

  const pages = Array.from({ length: pageCount }, (_, i) => i + 1)
  const annsByPage = new Map<number, Annotation[]>()
  for (const a of anns) {
    const p = a.anchor.page ?? 1
    if (!annsByPage.has(p)) annsByPage.set(p, [])
    annsByPage.get(p)!.push(a)
  }

  return (
    <div className={cx('reader')}>
      <div
        className="reader-scroll"
        ref={scrollRef}
        onMouseUp={onMouseUp}
        onMouseDown={() => { if (sel) setSel(null) }}
      >
        {!pdf && (
          <div style={{ display: 'grid', placeItems: 'center', height: 200 }}>
            <Loader2 className="spin" size={22} style={{ opacity: 0.6 }} />
          </div>
        )}
        <div className={cx('pdf-stack', s.settings.spread && 'spread')}>
          {pdf && pages.map((n) => (
            <PdfPage
              key={n}
              n={n}
              pdf={pdf}
              scale={scale}
              rotation={rotation}
              size={sizeOf(n)}
              active={visible.has(n)}
              anns={annsByPage.get(n) || []}
              activeAnnId={s.activeAnnId}
              searchRe={searchRe}
              tool={s.tool}
              links={linksRef.current.get(n) || []}
              onMeasured={(w, h) => setSizes((prev) => (prev[n]?.w === w ? prev : { ...prev, [n]: { w, h } }))}
              register={setPageEl}
              onAnnClick={(a, e) => openAnn(a, e.clientX, e.clientY)}
              onPageClick={(e) => handlePageClick(n, e, annsByPage.get(n) || [])}
              onArea={beginArea}
              onInk={beginInk}
              onLink={(l) => {
                if (l.url) window.open(l.url, '_blank', 'noreferrer')
                else if (l.page) scrollToPage(l.page)
              }}
              area={area?.page === n ? area : null}
            />
          ))}
        </div>
      </div>

      {sel && !compact && (
        <SelectionToolbar
          sel={sel}
          onMark={(type, color) => makeAnns(sel.parts, type, color)}
          onNote={() => {
            const a = makeAnns(sel.parts, 'highlight', s.color)
            if (a) setPop({ annId: a.id, x: sel.x, y: sel.y + 30 })
          }}
          onCopy={() => { navigator.clipboard?.writeText(sel.text); s.toast('Copied'); clearSel() }}
          onCite={() => {
            const d = doc
            if (!d) return
            import('../../lib/citations').then(({ inText }) => {
              navigator.clipboard?.writeText(`"${sel.text}" ${inText(d, s.settings.citationStyle, `p. ${sel.parts[0].page}`)}`)
              s.toast('Quote with citation copied')
              clearSel()
            })
          }}
          onLink={() => {
            const a = makeAnns(sel.parts, 'highlight', s.color)
            if (a) s.startLink({ type: 'annotation', id: a.id, docId })
          }}
          onSearch={() => { s.setReader({ searchQuery: sel.text.slice(0, 60) }); s.set({ leftPanel: 'search' }); clearSel() }}
          onSpeak={() => { s.setReader({ speakFrom: sel.text }); clearSel() }}
          onLookup={() => { s.set({ modal: { kind: 'lookup', payload: sel.text } }); clearSel() }}
          onSendToNote={() => {
            const target = s.activeNoteId && s.notes.find((n) => n.id === s.activeNoteId)
            const a = makeAnns(sel.parts, 'highlight', s.color)
            const quote = `\n> ${sel.text}\n${a ? `\n((${a.id}))\n` : ''}`
            if (target) s.updateNote(target.id, { body: (target.body || '') + quote })
            else s.addNote({ docId, title: sel.text.slice(0, 50), body: quote })
            s.set({ notesOpen: true })
            s.toast('Quote sent to note')
          }}
        />
      )}

      {pop && <AnnPopover annId={pop.annId} x={pop.x} y={pop.y} onClose={() => setPop(null)} />}
    </div>
  )
}

/* ==================================================================== */
/* one page                                                             */
/* ==================================================================== */

interface PageProps {
  n: number
  pdf: PDFDoc
  scale: number
  rotation: number
  size: { w: number; h: number }
  active: boolean
  anns: Annotation[]
  activeAnnId: string | null
  searchRe: RegExp | null
  tool: string
  links: { rect: Rect; url?: string; page?: number }[]
  area: { x0: number; y0: number; x1: number; y1: number } | null
  onMeasured: (w: number, h: number) => void
  register: (n: number, el: HTMLDivElement | null) => void
  onAnnClick: (a: Annotation, e: React.MouseEvent) => void
  onPageClick: (e: React.MouseEvent) => void
  onArea: (e: React.MouseEvent, page: number) => void
  onInk: (e: React.PointerEvent, page: number) => void
  onLink: (l: { url?: string; page?: number }) => void
}

const PdfPage = React.memo(function PdfPage(p: PageProps) {
  const holder = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const inkCanvas = useRef<HTMLCanvasElement>(null)
  const [rendered, setRendered] = useState(false)

  useEffect(() => () => p.register(p.n, null), [])

  /* canvas + text layer */
  useEffect(() => {
    if (!p.active) return
    let cancelled = false
    let task: any
    let textLayer: any
    ;(async () => {
      const page = await p.pdf.getPage(p.n)
      if (cancelled) return
      const vp = page.getViewport({ scale: p.scale, rotation: p.rotation })
      const raw = page.getViewport({ scale: 1, rotation: 0 })
      p.onMeasured(Math.round(raw.width), Math.round(raw.height))
      const canvas = canvasRef.current
      if (!canvas) return
      const dpr = Math.min(2.5, window.devicePixelRatio || 1)
      canvas.width = Math.floor(vp.width * dpr)
      canvas.height = Math.floor(vp.height * dpr)
      canvas.style.width = `${Math.floor(vp.width)}px`
      canvas.style.height = `${Math.floor(vp.height)}px`
      const ctx = canvas.getContext('2d', { alpha: false })!
      ctx.save()
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.restore()
      task = (page as any).render({ canvasContext: ctx, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined })
      try { await task.promise } catch { return }
      if (cancelled) return
      setRendered(true)

      const tl = textRef.current
      if (tl) {
        tl.textContent = ''
        try {
          const src = await page.getTextContent()
          if (cancelled) return
          textLayer = new (pdfjs as any).TextLayer({ textContentSource: src, container: tl, viewport: vp })
          await textLayer.render()
          const end = document.createElement('div')
          end.className = 'endOfContent'
          tl.appendChild(end)
        } catch { /* text layer is optional */ }
      }
    })()
    return () => {
      cancelled = true
      try { task?.cancel() } catch { /* noop */ }
      try { textLayer?.cancel() } catch { /* noop */ }
    }
  }, [p.active, p.scale, p.rotation, p.n, p.pdf])

  /* search hit painting */
  useEffect(() => {
    const tl = textRef.current
    if (!tl || !rendered) return
    unpaint(tl, 'span.hit')
    if (!p.searchRe) return
    const re = new RegExp(p.searchRe.source, p.searchRe.flags.includes('g') ? p.searchRe.flags : p.searchRe.flags + 'g')
    const ranges = rangesForRegex(tl, re, 200)
    for (const r of ranges) { try { paintRange(r, 'hit') } catch { /* noop */ } }
  }, [p.searchRe, rendered, p.scale])

  /* keep the ink layer sized */
  useEffect(() => {
    const c = inkCanvas.current
    if (!c) return
    c.width = p.size.w
    c.height = p.size.h
  }, [p.size.w, p.size.h, p.tool])

  const setRef = (el: HTMLDivElement | null) => {
    holder.current = el
    p.register(p.n, el)
  }

  return (
    <div
      className={cx('pdf-page', !rendered && p.active && 'loading')}
      data-page={p.n}
      ref={setRef}
      onClick={p.onPageClick}
      style={{ width: p.size.w, height: p.size.h, ['--scale-factor' as any]: String(p.scale) }}
    >
      {p.active ? <canvas ref={canvasRef} /> : <div style={{ width: '100%', height: '100%' }} />}
      <div className="textLayer" ref={textRef} />

      <div className="annLayer">
        {p.anns.map((a) => <AnnShape key={a.id} a={a} rotation={p.rotation} active={a.id === p.activeAnnId} onClick={p.onAnnClick} />)}
      </div>

      {p.links.map((l, i) => (
        <div
          key={i}
          title={l.url || `Go to page ${l.page}`}
          onClick={() => p.onLink(l)}
          style={{
            position: 'absolute', zIndex: 5, cursor: 'pointer',
            left: `${l.rect.x * 100}%`, top: `${l.rect.y * 100}%`,
            width: `${l.rect.w * 100}%`, height: `${l.rect.h * 100}%`,
            borderBottom: '1px solid rgba(45,130,240,.35)',
          }}
        />
      ))}

      {p.tool === 'area' && <div className="area-select" onMouseDown={(e) => p.onArea(e, p.n)} />}
      {p.tool === 'ink' && <canvas className="ink-canvas" ref={inkCanvas} onPointerDown={(e) => p.onInk(e, p.n)} />}
      {p.area && (
        <div className="area-rect" style={{
          left: `${Math.min(p.area.x0, p.area.x1) * 100}%`,
          top: `${Math.min(p.area.y0, p.area.y1) * 100}%`,
          width: `${Math.abs(p.area.x1 - p.area.x0) * 100}%`,
          height: `${Math.abs(p.area.y1 - p.area.y0) * 100}%`,
        }} />
      )}
      <div className="page-num">{p.n}</div>
    </div>
  )
}, (a, b) =>
  a.n === b.n && a.scale === b.scale && a.rotation === b.rotation && a.active === b.active &&
  a.size.w === b.size.w && a.size.h === b.size.h && a.searchRe?.source === b.searchRe?.source &&
  a.tool === b.tool && a.activeAnnId === b.activeAnnId && a.anns === b.anns && a.links === b.links &&
  a.area === b.area && a.pdf === b.pdf,
)

function AnnShape({ a, rotation, active, onClick }: { a: Annotation; rotation: number; active: boolean; onClick: (a: Annotation, e: React.MouseEvent) => void }) {
  const hex = colorHex(a.color)
  if (a.type === 'ink' && a.ink?.length) {
    return (
      <svg className="inkPath" viewBox="0 0 1 1" preserveAspectRatio="none" style={{ width: '100%', height: '100%' }}>
        {a.ink.map((st, i) => {
          const pts: string[] = []
          for (let k = 0; k < st.pts.length; k += 2) {
            const r = rotateRect({ x: st.pts[k], y: st.pts[k + 1], w: 0, h: 0 }, rotation)
            pts.push(`${r.x},${r.y}`)
          }
          return (
            <polyline
              key={i} points={pts.join(' ')} fill="none"
              stroke={colorHex(st.color)} strokeWidth={(st.width || 2.5) / 800} strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              style={{ strokeWidth: st.width || 2.5, pointerEvents: 'stroke', cursor: 'pointer', filter: active ? 'drop-shadow(0 0 3px var(--accent))' : undefined }}
              onClick={(e) => onClick(a, e as any)}
            />
          )
        })}
      </svg>
    )
  }
  const cls = a.type === 'underline' ? 'underline' : a.type === 'strike' ? 'strike' : a.type === 'box' ? 'box' : ''
  return (
    <>
      {(a.anchor.rects || []).map((r0, i) => {
        const r = rotateRect(r0, rotation)
        const isBox = a.type === 'box'
        return (
          <div
            key={i}
            className={cx('ah', cls, active && 'sel')}
            title={a.note ? a.note.slice(0, 200) : a.text?.slice(0, 200)}
            onClick={(e) => { e.stopPropagation(); onClick(a, e) }}
            style={{
              left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`,
              background: a.type === 'highlight' ? hex : isBox ? `${hex}26` : undefined,
              color: hex,
              borderColor: hex,
              opacity: a.type === 'highlight' ? 0.42 : 1,
              mixBlendMode: a.type === 'highlight' ? 'multiply' : undefined,
            }}
          >
            {i === 0 && a.note ? <span className="flag">•</span> : null}
          </div>
        )
      })}
    </>
  )
}
