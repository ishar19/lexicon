/**
 * Regenerate the sample comics in samples/ — a handful of drawn pages packed
 * into a .cbz (zip) and a .cbr (rar). The rar is written by hand, in the
 * "stored" method rar understands, because macOS ships no rar packer.
 *
 *   node scripts/make-comic-sample.mjs [outDir=samples]
 */
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import JSZip from 'jszip'

/* ------------------------------- crc32 ------------------------------- */
const TABLE = new Int32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  TABLE[n] = c
}
const crc32 = (buf, crc = 0) => {
  let c = ~crc
  for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return ~c >>> 0
}

/* -------------------------------- PNG -------------------------------- */
function png(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0
    rgb.subarray(y * width * 3, (y + 1) * width * 3).copy(raw, y * (width * 3 + 1) + 1)
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body))
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ])
}

/* ---------------------------- a comic page ---------------------------- */
const DIGITS = {
  0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '111', '001', '111'],
  4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'],
  8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'],
}

function page(n, W = 640, H = 960) {
  const buf = Buffer.alloc(W * H * 3, 0xf2)
  const put = (x, y, [r, g, b]) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return
    const i = (y * W + x) * 3
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b
  }
  const rect = (x0, y0, w, h, color, fill = true) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const edge = x < x0 + 3 || x >= x0 + w - 3 || y < y0 + 3 || y >= y0 + h - 3
        if (fill || edge) put(x, y, edge ? [26, 24, 22] : color)
      }
    }
  }
  const glyph = (d, x0, y0, s, color) => {
    DIGITS[d].forEach((row, ry) => [...row].forEach((on, rx) => {
      if (on === '1') rect(x0 + rx * s, y0 + ry * s, s, s, color, true)
    }))
  }

  rect(0, 0, W, H, [255, 253, 248])
  const hues = [[214, 232, 246], [246, 232, 214], [226, 244, 226], [240, 224, 240]]
  const layout = n === 1
    ? [[40, 40, W - 80, H - 80]]
    : [[40, 40, W - 80, 300], [40, 360, (W - 100) / 2, 280], [60 + (W - 100) / 2, 360, (W - 100) / 2, 280],
       [40, 660, W - 80, H - 700]]
  layout.forEach((r, i) => rect(r[0], r[1], r[2], r[3], hues[i % hues.length]))

  // the page number, big enough to read in a screenshot
  const s = n === 1 ? 22 : 10
  const digits = [...String(n)]
  const x0 = Math.round(W / 2 - (digits.length * 4 - 1) * s / 2)
  const y0 = n === 1 ? Math.round(H / 2 - 2.5 * s) : H - 190
  digits.forEach((d, i) => glyph(d, x0 + i * 4 * s, y0, s, [26, 24, 22]))
  return png(W, H, buf)
}

/* -------------------------------- RAR4 -------------------------------- */
/** a rar archive with every file stored uncompressed (method 0x30) */
function rar(files) {
  const parts = [Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00])]

  const block = (type, flags, body, addData) => {
    const head = Buffer.concat([Buffer.from([type]), u16(flags), u16(7 + body.length), body])
    const out = Buffer.concat([u16(crc32(head) & 0xffff), head])
    return addData ? Buffer.concat([out, addData]) : out
  }
  const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b }
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v >>> 0); return b }

  parts.push(block(0x73, 0x0000, Buffer.alloc(6)))             // archive header
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, 'latin1')
    const dt = new Date(2024, 0, 1, 12, 0, 0)
    const dos = ((dt.getFullYear() - 1980) << 25) | ((dt.getMonth() + 1) << 21) | (dt.getDate() << 16) |
      (dt.getHours() << 11) | (dt.getMinutes() << 5) | (dt.getSeconds() >> 1)
    const body = Buffer.concat([
      u32(data.length), u32(data.length), Buffer.from([0x03]), u32(crc32(data)), u32(dos),
      Buffer.from([20, 0x30]), u16(nameBuf.length), u32(0x81a4 << 0), nameBuf,
    ])
    parts.push(block(0x74, 0x8000, body, data))
  }
  parts.push(block(0x7b, 0x4000, Buffer.alloc(0)))             // end of archive
  return Buffer.concat(parts)
}

/* --------------------------------- run --------------------------------- */
const PAGES = 6
const files = []
for (let i = 1; i <= PAGES; i++) {
  files.push({ name: `pages/page-${String(i).padStart(2, '0')}.png`, data: page(i) })
}
const comicInfo = Buffer.from(`<?xml version="1.0"?>
<ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Series>The Marginal Notes</Series>
  <Number>1</Number>
  <Title>A Test of Panels</Title>
  <Writer>Lexicon Samples</Writer>
  <Publisher>Lexicon</Publisher>
  <Year>2024</Year>
  <PageCount>${PAGES}</PageCount>
  <LanguageISO>en</LanguageISO>
  <Summary>Six generated pages, used to check that comic archives open, page in order and carry their metadata.</Summary>
</ComicInfo>
`, 'utf8')
const all = [{ name: 'ComicInfo.xml', data: comicInfo }, ...files]

const out = process.argv[2] || 'samples'
writeFileSync(`${out}/the-marginal-notes-01.cbr`, rar(all))

const zip = new JSZip()
for (const f of all) zip.file(f.name, f.data)
writeFileSync(`${out}/the-marginal-notes-01.cbz`, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
console.log(`wrote ${PAGES}-page .cbz and .cbr to ${out}/`)
