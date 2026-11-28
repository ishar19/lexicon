import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ListTree, Search } from 'lucide-react'
import { useApp, docById } from '../../lib/store'
import type { Outline } from '../../lib/types'
import { cx, squish } from '../../lib/util'
import { Empty } from '../common'
import { livePdfs, onLivePdf } from '../../lib/pdf'

export function OutlinePanel() {
  const s = useApp()
  const [q, setQ] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const outline = s.reader.outline
  const doc = docById(s, s.activeDocId)
  const isPdf = doc?.kind === 'pdf'

  const filtered = useMemo(() => {
    if (!q.trim()) return outline
    const needle = q.toLowerCase()
    const keep = (o: Outline): Outline | null => {
      const kids = (o.children || []).map(keep).filter(Boolean) as Outline[]
      if (o.title.toLowerCase().includes(needle) || kids.length) return { ...o, children: kids }
      return null
    }
    return outline.map(keep).filter(Boolean) as Outline[]
  }, [outline, q])

  const go = (o: Outline) => {
    if (isPdf) {
      if (o.page) s.jumpTo({ page: o.page })
      else s.toast('That entry has no destination', 'err')
    } else if (o.href != null) s.jumpTo({ href: o.href })
    else if (o.page != null) s.jumpTo({ section: o.page })
  }

  const render = (items: Outline[], depth = 0, path = '') =>
    items.map((o, i) => {
      const key = `${path}.${i}`
      const hasKids = !!o.children?.length
      const isOpen = !collapsed[key]
      const current = isPdf && o.page === s.reader.page
      return (
        <div key={key}>
          <div className={cx('tree-item', current && 'on')} style={{ paddingLeft: 8 + depth * 12 }} onClick={() => go(o)}>
            <span className="tree-caret" onClick={(e) => { e.stopPropagation(); if (hasKids) setCollapsed((c) => ({ ...c, [key]: isOpen })) }}>
              {hasKids ? (isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : null}
            </span>
            <span className="t-label" title={o.title}>{squish(o.title) || 'Untitled'}</span>
            {isPdf && o.page ? <span className="t-page">{o.page}</span> : null}
          </div>
          {hasKids && isOpen && render(o.children!, depth + 1, key)}
        </div>
      )
    })

  return (
    <>
      <div className="panel-tools">
        <Search size={13} className="faint" />
        <input placeholder="Filter contents" value={q} onChange={(e) => setQ(e.target.value)} style={{ height: 24 }} />
      </div>
      <div className="panel-body">
        {filtered.length ? render(filtered) : (
          <Empty icon={<ListTree size={22} />} title="No table of contents"
            hint={s.reader.loading ? 'Still loading the document…' : 'This document has no embedded outline. Use Pages or Search to navigate.'} />
        )}
      </div>
    </>
  )
}

/* ==================================================================== */

export function ThumbsPanel() {
  const s = useApp()
  const doc = docById(s, s.activeDocId)
  const [, force] = useState(0)
  useEffect(() => onLivePdf(() => force((n) => n + 1)), [])
  const pdf = s.activeDocId ? livePdfs.get(s.activeDocId) : null

  if (doc?.kind !== 'pdf') {
    const count = s.reader.pageCount || 0
    return (
      <div className="panel-body">
        {Array.from({ length: count }, (_, i) => i).map((i) => (
          <div key={i} className={cx('row', s.reader.page - 1 === i && 'on')} onClick={() => s.jumpTo({ section: i })}>
            <div className="r-main">
              <div className="r-title">{s.reader.outline.find((o) => o.page === i)?.title || `Section ${i + 1}`}</div>
              <div className="r-sub">§ {i + 1}</div>
            </div>
          </div>
        ))}
        {!count && <Empty title="No sections" />}
      </div>
    )
  }

  const n = s.reader.pageCount || doc?.pageCount || 0
  return (
    <div className="panel-body" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, padding: 8 }}>
      {Array.from({ length: n }, (_, i) => i + 1).map((p) => (
        <Thumb key={p} pdf={pdf} page={p} current={p === s.reader.page} onClick={() => s.jumpTo({ page: p })} />
      ))}
      {!n && <Empty title="No pages yet" />}
    </div>
  )
}

function Thumb({ pdf, page, current, onClick }: { pdf: any; page: number; current: boolean; onClick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!pdf || done) return
    let cancelled = false
    const io = new IntersectionObserver(async (entries) => {
      if (!entries[0].isIntersecting || cancelled) return
      io.disconnect()
      try {
        const pg = await pdf.getPage(page)
        const vp0 = pg.getViewport({ scale: 1 })
        const scale = 150 / vp0.width
        const vp = pg.getViewport({ scale })
        const c = ref.current
        if (!c || cancelled) return
        c.width = Math.ceil(vp.width)
        c.height = Math.ceil(vp.height)
        const ctx = c.getContext('2d')!
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, c.width, c.height)
        await pg.render({ canvasContext: ctx, viewport: vp }).promise
        if (!cancelled) setDone(true)
      } catch { /* ignore */ }
    }, { rootMargin: '300px' })
    if (wrap.current) io.observe(wrap.current)
    return () => { cancelled = true; io.disconnect() }
  }, [pdf, page, done])

  return (
    <div ref={wrap} onClick={onClick} style={{ cursor: 'pointer', textAlign: 'center' }}>
      <div style={{
        border: current ? '2px solid var(--accent)' : '1px solid var(--border)',
        borderRadius: 3, overflow: 'hidden', background: '#fff', aspectRatio: '3/4', display: 'grid', placeItems: 'center',
      }}>
        <canvas ref={ref} style={{ width: '100%', display: 'block' }} />
      </div>
      <div className="tabular" style={{ fontSize: 10, color: current ? 'var(--accent)' : 'var(--text-faint)', marginTop: 2 }}>{page}</div>
    </div>
  )
}
