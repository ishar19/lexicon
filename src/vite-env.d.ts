/// <reference types="vite/client" />

/** the inlined libarchive WebAssembly module, as base64 (see vite.config.ts) */
declare module 'virtual:libarchive-wasm' {
  const wasmBase64: string
  export default wasmBase64
}
