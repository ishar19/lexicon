import React from 'react'
import {
  Copy, Highlighter, Link2, MessageSquarePlus, Quote, Search, Underline, Strikethrough,
  Volume2, BookOpen, Sparkles,
} from 'lucide-react'
import { PALETTE } from '../lib/types'

export interface SelInfo {
  x: number
  /** top of the selection */
  y: number
  /** bottom of the selection, used when the bar has to sit below it */
  bottom?: number
  text: string
}

interface Props {
  sel: SelInfo
  onMark: (type: 'highlight' | 'underline' | 'strike', color: string) => void
  onNote: () => void
  onCopy: () => void
  onCite: () => void
  onLink: () => void
  onSearch: () => void
  onSpeak: () => void
  onLookup: () => void
  onSendToNote: () => void
}

export function SelectionToolbar({ sel, onMark, onNote, onCopy, onCite, onLink, onSearch, onSpeak, onLookup, onSendToNote }: Props) {
  const [mode, setMode] = React.useState<'highlight' | 'underline' | 'strike'>('highlight')
  const ref = React.useRef<HTMLDivElement>(null)
  const [shift, setShift] = React.useState(0)
  const [below, setBelow] = React.useState(false)

  /* the bar sizes itself to its contents, so measure it to keep it on screen
     and clear of the passage it belongs to */
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const margin = 10
    let dx = 0
    if (r.left < margin) dx = margin - r.left
    else if (r.right > window.innerWidth - margin) dx = window.innerWidth - margin - r.right
    setShift((prev) => (Math.abs(dx) < 1 ? prev : prev + dx))
    setBelow(sel.y - r.height - 14 < 8)
  }, [sel.x, sel.y, sel.text])

  const top = below ? (sel.bottom ?? sel.y) + 10 : sel.y - 10
  return (
    <div
      className="sel-toolbar"
      ref={ref}
      style={{
        left: sel.x + shift,
        top,
        // sits exactly clear of the selection whatever the bar's height is
        transform: below ? 'translateX(-50%)' : 'translate(-50%, -100%)',
      }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {Object.entries(PALETTE).map(([k, v]) => (
        <button key={k} className="swatch" title={`${v.name} ${mode}`} style={{ background: v.hex }}
          onClick={() => onMark(mode, k)} />
      ))}
      <div className="vsep" />
      <button className="tb" title="Highlight style" style={{ color: mode === 'highlight' ? 'var(--accent)' : undefined }}
        onClick={() => setMode('highlight')}><Highlighter size={14} /></button>
      <button className="tb" title="Underline style" style={{ color: mode === 'underline' ? 'var(--accent)' : undefined }}
        onClick={() => setMode('underline')}><Underline size={14} /></button>
      <button className="tb" title="Strikethrough style" style={{ color: mode === 'strike' ? 'var(--accent)' : undefined }}
        onClick={() => setMode('strike')}><Strikethrough size={14} /></button>
      <div className="vsep" />
      <button className="tb" title="Highlight with a note (N)" onClick={onNote}><MessageSquarePlus size={14} /></button>
      <button className="tb" title="Send quote to the open note" onClick={onSendToNote}><Sparkles size={14} /></button>
      <button className="tb" title="Start a cross-reference from this passage" onClick={onLink}><Link2 size={14} /></button>
      <button className="tb" title="Copy" onClick={onCopy}><Copy size={14} /></button>
      <button className="tb" title="Copy with citation" onClick={onCite}><Quote size={14} /></button>
      <button className="tb" title="Find in document" onClick={onSearch}><Search size={14} /></button>
      <button className="tb" title="Read aloud from here" onClick={onSpeak}><Volume2 size={14} /></button>
      <button className="tb" title="Look up" onClick={onLookup}><BookOpen size={14} /></button>
    </div>
  )
}
