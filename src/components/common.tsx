import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X, Check, Plus } from 'lucide-react'
import { PALETTE, colorHex } from '../lib/types'
import { cx } from '../lib/util'

/* --------------------------- error boundary -------------------------- */

export class Boundary extends React.Component<
  { children: React.ReactNode; label?: string; onReset?: () => void },
  { err: Error | null }
> {
  state = { err: null as Error | null }
  static getDerivedStateFromError(err: Error) { return { err } }
  componentDidCatch(err: Error, info: any) { console.error('[lexicon]', this.props.label || 'panel', err, info) }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <div className="empty" style={{ padding: 20 }}>
        <b>{this.props.label || 'This panel'} hit an error</b>
        <div className="mono" style={{ margin: '6px 0 10px', color: 'var(--danger)', wordBreak: 'break-word' }}>
          {this.state.err.message}
        </div>
        <button className="btn outline" onClick={() => { this.setState({ err: null }); this.props.onReset?.() }}>
          Try again
        </button>
      </div>
    )
  }
}

/* ------------------------------- modal ------------------------------- */

export function Modal({
  title, children, onClose, footer, wide, icon,
}: { title: string; children: React.ReactNode; onClose: () => void; footer?: React.ReactNode; wide?: boolean; icon?: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('modal', wide && 'wide')} role="dialog" aria-label={title}>
        <div className="modal-head">
          {icon}
          <h2>{title}</h2>
          <div className="spacer" />
          <button className="btn icon" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function Empty({ icon, title, hint, action }: { icon?: React.ReactNode; title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <b>{title}</b>
      {hint && <div>{hint}</div>}
      {action && <div style={{ marginTop: 10 }}>{action}</div>}
    </div>
  )
}

/* ---------------------------- color picker --------------------------- */

export function ColorRow({ value, onPick, size = 18 }: { value?: string; onPick: (c: string) => void; size?: number }) {
  return (
    <div className="colors">
      {Object.entries(PALETTE).map(([k, v]) => (
        <button
          key={k}
          className={cx('swatch', value === k && 'on')}
          title={v.name}
          onClick={(e) => { e.stopPropagation(); onPick(k) }}
          style={{ background: v.hex, width: size, height: size, borderRadius: '50%', cursor: 'pointer', border: value === k ? '2px solid var(--text)' : '1.5px solid rgba(0,0,0,.15)' }}
        />
      ))}
    </div>
  )
}

/* ----------------------------- tag editor ---------------------------- */

export function TagEditor({ tags, onChange, suggestions = [] }: { tags: string[]; onChange: (t: string[]) => void; suggestions?: string[] }) {
  const [adding, setAdding] = useState(false)
  const [v, setV] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (adding) inputRef.current?.focus() }, [adding])
  const commit = () => {
    const t = v.trim().replace(/^#/, '')
    if (t && !tags.includes(t)) onChange([...tags, t])
    setV(''); setAdding(false)
  }
  const pool = suggestions.filter((s) => !tags.includes(s) && (!v || s.toLowerCase().includes(v.toLowerCase()))).slice(0, 6)
  return (
    <div className="hrow" style={{ flexWrap: 'wrap', gap: 4 }}>
      {tags.map((t) => (
        <span key={t} className="chip">
          <span>#{t}</span>
          <X size={10} className="x" onClick={(e) => { e.stopPropagation(); onChange(tags.filter((x) => x !== t)) }} />
        </span>
      ))}
      {adding ? (
        <span style={{ position: 'relative' }}>
          <input
            ref={inputRef} value={v} onChange={(e) => setV(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter') commit()
              if (e.key === 'Escape') { setV(''); setAdding(false) }
            }}
            onBlur={() => setTimeout(commit, 120)}
            placeholder="tag"
            style={{ width: 92, height: 20, padding: '0 6px', fontSize: 11 }}
          />
          {!!pool.length && (
            <div style={{ position: 'absolute', top: 24, left: 0, zIndex: 20, background: 'var(--bg-2)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: 'var(--shadow-2)', minWidth: 120, padding: 3 }}>
              {pool.map((s) => (
                <div key={s} className="palette-item" style={{ padding: '4px 7px', fontSize: 11.5 }}
                  onMouseDown={(e) => { e.preventDefault(); if (!tags.includes(s)) onChange([...tags, s]); setV(''); setAdding(false) }}>
                  #{s}
                </div>
              ))}
            </div>
          )}
        </span>
      ) : (
        <button className="chip plain" onClick={(e) => { e.stopPropagation(); setAdding(true) }}><Plus size={9} /> tag</button>
      )}
    </div>
  )
}

/* ------------------------------- confirm ----------------------------- */

export function Confirm({ title, body, danger, onYes, onClose, yesLabel = 'Delete' }: {
  title: string; body?: React.ReactNode; danger?: boolean; onYes: () => void; onClose: () => void; yesLabel?: string
}) {
  return (
    <Modal title={title} onClose={onClose} footer={
      <>
        <button className="btn outline" onClick={onClose}>Cancel</button>
        <button className={cx('btn', danger ? 'primary' : 'primary')} style={danger ? { background: 'var(--danger)', color: '#fff' } : undefined}
          onClick={() => { onYes(); onClose() }}>{yesLabel}</button>
      </>
    }>
      <div style={{ fontSize: 13, lineHeight: 1.6 }}>{body}</div>
    </Modal>
  )
}

/* ------------------------------ inline edit --------------------------- */

export function InlineEdit({ value, onChange, placeholder, multiline, className, style }: {
  value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean; className?: string; style?: React.CSSProperties
}) {
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  if (!editing) {
    return (
      <div className={className} style={{ cursor: 'text', minHeight: 18, ...style }} onClick={() => setEditing(true)}
        title="Click to edit">
        {value || <span className="faint">{placeholder}</span>}
      </div>
    )
  }
  const Cmp: any = multiline ? 'textarea' : 'input'
  return (
    <Cmp
      autoFocus value={v} className={className} style={style}
      onChange={(e: any) => setV(e.target.value)}
      onBlur={() => { setEditing(false); if (v !== value) onChange(v) }}
      onKeyDown={(e: any) => {
        e.stopPropagation()
        if (e.key === 'Escape') { setV(value); setEditing(false) }
        if (e.key === 'Enter' && !multiline) { setEditing(false); onChange(v) }
        if (e.key === 'Enter' && multiline && (e.metaKey || e.ctrlKey)) { setEditing(false); onChange(v) }
      }}
    />
  )
}

/* ------------------------------- resizer ----------------------------- */

export function useResizer(initial: number, onDone: (w: number) => void, opts: { min?: number; max?: number; invert?: boolean } = {}) {
  const { min = 200, max = 720, invert = false } = opts
  const [w, setW] = useState(initial)
  const [dragging, setDragging] = useState(false)
  useEffect(() => setW(initial), [initial])
  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setDragging(true)
    const startX = e.clientX
    const startW = w
    const move = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) * (invert ? -1 : 1)
      setW(Math.max(min, Math.min(max, startW + dx)))
    }
    const up = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setDragging(false)
      const dx = (ev.clientX - startX) * (invert ? -1 : 1)
      onDone(Math.max(min, Math.min(max, startW + dx)))
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }, [w, min, max, invert, onDone])
  return { width: w, dragging, onMouseDown }
}

/* ------------------------------- hotkeys ----------------------------- */

export function useHotkeys(map: Record<string, (e: KeyboardEvent) => void>, deps: any[] = []) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
      const mod = e.metaKey || e.ctrlKey
      const parts: string[] = []
      if (mod) parts.push('mod')
      if (e.shiftKey) parts.push('shift')
      if (e.altKey) parts.push('alt')
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
      parts.push(key)
      const combo = parts.join('+')
      const fn = map[combo]
      if (!fn) return
      // plain single-letter shortcuts never fire while typing
      if (typing && !mod && !e.altKey) return
      fn(e)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, deps)
}

/* -------------------------- misc small bits -------------------------- */

export const Dot = ({ color }: { color: string }) => (
  <i className="hl-mini" style={{ background: colorHex(color) }} />
)

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button className="hrow" onClick={() => onChange(!on)} style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0, gap: 7 }}>
      <span style={{
        width: 30, height: 17, borderRadius: 20, background: on ? 'var(--accent)' : 'var(--border-strong)',
        position: 'relative', transition: 'background .15s', flex: '0 0 auto',
      }}>
        <span style={{
          position: 'absolute', top: 2, left: on ? 15 : 2, width: 13, height: 13, borderRadius: '50%',
          background: '#fff', transition: 'left .15s', boxShadow: '0 1px 2px rgba(0,0,0,.3)',
        }} />
      </span>
      {label && <span style={{ fontSize: 12 }}>{label}</span>}
    </button>
  )
}

export function Slider({ value, min, max, step = 1, onChange, label, format }: {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void; label?: string; format?: (v: number) => string
}) {
  return (
    <label className="field">
      {label && <span>{label} <b style={{ color: 'var(--text)', float: 'right', fontWeight: 600 }}>{format ? format(value) : value}</b></span>}
      <input type="range" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: '100%', accentColor: 'var(--accent)', padding: 0, border: 0, background: 'none' }} />
    </label>
  )
}

/** Scrolls its parent so this element is visible when `active` flips true. */
export function useScrollIntoView(active: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return ref
}
