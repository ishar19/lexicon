import React, { useMemo, useState } from 'react'
import { ArrowRight, GitBranch, Link2, Plus, Trash2, Network } from 'lucide-react'
import { useApp, docById, targetLabel } from '../../lib/store'
import { LINK_KINDS, type Link, type RefTarget } from '../../lib/types'
import { cx, fmtDate } from '../../lib/util'
import { Empty } from '../common'
import { RefPicker } from '../RefPicker'

export function LinksPanel() {
  const s = useApp()
  const [scope, setScope] = useState<'doc' | 'all'>('doc')
  const [picking, setPicking] = useState<null | 'from' | 'to'>(null)
  const [draft, setDraft] = useState<{ from?: RefTarget; to?: RefTarget; kind: string; note: string }>({ kind: 'relates to', note: '' })

  const links = useMemo(() => {
    const all = [...s.links].sort((a, b) => b.createdAt - a.createdAt)
    if (scope === 'all' || !s.activeDocId) return all
    return all.filter((l) => l.from.docId === s.activeDocId || l.to.docId === s.activeDocId)
  }, [s.links, scope, s.activeDocId])

  const commit = () => {
    if (!draft.from || !draft.to) { s.toast('Pick both ends of the reference', 'err'); return }
    s.addLink(draft.from, draft.to, draft.kind, draft.note || undefined)
    setDraft({ kind: 'relates to', note: '' })
    s.toast('Reference created')
  }

  return (
    <>
      <div className="panel-tools">
        <button className={cx('btn sm', scope === 'doc' && 'active')} onClick={() => setScope('doc')}>This doc</button>
        <button className={cx('btn sm', scope === 'all' && 'active')} onClick={() => setScope('all')}>Everything</button>
        <div className="spacer" />
        <button className="btn sm icon" title="Open the reference graph" onClick={() => s.set({ view: 'graph' })}><Network size={13} /></button>
      </div>

      <div className="panel-tools" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 5 }}>
        <div className="faint" style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.08em' }}>New cross-reference</div>
        <button className="btn sm outline" style={{ justifyContent: 'flex-start' }} onClick={() => setPicking('from')}>
          {draft.from ? targetLabel(s, draft.from).title.slice(0, 40) : 'Choose source…'}
        </button>
        <div className="hrow">
          <select value={draft.kind} onChange={(e) => setDraft((d) => ({ ...d, kind: e.target.value }))} style={{ height: 24, fontSize: 11.5 }}>
            {LINK_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </div>
        <button className="btn sm outline" style={{ justifyContent: 'flex-start' }} onClick={() => setPicking('to')}>
          {draft.to ? targetLabel(s, draft.to).title.slice(0, 40) : 'Choose target…'}
        </button>
        <input placeholder="Why are these connected? (optional)" value={draft.note}
          onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} style={{ height: 24, fontSize: 11.5 }} />
        <button className="btn sm primary" onClick={commit}><Plus size={12} /> Create reference</button>
      </div>

      <div className="panel-body">
        {!links.length && (
          <Empty icon={<GitBranch size={22} />} title="No references yet"
            hint="Connect a passage to another passage, a note, or a whole document — then follow the trail in either direction." />
        )}
        {links.map((l) => <LinkRow key={l.id} l={l} />)}
      </div>

      {picking && (
        <RefPicker
          title={picking === 'from' ? 'Source of the reference' : 'Target of the reference'}
          onClose={() => setPicking(null)}
          onPick={(t) => { setDraft((d) => ({ ...d, [picking]: t })); setPicking(null) }}
        />
      )}
    </>
  )
}

function LinkRow({ l }: { l: Link }) {
  const s = useApp()
  const a = targetLabel(s, l.from)
  const b = targetLabel(s, l.to)
  const go = (t: RefTarget) => {
    if (t.type === 'annotation') {
      const ann = s.anns.find((x) => x.id === t.id)
      if (!ann) return
      if (ann.docId !== s.activeDocId) s.openDoc(ann.docId)
      setTimeout(() => s.jumpTo({ annId: ann.id, anchor: ann.anchor, page: ann.anchor.page }), ann.docId !== s.activeDocId ? 420 : 0)
    } else if (t.type === 'note') s.set({ activeNoteId: t.id, notesOpen: true })
    else s.openDoc(t.id)
  }
  return (
    <div className="acard" style={{ cursor: 'default' }}>
      <div className="a-head">
        <span className="chip">{l.kind}</span>
        <div className="spacer" />
        <span className="a-loc">{fmtDate(l.createdAt)}</span>
        <button className="btn sm icon danger" onClick={() => s.deleteLink(l.id)} title="Delete reference"><Trash2 size={11} /></button>
      </div>
      <div className="stack" style={{ gap: 3 }}>
        <div className="row" style={{ border: 0, padding: '3px 0' }} onClick={() => go(l.from)}>
          <div className="r-main">
            <div className="r-title" style={{ fontFamily: l.from.type === 'annotation' ? 'var(--font-serif)' : undefined }}>{a.title}</div>
            <div className="r-sub">{a.sub}</div>
          </div>
        </div>
        <div className="hrow faint" style={{ paddingLeft: 4 }}><ArrowRight size={12} /></div>
        <div className="row" style={{ border: 0, padding: '3px 0' }} onClick={() => go(l.to)}>
          <div className="r-main">
            <div className="r-title" style={{ fontFamily: l.to.type === 'annotation' ? 'var(--font-serif)' : undefined }}>{b.title}</div>
            <div className="r-sub">{b.sub}</div>
          </div>
        </div>
      </div>
      {l.note && <div className="a-note">{l.note}</div>}
    </div>
  )
}
