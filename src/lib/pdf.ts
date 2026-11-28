import * as pdfjsLib from 'pdfjs-dist'
/**
 * The PDF worker's source is compiled *into* this bundle and started from a
 * blob, rather than fetched from a separate hashed file at the moment the first
 * PDF is opened. A separate file is a liability: if the app is running while
 * the bundle changes underneath it, that fetch 404s and every PDF dies with
 * "Setting up fake worker failed". There is nothing to lose track of this way,
 * and blob: workers sidestep the file:// origin rules as well.
 */
// @ts-ignore — vite inlines this as a string
import workerSource from 'pdfjs-dist/build/pdf.worker.mjs?raw'
import type { Outline } from './types'

export let workerMode: 'worker' | 'main-thread' | 'idle' = 'idle'

/** started on the first PDF, so a session without one costs nothing */
function ensureWorker() {
  if (workerMode !== 'idle') return
  try {
    const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
    ;(pdfjsLib.GlobalWorkerOptions as any).workerPort = new Worker(url, { type: 'module' })
    workerMode = 'worker'
  } catch (e) {
    // pdf.js falls back to the main thread: slower, but the document opens
    workerMode = 'main-thread'
    console.warn('[lexicon] pdf worker unavailable, rendering on the main thread', e)
  }
}

export const pdfjs = pdfjsLib

/* ------------------------------------------------------------------ */
/* live document registry — lets side panels (thumbnails, export)      */
/* reuse the PDF instance the reader already has open                   */
/* ------------------------------------------------------------------ */
export const livePdfs = new Map<string, any>()
const liveListeners = new Set<() => void>()
export function setLivePdf(id: string, doc: any | null) {
  if (doc) livePdfs.set(id, doc)
  else livePdfs.delete(id)
  liveListeners.forEach((f) => f())
}
export function onLivePdf(f: () => void) {
  liveListeners.add(f)
  return () => { liveListeners.delete(f) }
}

export type PDFDoc = Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>

export async function openPdf(data: ArrayBuffer | Uint8Array, password?: string): Promise<PDFDoc> {
  ensureWorker()
  const task = pdfjsLib.getDocument({
    data: data instanceof Uint8Array ? data : new Uint8Array(data),
    password,
    // bundled locally: a desktop reader should never reach the network
    cMapUrl: './cmaps/',
    cMapPacked: true,
    standardFontDataUrl: './standard_fonts/',
    isEvalSupported: false,
    useSystemFonts: true,
  })
  return task.promise
}

export async function pdfPageText(doc: PDFDoc, pageNum: number) {
  const page = await doc.getPage(pageNum)
  const tc: any = await page.getTextContent()
  let out = ''
  let lastY: number | null = null
  for (const item of tc.items as any[]) {
    if (item.str === undefined) continue
    const y = item.transform?.[5]
    if (lastY !== null && Math.abs(y - lastY) > 2) out += '\n'
    out += item.str
    if (item.hasEOL) out += '\n'
    lastY = y
  }
  page.cleanup?.()
  return out
}

export async function pdfAllText(doc: PDFDoc, onProgress?: (n: number, total: number) => void) {
  const pages: string[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    try { pages.push(await pdfPageText(doc, i)) } catch { pages.push('') }
    onProgress?.(i, doc.numPages)
  }
  return pages
}

export async function pdfCover(doc: PDFDoc, maxW = 420): Promise<string | undefined> {
  try {
    const page = await doc.getPage(1)
    const vp0 = page.getViewport({ scale: 1 })
    const scale = Math.min(2, maxW / vp0.width)
    const vp = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(vp.width)
    canvas.height = Math.ceil(vp.height)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await (page as any).render({ canvasContext: ctx, viewport: vp }).promise
    return canvas.toDataURL('image/jpeg', 0.72)
  } catch { return undefined }
}

/** Flatten a pdf.js outline into our own tree, resolving destinations to page numbers. */
export async function pdfOutline(doc: PDFDoc): Promise<Outline[]> {
  const raw = await doc.getOutline().catch(() => null)
  if (!raw) return []
  const resolve = async (dest: any): Promise<number | undefined> => {
    try {
      let d = dest
      if (typeof d === 'string') d = await doc.getDestination(d)
      if (!Array.isArray(d)) return undefined
      const ref = d[0]
      if (ref && typeof ref === 'object') return (await doc.getPageIndex(ref)) + 1
      if (typeof ref === 'number') return ref + 1
    } catch { /* ignore */ }
    return undefined
  }
  const walk = async (items: any[]): Promise<Outline[]> =>
    Promise.all(
      items.map(async (it) => ({
        title: it.title || 'Untitled',
        dest: it.dest,
        page: await resolve(it.dest),
        children: it.items?.length ? await walk(it.items) : undefined,
      })),
    )
  return walk(raw)
}

export async function pdfMeta(doc: PDFDoc) {
  try {
    const m: any = await doc.getMetadata()
    const info = m?.info || {}
    let year: string | undefined
    const d = info.CreationDate || info.ModDate
    if (typeof d === 'string') {
      const mm = d.match(/D:(\d{4})/)
      if (mm) year = mm[1]
    }
    return {
      title: (info.Title || '').trim() || undefined,
      author: (info.Author || '').trim() || undefined,
      publisher: (info.Producer || '').trim() || undefined,
      keywords: (info.Keywords || '').trim() || undefined,
      subject: (info.Subject || '').trim() || undefined,
      year,
    }
  } catch { return {} }
}

/** Links inside a page, both internal (goto page) and external URLs. */
export async function pdfPageLinks(doc: PDFDoc, pageNum: number) {
  try {
    const page = await doc.getPage(pageNum)
    const vp = page.getViewport({ scale: 1 })
    const anns: any[] = await page.getAnnotations({ intent: 'display' })
    const out: { rect: { x: number; y: number; w: number; h: number }; url?: string; page?: number }[] = []
    for (const a of anns) {
      if (a.subtype !== 'Link') continue
      const [x1, y1, x2, y2] = pdfjsLib.Util.normalizeRect(a.rect)
      const rect = {
        x: x1 / vp.width,
        y: 1 - y2 / vp.height,
        w: (x2 - x1) / vp.width,
        h: (y2 - y1) / vp.height,
      }
      if (a.url) out.push({ rect, url: a.url })
      else if (a.dest) {
        try {
          let d = a.dest
          if (typeof d === 'string') d = await doc.getDestination(d)
          if (Array.isArray(d) && d[0] && typeof d[0] === 'object') {
            out.push({ rect, page: (await doc.getPageIndex(d[0])) + 1 })
          }
        } catch { /* ignore */ }
      }
    }
    return out
  } catch { return [] }
}

/** Existing annotations embedded in the PDF file itself (highlights/notes from other apps). */
export async function pdfEmbeddedAnnotations(doc: PDFDoc, pageNum: number) {
  try {
    const page = await doc.getPage(pageNum)
    const vp = page.getViewport({ scale: 1 })
    const anns: any[] = await page.getAnnotations({ intent: 'display' })
    return anns
      .filter((a) => ['Highlight', 'Text', 'Underline', 'StrikeOut', 'Square', 'FreeText', 'Popup'].includes(a.subtype))
      .map((a) => {
        const [x1, y1, x2, y2] = pdfjsLib.Util.normalizeRect(a.rect)
        return {
          subtype: a.subtype,
          contents: a.contentsObj?.str || a.contents || '',
          color: a.color ? `rgb(${a.color[0]},${a.color[1]},${a.color[2]})` : undefined,
          rect: { x: x1 / vp.width, y: 1 - y2 / vp.height, w: (x2 - x1) / vp.width, h: (y2 - y1) / vp.height },
        }
      })
  } catch { return [] }
}
