// Tampilan bersama portal klien dan admin, disalin dari dashboard HTML asli
// (tab, kartu, tabel, peta, laci detail). Data berasal dari Supabase dan
// sudah disaring oleh RLS sebelum sampai ke sini.
// File ini TIDAK memuat aturan harga, tarif vendor, atau data internal apa pun;
// bagian khusus master ada di master.js dan hanya dibundel di admin.
import writeExcelFile from 'write-excel-file/browser'
import { readSheet } from 'read-excel-file/universal-single-thread'
import { vendorTariff, tariffDests, LION_SVC } from './tariff.js'
import { publishQuotes, kotaList, kecList, kelList, TERMS, idxKg, tolKg, isCargoSvc, INDAH } from './rates.js'
import { raporData, raporHtml, bulanLabel } from '../../supabase/functions/_shared/rapor.js'
import { loadPublik, KELAS_LABEL } from '../../supabase/functions/_shared/pembanding.js'

export const $ = (s) => document.querySelector(s)
export const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
export const rp = (n) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID')
export const fd = (d) => (d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–')
export const pdt = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-'); return new Date(+y, m - 1, +d) }
const pad = (n) => String(n).padStart(2, '0')
export const ymOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
export const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const ymLabel = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MN[m - 1]} ${y}` }
const ymRange = (ym) => { const [y, m] = ym.split('-').map(Number); return `1 – ${new Date(y, m, 0).getDate()} ${MN[m - 1]} ${y}` }
export const ymBounds = (ym) => { const [y, m] = ym.split('-').map(Number); return [`${ym}-01`, `${ym}-${pad(new Date(y, m, 0).getDate())}`] }
const safeUrl = (u) => (/^https?:\/\//i.test(String(u ?? '')) ? String(u) : '')

export const INS = 0.003
export const VN = ['Lion Parcel', 'ID Express', 'Sicepat']
export const ST = ['Pickup', 'Di gudang asal', 'Dalam perjalanan', 'Di hub tujuan', 'Kurir mengantar', 'Delivered (POD)']
export const IST = ['Menunggu Persetujuan', 'Menunggu Pembayaran', 'Menunggu Verifikasi', 'Lunas', 'Jatuh Tempo', 'Dibatalkan', 'Revisi Diminta', 'Direvisi']
export const stb = (s) => (s === 'Lunas' ? 'ok' : s === 'Jatuh Tempo' || s === 'Revisi Diminta' ? 'er' : ['Dibatalkan', 'Direvisi', 'Menunggu Persetujuan'].includes(s) ? 'in' : 'wa')
// Invoice yang masih berlaku untuk suatu periode (bukan yang dibatalkan atau sudah diganti revisi).
export const live = (x) => !['Dibatalkan', 'Direvisi'].includes(x.st)
export const bd = (s) => (s == 5 ? 'ok' : s == 4 ? 'in' : 'wa')
// Resi batal (Lion CNX, dll.) tidak punya tahap status sendiri (status tetap di tahap terakhir, kendala "Dibatalkan"):
// tampilkan sebagai "Dibatalkan" (perintah Bos 2026-12-18).
export const isCnx = (d) => d.st < 5 && /^Dibatalkan/.test(d.issue || '')
// Resi pengganti (perintah Bos 2026-12-18): API Lion tidak menautkan STT pengganti untuk CNX (ref_stt_number kosong),
// jadi dicocokkan di sini: klien sama, dikirim 0–7 hari sesudahnya, tidak batal, dan No Referensi sama (tanda baca
// diabaikan, mis. "JH…705E-PTHKM" = "JH…705E/PTHKM") atau No Referensi memuat nomor resi batal; cadangan: penerima + alamat sama.
let REP = null, REPsrc = null
const nref = (x) => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const repMap = () => {
  if (REPsrc === S.ALL) return REP
  REPsrc = S.ALL; REP = { to: {}, from: {} }
  const live = S.ALL.filter((d) => !isCnx(d)), used = new Set()
  const cnx = S.ALL.filter(isCnx).concat(S.CNX)
  const pick = (c, f) => live.find((n) => !used.has(n.awb) && n.cl === c.cl && n.vendor === c.vendor && n.awb !== c.awb && n.ymd >= c.ymd && n.ymd <= addDays(c.ymd, 7) && f(n))
  for (const c of cnx.sort((a, b) => a.awb.localeCompare(b.awb))) {
    const k = nref(c.ext)
    const n = pick(c, (n) => nref(n.ext).includes(nref(c.awb))) || (k && pick(c, (n) => nref(n.ext) === k)) || (c.rcv && pick(c, (n) => n.rcv === c.rcv && (n.addr || '') === (c.addr || '') && (!k || !nref(n.ext))))
    if (n) { used.add(n.awb); REP.to[c.awb] = n.awb; REP.from[n.awb] = c.awb }
  }
  return REP
}
const addDays = (ymd, n) => { const t = new Date(ymd + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10) }
// Resi batal disembunyikan dari semua hitungan (omzet, invoice, jumlah kiriman, analitik), tapi tetap tersimpan dan
// bisa dilihat lewat filter "Dibatalkan" di Pengiriman (pilihan Bos 2026-12-18).
export const splitCnx = (list) => { S.CNX = list.filter(isCnx); return list.filter((d) => !isCnx(d)) }
export const replTo = (d) => repMap().to[d.awb] || null
export const replFrom = (d) => repMap().from[d.awb] || null
export const stTxt = (d) => (isCnx(d) ? 'Dibatalkan' + (replTo(d) ? ', diganti ' + replTo(d) : '') : ST[d.st] + (replFrom(d) ? ' (pengganti ' + replFrom(d) + ')' : ''))
export const stBadge = (d) => `<span class="b ${isCnx(d) ? 'er' : bd(d.st)}">${isCnx(d) ? 'Dibatalkan' : ST[d.st]}</span>${replTo(d) ? `<br><small>Diganti <b>${e(replTo(d))}</b></small>` : replFrom(d) ? `<br><small style="color:var(--mu)">Pengganti ${e(replFrom(d))}</small>` : ''}`
const tkb = (s) => (s === 'Selesai' ? 'ok' : s === 'Baru' ? 'er' : 'wa')

// ---------- state ---------------------------------------------------------------
// U.role: 'm' master, 'c' klien/grup. U.cls: daftar klien yang boleh dipilih. U.cl: klien terpilih.
export const S = { sb: null, me: null, U: null, ALL: [], D: [], CNX: [], DC: [], CL: [], INV: [], PAY: [], TK: [], BK: [], ISS: [], QF: [], SC: {}, reload: null }
// Titik sambung untuk master.js. Untuk klien semuanya kosong.
export const X = {
  enrich: null, th: () => '', row: () => '', xr: () => ({}), tp: () => '', tabs: [],
  ivTop: () => '', ivInit: () => {}, invAdmin: null, invAdminInit: null, openDraft: null, shipAdmin: null, ivStatusCell: null, tkAdmin: null, mapIn: null,
}
export const cn = (id) => (S.CL.find((c) => c.id === id) || {}).nama || id
const sn = (id) => cn(id).replace(/^(PT|CV)\.? /, '')
export const sk = () => S.U.role === 'm' || S.U.cls.length > 1
export const tkNo = (t) => 'TKT-' + String(t.id).slice(0, 6).toUpperCase()

// Kolom yang ada di database (receiver_address baru ada setelah SQL 0038).
export const SHIPCOL = { addr: false }
export const mapShip = (r) => {
  if ('receiver_address' in r) SHIPCOL.addr = true
  const d = {
    cl: r.client_id, awb: r.awb, ext: r.external_no || '', date: pdt(r.ship_date), ymd: r.ship_date, vendor: r.vendor, svc: r.service || '',
    dst: r.destination || '', pv: r.province || '', w: Number(r.weight_kg) || 0, cost: Number(r.client_price) || 0, cp: Number(r.client_price) || 0,
    nv: Number(r.goods_value) || 0, ins: !!r.insured, insf: Number(r.insurance_fee) || 0, pkf: Number(r.packing_fee) || 0, st: r.status, rcv: r.receiver || '', addr: r.receiver_address || '', issue: r.issue || null,
    pod: safeUrl(r.pod), sla: Number(r.sla_days) || 0, dlv: r.delivered_at || null, made: r.created_at || null,
  }
  if (X.enrich) X.enrich(d, r)
  return d
}
export const mapInv = (x) => ({
  id: x.id, no: x.invoice_no, cl: x.client_id, ps: x.period_start, pe: x.period_end, ym: x.period_start.slice(0, 7), tot: Number(x.total), st: x.status,
  sc: !!x.service_charge, due: x.due_date, pdf: x.pdf_path, by: x.approved_by ? 'Klien' : 'Master', created: x.created_at, approved: x.approved_at,
  rnote: x.revision_note, rat: x.revision_requested_at, rreply: x.revision_reply, replaces: x.replaces,
  term: x.term_days, meterai: !!x.meterai, packq: x.packing_qty || 0, packa: Number(x.packing_amount) || 0, wrapq: x.wrapping_qty || 0, wrapa: Number(x.wrapping_amount) || 0, dorig: !!x.discount_on_original, dorig0: !!x.discount_on_original, dcb: !!x.discount_from_cashback, dcb0: !!x.discount_from_cashback, disc: Number(x.discount_amount) || 0, discp: Number(x.discount_pct) || 0, mtf: Number(x.meterai_fee) || 0, attach: !!x.attach_detail, published: x.published_at,
})
const prd = (v) => { const a = pdt(v.ps), b = pdt(v.pe); return a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear() ? `${a.getDate()}–${b.getDate()} ${MN[a.getMonth()]} ${a.getFullYear()}` : `${fd(a)} – ${fd(b)}` }

// Tagihan memakai harga dari database (cp), asuransi dari database (insf).
export const scr = (cl) => (S.SC[cl] ? 0.011 : 0)
export const calc = (l, cl) => Math.round(l.reduce((a, d) => a + d.cp + d.insf, 0) * (1 + scr(cl)) + l.reduce((a, d) => a + (d.pkf || 0), 0))
export const pj = (cl) => (S.CL.find((c) => c.id === cl) || {}).cut === 'PROJECT'
export const mo = (cl, ym) => S.ALL.filter((d) => d.cl === cl && ymOf(d.date) === ym)
export const mo2 = (cl, ym) => (pj(cl) ? mo(cl, ym).filter((d) => d.st === 5) : mo(cl, ym))
export const months = () => [...new Set(S.ALL.map((d) => ymOf(d.date)).concat(today().slice(0, 7)))].sort().reverse()

// Catat aktivitas tanpa perubahan data (login, unduh, ekspor) ke audit log di server.
export const logEv = (action, target, detail) => (S.sb ? S.sb.rpc('log_event', { p_action: action, p_target: target ?? null, p_detail: detail ?? null }).then(() => {}, () => {}) : Promise.resolve())

// ---------- toast & ekspor ---------------------------------------------------------
export const tst = (t) => {
  let el = document.getElementById('tst')
  if (!el) { el = document.createElement('div'); el.id = 'tst'; el.style.cssText = 'position:fixed;bottom:18px;left:50%;transform:translateX(-50%);background:#800020;color:#fff;padding:10px 16px;border-radius:8px;z-index:99;font-size:14px;max-width:90vw'; document.body.appendChild(el) }
  el.textContent = t; el.style.display = 'block'; clearTimeout(el.t); el.t = setTimeout(() => (el.style.display = 'none'), 4000)
}
const xr = (l) => l.map((d) => ({
  Resi: d.awb, 'No Referensi': d.ext || '', ...(sk() ? { Klien: cn(d.cl) } : {}), 'Nama Penerima': d.rcv || '', 'Alamat Penerima': d.addr || '', Tanggal: fd(d.date), Vendor: d.vendor, Layanan: d.svc, Tujuan: d.dst,
  'Berat (kg)': d.w, 'Harga klien': d.cost, ...X.xr(d), Asuransi: d.ins ? 'Ya' : 'Tidak', 'Nilai Barang': d.nv, Biaya: d.cost, Status: stTxt(d), 'Bukti POD': d.pod || '',
}))
const toRows = (objs) => { const h = Object.keys(objs[0] || { Resi: '' }); return [h, ...objs.map((o) => h.map((k) => o[k] ?? ''))] }
const bx = (g, n) => {
  $('#ex').onclick = async () => {
    const l = g(), nm = 'laporan-' + (typeof n === 'function' ? n() : n) + '.xlsx'
    try { await writeExcelFile(toRows(xr(l))).toFile(nm); logEv('export.excel', nm, { menu: cur, baris: l.length, klien: S.U.cl || 'semua' }); tst('Excel disimpan: ' + nm + ' (' + l.length + ' resi)') } catch (err) { tst('Unduhan gagal (' + (err?.message || err) + '). Gunakan Salin CSV.') }
  }
  $('#cp').onclick = () => {
    const csv = toRows(xr(g())).map((r) => r.map((v) => { const s = String(v); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }).join(',')).join('\n')
    logEv('export.csv', typeof n === 'function' ? n() : n, { menu: cur, baris: g().length, klien: S.U.cl || 'semua' })
    navigator.clipboard.writeText(csv).then(() => tst('CSV disalin'), () => tst('Gagal menyalin'))
  }
}

// ---------- tabel & grafik -----------------------------------------------------------
// Tanda "Baru" (perintah Bos 2026-12-18): resi yang masuk ke database hari ini (mis. dari impor email Lion pagi ini).
// Besoknya otomatis tidak dianggap baru lagi.
export const isNew = (d) => { if (!d.made) return false; const t = new Date(d.made); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}` === today() }
export const TH = () => `<tr><th>Resi</th><th>No Referensi</th>${sk() ? '<th>Klien</th>' : ''}<th>Penerima</th><th>Alamat penerima</th><th>Tanggal</th><th>Vendor</th><th>Layanan</th><th>Tujuan</th><th>Berat</th><th>Harga klien</th>${X.th()}<th>Asuransi</th><th>Status</th><th>Bukti POD</th></tr>`
export const rows = (l) => l.map((d) => `<tr class="r" data-a="${e(d.awb)}"><td><b>${e(d.awb)}</b>${isNew(d) ? ' <span class="b ok" title="Masuk hari ini">Baru</span>' : ''}</td><td>${e(d.ext) || '–'}</td>${sk() ? `<td>${e(cn(d.cl))}</td>` : ''}<td>${e(d.rcv) || '–'}</td><td style="white-space:normal;min-width:180px;max-width:280px">${e(d.addr) || '–'}</td><td>${fd(d.date)}</td><td>${e(d.vendor)}</td><td>${e(d.svc)}</td><td>${e(d.dst)}</td><td>${d.w} kg</td><td>${rp(d.cost)}</td>${X.row(d)}<td>${d.ins ? '<span class="b in">🛡 Dilindungi</span>' : '<span style="color:var(--mu)">–</span>'}</td><td>${stBadge(d)}</td><td>${d.pod ? `<a href="${e(d.pod)}" target="_blank" rel="noopener" data-stop>Lihat POD</a>` : '<span style="color:var(--mu)">–</span>'}</td></tr>`).join('')
export const cnt = (k, f) => { const o = {}; S.D.forEach((d) => { const v = f ? f(d) : d[k]; o[v] = (o[v] || 0) + 1 }); return Object.entries(o).sort((a, b) => b[1] - a[1]) }
export const bars = (a, n = 6) => { if (!a.length) return '<p style="color:var(--mu)">Belum ada data</p>'; const mx = a[0][1] || 1; return a.slice(0, n).map((x) => `<div class="bar"><span>${e(x[0] || '–')}</span><span><i style="width:${(x[1] / mx) * 100}%"></i></span><span>${x[1]}</span></div>`).join('') }
export const ag = (f) => { const o = {}; S.D.forEach((d) => (o[sn(d.cl)] = (o[sn(d.cl)] || 0) + f(d))); return o }
export const tp5 = (o, n = 5) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n)

// ---------- peta skematis ---------------------------------------------------------------
const GC = { Jakarta: [106.8, -6.2], Bandung: [107.6, -6.9], Surabaya: [112.7, -7.25], Medan: [98.7, 3.6], Makassar: [119.4, -5.1], Denpasar: [115.2, -8.65], Semarang: [110.4, -7], Balikpapan: [116.8, -1.25] }
const PV = { BANTEN: [106.1, -6.4], 'DI YOGYAKARTA': [110.4, -7.8], 'DKI JAKARTA': [106.8, -6.2], JAMBI: [103.6, -1.6], 'JAWA BARAT': [107.6, -6.9], 'JAWA TENGAH': [110.2, -7.3], 'JAWA TIMUR': [112.5, -7.6], LAMPUNG: [105.3, -5], RIAU: [101.7, 0.5], 'SUMATERA BARAT': [100.4, -0.9], 'SUMATERA SELATAN': [104, -3.3], 'SUMATERA UTARA': [98.7, 2.1] }
const CITY = { Tangerang: [106.6, -6.2], Bogor: [106.8, -6.6], 'Bogor Kabupaten': [106.8, -6.6], 'Bogor Kab': [106.8, -6.6], Bekasi: [107, -6.24], Cikarang: [107.15, -6.3], Sukabumi: [106.9, -6.9], Karawang: [107.3, -6.3], 'Bandung Selatan': [107.6, -7], Malang: [112.6, -8], Depok: [106.8, -6.4], Serang: [106.15, -6.12], Jogjakarta: [110.4, -7.8], Yogyakarta: [110.4, -7.8], Solo: [110.8, -7.57], Tasikmalaya: [108.2, -7.3], Cirebon: [108.55, -6.7], Cianjur: [107.15, -6.8], Garut: [107.9, -7.2], Pangandaran: [108.65, -7.7], Padang: [100.35, -0.95], Pelalawan: [102.2, 0.2], Samarinda: [117.15, -0.5], Makasar: [119.4, -5.1], Palembang: [104.75, -3], Pekanbaru: [101.45, 0.5], Tarakan: [117.6, 3.3], 'Kota Medan': [98.7, 3.6], Lampung: [105.26, -5.4], Pontianak: [109.3, 0], 'Pangkal Pinang': [106.1, -2.1], Batam: [104, 1.1], Palangkaraya: [113.9, -2.2], Paser: [116.2, -1.9], Banjarbaru: [114.8, -3.45], Banjarmasin: [114.6, -3.3], Lombok: [116.3, -8.6], Kendari: [122.5, -4], 'Tanjung Pinang': [104.45, 0.9] }
const px = (c) => [((GC[c][0] - 95) / 46) * 700, ((6 - GC[c][1]) / 17) * 270]
const tcase = (x) => String(x ?? '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
const pxd = (d) => { const dst = tcase(d.dst); if (GC[dst]) return px(dst); const l = CITY[dst] || PV[String(d.pv).toUpperCase()] || GC.Jakarta; return [((l[0] - 95) / 46) * 700, ((6 - l[1]) / 17) * 270] }
export const mapSvg = (d) => {
  const a = px('Jakarta'), b = pxd(d), f = d.st / 5, m = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
  return `<svg viewBox="0 0 700 270" style="width:100%;background:var(--bg);border-radius:10px;margin:8px 0"><line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="var(--mu)" stroke-width="2" stroke-dasharray="6 5"/><line x1="${a[0]}" y1="${a[1]}" x2="${m[0]}" y2="${m[1]}" stroke="var(--pr)" stroke-width="4"/>${Object.keys(GC).map((c) => { const p = px(c); return `<circle cx="${p[0]}" cy="${p[1]}" r="${c === tcase(d.dst) ? 7 : 4}" fill="${c === tcase(d.dst) ? 'var(--ok)' : 'var(--mu)'}"/><text x="${p[0]}" y="${p[1] - 11}" font-size="13" fill="var(--tx)" text-anchor="middle">${c}</text>` }).join('')}${GC[d.dst] ? '' : `<circle cx="${b[0]}" cy="${b[1]}" r="7" fill="var(--ok)"/><text x="${b[0]}" y="${b[1] - 11}" font-size="13" fill="var(--tx)" text-anchor="middle">${e(d.dst)}</text>`}<circle cx="${m[0]}" cy="${m[1]}" r="11" fill="var(--pr)"/><text x="${m[0]}" y="${m[1] + 5}" font-size="13" text-anchor="middle">📦</text></svg>`
}
const VM = { 'ID Express': ['Nomor Waybill', 'Tanggal Order Dibuat', 'Kota Tujuan', 'Berat (Kg)', 'Biaya Pengiriman Standar (Rp)', 'Status Order'], Sicepat: ['NO_RESI', 'TGL_TRANSAKSI', 'TUJUAN_KOTA', 'BERAT', 'TOTAL_PRICE (setelah diskon PKS)', 'KODE + STATUS_AKHIR'], 'Lion Parcel': ['no stt', 'booking date', 'destination city name', 'chargeable weight', 'total amount rate', 'last status'], 'Lion Parcel (portal)': ['Nomor STT', 'Tanggal Booking', 'Kota Tujuan', 'Berat Kena Biaya', 'Total Biaya Kirim', 'Status Terakhir'] }
export const STD = ['AWB / STT', 'Tanggal', 'Destinasi', 'Berat', 'Biaya', 'Status']
export { VM }

// ---------- navigasi --------------------------------------------------------------------
// Tab Peta Pelacakan dihapus (perintah Bos 2026-12-15): peta yang sama sudah ada di Cek Resi dan detail resi.
const tabs = [['rs', 'Ringkasan'], ['rb', 'Rapor Bulanan'], ['pg', 'Pengiriman'], ['cr', 'Cek Resi'], ['tp', 'Top Kiriman'], ['an', 'Analitik'], ['kd', 'Kendala & Tiket'], ['ok', 'Cek Ongkir'], ['up', 'Upload Booking'], ['tg', 'Tagihan'], ['iv', 'Invoice & Pembayaran']]
let cur = 'rs'
export const V = {}, I = {}
const mn = () => {
  $('#nav').innerHTML = tabs.concat(S.U.role === 'm' ? X.tabs : []).map((t) => `<button data-t="${t[0]}">${t[1]}</button>`).join('')
  $('#nav').onclick = (ev) => { if (ev.target.dataset.t) go(ev.target.dataset.t) }
}
export function go(t) {
  cur = t
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.t === t))
  $('#m').innerHTML = (X.banner ? X.banner() : '') + V[t]()
  if (I[t]) I[t]()
  $('#dr').classList.remove('o')
}
export const again = () => go(cur)


// ---------- Cetak invoice (format PT Trilion Amanah Nusantara) ---------------------------------
const SAT = ['', 'SATU', 'DUA', 'TIGA', 'EMPAT', 'LIMA', 'ENAM', 'TUJUH', 'DELAPAN', 'SEMBILAN', 'SEPULUH', 'SEBELAS']
export const terbilang = (n) => {
  n = Math.floor(Math.abs(Number(n) || 0))
  if (n < 12) return SAT[n]
  if (n < 20) return terbilang(n - 10) + ' BELAS'
  if (n < 100) return (terbilang(Math.floor(n / 10)) + ' PULUH ' + terbilang(n % 10)).trim()
  if (n < 200) return ('SERATUS ' + terbilang(n - 100)).trim()
  if (n < 1000) return (terbilang(Math.floor(n / 100)) + ' RATUS ' + terbilang(n % 100)).trim()
  if (n < 2000) return ('SERIBU ' + terbilang(n - 1000)).trim()
  if (n < 1e6) return (terbilang(Math.floor(n / 1000)) + ' RIBU ' + terbilang(n % 1000)).trim()
  if (n < 1e9) return (terbilang(Math.floor(n / 1e6)) + ' JUTA ' + terbilang(n % 1e6)).trim()
  if (n < 1e12) return (terbilang(Math.floor(n / 1e9)) + ' MILIAR ' + terbilang(n % 1e9)).trim()
  return (terbilang(Math.floor(n / 1e12)) + ' TRILIUN ' + terbilang(n % 1e12)).trim()
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const BLN = ['JANUARI', 'FEBRUARI', 'MARET', 'APRIL', 'MEI', 'JUNI', 'JULI', 'AGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DESEMBER']
const dmy = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`
const dMy = (d) => `${pad(d.getDate())}-${MON[d.getMonth()]}-${String(d.getFullYear()).slice(2)}`
const idr = (n) => (Number(n) ? Math.round(n).toLocaleString('id-ID') : '-')
// HKM Group: invoice tanpa kolom QTY.
export const noQty = (cl) => (S.CL.find((c) => c.id === cl) || {}).grp === 'GRP02'

// Gambar kop disisipkan langsung (data URL) supaya pasti ikut tercetak di jendela cetak.
const IMG = {}
const asData = async (u) => {
  if (IMG[u]) return IMG[u]
  try { const b = await (await fetch(u)).blob(); IMG[u] = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b) }) } catch { IMG[u] = '' }
  return IMG[u]
}
// opt.lines: baris dari editor draft (master). Tanpa itu, baris diambil dari database.
export async function printInvoice(v, opt = {}) {
  const w = window.open('', '_blank')
  if (!w) return tst('Jendela cetak diblokir browser. Izinkan pop-up untuk situs ini.')
  w.document.write('<p style="font-family:sans-serif">Menyiapkan invoice...</p>')
  let lines = opt.lines
  if (!lines) {
    const { data, error } = await S.sb.from('invoice_lines').select('*').eq('invoice_id', v.id).order('ship_date').order('awb')
    if (error) { w.close(); return tst('Gagal memuat rincian invoice: ' + error.message) }
    lines = data
  }
  const [logo, stamp] = await Promise.all([asData('/invoice-logo.png'), asData('/invoice-stamp.png')])
  const { data: st } = await S.sb.from('app_settings').select('key,value')
  const set = Object.fromEntries((st || []).map((r) => [r.key, r.value || '']))
  const c = S.CL.find((x) => x.id === v.cl) || { id: v.cl, nama: v.cl }
  const nq = noQty(v.cl), [y, m] = v.ym.split('-').map(Number), per = `${BLN[m - 1]} ${y}`
  const vend = {}
  lines.forEach((l) => { const k = (l.vendor || 'EKSPEDISI').toUpperCase(); vend[k] = vend[k] || { n: 0, t: 0 }; vend[k].n++; vend[k].t += Number(l.amount) || 0 })
  const ins = lines.reduce((a, l) => a + (Number(l.insurance_fee) || 0), 0), insN = lines.filter((l) => Number(l.insurance_fee) > 0).length
  const pkL = lines.reduce((a, l) => a + (Number(l.packing_fee) || 0), 0), pkN = lines.filter((l) => Number(l.packing_fee) > 0).length
  const pack = pkL + (Number(v.packa) || 0), wrap = Number(v.wrapa) || 0, sub = Object.values(vend).reduce((a, x) => a + x.t, 0), disc = Number(v.discp) > 0 ? Math.round((sub * Number(v.discp)) / 100) : 0, svc = v.sc ? Math.round((sub + ins) * 0.011) : 0, base = Math.max(0, sub + ins + pack + wrap + svc - disc), meterai = base >= 5000000, mtf = meterai ? Number(v.mtf) || 0 : 0, total = base + mtf
  const rows = Object.entries(vend).map(([k, x]) => [`JASA PENGIRIMAN ${k} ${per}`, `${x.n} RESI`, x.t]).concat([['INSURANCE', String(insN), ins], ['PACKING KAYU', String(pkN + (Number(v.packq) || 0)), pack]]).concat(wrap ? [['WRAPPING', String(Number(v.wrapq) || 0), wrap]] : []).concat(svc ? [['SERVICE CHARGE 1,1%', '-', svc]] : []).concat(disc ? [[`DISKON ${String(v.discp).replace('.', ',')}%`, '-', -disc]] : []).concat(mtf ? [['BIAYA E-METERAI', '1', mtf]] : [])
  const issued = v.published ? new Date(v.published) : new Date(), due = v.due ? pdt(v.due) : new Date(issued.getTime() + (v.term || 14) * 864e5)
  const br = (t) => e(t).replace(/\n/g, '<br>'), red = '#c00000'
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${e(v.no.replace(/[/.]/g, ' '))} ${e(c.nama)} ${per}</title><style>
  @page{size:A4;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font:12px/1.55 Arial,Helvetica,sans-serif;color:#111;margin:0}
  .pg{position:relative;padding:8px 22px}.bar{height:14px;background:${red};margin:0 -10px}.top{display:flex;justify-content:space-between;align-items:flex-start;margin-top:30px}
  h1{font-weight:400;font-size:30px;color:#555;margin:30px 0 0}.logo{height:42px}.co{margin-top:34px;display:flex;justify-content:space-between}.co p{margin:0 0 6px}
  .meta{text-align:right;min-width:210px}.meta div{border-bottom:1px solid #ccc;padding:6px 0 10px;margin-bottom:12px;font-weight:700}
  .bill{display:flex;justify-content:space-between;margin-top:26px}.bt{width:48%}.bt b{display:block;border-bottom:1.5px solid #111;padding-bottom:4px;margin-bottom:6px;font-size:11px}.bt p{margin:0 0 5px}.bt .end{border-bottom:1.5px solid #111;padding-bottom:8px}
  table{border-collapse:collapse}.cc td{border:1px solid #111;padding:4px 8px;font-weight:700;font-size:11px;min-width:120px}
  .it{width:100%;margin-top:34px}.it th{background:${red};color:#fff;padding:6px;font-size:11px;border:1px solid ${red}}.it td{border-left:1px solid #111;border-right:1px solid #111;padding:4px 6px;font-size:11px}.it tr:nth-child(odd) td{background:#f2f2f2}.it tr.last td{border-bottom:1px solid #111}
  .it .c{text-align:center}.it .r{text-align:right}.tot td{border:1px solid #111!important;background:#fff!important;font-weight:700}.say{font-style:italic;font-size:11px;margin:16px 6px}
  .foot{display:flex;justify-content:space-between;align-items:flex-start;margin-top:10px}.foot p{margin:0 0 7px}.sig{position:relative;width:330px;text-align:right;height:110px}.sig .st{position:absolute;left:0;top:10px;width:250px}.sig .sg{position:absolute;left:200px;top:-8px;width:120px}.sig .nm{position:absolute;right:50px;top:78px;font-size:11px}
  .mt{position:absolute;left:-120px;top:6px;width:105px;height:70px;border:1.5px dashed ${red};color:${red};font-size:10px;text-align:center;padding-top:20px}
  .tax{border:1px solid ${red};background:#fdeeee;padding:8px 10px;margin-top:22px;font-size:11px}.tax b{display:block}
  .dr{position:absolute;top:300px;left:0;right:0;text-align:center;font-size:110px;color:rgba(200,0,0,.12);transform:rotate(-25deg);font-weight:800;pointer-events:none}
  .lp{page-break-before:always;text-align:center}.lp img{max-width:100%;max-height:270mm;object-fit:contain}.att{page-break-before:always}.att table{width:100%}.att th,.att td{border:1px solid #999;padding:3px 5px;font-size:10px}.att th{background:#eee}
  @media print{.np{display:none}.pg{padding:12mm 14mm}.bar{margin:0 -4mm}}</style></head><body>
  <p class="np" style="background:#fff3cd;padding:8px;font-family:sans-serif">Tekan Ctrl+P lalu pilih "Simpan sebagai PDF" untuk mengunduh. Header/footer browser (tanggal, judul, alamat web) sudah dimatikan; bila masih muncul, hilangkan centang "Header dan footer" di Opsi lainnya. ${meterai ? 'Total ≥ Rp5.000.000: bubuhkan e-Meterai pada PDF sebelum dikirim ke klien.' : ''}</p>
  <div class="pg"><div class="bar"></div>
  <div class="top"><h1>INVOICE</h1><img class="logo" src="${logo}" alt=""></div>
  <div class="co"><div><p>${e(set.company_name)}</p><p>${br(set.company_address)}</p>${set.company_email ? `<p>${e(set.company_email)}</p>` : ''}${set.company_npwp ? `<p>NPWP : ${e(set.company_npwp)}</p>` : ''}</div><div class="meta"><div>${dmy(issued)}</div><div>${e(opt.draft ? '(nomor diberikan saat terbit)' : v.no)}</div></div></div>
  <div class="bill"><div class="bt"><b>BILL TO</b>${c.pic ? `<p>${e(c.pic)}</p>` : ''}<p>${e(c.nama)}</p><p class="end">${br(c.addr || '')}</p></div><table class="cc" style="height:0"><tr><td>CORP. CODE</td><td>: ${e(c.id)}</td></tr><tr><td>DUE DATE</td><td>: ${dMy(due)}</td></tr></table></div>
  <table class="it"><tr><th style="width:${nq ? 62 : 48}%">DESCRIPTION</th>${nq ? '' : '<th>QTY</th>'}<th>CURRENCY</th><th>TOTAL</th></tr>
  ${rows.map((r, i) => `<tr class="${i === rows.length - 1 ? 'last' : ''}"><td>${e(r[0])}</td>${nq ? '' : `<td class="c">${e(r[1])}</td>`}<td class="c">IDR</td><td class="r">${idr(r[2])}</td></tr>`).join('')}
  <tr class="tot"><td style="border:0!important"></td>${nq ? '' : '<td style="border:0!important"></td>'}<td class="c">IDR</td><td class="r">${idr(total)}</td></tr></table>
  <p class="say">${e(terbilang(total))} RUPIAH.</p>
  <div class="foot"><div><p>Remarks / Payment Instructions:</p><p>Transfer Bank Account :</p><p>${br(set.invoice_bank)}</p></div><div class="sig"><img class="st" src="${stamp}" alt="">${set.invoice_signature_img ? `<img class="sg" src="${e(set.invoice_signature_img)}" alt="">` : ''}<span class="nm">${e(set.invoice_signer)}</span></div></div>
  ${set.invoice_tax_note ? `<div class="tax"><b>Keterangan Pajak:</b>${br(set.invoice_tax_note)}</div>` : ''}
  <div class="bar" style="margin-top:28px"></div></div>
  ${set.invoice_attach_img ? `<div class="pg lp"><img src="${e(set.invoice_attach_img)}" alt="Lampiran"></div>` : ''}
  ${v.attach ? `<div class="pg att"><h3>Lampiran rincian resi · ${e(c.nama)} · ${per}</h3><table><tr><th>No</th><th>Resi</th><th>No Eksternal</th><th>Tanggal</th><th>Vendor</th><th>Layanan</th><th>Tujuan</th><th>Berat</th>${nq ? '' : '<th>Qty</th>'}<th>Harga</th><th>Asuransi</th></tr>${lines.map((l, i) => `<tr><td>${i + 1}</td><td>${e(l.awb)}</td><td>${e(l.external_no || '')}</td><td>${l.ship_date ? dmy(pdt(l.ship_date)) : ''}</td><td>${e(l.vendor || '')}</td><td>${e(l.service || '')}</td><td>${e(l.destination || '')}</td><td>${e(l.weight_kg)} kg</td>${nq ? '' : `<td>${l.qty || 1}</td>`}<td style="text-align:right">${idr(l.amount)}</td><td style="text-align:right">${idr(l.insurance_fee)}</td></tr>`).join('')}</table></div>` : ''}
  </body></html>`
  w.document.open(); w.document.write(html); w.document.close()
  if (!opt.draft) logEv('download.invoice_print', v.no, { klien: v.cl })
  // Tunggu logo dan tanda tangan selesai dimuat supaya ikut tercetak.
  const imgs = [...w.document.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r })))
  await Promise.race([Promise.all(imgs), new Promise((r) => setTimeout(r, 4000))])
  if (navigator.webdriver) return // pengujian otomatis: jangan buka dialog cetak
  try { w.focus(); w.print() } catch { /* pengguna bisa tekan Ctrl+P */ }
}

// ---------- performa SLA per resi (user 2026-12-12) ----------------------------------------
// Hari dihitung dari tanggal kirim (booking) sampai tanggal diterima (POD), hari kalender, sama seperti "lead time" Lion.
const dayN = (ymd) => Math.floor(Date.parse(String(ymd).slice(0, 10) + 'T00:00:00Z') / 864e5)
const jkt = (iso) => new Date(new Date(iso).getTime() + 7 * 36e5).toISOString().slice(0, 10)
export const slaInfo = (d) => {
  if (!d.sla || d.st === 4) return { k: 'na', lead: null }
  if (d.st === 5) { if (!d.dlv) return { k: 'na', lead: null }; const lead = dayN(jkt(d.dlv)) - dayN(d.ymd); return { k: lead <= d.sla ? 'ok' : 'late', lead, done: true } }
  const lead = dayN(jkt(new Date().toISOString())) - dayN(d.ymd)
  return { k: lead > d.sla ? 'late' : 'on', lead, done: false }
}
const SLAK = { ok: ['SLA tercapai', 'ok'], late: ['SLA terlambat', 'er'], on: ['Proses kirim', 'pr'], na: ['Belum ada data SLA', 'mu'] }
const slaBadge = (d) => { const c = slaCat(d); return `<span class="b ${c === 'ok' ? 'ok' : c === 'late' ? 'er' : c === 'on' ? 'wa' : ''}">${slaLabel(d)}</span>` }
let SLAF = ''
const slaRows = (l) => l.map((d) => { const i = slaInfo(d); return `<tr class="r" data-a="${e(d.awb)}"><td><b>${e(d.awb)}</b></td>${sk() ? `<td>${e(cn(d.cl))}</td>` : ''}<td>${e(d.vendor)}</td><td>${e(d.svc)}</td><td>${e(d.dst)}</td><td>${fd(d.date)}</td><td>${d.sla ? d.sla + ' hari' : '–'}</td><td>${d.dlv ? fd(new Date(d.dlv)) : '–'}</td><td>${i.lead != null ? i.lead + ' hari' + (i.done ? '' : ' (berjalan)') : '–'}</td><td><span class="b ${bd(d.st)}">${ST[d.st]}</span></td><td>${slaBadge(d)}</td></tr>` }).join('')
// Performa SLA (user 2026-12-12): periode berjalan, 4 angka + per vendor; semua resi terbaca (retur dihitung terlambat).
let SLAL = []
const slaCat = (d) => { if (d.st < 4) return 'on'; if (d.st === 4) return 'late'; const k = slaInfo(d).k; return k === 'ok' ? 'ok' : k === 'late' ? 'late' : 'na' }
const slaCard = () => {
  const A = S.D, E = A.length ? new Date(Math.max(...A.map((d) => d.date))) : new Date(), yr = E.getFullYear(), mo_ = E.getMonth()
  const D = A.filter((d) => d.date.getFullYear() === yr && d.date.getMonth() === mo_)
  const grp = (l) => { const g = { all: l, ok: [], late: [], on: [], na: [] }; l.forEach((d) => g[slaCat(d)].push(d)); return g }
  const by = grp(D), pc = (g, n) => { const dn = g.ok.length + g.late.length; return dn ? ((n / dn) * 100).toFixed(1).replace('.', ',') + '%' : '–' }
  const k = (key, t, v, sub, c) => `<div class="c kpi" data-sla="${key}" style="cursor:pointer${SLAF === key ? ';outline:2px solid var(--pr)' : ''}" title="Klik untuk melihat daftar resi"><small>${t}</small><div style="color:var(--${c})">${v}</div><small style="color:var(--mu)">${sub}</small></div>`
  const cell = (key, n) => `<td><a href="#" data-sla="${e(key)}"${SLAF === key ? ' style="font-weight:700"' : ''}>${n}</a></td>`
  const vs = [...new Set(D.map((d) => d.vendor))].sort()
  const [fk, fv] = SLAF.split('|'), L = SLAF ? (fv ? grp(D.filter((d) => d.vendor === fv)) : by)[fk] || [] : []
  SLAL = L
  const T = { all: 'Total kirim', ok: 'SLA tercapai', late: 'SLA terlambat', on: 'Proses kirim', na: 'Belum bisa dinilai' }
  return `<div class="c" style="margin-top:14px"><h3>Performa SLA · ${MN[mo_]} ${yr}</h3><p style="margin-top:0;color:var(--mu)">SLA mengikuti janji vendor untuk layanan di resi tersebut, dihitung dari tanggal kirim sampai paket diterima. Paket retur dihitung terlambat. Klik angka untuk melihat dan mengunduh daftar resinya.</p>
  <div class="g k4">${k('all', 'Total kirim', D.length, 'periode berjalan', 'pr')}${k('ok', 'SLA tercapai', by.ok.length, pc(by, by.ok.length) + ' dari paket selesai', 'ok')}${k('late', 'SLA terlambat', by.late.length, pc(by, by.late.length) + ' dari paket selesai', 'er')}${k('on', 'Proses kirim', by.on.length, 'masih dalam perjalanan', 'pr')}</div>
  ${by.na.length ? `<small style="color:var(--mu)">${by.na.length} resi belum bisa dinilai (data SLA sedang dilengkapi otomatis saat admin dibuka). <a href="#" data-sla="na">Lihat</a></small>` : ''}
  ${vs.length ? `<div class="tw" style="margin-top:10px"><table><tr><th>Vendor</th><th>Total kirim</th><th>SLA tercapai</th><th>SLA terlambat</th><th>Proses kirim</th><th>% tercapai</th></tr>${vs.map((v) => { const g = grp(D.filter((d) => d.vendor === v)); return `<tr><td><b>${e(v)}</b></td>${cell('all|' + v, g.all.length)}${cell('ok|' + v, g.ok.length)}${cell('late|' + v, g.late.length)}${cell('on|' + v, g.on.length)}<td><b>${pc(g, g.ok.length)}</b></td></tr>` }).join('')}</table></div>` : ''}
  ${SLAF ? `<h3 style="margin-top:14px">${T[fk]}${fv ? ' · ' + e(fv) : ''} (${L.length} resi) <button class="btn s" id="sla-dl">⬇ Unduh Excel</button> <button class="btn s" id="sla-x">Tutup</button></h3><div class="tw"><table><tr><th>Resi</th>${sk() ? '<th>Klien</th>' : ''}<th>Vendor</th><th>Layanan</th><th>Tujuan</th><th>Tgl kirim</th><th>SLA</th><th>Tgl diterima</th><th>Lama kirim</th><th>Status</th><th>Performa SLA</th></tr>${slaRows(L.slice(0, 1000)) || '<tr><td colspan="11" style="color:var(--mu)">Tidak ada resi.</td></tr>'}</table></div>${L.length > 1000 ? '<small class="mu">1.000 resi teratas yang tampil; unduhan Excel berisi semua.</small>' : ''}` : ''}</div>`
}
const slaLabel = (d) => { const c = slaCat(d); return c === 'on' ? (slaInfo(d).k === 'late' ? 'Proses kirim (lewat SLA)' : 'Proses kirim') : c === 'late' ? (d.st === 4 ? 'SLA terlambat (retur)' : 'SLA terlambat') : c === 'ok' ? 'SLA tercapai' : 'Belum bisa dinilai' }
const slaXlsx = async () => {
  const L = SLAL, nm = `performa-sla-${SLAF.replace('|', '-').replace(/\s+/g, '-').toLowerCase()}-${S.U.cl || 'semua'}.xlsx`
  const H = ['Resi', 'No eksternal', 'Klien', 'Vendor', 'Layanan', 'Tujuan', 'Tgl kirim', 'SLA (hari)', 'Tgl diterima', 'Lama kirim (hari)', 'Status', 'Performa SLA']
  const R = L.map((d) => { const i = slaInfo(d); return [d.awb, d.ext || '', cn(d.cl), d.vendor, d.svc, d.dst, d.ymd, d.sla || '', d.dlv ? jkt(d.dlv) : '', i.lead ?? '', ST[d.st], slaLabel(d)] })
  try { await writeExcelFile([H.map((v) => ({ value: v, fontWeight: 'bold' })), ...R.map((r) => r.map((v) => ({ value: v === '' ? null : v })))]).toFile(nm); logEv('export.sla', nm, { baris: L.length }); tst('Excel disimpan: ' + nm + ' (' + L.length + ' resi)') } catch (err) { tst('Unduhan gagal (' + (err?.message || err) + ')') }
}
I.rs = () => {
  $('#sla-box').onclick = (ev) => {
    const c = ev.target.closest('[data-sla]'); if (c) { ev.preventDefault(); SLAF = SLAF === c.dataset.sla ? '' : c.dataset.sla; $('#sla-box').innerHTML = slaCard(); return }
    if (ev.target.closest('#sla-dl')) return slaXlsx()
    if (ev.target.closest('#sla-x')) { SLAF = ''; $('#sla-box').innerHTML = slaCard() }
  }
}

// ---------- tampilan ---------------------------------------------------------------------
V.rs = () => {
  const D = S.D, dl = D.filter((d) => d.st === 5).length, tr = D.filter((d) => d.st < 5).length, is = D.filter((d) => d.issue).length
  const E = D.length ? new Date(Math.max(...D.map((d) => d.date))) : new Date(), yr = E.getFullYear(), mo_ = E.getMonth(), nd = new Date(yr, mo_ + 1, 0).getDate()
  const inM = D.filter((d) => d.date.getFullYear() === yr && d.date.getMonth() === mo_)
  const days = [...Array(nd)].map((_, i) => [i + 1, inM.filter((d) => d.date.getDate() === i + 1).length])
  const wks = [...Array(Math.ceil(nd / 7))].map((_, i) => { const f = i * 7 + 1, t = Math.min(nd, f + 6); return ['Minggu ' + (i + 1) + ' (' + f + '–' + t + ' ' + MN[mo_] + ')', inM.filter((d) => d.date.getDate() >= f && d.date.getDate() <= t).length] })
  const mx = Math.max(...days.map((x) => x[1]), 1), mw = Math.max(...wks.map((x) => x[1]), 1)
  return `<div class="g k4"><div class="c kpi"><small>Total kiriman</small><div>${D.length}</div></div><div class="c kpi"><small>Terkirim (POD)</small><div style="color:var(--ok)">${dl}</div></div><div class="c kpi"><small>Dalam perjalanan</small><div style="color:var(--pr)">${tr}</div></div><div class="c kpi"><small>Ada kendala</small><div style="color:var(--er)">${is}</div></div><div class="c kpi"><small>Berasuransi</small><div style="color:var(--pr)">${D.filter((d) => d.ins).length}</div></div></div>
<div class="g k2" style="margin-top:14px"><div class="c"><h3>Kiriman periode berjalan (1–${nd} ${MN[mo_]} ${yr}): ${inM.length}</h3><div class="trend">${days.map((x) => `<div title="${x[0]} ${MN[mo_]}: ${x[1]} kiriman" style="height:${(x[1] / mx) * 100}%"></div>`).join('')}</div><div style="display:flex;justify-content:space-between;color:var(--mu);font-size:12px;margin-top:4px"><span>1 ${MN[mo_]}</span><span>${nd} ${MN[mo_]}</span></div></div><div class="c"><h3>Kiriman per minggu</h3><div class="trend" style="gap:14px">${wks.map((x) => `<div style="background:none;opacity:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;min-height:0;height:100%"><b style="font-size:13px">${x[1]}</b><div style="width:100%;flex:none;height:${Math.max((x[1] / mw) * 100 - 18, 2)}%;background:var(--pr);border-radius:4px 4px 0 0;opacity:.85"></div></div>`).join('')}</div><div style="display:flex;gap:14px;color:var(--mu);font-size:11px;margin-top:4px">${wks.map((x) => `<span style="flex:1;text-align:center">${x[0].replace(' (', '<br>(')}</span>`).join('')}</div></div></div><div class="c" style="margin-top:14px"><h3>Status kiriman</h3>${bars(cnt('st', (d) => ST[d.st]))}</div>
<div id="sla-box">${slaCard()}</div><div class="c" style="margin-top:14px"><h3>Kiriman terbaru</h3><div class="tw"><table>${TH()}${rows(D.slice(0, 6))}</table></div></div>`
}

// ---------- Rapor Bulanan (perintah Bos 2026-12-15): Performa SLA + hemat dibanding tarif publish ----------
// Isi sama persis dengan email awal bulan (supabase/functions/_shared/rapor.js). Tanpa biaya vendor/titipan/cashback/keuntungan.
let RBM = ''
const rbRaw = (d) => ({ awb: d.awb, client_id: d.cl, vendor: d.vendor, service: d.svc, destination: d.dst, ship_date: d.ymd, weight_kg: d.w, client_price: d.cp, insurance_fee: d.insf, packing_fee: d.pkf, status: d.st, sla_days: d.sla, delivered_at: d.dlv })
const rbMonths = () => [...new Set(S.D.map((d) => String(d.ymd).slice(0, 7)))].sort().reverse()
const rbName = () => (S.U.cl ? cn(S.U.cl) : S.U.role === 'm' ? 'Semua klien' : S.U.cls.length === 1 ? cn(S.U.cls[0]) : 'Semua akun')
// Tarif & SLA publish (file publik /rates) untuk pembanding kurir lain, asal Jakarta Barat seperti email.
let RBIDX = null
const rbIdx = () => RBIDX || (RBIDX = loadPublik((p) => fetch('/rates/' + p).then((r) => (r.ok ? r.json() : null))).catch(() => null))
let RBR = null, RBK = ''
const rbBuild = async () => { const ids = new Set(S.D.map((d) => d.cl)); RBR = raporData(S.D.map(rbRaw), (S.ISS || []).filter((i) => ids.has(i.client_id)), S.QF || [], RBM, await rbIdx()); return raporHtml(RBR, rbName()) }
// Klik angka di rapor → daftar resinya (perintah Bos 2026-12-15).
const RBT = { all: 'Semua resi', ok: 'Tepat waktu (SLA tercapai)', late: 'Terlambat', on: 'Masih proses', na: 'Belum bisa dinilai', lead: 'Paket yang sudah diterima', retur: 'Paket retur', kendala: 'Resi dengan kendala', pasar: 'Resi yang dibandingkan dengan kurir lain', own: 'Resi berharga di bawah tarif publish', tidak: 'Resi yang tidak bisa dibandingkan' }
const rbTitle = (k) => { const [a, b, c, d] = k.split('|'); return RBT[k] || (a === 'v' ? `${b} · ${RBT[c] || c}` : a === 'kota' ? `Tujuan ${b}` : a === 'b' ? `Pembanding ${b} ${c}` : a === 's' ? `Saran kurir: ${b} (${KELAS_LABEL[c] || c})` : a === 'own' ? `${b} ${c} di bawah tarif publish` : k) }
const rbList = () => { if (!RBK || !RBR) return []; const set = new Set(RBR.lists[RBK] || []); return S.D.filter((d) => set.has(d.awb)) }
const rbListHtml = () => { const l = rbList(); return RBK ? `<h3 style="margin-top:14px">${e(rbTitle(RBK))} (${l.length} resi) <button class="btn s" id="rb-dl">⬇ Unduh Excel</button> <button class="btn s" id="rb-x">Tutup</button></h3><div class="tw"><table>${TH()}${rows(l.slice(0, 500)) || '<tr><td colspan="12" class="mu">Tidak ada resi.</td></tr>'}</table></div>${l.length > 500 ? '<small class="mu">500 resi pertama yang tampil; unduhan Excel berisi semua.</small>' : ''}` : '' }
V.rb = () => {
  const ms = rbMonths(), now = today().slice(0, 7)
  if (!ms.includes(RBM)) RBM = ms.find((m) => m < now) || ms[0] || now
  return `<div class="note">Rapor bulanan akun Anda: ketepatan waktu kirim (SLA), kendala, tujuan terbanyak, dan penghematan dibanding tarif publish resmi vendor. Rapor bulan lalu juga dikirim otomatis lewat email setiap tanggal 1.</div><div class="c"><div class="tools"><label class="mu">Bulan <select id="rb-m">${ms.map((m) => `<option value="${m}"${m === RBM ? ' selected' : ''}>${bulanLabel(m)}${m === now ? ' (berjalan)' : ''}</option>`).join('') || `<option>${bulanLabel(now)}</option>`}</select></label><button class="btn s" id="rb-p">🖨 Cetak / simpan PDF</button></div><div id="rb-b" style="margin-top:10px;background:#fff;padding:14px;border-radius:8px"><p class="mu">Menyusun rapor…</p></div><div id="rb-l"></div></div>`
}
I.rb = () => {
  $('#rb-m').onchange = (ev) => { RBM = ev.target.value; again() }
  const m0 = RBM; RBK = ''; rbBuild().then((h) => { if (RBM === m0 && $('#rb-b')) $('#rb-b').innerHTML = h })
  $('#rb-b').onclick = (ev) => { const c = ev.target.closest('[data-rb]'); if (!c) return; RBK = RBK === c.dataset.rb ? '' : c.dataset.rb; $('#rb-l').innerHTML = rbListHtml(); if (RBK) $('#rb-l').scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  $('#rb-l').onclick = async (ev) => {
    if (ev.target.closest('#rb-x')) { RBK = ''; $('#rb-l').innerHTML = ''; return }
    if (ev.target.closest('#rb-dl')) { const l = rbList(), nm = `rapor-${RBM}-${RBK.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${S.U.cl || 'semua'}.xlsx`; try { await writeExcelFile(toRows(xr(l))).toFile(nm); logEv('export.rapor_resi', nm, { baris: l.length }); tst('Excel disimpan: ' + nm) } catch (err) { tst('Unduhan gagal (' + (err?.message || err) + ')') } }
  }
  $('#rb-p').onclick = async () => {
    const w = window.open('', '_blank'); if (!w) return tst('Izinkan pop-up untuk mencetak')
    const html = await rbBuild()
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Rapor ${e(rbName())} ${e(bulanLabel(RBM))}</title></head><body style="margin:24px">${html}<script>setTimeout(()=>print(),300)<\/script></body></html>`); w.document.close()
    logEv('export.rapor_bulanan', RBM, { akun: S.U.cl || 'semua' })
  }
}

V.pg = () => `<div class="note">Klik baris resi untuk melihat jejak lengkap: Pickup sampai POD diterima.</div><div class="c"><div class="tools"><input id="q" placeholder="Cari resi / No Ref / penerima / alamat…"><select id="fs"><option value="">Semua status</option>${ST.map((s, i) => `<option value="${i}">${s}</option>`).join('')}<option value="x">Dibatalkan</option><option value="n">Resi baru hari ini</option></select><select id="fv"><option value="">Semua vendor</option>${VN.map((v) => `<option>${v}</option>`).join('')}</select><label class="mu">Dari <input type="date" id="d1"></label><label class="mu">Sampai <input type="date" id="d2"></label><button class="btn s" id="dr0">Semua tanggal</button>${sk() ? `<select id="fc"><option value="">Semua akun</option>${[...new Set(S.D.map((d) => d.cl))].sort((a, b) => cn(a).localeCompare(cn(b))).map((c) => `<option value="${e(c)}">${e(cn(c))}</option>`).join('')}</select>` : ''}<span id="cn" class="mu"></span><button class="btn s" id="ex">⬇ Ekspor Excel</button><button class="btn s" id="cp">📋 Salin CSV</button>${canRcv() ? '<button class="btn s" id="rcv-t" title="Template Excel: Resi, No Referensi, Nama Penerima, Alamat Penerima">⬇ Template data penerima</button><button class="btn s" id="rcv-u">⬆ Upload data penerima</button><input type="file" id="rcv-f" accept=".xlsx" hidden>' : ''}</div><div id="rcv-msg"></div><div id="pgs"></div><div class="tw"><table>${TH()}<tbody id="tb"></tbody></table></div></div>`
let FL = []

// ---------- data penerima + No Referensi (perintah Bos 2026-12-16) -----------------------------
// Admin dan staf mengisi; klien hanya melihat. Kolom kosong di upload tidak menghapus data lama.
export const canRcv = () => S.U?.role === 'm'
const RCVF = [['ext', 'external_no', 'No Referensi', 100], ['rcv', 'receiver', 'Nama Penerima', 300], ['addr', 'receiver_address', 'Alamat Penerima', 500]]
const rcvErr = (m) => (/receiver_address/.test(m) ? 'Kolom alamat penerima belum ada: jalankan SQL 0038 dulu.' : m)
async function saveRcv(d, patch) {
  const db = {}; RCVF.forEach(([k, col]) => { if (k in patch) db[col] = patch[k] || null })
  const { error } = await S.sb.from('shipments').update({ ...db, updated_at: new Date().toISOString() }).eq('awb', d.awb)
  if (error) return rcvErr(error.message)
  RCVF.forEach(([k]) => { if (k in patch) d[k] = patch[k] || '' })
  return null
}
function rcvBox(d) {
  const box = document.createElement('div'); box.className = 'c'; box.style.margin = '14px 0'
  box.innerHTML = `<h3>Data penerima &amp; No Referensi</h3><p class="mu" style="margin-top:0">Tercatat di Audit Log.</p>${RCVF.map(([k, , h, mx]) => `<label class="mu" style="display:block;margin-bottom:6px">${h}${k === 'addr' ? `<textarea id="rc-${k}" maxlength="${mx}" rows="3">${e(d[k])}</textarea>` : `<input id="rc-${k}" maxlength="${mx}" value="${e(d[k])}" style="width:100%">`}</label>`).join('')}<button class="btn s" id="rc-go">Simpan</button>`
  $('#dr').querySelector('h3').nextElementSibling.after(box)
  $('#rc-go').onclick = async () => {
    const patch = {}, before = {}
    RCVF.forEach(([k]) => { const v = $('#rc-' + k).value.trim(); if (v !== (d[k] || '')) { patch[k] = v; before[k] = d[k] || '' } })
    if (!Object.keys(patch).length) return tst('Tidak ada perubahan')
    $('#rc-go').disabled = true
    const err = await saveRcv(d, patch)
    $('#rc-go').disabled = false
    if (err) return tst('Gagal: ' + err)
    logEv('shipment.receiver_edit', d.awb, { sebelum: before, sesudah: patch })
    tst('Data penerima tersimpan'); $('#dr').classList.remove('o'); again()
  }
}
const RCVH = { awb: ['resi', 'no resi', 'nomor resi', 'awb', 'no awb', 'stt', 'no stt', 'nomor stt', 'waybill', 'nomor waybill'], ext: ['no referensi', 'no. referensi', 'no ref', 'no. ref', 'referensi', 'no eksternal', 'external number', 'no do', 'nomor order', 'no order'], rcv: ['nama penerima', 'penerima', 'receiver', 'receiver name', 'nama'], addr: ['alamat penerima', 'alamat', 'alamat lengkap', 'address', 'receiver address'] }
const rcvTpl = () => writeExcelFile([['Resi', 'No Referensi', 'Nama Penerima', 'Alamat Penerima'], ...FL.slice(0, 5000).map((d) => [d.awb, d.ext || '', d.rcv || '', d.addr || ''])], { columns: [{ width: 22 }, { width: 20 }, { width: 28 }, { width: 60 }] }).toFile(`data-penerima-${today()}.xlsx`)
async function rcvUpload(f) {
  const out = $('#rcv-msg')
  let raw; try { raw = await readSheet(f) } catch { return tst('File tidak bisa dibaca. Simpan sebagai .xlsx.') }
  const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/\s*\*$/, '')
  let hi = -1, col = {}
  for (let i = 0; i < Math.min(10, raw.length) && hi < 0; i++) {
    const h = (raw[i] || []).map(norm), c = {}
    for (const [k, syn] of Object.entries(RCVH)) { const j = syn.map((x) => h.indexOf(x)).find((j) => j >= 0); if (j != null) c[k] = j }
    if (c.awb != null && (c.ext != null || c.rcv != null || c.addr != null)) { hi = i; col = c }
  }
  if (hi < 0) return (out.innerHTML = '<p class="err">Kolom tidak dikenali. Pakai template: Resi, No Referensi, Nama Penerima, Alamat Penerima.</p>')
  const by = new Map(S.D.map((d) => [d.awb.toUpperCase(), d])), todo = [], miss = []
  let same = 0
  for (const r of raw.slice(hi + 1)) {
    const awb = String(r[col.awb] ?? '').trim(); if (!awb) continue
    const d = by.get(awb.toUpperCase()); if (!d) { miss.push(awb); continue }
    const patch = {}
    RCVF.forEach(([k, , , mx]) => { if (col[k] == null) return; const v = String(r[col[k]] ?? '').trim().slice(0, mx); if (v && v !== d[k]) patch[k] = v })
    if (Object.keys(patch).length) todo.push([d, patch]); else same++
  }
  out.innerHTML = `<div class="note"><b>${todo.length}</b> resi akan diperbarui${same ? `, ${same} sudah sama` : ''}${miss.length ? `, <b class="err">${miss.length} resi tidak ditemukan</b> (${miss.slice(0, 15).map(e).join(', ')}${miss.length > 15 ? ', …' : ''})` : ''}. Sel kosong di file tidak menghapus data lama. ${todo.length ? '<button class="btn s" id="rcv-go">Simpan</button> <button class="btn s" id="rcv-no">Batal</button>' : ''}</div>`
  if (!todo.length) return
  $('#rcv-no').onclick = () => (out.innerHTML = '')
  $('#rcv-go').onclick = async () => {
    $('#rcv-go').disabled = true
    let ok = 0, fail = []
    for (let i = 0; i < todo.length; i += 8) {
      const res = await Promise.all(todo.slice(i, i + 8).map(([d, p]) => saveRcv(d, p).then((err) => [d, err])))
      res.forEach(([d, err]) => (err ? fail.push(d.awb + ': ' + err) : ok++))
      out.innerHTML = `<div class="note">Menyimpan… ${ok + fail.length}/${todo.length}</div>`
    }
    logEv('shipment.receiver_bulk', f.name, { diperbarui: ok, gagal: fail.length, tidak_ditemukan: miss.length })
    again()
    $('#rcv-msg').innerHTML = `<div class="note"><b>${ok}</b> resi diperbarui.${fail.length ? `<br><b class="err">${fail.length} gagal:</b> ${fail.slice(0, 10).map(e).join('<br>')}` : ''}${miss.length ? `<br>${miss.length} resi tidak ditemukan.` : ''}</div>`
  }
}
// ---------- ringkasan mengikuti filter + per akun --------------------------------
const agg = (l) => ({ n: l.length, w: l.reduce((a, d) => a + (d.w || 0), 0), ong: l.reduce((a, d) => a + d.cost, 0), ins: l.reduce((a, d) => a + (d.insf || 0), 0), pk: l.reduce((a, d) => a + (d.pkf || 0), 0), pod: l.filter((d) => d.st === 5).length, is: l.filter((d) => d.issue).length })
const kgf = (w) => (Math.round(w * 10) / 10).toLocaleString('id-ID')
const pgSum = (l) => {
  const a = agg(l), k = (t, v, c = '') => `<div class="c kpi"><small>${t}</small><div${c ? ` style="color:var(--${c})"` : ''}>${v}</div></div>`
  const cls = [...new Set(l.map((d) => d.cl))].sort((x, y) => cn(x).localeCompare(cn(y)))
  const row = (nm, x) => `<tr><td><b>${e(nm)}</b></td><td>${x.n}</td><td>${kgf(x.w)} kg</td><td>${rp(x.ong)}</td><td>${x.ins ? rp(x.ins) : '–'}</td><td>${x.pk ? rp(x.pk) : '–'}</td><td><b>${rp(x.ong + x.ins + x.pk)}</b></td><td>${x.pod}</td><td>${x.n - x.pod}</td><td>${x.is || '–'}</td></tr>`
  return `<div class="g" style="margin:12px 0;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">${k('Resi (sesuai filter)', a.n.toLocaleString('id-ID'))}${k('Total berat', kgf(a.w) + ' kg')}${k('Total tagihan', rp(a.ong + a.ins + a.pk), 'pr')}${k('Terkirim (POD)', a.pod, 'ok')}${k('Dalam proses', a.n - a.pod, 'pr')}${k('Ada kendala', a.is, 'er')}</div>
  <h3>Ringkasan per akun</h3><div class="tw" style="margin-bottom:14px"><table><tr><th>Akun</th><th>Resi</th><th>Berat</th><th>Ongkir</th><th>Asuransi</th><th>Packing kayu</th><th>Total</th><th>POD</th><th>Dalam proses</th><th>Kendala</th></tr>${cls.map((c) => row(cn(c), agg(l.filter((d) => d.cl === c)))).join('')}${cls.length > 1 ? row('Semua akun', a) : ''}${l.length ? '' : '<tr><td colspan="10" style="color:var(--mu)">Tidak ada resi sesuai filter.</td></tr>'}</table></div>`
}
I.pg = () => {
  const f = () => {
    const q = $('#q').value.toLowerCase(), s = $('#fs').value, v = $('#fv').value, a = $('#d1').value, b = $('#d2').value, c = $('#fc')?.value || ''
    FL = (s === 'x' ? S.DC : S.D).filter((d) => (!q || (d.awb + d.dst + d.ext + d.rcv + d.addr + (replTo(d) || '') + (replFrom(d) || '')).toLowerCase().includes(q)) && (s === '' || (s === 'n' ? isNew(d) : s === 'x' ? isCnx(d) : d.st == s && !isCnx(d))) && (!v || d.vendor === v) && (!a || d.ymd >= a) && (!b || d.ymd <= b) && (!c || d.cl === c))
    $('#pgs').innerHTML = pgSum(FL)
    $('#tb').innerHTML = rows(FL.slice(0, 1000))
    $('#cn').textContent = FL.length + ' resi' + (FL.length > 1000 ? ' (1.000 teratas tampil; ekspor untuk semua)' : '')
  }
  ;['#q', '#fs', '#fv', '#d1', '#d2', '#fc'].forEach((x) => { if ($(x)) $(x).oninput = f })
  $('#dr0').onclick = () => { $('#d1').value = ''; $('#d2').value = ''; f() }
  f()
  if ($('#rcv-u')) { $('#rcv-t').onclick = () => rcvTpl().then(() => logEv('export.template_penerima', 'Pengiriman', { baris: Math.min(FL.length, 5000) })); $('#rcv-u').onclick = () => $('#rcv-f').click(); $('#rcv-f').onchange = (ev) => { const x = ev.target.files[0]; ev.target.value = ''; if (x) rcvUpload(x) } }
  bx(() => FL, () => 'pengiriman' + ($('#d1').value || $('#d2').value ? '-' + ($('#d1').value || 'awal') + '-sd-' + ($('#d2').value || 'akhir') : '-semua'))
}

V.cr = () => `<div class="c"><div class="tools"><input id="cq" placeholder="No Resi / AWB / STT / No Referensi" style="min-width:260px"><button class="btn" id="cb">Cek</button></div><div id="cx"><p style="color:var(--mu)">Contoh: ${S.D[0] ? e(S.D[0].awb) : ''}</p></div></div>`
I.cr = () => {
  const f = () => {
    const q = $('#cq').value.trim().toUpperCase(), d = S.D.find((x) => x.awb.toUpperCase() === q || (x.ext && x.ext.toUpperCase() === q)), vm = VM[d?.vendor] || STD
    $('#cx').innerHTML = !q ? '' : !d ? `<div class="note" style="background:var(--erb);color:var(--er)">Resi ${e(q)} tidak ditemukan pada akun ini.</div>`
      : `<div class="tw"><table>${TH()}${rows([d])}</table></div><small style="color:var(--mu)">Klik baris untuk jejak lengkap dan POD.</small><h3 style="margin-top:14px">Format laporan ${e(d.vendor)}</h3><div class="tw"><table><tr>${vm.map((c) => `<th>${c}</th>`).join('')}</tr><tr>${[d.awb, fd(d.date), d.dst, d.w + ' kg', rp(d.cost), ST[d.st]].map((v) => `<td>${e(v)}</td>`).join('')}</tr></table></div>${mapSvg(d)}`
  }
  $('#cb').onclick = f
  $('#cq').onkeydown = (ev) => { if (ev.key === 'Enter') f() }
}


// Top Kiriman: bisa difilter per bulan dan diunduh (semua daftar lengkap, bukan hanya 6 teratas).
let TPM = ''
const tpD = () => (TPM ? S.D.filter((d) => d.ymd.slice(0, 7) === TPM) : S.D)
const withD = (D, fn) => { const all = S.D; S.D = D; try { return fn() } finally { S.D = all } }
V.tp = () => withD(tpD(), () => {
  const sp = {}
  S.D.forEach((d) => (sp[d.dst] = (sp[d.dst] || 0) + d.cost))
  return `<div class="c" style="margin-bottom:14px"><div class="tools"><label class="mu">Periode <select id="tpm"><option value="">Semua periode</option>${months().map((m) => `<option value="${m}"${m === TPM ? ' selected' : ''}>${MN[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}</option>`).join('')}</select></label><span class="mu">${S.D.length} resi</span><button class="btn s" id="tpx">⬇ Unduh laporan Top Kiriman (Excel)</button></div></div><div class="g k2"><div class="c"><h3>Top destinasi</h3>${bars(cnt('dst'))}</div><div class="c"><h3>Top layanan</h3>${bars(cnt('svc'))}</div><div class="c"><h3>Top vendor</h3>${bars(cnt('vendor'))}</div><div class="c"><h3>Top biaya per destinasi (Rp juta)</h3>${bars(Object.entries(sp).map((x) => [x[0], +(x[1] / 1e6).toFixed(2)]).sort((a, b) => b[1] - a[1]))}</div><div class="c"><h3>Top penerima</h3>${bars(cnt('rcv'), 5)}</div><div class="c"><h3>Top jenis kendala</h3>${bars(cnt('x', (d) => d.issue || 'zz').filter((x) => x[0] !== 'zz'), 4)}</div>${S.U.role === 'm' ? X.tp() : ''}</div>`
})
// ---------- Analitik pengiriman (perintah Bos 2026-12-15): tren volume & biaya, biaya dan kecepatan per kota ----------
// Hanya data akun sendiri (harga klien, berat, tanggal, status). Tanpa biaya vendor/margin.
let ANP = 6, ANS = 'n'
const anData = () => {
  const now = today().slice(0, 7), [y, m] = now.split('-').map(Number)
  const yms = [...Array(ANP)].map((_, i) => { const d = new Date(y, m - 1 - (ANP - 1 - i), 1); return ymOf(d) })
  const L = S.D.filter((d) => d.ymd.slice(0, 7) >= yms[0])
  const mon = yms.map((ym) => { const l = L.filter((d) => d.ymd.slice(0, 7) === ym); const b = l.reduce((a, d) => a + d.cost, 0), w = l.reduce((a, d) => a + (d.w || 0), 0); return { ym, n: l.length, b, w, pr: l.length ? b / l.length : 0, pk: w ? b / w : 0 } })
  const city = {}
  for (const d of L) {
    const k = String(d.dst || '–').trim().toUpperCase() || '–', c = (city[k] ||= { k, n: 0, b: 0, w: 0, ok: 0, late: 0, ls: 0, ln: 0 })
    c.n++; c.b += d.cost; c.w += d.w || 0
    const sc = slaCat(d); if (sc === 'ok') c.ok++; else if (sc === 'late') c.late++
    if (d.st === 5 && d.dlv) { c.ls += Math.max(0, dayN(jkt(d.dlv)) - dayN(d.ymd)); c.ln++ }
  }
  const dow = [0, 0, 0, 0, 0, 0, 0]; L.forEach((d) => dow[d.date.getDay()]++)
  return { yms, L, mon, city: Object.values(city), dow }
}
const anSortKey = { n: (c) => c.n, b: (c) => c.b, pr: (c) => c.b / c.n, pk: (c) => (c.w ? c.b / c.w : 0), ot: (c) => (c.ok + c.late ? c.ok / (c.ok + c.late) : -1), ld: (c) => (c.ln ? c.ls / c.ln : -1) }
V.an = () => {
  const A = anData(), mx = Math.max(...A.mon.map((x) => x.n), 1), mb = Math.max(...A.mon.map((x) => x.b), 1)
  const tot = A.L.reduce((a, d) => a + d.cost, 0), wt = A.L.reduce((a, d) => a + (d.w || 0), 0)
  const C = [...A.city].sort((a, b) => anSortKey[ANS](b) - anSortKey[ANS](a)).slice(0, 30)
  const thS = (k, t) => `<th><a href="#" data-ans="${k}" style="color:inherit${ANS === k ? ';text-decoration:underline' : ''}">${t}${ANS === k ? ' ▼' : ''}</a></th>`
  const HR = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'], md = Math.max(...A.dow, 1)
  const mLab = (ym) => `${MN[Number(ym.slice(5)) - 1]} ${ym.slice(2, 4)}`
  return `<div class="note">Analitik kiriman akun Anda untuk bahan keputusan bisnis: tren volume dan biaya, serta biaya dan kecepatan kirim per kota tujuan.</div>
<div class="c" style="margin-bottom:14px"><div class="tools"><label class="mu">Periode <select id="anp">${[3, 6, 12].map((n) => `<option value="${n}"${n === ANP ? ' selected' : ''}>${n} bulan terakhir</option>`).join('')}</select></label><span class="mu">${A.L.length} resi</span><button class="btn s" id="anx">⬇ Unduh analitik (Excel)</button></div></div>
<div class="g k4"><div class="c kpi"><small>Total resi</small><div>${A.L.length}</div></div><div class="c kpi"><small>Total biaya kirim</small><div>${rp(tot)}</div></div><div class="c kpi"><small>Rata-rata per resi</small><div>${rp(A.L.length ? tot / A.L.length : 0)}</div></div><div class="c kpi"><small>Rata-rata per kg</small><div>${rp(wt ? tot / wt : 0)}</div></div></div>
<div class="g k2" style="margin-top:14px"><div class="c"><h3>Tren jumlah resi per bulan</h3><div class="trend" style="gap:10px">${A.mon.map((x) => `<div style="background:none;opacity:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;min-height:0;height:100%" title="${mLab(x.ym)}: ${x.n} resi"><b style="font-size:12px">${x.n}</b><div style="width:100%;flex:none;height:${Math.max((x.n / mx) * 100 - 18, 2)}%;background:var(--pr);border-radius:4px 4px 0 0;opacity:.85"></div></div>`).join('')}</div><div style="display:flex;gap:10px;color:var(--mu);font-size:11px;margin-top:4px">${A.mon.map((x) => `<span style="flex:1;text-align:center">${mLab(x.ym)}</span>`).join('')}</div></div>
<div class="c"><h3>Tren biaya kirim per bulan</h3><div class="trend" style="gap:10px">${A.mon.map((x) => `<div style="background:none;opacity:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;min-height:0;height:100%" title="${mLab(x.ym)}: ${rp(x.b)}"><b style="font-size:11px">${x.b >= 1e6 ? (x.b / 1e6).toFixed(1).replace('.', ',') + ' jt' : Math.round(x.b / 1e3) + ' rb'}</b><div style="width:100%;flex:none;height:${Math.max((x.b / mb) * 100 - 18, 2)}%;background:var(--ok);border-radius:4px 4px 0 0;opacity:.85"></div></div>`).join('')}</div><div style="display:flex;gap:10px;color:var(--mu);font-size:11px;margin-top:4px">${A.mon.map((x) => `<span style="flex:1;text-align:center">${mLab(x.ym)}</span>`).join('')}</div></div></div>
<div class="c" style="margin-top:14px"><h3>Per bulan</h3><div class="tw"><table><tr><th>Bulan</th><th>Resi</th><th>Berat</th><th>Biaya kirim</th><th>Rata-rata/resi</th><th>Rata-rata/kg</th></tr>${[...A.mon].reverse().map((x) => `<tr><td><b>${mLab(x.ym)}</b></td><td>${x.n}</td><td>${kgf(x.w)} kg</td><td>${rp(x.b)}</td><td>${x.n ? rp(x.pr) : '–'}</td><td>${x.w ? rp(x.pk) : '–'}</td></tr>`).join('')}</table></div></div>
<div class="c" style="margin-top:14px"><h3>Biaya dan kecepatan per kota tujuan</h3><p class="mu" style="margin-top:0">Klik judul kolom untuk mengurutkan. Tepat waktu dihitung dari paket yang sudah selesai (retur dihitung terlambat). Menampilkan 30 kota teratas; unduhan Excel berisi semua.</p><div class="tw"><table><tr><th>Kota tujuan</th>${thS('n', 'Resi')}${thS('b', 'Biaya kirim')}${thS('pr', 'Rata-rata/resi')}${thS('pk', 'Rata-rata/kg')}${thS('ld', 'Rata-rata lama kirim')}${thS('ot', '% tepat waktu')}</tr>${C.map((c) => `<tr><td><b>${e(c.k)}</b></td><td>${c.n}</td><td>${rp(c.b)}</td><td>${rp(c.b / c.n)}</td><td>${c.w ? rp(c.b / c.w) : '–'}</td><td>${c.ln ? (c.ls / c.ln).toFixed(1).replace('.', ',') + ' hari' : '–'}</td><td>${c.ok + c.late ? Math.round((c.ok / (c.ok + c.late)) * 100) + '%' : '–'}</td></tr>`).join('') || '<tr><td colspan="7" class="mu">Belum ada kiriman pada periode ini.</td></tr>'}</table></div></div>
<div class="c" style="margin-top:14px"><h3>Hari kirim tersibuk</h3>${HR.map((h, i) => `<div class="bar"><span>${h}</span><span><i style="width:${(A.dow[i] / md) * 100}%"></i></span><span>${A.dow[i]}</span></div>`).join('')}</div>`
}
I.an = () => {
  $('#anp').onchange = (ev) => { ANP = Number(ev.target.value); again() }
  $('#m').querySelectorAll('[data-ans]').forEach((a) => (a.onclick = (ev) => { ev.preventDefault(); ANS = a.dataset.ans; again() }))
  $('#anx').onclick = async () => {
    const A = anData(), b = (v) => ({ value: v, fontWeight: 'bold' }), v = (x) => ({ value: x === '' ? null : x })
    const s1 = [['Bulan', 'Resi', 'Berat (kg)', 'Biaya kirim', 'Rata-rata per resi', 'Rata-rata per kg'].map(b), ...A.mon.map((x) => [x.ym, x.n, Math.round(x.w * 10) / 10, x.b, Math.round(x.pr), Math.round(x.pk)].map(v))]
    const s2 = [['Kota tujuan', 'Resi', 'Biaya kirim', 'Rata-rata per resi', 'Rata-rata per kg', 'Rata-rata lama kirim (hari)', 'Tepat waktu', 'Terlambat', '% tepat waktu'].map(b), ...[...A.city].sort((p, q) => q.n - p.n).map((c) => [c.k, c.n, c.b, Math.round(c.b / c.n), c.w ? Math.round(c.b / c.w) : '', c.ln ? Math.round((c.ls / c.ln) * 10) / 10 : '', c.ok, c.late, c.ok + c.late ? Math.round((c.ok / (c.ok + c.late)) * 100) : ''].map(v))]
    const nm = `analitik-kiriman-${S.U.cl || 'semua'}-${ANP}bulan.xlsx`
    try { await writeExcelFile([{ sheet: 'Per bulan', data: s1 }, { sheet: 'Per kota', data: s2 }]).toFile(nm); logEv('export.analitik', nm, { resi: A.L.length }); tst('Excel disimpan: ' + nm) } catch (err) { tst('Unduhan gagal (' + (err?.message || err) + ')') }
  }
}
const tpRows = (label, list, val = 'Jumlah resi') => [['No', label, val], ...list.map(([k, v], i) => [i + 1, k === 'undefined' || k === '' ? '–' : k, v])]
I.tp = () => {
  $('#tpm').onchange = () => { TPM = $('#tpm').value; again() }
  $('#tpx').onclick = async () => {
    const D = tpD(), per = TPM ? `${MN[Number(TPM.slice(5)) - 1]} ${TPM.slice(0, 4)}` : 'Semua periode', nm = `laporan-top-kiriman-${S.U.cl || (S.U.role === 'm' ? 'semua-klien' : 'grup')}-${TPM || 'semua'}.xlsx`
    const cs = [...new Set(S.D.map((d) => d.cl))], lab = cs.length === 1 ? cn(cs[0]) : S.U.role === 'm' && S.D.length === S.ALL.length ? 'Semua klien' : cs.map(cn).join(', ')
    const sheets = withD(D, () => {
      const sp = {}; S.D.forEach((d) => (sp[d.dst] = (sp[d.dst] || 0) + d.cost))
      return [
        { sheet: 'Ringkasan', data: [['Laporan Top Kiriman'], ['Akun', lab], ['Periode', per], ['Jumlah resi', S.D.length], ['Terkirim (POD)', S.D.filter((d) => d.st === 5).length], ['Ada kendala', S.D.filter((d) => d.issue).length]] },
        { sheet: 'Top destinasi', data: tpRows('Destinasi', cnt('dst')) },
        { sheet: 'Top layanan', data: tpRows('Layanan', cnt('svc')) },
        { sheet: 'Top vendor', data: tpRows('Vendor', cnt('vendor')) },
        { sheet: 'Top biaya per destinasi', data: tpRows('Destinasi', Object.entries(sp).sort((x, y) => y[1] - x[1]), 'Total biaya (Rp)') },
        { sheet: 'Top penerima', data: tpRows('Penerima', cnt('rcv')) },
        { sheet: 'Top jenis kendala', data: tpRows('Kendala', cnt('x', (d) => d.issue || 'zz').filter((x) => x[0] !== 'zz')) },
        ...(S.U.role === 'm' && X.tpx ? X.tpx() : []),
      ]
    })
    try { await writeExcelFile(sheets).toFile(nm); logEv('export.top_report', nm, { periode: TPM || 'semua', baris: D.length }); tst('Laporan disimpan: ' + nm) } catch (err) { tst('Unduhan gagal (' + (err?.message || err) + ')') }
  }
}

const scopeTK = () => { const cs = new Set(S.D.map((d) => d.cl)); const ids = S.U.cl ? [S.U.cl] : S.U.cls; return S.TK.filter((t) => ids.includes(t.client_id) || cs.has(t.client_id)) }
V.kd = () => {
  const TK = scopeTK(), openFor = new Set(TK.filter((t) => t.status !== 'Selesai').map((t) => t.awb))
  return `<div class="g k2"><div class="c"><h3>Kiriman bermasalah</h3><div class="tw"><table><tr><th>Resi</th><th>Kendala</th><th>Vendor</th><th>Tujuan</th><th></th></tr>${S.D.filter((d) => d.issue).map((d) => `<tr><td><b>${e(d.awb)}</b></td><td><span class="b er">${e(d.issue)}</span></td><td>${e(d.vendor)}</td><td>${e(d.dst)}</td><td>${openFor.has(d.awb) ? '<span class="b wa">Tiket dibuat</span>' : `<button class="btn s" data-k="${e(d.awb)}">Buat tiket</button>`}${S.U.role === 'm' ? ` <button class="btn s" data-rs="${e(d.awb)}">✔ Tandai selesai</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" style="color:var(--mu)">Tidak ada kiriman bermasalah.</td></tr>'}</table></div></div>
<div class="c"><h3>Tiket komplain</h3><div class="tw"><table><tr><th>Tiket</th>${sk() ? '<th>Klien</th>' : ''}<th>Resi</th><th>Masalah</th><th>Status</th></tr>${TK.map((t) => `<tr class="r" data-t="${e(t.id)}"><td><b>${tkNo(t)}</b></td>${sk() ? `<td>${e(cn(t.client_id))}</td>` : ''}<td>${e(t.awb || '–')}</td><td>${e(t.subject)}</td><td><span class="b ${tkb(t.status)}">${e(t.status)}</span></td></tr>`).join('') || '<tr><td colspan="5" style="color:var(--mu)">Belum ada tiket.</td></tr>'}</table></div></div></div>${evalCard()}`
}
// ---------- evaluasi kendala per bulan (riwayat tidak dihapus saat selesai) ----------------------
const scopeISS = () => { const ids = new Set(S.U.cl ? [S.U.cl] : S.U.role === 'm' ? S.CL.map((c) => c.id) : S.U.cls); return S.ISS.filter((x) => ids.has(x.client_id)) }
const ymd = (t) => String(t || '').slice(0, 10)
let EVM = ''
const evalCard = () => {
  const L = scopeISS(), ms = [...new Set(L.map((x) => ymd(x.opened_at).slice(0, 7)))].sort().reverse()
  if (!EVM || !ms.includes(EVM)) EVM = ms[0] || today().slice(0, 7)
  const R = L.filter((x) => ymd(x.opened_at).slice(0, 7) === EVM), days = (x) => (new Date(x.resolved_at) - new Date(x.opened_at)) / 864e5
  const vend = [...new Set(R.map((x) => x.vendor || '–'))].sort()
  const row = (n, l) => { const s = l.filter((x) => x.resolved_at), avg = s.length ? s.reduce((a, x) => a + days(x), 0) / s.length : null; return `<tr><td><b>${e(n)}</b></td><td>${l.length}</td><td>${s.length}</td><td>${l.length - s.length}</td><td>${s.filter((x) => x.auto_resolved).length}</td><td>${avg == null ? '–' : avg.toFixed(1).replace('.', ',') + ' hari'}</td></tr>` }
  return `<div class="c" style="margin-top:14px"><h3>Evaluasi kendala per bulan</h3><p style="color:var(--mu);margin-top:0">Kendala yang selesai tidak dihapus, hanya ditandai selesai (otomatis saat paket terkirim/POD, atau manual dengan catatan). Dipakai untuk evaluasi dengan vendor.</p>
    <div class="tools"><select id="evm">${(ms.length ? ms : [EVM]).map((m) => `<option value="${m}"${m === EVM ? ' selected' : ''}>${MN[Number(m.slice(5)) - 1] || m} ${m.slice(0, 4)}</option>`).join('')}</select><button class="btn s" id="evx">⬇ Ekspor Excel</button></div>
    <div class="tw"><table><tr><th>Vendor</th><th>Total kendala</th><th>Selesai</th><th>Masih terbuka</th><th>Selesai otomatis (POD)</th><th>Rata-rata waktu selesai</th></tr>${vend.map((v) => row(v, R.filter((x) => (x.vendor || '–') === v))).join('')}${vend.length > 1 ? row('Semua vendor', R) : ''}${R.length ? '' : '<tr><td colspan="6" style="color:var(--mu)">Belum ada kendala tercatat di bulan ini.</td></tr>'}</table></div>
    ${R.length ? `<div class="tw" style="margin-top:10px"><table><tr><th>Resi</th>${sk() ? '<th>Klien</th>' : ''}<th>Vendor</th><th>Kendala</th><th>Dibuka</th><th>Status</th><th>Selesai</th><th>Catatan penyelesaian</th></tr>${R.map((x) => `<tr><td><b>${e(x.awb)}</b></td>${sk() ? `<td>${e(cn(x.client_id))}</td>` : ''}<td>${e(x.vendor || '–')}</td><td>${e(x.issue)}</td><td>${fd(x.opened_at)}</td><td>${x.resolved_at ? '<span class="b ok">Selesai</span>' : '<span class="b er">Terbuka</span>'}</td><td>${x.resolved_at ? fd(x.resolved_at) + ` <small>(${days(x).toFixed(1).replace('.', ',')} hari)</small>` : '–'}</td><td style="white-space:normal">${e(x.resolution || '')}${x.resolved_by_email && x.resolved_at && !x.auto_resolved ? ` <small>· ${e(x.resolved_by_email)}</small>` : ''}</td></tr>`).join('')}</table></div>` : ''}</div>`
}
I.kd = () => {
  const m = $('#evm')
  if (m) m.onchange = () => { EVM = m.value; again() }
  const x = $('#evx')
  if (x) x.onclick = async () => {
    const R = scopeISS().filter((r) => ymd(r.opened_at).slice(0, 7) === EVM), days = (r) => (r.resolved_at ? Math.round(((new Date(r.resolved_at) - new Date(r.opened_at)) / 864e5) * 10) / 10 : '')
    await writeExcelFile([['Resi', 'Klien', 'Kode klien', 'Vendor', 'Kendala', 'Dibuka', 'Status', 'Selesai', 'Lama (hari)', 'Selesai otomatis', 'Catatan penyelesaian', 'Oleh'], ...R.map((r) => [r.awb, cn(r.client_id), r.client_id, r.vendor || '', r.issue, ymd(r.opened_at), r.resolved_at ? 'Selesai' : 'Terbuka', ymd(r.resolved_at), days(r), r.auto_resolved ? 'Ya' : 'Tidak', r.resolution || '', r.resolved_by_email || ''])]).toFile(`kendala-${EVM}.xlsx`)
    logEv('export.issue_report', EVM, { baris: R.length })
  }
}

// Template booking (permintaan user 2026-12-10): kolom jelas + contoh + sheet Petunjuk; pembaca menerima variasi nama kolom.
const BF = [
  { k: 'ref', h: 'No Referensi', syn: ['no referensi', 'referensi', 'no ref', 'ref', 'reference', 'no do', 'do', 'nomor do', 'no order', 'order id', 'no pesanan', 'no invoice', 'external number', 'no eksternal'], ex: ['DO-0001', 'DO-0002'], note: 'Opsional. Nomor milik Anda (mis. no DO / no order) untuk mencocokkan kiriman. Ikut tercetak sebagai External Number di vendor.' },
  { k: 'ship', h: 'Nama Pengirim', req: 1, syn: ['nama pengirim', 'pengirim', 'shipper', 'shipper name', 'nama shipper', 'nama toko', 'toko', 'sender'], ex: ['CONTOH Toko Maju Jaya', 'CONTOH Toko Maju Jaya'], note: 'Nama pengirim / toko yang tercetak di resi (shipper name).' },
  { k: 'name', h: 'Nama Penerima', req: 1, syn: ['nama penerima', 'penerima', 'nama', 'receiver', 'receiver name', 'consignee', 'nama konsumen', 'nama pembeli'], ex: ['CONTOH Budi Santoso', 'CONTOH Siti Aminah'], note: 'Nama lengkap penerima paket.' },
  { k: 'phone', h: 'No HP Penerima', req: 1, syn: ['no hp penerima', 'no hp', 'nomor hp', 'hp', 'telepon', 'telp', 'no telp', 'no telepon', 'nomor telepon', 'phone', 'whatsapp', 'wa', 'kontak'], ex: ['081234567890', '085712345678'], note: 'Boleh diawali 08 atau 62. Angka 0 di depan otomatis dipulihkan bila hilang di Excel.' },
  { k: 'addr', h: 'Alamat Lengkap', req: 1, syn: ['alamat lengkap', 'alamat', 'alamat penerima', 'address', 'alamat tujuan'], ex: ['Jl. Merdeka No. 10 RT 02/RW 05', 'Perum Griya Asri Blok C3 No. 7'], note: 'Nama jalan, nomor, RT/RW, patokan.' },
  { k: 'kec', h: 'Kecamatan', syn: ['kecamatan', 'kec', 'district', 'subdistrict'], ex: ['Sumur Bandung', 'Tembalang'], note: 'Opsional, membantu kurir.' },
  { k: 'city', h: 'Kota/Kabupaten Tujuan', req: 1, syn: ['kota kabupaten tujuan', 'kota tujuan', 'kota', 'kabupaten', 'kota kabupaten', 'tujuan', 'destinasi', 'city', 'destination'], ex: ['Bandung', 'Semarang'], note: 'Nama kota atau kabupaten tujuan.' },
  { k: 'zip', h: 'Kode Pos', syn: ['kode pos', 'kodepos', 'zip', 'postal code'], ex: ['40111', '50275'], note: 'Opsional.' },
  { k: 'p', h: 'Panjang (cm)', syn: ['panjang cm', 'panjang', 'p', 'length'], ex: [30, 40], note: 'Opsional. Untuk berat volume (P × L × T ÷ 6.000; layanan kargo ÷ 4.000; Indah Cargo ÷ 5.000).' },
  { k: 'l', h: 'Lebar (cm)', syn: ['lebar cm', 'lebar', 'l', 'width'], ex: [20, 30], note: 'Opsional.' },
  { k: 't', h: 'Tinggi (cm)', syn: ['tinggi cm', 'tinggi', 't', 'height'], ex: [10, 25], note: 'Opsional.' },
  { k: 'kg', h: 'Berat (kg)', req: 1, syn: ['berat kg', 'berat', 'weight', 'berat kg aktual', 'kg'], ex: [1, 2.5], note: 'Berat aktual dalam kilogram, mis. 1 atau 2,5. Yang ditagih adalah yang lebih besar antara berat aktual dan berat volume, dibulatkan ke atas.' },
  { k: 'svc', h: 'Layanan', req: 1, syn: ['layanan', 'service', 'produk', 'jenis layanan', 'servis'], ex: ['REGPACK', 'REG'], note: 'Contoh Lion Parcel: REGPACK / BOSSPACK / JAGOPACK / BIGPACK. ID Express: Reguler / iDtruck. Sicepat: REG / BEST / GOKIL.' },
  { k: 'vend', h: 'Vendor', syn: ['vendor', 'ekspedisi', 'kurir', 'courier', 'jasa kirim'], ex: ['Lion Parcel', 'Sicepat'], note: 'Opsional: Lion Parcel / ID Express / Sicepat / Indah Cargo. Bila kosong ditebak dari Layanan.' },
  { k: 'isi', h: 'Isi Barang', req: 1, syn: ['isi barang', 'isi', 'isi paket', 'barang', 'deskripsi', 'deskripsi barang', 'nama barang', 'contents', 'item'], ex: ['Pakaian', 'Sparepart motor'], note: 'Jenis barang di dalam paket.' },
  { k: 'nv', h: 'Nilai Barang (Rp)', syn: ['nilai barang rp', 'nilai barang', 'harga barang', 'nilai', 'goods value'], ex: [150000, 2000000], note: 'Opsional. Isi bila barang ingin diasuransikan.' },
  { k: 'note', h: 'Catatan', syn: ['catatan', 'keterangan', 'note', 'notes', 'instruksi'], ex: ['', 'Mohon diasuransikan'], note: 'Opsional, catatan untuk tim TANLOGSID.' },
]
const hnorm = (x) => String(x ?? '').toLowerCase().replace(/\*/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const BMAP = (() => { const m = {}; BF.forEach((f) => [f.h, ...f.syn].forEach((s) => (m[hnorm(s)] = f.k))); return m })()
const bookClient = () => S.U.cl || (S.U.cls.length === 1 ? S.U.cls[0] : null)
// Vendor dari layanan bila kolom Vendor kosong.
const vendOf = (v, svc) => {
  const x = String(v || '').toLowerCase(), s = String(svc || '').toLowerCase().replace(/[^a-z]/g, '')
  if (/lion/.test(x)) return 'Lion Parcel'; if (/id ?ex|idx/.test(x)) return 'ID Express'; if (/sicepat|si cepat/.test(x)) return 'Sicepat'; if (/indah/.test(x)) return INDAH
  if (/pack$|^(regpack|bosspack|jagopack|bigpack|onepack|interpack|dokpack)/.test(s)) return 'Lion Parcel'
  if (/^(reguler|idtruck|idlite|idday|idnextday|standard)$/.test(s)) return 'ID Express'
  if (/^(reg|best|gokil|siuntung|halu|cargo|sds)$/.test(s)) return 'Sicepat'
  return ''
}
const kgUp = (w) => Math.max(1, Math.ceil((Number(w) || 0) - 1e-9))
const dnorm = (v) => String(v ?? '').toLowerCase().replace(/kota administrasi|kabupaten|kab\.?|kota/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()
const snorm = (v) => String(v ?? '').toLowerCase().replace(/[^a-z]/g, '')
// Berat ditagih = maks(berat aktual, P×L×T/div), dibulatkan ke atas per kg. div 6000; layanan kargo 4000 (user 2026-12-11).
// raw4/vol4/kg4/idx4 = versi ÷4000 untuk layanan kargo (iDtruck, Bigpack, Jagopack, Gokil).
// raw5/vol5 = versi ÷5000 untuk Indah Cargo (S&K Indah, dipilih Bos 2026-12-16). act/dim untuk packing kayu Indah.
export const bkKg = (kg, p, l, t, div = 6000) => { const dm = p > 0 && l > 0 && t > 0 ? p * l * t : 0, vol = dm / div, vol4 = dm / 4000, vol5 = dm / 5000, raw = Math.max(Number(kg) || 0, vol), raw4 = Math.max(Number(kg) || 0, vol4), raw5 = Math.max(Number(kg) || 0, vol5); return { vol: Math.round(vol * 100) / 100, kg: kgUp(raw), idx: idxKg(raw), raw, vol4: Math.round(vol4 * 100) / 100, raw4, kg4: kgUp(raw4), idx4: idxKg(raw4), vol5: Math.round(vol5 * 100) / 100, raw5, idx5: tolKg(raw5), act: Number(kg) || 0, dim: [p, l, t] } }
export const bkKgFor = (w, vendor, svc) => (vendor === INDAH ? { raw: w.raw5, kg: w.idx5, idx: w.idx5 } : isCargoSvc(vendor, svc) ? { raw: w.raw4, kg: w.kg4, idx: w.idx4 } : { raw: w.raw, kg: w.kg, idx: w.idx })
// Estimasi ongkir per akun: harga/kg dari kiriman terakhir akun ini ke tujuan + layanan yang sama (harga yang memang ditagihkan ke akun ini).
// Admin memakai X.estBook dulu (tarif publish resmi untuk klien publish rate).
export const estBook = (cl, vendor, svc, city, kg) => {
  if (!cl || !city || !(kg > 0)) return null
  if (X.estBook) { const r = X.estBook(cl, vendor, svc, city, kg); if (r?.price) return r }
  const f = quoteTariff(cl, vendor || vendOf('', svc), svc, city, kg); if (f) return f
  const c = dnorm(city), sv = snorm(svc)
  let best = null
  for (const d of S.ALL) if (d.cl === cl && d.cp > 0 && d.w > 0 && dnorm(d.dst) === c && snorm(d.svc) === sv && (!vendor || d.vendor === vendor) && (!best || d.ymd > best.ymd)) best = d
  if (!best) return null
  const per = best.cp / kgUp(best.w)
  return { price: Math.round((per * kg) / 100) * 100, how: `≈ ${rp(Math.round(per))}/kg dari kiriman ${fd(best.ymd)}` }
}
// Harga Cek Ongkir dari tarif publish resmi × faktor harga akun (dihitung admin dari aturan Master Klien).
export const svcKey = (vendor, svc) => { const s = String(svc || '').toUpperCase().replace(/[^A-Z]/g, ''); return vendor === 'Sicepat' ? (/GOKIL|CARGO|KARGO/.test(s) ? 'GOKIL' : /BEST/.test(s) ? 'BEST' : 'REG') : s }
export const quoteTariff = (cl, vendor, svc, city, kg) => {
  const k = svcKey(vendor, svc), f = S.QF.find((q) => q.client_id === cl && q.vendor === vendor && q.service === k)
  if (!f) return null
  const t = vendorTariff(vendor, k === 'REG' && vendor === 'Sicepat' ? 'Reguler' : k, city, kg)
  if (!t) return null
  return { price: Math.round((t.price * Number(f.factor)) / 100) * 100, how: 'tarif ' + vendor + ' ' + k + ' sesuai harga akun' }
}
const bkIns = (cl, vendor, nv) => (nv > 0 ? Math.round(nv * (cl === 'KT100102' ? ({ 'Lion Parcel': 0.0027, 'ID Express': 0.002, Sicepat: 0.0025, [INDAH]: 0.002 }[vendor] || 0.003) : 0.003)) : 0)
const bkTpl = () => {
  const hd = (t, req) => ({ value: t + (req ? ' *' : ''), fontWeight: 'bold', color: '#FFFFFF', backgroundColor: req ? '#800020' : '#8A6D74' })
  const book = [BF.map((f) => hd(f.h, f.req)), ...[0, 1].map((i) => BF.map((f) => (f.k === 'phone' || f.k === 'zip' ? { value: String(f.ex[i]), type: String } : f.ex[i] === '' ? null : f.ex[i])))]
  const help = [[{ value: 'Petunjuk pengisian template booking TANLOGSID', fontWeight: 'bold' }], [], ['1. Isi data di sheet "Booking", satu baris = satu paket.'], ['2. Kolom bertanda * (warna merah marun) wajib diisi. Kolom abu-abu opsional.'], ['3. Hapus 2 baris CONTOH sebelum mengunggah (baris yang namanya diawali CONTOH otomatis dilewati).'], ['4. Jangan ubah baris judul kolom. Simpan sebagai .xlsx lalu unggah di menu Upload Booking.'], ['5. Maksimal 1.000 baris per file.'], [],
    [{ value: 'Kolom', fontWeight: 'bold' }, { value: 'Wajib', fontWeight: 'bold' }, { value: 'Keterangan', fontWeight: 'bold' }, { value: 'Contoh', fontWeight: 'bold' }], ...BF.map((f) => [f.h, f.req ? 'Ya' : 'Tidak', f.note, String(f.ex[0])])]
  return writeExcelFile([
    { sheet: 'Booking', data: book, columns: BF.map((f) => ({ width: f.k === 'addr' ? 40 : f.k === 'svc' || f.k === 'name' || f.k === 'city' ? 22 : 16 })) },
    { sheet: 'Petunjuk', data: help, columns: [{ width: 24 }, { width: 8 }, { width: 90 }, { width: 24 }] },
  ]).toFile('template-booking-tanlogsid.xlsx')
}
// Baca file booking: cari baris judul (10 baris pertama), cocokkan nama kolom secara longgar.
// Baris judul: baris pertama (dari 10 teratas) yang punya ≥3 kolom dikenal; kalau tidak ada, baris pertama yang terisi.
const bookHead = (raw) => {
  for (let i = 0; i < Math.min(raw.length, 10); i++) { const m = (raw[i] || []).map((x) => BMAP[hnorm(x)] || null); if (m.filter(Boolean).length >= 3) return { hi: i, map: m } }
  const i = raw.findIndex((r) => (r || []).some((v) => v !== null && v !== ''))
  return { hi: Math.max(i, 0), map: (raw[Math.max(i, 0)] || []).map((x) => BMAP[hnorm(x)] || null) }
}
const parseBook = (raw, ov) => {
  let { hi, map } = ov || bookHead(raw)
  map = map.slice()
  const seen = new Set(), unk = []
  map = map.map((k, i) => { if (!k) { const t = String(raw[hi][i] ?? '').trim(); if (t) unk.push(t); return null } if (seen.has(k)) return null; seen.add(k); return k })
  const missCol = BF.filter((f) => f.req && !seen.has(f.k)).map((f) => f.h)
  const str = (v) => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim())
  let skipped = 0
  const rows = raw.slice(hi + 1).filter((r) => (r || []).some((v) => v !== null && v !== '')).map((r) => { const o = {}; map.forEach((k, i) => k && (o[k] = str(r[i]))); return o }).filter((o) => (/^contoh\b/i.test(o.name || '') ? (skipped++, false) : true))
  rows.forEach((o) => {
    let ph = (o.phone || '').replace(/[^\d+]/g, '').replace(/^\+/, '')
    if (/^8\d{7,}$/.test(ph)) ph = '0' + ph
    o.phone = ph
    o.kgn = Number(String(o.kg || '').toLowerCase().replace('kg', '').replace(',', '.').trim())
    const num = (v) => Number(String(v || '').toLowerCase().replace(/[a-z]/g, '').replace(',', '.').trim()) || 0
    o.pn = num(o.p); o.ln = num(o.l); o.tn = num(o.t); o.nvn = Number(String(o.nv || '').replace(/[^\d]/g, '')) || 0
    o.vendor = vendOf(o.vend, o.svc)
    const w = bkKg(o.kgn, o.pn, o.ln, o.tn, o.vendor === INDAH ? 5000 : isCargoSvc(o.vendor, o.svc) ? 4000 : 6000); o.vol = w.vol; o.ck = w.kg
    o.miss = BF.filter((f) => f.req && (f.k === 'kg' ? !(o.kgn > 0) : !o[f.k])).map((f) => f.h)
    if (o.phone && !/^(0|62)\d{7,14}$/.test(o.phone) && !o.miss.includes('No HP Penerima')) o.miss.push('No HP tidak valid')
  })
  return { rows, missCol, unk, skipped, cols: [...seen], hi, map }
}
const bookEst = (o, cl) => { const r = estBook(cl, o.vendor, o.svc, o.city, o.ck); return r ? { price: r.price + bkIns(cl, o.vendor, o.nvn), how: r.how + (o.nvn ? ' + asuransi' : '') } : null }
const bookOut = (o, cl) => ({
  client_ref: (o.ref || '').slice(0, 100) || null, shipper_name: o.ship.slice(0, 300), district: (o.kec || '').replace(/^kec(amatan)?\.?\s*/i, '').slice(0, 100) || null, zip_code: (o.zip || '').slice(0, 10) || null, length_cm: o.pn || null, width_cm: o.ln || null, height_cm: o.tn || null, chargeable_kg: o.ck, vendor: o.vendor || null, goods_value: o.nvn || null,
  est_price: bookEst(o, cl)?.price ?? null, est_note: bookEst(o, cl)?.how ?? null,
  client_id: cl, receiver_name: o.name.slice(0, 300),
  address: [o.addr, o.kec && 'Kec. ' + o.kec.replace(/^kec(amatan)?\.?\s*/i, ''), o.zip].filter(Boolean).join(', ').slice(0, 300),
  city: o.city.slice(0, 300), phone: o.phone.slice(0, 50), weight_kg: o.kgn, service: o.svc.slice(0, 100) || null,
  contents: [o.isi, o.note && 'Catatan: ' + o.note].filter(Boolean).join(' · ').slice(0, 300) || null,
})
// Bila SQL 0019 belum dijalankan: simpan data tambahan ke kolom lama supaya booking tetap terkirim.
const bookOld = (b) => ({ client_id: b.client_id, receiver_name: b.receiver_name, address: b.address, city: b.city, phone: b.phone, weight_kg: b.weight_kg, service: [b.vendor, b.service].filter(Boolean).join(' ').slice(0, 100) || null,
  contents: [b.contents, b.client_ref && 'Ref: ' + b.client_ref, 'Pengirim: ' + b.shipper_name, b.length_cm && `Dimensi ${b.length_cm}×${b.width_cm}×${b.height_cm} cm`, 'Berat ditagih ' + b.chargeable_kg + ' kg', b.goods_value && 'Nilai barang Rp' + b.goods_value.toLocaleString('id-ID'), b.est_price && 'Estimasi Rp' + b.est_price.toLocaleString('id-ID')].filter(Boolean).join(' · ').slice(0, 300) })
// ---------- Cek Ongkir (permintaan user 2026-12-10: asal pickup kecamatan, tujuan kecamatan/kelurahan, S&K, SLA) ----------
let AF = null
const afLoad = () => AF || (AF = (() => { try { return JSON.parse(localStorage.getItem('tanlogs_area') || 'null') } catch { return null } })() || { ok: 'JAKARTA BARAT', okc: 'GROGOL PETAMBURAN', dk: '', dkc: '', dkl: '', kg: 1, p: '', l: '', t: '', nv: '' })
// Form area bersama (portal Cek Ongkir & Kalkulator Internal).
export const areaForm = () => { const a = afLoad(); const inp = (id, lab, v, w, extra = '') => `<label class="mu">${lab}<br><input id="${id}" value="${e(v ?? '')}" style="width:${w}px" ${extra}></label>`
  return `<div class="tools"><b style="align-self:center;min-width:90px">Asal pickup</b>${inp('af-ok', 'Kota/Kabupaten', a.ok, 190, 'list="af-okl"')}${inp('af-okc', 'Kecamatan', a.okc, 190, 'list="af-okcl"')}</div>
  <div class="tools"><b style="align-self:center;min-width:90px">Tujuan</b>${inp('af-dk', 'Kota/Kabupaten', a.dk, 190, 'list="af-okl" placeholder="mis. BANDUNG"')}${inp('af-dkc', 'Kecamatan', a.dkc, 190, 'list="af-dkcl"')}${inp('af-dkl', 'Kelurahan/Desa', a.dkl, 190, 'list="af-dkll"')}</div>
  <div class="tools"><b style="align-self:center;min-width:90px">Paket</b>${inp('af-kg', 'Berat (kg)', a.kg, 80, 'type="number" min="0.1" step="0.1"')}${inp('af-p', 'P (cm)', a.p, 60, 'type="number" min="0"')}${inp('af-l', 'L (cm)', a.l, 60, 'type="number" min="0"')}${inp('af-t', 'T (cm)', a.t, 60, 'type="number" min="0"')}${inp('af-nv', 'Nilai barang (opsional)', a.nv, 140, 'type="number" min="0"')}<button class="btn" id="af-go" style="align-self:end">Cek ongkir</button></div>
  <datalist id="af-okl"></datalist><datalist id="af-okcl"></datalist><datalist id="af-dkcl"></datalist><datalist id="af-dkll"></datalist>`
}
export const bindArea = (run) => {
  const fill = (id, list) => { const d = $('#' + id); if (d) d.innerHTML = list.map((x) => `<option value="${e(x)}">`).join('') }
  kotaList().then((l) => fill('af-okl', l))
  const okc = () => kecList($('#af-ok').value).then((l) => fill('af-okcl', l)), dkc = () => kecList($('#af-dk').value).then((l) => fill('af-dkcl', l)), dkl = () => kelList($('#af-dk').value, $('#af-dkc').value).then((l) => fill('af-dkll', l))
  // Ganti kota mengosongkan kecamatan/kelurahan lama (yang tidak ada di kota baru), lalu hitung ulang otomatis.
  let tm = null
  const auto = () => { clearTimeout(tm); tm = setTimeout(() => { if ($('#af-go')?.isConnected && $('#af-dk').value.trim() && Number($('#af-kg').value) > 0) go_() }, 250) }
  $('#af-ok').onchange = () => { $('#af-okc').value = ''; okc(); auto() }
  $('#af-dk').onchange = () => { $('#af-dkc').value = ''; $('#af-dkl').value = ''; dkc(); dkl(); auto() }
  $('#af-dkc').onchange = () => { $('#af-dkl').value = ''; dkl(); auto() }
  for (const id of ['af-okc', 'af-dkl', 'af-kg', 'af-p', 'af-l', 'af-t', 'af-nv']) $('#' + id).onchange = auto
  okc(); dkc(); dkl()
  const go_ = () => { AF = { ok: $('#af-ok').value.trim(), okc: $('#af-okc').value.trim(), dk: $('#af-dk').value.trim(), dkc: $('#af-dkc').value.trim(), dkl: $('#af-dkl').value.trim(), kg: $('#af-kg').value, p: $('#af-p').value, l: $('#af-l').value, t: $('#af-t').value, nv: $('#af-nv').value }; try { localStorage.setItem('tanlogs_area', JSON.stringify(AF)) } catch { /* abaikan */ } run(AF) }
  $('#af-go').onclick = go_
  document.querySelectorAll('[id^="af-"]').forEach((x) => x.tagName === 'INPUT' && (x.onkeydown = (ev) => { if (ev.key === 'Enter') go_() }))
  return go_
}
export const termsHtml = (vendors) => `<details style="margin-top:12px"><summary style="cursor:pointer;font-weight:700">Syarat & ketentuan</summary>${[['Umum', TERMS.umum], ...vendors.filter((v) => TERMS[v]).map((v) => [v, TERMS[v]])].map(([t, l]) => `<p style="margin:8px 0 2px"><b>${e(t)}</b></p><ol style="margin:0 0 0 18px;padding:0">${l.map((x) => typeof x === 'string' ? `<li style="margin:2px 0">${e(x)}</li>` : `<li style="margin:2px 0"><details><summary style="cursor:pointer">${e(x.t)}</summary><ul style="margin:2px 0 4px 16px;padding:0">${x.l.map((y) => `<li style="margin:2px 0">${e(y)}</li>`).join('')}</ul></details></li>`).join('')}</ol>`).join('')}</details>`
// Hasil untuk klien: tarif publish per area × faktor harga akun; ID Express dari riwayat akun.
export async function areaRowsFor(cl, a) {
  const w = bkKg(Number(a.kg) || 0, Number(a.p) || 0, Number(a.l) || 0, Number(a.t) || 0), nv = Number(a.nv) || 0
  const P = await publishQuotes({ kota: a.ok, kec: a.okc }, { kota: a.dk, kec: a.dkc, kel: a.dkl }, { n: w.raw, c: w.raw4, i: w.raw5, act: w.act, dim: w.dim })
  const out = []
  // Akun demo (KTDEMO...): selalu harga publish / website, tanpa faktor harga akun (perintah Bos 2026-12-16).
  const demo = /^KTDEMO/i.test(String(cl || ''))
  // Indah Cargo: semua akun memakai harga publish (faktor 1) sampai ada rumus harga Indah per klien (perintah Bos 2026-12-16).
  for (const r of P.rows) { const f = demo ? { factor: 1 } : S.QF.find((q) => q.client_id === cl && q.vendor === r.vendor && q.service === svcKey(r.vendor, r.svc)) || (r.vendor === INDAH ? { factor: 1 } : null); out.push({ ...r, price: f && r.pub ? Math.round((r.pub * Number(f.factor)) / 100) * 100 : null, ins: bkIns(cl, r.vendor, nv) }) }
  if (demo) return { w, P, out }
  const seen = new Set(out.map((o) => o.vendor + '|' + svcKey(o.vendor, o.svc)))
  for (const d of S.ALL) { if (d.cl !== cl || dnorm(d.dst) !== dnorm(a.dk)) continue; const k = d.vendor + '|' + svcKey(d.vendor, d.svc); if (seen.has(k)) continue; seen.add(k); const wk = bkKgFor(w, d.vendor, d.svc), kk = d.vendor === 'ID Express' ? wk.idx : wk.kg, r = estBook(cl, d.vendor, d.svc, a.dk, kk); if (r) out.push({ vendor: d.vendor, svc: d.svc, label: d.svc, kg: kk, pub: null, price: r.price, ins: bkIns(cl, d.vendor, nv), sla: '', slaParts: '', notes: [r.how], hist: true, ...(d.vendor === 'ID Express' ? { terms: ['Perkiraan dari kiriman Anda sebelumnya ke kota ini', 'Berat dibulatkan dengan toleransi 0,30 kg (0–1,30 kg = 1 kg)'] } : {}) }) }
  return { w, P, out }
}
// Biaya vendor untuk master/admin tim di Cek Ongkir. Data PKS hanya bisa dibaca akun master (RLS 0022/0023);
// untuk akun klien query mengembalikan kosong, jadi kolom ini tidak pernah muncul.
const isMaster = () => S.me?.role === 'master' && !S.me?.staff // staf (SQL 0037): ditolak database juga
let PKR = null, OKTX = false
const quoteNet = async (cl) => { const r = await S.sb.from('client_quote_net').select('vendor,service,ours_factor,ko_factor').eq('client_id', cl); return r.error ? [] : r.data }
async function vendorCostFn(P, raw) {
  if (!isMaster()) return null
  if (!PKR) { const r = await S.sb.from('vendor_pks_ratio').select('vendor,service,ratio'); PKR = r.error ? [] : r.data }
  const oa = P.lion?.oa, da = P.lion?.da
  const [rt, fo, fd] = oa && da ? await Promise.all([
    S.sb.from('lion_pks_rate').select('product,w_from,w_to,flat,rate').eq('o3', oa.c3).eq('d3', da.c3),
    S.sb.from('lion_pks_fwd').select('product,kota,fwd_origin').eq('c3', oa.c3).eq('kec', oa.kec),
    S.sb.from('lion_pks_fwd').select('product,kota,fwd_dest').eq('c3', da.c3).eq('kec', da.kec)]) : [{}, {}, {}]
  if (!PKR.length && !(rt.data || []).length) return null
  const tk = tolKg(raw), pick = (L, p, kota) => (L || []).find((x) => x.product === p && x.kota === kota) || (L || []).find((x) => x.product === p)
  return (o) => {
    if (o.vendor === 'Lion Parcel') {
      const t = (rt.data || []).find((x) => x.product === o.svc && x.w_from <= o.kg && o.kg <= x.w_to); if (!t) return null
      return Math.round(t.flat ? Number(t.rate) : Number(t.rate) * o.kg) + Math.round(((Number(pick(fo.data, o.svc, oa.kota)?.fwd_origin) || 0) + (Number(pick(fd.data, o.svc, da.kota)?.fwd_dest) || 0)) * (o.raw != null ? tolKg(o.raw) : tk))
    }
    const f = PKR.find((x) => x.vendor === o.vendor && x.service === svcKey(o.vendor, o.svc))
    // Packing kayu (Indah) diteruskan penuh, tidak ikut diskon vendor.
    return f && o.pub ? Math.round((o.pub - (o.pk || 0)) * Number(f.ratio)) + (o.pk || 0) : null
  }
}
// Rekomendasi kurir (perintah Bos 2026-12-15): termurah, tercepat, dan paling tepat waktu ke kota ini dari riwayat kiriman akun ini sendiri.
// Hanya memakai harga akun, estimasi SLA, dan riwayat resi klien (tanpa biaya vendor/margin).
const slaMax = (t) => { const m = String(t || '').match(/(\d+)(?:\D+(\d+))?\s*hari/); return m ? Number(m[2] || m[1]) : null }
const histOnTime = (cl, dst) => {
  const since = dayN(today()) - 120, g = {}
  for (const d of S.ALL) {
    if (d.cl !== cl || dnorm(d.dst) !== dnorm(dst) || dayN(d.ymd) < since) continue
    const c = slaCat(d); if (c !== 'ok' && c !== 'late') continue
    const x = (g[d.vendor] ||= { ok: 0, n: 0 }); x.n++; if (c === 'ok') x.ok++
  }
  return g
}
const recoBox = (L, cl, dst) => {
  if (L.length < 2) return ''
  const tot = (o) => o.price + o.ins, cheap = L[0]
  const sl = L.filter((o) => slaMax(o.sla) != null), fast = sl.length ? sl.reduce((a, o) => (slaMax(o.sla) < slaMax(a.sla) || (slaMax(o.sla) === slaMax(a.sla) && tot(o) < tot(a)) ? o : a)) : null
  const H = histOnTime(cl, dst), hv = Object.entries(H).filter(([v, x]) => x.n >= 3 && L.some((o) => o.vendor === v)).sort((a, b) => b[1].ok / b[1].n - a[1].ok / a[1].n || b[1].n - a[1].n)
  const rel = hv.length ? hv[0] : null, relO = rel ? L.find((o) => o.vendor === rel[0]) : null
  const card = (t, o, sub, c) => `<div class="c kpi" style="border-top:3px solid var(--${c})"><small>${t}</small><div style="font-size:17px">${e(o.vendor)} · ${e(o.label)}</div><small><b>${rp(tot(o))}</b>${o.sla ? ' · ' + e(o.sla) : ''}</small>${sub ? `<br><small style="color:var(--mu)">${sub}</small>` : ''}</div>`
  const cards = [card('💰 Termurah', cheap, fast && fast !== cheap && slaMax(cheap.sla) != null ? `${slaMax(cheap.sla) - slaMax(fast.sla) > 0 ? slaMax(cheap.sla) - slaMax(fast.sla) + ' hari lebih lama dari yang tercepat' : 'sama cepat dengan yang tercepat'}` : '', 'ok')]
  if (fast && fast !== cheap) cards.push(card('⚡ Tercepat', fast, `+${rp(tot(fast) - tot(cheap))} dibanding termurah`, 'pr'))
  if (relO) cards.push(card('🎯 Paling tepat waktu ke kota ini', relO, `${Math.round((rel[1].ok / rel[1].n) * 100)}% tepat waktu dari ${rel[1].n} kiriman Anda (4 bulan terakhir)`, 'wa'))
  return `<h3 style="margin:8px 0 6px">Rekomendasi kurir</h3><div class="g k4" style="margin-bottom:12px">${cards.join('')}</div>`
}
V.ok = () => `<div class="note">Cek perkiraan ongkos kirim sesuai harga akun Anda, dari kecamatan asal pickup ke kecamatan/kelurahan tujuan, lengkap dengan estimasi SLA dan syarat & ketentuan.</div><div class="c">${areaForm()}${bookClient() ? '' : '<div class="note">Pilih satu klien di pojok kanan atas dulu.</div>'}<div id="ok-r" style="margin-top:12px"></div></div>`
I.ok = () => {
  const run = async (a) => {
    const cl = bookClient(); if (!cl) return
    if (!a.dk || !(Number(a.kg) > 0)) return ($('#ok-r').innerHTML = '<p class="mu">Isi kota tujuan, kecamatan, dan berat.</p>')
    $('#ok-r').innerHTML = '<p class="mu">Menghitung…</p>'
    const { w, P, out } = await areaRowsFor(cl, a), L = out.filter((o) => o.price).sort((x, y) => x.price + x.ins - (y.price + y.ins)), nv = Number(a.nv) || 0
    const VC = /^KTDEMO/i.test(cl) ? null : await vendorCostFn(P, w.raw).catch(() => null), QN = VC ? await quoteNet(cl) : [], tx = VC && OKTX
    // Keuntungan bersih per kiriman (master/admin tim): harga kita − biaya vendor − cashback dipotong + selisih asuransi − pajak vendor 1,1% (bila dicentang).
    L.forEach((o) => { o.vc = VC ? VC(o) : null; if (!o.vc) return; const n = QN.find((q) => q.vendor === o.vendor && q.service === svcKey(o.vendor, o.svc)), pk = o.pk || 0, pub = (o.pub || o.price) - pk
      // Packing kayu tidak pernah dihitung dalam cashback/titipan.
      o.ours = n ? Math.min(o.price, Math.round(pub * Number(n.ours_factor)) + pk) : o.price; o.tit = o.price - o.ours; o.ko = n ? Math.round(pub * Number(n.ko_factor)) : 0
      const ir = PKR.find((x) => x.vendor === o.vendor && x.service === 'ASURANSI'); o.insC = nv > 0 && ir ? Math.round(nv * Number(ir.ratio)) : 0; o.tax = tx ? Math.round(o.vc * 0.011) : 0
      o.net = o.ours - o.vc - o.ko + o.ins - o.insC - o.tax })
    const SLS = L.filter((o) => slaMax(o.sla) != null), FAST = SLS.length ? SLS.reduce((x, o) => (slaMax(o.sla) < slaMax(x.sla) || (slaMax(o.sla) === slaMax(x.sla) && o.price + o.ins < x.price + x.ins) ? o : x)) : null
    $('#ok-r').innerHTML = `<p>Berat aktual <b>${String(a.kg).replace('.', ',')} kg</b>${w.vol ? ` · volume <b>${String(w.vol).replace('.', ',')} kg</b> (÷6.000) / <b>${String(w.vol4).replace('.', ',')} kg</b> (÷4.000, layanan kargo) / <b>${String(w.vol5).replace('.', ',')} kg</b> (÷5.000, Indah Cargo)` : ''} · dibulatkan per layanan, lihat kolom berat${P.lion.da ? ` · tujuan <b>${e((P.lion.da.kel ? P.lion.da.kel + ', ' : '') + P.lion.da.kec + ', ' + P.lion.da.kota)}</b>` : ''}</p>${P.errs.length ? `<p class="mu">${e(P.errs.join(' · '))}</p>` : ''}` +
      (L.length ? recoBox(L, cl, a.dk) + `<div class="tw"><table><tr><th>Vendor</th><th>Layanan</th><th>Berat ditagih</th><th>Ongkir</th>${nv ? '<th>Asuransi</th>' : ''}<th>Total</th>${VC ? '<th>🔒 Biaya vendor</th><th>🔒 Titipan</th><th>🔒 Cashback dipotong</th><th>🔒 Keuntungan bersih</th>' : ''}<th>Estimasi SLA</th><th>Ketentuan layanan</th></tr>${L.map((o, i) => `<tr><td><b>${e(o.vendor)}</b>${i === 0 ? ' <span class="b ok">Termurah</span>' : ''}${o === FAST && i !== 0 ? ' <span class="b wa">Tercepat</span>' : ''}</td><td>${e(o.label)}</td><td>${o.kg} kg</td><td>${rp(o.price)}</td>${nv ? `<td>${rp(o.ins)}</td>` : ''}<td><b>${rp(o.price + o.ins)}</b></td>${VC ? `<td>${o.vc ? rp(o.vc) : '–'}</td><td>${o.vc && o.tit ? rp(o.tit) : '–'}</td><td>${o.vc && o.ko ? '−' + rp(o.ko) : '–'}</td><td style="color:var(--${o.vc && o.net < 0 ? 'er' : 'ok'})"><b>${o.vc ? rp(o.net) + ` (${((o.net / (o.ours || 1)) * 100).toFixed(1).replace('.', ',')}%)` : '–'}</b></td>` : ''}<td>${e(o.sla || '–')}${o.slaParts ? `<br><small style="color:var(--mu)">${e(o.slaParts)}</small>` : ''}</td><td style="white-space:normal;min-width:220px"><small>${e((o.terms || (o.hist ? ['Perkiraan dari kiriman Anda sebelumnya ke kota ini'] : [])).join('; ') || '–')}</small></td></tr>`).join('')}</table></div>${VC ? `<div style="margin-top:6px"><label class="mu"><input type="checkbox" id="ok-tx"${tx ? ' checked' : ''}> Potong pajak vendor 1,1%</label></div><small style="color:var(--mu)">🔒 Kolom bertanda gembok hanya terlihat oleh master/admin tim. Keuntungan bersih per kiriman = harga kita (tanpa titipan) − biaya vendor PKS − cashback dipotong + selisih asuransi${tx ? ' − pajak vendor 1,1%' : ''}. Titipan diteruskan ke klien, bukan keuntungan. Diskon invoice dan e-Meterai dihitung per invoice, tidak per kiriman.</small>` : ''}` : '<p class="mu">Belum ada tarif untuk rute ini di akun Anda. Silakan hubungi tim TANLOGSID atau kirim booking, tim kami akan menghitungkan.</p>' + (isMaster() && P.rows.length && !S.QF.some((q) => q.client_id === cl) ? '<p class="note">Info master: tarif rute ini ada, tetapi faktor harga akun ini belum tersimpan. Buka halaman admin sekali (faktor diperbarui otomatis), lalu muat ulang halaman ini.</p>' : '')) + termsHtml(['Lion Parcel', 'Sicepat', 'ID Express', INDAH])
    if ($('#ok-tx')) $('#ok-tx').onchange = (ev) => { OKTX = ev.target.checked; run(a) }
    logEv('view.cek_ongkir', `${a.ok}/${a.okc} > ${a.dk}/${a.dkc}`, { kg: w.kg })
  }
  const go_ = bindArea(run)
  if (afLoad().dk) go_()
}

V.up = () => `<div class="note">Unggah Excel kiriman Anda. Data divalidasi lalu dikirim ke TANLOGSID untuk dibuatkan resi/AWB/STT. Paling mudah: unduh template, isi sheet "Booking" (petunjuk ada di sheet "Petunjuk"), lalu unggah di sini.</div><div class="c"><div class="tools"><button class="btn" id="tpl">⬇ Unduh template booking</button></div><div class="drop"><input type="file" id="uf" accept=".xlsx"><p>Kolom wajib: ${BF.filter((f) => f.req).map((f) => f.h).join(', ')}. Opsional: ${BF.filter((f) => !f.req).map((f) => f.h).join(', ')}.</p></div><div id="ur" style="margin-top:14px"></div></div>
<div class="c" style="margin-top:14px"><h3>Booking terkirim</h3><div class="tw"><table><tr><th>Tanggal</th>${sk() ? '<th>Klien</th>' : ''}<th>No Referensi</th><th>Pengirim</th><th>Penerima</th><th>Kota</th><th>Berat</th><th>Estimasi ongkir</th><th>Status</th><th>Resi</th></tr>${S.BK.filter((b) => (S.U.cl ? b.client_id === S.U.cl : true)).slice(0, 100).map((b) => `<tr><td>${fd(b.created_at)}</td>${sk() ? `<td>${e(cn(b.client_id))}</td>` : ''}<td>${e(b.client_ref || '–')}</td><td>${e(b.shipper_name || '–')}</td><td>${e(b.receiver_name)}</td><td>${e(b.city)}</td><td>${e(b.chargeable_kg || b.weight_kg)} kg</td><td>${b.est_price ? rp(b.est_price) : '–'}</td><td><span class="b ${b.status === 'Diproses' ? 'ok' : b.status === 'Dibatalkan' ? 'er' : 'wa'}">${e(b.status)}</span></td><td>${e(b.awb || '–')}</td></tr>`).join('') || '<tr><td colspan="11" style="color:var(--mu)">Belum ada booking.</td></tr>'}</table></div></div>`
I.up = () => {
  $('#tpl').onclick = () => bkTpl().catch(() => tst('Unduhan gagal'))
  $('#uf').onchange = async (ev) => {
    const f = ev.target.files[0]
    if (!f) return
    if (f.size > 5 * 1024 * 1024) return ($('#ur').innerHTML = '<p class="err">File terlalu besar (maks 5 MB).</p>')
    let raw
    try { raw = await readSheet(f) } catch { return ($('#ur').innerHTML = '<p class="err">File tidak bisa dibaca. Pakai template .xlsx.</p>') }
    // Pencocokan kolom: otomatis, lalu yang pernah diatur untuk judul kolom yang sama (disimpan di browser), lalu bisa diubah manual.
    const auto = bookHead(raw), sig = 'bkmap:' + (bookClient() || '') + ':' + (raw[auto.hi] || []).map(hnorm).join('|')
    let saved = null; try { saved = JSON.parse(localStorage.getItem(sig) || 'null') } catch { saved = null }
    const show0 = (ov) => {
      const P = parseBook(raw, ov)
      if (P.missCol.length) return mapUI(P, `Kolom wajib belum ditemukan: ${P.missCol.join(', ')}. Cocokkan kolom file Anda dengan kolom TANLOGSID di bawah (cukup sekali, akan diingat untuk file dengan judul kolom yang sama).`)
      render(P)
    }
    const mapUI = (P, msg) => {
      const hd = raw[P.hi] || [], ncol = Math.max(...raw.slice(P.hi, P.hi + 5).map((r) => (r || []).length), hd.length), sample = raw.slice(P.hi + 1).find((r) => (r || []).some((v) => v !== null && v !== '')) || []
      const L = (i) => String.fromCharCode(65 + (i % 26)).repeat(1 + Math.floor(i / 26))
      const opt = (k) => `<option value="">— tidak ada —</option>` + Array.from({ length: ncol }, (_, i) => `<option value="${i}"${P.map[i] === k ? ' selected' : ''}>${L(i)}: ${e(String(hd[i] ?? '').slice(0, 40) || '(tanpa judul)')}${sample[i] != null && sample[i] !== '' ? ' · contoh ' + e(String(sample[i]).slice(0, 25)) : ''}</option>`).join('')
      $('#ur').innerHTML = `<div class="note">${e(msg)}</div><div class="c"><h3>Cocokkan kolom</h3><p class="mu">Baris judul di file: <input type="number" id="bm-hi" min="1" value="${P.hi + 1}" style="width:70px"> (baris ke-)</p><div class="tw"><table><tr><th>Kolom TANLOGSID</th><th>Kolom di file Anda</th></tr>${BF.map((f) => `<tr><td><b>${f.h}</b>${f.req ? ' <span class="b er">wajib</span>' : ''}</td><td><select data-bm="${f.k}">${opt(f.k)}</select></td></tr>`).join('')}</table></div><p><button class="btn" id="bm-go">Terapkan dan ingat</button> <button class="btn s" id="bm-auto">Kembali ke otomatis</button></p></div>`
      $('#bm-hi').onchange = () => { const h = Math.max(0, Number($('#bm-hi').value) - 1); mapUI({ ...P, hi: h, map: (raw[h] || []).map((x) => BMAP[hnorm(x)] || null) }, msg) }
      $('#bm-auto').onclick = () => { localStorage.removeItem(sig); show0(null) }
      $('#bm-go').onclick = () => {
        const m = []; document.querySelectorAll('[data-bm]').forEach((x) => { if (x.value !== '') m[Number(x.value)] = x.dataset.bm })
        const ov = { hi: P.hi, map: Array.from({ length: ncol }, (_, i) => m[i] || null) }
        try { localStorage.setItem(sig, JSON.stringify(ov)) } catch { /* abaikan */ }
        show0(ov)
      }
    }
    const render = (P) => {
    const j = P.rows, bad = j.filter((r) => r.miss.length).length, cl = bookClient()
    const show = BF.filter((x) => P.cols.includes(x.k))
    $('#ur').innerHTML = `<p><span class="b ok">${j.length - bad} valid</span> <span class="b er">${bad} perlu diperbaiki</span>${P.skipped ? ` <span class="b in">${P.skipped} baris CONTOH dilewati</span>` : ''} <button class="btn s" id="bm-open">Atur pencocokan kolom</button></p>${P.unk.length ? `<p style="color:var(--mu)">Kolom tidak dikenal (diabaikan): ${e(P.unk.join(', '))}</p>` : ''}${bad ? '<div class="note">Perbaiki baris berwarna kuning di Excel lalu unggah ulang.</div>' : ''}${j.length ? '' : '<div class="note">Belum ada data booking di file. Isi baris baru di bawah judul kolom (baris CONTOH boleh dihapus).</div>'}<div class="tw"><table><tr><th>#</th>${show.map((c) => `<th>${c.h}</th>`).join('')}<th>Berat ditagih</th><th>Estimasi ongkir</th><th>Validasi</th></tr>${j.slice(0, 1000).map((r, i) => { const es = cl && bookEst(r, cl); return `<tr${r.miss.length ? ' style="background:#fff3b0"' : ''}><td>${i + 1}</td>${show.map((c) => `<td>${e(c.k === 'kg' ? (r.kgn > 0 ? String(r.kgn).replace('.', ',') : r.kg) : c.k === 'vend' ? r.vendor || r.vend : r[c.k] ?? '')}</td>`).join('')}<td>${r.kgn > 0 ? r.ck + ' kg' + (r.vol > r.kgn ? ` <small>(volume ${String(r.vol).replace('.', ',')})</small>` : '') : '–'}</td><td>${es ? `<b>${rp(es.price)}</b><br><small style="color:var(--mu)">${e(es.how)}</small>` : '<small style="color:var(--mu)">dihitung tim TANLOGSID</small>'}</td><td>${r.miss.length ? `<span class="b er">Kurang: ${e(r.miss.join(', '))}</span>` : '<span class="b ok">OK</span>'}</td></tr>` }).join('')}</table></div>${(() => { const t = cl ? j.reduce((a, r) => a + (bookEst(r, cl)?.price || 0), 0) : 0; return t ? `<p>Total estimasi ongkir: <b>${rp(t)}</b> <small style="color:var(--mu)">(perkiraan dari harga akun ini; tagihan final mengikuti resi dan invoice)</small></p>` : '' })()}${j.length > 1000 ? '<p class="err">Maksimal 1.000 baris per file.</p>' : ''}${cl ? '' : '<div class="note">Pilih satu klien di pojok kanan atas sebelum mengirim booking.</div>'}<p><button class="btn" id="snd" ${bad || !cl || !j.length || j.length > 1000 ? 'disabled' : ''}>Kirim ${j.length} booking ke TANLOGSID</button></p>`
    const s = $('#snd')
    if (s) s.onclick = async () => {
      s.disabled = true; s.textContent = 'Mengirim...'
      const rows = j.map((o) => bookOut(o, cl))
      let { data, error } = await S.sb.from('bookings').insert(rows).select()
      if (error && /client_ref/i.test(error.message)) ({ data, error } = await S.sb.from('bookings').insert(rows.map(({ client_ref, ...r }) => ({ ...r, contents: [r.contents, client_ref && 'Ref: ' + client_ref].filter(Boolean).join(' · ').slice(0, 300) || null }))).select())
      if (error && /column|schema cache/i.test(error.message)) ({ data, error } = await S.sb.from('bookings').insert(rows.map(bookOld)).select())
      if (error) { s.disabled = false; s.textContent = `Kirim ${j.length} booking ke TANLOGSID`; return tst('Gagal mengirim booking: ' + error.message) }
      S.BK.unshift(...data)
      go('up')
      $('#ur').innerHTML = `<div class="note">✅ ${data.length} baris terkirim. Tim TANLOGSID akan memproses booking resi/AWB/STT.</div>`
    }
      const bm = $('#bm-open'); if (bm) bm.onclick = () => mapUI(P, 'Ubah pencocokan kolom bila ada data yang masuk ke kolom yang salah.')
    }
    show0(saved && saved.hi != null ? saved : null)
  }
}

V.tg = () => { const ms = months(), cm = today().slice(0, 7); return `<div class="tools"><select id="pr">${ms.map((m, i) => `<option value="${m}"${i === 0 ? ' selected' : ''}>${m === cm ? 'Periode berjalan ' : 'Periode '}${ymRange(m)}</option>`).join('')}</select><button class="btn s" id="ex">⬇ Ekspor Excel</button><button class="btn s" id="cp">📋 Salin CSV</button></div><div id="tgr"></div>` }
I.tg = () => {
  const f = () => {
    const m = $('#pr').value, l = S.D.filter((d) => ymOf(d.date) === m), o = l.reduce((a, d) => a + d.cp, 0), ins = l.reduce((a, d) => a + d.insf, 0), ni = l.filter((d) => d.ins).length
    const pp = l.reduce((a, d) => a + (d.cp + d.insf) * scr(d.cl), 0), pk = l.reduce((a, d) => a + (d.pkf || 0), 0), tot = o + ins + pp + pk
    FL = l
    $('#tgr').innerHTML = `<div class="g k4"><div class="c kpi"><small>Jumlah kiriman</small><div>${l.length}</div></div><div class="c kpi"><small>Ongkos kirim</small><div style="font-size:20px">${rp(o)}</div></div><div class="c kpi"><small>Premi asuransi (${ni} kiriman)</small><div style="font-size:20px">${rp(ins)}</div></div><div class="c kpi"><small>Service charge 1,1%</small><div style="font-size:20px">${pp ? rp(pp) : 'Tidak dikenakan'}</div></div><div class="c kpi"><small>Total tagihan berjalan</small><div style="font-size:20px;color:var(--pr)">${rp(tot)}</div></div></div>
<div class="c" style="margin-top:14px"><h3>Rekap per vendor</h3><div class="tw"><table><tr><th>Vendor</th><th>Kiriman</th><th>Ongkos kirim</th></tr>${VN.concat([...new Set(l.map((d) => d.vendor))].filter((v) => !VN.includes(v))).map((v) => { const x = l.filter((d) => d.vendor === v); return `<tr><td>${e(v)}</td><td>${x.length}</td><td>${rp(x.reduce((a, d) => a + d.cp, 0))}</td></tr>` }).join('')}</table></div></div><div id="ivx"></div>`
    ivx(m)
  }
  $('#pr').onchange = f
  bx(() => FL, () => 'tagihan-' + $('#pr').value)
  f()
}
const ivx = (m) => {
  const el = $('#ivx')
  if (!el || S.U.role === 'm') return
  const cl = bookClient()
  if (!cl) return (el.innerHTML = '<div class="note" style="margin-top:14px">Pilih satu klien di pojok kanan atas untuk menyetujui tagihan dan menerbitkan invoice.</div>')
  const inv = S.INV.find((x) => x.cl === cl && x.ym === m && live(x)), cm = today().slice(0, 7)
  el.innerHTML = '<div class="c" style="margin-top:14px"><h3>Konfirmasi tagihan</h3>' + (
    inv && inv.st === 'Menunggu Persetujuan'
      ? `<p>Total tagihan ${ymLabel(m)}: <b>${rp(inv.tot)}</b> (${mo2(cl, m).length} kiriman${inv.sc ? ', termasuk service charge 1,1%' : ''}). Cut off: ${pj(cl) ? 'PROJECT (invoice terbit setelah barang terkirim, hanya kiriman Delivered)' : 'BULANAN (akhir bulan)'} · TOP ${(S.CL.find((c) => c.id === cl) || {}).top || 14} hari kalender sejak invoice terbit. Jika angka sudah sesuai, terbitkan invoice. Jika ada yang tidak sesuai, minta revisi.</p><button class="btn" data-cf="${e(inv.id)}">✔ Setuju & Terbitkan Invoice</button> <button class="btn s" data-oi="${e(inv.id)}">✎ Minta revisi</button>`
      : inv && inv.st === 'Revisi Diminta' ? `<p>Permintaan revisi untuk <b>${e(inv.no)}</b> sudah dikirim dan sedang diperiksa TANLOGSID.</p><div class="note">Catatan Anda: ${e(inv.rnote)}</div>`
      : inv ? `<p>Invoice <b>${e(inv.no)}</b> sudah diterbitkan · <span class="b ${stb(inv.st)}">${e(inv.st)}</span></p>`
        : m >= cm && !pj(cl) ? `<p>Periode masih berjalan (cut off akhir ${ymLabel(m)}). Tombol terbit invoice aktif setelah periode berakhir dan rekap dikirim TANLOGSID.</p><button class="btn" disabled>Setuju & Terbitkan Invoice</button>`
          : '<p>Rekap periode ini sedang disiapkan TANLOGSID. Tombol persetujuan muncul di sini setelah rekap dikirim.</p><button class="btn" disabled>Setuju & Terbitkan Invoice</button>') + '</div>'
}

const scopeINV = () => { const ids = S.U.cl ? [S.U.cl] : S.U.role === 'm' ? null : S.U.cls; return ids ? S.INV.filter((x) => ids.includes(x.cl)) : S.INV }
V.iv = () => {
  const m = S.U.role === 'm', L = scopeINV(), sm = (...st) => L.filter((x) => st.includes(x.st)).reduce((a, x) => a + x.tot, 0)
  return `<div class="g k4"><div class="c kpi"><small>Lunas</small><div style="font-size:20px;color:var(--ok)">${rp(sm('Lunas'))}</div></div><div class="c kpi"><small>Menunggu pembayaran</small><div style="font-size:20px;color:var(--wa)">${rp(sm('Menunggu Pembayaran', 'Menunggu Verifikasi'))}</div></div><div class="c kpi"><small>Jatuh tempo</small><div style="font-size:20px;color:var(--er)">${rp(sm('Jatuh Tempo'))}</div></div></div>` +
    (m ? X.ivTop() : '<div class="note" style="margin-top:14px">Invoice diterbitkan dari menu Tagihan setelah Anda menyetujui rekap periode. Klik baris invoice untuk mengunduh PDF atau mengunggah bukti bayar. Status pembayaran (termasuk Lunas) diperbarui oleh tim TANLOGSID.</div>') +
    `<div class="c" style="margin-top:14px"><h3>Riwayat invoice dan status pembayaran</h3><div class="tw"><table><tr><th>No Invoice</th>${sk() ? '<th>Klien</th>' : ''}<th>Periode</th><th>Total</th><th>Diterbitkan oleh</th><th>Status pembayaran</th></tr>${L.map((x) => `<tr class="r" data-i="${e(x.id)}"><td><b>${e(x.no)}</b></td>${sk() ? `<td>${e(cn(x.cl))}</td>` : ''}<td>${prd(x)}</td><td>${rp(x.tot)}</td><td>${x.by}</td><td>${m && X.ivStatusCell ? X.ivStatusCell(x) : `<span class="b ${stb(x.st)}">${e(x.st)}</span>`}</td></tr>`).join('') || '<tr><td colspan="6" style="color:var(--mu)">Belum ada invoice.</td></tr>'}</table></div></div>`
}
I.iv = () => { if (S.U.role === 'm') X.ivInit() }

// ---------- laci detail ------------------------------------------------------------------------
const drawer = (html) => { const dr = $('#dr'); dr.innerHTML = '<button class="x">×</button>' + html; dr.classList.add('o') }

const trackUrl = (awb) => `${location.origin}/lacak.html?r=${encodeURIComponent(awb)}`
const logoOf = (cl) => (S.CL.find((c) => c.id === cl) || {}).logo
async function openShip(d) {
  drawer(`<h3>${e(d.awb)}</h3><p>${e(d.vendor)} · ${e(d.svc)} · ${d.w} kg<br>Tujuan: ${e(d.dst)} · Penerima: ${e(d.rcv || '–')}${d.addr ? `<br>Alamat penerima: ${e(d.addr)}` : ''}${sk() ? `<br>Klien: ${e(cn(d.cl))}` : ''}${d.ext ? `<br>No Referensi: ${e(d.ext)}` : ''}${d.sla ? `<br>SLA: ${d.sla} hari${d.dlv ? ` · diterima ${fd(new Date(d.dlv))}` : ''} · ${slaBadge(d)}` : ''}${d.pod ? `<br>Bukti POD: <a href="${e(d.pod)}" target="_blank" rel="noopener">Lihat foto POD</a>` : ''}</p>${d.ins ? `<p><span class="b in">🛡 Asuransi aktif</span> Nilai barang ${rp(d.nv)} · Premi ${rp(d.insf || d.nv * INS)}</p>` : '<p style="color:var(--mu)">Tanpa asuransi</p>'}${d.issue ? `<p><span class="b er">${e(d.issue)}</span></p>` : ''}<ul class="tl" id="tl">${ST.map((s, i) => `<li class="${i <= d.st ? 'd' : ''}"><b>${s}</b><small>${i <= d.st ? 'Selesai' : 'Menunggu'}</small></li>`).join('')}</ul>${mapSvg(d)}${d.st === 5 ? `<div class="note">📸 POD diterima.${d.pod ? ' Foto dan tanda tangan tersedia.' : ''}</div>` : ''}<h3 style="margin-top:14px">Laporkan kendala</h3><textarea id="dk" placeholder="Jelaskan kendala resi ini"></textarea><button class="btn s" id="dkb" style="margin-top:6px">Buat tiket</button>`)
  $('#dkb').onclick = async () => { const t = $('#dk').value.trim(); if (!t) return tst('Isi penjelasan kendala dulu'); await newTicket(d, t.slice(0, 120), t) }
  // Link lacak bermerek untuk pembeli (perintah Bos 2026-12-15): logo klien + TANLOGSID, data minimal, nama penerima disamarkan.
  const tl = $('#tl'); if (tl) tl.insertAdjacentHTML('afterend', `<div class="c" style="margin-top:12px;padding:10px"><b>Link lacak untuk pembeli</b><br><small class="mu">Bagikan ke pembeli Anda: tampil logo Anda + TANLOGSID, tanpa harga dan alamat, nama penerima disamarkan.</small><div class="tools" style="margin-top:6px"><input id="lk-u" readonly value="${e(trackUrl(d.awb))}" style="flex:1;min-width:180px"><button class="btn s" id="lk-c">Salin</button><a class="btn s" href="${e(trackUrl(d.awb))}" target="_blank" rel="noopener">Buka</a></div><small><a href="#" id="lk-logo">${logoOf(d.cl) ? 'Ganti' : 'Pasang'} logo ${e(cn(d.cl))}</a></small><input type="file" id="lk-f" accept="image/png,image/jpeg,image/webp" hidden></div>`)
  if ($('#lk-c')) {
    $('#lk-c').onclick = () => { navigator.clipboard?.writeText(trackUrl(d.awb)).then(() => tst('Link lacak disalin'), () => { $('#lk-u').select(); tst('Salin manual (Ctrl+C)') }); logEv('share.lacak', d.awb) }
    $('#lk-logo').onclick = (ev) => { ev.preventDefault(); $('#lk-f').click() }
    $('#lk-f').onchange = async (ev) => {
      const f = ev.target.files[0]; if (!f) return
      if (f.size > 200 * 1024) return tst('Logo maksimal 200 KB')
      const url = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f) })
      const { error } = await S.sb.rpc('set_client_logo', { p_client: d.cl, p_logo: url })
      if (error) return tst(/set_client_logo/.test(error.message) ? 'Fitur logo belum aktif (SQL 0036 belum dijalankan)' : 'Gagal: ' + error.message)
      const c = S.CL.find((x) => x.id === d.cl); if (c) c.logo = url
      tst('Logo tersimpan'); $('#lk-logo').textContent = 'Ganti logo ' + cn(d.cl)
    }
  }
  if (canRcv()) rcvBox(d)
  if (X.shipAdmin) X.shipAdmin(d, $('#dr'))
  const { data: ev } = await S.sb.from('shipment_events').select('at,status,location,note').eq('awb', d.awb).order('at')
  if (!ev?.length || !$('#tl')) return
  const first = {}
  ev.forEach((x) => { if (x.status != null && !(x.status in first)) first[x.status] = x })
  $('#tl').innerHTML = ST.map((s, i) => `<li class="${i <= d.st ? 'd' : ''}"><b>${s}</b><small>${first[i] ? new Date(first[i].at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) + (first[i].location ? ' · ' + e(first[i].location) : '') : i <= d.st ? 'Selesai' : 'Menunggu'}</small></li>`).join('')
}

async function newTicket(d, subject, body) {
  const { data: t, error } = await S.sb.from('tickets').insert({ client_id: d.cl, awb: d.awb, subject }).select().single()
  if (error) return tst('Gagal membuat tiket: ' + error.message)
  if (body) await S.sb.from('ticket_messages').insert({ ticket_id: t.id, body })
  S.TK.unshift(t)
  tst('Tiket ' + tkNo(t) + ' dibuat')
  go('kd')
}

async function openTicket(id) {
  const t = S.TK.find((x) => x.id === id)
  if (!t) return
  const { data: msgs } = await S.sb.from('ticket_messages').select('*').eq('ticket_id', id).order('created_at')
  const s = t.status, mine = (m) => m.author === S.me.id
  drawer(`<h3>${tkNo(t)}</h3><p>${sk() ? e(cn(t.client_id)) + '<br>' : ''}Resi ${e(t.awb || '–')} · ${e(t.subject)}</p><ul class="tl"><li class="d">Tiket dibuat<small>${new Date(t.created_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</small></li><li class="${s !== 'Baru' ? 'd' : ''}">Diproses / diteruskan ke vendor<small>${s !== 'Baru' ? 'Sudah' : 'Menunggu'}</small></li><li class="${s === 'Selesai' ? 'd' : ''}">Selesai<small>${s === 'Selesai' ? 'Sudah' : 'Belum'}</small></li></ul>
    <h3>Percakapan</h3>${(msgs ?? []).map((m) => `<div class="c" style="margin:8px 0;padding:10px"><small style="color:var(--mu)">${mine(m) ? 'Anda' : S.U.role === 'm' ? 'Klien' : 'TANLOGSID'} · ${new Date(m.created_at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}</small><br>${e(m.body)}</div>`).join('') || '<p style="color:var(--mu)">Belum ada pesan.</p>'}
    ${S.U.role === 'm' && X.tkAdmin ? X.tkAdmin(t) : ''}${s !== 'Selesai' || S.U.role === 'm' ? '<textarea id="tmb" placeholder="Tulis balasan"></textarea><button class="btn" id="tms" style="margin-top:6px">Kirim</button>' : ''}`)
  const b = $('#tms')
  if (b) b.onclick = async () => {
    const body = $('#tmb').value.trim(), ns = $('#tkst')?.value
    if (body) { const r = await S.sb.from('ticket_messages').insert({ ticket_id: id, body }); if (r.error) return tst('Gagal mengirim: ' + r.error.message) }
    if (ns && ns !== t.status) { const r = await S.sb.from('tickets').update({ status: ns }).eq('id', id); if (r.error) return tst('Gagal mengubah status'); t.status = ns }
    if (cur === 'kd') go('kd')
    openTicket(id)
  }
}

async function openInvoice(id) {
  const v = S.INV.find((x) => x.id === id)
  if (!v) return
  const pays = S.PAY.filter((p) => p.invoice_id === id)
  const hist = [{ t: v.created, s: v.by === 'Master' && !v.approved ? 'Invoice diterbitkan oleh TANLOGSID' : 'Rekap dikirim TANLOGSID' }]
  if (v.approved) hist.push({ t: v.approved, s: 'Klien menyetujui tagihan dan menerbitkan invoice' })
  if (v.rat) hist.push({ t: v.rat, s: 'Klien meminta revisi' })
  const prev = v.replaces && S.INV.find((x) => x.id === v.replaces), next = S.INV.find((x) => x.replaces === v.id)
  const canRev = S.U.role !== 'm' && ['Menunggu Persetujuan', 'Menunggu Pembayaran', 'Jatuh Tempo'].includes(v.st)
  pays.forEach((p) => { hist.push({ t: p.submitted_at, s: 'Bukti bayar dikirim (' + rp(p.amount) + ')' }); if (p.verified_at) hist.push({ t: p.verified_at, s: p.status === 'Diterima' ? 'Pembayaran diterima · Lunas' : 'Bukti bayar ditolak' + (p.note ? ': ' + p.note : '') }) })
  hist.sort((a, b) => String(a.t).localeCompare(String(b.t)))
  const canPay = S.U.role !== 'm' && ['Menunggu Pembayaran', 'Jatuh Tempo'].includes(v.st)
  if (v.st === 'Draft' && S.U.role === 'm' && X.openDraft) return X.openDraft(v.id)
  drawer(`<h3>${e(v.no)}</h3><p>${e(cn(v.cl))}<br>Periode ${prd(v)} · Total <b>${rp(v.tot)}</b><br>Service charge 1,1%: ${v.sc ? 'dikenakan' : 'tidak dikenakan'}${v.due ? '<br>Jatuh tempo: ' + fd(v.due) : ''}<br><span class="b ${stb(v.st)}">${e(v.st)}</span></p>
    <p>${v.st !== 'Draft' ? '<button class="btn" id="ivprt">🖨 Cetak / simpan PDF invoice</button> ' : ''}${v.pdf ? '<button class="btn s" id="ivpdf">⬇ Unduh PDF final' + (v.meterai ? ' (bermeterai)' : '') + '</button>' : ''}</p>${v.meterai && !v.pdf && S.U.role !== 'm' ? '<div class="note">Invoice ini wajib e-Meterai. PDF bermeterai akan tersedia di sini setelah diunggah TANLOGSID.</div>' : ''}
    ${prev ? `<div class="note">Invoice revisi, menggantikan ${e(prev.no)}.</div>` : ''}${next ? `<div class="note">Invoice ini sudah diganti oleh <b>${e(next.no)}</b>.</div>` : ''}
    ${v.rnote ? `<div class="note" style="background:var(--erb);color:var(--er)">Catatan revisi dari klien: ${e(v.rnote)}</div>` : ''}${v.rreply ? `<div class="note">Balasan TANLOGSID: ${e(v.rreply)}</div>` : ''}
    ${S.U.role === 'm' && X.invAdmin ? X.invAdmin(v) : ''}
    ${canRev ? '<h3>Minta revisi</h3><textarea id="rvn" placeholder="Jelaskan apa yang perlu diperbaiki, mis. resi yang salah harga"></textarea><p><button class="btn s" id="rvb">✎ Kirim permintaan revisi</button></p>' : ''}
    ${canPay ? '<p><button class="btn" id="ivpay">Unggah bukti bayar</button><input type="file" id="ivpf" accept="image/*,.pdf" hidden></p>' : ''}
    <h3>Riwayat status</h3><ul class="tl">${hist.map((h) => `<li class="d"><b>${e(h.s)}</b><small>${h.t ? new Date(h.t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</small></li>`).join('')}</ul>`)
  if (S.U.role === 'm' && X.invAdminInit) X.invAdminInit(v, () => openInvoice(id))
  const rvb = $('#rvb')
  if (rvb) rvb.onclick = async () => {
    const note = $('#rvn').value.trim()
    if (note.length < 5) return tst('Tuliskan alasan revisi dulu')
    rvb.disabled = true
    const { error } = await S.sb.rpc('request_invoice_revision', { p_invoice: v.id, p_note: note })
    if (error) { rvb.disabled = false; return tst('Gagal mengirim: ' + error.message) }
    Object.assign(v, { st: 'Revisi Diminta', rnote: note, rat: new Date().toISOString(), rreply: null })
    tst('Permintaan revisi terkirim')
    again(); openInvoice(id)
  }
  const prt = $('#ivprt')
  if (prt) prt.onclick = () => printInvoice(v)
  const pdf = $('#ivpdf')
  if (pdf) pdf.onclick = async () => { const { data, error } = await S.sb.storage.from('invoices').createSignedUrl(v.pdf, 300); if (error) return tst('File invoice tidak tersedia'); logEv('download.invoice_pdf', v.no, { klien: v.cl }); window.open(data.signedUrl, '_blank', 'noopener') }
  const pay = $('#ivpay')
  if (pay) {
    pay.onclick = () => $('#ivpf').click()
    $('#ivpf').onchange = async (ev) => {
      const f = ev.target.files[0]
      if (!f) return
      if (f.size > 5 * 1024 * 1024) return tst('File terlalu besar (maks 5 MB)')
      const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)
      const path = `${v.cl}/${v.no}-${Date.now()}.${ext}`
      const up = await S.sb.storage.from('payment-proofs').upload(path, f, { contentType: f.type, upsert: false })
      if (up.error) return tst('Upload bukti gagal')
      const { data, error } = await S.sb.from('payments').insert({ invoice_id: v.id, client_id: v.cl, amount: v.tot, proof_path: path }).select().single()
      if (error) return tst('Bukti terunggah, tetapi gagal dicatat. Hubungi TANLOGSID.')
      S.PAY.unshift(data)
      v.st = 'Menunggu Verifikasi'
      tst('Bukti bayar terkirim. Menunggu verifikasi TANLOGSID.')
      go('iv'); openInvoice(id)
    }
  }
}

document.addEventListener('click', async (ev) => {
  if (!S.U) return
  if (ev.target.closest('[data-stop]')) return
  if (ev.target.closest('.x')) return $('#dr').classList.remove('o')
  const cf = ev.target.closest('[data-cf]')
  if (cf) {
    cf.disabled = true
    const { error } = await S.sb.rpc('approve_invoice', { p_invoice: cf.dataset.cf })
    if (error) { cf.disabled = false; return tst('Gagal menyetujui: ' + error.message) }
    const v = S.INV.find((x) => x.id === cf.dataset.cf); v.st = 'Menunggu Pembayaran'; v.by = 'Klien'; v.approved = new Date().toISOString()
    tst('Invoice ' + v.no + ' diterbitkan')
    return again()
  }
  const oi = ev.target.closest('[data-oi]')
  if (oi) return openInvoice(oi.dataset.oi)
  const rs = ev.target.closest('[data-rs]')
  if (rs) {
    const d = S.ALL.find((x) => x.awb === rs.dataset.rs)
    if (!d) return
    drawer(`<h3>Tandai kendala selesai</h3><p><b>${e(d.awb)}</b> · ${e(cn(d.cl))} · ${e(d.vendor)}<br>Kendala: <span class="b er">${e(d.issue)}</span></p><p style="color:var(--mu)">Data kendala tidak dihapus. Kendala ini tetap tercatat di evaluasi bulanan dengan status Selesai.</p><textarea id="rsn" placeholder="Catatan penyelesaian, mis. sudah diterima penerima, konfirmasi vendor tgl ..."></textarea><p><button class="btn" id="rsb">✔ Simpan sebagai selesai</button></p><p class="err" id="rse"></p>`)
    $('#rsb').onclick = async () => {
      const note = $('#rsn').value.trim()
      if (!note) return ($('#rse').textContent = 'Isi catatan penyelesaian dulu.')
      $('#rsb').disabled = true
      const { error } = await S.sb.rpc('resolve_issue', { p_awb: d.awb, p_note: note })
      if (error) { $('#rsb').disabled = false; return ($('#rse').textContent = /resolve_issue/.test(error.message) ? 'Fitur ini butuh SQL 0012 dijalankan dulu di Supabase.' : 'Gagal: ' + error.message) }
      const now = new Date().toISOString(), open = S.ISS.find((x) => x.awb === d.awb && !x.resolved_at)
      if (open) Object.assign(open, { resolved_at: now, resolution: note, resolved_by_email: S.me?.email || '', auto_resolved: false })
      d.issue = null
      $('#dr').classList.remove('o')
      tst(`Kendala ${d.awb} ditandai selesai`)
      again()
    }
    return
  }
  const k = ev.target.closest('[data-k]')
  if (k) { const d = S.D.find((x) => x.awb === k.dataset.k); k.disabled = true; return newTicket(d, d.issue, null) }
  const r = ev.target.closest('tr.r')
  if (!r || ev.target.closest('select,input,button')) return
  if (r.dataset.i) return openInvoice(r.dataset.i)
  if (r.dataset.t) return openTicket(r.dataset.t)
  const d = S.D.find((x) => x.awb === r.dataset.a) || S.DC.find((x) => x.awb === r.dataset.a)
  if (d) openShip(d)
})

// ---------- mulai -------------------------------------------------------------------------
export const scope = (id) => { S.D = id ? S.ALL.filter((d) => [].concat(id).includes(d.cl)) : S.ALL; S.DC = id ? S.CNX.filter((d) => [].concat(id).includes(d.cl)) : S.CNX }
export function startUI(U, nama) {
  S.U = U
  scope(U.role === 'm' ? '' : U.cls)
  $('#un').textContent = nama
  $('#ul').textContent = U.role === 'm' ? '👁 Akses semua klien' : '🔒 Data khusus akun Anda'
  const s = $('#sc'), many = U.role === 'm' || U.cls.length > 1
  s.hidden = !many
  if (many) s.innerHTML = '<option value="">Semua klien</option>' + S.CL.filter((c) => U.role === 'm' || U.cls.includes(c.id)).map((c) => `<option value="${e(c.id)}">${e(c.nama)}</option>`).join('')
  s.onchange = () => { U.cl = s.value || null; scope(s.value || (U.role === 'm' ? '' : U.cls)); again() }
  U.cl = U.cls.length === 1 ? U.cls[0] : null
  mn()
  go(cur && (tabs.some((t) => t[0] === cur) || X.tabs.some((t) => t[0] === cur)) ? cur : 'rs')
}
export function stopUI() { S.U = null; S.D = []; $('#m').innerHTML = ''; $('#nav').innerHTML = ''; $('#dr').classList.remove('o'); cur = 'rs' }
