import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * The packaged app gets a strict Content-Security-Policy. It is injected only
 * for the production build so the dev server's websocket still works.
 */
const CSP = [
  "default-src 'self'",
  // 'wasm-unsafe-eval' lets the rar decoder behind .cbr compile its WebAssembly
  // module; it permits neither eval() nor inline script.
  "script-src 'self' blob: 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

const csp = () => ({
  name: 'lexicon-csp',
  transformIndexHtml: {
    order: 'post' as const,
    handler(html: string, ctx: any) {
      if (ctx.server) return html
      return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`)
    },
  },
})

/**
 * The rar decoder behind .cbr ships its WebAssembly as a separate .wasm file,
 * which it would normally fetch at runtime — impossible in the packaged app,
 * where the page is loaded from file:// and fetching a sibling file is blocked.
 * Inline the bytes as base64 instead, so the decoder gets its module from the
 * bundle.
 */
const libarchiveWasm = () => {
  const ID = 'virtual:libarchive-wasm'
  return {
    name: 'lexicon-libarchive-wasm',
    resolveId: (id: string) => (id === ID ? `\0${ID}` : null),
    load(id: string) {
      if (id !== `\0${ID}`) return null
      const file = createRequire(import.meta.url).resolve('libarchive-wasm/dist/libarchive.wasm')
      return `export default ${JSON.stringify(readFileSync(file).toString('base64'))}`
    },
  }
}

export default defineConfig({
  plugins: [react(), csp(), libarchiveWasm()],
  base: './',
  build: { target: 'esnext', chunkSizeWarningLimit: 4000 },
  optimizeDeps: { include: ['pdfjs-dist', 'epubjs', 'mammoth', 'marked', 'dompurify', 'libarchive-wasm'] },
  server: { port: 5180, open: false },
})
