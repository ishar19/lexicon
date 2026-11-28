import React from 'react'
import {
  ArrowLeft, ChevronLeft, ChevronRight, Columns2, Command, Eraser, Highlighter, Library as LibIcon,
  Maximize2, Minus, Moon, MoreHorizontal, PanelRightClose, PanelRightOpen, Pen, Plus, RotateCw,
  Scan, Square, Strikethrough, Sun, Underline, Volume2, VolumeX, BookOpen, Settings as Cog, Type,
} from 'lucide-react'
import { useApp, docById } from '../lib/store'
import { PALETTE } from '../lib/types'
import { clamp, cx, modKey } from '../lib/util'
import { speaker } from '../lib/tts'

const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, 4]

export function TopBar() {
  const s = useApp()
  const doc = docById(s, s.activeDocId)
  const isPdf = doc?.kind === 'pdf'
  const inReader = s.view === 'reader' && !!doc
  const zoom = s.settings.pdfZoom

  const setZoom = (dir: 1 | -1) => {
    const cur = typeof zoom === 'number' ? zoom : s.reader.zoomLevel || 1
    const next = dir === 1
      ? ZOOMS.find((z) => z > cur + 0.001) ?? ZOOMS[ZOOMS.length - 1]
      : [...ZOOMS].reverse().find((z) => z < cur - 0.001) ?? ZOOMS[0]
    s.patchSettings({ pdfZoom: next })
  }

  const themes: { id: any; icon: React.ReactNode; label: string }[] = [
    { id: 'light', icon: <Sun size={13} />, label: 'Paper' },
    { id: 'sepia', icon: <BookOpen size={13} />, label: 'Sepia' },
    { id: 'dark', icon: <Moon size={13} />, label: 'Graphite' },
    { id: 'nocturne', icon: <Moon size={13} />, label: 'Nocturne' },
  ]
  const nextTheme = () => {
    const i = themes.findIndex((t) => t.id === s.settings.theme)
    s.patchSettings({ theme: themes[(i + 1) % themes.length].id })
  }

  const tools: { id: any; icon: React.ReactNode; label: string; hint: string; key: string }[] = [
    { id: 'select', icon: <span style={{ fontSize: 12 }}>I</span>, label: 'Select text', key: 'V',
      hint: 'select, then choose from the pop-up what to do with it' },
    { id: 'highlight', icon: <Highlighter size={14} />, label: 'Highlighter', key: 'H',
      hint: 'every selection becomes a highlight in the chosen colour' },
    { id: 'underline', icon: <Underline size={14} />, label: 'Underline', key: 'U',
      hint: 'underlines as soon as you let go' },
    { id: 'strike', icon: <Strikethrough size={14} />, label: 'Strikethrough', key: 'S',
      hint: 'strikes through as soon as you let go' },
    { id: 'area', icon: <Scan size={14} />, label: 'Capture an area', key: 'A',
      hint: 'drag a box: keeps the picture and the text under it' },
    { id: 'ink', icon: <Pen size={14} />, label: 'Draw', key: 'D', hint: 'freehand pen on the page' },
    { id: 'erase', icon: <Eraser size={14} />, label: 'Erase', key: 'E', hint: 'click an annotation to delete it' },
  ]

  return (
    <div className="topbar">
      <button className="brand" onClick={() => s.set({ view: 'library' })} title="Library">
        <span className="mark">L</span>
        {!inReader && <span>Lexicon</span>}
      </button>

      {inReader && (
        <>
          <button className="btn icon" title="Back to library" onClick={() => s.set({ view: 'library' })}><ArrowLeft size={15} /></button>
          <div className="doc-title">
            <b title={doc!.title}>{doc!.title}</b>
            <span>{[doc!.author, doc!.year].filter(Boolean).join(' · ') || doc!.fileName}</span>
          </div>
          <div className="sep" />

          <div className="btn-group">
            <button className="btn icon" title="Previous page (←)"
              onClick={() => isPdf ? s.jumpTo({ page: Math.max(1, s.reader.page - 1) }) : s.jumpTo({ section: Math.max(0, s.reader.page - 2) })}>
              <ChevronLeft size={14} />
            </button>
            <input
              className="page-input"
              value={s.reader.page}
              onChange={(e) => {
                const v = parseInt(e.target.value.replace(/\D/g, ''), 10)
                if (!isNaN(v)) isPdf ? s.jumpTo({ page: clamp(v, 1, s.reader.pageCount || v) }) : s.jumpTo({ section: v - 1 })
              }}
              title={isPdf ? 'Page' : 'Section'}
            />
            <span className="faint tabular" style={{ fontSize: 11, padding: '0 4px' }}>/ {s.reader.pageCount || '?'}</span>
            <button className="btn icon" title="Next page (→)"
              onClick={() => isPdf ? s.jumpTo({ page: Math.min(s.reader.pageCount || 1e9, s.reader.page + 1) }) : s.jumpTo({ section: s.reader.page })}>
              <ChevronRight size={14} />
            </button>
          </div>

          <div className="sep" />

          <div className="btn-group">
            {tools.map((t) => (
              <button key={t.id} className={cx('btn icon', s.tool === t.id && 'active')}
                title={`${t.label} — ${t.hint} (${t.key})`}
                onClick={() => s.set({ tool: t.id })}>{t.icon}</button>
            ))}
          </div>

          <div className="btn-group" title="Highlight colour">
            {Object.entries(PALETTE).map(([k, v]) => (
              <button key={k} onClick={() => s.set({ color: k })} title={v.name}
                style={{
                  width: 17, height: 17, borderRadius: '50%', margin: 1, cursor: 'pointer', background: v.hex,
                  border: s.color === k ? '2px solid var(--text)' : '1.5px solid rgba(0,0,0,.15)',
                }} />
            ))}
          </div>

          <div className="spacer" />

          {isPdf ? (
            <div className="btn-group">
              <button className="btn icon" title="Zoom out" onClick={() => setZoom(-1)}><Minus size={14} /></button>
              <button className="btn" style={{ minWidth: 54 }} title="Zoom"
                onClick={() => s.patchSettings({ pdfZoom: zoom === 'fit-width' ? 'fit-page' : 'fit-width' })}>
                {zoom === 'fit-width' ? 'Fit W' : zoom === 'fit-page' ? 'Fit P' : `${Math.round((zoom as number) * 100)}%`}
              </button>
              <button className="btn icon" title="Zoom in" onClick={() => setZoom(1)}><Plus size={14} /></button>
              <button className={cx('btn icon', s.settings.spread && 'active')} title="Two-page spread"
                onClick={() => s.patchSettings({ spread: !s.settings.spread })}><Columns2 size={14} /></button>
              <button className={cx('btn icon', !!s.reader.rotation && 'active')} title="Rotate pages 90°"
                onClick={() => s.setReader({ rotation: ((s.reader.rotation || 0) + 90) % 360 })}><RotateCw size={14} /></button>
            </div>
          ) : (
            <div className="btn-group">
              <button className="btn icon" title="Smaller text" onClick={() => s.patchSettings({ fontSize: clamp(s.settings.fontSize - 1, 11, 40) })}><Minus size={14} /></button>
              <button className="btn" style={{ minWidth: 44 }} title="Text size"><Type size={13} /> {s.settings.fontSize}</button>
              <button className="btn icon" title="Larger text" onClick={() => s.patchSettings({ fontSize: clamp(s.settings.fontSize + 1, 11, 40) })}><Plus size={14} /></button>
              <button className={cx('btn icon', s.settings.scrollMode === 'page' && 'active')} title="One section at a time"
                onClick={() => s.patchSettings({ scrollMode: s.settings.scrollMode === 'page' ? 'continuous' : 'page' })}><Columns2 size={14} /></button>
            </div>
          )}

          <button className={cx('btn icon', speaker.speaking && 'active')} title="Read aloud from the top of the page"
            onClick={() => {
              if (speaker.speaking) { speaker.stop(); s.set({}); return }
              s.setReader({ speakFrom: ' ' })
            }}>
            {speaker.speaking ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>

          <button className={cx('btn icon', s.compareDocId && 'active')} title="Compare with another document"
            onClick={() => s.compareDocId ? s.set({ compareDocId: null }) : s.set({ modal: { kind: 'compare' } })}>
            <Columns2 size={15} />
          </button>

          <button className={cx('btn icon', s.notesOpen && 'active')} title="Notes pane (⌘⇧E)"
            onClick={() => s.set({ notesOpen: !s.notesOpen })}>
            {s.notesOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
          </button>

          <button className={cx('btn icon', s.focusMode && 'active')} title="Focus mode (F)"
            onClick={() => s.set({ focusMode: !s.focusMode })}><Maximize2 size={15} /></button>
        </>
      )}

      {!inReader && (
        <>
          <div className="spacer" />
          <button className="btn outline" onClick={() => s.set({ view: 'graph' })}>Reference map</button>
        </>
      )}

      <button className="btn icon" title={`Command palette (${modKey}K)`} onClick={() => s.set({ modal: { kind: 'palette' } })}>
        <Command size={15} />
      </button>
      <button className="btn icon" title="Theme" onClick={nextTheme}>
        {s.settings.theme === 'light' ? <Sun size={15} /> : s.settings.theme === 'sepia' ? <BookOpen size={15} /> : <Moon size={15} />}
      </button>
      <button className="btn icon" title="Settings" onClick={() => s.set({ modal: { kind: 'settings' } })}><Cog size={15} /></button>
    </div>
  )
}
