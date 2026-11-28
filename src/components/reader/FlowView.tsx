import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { loadDocFile } from '../../lib/docfile'
import { loadFlowDoc, type FlowDoc } from '../../lib/flow'
import {
  anchorFromRange, buildTextIndex, paintRange, rangeFromAnchor, rangeForOffsets, rangesForRegex, unpaint,
} from '../../lib/anchors'
import { useApp, annsForDoc, docById } from '../../lib/store'
import type { Annotation } from '../../lib/types'
import { colorHex } from '../../lib/types'
import { buildMatcher } from '../../lib/search'
import { clamp, cx, offsetWithin, scrollTo, scrollToSettling, squish, throttle } from '../../lib/util'
import { sentences, speaker } from '../../lib/tts'
import { SelectionToolbar } from '../SelectionToolbar'
import { AnnPopover } from '../AnnPopover'
import { ReaderError } from './ReaderError'

interface Props { docId: string; compact?: boolean }

function splitBySection(range: Range): { section: number; el: Element; range: Range }[] {
  const anchorEl = (range.commonAncestorContainer.nodeType === 1
    ? (range.commonAncestorContainer as Element)
    : range.commonAncestorContainer.parentElement) as Element | null
  const own = anchorEl?.closest('[data-section]')
  if (own) return [{ section: Number((own as HTMLElement).dataset.section), el: own, range }]
  const out: { section: number; el: Element; range: Range }[] = []
  const secs = Array.from((anchorEl || document).querySelectorAll('[data-section]'))
  for (const el of secs) {
    if (!range.intersectsNode(el)) continue
    const r = range.cloneRange()
    try {
      if (!el.contains(range.startContainer)) r.setStart(el, 0)
      if (!el.contains(range.endContainer)) r.setEnd(el, el.childNodes.length)
    } catch { continue }
    if (!r.collapsed && squish(r.toString())) out.push({ section: Number((el as HTMLElement).dataset.section), el, range: r })
  }
  return out
}

export function FlowView({ docId, compact }: Props) {
  const s = useApp()
  const doc = docById(s, docId)
  const anns = useMemo(() => annsForDoc(s, docId), [s.anns, docId])
  const [fd, setFd] = useState<FlowDoc | null>(null)
  const [err, setErr] = useState<string>()
  const [section, setSection] = useState(0)
  const [sel, setSel] = useState<{ x: number; y: number; bottom?: number; text: string; parts: { section: number; anchor: any }[] } | null>(null)
  const [pop, setPop] = useState<{ annId: string; x: number; y: number } | null>(null)
  const [ttsAt, setTtsAt] = useState<{ section: number; start: number; end: number } | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const urlsRef = useRef<string[]>([])
  const settleRef = useRef<null | (() => void)>(null)
  const paged = s.settings.scrollMode === 'page'

  const searchRe = useMemo(
    () => (s.reader.searchQuery ? buildMatcher(s.reader.searchQuery, s.reader.searchOpts) : null),
    [s.reader.searchQuery, s.reader.searchOpts],
  )

  /* ------------------------------ load ------------------------------ */
  useEffect(() => {
    let dead = false
    setFd(null); setErr(undefined); setSection(0)
    s.setReader({ loading: true, error: undefined, outline: [], page: 1 })
    ;(async () => {
      if (!doc) throw new Error('That document is not in the library any more.')
      const blob = await loadDocFile(doc)
      const kind = doc?.kind || 'txt'
      const parsed = await loadFlowDoc(kind as any, blob)
      if (dead) { parsed.urls.forEach((u) => URL.revokeObjectURL(u)); return }
      urlsRef.current = parsed.urls
      setFd(parsed)
      s.setReader({
        loading: false, outline: parsed.toc, pageCount: parsed.sections.length,
        sectionCount: parsed.sections.length,
      })
      if (doc && doc.pageCount !== parsed.sections.length) s.updateDoc(docId, { pageCount: parsed.sections.length })

      // rebuild the search index if it predates the current extraction
      void (async () => {
        const [{ getText, putText }, { flowText }, { TEXT_INDEX_VERSION }] = await Promise.all([
          import('../../lib/db'), import('../../lib/flow'), import('../../lib/types'),
        ])
        const existing = await getText(docId).catch(() => undefined)
        if (existing?.v === TEXT_INDEX_VERSION) return
        await putText({
          docId,
          pages: flowText(parsed),
          labels: parsed.sections.map((x, i) => x.title || `Section ${i + 1}`),
          v: TEXT_INDEX_VERSION,
        })
      })()
      // restore the saved position, unless the reader has already been sent
      // somewhere else (clicking a search hit right after opening, say)
      try {
        const loc = JSON.parse(doc?.location || 'null')
        if (loc && typeof loc.sec === 'number') {
          const jumpAtLoad = useApp.getState().jump?.nonce ?? 0
          setSection(loc.sec)
          setTimeout(() => {
            if ((useApp.getState().jump?.nonce ?? 0) !== jumpAtLoad) return
            const root = scrollRef.current
            const el = contentRef.current?.querySelector(`[data-section="${loc.sec}"]`) as HTMLElement | null
            if (root && el) scrollTo(root, offsetWithin(el, root) + (loc.frac || 0) * el.offsetHeight - 20, false)
          }, 130)
        }
      } catch { /* no saved position */ }
    })().catch((e: any) => {
      if (dead) return
      setErr(e?.message || String(e))
      s.setReader({ loading: false, error: e?.message })
    })
    return () => {
      dead = true
      settleRef.current?.()
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u))
      urlsRef.current = []
      speaker.stop()
    }
  }, [docId])

  /* --------------------------- painting ----------------------------- */
  const repaint = useCallback(() => {
    const root = contentRef.current
    if (!root || !fd) return
    unpaint(root, 'span.lex-hl')
    unpaint(root, 'span.searchhit')
    unpaint(root, 'span.ttsline')

    const secEls = new Map<number, Element>()
    root.querySelectorAll('[data-section]').forEach((el) => secEls.set(Number((el as HTMLElement).dataset.section), el))

    for (const a of anns) {
      if (a.type === 'bookmark') continue
      let el = secEls.get(a.anchor.page ?? 0)
      let r = el ? rangeFromAnchor(el, a.anchor) : null
      // the document may have been re-parsed into a different number of
      // sections: fall back to finding the quote anywhere in the book
      if (!r && a.anchor.quote && a.anchor.quote.length > 12) {
        for (const [, other] of secEls) {
          if (other === el) continue
          const found = rangeFromAnchor(other, { ...a.anchor, offset: undefined, endOffset: undefined })
          if (found) { r = found; el = other; break }
        }
      }
      if (!r) continue
      let made: HTMLElement[] = []
      try { made = paintRange(r, cx('lex-hl', a.type !== 'highlight' && a.type), { annId: a.id }) } catch { continue }
      for (const m of made) {
        const hex = colorHex(a.color)
        if (a.type === 'highlight') { m.style.background = hex; m.style.opacity = '1'; m.style.backgroundColor = hex + '80' }
        else if (a.type === 'underline') m.style.borderBottomColor = hex
        else if (a.type === 'strike') { m.style.textDecorationColor = hex; m.style.color = 'inherit' }
        else m.style.background = hex + '55'
        if (a.note) m.dataset.hasnote = '1'
        if (a.id === s.activeAnnId) m.classList.add('sel')
        m.title = a.note ? a.note.slice(0, 240) : ''
      }
    }

    if (searchRe) {
      const re = new RegExp(searchRe.source, searchRe.flags.includes('g') ? searchRe.flags : searchRe.flags + 'g')
      for (const el of secEls.values()) {
        for (const r of rangesForRegex(el, re, 300)) {
          try { paintRange(r, 'searchhit') } catch { /* noop */ }
        }
      }
    }

    if (ttsAt) {
      const el = secEls.get(ttsAt.section)
      if (el) {
        const r = rangeForOffsets(el, ttsAt.start, ttsAt.end)
        if (r) { try { paintRange(r, 'ttsline') } catch { /* noop */ } }
      }
    }
  }, [anns, fd, searchRe, s.activeAnnId, ttsAt])

  useEffect(() => {
    const t = setTimeout(repaint, 16)
    return () => clearTimeout(t)
  }, [repaint, section, paged])

  /* ------------------------ position tracking ----------------------- */
  const save = useMemo(() => throttle((sec: number, frac: number, progress: number) => {
    useApp.getState().updateDoc(docId, { location: JSON.stringify({ sec, frac }), progress })
  }, 1500), [docId])

  const onScroll = useMemo(() => throttle(() => {
    const root = scrollRef.current
    const content = contentRef.current
    if (!root || !content || !fd) return
    const mid = root.scrollTop + root.clientHeight * 0.35
    let cur = 0
    let frac = 0
    const els = Array.from(content.querySelectorAll('[data-section]')) as HTMLElement[]
    for (const el of els) {
      const top = offsetWithin(el, root)
      if (top <= mid) {
        cur = Number(el.dataset.section)
        frac = clamp((mid - top) / Math.max(1, el.offsetHeight), 0, 1)
      }
    }
    const total = root.scrollHeight - root.clientHeight
    const overall = paged
      ? (cur + frac) / Math.max(1, fd.sections.length)
      : total > 0 ? root.scrollTop / total : 0
    if (cur !== useApp.getState().reader.page - 1) {
      s.setReader({ page: cur + 1, section: cur, progress: overall, label: fd.sections[cur]?.title ? `§ ${cur + 1}` : `§ ${cur + 1}` })
    } else s.setReader({ progress: overall })
    setSection(cur)
    save(cur, frac, overall)
  }, 220), [fd, paged, save])

  /* ------------------------------ jumps ----------------------------- */
  useEffect(() => {
    const j = s.jump
    if (!j || !fd) return
    const root = scrollRef.current
    const content = contentRef.current
    if (!root || !content) return

    const goto = (sec: number, hash?: string, frac?: number, annId?: string) => {
      // the target is recomputed a few times: a document that has just opened
      // is still settling, and its offsets move under us
      const target = () => {
        const secEl = content.querySelector(`[data-section="${sec}"]`) as HTMLElement | null
        if (!secEl) return null
        const secTop = offsetWithin(secEl, root)
        if (annId) {
          const el = content.querySelector(`[data-ann-id="${annId}"]`) as HTMLElement | null
          if (el) return Math.max(0, offsetWithin(el, root) - root.clientHeight * 0.3)
        }
        if (hash) {
          const el = secEl.querySelector(`#${CSS.escape(hash)}`) as HTMLElement | null
          if (el) return Math.max(0, offsetWithin(el, root) - 24)
        }
        if (frac != null) return Math.max(0, secTop + frac * secEl.offsetHeight - 60)
        return Math.max(0, secTop - 16)
      }
      const run = () => { settleRef.current?.(); settleRef.current = scrollToSettling(root, target, s.settings.smoothScroll) }
      if (paged && sec !== section) { setSection(sec); setTimeout(run, 60) }
      else run()
    }

    if (j.annId) {
      const a = s.anns.find((x) => x.id === j.annId)
      if (a) { s.set({ activeAnnId: a.id }); setTimeout(() => goto(a.anchor.page ?? 0, undefined, undefined, a.id), 20); return }
    }
    if (j.anchor) { goto(j.anchor.page ?? 0, undefined, undefined, undefined); return }
    if (j.href) {
      const [sec, hash] = String(j.href).split('#')
      goto(Number(sec) || 0, hash)
      return
    }
    if (j.section != null) { goto(j.section); return }
    if (j.page != null) { goto(clamp(j.page - 1, 0, fd.sections.length - 1)); return }
    if (j.progress != null) {
      const sec = clamp(Math.floor(j.progress * fd.sections.length), 0, fd.sections.length - 1)
      goto(sec)
    }
  }, [s.jump?.nonce, fd])

  /* --------------------------- selection ---------------------------- */
  const clearSel = () => { setSel(null); window.getSelection()?.removeAllRanges() }

  const makeAnns = (parts: { section: number; anchor: any }[], type: 'highlight' | 'underline' | 'strike', color: string, note = '') => {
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
    if (!contentRef.current?.contains(range.commonAncestorContainer)) return null
    const total = fd?.sections.length || 1
    const parts = splitBySection(range)
      .map((p) => {
        const idx = buildTextIndex(p.el)
        const anchor = anchorFromRange({ section: p.section, sectionEl: p.el, range: p.range })
        if (anchor) {
          anchor.progress = (p.section + (anchor.offset || 0) / Math.max(1, idx.text.length)) / total
          anchor.label = fd?.sections[p.section]?.title ? fd.sections[p.section].title!.slice(0, 40) : `§ ${p.section + 1}`
        }
        return { section: p.section, anchor }
      })
      .filter((p) => p.anchor) as { section: number; anchor: any }[]
    if (!parts.length) return null
    return { parts, text: squish(range.toString()), rect: range.getBoundingClientRect() }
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
      const total = fd?.sections.length || 1
      s.addAnn({
        docId, type: 'bookmark', color: s.color,
        anchor: {
          kind: 'dom', page: section, progress: section / total,
          label: fd?.sections[section]?.title?.slice(0, 40) || `§ ${section + 1}`,
        },
        text: '', note: '', tags: [],
      })
      s.toast('Bookmarked this section')
    }
    const onCite = async () => {
      const got = partsFromSelection()
      if (!got || !doc) { s.toast('Select some text first', 'err'); return }
      const { inText } = await import('../../lib/citations')
      navigator.clipboard?.writeText(`"${got.text}" ${inText(doc, s.settings.citationStyle, got.parts[0].anchor.label)}`)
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
  }, [docId, fd, section, s.color, doc, s.settings.citationStyle])

  const onMouseUp = () => {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || !selection.rangeCount) { setSel(null); return }
    const range = selection.getRangeAt(0)
    if (!squish(range.toString())) { setSel(null); return }
    if (!contentRef.current?.contains(range.commonAncestorContainer)) return
    const total = fd?.sections.length || 1
    const parts = splitBySection(range)
      .map((p) => {
        const idx = buildTextIndex(p.el)
        const anchor = anchorFromRange({ section: p.section, sectionEl: p.el, range: p.range })
        if (anchor) {
          anchor.progress = (p.section + (anchor.offset || 0) / Math.max(1, idx.text.length)) / total
          anchor.label = fd?.sections[p.section]?.title
            ? `${fd.sections[p.section].title!.slice(0, 40)}`
            : `§ ${p.section + 1}`
        }
        return { section: p.section, anchor }
      })
      .filter((p) => p.anchor) as { section: number; anchor: any }[]
    if (!parts.length) { setSel(null); return }
    const text = squish(range.toString())
    if (s.tool === 'highlight' || s.tool === 'underline' || s.tool === 'strike') { makeAnns(parts, s.tool, s.color); return }
    const r = range.getBoundingClientRect()
    setSel({ x: r.left + r.width / 2, y: r.top, bottom: r.bottom, text, parts })
  }

  /* ---------------------------- clicks ------------------------------ */
  const onClick = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement
    const hl = t.closest('[data-ann-id]') as HTMLElement | null
    if (hl) {
      const id = hl.dataset.annId!
      const a = s.anns.find((x) => x.id === id)
      if (!a) return
      if (s.tool === 'erase') { s.deleteAnn(id); return }
      if (s.linkSource) {
        s.addLink(s.linkSource, { type: 'annotation', id, docId }, 'relates to')
        s.toast('Cross-reference created')
        return
      }
      s.set({ activeAnnId: id })
      setPop({ annId: id, x: e.clientX, y: e.clientY })
      return
    }
    const internal = t.closest('[data-lex-href]') as HTMLElement | null
    if (internal) {
      e.preventDefault()
      s.jumpTo({ href: internal.dataset.lexHref })
    }
  }

  /* ------------------------------ tts -------------------------------- */
  useEffect(() => {
    const from = s.reader.speakFrom
    if (!from || !fd) return
    s.setReader({ speakFrom: undefined })
    const content = contentRef.current
    const el = content?.querySelector(`[data-section="${section}"]`)
    if (!el) return
    const idx = buildTextIndex(el)
    const at = Math.max(0, idx.text.indexOf(from.slice(0, 40)))
    const rest = idx.text.slice(at)
    const list = sentences(rest)
    let cursor = at
    const offsets = list.map((sent) => {
      const start = idx.text.indexOf(sent, cursor)
      const s0 = start === -1 ? cursor : start
      cursor = s0 + sent.length
      return { start: s0, end: s0 + sent.length }
    })
    speaker.speak(list, {
      rate: s.settings.ttsRate,
      voice: s.settings.ttsVoice,
      onSentence: (i) => {
        setTtsAt({ section, start: offsets[i].start, end: offsets[i].end })
        const node = contentRef.current?.querySelector('span.ttsline')
        node?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      },
      onDone: () => setTtsAt(null),
    })
  }, [s.reader.speakFrom, fd, section])

  /* ------------------------------ render ---------------------------- */
  if (err) return <ReaderError docId={docId} message={err} />

  const st = s.settings
  // a comic is a stack of page images: it wants the width, not a text measure
  const isComic = doc?.kind === 'comic'
  const visibleSections = fd ? (paged ? [section] : fd.sections.map((_, i) => i)) : []

  return (
    <div className="reader">
      <div className="reader-scroll" ref={scrollRef} onScroll={onScroll} onMouseUp={onMouseUp} onClick={onClick}>
        {!fd && (
          <div style={{ display: 'grid', placeItems: 'center', height: 220 }}>
            <div style={{ textAlign: 'center' }}>
              <Loader2 className="spin" size={22} style={{ opacity: 0.6 }} />
              <div className="faint" style={{ marginTop: 8 }}>Preparing document…</div>
            </div>
          </div>
        )}
        {fd && (
          <div className="flow-wrap">
            <div
              className={cx('flow', st.invertFlow && 'inverted', isComic && 'comic')}
              style={{
                width: `min(${isComic ? 1080 : st.measure + 120}px, calc(100% - 32px))`,
                fontSize: st.fontSize,
                lineHeight: st.lineHeight,
                fontFamily: st.flowFont === 'sans' ? 'var(--font-ui)' : 'var(--font-serif)',
              }}
            >
              <div className="flow-content" ref={contentRef}>
                {visibleSections.map((i) => (
                  <section
                    key={`${docId}-${i}`}
                    data-section={i}
                    dangerouslySetInnerHTML={{ __html: fd.sections[i].html || '<p class="faint">(empty section)</p>' }}
                  />
                ))}
              </div>
              {paged && (
                <div className="hrow" style={{ justifyContent: 'space-between', marginTop: 32, paddingTop: 14, borderTop: '1px solid rgba(0,0,0,.12)' }}>
                  <button className="btn outline" disabled={section === 0}
                    onClick={() => { setSection((n) => Math.max(0, n - 1)); scrollRef.current && scrollTo(scrollRef.current, 0, false) }}>
                    <ChevronLeft size={14} /> Previous
                  </button>
                  <span className="faint">{section + 1} / {fd.sections.length}</span>
                  <button className="btn outline" disabled={section >= fd.sections.length - 1}
                    onClick={() => { setSection((n) => Math.min(fd.sections.length - 1, n + 1)); scrollRef.current && scrollTo(scrollRef.current, 0, false) }}>
                    Next <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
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
            if (!doc) return
            import('../../lib/citations').then(({ inText }) => {
              navigator.clipboard?.writeText(`"${sel.text}" ${inText(doc, s.settings.citationStyle, sel.parts[0].anchor.label)}`)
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
