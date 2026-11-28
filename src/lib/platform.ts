/**
 * One place that knows whether Lexicon is running as a Mac application or in a
 * browser tab. Everything else just asks for what it wants — pick files, save a
 * file, reveal something in Finder — and gets the native version when there is
 * one.
 */

export interface OpenedFile { file: File; path?: string; mtimeMs?: number }

interface Bridge {
  desktop: true
  platform: string
  ready(): Promise<{
    platform: string; version: string; packaged: boolean; userData: string
    fullscreen: boolean; openPaths: string[]
  }>
  pickFiles(): Promise<string[]>
  readFile(path: string): Promise<{ path: string; name: string; size: number; mtimeMs: number; data: Uint8Array }>
  statFile(path: string): Promise<{ exists: boolean; size?: number; mtimeMs?: number }>
  saveFile(o: { defaultName: string; data: Uint8Array; filters?: { name: string; extensions: string[] }[] }): Promise<{ saved: boolean; path?: string }>
  reveal(path: string): Promise<boolean>
  openExternal(url: string): Promise<boolean>
  relocate(name: string): Promise<string | null>
  confirm(o: { message: string; detail?: string; confirmLabel?: string; destructive?: boolean }): Promise<boolean>
  setTitle(t: string): void
  setTheme(dark: boolean): void
  setBadge(n: number): void
  pathForFile(f: File): string
  onCommand(fn: (c: { id: string; arg?: any }) => void): () => void
  onOpenPaths(fn: (paths: string[]) => void): () => void
  onFullscreen(fn: (v: boolean) => void): () => void
}

export const bridge: Bridge | undefined = (globalThis as any).lexicon
export const isDesktop = !!bridge?.desktop
export const isMacApp = isDesktop && bridge!.platform === 'darwin'

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  epub: 'application/epub+zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  text: 'text/plain',
  csv: 'text/csv',
  rtf: 'application/rtf',
  html: 'text/html',
  htm: 'text/html',
  xhtml: 'application/xhtml+xml',
  cbz: 'application/vnd.comicbook+zip',
  cbr: 'application/vnd.comicbook-rar',
}

const mimeFor = (name: string) => MIME[name.split('.').pop()?.toLowerCase() || ''] || 'application/octet-stream'

/** Read a file off disk into a File object the rest of the app can use. */
export async function fileFromPath(path: string): Promise<OpenedFile> {
  if (!bridge) throw new Error('Reading arbitrary paths needs the desktop app')
  const r = await bridge.readFile(path)
  const file = new File([new Uint8Array(r.data)], r.name, { type: mimeFor(r.name) })
  return { file, path: r.path, mtimeMs: r.mtimeMs }
}

/** Native open dialog on the desktop, an <input type=file> in a browser. */
export async function pickFiles(accept: string): Promise<OpenedFile[]> {
  if (bridge) {
    const paths = await bridge.pickFiles()
    const out: OpenedFile[] = []
    for (const p of paths) {
      try { out.push(await fileFromPath(p)) } catch { /* skip unreadable */ }
    }
    return out
  }
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.accept = accept
    input.onchange = () => resolve(Array.from(input.files || []).map((file) => ({ file })))
    input.click()
  })
}

/** Real path of a dropped file, when there is one. */
export const pathOfDrop = (f: File): string | undefined => {
  if (!bridge) return undefined
  const p = bridge.pathForFile(f)
  return p || undefined
}

export const fileStillThere = async (path?: string) => {
  if (!path || !bridge) return true
  const st = await bridge.statFile(path)
  return !!st.exists
}

export const relocateFile = async (name: string) => (bridge ? bridge.relocate(name) : null)

export const revealInFinder = async (path?: string) => {
  if (!path || !bridge) return false
  return bridge.reveal(path)
}

export const openExternal = (url: string) => {
  if (bridge) { bridge.openExternal(url); return }
  window.open(url, '_blank', 'noreferrer')
}

export const setWindowTitle = (title: string) => bridge?.setTitle(title)
export const setWindowTheme = (dark: boolean) => bridge?.setTheme(dark)
export const setDockBadge = (n: number) => bridge?.setBadge(n)

export const confirmNative = async (o: { message: string; detail?: string; confirmLabel?: string; destructive?: boolean }) =>
  bridge ? bridge.confirm(o) : window.confirm(`${o.message}\n\n${o.detail || ''}`)

const EXT_FILTERS: Record<string, { name: string; extensions: string[] }[]> = {
  md: [{ name: 'Markdown', extensions: ['md'] }],
  html: [{ name: 'Web page', extensions: ['html'] }],
  csv: [{ name: 'CSV', extensions: ['csv'] }],
  json: [{ name: 'JSON', extensions: ['json'] }],
  bib: [{ name: 'BibTeX', extensions: ['bib'] }],
  ris: [{ name: 'RIS', extensions: ['ris'] }],
}

/**
 * Save something the user asked for. A real Save dialog in the app; a download
 * in a browser. Returns true when the file was written.
 */
export async function saveAs(name: string, content: string | Blob, mime = 'text/plain'): Promise<boolean> {
  if (bridge) {
    const buf = typeof content === 'string'
      ? new TextEncoder().encode(content)
      : new Uint8Array(await content.arrayBuffer())
    const ext = name.split('.').pop()?.toLowerCase() || ''
    const r = await bridge.saveFile({ defaultName: name, data: buf, filters: EXT_FILTERS[ext] })
    return r.saved
  }
  const blob = typeof content === 'string' ? new Blob([content], { type: `${mime};charset=utf-8` }) : content
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
  return true
}

export const onDesktopCommand = (fn: (c: { id: string; arg?: any }) => void) => bridge?.onCommand(fn) ?? (() => {})
export const onOpenPaths = (fn: (paths: string[]) => void) => bridge?.onOpenPaths(fn) ?? (() => {})
export const onFullscreen = (fn: (v: boolean) => void) => bridge?.onFullscreen(fn) ?? (() => {})
export const desktopReady = () => bridge?.ready()
