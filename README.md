# Lexicon

A Mac app for the kind of reading where you argue with the book: PDF, EPUB,
Word, Markdown, text, HTML and comic archives, with annotation, side-by-side
notes and real cross-references between passages.

Local-first, and literally so — your documents stay where you keep them, your
highlights and notes live in the app's own store on this machine, and nothing is
uploaded anywhere. No account, no server, no telemetry.

## Install

```bash
npm install
npm run dist          # builds release/Lexicon-1.0.0-arm64.dmg + the .app
open release/         # drag Lexicon.app to /Applications
```

The build is unsigned (no Apple Developer certificate), so the first launch
needs **right-click → Open**, or `xattr -dr com.apple.quarantine /Applications/Lexicon.app`.
For an Intel or universal build: `npm run dist:universal`.

```bash
npm run app           # development: vite + Electron with hot reload
npm run app:prod      # run the built bundle in Electron without packaging
npm run dev           # browser-only mode at http://localhost:5180
npm run icon          # regenerate build/icon.icns from the vector source
```

Sample documents to try are in `samples/` (one of each supported format).

## The Mac app, specifically

- **Documents are read where they live.** Importing a file records its path, not
  a copy — 4 GB of PDFs in your Dropbox stay one copy of 4 GB. If a file moves,
  the reader says so and offers *Locate…*, which relinks it with every
  annotation intact.
- **Open With / double-click** works for PDF, EPUB, DOCX, MD, TXT, HTML, CBZ and
  CBR, plus the File ▸ Open Recent menu and dropping files on the Dock icon.
- **A real menu bar** — File, Edit, Annotate, View, Go — wired to the same
  actions as the command palette, with proper accelerators (⌘1–⌘8 highlight in a
  colour, ⌘⌥L starts a cross-reference, ⌘⇧S exports, ⌘⇧R reveals the original in
  Finder).
- **Native dialogs** for opening, saving exports and locating moved files;
  external links open in your browser, never inside the app.
- Hidden-inset title bar, draggable toolbar, remembered window size and
  position, dark-mode-aware window chrome, Reveal in Finder, and the library
  folder is one menu item away (Help ▸ Show the Library Folder).
- Your work lives in `~/Library/Application Support/Lexicon` — back it up with
  File ▸ Back Up Library, or copy that folder.

The same code also runs as a plain web app (`npm run dev`), where files are
copied into browser storage instead, since a web page has no filesystem.

---

## What it does

### Reading
- **PDF** — continuous scroll, virtualised page rendering, real text layer
  (selectable, searchable), two-page spread, rotation, fit-width / fit-page /
  stepped zoom, thumbnails, embedded outline, working internal + external links,
  encrypted-file password prompt.
- **EPUB** — the archive is unpacked in the browser (spine, manifest, nav/NCX
  table of contents, embedded images, cover, Dublin Core metadata) and rendered
  in Lexicon's own typography rather than the publisher's stylesheet.
- **DOCX** — converted to clean HTML, styles mapped (title, subtitle, quote,
  headings), read as one continuous document with a nested heading outline.
- **Markdown / text / HTML** — GFM markdown with tables and code, plain text
  with chapter detection, sanitised HTML.
- **Comics (CBZ / CBR)** — the archive is unpacked in the app (zip directly, rar
  through a WebAssembly build of libarchive that needs no `eval`, so the strict
  Content-Security-Policy stays), pages ordered the way a human would read the
  file names, the first page becomes the cover, and `ComicInfo.xml` fills in
  series, issue, writer, year and summary. The extension is a hint, not a
  promise: a .cbr holding a zip opens anyway.
- Four themes (paper, sepia, graphite, nocturne), adjustable text size, line
  height and column measure, dark page mode, focus mode, a reading ruler,
  continuous or section-at-a-time paging, and read-aloud with sentence
  highlighting.
- Reading position, progress and time-on-page are remembered per document.

### Annotating
- Highlight, underline, strikethrough in eight colours; freehand ink on PDFs;
  **area capture** that snapshots a region of a page *and* extracts the text
  underneath it; bookmarks; notes attached to any passage.
- Selection toolbar: mark, mark-and-annotate, copy, copy-with-citation, find in
  document, read from here, look up, send the quote to the open note, or start a
  cross-reference.
- Tags on highlights, notes and documents; starred highlights; filter the
  annotation list by colour, tag, "has a note", or starred.
- Selections spanning several pages or chapters become one annotation per page.

### Undo
- **⌘Z / ⌘⇧Z** across the library, not just text fields: highlights, colour and
  note edits, tags, references, deletions and removed documents all step back.
- Inside a text field ⌘Z is the field's own undo, so typing behaves normally —
  the app-level history only takes over outside an editor.
- Related changes collapse into one step: a burst of typing in a note is one
  undo, and a selection that spans two pages undoes as a single highlight.
- Deleting a highlight or a note also offers Undo in its toast, and undoing a
  deletion brings back the references that were attached to it.
- History is per session (it is not written to disk), holds 150 steps, and
  reading position, progress and timers never occupy a step.

### Notes, side by side
- A resizable notes pane sits beside the text (or in the left rail) and stays
  open while you read.
- Markdown editor with a formatting toolbar, live preview or split view, tasks,
  tables, autosave.
- A note can be **pinned to a position** in a document, so it can be jumped to
  like a bookmark.
- Notes can be document-scoped or standalone.

### References — the point of the whole thing
Three ways to connect things, all of them two-directional:

| Form | Meaning |
| --- | --- |
| `((highlight-id))` | cites a passage; renders as a clickable quote chip |
| `[[Note title]]` | links to another note, creating it if it doesn't exist |
| `{{document-id}}` | links to a whole document |

- Explicit typed references (`relates to`, `supports`, `contradicts`, `cites`,
  `defines`, `expands on`, `answers`, `question for`) between any two of:
  a passage, a note, a document — including **across documents**.
- Press `L` on a selection, then click the target: the reference is made.
- Every highlight and note shows its incoming and outgoing references, and
  following one jumps straight to the passage, loading the other document if
  needed.
- A force-directed **reference map** of the whole library: documents, the
  passages you marked in them, your notes, and every connection — solved in one
  pass and auto-fitted to the window, drag to rearrange, double-click to open.

### Citations
- APA 7, MLA 9, Chicago, Harvard and IEEE, generated from per-document metadata
  (author, year, publisher, journal, volume, pages, edition, DOI, ISBN, URL).
- Copy a quote with its in-text citation in one keystroke. Non-paginated
  documents are cited by section title instead of a fabricated page number.
- Export BibTeX, RIS or CSL-JSON for one document or the whole library.
  DOIs found in a PDF's opening pages are picked up automatically.

### Finding things
- In-document search with match-case / whole-word / regex, hits grouped by
  page, painted in the text as you step through them.
- Library-wide search across every document's full text, every highlight, every
  note and all metadata.
- Command palette (`⌘K`) over documents, notes, highlights, the table of
  contents and every command.

### Getting your work out
- Export annotations as Markdown (quotes, notes, locators, tags, references and
  citations), HTML, CSV or JSON.
- Back up annotations/notes/references as JSON, or a full archive that includes
  the original files; restore either.
- Download the original file back out of storage at any time.

---

## Keyboard

| | |
| --- | --- |
| `⌘Z` / `⌘⇧Z` | undo / redo — highlights, notes, references, deletions |
| `⌘K` / `⌘F` | command palette / find in document |
| `1`–`8` | highlight the selection in colour 1–8 |
| `N` / `L` / `B` / `C` | annotate · start a reference · bookmark · copy with citation |
| `H U S A D E V` | highlight, underline, strike, area, draw, erase, select |
| `⌘⇧N` / `⌘⇧E` | new note / toggle the notes pane |
| `F` / `R` / `T` | focus mode / reading ruler / cycle theme |
| `←` `→` `G G` | previous page · next page · jump to the start |
| `⌘+` `⌘-` `⌘0` | zoom in, out, fit width |

Full list under *Shortcuts* in the status bar.

---

## How it is put together

```
electron/
  main.cjs        window, menus, Finder integration, native dialogs
  menu.cjs        the menu bar; every item is a command id sent to the renderer
  preload.cjs     the only bridge to the machine (no node in the renderer)
src/
  lib/
    types.ts        data model (documents, anchors, annotations, notes, links)
    db.ts           IndexedDB: blobs, metadata, annotations, notes, links, text
    store.ts        zustand store; every mutation writes through to IndexedDB
    anchors.ts      turning selections into durable anchors, and back again
    pdf.ts          pdf.js setup, text/outline/link/metadata extraction
    flow.ts         EPUB / DOCX / MD / TXT / HTML → sections + table of contents
    comic.ts        CBZ / CBR → one section per page image, ComicInfo metadata
    rar.ts          libarchive-in-WebAssembly, loaded only when a .cbr is opened
    importers.ts    ingest a file: metadata, cover, full-text index
    search.ts       in-document and library-wide search
    citations.ts    APA / MLA / Chicago / Harvard / IEEE, BibTeX, RIS, CSL-JSON
    exporter.ts     Markdown / HTML / CSV / JSON export, backup and restore
    md.ts           note markdown with [[wiki]], ((cite)) and {{doc}} tokens
    tts.ts          read-aloud
    platform.ts     native vs browser: file pickers, save dialogs, Finder
    desktop.ts      menu commands, files opened from Finder, window title
    docfile.ts      reading a document from disk, and recovering when it moved
  components/
    reader/PdfView.tsx    canvas + text layer + annotation overlay + ink/area
    reader/FlowView.tsx   one reflowable reader for every non-PDF format
    panels/               contents, pages, annotations, search, notes, refs, info
    GraphView.tsx         the reference map
```

**Anchoring** is the interesting part. PDF annotations store the page plus
normalised rectangles and the quoted text. Reflowable annotations store
`(section, character range)` over the section's `textContent` — which is
unaffected by the `<span>`s injected to paint highlights, so painting can never
invalidate an anchor. Both kinds also store the quote with 48 characters of
context on each side, so if a document is re-parsed or replaced, anchors
re-attach by matching the quote (whitespace- and punctuation-tolerant, scored by
surrounding context) instead of silently pointing at the wrong words.

## Notes and limits

- Built for Apple Silicon by default; `npm run dist:universal` covers Intel.
  The bundle is unsigned and un-notarised, so macOS asks once on first launch.
- Scanned PDFs with no text layer can still take area captures, ink and notes —
  Lexicon says so at import time — but not text highlights. There is no OCR.
- Annotations are keyed to the document, not to the file, so replacing a file
  with a newer copy keeps them: they re-anchor by their stored quotes.
- Read-aloud uses the system speech synthesiser; available voices vary.
- In browser mode the library lives in site storage, so clearing site data
  clears it. Back up from Settings ▸ Storage either way.
- The main process has three env-gated test aids (`LEXICON_SHOT`,
  `LEXICON_TEST_OPEN`, `LEXICON_TEST_EVAL`) used to verify the app end to end
  without a human clicking; they do nothing unless those variables are set.
