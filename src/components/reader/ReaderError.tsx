import React from 'react'
import { AlertTriangle, FolderOpen, Search } from 'lucide-react'
import { useApp } from '../../lib/store'
import { isDesktop, revealInFinder } from '../../lib/platform'
import { relocateDoc } from '../../lib/desktop'

/** Shown when a document cannot be opened — usually because its file moved. */
export function ReaderError({ docId, message }: { docId: string; message: string }) {
  const s = useApp()
  const doc = s.docs.find((d) => d.id === docId)
  const missing = /no longer|not in local storage|moved/i.test(message)

  return (
    <div className="reader">
      <div style={{ display: 'grid', placeItems: 'center', flex: 1, textAlign: 'center', padding: 30 }}>
        <div style={{ maxWidth: 460 }}>
          <AlertTriangle size={26} color="var(--danger)" />
          <h3 style={{ marginBottom: 6 }}>Could not open this document</h3>
          <p className="faint" style={{ marginTop: 0, lineHeight: 1.6 }}>{message}</p>
          {doc?.path && <p className="mono faint" style={{ wordBreak: 'break-all' }}>{doc.path}</p>}
          <div className="hrow" style={{ justifyContent: 'center', gap: 6, marginTop: 14 }}>
            {isDesktop && missing && (
              <button className="btn primary" onClick={() => relocateDoc(docId)}>
                <Search size={13} /> Locate the file…
              </button>
            )}
            {isDesktop && doc?.path && !missing && (
              <button className="btn outline" onClick={() => revealInFinder(doc.path)}>
                <FolderOpen size={13} /> Reveal in Finder
              </button>
            )}
            <button className="btn outline" onClick={() => s.set({ view: 'library' })}>Back to library</button>
          </div>
          {isDesktop && missing && (
            <p className="hint" style={{ marginTop: 14 }}>
              Your highlights, notes and references are safe — they live in Lexicon, not in the file.
              Point it at the file again and everything reattaches.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
