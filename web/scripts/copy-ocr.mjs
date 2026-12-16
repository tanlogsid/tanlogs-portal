// Menyalin mesin OCR (tesseract.js) ke public/ocr supaya dilayani dari domain sendiri (CSP 'self', tanpa CDN).
// Dipakai Dashboard Finance untuk membaca invoice hasil scan/foto (mis. ID Express). Dijalankan otomatis sebelum build/dev.
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const out = resolve(import.meta.dirname, '../public/ocr')
mkdirSync(out, { recursive: true })
const pkg = (name) => dirname(require.resolve(name + '/package.json'))
const files = [
  [pkg('tesseract.js') + '/dist/worker.min.js', 'worker.min.js'],
  ...['', 'simd-', 'relaxedsimd-'].map((v) => [`${pkg('tesseract.js-core')}/tesseract-core-${v}lstm.wasm.js`, `tesseract-core-${v}lstm.wasm.js`]),
  [pkg('@tesseract.js-data/eng') + '/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
]
for (const [from, to] of files) copyFileSync(from, resolve(out, to))
console.log('OCR disalin ke public/ocr (' + files.length + ' file)')
