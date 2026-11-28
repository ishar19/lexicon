import React, { useEffect, useState } from 'react'

/**
 * One tooltip for the whole app. Any element with a `title` (or `data-tip`)
 * gets it: the title is borrowed while hovered so macOS does not also show its
 * own slow tooltip, and put back on the way out so screen readers keep it.
 *
 * A trailing "(…)" in the label is rendered as a key cap: title="Draw (D)".
 */
const DELAY = 260

interface Tip { text: string; keys?: string; x: number; y: number; below: boolean }

export function TooltipHost() {
  const [tip, setTip] = useState<Tip | null>(null)
  const boxRef = React.useRef<HTMLDivElement>(null)
  const [shift, setShift] = useState(0)

  /* the bar of icons on the left edge would push a centred tooltip off screen */
  React.useLayoutEffect(() => {
    setShift(0)
    if (!tip) return
    const el = boxRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const margin = 8
    if (r.left < margin) setShift(margin - r.left)
    else if (r.right > window.innerWidth - margin) setShift(window.innerWidth - margin - r.right)
  }, [tip])

  useEffect(() => {
    let timer: any
    let current: HTMLElement | null = null
    /** the title is only taken away while our tooltip is actually on screen, so
     *  a missed event can never leave a control with no tooltip at all */
    let borrowedFrom: HTMLElement | null = null
    let borrowed: string | null = null

    const release = () => {
      if (borrowedFrom && borrowed != null) borrowedFrom.setAttribute('title', borrowed)
      borrowedFrom = null
      borrowed = null
    }
    const hide = () => { clearTimeout(timer); release(); current = null; setTip(null) }

    const show = (el: HTMLElement, raw: string) => {
      const label = raw.trim()
      if (!label) return
      const m = label.match(/^(.*?)\s*\(([^()]{1,12})\)$/)
      const r = el.getBoundingClientRect()
      if (!r.width && !r.height) return
      const below = r.top < 92
      setTip({
        text: m ? m[1] : label,
        keys: m ? m[2] : undefined,
        x: Math.round(r.left + r.width / 2),
        y: Math.round(below ? r.bottom + 8 : r.top - 8),
        below,
      })
      // now suppress the system tooltip for as long as ours is up
      if (el.hasAttribute('title')) {
        borrowedFrom = el
        borrowed = el.getAttribute('title')
        if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', borrowed || '')
        el.removeAttribute('title')
      }
    }

    const onOver = (e: Event) => {
      const target = e.target as HTMLElement | null
      // only titled things get tooltips — aria-label alone would catch
      // containers like dialogs, which should not sprout one
      const el = target?.closest?.('[data-tip], [title]') as HTMLElement | null
      if (!el) { if (current) hide(); return }
      if (el === current) return
      hide()
      const raw = el.dataset.tip || el.getAttribute('title') || ''
      if (!raw.trim()) return
      current = el
      timer = setTimeout(() => { if (current === el) show(el, raw) }, DELAY)
    }

    const onOut = (e: MouseEvent) => {
      const to = e.relatedTarget as Node | null
      if (current && to && current.contains(to)) return
      hide()
    }

    document.addEventListener('mouseover', onOver, true)
    document.addEventListener('mouseout', onOut, true)
    document.addEventListener('mousedown', hide, true)
    // dismiss on input the person actually made — not on the scroll events a
    // settling document fires while pages render, which used to eat tooltips
    document.addEventListener('wheel', hide, { capture: true, passive: true })
    document.addEventListener('keydown', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      hide()
      document.removeEventListener('mouseover', onOver, true)
      document.removeEventListener('mouseout', onOut, true)
      document.removeEventListener('mousedown', hide, true)
      document.removeEventListener('wheel', hide, { capture: true } as any)
      document.removeEventListener('keydown', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [])

  if (!tip) return null
  return (
    <div
      className="tip"
      ref={boxRef}
      style={{
        left: tip.x + shift,
        top: tip.y,
        transform: tip.below ? 'translateX(-50%)' : 'translate(-50%, -100%)',
      }}
      role="tooltip"
    >
      <span>{tip.text}</span>
      {tip.keys && <kbd>{tip.keys}</kbd>}
    </div>
  )
}
