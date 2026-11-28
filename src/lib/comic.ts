/**
 * Comic book archives. A .cbz is a zip and a .cbr is a rar, and inside either
 * one is the same thing: a pile of page images whose file names put them in
 * reading order. Both are turned into the ordinary flow-document shape — one
 * section per page — so paging, bookmarks, notes, progress and the table of
 * contents all work without a reader of their own.
 */
import JSZip from 'jszip'
import type { FlowDoc, FlowSection } from './flow'
import type { Outline } from './types'
import { escapeHtml, squish } from './util'

interface ComicPage { name: string; bytes: Uint8Array }

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|bmp)$/i
/** resource forks, hidden files and the odd stray Windows artefact */
const JUNK = /(^|\/)(__MACOSX\/|\.|thumbs\.db$|desktop\.ini$)/i
const COMIC_INFO = /(^|\/)comicinfo\.xml$/i

const isPage = (name: string) => IMAGE_EXT.test(name) && !JUNK.test(name)
const wanted = (name: string) => isPage(name) || COMIC_INFO.test(name)

const IMAGE_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp',
}
const imageMime = (name: string) => IMAGE_MIME[name.split('.').pop()?.toLowerCase() || ''] || 'image/jpeg'

/** page order is the file order a human would read: "9" before "10" */
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * .cbz and .cbr are conventions, not guarantees — plenty of files in the wild
 * carry the wrong one — so the container is decided by what the bytes say.
 */
function sniffArchive(head: Uint8Array): 'zip' | 'rar' | null {
  if (head[0] === 0x50 && head[1] === 0x4b) return 'zip' // "PK"
  if (head[0] === 0x52 && head[1] === 0x61 && head[2] === 0x72 && head[3] === 0x21) return 'rar' // "Rar!"
  return null
}

interface ComicArchive {
  pages: ComicPage[]
  /** the ComicInfo.xml metadata sidecar, if the archive carries one */
  info?: Uint8Array
}

/** Every page image in the archive, in reading order. */
async function readComicArchive(blob: Blob): Promise<ComicArchive> {
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer())
  const format = sniffArchive(head)
  if (!format) throw new Error('This comic is not a zip (.cbz) or rar (.cbr) archive — Lexicon cannot open it.')

  const entries = format === 'zip' ? await readZip(blob) : await readRar(blob)
  const pages = entries.filter((e) => isPage(e.name)).sort((a, b) => byName.compare(a.name, b.name))
  const info = entries.find((e) => COMIC_INFO.test(e.name))?.bytes
  if (!pages.length) throw new Error('No page images inside this comic archive.')
  return { pages, info }
}

async function readZip(blob: Blob): Promise<ComicPage[]> {
  const zip = await JSZip.loadAsync(blob)
  const files = Object.values(zip.files).filter((f) => !f.dir && wanted(f.name))
  return Promise.all(files.map(async (f) => ({ name: f.name, bytes: await f.async('uint8array') })))
}

async function readRar(blob: Blob): Promise<ComicPage[]> {
  const { rarEntries } = await import('./rar')
  return rarEntries(await blob.arrayBuffer(), wanted)
}

/* ------------------------------ ComicInfo.xml ------------------------------ */

/** The metadata sidecar that most comic taggers write. All fields optional. */
function readComicInfo(bytes: Uint8Array | undefined): FlowDoc['meta'] {
  if (!bytes) return {}
  try {
    const xml = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml')
    if (xml.querySelector('parsererror')) return {}
    const text = (tag: string) => squish(xml.querySelector(tag)?.textContent || '') || undefined
    const series = text('Series')
    const number = text('Number')
    const title = text('Title')
    const heading = series && number ? `${series} #${number}` : series || title
    const people = ['Writer', 'Penciller', 'Artist', 'CoverArtist'].map(text).find(Boolean)
    return {
      title: heading && title && heading !== title ? `${heading} — ${title}` : heading,
      author: people,
      publisher: text('Publisher'),
      year: text('Year'),
      language: text('LanguageISO'),
      description: text('Summary'),
    }
  } catch {
    return {}
  }
}

/* -------------------------------- rendering -------------------------------- */

/**
 * One section per page, each holding the page image plus its number — the
 * caption is also the only text a comic has, so it is what search, read-aloud
 * and a selection to hang a note on have to work with.
 */
export async function loadComic(blob: Blob): Promise<FlowDoc> {
  const { pages, info } = await readComicArchive(blob)
  const urls: string[] = []

  const sections: FlowSection[] = pages.map((p, i) => {
    const url = URL.createObjectURL(new Blob([p.bytes as BlobPart], { type: imageMime(p.name) }))
    urls.push(url)
    const label = `Page ${i + 1}`
    return {
      id: `p${i}`,
      href: String(i),
      title: label,
      html:
        `<figure class="comic-page">` +
        `<img src="${url}" alt="${escapeHtml(label)}" loading="lazy" decoding="async">` +
        `<figcaption>${escapeHtml(label)}</figcaption>` +
        `</figure>`,
    }
  })

  const toc: Outline[] = sections.map((s, i) => ({ title: s.title || `Page ${i + 1}`, page: i, href: String(i) }))
  const meta = readComicInfo(info)
  const cover = await coverFrom(urls[0])
  return { sections, toc, cover, meta, urls }
}

/** A library thumbnail from the first page, small enough to keep in IndexedDB. */
async function coverFrom(url: string, maxW = 420): Promise<string | undefined> {
  try {
    const img = await loadImage(url)
    const scale = Math.min(1, maxW / (img.naturalWidth || maxW))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round((img.naturalWidth || maxW) * scale))
    canvas.height = Math.max(1, Math.round((img.naturalHeight || maxW) * scale))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.72)
  } catch {
    return undefined
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('The first page could not be decoded as an image.'))
    img.src = url
  })
}
