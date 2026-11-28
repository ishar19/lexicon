/**
 * Flow documents: EPUB, DOCX, Markdown, plain text, HTML and comic archives are
 * all reduced to the same shape — an ordered list of HTML sections (a chapter,
 * a comic page) plus a table of contents — so that highlighting, notes, search,
 * TTS and cross-references behave identically no matter what the source file
 * was.
 */
import JSZip from 'jszip'
import type { DocKind, Outline } from './types'
import { escapeHtml, readText, squish } from './util'

export interface FlowSection {
  id: string
  href?: string
  title?: string
  html: string
}

export interface FlowDoc {
  sections: FlowSection[]
  toc: Outline[]
  cover?: string
  meta: {
    title?: string
    author?: string
    publisher?: string
    year?: string
    isbn?: string
    language?: string
    description?: string
  }
  /** blob: URLs created for embedded resources; revoke on close */
  urls: string[]
}

/* --------------------------- helpers --------------------------- */

const REMOVE_TAGS = ['script', 'style', 'link', 'meta', 'title', 'iframe', 'object', 'embed', 'form', 'input', 'button']

const KEEP_ATTRS = new Set(['href', 'src', 'alt', 'colspan', 'rowspan', 'id', 'data-lex-href', 'width', 'height', 'start', 'type'])

function sanitizeInto(root: Element, resolveHref: (h: string) => string | null, resolveSrc: (s: string) => string | null) {
  root.querySelectorAll(REMOVE_TAGS.join(',')).forEach((n) => n.remove())
  root.querySelectorAll('*').forEach((el) => {
    // strip event handlers + presentational cruft, keep a small allowlist
    for (const at of Array.from(el.attributes)) {
      const n = at.name.toLowerCase()
      if (n === 'xlink:href' && el.tagName.toLowerCase() === 'image') {
        const u = resolveSrc(at.value)
        el.removeAttribute(at.name)
        if (u) {
          const img = el.ownerDocument.createElement('img')
          img.src = u
          el.replaceWith(img)
        }
        continue
      }
      if (!KEEP_ATTRS.has(n)) el.removeAttribute(at.name)
    }
    const tag = el.tagName.toLowerCase()
    if (tag === 'img') {
      const src = el.getAttribute('src') || ''
      const u = resolveSrc(src)
      if (u) el.setAttribute('src', u)
      else el.remove()
    } else if (tag === 'a') {
      const href = el.getAttribute('href') || ''
      if (/^(https?:|mailto:)/i.test(href)) {
        el.setAttribute('target', '_blank')
        el.setAttribute('rel', 'noreferrer noopener')
      } else {
        const internal = resolveHref(href)
        el.removeAttribute('href')
        if (internal) el.setAttribute('data-lex-href', internal)
      }
    } else if (tag === 'svg') {
      // keep simple svg illustrations but drop anything scripted
      el.querySelectorAll('script,foreignObject').forEach((n) => n.remove())
    }
  })
}

const mime = (path: string) => {
  const ext = path.split('.').pop()?.toLowerCase() || ''
  return ({
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
    svg: 'image/svg+xml', webp: 'image/webp', avif: 'image/avif',
    otf: 'font/otf', ttf: 'font/ttf', woff: 'font/woff', woff2: 'font/woff2',
  } as Record<string, string>)[ext] || 'application/octet-stream'
}

const dirname = (p: string) => p.replace(/[^/]*$/, '')
function resolvePath(base: string, rel: string) {
  if (!rel) return ''
  if (/^[a-z]+:/i.test(rel)) return rel
  const parts = (dirname(base) + rel.split('#')[0]).split('/')
  const out: string[] = []
  for (const p of parts) {
    if (p === '.' || p === '') { if (out.length === 0 && p === '') continue; continue }
    if (p === '..') out.pop()
    else out.push(p)
  }
  return out.join('/')
}

/* ----------------------------- EPUB ----------------------------- */

export async function loadEpub(blob: Blob): Promise<FlowDoc> {
  const zip = await JSZip.loadAsync(blob)
  const urls: string[] = []
  const parser = new DOMParser()

  const readXml = async (path: string) => {
    const f = zip.file(path)
    if (!f) return null
    const txt = await f.async('text')
    return parser.parseFromString(txt, 'application/xhtml+xml')
  }

  // 1. container -> opf
  const container = await readXml('META-INF/container.xml')
  let opfPath = container?.querySelector('rootfile')?.getAttribute('full-path') || ''
  if (!opfPath) {
    const guess = Object.keys(zip.files).find((k) => k.endsWith('.opf'))
    if (!guess) throw new Error('Not a valid EPUB: no package document found')
    opfPath = guess
  }
  const opf = await readXml(opfPath)
  if (!opf) throw new Error('Could not read the EPUB package document')

  const g = (sel: string) => opf.querySelector(sel)?.textContent?.trim() || undefined
  const meta = {
    title: g('metadata > *|title') || g('title'),
    author: g('metadata > *|creator') || g('creator'),
    publisher: g('metadata > *|publisher') || g('publisher'),
    year: (g('metadata > *|date') || g('date') || '').slice(0, 4) || undefined,
    isbn: (Array.from(opf.querySelectorAll('identifier')).map((n) => n.textContent || '').find((t) => /\d{9,}/.test(t)) || '').replace(/^urn:isbn:/i, '') || undefined,
    language: g('language'),
    description: g('description'),
  }

  // 2. manifest
  interface Item { id: string; href: string; type: string; props: string }
  const manifest = new Map<string, Item>()
  const byHref = new Map<string, Item>()
  opf.querySelectorAll('manifest > item').forEach((el) => {
    const it: Item = {
      id: el.getAttribute('id') || '',
      href: resolvePath(opfPath, el.getAttribute('href') || ''),
      type: el.getAttribute('media-type') || '',
      props: el.getAttribute('properties') || '',
    }
    manifest.set(it.id, it)
    byHref.set(it.href, it)
  })

  // 3. resources -> blob urls
  const resourceUrl = new Map<string, string>()
  await Promise.all(
    Array.from(manifest.values())
      .filter((it) => /^image\//.test(it.type) || /^font\//.test(it.type) || /octet-stream/.test(it.type) && /\.(png|jpe?g|gif|svg|webp)$/i.test(it.href))
      .map(async (it) => {
        const f = zip.file(it.href)
        if (!f) return
        try {
          const b = await f.async('blob')
          const u = URL.createObjectURL(new Blob([b], { type: it.type || mime(it.href) }))
          resourceUrl.set(it.href, u)
          urls.push(u)
        } catch { /* skip */ }
      }),
  )

  // 4. spine
  const spineIds = Array.from(opf.querySelectorAll('spine > itemref'))
    .filter((el) => el.getAttribute('linear') !== 'no' || true)
    .map((el) => el.getAttribute('idref') || '')
  const spine = spineIds.map((id) => manifest.get(id)).filter(Boolean) as Item[]

  const hrefToSection = new Map<string, number>()
  spine.forEach((it, i) => hrefToSection.set(it.href, i))

  // 5. sections
  const sections: FlowSection[] = []
  for (let i = 0; i < spine.length; i++) {
    const it = spine[i]
    const f = zip.file(it.href)
    if (!f) { sections.push({ id: `s${i}`, href: it.href, html: '' }); continue }
    let raw = ''
    try { raw = await f.async('text') } catch { /* skip */ }
    let doc: Document
    try { doc = parser.parseFromString(raw, 'application/xhtml+xml') } catch { doc = parser.parseFromString(raw, 'text/html') }
    if (doc.querySelector('parsererror')) doc = parser.parseFromString(raw, 'text/html')
    const body = doc.body || doc.documentElement
    if (!body) { sections.push({ id: `s${i}`, href: it.href, html: '' }); continue }
    sanitizeInto(
      body,
      (href) => {
        if (!href) return null
        const [p, hash] = href.split('#')
        const target = p ? resolvePath(it.href, p) : it.href
        const si = hrefToSection.get(target)
        if (si == null) return null
        return hash ? `${si}#${hash}` : String(si)
      },
      (src) => (src ? resourceUrl.get(resolvePath(it.href, src)) || null : null),
    )
    const title = squish(body.querySelector('h1,h2,h3,h4')?.textContent || '').slice(0, 90) || undefined
    sections.push({ id: `s${i}`, href: it.href, title, html: body.innerHTML })
  }

  // 6. toc — epub3 nav first, then ncx
  let toc: Outline[] = []
  const navItem = Array.from(manifest.values()).find((it) => it.props.includes('nav'))
  if (navItem) {
    const nav = await readXml(navItem.href)
    const olRoot = nav && (Array.from(nav.querySelectorAll('nav')).find((n) => (n.getAttribute('epub:type') || n.getAttribute('type') || '').includes('toc')) || nav.querySelector('nav'))
    const parseOl = (ol: Element | null): Outline[] => {
      if (!ol) return []
      return Array.from(ol.children)
        .filter((li) => li.tagName.toLowerCase() === 'li')
        .map((li) => {
          const a = li.querySelector(':scope > a, :scope > span')
          const href = a?.getAttribute('href') || ''
          const target = href ? resolvePath(navItem.href, href) : ''
          const kids = parseOl(li.querySelector(':scope > ol'))
          return {
            title: squish(a?.textContent || 'Untitled'),
            href: href.includes('#') ? `${hrefToSection.get(target) ?? ''}#${href.split('#')[1]}` : String(hrefToSection.get(target) ?? ''),
            page: hrefToSection.get(target),
            children: kids.length ? kids : undefined,
          } as Outline
        })
    }
    toc = parseOl(olRoot?.querySelector('ol') || null)
  }
  if (!toc.length) {
    const ncxItem = Array.from(manifest.values()).find((it) => it.type.includes('ncx') || it.href.endsWith('.ncx'))
    if (ncxItem) {
      const ncx = await readXml(ncxItem.href)
      const parseNav = (parent: Element | Document | null): Outline[] => {
        if (!parent) return []
        return Array.from(parent.children)
          .filter((n) => n.tagName.toLowerCase().endsWith('navpoint'))
          .map((np) => {
            const label = squish(np.querySelector('navLabel > text, text')?.textContent || 'Untitled')
            const src = np.querySelector('content')?.getAttribute('src') || ''
            const target = src ? resolvePath(ncxItem.href, src) : ''
            const kids = parseNav(np)
            return {
              title: label,
              href: src.includes('#') ? `${hrefToSection.get(target) ?? ''}#${src.split('#')[1]}` : String(hrefToSection.get(target) ?? ''),
              page: hrefToSection.get(target),
              children: kids.length ? kids : undefined,
            } as Outline
          })
      }
      toc = parseNav(ncx?.querySelector('navMap') || null)
    }
  }
  if (!toc.length) {
    toc = sections.map((s, i) => ({ title: s.title || `Section ${i + 1}`, page: i, href: String(i) }))
  }

  // 7. cover
  let cover: string | undefined
  const coverItem =
    Array.from(manifest.values()).find((it) => it.props.includes('cover-image')) ||
    manifest.get(opf.querySelector('metadata > meta[name="cover"]')?.getAttribute('content') || '') ||
    Array.from(manifest.values()).find((it) => /^image\//.test(it.type) && /cover/i.test(it.href))
  if (coverItem) {
    const f = zip.file(coverItem.href)
    if (f) {
      try {
        const b64 = await f.async('base64')
        cover = `data:${coverItem.type || mime(coverItem.href)};base64,${b64}`
      } catch { /* skip */ }
    }
  }

  return { sections, toc, cover, meta, urls }
}

/* ----------------------------- DOCX ----------------------------- */

export async function loadDocx(blob: Blob): Promise<FlowDoc> {
  const mammoth = await import('mammoth/mammoth.browser')
  const buf = await blob.arrayBuffer()
  const result = await (mammoth as any).convertToHtml(
    { arrayBuffer: buf },
    {
      styleMap: [
        "p[style-name='Title'] => h1.title:fresh",
        "p[style-name='Subtitle'] => h2.subtitle:fresh",
        "p[style-name='Quote'] => blockquote:fresh",
        "p[style-name='Intense Quote'] => blockquote.intense:fresh",
        'comment-reference => sup',
      ],
      includeDefaultStyleMap: true,
    },
  )
  const html: string = result.value || ''
  const holder = document.createElement('div')
  holder.innerHTML = html
  sanitizeInto(holder, () => null, (s) => s)

  // one continuous document, navigated by its headings
  const firstHeading = squish(holder.querySelector('h1.title, h1, h2')?.textContent || '') || undefined
  const subtitle = squish(holder.querySelector('h2.subtitle')?.textContent || '') || undefined
  const heads = Array.from(holder.querySelectorAll('h1,h2,h3,h4'))
  heads.forEach((h, i) => h.setAttribute('id', `h-${i}`))
  const toc = nestHeadings(heads.map((h) => ({
    level: Number(h.tagName[1]),
    title: squish(h.textContent || '') || 'Untitled',
    href: `0#${h.id}`,
    page: 0,
  })))

  return {
    sections: [{ id: 's0', title: firstHeading, html: holder.innerHTML }],
    toc,
    meta: { title: firstHeading, description: subtitle },
    urls: [],
  }
}

/** turn a flat list of headings into a tree using their levels */
function nestHeadings(flat: { level: number; title: string; href: string; page: number }[]): Outline[] {
  const root: Outline[] = []
  const stack: { level: number; node: Outline }[] = []
  for (const h of flat) {
    const node: Outline = { title: h.title, href: h.href, page: h.page }
    while (stack.length && stack[stack.length - 1].level >= h.level) stack.pop()
    if (!stack.length) root.push(node)
    else {
      const parent = stack[stack.length - 1].node
      ;(parent.children ||= []).push(node)
    }
    stack.push({ level: h.level, node })
  }
  return root
}

/* ------------------------- MD / TXT / HTML ------------------------- */

export async function loadMarkdown(blob: Blob): Promise<FlowDoc> {
  const { marked } = await import('marked')
  const src = await readText(blob)
  const html = await marked.parse(src, { gfm: true, breaks: false })
  const holder = document.createElement('div')
  holder.innerHTML = html as string
  sanitizeInto(holder, () => null, (s) => s)
  const heads = Array.from(holder.querySelectorAll('h1,h2,h3,h4'))
  heads.forEach((h, i) => h.setAttribute('id', `h-${i}`))
  const toc = nestHeadings(heads.map((h) => ({
    level: Number(h.tagName[1]), title: squish(h.textContent || '') || 'Untitled', href: `0#${h.id}`, page: 0,
  })))
  const title = squish(holder.querySelector('h1')?.textContent || '') || undefined
  return { sections: [{ id: 's0', html: holder.innerHTML, title }], toc, meta: { title }, urls: [] }
}

export async function loadTxt(blob: Blob): Promise<FlowDoc> {
  const src = await readText(blob)
  const paras = src.replace(/\r\n/g, '\n').split(/\n{2,}/)
  const html = paras
    .map((p) => {
      const t = p.trim()
      if (!t) return ''
      // treat ALL-CAPS short lines and "Chapter N" as headings
      if (/^(chapter|part|book|section)\b/i.test(t) && t.length < 70) return `<h2>${escapeHtml(t)}</h2>`
      if (t.length < 70 && t === t.toUpperCase() && /[A-Z]/.test(t)) return `<h3>${escapeHtml(t)}</h3>`
      return `<p>${escapeHtml(t).replace(/\n/g, '<br>')}</p>`
    })
    .join('\n')
  const holder = document.createElement('div')
  holder.innerHTML = html
  const toc: Outline[] = []
  holder.querySelectorAll('h2,h3').forEach((h, i) => {
    const id = `h-${i}`
    h.setAttribute('id', id)
    toc.push({ title: squish(h.textContent || ''), page: 0, href: `0#${id}` })
  })
  return { sections: [{ id: 's0', html: holder.innerHTML }], toc, meta: {}, urls: [] }
}

export async function loadHtmlFile(blob: Blob): Promise<FlowDoc> {
  const src = await readText(blob)
  const doc = new DOMParser().parseFromString(src, 'text/html')
  const title = squish(doc.title || '')
  const body = doc.body || doc.documentElement
  sanitizeInto(body, () => null, (s) => (/^(https?:|data:)/i.test(s) ? s : null))
  const heads = Array.from(body.querySelectorAll('h1,h2,h3,h4'))
  heads.forEach((h, i) => h.setAttribute('id', `h-${i}`))
  const toc = nestHeadings(heads.map((h) => ({
    level: Number(h.tagName[1]), title: squish(h.textContent || '') || 'Untitled', href: `0#${h.id}`, page: 0,
  })))
  return { sections: [{ id: 's0', html: body.innerHTML, title }], toc, meta: { title: title || undefined }, urls: [] }
}

export async function loadFlowDoc(kind: DocKind, blob: Blob): Promise<FlowDoc> {
  switch (kind) {
    case 'epub': return loadEpub(blob)
    // loaded on demand: it drags in a WebAssembly rar decoder for .cbr
    case 'comic': return (await import('./comic')).loadComic(blob)
    case 'docx': return loadDocx(blob)
    case 'md': return loadMarkdown(blob)
    case 'html': return loadHtmlFile(blob)
    default: return loadTxt(blob)
  }
}

const BLOCKS = 'p,div,section,article,h1,h2,h3,h4,h5,h6,li,blockquote,pre,tr,figure,figcaption,br,hr,td,th'

/**
 * Plain text of every section, for the library-wide search index and
 * read-aloud. Block elements get a line break after them, otherwise a heading
 * runs straight into the paragraph below it and snippets read as gibberish
 * ("Osei'sCatalogueOsei had spent…").
 */
export function flowText(doc: FlowDoc): string[] {
  return doc.sections.map((s) => {
    const d = document.createElement('div')
    d.innerHTML = s.html
    d.querySelectorAll(BLOCKS).forEach((el) => {
      el.after(d.ownerDocument.createTextNode('\n'))
    })
    return (d.textContent || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
  })
}
