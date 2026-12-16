// Membaca invoice (PDF teks / Excel / CSV) di browser, tanpa server dan tanpa biaya API (perintah Bos 2026-12-16).
// Hasilnya hanya USULAN: Bos selalu memeriksa dan bisa mengubah setiap isian sebelum disimpan.
// Gambar/foto dan PDF hasil scan tidak punya teks, jadi isiannya diketik manual sambil melihat pratinjau.

const MONTHS = {
  jan: 1, januari: 1, january: 1, feb: 2, februari: 2, february: 2, peb: 2, mar: 3, maret: 3, march: 3,
  apr: 4, april: 4, mei: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7,
  agu: 8, agt: 8, ags: 8, agus: 8, agustus: 8, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  okt: 10, oct: 10, oktober: 10, october: 10, nov: 11, nop: 11, november: 11, nopember: 11,
  des: 12, dec: 12, desember: 12, december: 12,
}
const pad = (n) => String(n).padStart(2, '0')
const iso = (y, m, d) => {
  y = +y; m = +m; d = +d
  if (y < 100) y += 2000
  if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null
  const t = new Date(y, m - 1, d)
  return t.getMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null
}

// Semua tanggal yang ada di sepotong teks, berurutan. Format Indonesia (hari dulu) diutamakan.
export function datesIn(s) {
  const out = []
  const str = String(s)
  const re = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})|(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?[\s-,]+(\d{4})|([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/g
  let m
  while ((m = re.exec(str))) {
    let d = null
    if (m[1]) d = iso(m[1], m[2], m[3])
    else if (m[4]) d = iso(m[6], m[5], m[4]) || iso(m[6], m[4], m[5])
    else if (m[7]) d = MONTHS[m[8].toLowerCase()] ? iso(m[9], MONTHS[m[8].toLowerCase()], m[7]) : null
    else if (m[10]) d = MONTHS[m[10].toLowerCase()] ? iso(m[12], MONTHS[m[10].toLowerCase()], m[11]) : null
    if (d) out.push(d)
  }
  return out
}

// Angka rupiah: "Rp 1.234.567", "1,234,567.00", "1.234.567,00". Nomor telepon/rekening (tanpa pemisah) dilewati.
export function amountsIn(s) {
  const out = []
  const re = /(?:rp\.?|idr)?\s*(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d{4,12}(?:[.,]\d{2})?)(?!\d)/gi
  let m
  while ((m = re.exec(String(s)))) {
    let t = m[1]
    const hasRp = /rp|idr/i.test(m[0])
    // Angka polos panjang tanpa "Rp" kemungkinan nomor resi/telepon/rekening.
    if (/^\d+$/.test(t) && !hasRp && t.length > 9) continue
    t = t.replace(/[.,](\d{1,2})$/, '') // buang sen
    const n = Number(t.replace(/[.,]/g, ''))
    if (n >= 1000) out.push(n)
  }
  return out
}

const VENDOR_HINTS = [
  [/lion\s*parcel|lionparcel|lion\s*express|PT\.?\s*Lion/i, 'Lion Parcel'],
  [/id\s*express|idexpress|idx\b|PT\.?\s*Inti\s*Global\s*Ekspres/i, 'ID Express'],
  [/si\s*cepat|sicepat/i, 'Sicepat'],
  [/indah\s*(cargo|logistik)/i, 'Indah Cargo'],
]
const L = {
  no: /(no(mor|\.)?\s*(invoice|inv|faktur|tagihan|bill)|invoice\s*(no|number|#)|bill\s*no|no\.?\s*dokumen)/i,
  due: /(jatuh\s*tempo|tgl\.?\s*jatuh|tanggal\s*jatuh|due\s*date|payment\s*due|batas\s*(waktu\s*)?(pembayaran|bayar)|bayar\s*sebelum|harap\s*dibayar|pay\s*before)/i,
  date: /(tanggal\s*(invoice|faktur|tagihan|terbit|dokumen)?|tgl\.?\s*(invoice|faktur|tagihan)?|invoice\s*date|date\s*of\s*issue|issued?\s*(date|on)|^date)/i,
  total: [
    /(grand\s*total|total\s*(yang\s*)?(harus\s*)?(di\s*)?bayar|jumlah\s*(yang\s*)?(harus\s*)?(di\s*)?bayar|total\s*tagihan|amount\s*due|balance\s*due|total\s*amount\s*due|sisa\s*tagihan)/i,
    /(total\s*(invoice|amount|keseluruhan|setelah\s*pajak)|jumlah\s*total|total\s*\(?(idr|rp)\)?)/i,
    /\btotal\b/i,
  ],
  term: /(termin|term|top|jangka\s*waktu)\D{0,20}(\d{1,3})\s*(hari|days?)/i,
  periode: /(periode|period|bulan|masa)\s*(tagihan|kiriman|pengiriman)?\s*:?/i,
}
const after = (line, re) => { const m = line.match(re); return m ? line.slice(m.index + m[0].length) : '' }

// lines: array of text lines (urutan dari atas ke bawah). vendors: daftar nama vendor yang sudah ada di Finance.
export function parseInvoice(lines, vendors = [], clients = []) {
  lines = lines.map((l) => String(l).replace(/\s+/g, ' ').trim()).filter(Boolean)
  const all = lines.join('\n')
  const r = { vendor: '', client_id: '', bill_no: '', tgl_invoice: '', due_date: '', periode: '', jumlah: 0, found: [] }

  for (const [re, name] of VENDOR_HINTS) if (re.test(all)) { r.vendor = vendors.find((v) => v.toLowerCase() === name.toLowerCase()) || name; break }
  if (!r.vendor) r.vendor = vendors.find((v) => v.length > 3 && all.toLowerCase().includes(v.toLowerCase())) || ''
  const cl = clients.find((c) => all.includes(c.id) || (c.name.length > 4 && all.toLowerCase().includes(c.name.toLowerCase())))
  if (cl) r.client_id = cl.id

  // Ambil nilai di baris label; bila kosong, di baris sesudahnya.
  const near = (re, pick, skip) => {
    for (let i = 0; i < lines.length; i++) {
      if (!re.test(lines[i]) || (skip && skip.test(lines[i]))) continue
      const v = pick(after(lines[i], re)) ?? pick(lines[i + 1] || '')
      if (v != null) return v
    }
    return null
  }

  r.due_date = near(L.due, (s) => datesIn(s)[0] ?? null) || ''
  r.tgl_invoice = near(L.date, (s) => datesIn(s)[0] ?? null, L.due) || ''
  if (r.due_date) r.found.push('jatuh tempo')
  if (!r.due_date && r.tgl_invoice) {
    const t = all.match(L.term)
    if (t) {
      const d = new Date(r.tgl_invoice + 'T00:00:00'); d.setDate(d.getDate() + Number(t[2]))
      r.due_date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
      r.found.push(`jatuh tempo = tanggal invoice + ${t[2]} hari`)
    }
  }

  r.bill_no = near(L.no, (s) => {
    const tok = s.replace(/^[\s:#.]+/, '').split(/\s{1,}/).find((w) => /\d/.test(w) && w.length >= 4 && !datesIn(w).length)
    return tok ? tok.replace(/[,;]+$/, '') : null
  }) || (all.match(/\b(INV[\w./-]*\d[\w./-]*)/i) || [])[1] || ''
  if (r.bill_no) r.found.push('nomor invoice')

  for (const re of L.total) {
    const v = near(re, (s) => { const a = amountsIn(s); return a.length ? Math.max(...a) : null })
    if (v) { r.jumlah = v; r.found.push('jumlah'); break }
  }
  if (!r.jumlah) { const a = amountsIn(all); if (a.length) { r.jumlah = Math.max(...a); r.found.push('jumlah (angka terbesar, cek lagi)') } }

  const pm = near(L.periode, (s) => {
    const d = datesIn(s); if (d.length) return d[d.length - 1].slice(0, 7)
    const m = s.match(/([A-Za-z]{3,9})\.?\s+(\d{4})/); return m && MONTHS[m[1].toLowerCase()] ? `${m[2]}-${pad(MONTHS[m[1].toLowerCase()])}` : null
  })
  r.periode = pm || ''
  return r
}

// ---------- ambil teks dari file -------------------------------------------------------------
async function pdfLines(file) {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise
  const lines = []
  for (let p = 1; p <= Math.min(doc.numPages, 5); p++) {
    const tc = await (await doc.getPage(p)).getTextContent()
    // Kelompokkan potongan teks per baris (posisi Y sama), lalu urutkan kiri ke kanan.
    const rows = []
    for (const it of tc.items) {
      if (!it.str?.trim()) continue
      const y = it.transform[5], x = it.transform[4]
      let row = rows.find((r) => Math.abs(r.y - y) < 3)
      if (!row) rows.push((row = { y, items: [] }))
      row.items.push({ x, s: it.str })
    }
    rows.sort((a, b) => b.y - a.y).forEach((r) => lines.push(r.items.sort((a, b) => a.x - b.x).map((i) => i.s).join('  ')))
  }
  return lines
}

async function sheetLines(file) {
  if (/\.csv$/i.test(file.name)) return (await file.text()).split(/\r?\n/).map((l) => l.split(/[;,\t]/).join('  '))
  const { readSheet } = await import('read-excel-file/universal-single-thread')
  const rows = await readSheet(file)
  const fmt = (v) => v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` : typeof v === 'number' ? (Number.isInteger(v) && v >= 1000 ? v.toLocaleString('id-ID') : String(v)) : String(v ?? '')
  return rows.slice(0, 400).map((r) => r.map(fmt).filter((x) => x.trim()).join('  '))
}

// Kembalikan { kind: 'pdf'|'excel'|'image'|'other', lines, text }.
export async function readInvoiceFile(file) {
  const n = file.name.toLowerCase()
  if (n.endsWith('.pdf') || file.type === 'application/pdf') { const lines = await pdfLines(file); return { kind: 'pdf', lines, text: lines.join('\n') } }
  if (/\.(xlsx|csv)$/.test(n)) { const lines = await sheetLines(file); return { kind: 'excel', lines, text: lines.join('\n') } }
  if (file.type.startsWith('image/')) return { kind: 'image', lines: [], text: '' }
  return { kind: 'other', lines: [], text: '' }
}
