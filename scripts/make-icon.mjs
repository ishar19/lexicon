/**
 * Builds build/icon.icns without any image dependencies: the artwork is written
 * as a small vector PDF, rasterised by macOS `sips`, then packed with `iconutil`.
 *
 *   node scripts/make-icon.mjs
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import path from 'node:path'

const here = path.dirname(new URL(import.meta.url).pathname)
const root = path.resolve(here, '..')
const buildDir = path.join(root, 'build')
const work = path.join(buildDir, 'icon.iconset')
mkdirSync(buildDir, { recursive: true })
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

/* ------------------------------- artwork -------------------------------- */

const S = 1024
const inset = 96
const size = S - inset * 2
const r = 190
const k = r * 0.4477

const x0 = inset, y0 = inset, x1 = inset + size, y1 = inset + size

const squircle = [
  `${x0 + r} ${y0} m`,
  `${x1 - r} ${y0} l`,
  `${x1 - r + k} ${y0} ${x1} ${y0 + r - k} ${x1} ${y0 + r} c`,
  `${x1} ${y1 - r} l`,
  `${x1} ${y1 - r + k} ${x1 - r + k} ${y1} ${x1 - r} ${y1} c`,
  `${x0 + r} ${y1} l`,
  `${x0 + r - k} ${y1} ${x0} ${y1 - r + k} ${x0} ${y1 - r} c`,
  `${x0} ${y0 + r} l`,
  `${x0} ${y0 + r - k} ${x0 + r - k} ${y0} ${x0 + r} ${y0} c`,
  'h',
].join('\n')

// deep teal ground, ivory serif L, amber bookmark ribbon
const content = `q
0.071 0.278 0.259 rg
${squircle}
f
Q
q
${squircle}
W n
0.055 0.227 0.212 rg
${x0} ${y0} 96 ${size} re
f
1 1 1 rg
/GS1 gs
${x0} ${y1 - 150} ${size} 150 re
f
Q
q
0.961 0.776 0.271 rg
636 ${y1} m
726 ${y1} l
726 372 l
681 424 l
636 372 l
h
f
Q
BT
/F1 600 Tf
0.969 0.961 0.941 rg
1 0 0 1 258 330 Tm
(L) Tj
ET
`

const objs = {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
  3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${S} ${S}] /Resources << /Font << /F1 5 0 R >> /ExtGState << /GS1 6 0 R >> >> /Contents 4 0 R >>`,
  4: `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  5: '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>',
  6: '<< /Type /ExtGState /ca 0.055 >>',
}

let pdf = '%PDF-1.4\n'
const offsets = {}
for (const n of Object.keys(objs).map(Number).sort((a, b) => a - b)) {
  offsets[n] = pdf.length
  pdf += `${n} 0 obj\n${objs[n]}\nendobj\n`
}
const xref = pdf.length
const max = Math.max(...Object.keys(objs).map(Number)) + 1
pdf += `xref\n0 ${max}\n0000000000 65535 f \n`
for (let n = 1; n < max; n++) pdf += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`
pdf += `trailer\n<< /Size ${max} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`

const pdfPath = path.join(buildDir, 'icon-source.pdf')
writeFileSync(pdfPath, pdf, 'latin1')

/* ------------------------------ rasterise ------------------------------- */

const variants = [
  ['icon_16x16.png', 16], ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32], ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128], ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256], ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512], ['icon_512x512@2x.png', 1024],
]

for (const [name, px] of variants) {
  execFileSync('sips', [
    '-s', 'format', 'png',
    '-z', String(px), String(px),
    pdfPath, '--out', path.join(work, name),
  ], { stdio: 'ignore' })
}

execFileSync('iconutil', ['-c', 'icns', work, '-o', path.join(buildDir, 'icon.icns')])
// a plain png is handy for docs/readme and non-mac builds
execFileSync('sips', ['-s', 'format', 'png', '-z', '512', '512', pdfPath, '--out', path.join(buildDir, 'icon.png')], { stdio: 'ignore' })
rmSync(work, { recursive: true, force: true })

console.log('icon written:', path.join(buildDir, 'icon.icns'), existsSync(path.join(buildDir, 'icon.icns')) ? '✓' : '✗')
