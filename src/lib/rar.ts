/**
 * RAR extraction, for .cbr comics.
 *
 * The decoder is libarchive compiled to WebAssembly — chosen over the official
 * unrar library because that one's Emscripten glue builds its bindings with
 * `new Function`, which would have meant opening the app's Content-Security-
 * Policy to 'unsafe-eval' for the sake of one file format.
 *
 * Nothing here is imported until someone actually opens a rar, and the .wasm
 * itself is inlined into this chunk as base64 by a small Vite plugin: the
 * packaged app runs from file://, where fetching a sibling asset is blocked.
 */
import { ArchiveReader, libarchiveWasm } from 'libarchive-wasm'
import wasmBase64 from 'virtual:libarchive-wasm'

export interface RarEntry { name: string; bytes: Uint8Array }

let ready: ReturnType<typeof libarchiveWasm> | null = null
function decoder() {
  if (!ready) {
    const bin = atob(wasmBase64)
    const wasmBinary = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) wasmBinary[i] = bin.charCodeAt(i)
    ready = libarchiveWasm({ wasmBinary })
  }
  return ready
}

/**
 * Every file in `data` whose name `want` accepts, in the order the archive
 * stores them. Anything else is skipped without being copied out.
 */
export async function rarEntries(data: ArrayBuffer, want: (name: string) => boolean): Promise<RarEntry[]> {
  const mod = await decoder()
  const reader = new ArchiveReader(mod, new Int8Array(data))
  const out: RarEntry[] = []
  let encrypted = false
  let trouble: unknown

  // the loop is synchronous from here on, so nothing else can touch the heap
  try {
    for (const entry of reader.entries()) {
      if (entry.getFiletype() !== 'File') continue
      if (entry.isEncrypted()) { encrypted = true; continue }
      const name = entry.getPathname()
      if (!want(name)) continue
      const bytes = entry.readData()
      if (bytes?.length) out.push({ name, bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) })
    }
  } catch (e) {
    trouble = e
  } finally {
    if (encrypted || !out.length) encrypted = encrypted || reader.hasEncryptedData() === true
    reader.free()
  }

  // a damaged tail still leaves usable pages, so only a total failure is fatal
  if (!out.length) {
    if (encrypted) throw new Error('This comic is password-protected, and Lexicon cannot open encrypted archives.')
    if (trouble) throw new Error(`Could not read this RAR archive: ${(trouble as any)?.message || trouble}`)
  }
  return out
}
