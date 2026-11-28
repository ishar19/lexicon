export type DocKind = 'pdf' | 'epub' | 'docx' | 'md' | 'txt' | 'html' | 'comic'

export interface Rect { x: number; y: number; w: number; h: number }

/** How an annotation is pinned to a location in a document. */
export type AnchorKind = 'pdf-text' | 'pdf-area' | 'pdf-ink' | 'dom' | 'epub'

export interface Anchor {
  kind: AnchorKind
  /** 1-based page for pdf anchors */
  page?: number
  /** normalized (0..1) rects relative to the page/box */
  rects?: Rect[]
  /** epub CFI */
  cfi?: string
  /** DOM path: child-index path from the content root, e.g. "4/1/0" */
  path?: string
  offset?: number
  endPath?: string
  endOffset?: number
  /** text-quote fallback so anchors survive re-flow / re-render */
  quote?: string
  prefix?: string
  suffix?: string
  /** 0..1 position in the document, used for ordering */
  progress?: number
  /** human readable locator, e.g. "p. 42" or "ch. 3" */
  label?: string
}

export type AnnType = 'highlight' | 'underline' | 'strike' | 'box' | 'ink' | 'note' | 'bookmark'

export interface InkStroke { pts: number[]; color: string; width: number }

export interface Annotation {
  id: string
  docId: string
  type: AnnType
  color: string
  anchor: Anchor
  /** the quoted document text */
  text: string
  /** the user's comment, markdown */
  note: string
  tags: string[]
  /** dataURL snapshot for area annotations */
  image?: string
  ink?: InkStroke[]
  createdAt: number
  updatedAt: number
  favorite?: boolean
}

export interface Note {
  id: string
  /** null = a standalone note not bound to a document */
  docId: string | null
  title: string
  body: string
  tags: string[]
  createdAt: number
  updatedAt: number
  pinned?: boolean
  /** optional attach point inside a document */
  anchor?: Anchor
}

export type RefTargetType = 'annotation' | 'note' | 'doc'
export interface RefTarget { type: RefTargetType; id: string; docId?: string | null }

export const LINK_KINDS = [
  'relates to',
  'supports',
  'contradicts',
  'cites',
  'defines',
  'expands on',
  'answers',
  'question for',
] as const
export type LinkKind = (typeof LINK_KINDS)[number]

export interface Link {
  id: string
  from: RefTarget
  to: RefTarget
  kind: string
  note?: string
  createdAt: number
}

export interface Outline {
  title: string
  /** pdf dest / epub href */
  dest?: any
  href?: string
  page?: number
  children?: Outline[]
}

export interface DocMeta {
  id: string
  title: string
  author?: string
  kind: DocKind
  fileName: string
  /** absolute path when the document is linked to a file on disk (desktop app) */
  path?: string
  mtimeMs?: number
  size: number
  addedAt: number
  openedAt?: number
  pageCount?: number
  cover?: string
  tags: string[]
  collections: string[]
  /** 0..1 */
  progress: number
  /** serialized reader position */
  location?: string
  publisher?: string
  year?: string
  doi?: string
  url?: string
  isbn?: string
  edition?: string
  journal?: string
  volume?: string
  pages?: string
  citeKey?: string
  starred?: boolean
  readingSeconds?: number
  /** extra notes on the document itself */
  abstract?: string
}

/** bump when text extraction changes, so old indexes get rebuilt on open */
export const TEXT_INDEX_VERSION = 2

export interface DocText {
  docId: string
  /** one entry per page (pdf) or per section (flow docs) */
  pages: string[]
  labels?: string[]
  v?: number
}

export interface Settings {
  theme: 'light' | 'dark' | 'sepia' | 'nocturne'
  pdfZoom: number | 'fit-width' | 'fit-page'
  fontSize: number
  lineHeight: number
  measure: number
  flowFont: 'serif' | 'sans'
  invertFlow: boolean
  spread: boolean
  showRuler: boolean
  rulerHeight: number
  defaultColor: string
  citationStyle: 'apa' | 'mla' | 'chicago' | 'harvard' | 'ieee'
  sidebarWidth: number
  notesWidth: number
  libraryView: 'grid' | 'list'
  autoOpenNotes: boolean
  ttsRate: number
  ttsVoice: string
  scrollMode: 'continuous' | 'page'
  smoothScroll: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'light',
  pdfZoom: 'fit-width',
  fontSize: 18,
  lineHeight: 1.65,
  measure: 680,
  flowFont: 'serif',
  invertFlow: false,
  spread: false,
  showRuler: false,
  rulerHeight: 34,
  defaultColor: 'yellow',
  citationStyle: 'apa',
  sidebarWidth: 292,
  notesWidth: 380,
  libraryView: 'grid',
  autoOpenNotes: true,
  ttsRate: 1,
  ttsVoice: '',
  scrollMode: 'continuous',
  smoothScroll: true,
}

export const PALETTE: Record<string, { hex: string; name: string }> = {
  yellow: { hex: '#f5c645', name: 'Yellow' },
  green: { hex: '#63c98a', name: 'Green' },
  blue: { hex: '#56a8f5', name: 'Blue' },
  pink: { hex: '#f07ba8', name: 'Pink' },
  purple: { hex: '#a78bfa', name: 'Purple' },
  orange: { hex: '#f59e5b', name: 'Orange' },
  red: { hex: '#ef6a6a', name: 'Red' },
  teal: { hex: '#2dd4bf', name: 'Teal' },
}

/** PDFs and comics are read (and counted) in pages; everything else in sections */
export const inPages = (kind?: DocKind) => kind === 'pdf' || kind === 'comic'

export const colorHex = (key: string) => PALETTE[key]?.hex ?? key ?? PALETTE.yellow.hex
