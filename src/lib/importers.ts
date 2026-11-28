import { putBlob, putText, dbPut } from './db'
import { flowText, loadFlowDoc } from './flow'
import { openPdf, pdfAllText, pdfCover, pdfMeta } from './pdf'
import { TEXT_INDEX_VERSION, type DocKind, type DocMeta } from './types'
import { squish, uid } from './util'

export const KIND_BY_EXT: Record<string, DocKind> = {
  pdf: 'pdf',
  epub: 'epub',
  docx: 'docx',
  doc: 'docx',
  md: 'md',
  markdown: 'md',
  mdown: 'md',
  txt: 'txt',
  text: 'txt',
  log: 'txt',
  csv: 'txt',
  rtf: 'txt',
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  cbz: 'comic',
  cbr: 'comic',
}

export const ACCEPT = '.pdf,.epub,.docx,.doc,.md,.markdown,.txt,.text,.html,.htm,.xhtml,.rtf,.csv,.cbz,.cbr'

export function sniffKind(file: File): DocKind | null {
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  if (KIND_BY_EXT[ext]) return KIND_BY_EXT[ext]
  if (file.type === 'application/pdf') return 'pdf'
  if (file.type === 'application/epub+zip') return 'epub'
  if (/comicbook|x-cbr|x-cbz/.test(file.type)) return 'comic'
  if (file.type.includes('wordprocessingml')) return 'docx'
  if (file.type === 'text/html') return 'html'
  if (file.type.startsWith('text/')) return 'txt'
  return null
}

const prettyTitle = (fileName: string) =>
  squish(
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[_+]+/g, ' ')
      .replace(/-{1,2}/g, ' ')
      .replace(/\s*[-–]\s*(final|draft|v\d+(\.\d+)*)\s*$/i, '')
      .replace(/\(z-lib\.org\)|\(ebook\)|\[.*?\]/gi, ''),
  ).replace(/^./, (c) => c.toUpperCase()) || fileName

export interface ImportResult { meta: DocMeta; warning?: string }

export interface ImportOptions {
  /** absolute path, when the document should stay linked to a file on disk */
  path?: string
  mtimeMs?: number
  /** keep a copy in the app's storage even when linked (default: only if unlinked) */
  cacheCopy?: boolean
}

/**
 * Ingest one file: derive metadata, render a cover, index its text.
 * With a `path` (the Mac app) the file is left where the user keeps it and only
 * referenced; otherwise the bytes are copied into local storage.
 */
export async function importFile(file: File, onStage?: (s: string) => void, opts: ImportOptions = {}): Promise<ImportResult> {
  const kind = sniffKind(file)
  if (!kind) throw new Error(`Unsupported file type: ${file.name}`)
  const id = uid('d_')
  if (!opts.path || opts.cacheCopy) {
    onStage?.('Storing file')
    await putBlob(id, file)
  }

  const meta: DocMeta = {
    id,
    title: prettyTitle(file.name),
    kind,
    fileName: file.name,
    path: opts.path,
    mtimeMs: opts.mtimeMs,
    size: file.size,
    addedAt: Date.now(),
    tags: [],
    collections: [],
    progress: 0,
    readingSeconds: 0,
  }
  let warning: string | undefined

  try {
    if (kind === 'pdf') {
      onStage?.('Reading PDF')
      const buf = await file.arrayBuffer()
      const doc = await openPdf(buf)
      meta.pageCount = doc.numPages
      const m = await pdfMeta(doc)
      if (m.title && m.title.length > 2 && !/^untitled/i.test(m.title)) meta.title = squish(m.title)
      if (m.author) meta.author = squish(m.author)
      if (m.year) meta.year = m.year
      if (m.subject) meta.abstract = squish(m.subject)
      onStage?.('Rendering cover')
      meta.cover = await pdfCover(doc)
      onStage?.('Indexing text')
      const pages = await pdfAllText(doc)
      await putText({ docId: id, pages, v: TEXT_INDEX_VERSION })
      // opportunistic DOI sniff from the first pages
      const head = pages.slice(0, 3).join(' ')
      const doi = head.match(/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+\b/i)
      if (doi) meta.doi = doi[0].replace(/[.,;]$/, '')
      if (!pages.join('').trim()) warning = 'No text layer found — this PDF looks like scanned images. Highlighting text will not work, but area highlights and notes will.'
      try { await (doc as any).destroy?.() } catch { /* noop */ }
    } else {
      onStage?.('Parsing document')
      const fd = await loadFlowDoc(kind, file)
      if (fd.meta.title) meta.title = squish(fd.meta.title)
      if (fd.meta.author) meta.author = squish(fd.meta.author)
      if (fd.meta.publisher) meta.publisher = fd.meta.publisher
      if (fd.meta.year) meta.year = fd.meta.year
      if (fd.meta.isbn) meta.isbn = fd.meta.isbn
      if (fd.meta.description) meta.abstract = squish(fd.meta.description).slice(0, 1200)
      if (fd.cover) meta.cover = fd.cover
      meta.pageCount = fd.sections.length
      onStage?.('Indexing text')
      const pages = flowText(fd)
      await putText({ docId: id, pages, labels: fd.sections.map((s, i) => s.title || `Section ${i + 1}`), v: TEXT_INDEX_VERSION })
      fd.urls.forEach((u) => URL.revokeObjectURL(u))
    }
  } catch (e: any) {
    warning = `Imported, but parsing had trouble: ${e?.message || e}`
  }

  meta.citeKey = makeCiteKey(meta)
  await dbPut('docs', meta)
  return { meta, warning }
}

export function makeCiteKey(m: DocMeta) {
  const last = (m.author || '').split(/,| and |&/)[0].trim().split(/\s+/).pop() || 'anon'
  const word = (m.title || '').split(/\s+/).find((w) => w.length > 3) || 'doc'
  return `${last.toLowerCase().replace(/\W/g, '')}${m.year || ''}${word.toLowerCase().replace(/\W/g, '')}`
}
