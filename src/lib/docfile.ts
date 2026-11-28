/**
 * Getting the bytes of a document. In the Mac app a library entry normally
 * points at a file where the user keeps it, so the file is read from disk; if it
 * has moved, the caller is told, and can offer to locate it. In a browser the
 * bytes were copied into IndexedDB at import time.
 */
import { getBlob, putBlob } from './db'
import { fileFromPath, isDesktop } from './platform'
import type { DocMeta } from './types'

export class MissingFileError extends Error {
  constructor(public doc: DocMeta) {
    super(
      doc.path
        ? `“${doc.fileName}” is no longer at ${doc.path}. Move it back, or use Locate to point Lexicon at it again.`
        : 'The original file is no longer in local storage. Re-import it to keep reading.',
    )
    this.name = 'MissingFileError'
  }
}

/** The document's bytes, from wherever they actually live. */
export async function loadDocFile(doc: DocMeta): Promise<Blob> {
  if (doc.path && isDesktop) {
    try {
      const { file } = await fileFromPath(doc.path)
      return file
    } catch {
      // linked file is gone — fall through to a cached copy if we have one
      const cached = await getBlob(doc.id)
      if (cached) return cached
      throw new MissingFileError(doc)
    }
  }
  const blob = await getBlob(doc.id)
  if (blob) return blob
  if (doc.path) throw new MissingFileError(doc)
  throw new MissingFileError(doc)
}

/** Keep a copy in the app's own storage (used when a linked file may vanish). */
export const cacheDocFile = (docId: string, blob: Blob) => putBlob(docId, blob)
