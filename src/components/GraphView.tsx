import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Highlighter, StickyNote, FileText, X, RefreshCw } from 'lucide-react'
import { useApp, docById } from '../lib/store'
import { colorHex } from '../lib/types'
import { cx, squish, truncate } from '../lib/util'
import { Toggle } from './common'

interface GNode {
  id: string
  kind: 'doc' | 'ann' | 'note'
  label: string
  color?: string
  x: number
  y: number
  vx: number
  vy: number
  r: number
}
interface GEdge { a: string; b: string; kind: string; strong?: boolean }

/**
 * A tiny force-directed map of the library: documents, the passages you marked
 * inside them, your notes, and every cross-reference between them.
 */
export function GraphView() {
  const s = useApp()
  const [showAnns, setShowAnns] = useState(true)
  const [showNotes, setShowNotes] = useState(true)
  const [showContainment, setShowContainment] = useState(true)
  const [onlyLinked, setOnlyLinked] = useState(false)
  const [hover, setHover] = useState<string | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const [fitNonce, setFitNonce] = useState(0)
  const svgRef = useRef<SVGSVGElement>(null)
  const nodesRef = useRef<GNode[]>([])
  const edgesRef = useRef<GEdge[]>([])
  const [, tick] = useState(0)
  const dragRef = useRef<{ id: string | null; panning: boolean; sx: number; sy: number; ox: number; oy: number }>({ id: null, panning: false, sx: 0, sy: 0, ox: 0, oy: 0 })

  const model = useMemo(() => {
    const linkedIds = new Set<string>()
    for (const l of s.links) { linkedIds.add(l.from.id); linkedIds.add(l.to.id) }
    const nodes: GNode[] = []
    const edges: GEdge[] = []
    const W = 900, H = 620
    const rnd = (i: number, salt = 1) => ((Math.sin(i * 12.9898 * salt) * 43758.5453) % 1 + 1) % 1

    s.docs.forEach((d, i) => {
      if (onlyLinked && !linkedIds.has(d.id) && !s.anns.some((a) => a.docId === d.id && linkedIds.has(a.id))) return
      nodes.push({ id: d.id, kind: 'doc', label: truncate(d.title, 40), x: W / 2 + (rnd(i) - 0.5) * 500, y: H / 2 + (rnd(i, 3) - 0.5) * 400, vx: 0, vy: 0, r: 11 })
    })
    if (showAnns) {
      s.anns.forEach((a, i) => {
        if (onlyLinked && !linkedIds.has(a.id)) return
        if (!nodes.some((n) => n.id === a.docId)) return
        nodes.push({
          id: a.id, kind: 'ann', color: a.color,
          label: truncate(squish(a.text || a.note || 'area'), 34),
          x: W / 2 + (rnd(i, 7) - 0.5) * 600, y: H / 2 + (rnd(i, 11) - 0.5) * 460, vx: 0, vy: 0, r: 5,
        })
        if (showContainment) edges.push({ a: a.docId, b: a.id, kind: 'in' })
      })
    }
    if (showNotes) {
      s.notes.forEach((n, i) => {
        if (onlyLinked && !linkedIds.has(n.id)) return
        nodes.push({
          id: n.id, kind: 'note', label: truncate(n.title || 'note', 34),
          x: W / 2 + (rnd(i, 5) - 0.5) * 560, y: H / 2 + (rnd(i, 13) - 0.5) * 420, vx: 0, vy: 0, r: 7,
        })
        if (showContainment && n.docId && nodes.some((x) => x.id === n.docId)) edges.push({ a: n.docId, b: n.id, kind: 'in' })
      })
    }
    const ids = new Set(nodes.map((n) => n.id))
    for (const l of s.links) {
      if (ids.has(l.from.id) && ids.has(l.to.id)) edges.push({ a: l.from.id, b: l.to.id, kind: l.kind, strong: true })
    }
    return { nodes, edges }
  }, [s.docs, s.anns, s.notes, s.links, showAnns, showNotes, showContainment, onlyLinked])

  /* measure the canvas so the layout is centred in whatever room it gets */
  const wrapRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 900, h: 620 })
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      if (r.width > 40 && r.height > 40) setSize({ w: r.width, h: r.height })
    })
    ro.observe(el)
    const r = el.getBoundingClientRect()
    if (r.width > 40) setSize({ w: r.width, h: r.height })
    return () => ro.disconnect()
  }, [])

  /**
   * The layout is solved in one synchronous pass rather than animated frame by
   * frame: an animation loop competes with React re-renders (any store change
   * cancelled the pending frame, so the graph could come up empty), and the
   * settled positions are what matters.
   */
  const layout = useMemo(() => {
    const nodes: GNode[] = model.nodes.map((n) => ({ ...n }))
    const edges = model.edges
    const cx0 = size.w / 2, cy0 = size.h / 2
    const spread = Math.min(size.w, size.h)
    // seed on a ring so the first iterations have something to push apart
    nodes.forEach((n, i) => {
      const a = (i / Math.max(1, nodes.length)) * Math.PI * 2
      n.x = cx0 + Math.cos(a) * spread * 0.32 * (0.55 + ((i * 37) % 100) / 220)
      n.y = cy0 + Math.sin(a) * spread * 0.32 * (0.55 + ((i * 53) % 100) / 220)
      n.vx = 0; n.vy = 0
    })
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const pairs = edges.map((e) => [byId.get(e.a), byId.get(e.b), e] as const).filter(([a, b]) => a && b)

    for (let iter = 0; iter < 420; iter++) {
      const cool = 1 - iter / 520
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i]
        a.vx += (cx0 - a.x) * 0.004
        a.vy += (cy0 - a.y) * 0.004
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j]
          let dx = b.x - a.x, dy = b.y - a.y
          let d2 = dx * dx + dy * dy
          if (d2 < 1) { d2 = 1; dx = ((i * 7 + j) % 9) - 4; dy = ((i + j * 5) % 9) - 4 }
          if (d2 > 160000) continue
          const f = 2200 / d2
          const d = Math.sqrt(d2)
          const fx = (dx / d) * f, fy = (dy / d) * f
          a.vx -= fx; a.vy -= fy
          b.vx += fx; b.vy += fy
        }
      }
      for (const [a, b, e] of pairs) {
        const dx = b!.x - a!.x, dy = b!.y - a!.y
        const d = Math.max(1, Math.hypot(dx, dy))
        const target = e.strong ? 150 : 78
        const f = (d - target) * (e.strong ? 0.008 : 0.016)
        const fx = (dx / d) * f, fy = (dy / d) * f
        a!.vx += fx; a!.vy += fy
        b!.vx -= fx; b!.vy -= fy
      }
      for (const n of nodes) {
        n.vx *= 0.82; n.vy *= 0.82
        n.x += Math.max(-14, Math.min(14, n.vx)) * cool
        n.y += Math.max(-14, Math.min(14, n.vy)) * cool
      }
    }
    return { nodes, edges }
  }, [model, size.w, size.h])

  useEffect(() => {
    nodesRef.current = layout.nodes
    edgesRef.current = layout.edges
    // fit the settled graph to the canvas so it never sits in a tiny clump
    const ns = layout.nodes
    if (ns.length > 1 && size.w > 100) {
      const pad = 90
      const x1 = Math.min(...ns.map((n) => n.x)), x2 = Math.max(...ns.map((n) => n.x))
      const y1 = Math.min(...ns.map((n) => n.y)), y2 = Math.max(...ns.map((n) => n.y))
      const k = Math.max(0.45, Math.min(1.8, Math.min((size.w - pad * 2) / Math.max(60, x2 - x1), (size.h - pad * 2) / Math.max(60, y2 - y1))))
      setView({
        k,
        x: size.w / 2 - ((x1 + x2) / 2) * k,
        y: size.h / 2 - ((y1 + y2) / 2) * k,
      })
    }
    tick((t) => t + 1)
  }, [layout, size.w, size.h, fitNonce])

  const nodes = nodesRef.current.length ? nodesRef.current : layout.nodes
  const edges = edgesRef.current.length ? edgesRef.current : layout.edges
  const neighbours = useMemo(() => {
    const focus = hover || sel
    if (!focus) return null
    const set = new Set<string>([focus])
    for (const e of edges) {
      if (e.a === focus) set.add(e.b)
      if (e.b === focus) set.add(e.a)
    }
    return set
  }, [hover, sel, edges])

  const onPointerDown = (e: React.PointerEvent, id?: string) => {
    const pt = svgRef.current!.getBoundingClientRect()
    if (id) {
      const n = nodes.find((x) => x.id === id)
      if (n) { dragRef.current = { id, panning: false, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y } }
    } else {
      dragRef.current = { id: null, panning: true, sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y }
    }
    const move = (ev: PointerEvent) => {
      const d = dragRef.current
      if (d.id) {
        const n = nodes.find((x) => x.id === d.id)
        if (n) { n.x = d.ox + (ev.clientX - d.sx) / view.k; n.y = d.oy + (ev.clientY - d.sy) / view.k; tick((t) => t + 1) }
      } else if (d.panning) {
        setView((v) => ({ ...v, x: d.ox + (ev.clientX - d.sx), y: d.oy + (ev.clientY - d.sy) }))
      }
    }
    const up = () => {
      const d = dragRef.current
      dragRef.current = { id: null, panning: false, sx: 0, sy: 0, ox: 0, oy: 0 }
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    void pt
  }

  const open = (n: GNode) => {
    if (n.kind === 'doc') { s.openDoc(n.id); return }
    if (n.kind === 'note') { s.set({ activeNoteId: n.id, notesOpen: true, view: 'reader' }); const note = s.notes.find((x) => x.id === n.id); if (note?.docId) s.openDoc(note.docId); return }
    const a = s.anns.find((x) => x.id === n.id)
    if (a) { s.openDoc(a.docId); setTimeout(() => s.jumpTo({ annId: a.id, anchor: a.anchor, page: a.anchor.page }), 450) }
  }

  const selNode = nodes.find((n) => n.id === sel)

  return (
    <div className="graph-wrap" ref={wrapRef}>
      <div className="panel-tools graph-bar" style={{ background: 'var(--panel)', borderBottom: '1px solid var(--border)', gap: 14 }}>
        <Toggle on={showAnns} onChange={setShowAnns} label="Highlights" />
        <Toggle on={showNotes} onChange={setShowNotes} label="Notes" />
        <Toggle on={showContainment} onChange={setShowContainment} label="Membership" />
        <Toggle on={onlyLinked} onChange={setOnlyLinked} label="Linked only" />
        <div className="spacer" />
        <span className="faint tabular nowrap">
          {nodes.length} node{nodes.length === 1 ? '' : 's'} · {edges.filter((e) => e.strong).length} reference{edges.filter((e) => e.strong).length === 1 ? '' : 's'}
        </span>
        <button className="btn sm outline" title="Re-fit the map"
          onClick={() => { setFitNonce((n) => n + 1); setSel(null) }}><RefreshCw size={12} /> Fit</button>
        <button className="btn sm outline" title="Back to reading" onClick={() => s.set({ view: s.activeDocId ? 'reader' : 'library' })}><X size={12} /> Close</button>
      </div>
      <svg ref={svgRef} onPointerDown={(e) => onPointerDown(e)}
        onWheel={(e) => { e.preventDefault(); setView((v) => ({ ...v, k: Math.max(0.25, Math.min(3, v.k * (e.deltaY > 0 ? 0.92 : 1.08))) })) }}>
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {edges.map((e, i) => {
            const a = nodes.find((n) => n.id === e.a)
            const b = nodes.find((n) => n.id === e.b)
            if (!a || !b) return null
            const hot = neighbours ? neighbours.has(e.a) && neighbours.has(e.b) : false
            return (
              <g key={i}>
                <line className={cx('glink', hot && 'hot')} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                  strokeDasharray={e.strong ? undefined : '3 4'} opacity={neighbours && !hot ? 0.12 : e.strong ? 0.75 : 0.3} />
                {e.strong && hot && (
                  <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 3} fontSize={8} fill="var(--accent)" textAnchor="middle">{e.kind}</text>
                )}
              </g>
            )
          })}
          {nodes.map((n) => {
            const hot = neighbours ? neighbours.has(n.id) : false
            const fill = n.kind === 'doc' ? 'var(--accent)' : n.kind === 'note' ? 'var(--text-dim)' : colorHex(n.color || 'yellow')
            return (
              <g key={n.id} className={cx('gnode', hot && 'hot')} transform={`translate(${n.x},${n.y})`}
                opacity={neighbours && !hot ? 0.2 : 1}
                onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, n.id) }}
                onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)}
                onClick={() => setSel(n.id)} onDoubleClick={() => open(n)}>
                <circle r={n.r} fill={fill} stroke="var(--bg)" strokeWidth={1.5} />
                {(n.kind === 'doc' || hot || n.r > 6) && (
                  <text y={n.r + 9} textAnchor="middle">{n.label}</text>
                )}
              </g>
            )
          })}
        </g>
      </svg>

      <div className="graph-legend">
        <div><i style={{ background: 'var(--accent)' }} />Document</div>
        <div><i style={{ background: 'var(--hl-yellow)' }} />Highlight</div>
        <div><i style={{ background: 'var(--text-dim)' }} />Note</div>
        <div className="faint" style={{ marginTop: 3 }}>drag to move · double-click to open</div>
      </div>

      {selNode && (
        <div style={{
          position: 'absolute', top: 52, right: 12, width: 250, background: 'var(--panel)',
          border: '1px solid var(--border)', borderRadius: 'var(--r)', padding: 10, boxShadow: 'var(--shadow-2)',
        }}>
          <div className="hrow" style={{ marginBottom: 6 }}>
            {selNode.kind === 'doc' ? <FileText size={13} /> : selNode.kind === 'note' ? <StickyNote size={13} /> : <Highlighter size={13} />}
            <b style={{ fontSize: 12 }}>{selNode.kind === 'doc' ? 'Document' : selNode.kind === 'note' ? 'Note' : 'Highlight'}</b>
            <div className="spacer" />
            <button className="btn sm icon" title="Close" onClick={() => setSel(null)}><X size={12} /></button>
          </div>
          <div style={{ fontSize: 12, fontFamily: selNode.kind === 'ann' ? 'var(--font-serif)' : undefined, marginBottom: 8 }}>{selNode.label}</div>
          <button className="btn sm primary" style={{ width: '100%' }} onClick={() => open(selNode)}>Open</button>
        </div>
      )}
    </div>
  )
}
