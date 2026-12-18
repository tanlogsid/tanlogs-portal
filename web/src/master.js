// Bagian khusus master (hanya dibundel di admin.html): kolom internal, Top klien,
// Laporan Vendor, Master Klien, Kalkulator Internal, Booking masuk, Audit log,
// penerbitan invoice dan verifikasi pembayaran. Disalin dari dashboard HTML asli.
import { readSheet } from 'read-excel-file/universal-single-thread'
import IDXA from './idx-areas.json'
import writeExcelFile from 'write-excel-file/browser'
import { lionCode, lionKendala, lionIssueAfter } from '../../supabase/functions/_shared/lion-status.js'
import { nDst, kgUp, lionTariff, sicepatTariff, vendorTariff, tariffDests, LION_SVC } from './tariff.js'
import { printInvoice, noQty, live, logEv, $, e, rp, fd, S, X, V, I, VN, ST, IST, VM, STD, INS, go, again, cn, bars, ag, tp5, tst, calc, mo2, months, ymBounds, today, mapShip, SHIPCOL, mapInv, bd, estBook, svcKey, quoteTariff, bkKg, areaForm, bindArea, termsHtml, areaRowsFor } from './ui.js'
import { publishQuotes, tolKg, idxSla, INDAH } from './rates.js'
import { paidOf, syncInvoicePaid } from './paystatus.js'

// Data internal master (tidak pernah dimuat di portal klien).
export const M = { pricing: {}, aliases: {}, groups: [], profiles: [], settings: {}, reload: null }

// ---------- perhitungan harga (sama dengan dashboard asli) ------------------------------
const c100 = (x) => Math.ceil(Math.round(x * 100) / 100 / 100 - 1e-12) * 100
// Aturan HKM baru ("x% dari harga jual", user 2026-12-12) dipakai bila harga resi di database cocok dengan rumus baru
// (resi yang sudah dihitung ulang), atau bila aturan klien sudah baru dan harga lama juga tidak cocok dengan rumus lama.
const hkmNew = (d) => {
  if (!(d.mk > 0 && d.mk < 1)) return false
  const k = d.kom > 0 && d.kom < 1, A = c100(d.rk / (1 - d.mk)), B = c100(d.fw / (1 - d.mk)), nw = (k ? Math.round(A / (1 - d.kom)) : A) + (k ? c100(B / (1 - d.kom)) : B)
  if (nw === d.cp) return true
  const a = c100(d.rk * (1 + d.mk)), b = c100(d.fw * (1 + d.mk)), old = a + b + (k ? c100(d.kom * a) + c100(d.kom * b) : 0)
  if (old === d.cp) return false
  return /dari harga jual/i.test(M.pricing[d.cl]?.markup_note || '')
}
// Lion total + markup dibulatkan Rp100: dipakai bila harga resi di database cocok dengan rumus itu, atau aturan klien sudah "total".
const lionTot = (d) => {
  if (d.vendor !== 'Lion Parcel' || d.pub || !d.mk) return false
  const k = d.kom > 0 && d.kom < 1, f = (o) => (k ? Math.round(o / (1 - d.kom)) : o), cc = c100(d.b * (1 + d.mk)), rr = Math.round(d.b * (1 + d.mk))
  if (cc !== rr && f(cc) === d.cp) return true
  if (f(rr) === d.cp) return false
  return lionMode(M.pricing[d.cl]?.markup_note) === 'total'
}
const rc = (d, Mk, K) => {
  let o, t
  if (d.kp && hkmNew(d)) { const A = c100(d.rk / (1 - d.mk * Mk)), B = c100(d.fw / (1 - d.mk * Mk)), k = K && d.kom > 0 && d.kom < 1, RA = k ? Math.round(A / (1 - d.kom)) : A, RB = k ? c100(B / (1 - d.kom)) : B; o = A + B; t = RA + RB - o }
  else if (d.kp) { const m = 1 + d.mk * Mk, A = c100(d.rk * m), B = c100(d.fw * m); o = A + B; t = K && d.kom > 0 && d.kom < 1 ? c100(d.kom * A) + c100(d.kom * B) : 0 }
  else { o = d.pub ? Math.round(d.vc + (d.b - d.vc) * Mk) : Mk && lionTot(d) ? c100(d.b * (1 + d.mk)) : Math.round(d.b * (1 + d.mk * Mk)); t = K && d.kom > 0 && d.kom < 1 ? Math.round(o / (1 - d.kom)) - o : 0 }
  d.ours = o; d.tt = t; d.cost = o + d.tt; d.ko = K ? d.pk * Math.max(o - d.vc, 0) : 0; d.pf = o - d.vc - d.ko; d.mg = o ? d.pf / o : 0; d.px = Math.round(d.vc * 0.011); d.pn = d.pf - d.px
}
// Saklar "Ambil markup / Ambil cashback" = simulasi di layar (harga di database tidak berubah).
const TG = {}
let MB = 'HARGA KLIEN'
X.enrich = (d, r) => {
  d.upd = r.updated_at || r.created_at || null
  const c = (Array.isArray(r.shipment_costs) ? r.shipment_costs[0] : r.shipment_costs) || {}
  d.vc = Number(c.vendor_cost) || 0
  d.insc = c.insurance_cost != null ? Number(c.insurance_cost) : null
  if (c.base_rate != null) {
    Object.assign(d, { b: Number(c.base_rate), mk: Number(c.markup_rate) || 0, kom: Number(c.cashback_rate) || 0, pk: Number(c.profit_cut_rate) || 0, pub: c.publish_rate ? 1 : 0, rk: Number(c.rate_kirim) || 0, fw: Number(c.forward_fee) || 0, kp: c.special_rule_hkm ? 1 : 0, sim: true })
    const g = TG[d.cl] || { M: 1, K: 1 }
    rc(d, g.M, g.K)
  } else {
    d.ours = Number(c.our_price) || d.cp; d.tt = Number(c.titipan) || 0; d.ko = Number(c.cashback_cut) || 0; d.pf = Number(c.profit) || d.ours - d.vc - d.ko
    d.mg = d.ours ? d.pf / d.ours : 0; d.px = Math.round(d.vc * 0.011); d.pn = d.pf - d.px
  }
}
// Akun STAF (SQL 0037): tidak melihat kolom biaya/keuntungan. Datanya pun ditolak database (shipment_costs).
export const isStaff = () => !!S.me?.staff
X.th = () => isStaff() ? '' : '<th>Titipan</th><th>Biaya vendor</th><th>Keuntungan kotor</th><th>Cashback (pengurang)</th><th>Keuntungan setelah cashback</th><th>Pajak vendor 1,1%</th><th>Keuntungan bersih</th><th>Margin bersih</th>'
X.row = (d) => isStaff() ? '' : `<td>${rp(d.tt)}</td><td>${rp(d.vc)}</td><td>${rp(d.pf + d.ko)}</td><td>${d.ko ? '−' + rp(d.ko) : '–'}</td><td>${rp(d.pf)}</td><td>${rp(d.px)}</td><td><b>${rp(d.pn)}</b></td><td>${d.ours ? ((d.pn / d.ours) * 100).toFixed(1) : 0}%</td>`
X.xr = (d) => isStaff() ? {} : ({ 'Titipan cashback': d.tt, 'Biaya vendor': d.vc, 'Keuntungan kotor': d.pf + d.ko, 'Cashback (pengurang)': d.ko, 'Keuntungan setelah cashback': d.pf, 'Pajak vendor 1,1%': d.px, 'Keuntungan bersih': d.pn, 'Margin bersih %': d.ours ? +((d.pn / d.ours) * 100).toFixed(2) : 0 })
const BASE_TABS = [['vd', 'Laporan Vendor'], ['mk', 'Master Klien'], ['bk', 'Booking Masuk'], ['au', 'Audit Log']]
// Tab "Keuntungan Bersih" hanya untuk PEMILIK (akun master pertama). Datanya dari fungsi server owner_profit_summary yang menolak akun lain.
// Staf hanya mendapat Booking Masuk (Laporan Vendor, Master Klien, Audit Log ditolak; daftar disetujui Bos).
Object.defineProperty(X, 'tabs', { get: () => (isStaff() ? [['bk', 'Booking Masuk']] : BASE_TABS.concat(isOwner() ? [['np', '🔒 Keuntungan Bersih']] : [])) })

X.tp = () => {
  if (isStaff()) return ''
  const rv = ag((d) => d.cost), mg = ag((d) => d.cost * d.mg), vc = ag((d) => d.cost * (1 - d.mg)), dl = ag((d) => (d.st === 5 ? 1 : 0)), n = ag(() => 1), is = ag((d) => (d.issue ? 1 : 0)), K = Object.keys(n)
  const jt = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(v / 1e6).toFixed(2)]))
  const mk = Object.fromEntries(K.map((k) => [k, vc[k] ? +((mg[k] / vc[k]) * 100).toFixed(1) : 0])), pf = Object.fromEntries(K.map((k) => [k, Math.round((dl[k] / n[k]) * 100)]))
  return `<div class="c"><h3>🔒 Top klien (jumlah kiriman)</h3>${bars(tp5(n))}</div><div class="c"><h3>🔒 Top klien (omzet, Rp juta)</h3>${bars(tp5(jt(rv)))}</div><div class="c"><h3>🔒 Top margin (Rp juta)</h3>${bars(tp5(jt(mg)))}</div><div class="c"><h3>🔒 Top markup (%)</h3>${bars(tp5(mk))}</div><div class="c"><h3>🔒 Top performa klien (% terkirim)</h3>${bars(tp5(pf))}</div><div class="c"><h3>🔒 Klien paling banyak kendala</h3>${bars(tp5(is))}</div>`
}

// Lembar khusus master untuk unduhan Top Kiriman (S.D sudah difilter periode oleh pemanggil).
X.tpx = () => {
  if (isStaff()) return []
  const rv = ag((d) => d.cost), mg = ag((d) => d.cost * d.mg), vc = ag((d) => d.cost * (1 - d.mg)), dl = ag((d) => (d.st === 5 ? 1 : 0)), n = ag(() => 1), is = ag((d) => (d.issue ? 1 : 0))
  const K = Object.keys(n).sort((a, b) => n[b] - n[a])
  return [{ sheet: 'Top klien (internal)', data: [['No', 'Klien', 'Jumlah resi', 'Omzet (Rp)', 'Margin (Rp)', 'Markup (%)', 'Terkirim (%)', 'Kendala'], ...K.map((k, i) => [i + 1, k, n[k], Math.round(rv[k]), Math.round(mg[k]), vc[k] ? +((mg[k] / vc[k]) * 100).toFixed(1) : 0, Math.round((dl[k] / n[k]) * 100), is[k]])] }]
}

// ---------- Invoice (master) ---------------------------------------------------------------------
// Nomor invoice mengikuti contoh: INVTAN.bulan/tahun/nomor urut 6 digit (berlanjut, tidak reset).
// Nomor diberikan saat draft DITERBITKAN (atau saat "Unduh final" untuk dibubuhi e-Meterai lebih dulu).
const nextInvoiceNo = () => {
  const d = new Date(), used = S.INV.map((x) => /^INVTAN\.\d{2}\/\d{4}\/(\d+)$/.exec(x.no)).filter(Boolean).map((m) => Number(m[1]))
  const n = Math.max(Number(M.settings.invoice_last_number) || 0, ...used) + 1
  return `INVTAN.${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}/${String(n).padStart(6, '0')}`
}
const draftNo = () => 'DRAFT-' + Date.now().toString(36).toUpperCase()
const MTF = 10000 // tarif e-Meterai
const TERMS = [7, 14, 30]
const termSel = (id, v) => `<select id="${id}">${TERMS.map((t) => `<option value="${t}"${t === Number(v) ? ' selected' : ''}>${t} hari</option>`).join('')}</select>`
X.ivStatusCell = (x) => (x.st === 'Draft' ? `<span class="b in">Draft</span> <button class="btn s" data-od="${e(x.id)}">Buka draft</button>` : `<select data-s="${e(x.id)}">${IST.filter((s) => s !== 'Draft').map((s) => `<option${s === x.st ? ' selected' : ''}>${s}</option>`).join('')}</select>`)

// Total invoice dari baris: ongkir (harga tagih) + asuransi + service charge 1,1% bila dikenakan.
// Biaya tambahan: packing kayu, wrapping (ditambah) dan diskon % dari ongkir (dikurangi, hanya bila dicentang).
export const totals = (lines, sc, x = {}) => {
  const sub = lines.reduce((a, l) => a + (Number(l.amount) || 0), 0), ins = lines.reduce((a, l) => a + (Number(l.insurance_fee) || 0), 0)
  const pack = lines.reduce((a, l) => a + (Number(l.packing_fee) || 0), 0) + (Number(x.packa) || 0), wrap = Number(x.wrapa) || 0, disc = Number(x.discp) > 0 ? Math.round((sub * Number(x.discp)) / 100) : 0
  const svc = sc ? Math.round((sub + ins) * 0.011) : 0, base = Math.max(0, sub + ins + svc + pack + wrap - disc), meterai = base >= 5000000
  // Biaya e-Meterai ditagihkan ke klien hanya bila wajib (≥ Rp5 juta sebelum meterai) dan dicentang di draft.
  const mtf = meterai ? Number(x.mtf) || 0 : 0
  return { sub, ins, svc, pack, wrap, disc, mtf, total: base + mtf, meterai }
}

X.ivTop = () => {
  const waiting = S.PAY.filter((p) => p.status === 'Menunggu Verifikasi'), rv = S.INV.filter((x) => x.st === 'Revisi Diminta'), dr = S.INV.filter((x) => x.st === 'Draft')
  const ml = (m) => { const [y, mm] = m.split('-'); return ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][mm - 1] + ' ' + y }
  const c0 = S.CL.find((c) => c.id === S.U.cl) || S.CL[0]
  return (rv.length ? `<div class="c" style="margin-top:14px;border-color:var(--er)"><h3>Permintaan revisi dari klien (${rv.length})</h3><div class="tw"><table><tr><th>No Invoice</th><th>Klien</th><th>Total</th><th>Diminta</th><th>Catatan klien</th></tr>${rv.map((x) => `<tr class="r" data-i="${e(x.id)}"><td><b>${e(x.no)}</b></td><td>${e(cn(x.cl))}</td><td>${rp(x.tot)}</td><td>${fd(x.rat)}</td><td style="white-space:normal">${e(x.rnote)}</td></tr>`).join('')}</table></div><p style="color:var(--mu);margin-bottom:0">Klik baris untuk membuat draft revisi atau menolak permintaan.</p></div>` : '') +
    `<div class="c" style="margin-top:14px"><h3>Buat draft invoice</h3><p style="color:var(--mu);margin-top:0">Draft dibuat dari data kiriman periode itu dan <b>belum terlihat klien</b>. Di draft Anda bisa mengubah harga tagih per resi (di layar atau lewat Excel), lalu klik Terbitkan ke klien.</p><div class="tools"><select id="mc">${S.CL.map((c) => `<option value="${e(c.id)}"${c.id === c0?.id ? ' selected' : ''}>${e(c.nama)}</option>`).join('')}</select><select id="mp">${months().map((m) => `<option value="${m}">${ml(m)}</option>`).join('')}</select><label style="color:var(--mu)">Termin ${termSel('mt', c0?.top || 14)}</label><button class="btn" id="mi">Buat draft</button></div><p id="mir" style="color:var(--mu);margin:0"></p></div>` +
    (dr.length ? `<div class="c" style="margin-top:14px"><h3>Draft invoice (${dr.length}) · belum terlihat klien</h3><div class="tw"><table><tr><th>No Invoice</th><th>Klien</th><th>Periode</th><th>Total</th><th>Termin</th><th>e-Meterai</th><th></th></tr>${dr.map((x) => `<tr><td><b>${e(x.no)}</b>${x.replaces ? ' <small style="color:var(--mu)">revisi</small>' : ''}</td><td>${e(cn(x.cl))}</td><td>${e(x.ym)}</td><td>${rp(x.tot)}</td><td>${x.term || '–'} hari</td><td>${x.tot >= 5000000 ? '<span class="b wa">Wajib</span>' : '–'}</td><td><button class="btn s" data-od="${e(x.id)}">Buka draft</button></td></tr>`).join('')}</table></div></div>` : '') +
    `<div class="c" style="margin-top:14px"><h3>Bukti bayar menunggu verifikasi (${waiting.length})</h3><div class="tw"><table><tr><th>Tanggal</th><th>Klien</th><th>Invoice</th><th>Jumlah</th><th>Bukti</th><th></th></tr>${waiting.map((p) => `<tr><td>${fd(p.submitted_at)}</td><td>${e(cn(p.client_id))}</td><td>${e(S.INV.find((i) => i.id === p.invoice_id)?.no ?? '')}</td><td>${rp(p.amount)}</td><td><button class="btn s" data-proof="${e(p.id)}">Lihat</button></td><td><button class="btn" data-acc="${e(p.id)}">Terima</button> <button class="btn s" data-rej="${e(p.id)}">Tolak</button></td></tr>`).join('') || '<tr><td colspan="6" style="color:var(--mu)">Tidak ada.</td></tr>'}</table></div></div>` + (isStaff() ? '' : settingsCard())
}
const SET_FIELDS = [['company_name', 'Nama perusahaan'], ['company_address', 'Alamat (boleh beberapa baris)', 1], ['company_email', 'Email'], ['company_npwp', 'NPWP'], ['invoice_bank', 'Rekening bank (beberapa baris)', 1], ['invoice_signer', 'Nama penandatangan'], ['invoice_tax_note', 'Keterangan pajak (beberapa baris)', 1], ['invoice_last_number', 'Nomor invoice terakhir yang sudah dipakai (mis. 14)']]
const settingsCard = () => `<details class="c" style="margin-top:14px"><summary style="cursor:pointer;font-weight:700">Pengaturan kop dan isi invoice</summary><div class="g k2" style="margin-top:10px">${SET_FIELDS.map(([k, l, ml]) => `<label style="font-size:12px;color:var(--mu)">${l}<br>${ml ? `<textarea data-set="${k}" rows="3">${e(M.settings[k] || '')}</textarea>` : `<input data-set="${k}" value="${e(M.settings[k] || '')}" style="width:100%">`}</label>`).join('')}<div><span style="font-size:12px;color:var(--mu)">Tanda tangan (PNG transparan, maks 200 KB)</span><br>${M.settings.invoice_signature_img ? `<img src="${e(M.settings.invoice_signature_img)}" alt="" style="height:60px;display:block;margin:4px 0">` : '<small style="color:var(--mu)">Belum ada.</small><br>'}<input type="file" id="set-sign" accept="image/png,image/jpeg"></div><div><span style="font-size:12px;color:var(--mu)">Lampiran di setiap invoice (gambar, mis. Surat Keterangan Non-PKP). Dicetak sebagai halaman tambahan setelah halaman invoice.</span><br>${M.settings.invoice_attach_img ? `<img src="${e(M.settings.invoice_attach_img)}" alt="" style="height:90px;display:block;margin:4px 0;border:1px solid #ddd"><label style="font-size:12px"><input type="checkbox" id="set-att-del"> Hapus lampiran</label><br>` : '<small style="color:var(--mu)">Belum ada.</small><br>'}<input type="file" id="set-att" accept="image/png,image/jpeg"></div></div><p><button class="btn" id="set-save">Simpan pengaturan</button></p></details>`
async function settingsInit() {
  const b = $('#set-save')
  if (!b) return
  b.onclick = async () => {
    const rows = [...document.querySelectorAll('[data-set]')].map((i) => ({ key: i.dataset.set, value: i.value.trim() }))
    const f = $('#set-sign').files[0]
    if (f) {
      if (f.size > 200 * 1024) return tst('Gambar tanda tangan maks 200 KB')
      const url = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f) })
      rows.push({ key: 'invoice_signature_img', value: url })
    }
    // Lampiran invoice (Bos 2026-12-17): foto/scan dikecilkan ke lebar maks 1400 px (JPEG) supaya ringan disimpan.
    const fa = $('#set-att')?.files[0]
    if (fa) {
      const src = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(fa) })
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src }).catch(() => null)
      if (!img) return tst('File lampiran bukan gambar yang bisa dibaca')
      const k = Math.min(1, 1400 / img.naturalWidth), cv = document.createElement('canvas')
      cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k)
      const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(img, 0, 0, cv.width, cv.height)
      rows.push({ key: 'invoice_attach_img', value: cv.toDataURL('image/jpeg', 0.85) })
    } else if ($('#set-att-del')?.checked) rows.push({ key: 'invoice_attach_img', value: '' })
    const changed = rows.filter((r) => (M.settings[r.key] || '') !== r.value)
    if (!changed.length) return tst('Tidak ada perubahan')
    const { error } = await S.sb.from('app_settings').upsert(changed)
    if (error) return tst('Gagal menyimpan: ' + error.message)
    changed.forEach((r) => (M.settings[r.key] = r.value))
    tst('Pengaturan invoice tersimpan'); go('iv')
  }
}

// Membuat draft: dari kiriman (baru) atau dari baris invoice lama (revisi).
async function createDraft({ cl, ym, term, replaces }) {
  const [ps, pe] = ymBounds(ym), invoice_no = draftNo()
  let lines
  if (replaces) {
    const { data: ol } = await S.sb.from('invoice_lines').select('*, invoice_line_internal(*)').eq('invoice_id', replaces).order('ship_date').order('awb')
    if (ol?.length) lines = ol.map((l) => { const i = (Array.isArray(l.invoice_line_internal) ? l.invoice_line_internal[0] : l.invoice_line_internal) || {}; return { awb: l.awb, vendor: l.vendor, external_no: l.external_no, ship_date: l.ship_date, destination: l.destination, service: l.service, weight_kg: l.weight_kg, qty: l.qty || 1, amount: l.amount, insurance_fee: l.insurance_fee, packing_fee: l.packing_fee || 0, original: i.original_price ?? l.amount, titipan: i.titipan ?? 0 } })
  }
  if (!lines) lines = mo2(cl, ym).slice().sort((a, b) => a.ymd.localeCompare(b.ymd) || a.awb.localeCompare(b.awb)).map((d) => ({ awb: d.awb, vendor: d.vendor, external_no: d.ext || null, ship_date: d.ymd, destination: d.dst, service: d.svc, weight_kg: d.w, qty: 1, amount: d.cp, insurance_fee: d.insf, packing_fee: d.pkf || 0, original: d.cp, titipan: d.tt || 0 }))
  if (!lines.length) throw new Error('Tidak ada kiriman untuk periode ini')
  const o = (replaces && S.INV.find((x) => x.id === replaces)) || {}, ex = { packa: o.packa || 0, wrapa: o.wrapa || 0, discp: o.discp || 0 }
  let t = totals(lines, !!S.SC[cl], ex)
  if (t.meterai && !replaces) t = totals(lines, !!S.SC[cl], { ...ex, mtf: MTF })
  else if (replaces) t = totals(lines, !!S.SC[cl], { ...ex, mtf: o.mtf || 0 })
  const { data: inv, error } = await S.sb.from('invoices').insert({ invoice_no, client_id: cl, period_start: ps, period_end: pe, total: t.total, subtotal: t.sub, insurance_total: t.ins, service_total: t.svc, service_charge: !!S.SC[cl], meterai: t.meterai, term_days: term, status: 'Draft', created_by: S.me.id, replaces: replaces || null, packing_qty: o.packq || 0, packing_amount: ex.packa, wrapping_qty: o.wrapq || 0, wrapping_amount: ex.wrapa, discount_amount: t.disc, discount_pct: ex.discp, meterai_fee: t.mtf, attach_detail: !!o.attach }).select().single()
  if (error) throw error
  for (const part of chunk(lines, 500)) {
    const { data: ins, error: e1 } = await S.sb.from('invoice_lines').insert(part.map((l) => ({ invoice_id: inv.id, awb: l.awb, vendor: l.vendor, external_no: l.external_no, ship_date: l.ship_date, destination: l.destination, service: l.service, weight_kg: l.weight_kg, qty: l.qty || 1, amount: l.amount, insurance_fee: l.insurance_fee, packing_fee: l.packing_fee || 0 }))).select('id,awb')
    if (e1) { await S.sb.from('invoices').delete().eq('id', inv.id); throw e1 }
    const by = Object.fromEntries(part.map((l) => [l.awb, l]))
    const { error: e2 } = await S.sb.from('invoice_line_internal').insert(ins.map((r) => ({ line_id: r.id, original_price: by[r.awb].original, titipan: by[r.awb].titipan })))
    if (e2) { await S.sb.from('invoices').delete().eq('id', inv.id); throw e2 }
  }
  const v = mapInv(inv)
  S.INV.unshift(v)
  return v
}

// ---------- Editor draft invoice ------------------------------------------------------------------
let DR = null // { v, lines: [{id, awb, ..., amount, original, titipan}] }
export async function openDraft(id) {
  const v = S.INV.find((x) => x.id === id)
  if (!v) return
  $('#dr').classList.remove('o')
  $('#m').innerHTML = '<div class="c">Memuat draft...</div>'
  const { data, error } = await S.sb.from('invoice_lines').select('*, invoice_line_internal(*)').eq('invoice_id', id).order('ship_date').order('awb')
  if (error) return ($('#m').innerHTML = `<div class="c err">Gagal memuat draft: ${e(error.message)}</div>`)
  DR = { v, lines: data.map((l) => { const i = (Array.isArray(l.invoice_line_internal) ? l.invoice_line_internal[0] : l.invoice_line_internal) || {}; return { ...l, original: i.original_price ?? l.amount, titipan: i.titipan ?? 0, orig_amount: l.amount, orig_qty: l.qty, orig_ins: l.insurance_fee, orig_pk: l.packing_fee } }) }
  const added = v.replaces ? 0 : await addNewResi(), dropped = await dropCnx()
  drawDraft()
  if (added || dropped) $('#dv-msg').textContent = [added && `${added} resi baru di periode ini otomatis ditambahkan ke draft.`, dropped && `${dropped} resi batal (CNX) dikeluarkan dari draft.`].filter(Boolean).join(' ')
}
// Resi batal (CNX / Dibatalkan) tidak ditagih (perintah Bos 2026-12-18): dikeluarkan dari draft yang sudah ada.
async function dropCnx() {
  const cnx = new Set(S.CNX.map((d) => d.awb)), gone = DR.lines.filter((l) => cnx.has(l.awb))
  if (!gone.length) return 0
  const { error } = await S.sb.from('invoice_lines').delete().in('id', gone.map((l) => l.id))
  if (error) { tst('Resi batal gagal dikeluarkan dari draft: ' + error.message); return 0 }
  DR.lines = DR.lines.filter((l) => !cnx.has(l.awb))
  await saveDraft(true)
  logEv('invoice.draft_drop_cnx', DR.v.no, { resi: gone.map((l) => l.awb) })
  return gone.length
}
// Resi baru di periode & klien yang sama otomatis masuk ke draft. Bila draft memakai harga titipan,
// resi baru ikut memakai perbandingan titipan yang sama (harga tagih / harga asli).
async function addNewResi() {
  const { v } = DR, have = new Set(DR.lines.map((l) => l.awb))
  const fresh = mo2(v.cl, v.ym).filter((d) => !have.has(d.awb))
  if (!fresh.length) return 0
  const so = DR.lines.reduce((a, l) => a + Number(l.original || 0), 0), sa = DR.lines.reduce((a, l) => a + Number(l.amount || 0), 0), k = so > 0 ? sa / so : 1
  const rows = fresh.map((d) => ({ invoice_id: v.id, awb: d.awb, vendor: d.vendor, external_no: d.ext || null, ship_date: d.ymd, destination: d.dst, service: d.svc, weight_kg: d.w, qty: 1, amount: Math.round(d.cp * k), insurance_fee: d.insf || 0, packing_fee: d.pkf || 0 }))
  const { data: ins, error } = await S.sb.from('invoice_lines').insert(rows).select()
  if (error) { tst('Resi baru gagal ditambahkan ke draft: ' + error.message); return 0 }
  const cp = Object.fromEntries(fresh.map((d) => [d.awb, d.cp]))
  await S.sb.from('invoice_line_internal').insert(ins.map((r) => ({ line_id: r.id, original_price: cp[r.awb], titipan: r.amount - cp[r.awb] })))
  for (const r of ins) DR.lines.push({ ...r, original: cp[r.awb], titipan: r.amount - cp[r.awb], orig_amount: r.amount, orig_qty: r.qty, orig_ins: r.insurance_fee, orig_pk: r.packing_fee })
  DR.lines.sort((a, b) => String(a.ship_date).localeCompare(String(b.ship_date)) || a.awb.localeCompare(b.awb))
  await saveDraft(true)
  logEv('import.invoice_draft_autoadd', v.no, { resi: ins.length })
  return ins.length
}
// Bagi total titipan ke setiap resi sebanding harga asli (pembulatan Rp, sisa ke resi terbesar).
function applyTitipanTotal(target) {
  const L = DR.lines, so = L.reduce((a, l) => a + Number(l.original || 0), 0)
  if (!(so > 0)) return
  L.forEach((l) => (l.amount = Math.round((Number(l.original || 0) * target) / so)))
  const diff = target - L.reduce((a, l) => a + l.amount, 0)
  if (diff) { const big = L.reduce((m, l) => (Number(l.original) > Number(m.original) ? l : m), L[0]); big.amount += diff }
}
// Harga asli vs titipan. Diskon pada invoice titipan hanya memotong harga titipan (yang terbit), bukan harga asli kita.
// Bila tidak ada titipan (harga tagih = harga asli, mis. klien cashback), diskon berlaku sama di draft dan terbit.
const isPotong = () => /POTONG/i.test(M.pricing[DR.v.cl]?.cashback_type ?? '')
// Cashback yang dipotong dari keuntungan untuk resi di draft (internal). Pilihan B: diskon mengurangi cashback itu.
const cashbackInfo = (disc) => { const by = new Map(S.ALL.map((d) => [d.awb, d])), ko = Math.round(DR.lines.reduce((a, l) => a + (by.get(l.awb)?.ko || 0), 0)); return { ko, after: DR.v.dcb ? Math.max(0, ko - disc) : ko } }
const hasTitipan = () => DR.lines.some((l) => Number(l.amount) !== Number(l.original ?? l.amount))
const origLines = () => DR.lines.map((l) => ({ ...l, amount: Number(l.original ?? l.amount) }))
const origTotals = () => totals(origLines(), DR.v.sc, hasTitipan() && !DR.v.dorig ? { ...DR.v, discp: 0 } : DR.v)
const cmpHtml = () => {
  const a = origTotals(), t = totals(DR.lines, DR.v.sc, DR.v), tit = hasTitipan(), d = (x, y) => (y - x ? (y - x > 0 ? '+' : '−') + rp(Math.abs(y - x)) : '–')
  const row = (n, x, y) => `<tr><td>${n}</td><td>${rp(x)}</td><td>${rp(y)}</td><td>${d(x, y)}</td></tr>`
  return `<h3>Harga asli vs harga titipan</h3>${tit ? '' : '<p style="color:var(--mu);margin-top:0">Belum ada titipan: harga tagih sama dengan harga asli, diskon berlaku sama di draft dan invoice terbit.</p>'}<div class="tw"><table><tr><th></th><th>Harga asli (draft)</th><th>Harga titipan (unduh final & terbit)</th><th>Selisih</th></tr>${row('Ongkir', a.sub, t.sub)}<tr><td>Diskon</td><td>${a.disc ? '−' + rp(a.disc) : '–'}</td><td>${t.disc ? '−' + rp(t.disc) : '–'}</td><td>${d(-a.disc, -t.disc)}</td></tr>${row('Asuransi, packing, wrapping, service, e-Meterai', a.total - a.sub + a.disc, t.total - t.sub + t.disc)}<tr><td><b>Total</b></td><td><b>${rp(a.total)}</b></td><td><b>${rp(t.total)}</b></td><td><b>${d(a.total, t.total)}</b></td></tr></table></div>${isPotong() && !tit ? (() => { const c = cashbackInfo(t.disc); return `<p style="margin-bottom:0">🔒 Cashback dipotong dari keuntungan (internal): <b>${rp(c.ko)}</b>${t.disc ? (DR.v.dcb ? ` → setelah diskon dihitung sebagai cashback: <b>${rp(c.after)}</b> (pilihan B)` : ' · diskon tidak mengurangi cashback (pilihan A)') : ''}</p>` })() : ''}`
}
const draftTotals = () => { const t = totals(DR.lines, DR.v.sc, DR.v); DR.v.disc = t.disc; return t }
function drawDraft() {
  const { v, lines } = DR, t = draftTotals(), prev = v.replaces && S.INV.find((x) => x.id === v.replaces)
  $('#m').innerHTML = `<p><button class="btn s" id="dv-back">← Kembali ke Invoice & Pembayaran</button></p>
  <div class="note">DRAFT · belum terlihat klien. Ubah kolom <b>Harga tagih</b> (misalnya untuk titipan cashback). Harga jual asli tetap tersimpan di draft dan tidak ditampilkan ke klien. Klien hanya melihat harga tagih setelah Anda klik <b>Terbitkan ke klien</b>.</div>
  <div class="g k4"><div class="c kpi"><small>No invoice</small><div style="font-size:18px">${e(v.no)}</div><small>${e(cn(v.cl))} · ${e(v.ym)}${prev ? ' · revisi dari ' + e(prev.no) : ''}</small></div><div class="c kpi"><small>Harga jual asli</small><div style="font-size:20px">${rp(lines.reduce((a, l) => a + Number(l.original), 0))}</div></div><div class="c kpi"><small>Ongkir ditagih</small><div style="font-size:20px" id="dv-sub">${rp(t.sub)}</div></div><div class="c kpi"><small>Biaya lain (asuransi, packing, diskon, dll)</small><div style="font-size:20px" id="dv-x">${rp(t.total - t.sub)}</div></div><div class="c kpi"><small>Total invoice</small><div style="font-size:20px;color:var(--pr)" id="dv-tot">${rp(t.total)}</div><small id="dv-mt">${t.meterai ? '<span class="b wa">Wajib e-Meterai (≥ Rp5 juta)</span>' : 'Tanpa meterai (< Rp5 juta)'}</small></div></div>
  <div class="c" style="margin-top:14px" id="dv-cmp">${cmpHtml()}</div>
  <div class="c" style="margin-top:14px"><div class="tools"><label style="color:var(--mu)">Termin ${termSel('dv-term', v.term || 14)}</label><label style="color:var(--mu)">Packing kayu tambahan (manual): qty <input type="number" id="dv-pq" min="0" value="${v.packq || 0}" style="width:60px"> Rp <input type="number" id="dv-pa" min="0" step="100" value="${v.packa || 0}" style="width:110px"></label><label style="color:var(--mu)">Wrapping: qty <input type="number" id="dv-wq" min="0" value="${v.wrapq || 0}" style="width:60px"> Rp <input type="number" id="dv-wa" min="0" step="100" value="${v.wrapa || 0}" style="width:110px"></label><label style="color:var(--mu)"><input type="checkbox" id="dv-dc"${v.discp > 0 ? ' checked' : ''}> Diskon <input type="number" id="dv-dp" min="0" max="100" step="0.1" value="${v.discp || ''}" placeholder="%" style="width:70px"${v.discp > 0 ? '' : ' disabled'}> % dari ongkir <b id="dv-dv">${v.discp > 0 ? '(−' + rp(t.disc) + ')' : ''}</b> <label id="dv-dol" style="color:var(--mu)"${hasTitipan() ? '' : ' hidden'}><input type="checkbox" id="dv-do"${v.dorig ? ' checked' : ''}> Diskon juga memotong harga asli kita</label> <label id="dv-dcbl" style="color:var(--mu)"${isPotong() && !hasTitipan() ? '' : ' hidden'}><select id="dv-dcb"><option value="0"${v.dcb ? '' : ' selected'}>A. Diskon berlaku ke semua (cashback tetap dipotong)</option><option value="1"${v.dcb ? ' selected' : ''}>B. Diskon dihitung sebagai bagian cashback yang dipotong</option></select></label></label><label style="color:var(--mu)" id="dv-ml"><input type="checkbox" id="dv-mc"${v.mtf > 0 ? ' checked' : ''}> Tagihkan biaya e-Meterai Rp <input type="number" id="dv-mf" min="0" step="1000" value="${v.mtf || MTF}" style="width:90px"${v.mtf > 0 ? '' : ' disabled'}> <small id="dv-mh"></small></label><label style="color:var(--mu)"><input type="checkbox" id="dv-att"${v.attach ? ' checked' : ''}> Lampirkan rincian resi</label><label style="color:var(--mu)">Setelah terbit <select id="dv-st"><option value="Menunggu Persetujuan">Minta persetujuan klien</option><option value="Menunggu Pembayaran">Langsung tagih</option></select></label><button class="btn s" id="dv-save">💾 Simpan draft</button><button class="btn s" id="dv-xl">⬇ Unduh draft Excel</button><label class="btn s" style="display:inline-block">⬆ Unggah Excel hasil edit<input type="file" id="dv-up" accept=".xlsx" hidden></label><button class="btn s" id="dv-print">🖨 Pratinjau draft (harga asli)</button><button class="btn s" id="dv-final">⬇ Unduh final (harga titipan)</button><button class="btn s" id="dv-del">Hapus draft</button><button class="btn" id="dv-pub">✔ Terbitkan ke klien</button></div><p id="dv-msg" style="color:var(--mu);margin:0"></p>
  <div class="c" style="margin-top:14px"><h3>Harga titipan (opsional)</h3><p style="color:var(--mu);margin-top:0">Isi total ongkir yang ditagihkan ke klien (mis. harga asli Rp10.000.000 menjadi Rp12.000.000). Sistem membaginya ke setiap resi sebanding harga asli. Pratinjau draft tetap memakai harga asli; <b>Unduh final</b> dan invoice yang <b>terbit</b> memakai harga titipan. Diskon pada invoice titipan hanya memotong harga titipan.</p><div class="tools"><label style="color:var(--mu)">Harga asli <b>${rp(lines.reduce((a, l) => a + Number(l.original || 0), 0))}</b></label><label style="color:var(--mu)">Total ongkir ditagih (titipan) Rp <input type="number" id="dv-tt" min="0" step="1000" value="${lines.reduce((a, l) => a + Number(l.amount || 0), 0)}" style="width:150px"></label><button class="btn s" id="dv-tta">Terapkan</button><button class="btn s" id="dv-ttr">Kembalikan ke harga asli</button></div></div>
  <div class="tw" style="margin-top:10px"><table><tr><th>#</th><th>Resi</th><th>No Eksternal</th><th>Tanggal</th><th>Tujuan</th><th>Layanan</th><th>Berat</th>${noQty(v.cl) ? '' : '<th>Qty</th>'}<th>Harga jual asli</th><th>Titipan</th><th>Harga tagih (ke klien)</th><th>Asuransi (Rp)</th><th>Packing kayu (Rp)</th></tr>${lines.map((l, i) => `<tr><td>${i + 1}</td><td><b>${e(l.awb)}</b></td><td>${e(l.external_no || '–')}</td><td>${fd(l.ship_date)}</td><td>${e(l.destination)}</td><td>${e(l.service)}</td><td>${e(l.weight_kg)} kg</td>${noQty(v.cl) ? '' : `<td><input type="number" min="1" step="1" data-qt="${i}" value="${l.qty || 1}" style="width:64px"></td>`}<td>${rp(l.original)}</td><td>${l.titipan ? rp(l.titipan) : '–'}</td><td><input type="number" min="0" step="100" data-ln="${i}" value="${l.amount}" style="width:130px${l.amount !== Number(l.original) ? ';border-color:var(--pr);background:var(--pl)' : ''}"></td><td><input type="number" min="0" step="100" data-if="${i}" value="${Number(l.insurance_fee) || 0}" style="width:110px"></td><td><input type="number" min="0" step="100" data-pk="${i}" value="${Number(l.packing_fee) || 0}" style="width:110px"></td></tr>`).join('')}</table></div></div>`
  const mtHint = () => { const t3 = draftTotals(); $('#dv-mh').textContent = t3.meterai ? '' : '(hanya ditagihkan bila total ≥ Rp5 juta)' }
  const refresh = () => { const t2 = draftTotals(); mtHint(); $('#dv-cmp').innerHTML = cmpHtml(); $('#dv-sub').textContent = rp(t2.sub); $('#dv-x').textContent = rp(t2.total - t2.sub); $('#dv-tot').textContent = rp(t2.total); $('#dv-mt').innerHTML = t2.meterai ? '<span class="b wa">Wajib e-Meterai (≥ Rp5 juta)</span>' : 'Tanpa meterai (< Rp5 juta)' }
  $('#dv-pq').oninput = () => { DR.v.packq = Math.max(0, Math.round(Number($('#dv-pq').value) || 0)) }
  $('#dv-pa').oninput = () => { DR.v.packa = Math.max(0, Math.round(Number($('#dv-pa').value) || 0)); refresh() }
  const nIn = (id, k, r) => ($(id).oninput = () => { DR.v[k] = Math.max(0, Math.round(Number($(id).value) || 0)); if (r) refresh() })
  nIn('#dv-wq', 'wrapq'); nIn('#dv-wa', 'wrapa', 1)
  const setDisc = () => { const on = $('#dv-dc').checked, p = Math.min(100, Math.max(0, Number($('#dv-dp').value) || 0)); $('#dv-dp').disabled = !on; DR.v.discp = on ? Math.round(p * 100) / 100 : 0; refresh(); $('#dv-dv').textContent = DR.v.discp > 0 ? '(−' + rp(DR.v.disc) + ')' : '' }
  $('#dv-dc').onchange = () => { setDisc(); if ($('#dv-dc').checked) $('#dv-dp').focus() }
  $('#dv-dp').oninput = setDisc
  $('#dv-do').onchange = () => { DR.v.dorig = $('#dv-do').checked; refresh() }
  $('#dv-dcb').onchange = () => { DR.v.dcb = $('#dv-dcb').value === '1'; refresh() }
  const setMt = () => { const on = $('#dv-mc').checked; $('#dv-mf').disabled = !on; DR.v.mtf = on ? Math.max(0, Math.round(Number($('#dv-mf').value) || 0)) : 0; refresh() }
  $('#dv-mc').onchange = setMt; $('#dv-mf').oninput = setMt
  mtHint()
  document.querySelectorAll('[data-pk]').forEach((inp) => (inp.oninput = () => { DR.lines[inp.dataset.pk].packing_fee = Math.max(0, Math.round(Number(inp.value) || 0)); refresh() }))
  document.querySelectorAll('[data-if]').forEach((inp) => (inp.oninput = () => { DR.lines[inp.dataset.if].insurance_fee = Math.max(0, Math.round(Number(inp.value) || 0)); refresh() }))
  $('#dv-att').onchange = () => { DR.v.attach = $('#dv-att').checked }
  document.querySelectorAll('[data-qt]').forEach((inp) => (inp.oninput = () => { DR.lines[inp.dataset.qt].qty = Math.max(1, Math.round(Number(inp.value) || 1)) }))
  document.querySelectorAll('[data-ln]').forEach((inp) => (inp.oninput = () => { DR.lines[inp.dataset.ln].amount = Math.max(0, Math.round(Number(inp.value) || 0)); refresh() }))
  $('#dv-back').onclick = () => go('iv')
  $('#dv-save').onclick = async () => { if (await saveDraft()) tst('Draft tersimpan') }
  $('#dv-xl').onclick = async () => {
    // Excel draft lengkap (perintah Bos 2026-12-18): data pengiriman + rincian harga per resi, dan sheet Ringkasan
    // berisi total seperti di invoice. Sheet pertama tetap bisa diunggah kembali (kolom Resi/Qty/Harga tagih/Asuransi/Packing).
    const by = new Map(S.ALL.map((d) => [d.awb, d])), t = draftTotals(), bold = (x) => ({ value: x, fontWeight: 'bold' })
    const H = ['No', 'Resi', 'No Referensi', 'Tanggal', 'Vendor', 'Layanan', 'Tujuan', 'Nama Penerima', 'Alamat Penerima', 'Berat (kg)', 'Qty', 'Status', 'Harga jual asli', 'Titipan', 'Harga tagih (ubah kolom ini)', 'Asuransi (boleh diubah)', 'Packing kayu (boleh diubah)', 'Jumlah']
    const rowsX = lines.map((l, i) => { const d = by.get(l.awb) || {}; return [i + 1, l.awb, l.external_no || d.ext || '', l.ship_date, l.vendor || d.vendor || '', l.service || '', l.destination || '', d.rcv || '', d.addr || '', Number(l.weight_kg) || 0, Number(l.qty) || 1, d.st != null ? ST[d.st] : '', Number(l.original), Number(l.titipan) || 0, Number(l.amount), Number(l.insurance_fee) || 0, Number(l.packing_fee) || 0, (Number(l.amount) || 0) + (Number(l.insurance_fee) || 0) + (Number(l.packing_fee) || 0)] })
    const sum = (k) => rowsX.reduce((a, r) => a + (Number(r[k]) || 0), 0)
    const foot = [bold('TOTAL'), null, null, null, null, null, null, null, null, sum(9), sum(10), null, sum(12), sum(13), sum(14), sum(15), sum(16), sum(17)].map((x) => (x && typeof x === 'object') || x == null ? x : bold(x))
    const R = [['Klien', cn(v.cl) + ' (' + v.cl + ')'], ['Periode', v.ym], ['No draft', v.no], ['Termin', ($('#dv-term')?.value || v.term || 14) + ' hari'], ['Jumlah resi', lines.length], [], ['Harga jual asli (total)', lines.reduce((a, l) => a + Number(l.original || 0), 0)], ['Ongkir ditagih', t.sub], ['Asuransi', t.ins], ['Service charge 1,1%', t.svc], ['Packing kayu', t.pack], ['Wrapping', t.wrap], ['Diskon', t.disc ? -t.disc : 0], ['Biaya e-Meterai', t.mtf], [bold('TOTAL TAGIHAN'), bold(t.total)], [], ['Catatan', 'Resi batal (CNX) tidak ikut ditagih.']]
    await writeExcelFile([
      { sheet: 'Draft', data: [H.map(bold), ...rowsX, foot], columns: H.map((h) => ({ width: /Alamat/.test(h) ? 40 : /Resi|Referensi|Penerima|Tujuan|Harga|Asuransi|Packing/.test(h) ? 20 : h === 'No' ? 5 : 12 })) },
      { sheet: 'Ringkasan', data: R, columns: [{ width: 26 }, { width: 30 }] },
    ]).toFile(`draft-${v.no}.xlsx`)
    logEv('export.invoice_draft_excel', v.no, { baris: lines.length })
  }
  $('#dv-up').onchange = async (ev) => {
    const f = ev.target.files[0]
    ev.target.value = ''
    if (!f) return
    let raw
    try { raw = await readSheet(f) } catch { return tst('File tidak bisa dibaca') }
    const h = (raw[0] || []).map((x) => String(x ?? '').trim().toLowerCase()), ia = h.indexOf('resi'), ip = h.findIndex((x) => x.startsWith('harga tagih')), iq = h.indexOf('qty'), ii = h.findIndex((x) => x.startsWith('asuransi')), ik = h.findIndex((x) => x.startsWith('packing'))
    if (ia < 0 || ip < 0) return tst('Kolom "Resi" dan "Harga tagih" tidak ditemukan. Pakai file dari tombol Unduh draft Excel.')
    const by = Object.fromEntries(DR.lines.map((l, i) => [l.awb, i]))
    let n = 0, miss = 0
    raw.slice(1).forEach((r) => { const i = by[String(r[ia] ?? '').trim()], p = Math.round(Number(r[ip])); if (i === undefined) { if (r[ia]) miss++; return } if (p >= 0 && p !== DR.lines[i].amount) { DR.lines[i].amount = p; n++ } if (iq >= 0 && Number(r[iq]) >= 1) DR.lines[i].qty = Math.round(Number(r[iq])); if (ii >= 0 && r[ii] !== '' && r[ii] != null && Number(r[ii]) >= 0 && Math.round(Number(r[ii])) !== Number(DR.lines[i].insurance_fee)) { DR.lines[i].insurance_fee = Math.round(Number(r[ii])); n++ } if (ik >= 0 && r[ik] !== '' && r[ik] != null && Number(r[ik]) >= 0 && Math.round(Number(r[ik])) !== Number(DR.lines[i].packing_fee || 0)) { DR.lines[i].packing_fee = Math.round(Number(r[ik])); n++ } })
    drawDraft()
    $('#dv-msg').textContent = `${n} harga tagih/asuransi/packing diperbarui dari Excel${miss ? `, ${miss} resi di file tidak ada di draft (diabaikan)` : ''}. Klik Simpan draft atau Terbitkan.`
  }
  $('#dv-print').onclick = () => printInvoice({ ...v, term: Number($('#dv-term').value), ...(hasTitipan() && !v.dorig ? { discp: 0, disc: 0 } : {}) }, { lines: origLines(), draft: true })
  $('#dv-tta').onclick = () => { const t = Math.round(Number($('#dv-tt').value) || 0); if (!(t > 0)) return tst('Isi total titipan'); applyTitipanTotal(t); drawDraft(); $('#dv-msg').textContent = 'Harga titipan dibagi ke ' + DR.lines.length + ' resi. Klik Simpan draft.' }
  $('#dv-ttr').onclick = () => { DR.lines.forEach((l) => (l.amount = Number(l.original ?? l.amount))); drawDraft(); $('#dv-msg').textContent = 'Kembali ke harga asli. Klik Simpan draft.' }
  // Unduh final: nomor INVTAN langsung dipesan untuk draft ini (dipakai lagi saat terbit) supaya PDF bermeterai = invoice terbit.
  $('#dv-final').onclick = async () => {
    const b = $('#dv-final'); b.disabled = true
    if (!(await saveDraft())) return (b.disabled = false)
    if (!/^INVTAN\./.test(v.no)) {
      const no = nextInvoiceNo(), { error } = await S.sb.from('invoices').update({ invoice_no: no }).eq('id', v.id)
      if (error) { b.disabled = false; return tst('Gagal memesan nomor invoice: ' + error.message) }
      v.no = no
    }
    b.disabled = false
    logEv('download.invoice_final', v.no, { draft: true })
    printInvoice({ ...v, term: Number($('#dv-term').value) }, { lines: DR.lines })
    $('#dv-msg').textContent = `Nomor ${v.no} dipakai untuk draft ini dan akan sama saat diterbitkan.`
  }
  $('#dv-del').onclick = async () => {
    if ($('#dv-del').dataset.sure !== '1') { $('#dv-del').dataset.sure = '1'; $('#dv-del').textContent = 'Klik sekali lagi untuk menghapus'; return }
    const { error } = await S.sb.from('invoices').delete().eq('id', v.id)
    if (error) return tst('Gagal menghapus: ' + error.message)
    S.INV.splice(S.INV.indexOf(v), 1)
    tst('Draft dihapus'); go('iv')
  }
  $('#dv-pub').onclick = publishDraft
}
async function saveDraft(quiet) {
  const { v, lines } = DR, changed = lines.filter((l) => l.amount !== l.orig_amount || (l.qty || 1) !== (l.orig_qty || 1) || Number(l.insurance_fee) !== Number(l.orig_ins) || Number(l.packing_fee) !== Number(l.orig_pk))
  for (const l of changed) {
    const { error } = await S.sb.from('invoice_lines').update({ amount: l.amount, qty: l.qty || 1, insurance_fee: Number(l.insurance_fee) || 0, packing_fee: Number(l.packing_fee) || 0 }).eq('id', l.id)
    if (error) { tst('Gagal menyimpan: ' + error.message); return false }
    if (l.amount !== l.orig_amount) await S.sb.from('invoice_line_internal').update({ titipan: l.amount - Number(l.original ?? l.amount) }).eq('line_id', l.id)
    l.orig_amount = l.amount; l.orig_qty = l.qty; l.orig_ins = l.insurance_fee; l.orig_pk = l.packing_fee
  }
  const t = draftTotals(), term = $('#dv-term') ? Number($('#dv-term').value) : v.term || 14
  const { error } = await S.sb.from('invoices').update({ total: t.total, subtotal: t.sub, insurance_total: t.ins, service_total: t.svc, meterai: t.meterai, term_days: term, packing_qty: v.packq || 0, packing_amount: v.packa || 0, wrapping_qty: v.wrapq || 0, wrapping_amount: v.wrapa || 0, discount_amount: t.disc, discount_pct: v.discp || 0, meterai_fee: t.mtf, attach_detail: !!v.attach, ...(v.dorig || v.dorig0 ? { discount_on_original: !!v.dorig } : {}), ...(v.dcb || v.dcb0 ? { discount_from_cashback: !!v.dcb } : {}) }).eq('id', v.id)
  if (error) { tst(/discount_on_original|discount_from_cashback/.test(error.message) ? 'Jalankan SQL 0016 dulu untuk pilihan diskon harga asli.' : 'Gagal menyimpan: ' + error.message); return false }
  Object.assign(v, { tot: t.total, sub: t.sub, ins: t.ins, svc: t.svc, meterai: t.meterai, term })
  return true
}
async function publishDraft() {
  const b = $('#dv-pub')
  b.disabled = true
  if (!(await saveDraft())) return (b.disabled = false)
  const { v } = DR, status = $('#dv-st').value, now = new Date(), no = /^INVTAN\./.test(v.no) ? v.no : nextInvoiceNo()
  const due = new Date(now.getTime() + v.term * 864e5).toISOString().slice(0, 10)
  if (v.replaces) {
    const old = S.INV.find((x) => x.id === v.replaces)
    const r = await S.sb.from('invoices').update({ status: 'Direvisi', revision_reply: 'Diganti dengan ' + no }).eq('id', v.replaces)
    if (r.error) { b.disabled = false; return tst('Gagal menandai invoice lama: ' + r.error.message) }
    if (old) { old.st = 'Direvisi'; old.rreply = 'Diganti dengan ' + no }
  }
  const { data, error } = await S.sb.from('invoices').update({ invoice_no: no, status, due_date: due, published_at: now.toISOString() }).eq('id', v.id).select().single()
  if (error) { b.disabled = false; return tst('Gagal menerbitkan: ' + error.message) }
  Object.assign(v, mapInv(data))
  tst(`Invoice ${v.no} diterbitkan ke klien${v.meterai ? '. Jangan lupa bubuhkan e-Meterai lalu unggah PDF-nya.' : ''}`)
  go('iv')
}

// Laci invoice (master): PDF bermeterai, draft revisi, tolak revisi.
X.invAdmin = (v) => {
  if (v.st === 'Draft') return '<p><button class="btn" data-od="' + e(v.id) + '">Buka editor draft</button></p>'
  const pdf = `<div class="c" style="margin:10px 0"><h3>Dokumen PDF</h3><p style="color:var(--mu);margin-top:0">${v.meterai ? '<span class="b wa">Wajib e-Meterai</span> Cetak invoice ke PDF, bubuhkan e-Meterai lewat layanan resmi, lalu unggah PDF hasilnya di sini.' : 'Opsional: unggah PDF invoice final. Jika kosong, klien mencetak invoice langsung dari portal.'}</p><input type="file" id="ap-pdf" accept=".pdf"> <button class="btn s" id="ap-up">Unggah PDF</button></div>`
  if (!['Revisi Diminta', 'Menunggu Persetujuan', 'Menunggu Pembayaran', 'Jatuh Tempo'].includes(v.st)) return pdf
  const hasDraft = S.INV.some((x) => x.replaces === v.id && x.st === 'Draft')
  return pdf + `<div class="c" style="margin:10px 0"><h3>Revisi</h3><p style="color:var(--mu);margin-top:0">Buat draft revisi dari baris invoice ini (nomor baru diberikan saat terbit). Invoice ini baru berstatus Direvisi saat draft revisi diterbitkan.</p>${hasDraft ? '<p><span class="b in">Draft revisi sudah ada</span> (lihat daftar Draft invoice)</p>' : '<p><button class="btn" id="rv-go">Buat draft revisi</button></p>'}
    ${v.st === 'Revisi Diminta' ? '<textarea id="rv-msg" placeholder="Alasan menolak permintaan revisi"></textarea><p><button class="btn s" id="rv-no">Tolak permintaan revisi</button></p>' : ''}</div>`
}
X.invAdminInit = (v, reopen) => {
  const up = $('#ap-up')
  if (up) up.onclick = async () => {
    const f = $('#ap-pdf').files[0]
    if (!f) return tst('Pilih file PDF dulu')
    const path = `${v.cl}/${v.no}.pdf`
    const r = await S.sb.storage.from('invoices').upload(path, f, { contentType: 'application/pdf', upsert: true })
    if (r.error) return tst('Upload gagal: ' + r.error.message)
    const { error } = await S.sb.from('invoices').update({ pdf_path: path }).eq('id', v.id)
    if (error) return tst('Gagal menyimpan: ' + error.message)
    v.pdf = path; tst('PDF tersimpan'); reopen()
  }
  const g = $('#rv-go')
  if (g) g.onclick = async () => {
    g.disabled = true
    try { const d = await createDraft({ cl: v.cl, ym: v.ym, term: v.term || S.CL.find((c) => c.id === v.cl)?.top || 14, replaces: v.id }); openDraft(d.id) } catch (err) { g.disabled = false; tst('Gagal: ' + (err.message || err)) }
  }
  const no = $('#rv-no')
  if (no) no.onclick = async () => {
    const msg = $('#rv-msg').value.trim()
    if (msg.length < 5) return tst('Tulis alasan penolakan')
    const back = v.approved ? 'Menunggu Pembayaran' : 'Menunggu Persetujuan'
    const { error } = await S.sb.from('invoices').update({ status: back, revision_reply: msg }).eq('id', v.id)
    if (error) return tst('Gagal: ' + error.message)
    v.st = back; v.rreply = msg
    tst('Permintaan revisi ditolak'); go('iv'); reopen()
  }
}
X.openDraft = (id) => openDraft(id)
X.ivInit = () => {
  const preview = () => {
    const cl = $('#mc').value, m = $('#mp').value, l = mo2(cl, m), dup = S.INV.find((x) => x.cl === cl && x.ym === m && live(x))
    $('#mir').innerHTML = dup ? `Sudah ada invoice <b>${e(dup.no)}</b> (${e(dup.st)}) untuk periode ini. Untuk mengubahnya, buka invoice itu lalu buat draft revisi.` : `${l.length} kiriman · perkiraan total <b>${rp(calc(l, cl))}</b> · nomor berikutnya saat terbit: ${e(nextInvoiceNo())}`
    $('#mi').disabled = !!dup || !l.length
  }
  $('#mc').onchange = () => { const c = S.CL.find((x) => x.id === $('#mc').value); if (c) $('#mt').value = String(TERMS.includes(c.top) ? c.top : 14); preview() }
  $('#mp').onchange = preview
  preview()
  $('#mi').onclick = async () => {
    $('#mi').disabled = true
    try { const d = await createDraft({ cl: $('#mc').value, ym: $('#mp').value, term: Number($('#mt').value) }); openDraft(d.id) } catch (err) { $('#mi').disabled = false; tst('Gagal membuat draft: ' + (err.message || err)) }
  }
  settingsInit()
}
document.addEventListener('change', async (ev) => {
  if (!S.U || S.U.role !== 'm') return
  const s = ev.target.closest('select[data-s]')
  if (s) {
    const v = S.INV.find((y) => y.id === s.dataset.s)
    // Lunas manual wajib disertai uang yang tercatat (perintah Bos 2026-12-15), supaya piutang dan arus kas di Finance tetap cocok.
    if (s.value === 'Lunas' && v.st !== 'Lunas') {
      let sisa
      try { sisa = Math.max(0, Math.round(Number(v.tot) - (await paidOf(S.sb, v.id)))) } catch (err) { s.value = v.st; return tst('Gagal memeriksa pembayaran: ' + (err.message || err)) }
      if (sisa > 0) {
        if (!isOwner()) { s.value = v.st; return tst(`Belum ada pembayaran tercatat sebesar ${rp(sisa)}. Tandai Lunas lewat bukti bayar klien (tombol Terima), atau minta pemilik mencatat pembayarannya di Finance.`) }
        const ans = prompt(`Tandai ${v.no} Lunas.\nJumlah uang yang diterima (Rp). Sisa tagihan: ${rp(sisa)}.\nUang ini dicatat di Finance > Kas Masuk Lain dengan tanggal hari ini.`, String(sisa))
        const jml = Math.round(Number(String(ans ?? '').replace(/[^\d]/g, '')) || 0)
        if (!jml) { s.value = v.st; return tst(ans == null ? 'Dibatalkan' : 'Isi jumlah uang yang diterima') }
        const { error: e1 } = await S.sb.from('fin_cash_in').insert({ tgl: today(), client_id: v.cl, invoice_id: v.id, jumlah: jml, keterangan: `Pembayaran ${v.no} (ditandai Lunas di menu Invoice)` })
        if (e1) { s.value = v.st; return tst('Gagal mencatat pembayaran: ' + e1.message) }
        const st = await syncInvoicePaid(S.sb, v.id)
        if (st) v.st = st
        else s.value = v.st
        tst(st === 'Lunas' ? `Pembayaran ${rp(jml)} tercatat, invoice Lunas` : `Pembayaran ${rp(jml)} tercatat. Masih kurang ${rp(sisa - jml)}, status belum Lunas.`)
        return go('iv')
      }
    }
    const { error } = await S.sb.from('invoices').update({ status: s.value }).eq('id', v.id)
    if (error) { s.value = v.st; return tst('Gagal mengubah status: ' + error.message) }
    v.st = s.value
    return go('iv')
  }
  const sc = ev.target.closest('[data-sc]')
  if (sc) {
    const { error } = await S.sb.from('client_pricing').update({ service_charge: sc.checked }).eq('client_id', sc.dataset.sc)
    if (error) { sc.checked = !sc.checked; return tst('Gagal menyimpan: ' + error.message) }
    S.SC[sc.dataset.sc] = sc.checked
    return go('mk')
  }
  const mb = ev.target.closest('[data-mb]')
  if (mb) { MB = mb.value; return go('mk') }
  const tg = ev.target.closest('[data-tm],[data-tk]')
  if (tg) {
    const id = tg.dataset.tm || tg.dataset.tk, g = (TG[id] = TG[id] || { M: 1, K: 1 })
    if (tg.dataset.tm) g.M = tg.checked ? 1 : 0; else g.K = tg.checked ? 1 : 0
    S.ALL.filter((d) => d.cl === id && d.sim).forEach((d) => rc(d, g.M, g.K))
    return go('mk')
  }
})
document.addEventListener('click', async (ev) => {
  if (!S.U || S.U.role !== 'm') return
  const b = ev.target.closest('button')
  if (!b) return
  if (b.dataset.od) return openDraft(b.dataset.od)
  if (b.dataset.proof) {
    const p = S.PAY.find((x) => x.id === b.dataset.proof)
    const { data } = await S.sb.storage.from('payment-proofs').createSignedUrl(p.proof_path, 300)
    if (data) { logEv('view.payment_proof', S.INV.find((i) => i.id === p.invoice_id)?.no ?? p.invoice_id, { klien: p.client_id }); window.open(data.signedUrl, '_blank', 'noopener') } else tst('Bukti tidak tersedia')
  }
  if (b.dataset.acc || b.dataset.rej) {
    b.disabled = true
    const { error } = await S.sb.rpc('verify_payment', { p_payment: b.dataset.acc || b.dataset.rej, p_accept: !!b.dataset.acc })
    if (error) return tst('Gagal: ' + error.message)
    await M.reload(); go('iv')
  }
})
X.tkAdmin = (t) => `<p><label>Status tiket: <select id="tkst">${['Baru', 'Diproses', 'Selesai'].map((s) => `<option${s === t.status ? ' selected' : ''}>${s}</option>`).join('')}</select></label></p>`

// ---------- Laporan Vendor ---------------------------------------------------------------
const LPMK = (k) => LPM[lionCode(k)] || LPM[k]
const LPM = { POD: ['Delivered (POD)', 0], 'IN-HUB': ['Dalam perjalanan', 0], DEL: ['Kurir mengantar', 0], 'STI-DEST': ['Di hub tujuan', 0], 'CARGO SHIP': ['Dalam perjalanan', 0], 'CARGO TRUCK': ['Dalam perjalanan', 0], 'CARGO PLANE': ['Dalam perjalanan', 0], TRANSIT: ['Dalam perjalanan', 0], PICKUP_TRUCKING: ['Dalam perjalanan', 0], DROPOFF_TRUCKING: ['Dalam perjalanan', 0], KONDISPATCH: ['Di gudang asal', 1], HND: ['Kurir mengantar', 0], DEX: ['Kendala: gagal antar, diulang', 0], CNX: ['Kendala: dibatalkan', 0], 'NON STI': ['Kendala: belum ter-scan di hub', 0], SHORTLAND: ['Kendala: tidak tiba di kota tujuan', 0], MISROUTE: ['Kendala: salah arah', 0], 'STT ADJUSTED': ['Kendala: STT disesuaikan', 0], 'STT REMOVE': ['Kendala: STT dicabut', 0], 'TRUCK STT REMOVE': ['Kendala: STT dicabut dari truk', 0] }
// Status Lion Parcel -> status standar (0..5). null = tidak mengubah status.
// Kendala hanya status di lion-status.js (aturan Bos 2026-12-18); status lain = masih dalam perjalanan.
const LION0 = { POD: [5], 'IN HUB': [2], 'STI DEST': [3], 'CARGO SHIP': [2], 'CARGO TRUCK': [2], 'CARGO PLANE': [2], TRANSIT: [2], 'PICKUP TRUCKING': [2], 'DROPOFF TRUCKING': [2], STI: [2], KONDISPATCH: [1], BKD: [0], PUP: [0], HND: [4], DEL: [4], DEX: [4] }
const lionMap = (last) => { const c = lionCode(last), k = lionKendala(c), m = LION0[c]; return m || k ? [m ? m[0] : null, k] : null }
// Cocokkan nama shipper ke klien: alias persis, lalu versi tanpa tanda baca / kurung (mis. "PT HKM (CPCCKEFA)"),
// lalu alias yang terkandung di nama (alias pendek harus berupa kata utuh).
const nrm = (x) => String(x ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const MC = new Map()
let MCsrc = null
export function matchClient(name) {
  if (MCsrc !== M.aliases) { MC.clear(); MCsrc = M.aliases }
  const key = String(name ?? '')
  if (!MC.has(key)) MC.set(key, matchClient0(name))
  return MC.get(key)
}
function matchClient0(name) {
  const up = String(name ?? '').trim().toUpperCase()
  if (!up) return null
  if (M.aliases[up]) return { id: M.aliases[up], how: 'alias' }
  const cc = S.CL.find((c) => c.id.toUpperCase() === up || String(c.nama).toUpperCase() === up || String(c.nama).toUpperCase().replace(/^(PT|CV)\.?\s+/, '') === up)
  if (cc) return { id: cc.id, how: 'alias' }
  const base = up.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()
  if (M.aliases[base]) return { id: M.aliases[base], how: 'mirip' }
  const n = nrm(base), words = new Set(base.split(/[^A-Z0-9]+/).filter(Boolean))
  let best = null
  for (const [a, id] of Object.entries(M.aliases)) {
    const na = nrm(a)
    if (na.length < 3) continue
    const hit = na.length <= 4 ? words.has(na) : n.includes(na)
    if (hit && (!best || na.length > best.len)) best = { id, how: 'mirip', len: na.length }
  }
  if (!best) return null
  return { id: best.id, how: best.how }
}
const als = (n) => { const c = matchClient(n)?.id; return c ? e(cn(c)) + ' · ' + e(c) : '<span class="b er">Belum ada alias</span>' }
const lpSum = (j) => {
  const n = (f) => j.filter(f).length, cntk = (k) => { const o = {}; j.forEach((r) => { const v = r[k] ?? '-'; o[v] = (o[v] || 0) + 1 }); return Object.entries(o).sort((a, b) => b[1] - a[1]) }
  const tot = j.reduce((a, r) => a + (+r['total amount rate'] || 0), 0), ls = cntk('last status'), sh = cntk('shipper name').slice(0, 20), kp = (l, v) => `<div class="c kpi"><small>${l}</small><div style="font-size:20px">${v}</div></div>`
  return `<h3 style="margin-top:18px">Ringkasan laporan Lion Parcel</h3><div class="g k4">${kp('Jumlah STT', j.length)}${kp('Delivered', n((r) => r['status delivery'] === 'Delivered'))}${kp('On process', n((r) => r['status delivery'] === 'ON PROCESS'))}${kp('Failed', n((r) => r['status delivery'] === 'Failed'))}${kp('Late SLA', n((r) => /Late SLA/.test(r['shipment monitoring'] || '')))}${kp('Total biaya vendor', rp(tot))}</div><div class="g k2" style="margin-top:14px"><div class="c"><h3>Pemetaan status Lion Parcel ke status standar</h3><div class="tw"><table style="min-width:420px"><tr><th>Last status</th><th>Jumlah</th><th>Status standar</th><th></th></tr>${ls.map(([k, c]) => { const m = LPMK(k); return `<tr><td>${e(k)}</td><td>${c}</td><td>${m ? m[0] : 'Belum dipetakan'}</td><td>${m && m[1] ? '<span class="b wa">Mohon konfirmasi</span>' : m ? '<span class="b ok">OK</span>' : '<span class="b er">Baru</span>'}</td></tr>` }).join('')}</table></div></div><div class="c"><h3>Pengirim terbanyak (shipper name = kunci klien)</h3><div class="tw"><table style="min-width:320px"><tr><th>Shipper</th><th>STT</th><th>Klien (kode klien)</th></tr>${sh.map(([k, c]) => `<tr><td>${e(k)}</td><td>${c}</td><td>${als(k)}</td></tr>`).join('')}</table></div></div></div>`
}
const toDate = (v) => {
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}
// Harga klien otomatis menurut aturan Master Klien (sama dengan rumus rc di atas):
// - aturan HKM (rate kirim dan forward terpisah): c100(rate×(1+markup)) + c100(forward×(1+markup)), titipan = % harga jual per bagian
// - vendor + markup: round(biaya vendor × (1+markup)) (+ titipan bila cashback % dari harga jual); Lion "total rate + forward": c100(...)
// - publish rate (website): tidak ada di laporan vendor; pakai harga terakhir klien ini ke tujuan & berat yang sama, bila ada.
const pctOf = (s) => { const m = String(s ?? '').match(/(\d+(?:[.,]\d+)?)\s*%/); return m ? Number(m[1].replace(',', '.')) / 100 : 0 }
// Rumus Lion Parcel per klien, dipilih dengan klik di Master Klien (perintah Bos 2026-12-18). Disimpan sebagai teks baku di markup_note.
const LION_MODES = [['biasa', 'Biaya vendor × (1+markup), tanpa pembulatan'], ['total', 'Total rate + forward × (1+markup), bulat ke atas Rp100'], ['pisah', 'Rate dan forward terpisah × (1+markup), bulat Rp100 (HKM lama)'], ['jual', 'Rate dan forward terpisah ÷ (1−markup) dari harga jual, bulat Rp100 (HKM)']]
const lionMode = (s) => (/total rate/i.test(s || '') ? 'total' : /forward terpisah/i.test(s || '') ? (/dari harga jual/i.test(s || '') ? 'jual' : 'pisah') : 'biasa')
const mkNote = (pct, mode) => { const p = `${pct}%`; return mode === 'total' ? `${p} (Lion Parcel: total rate + forward, pembulatan Rp100)` : mode === 'pisah' ? `${p} (Lion Parcel: rate kirim dan forward terpisah, pembulatan Rp100)` : mode === 'jual' ? `${p} dari harga jual (Lion Parcel: rate kirim dan forward terpisah, pembulatan Rp100)` : p }
// Indeks harga terakhir per klien|vendor|tujuan|berat, dibangun sekali (bukan dicari ulang per baris).
let LP = null, LPsrc = null
const lastPrice = () => {
  if (LP && LPsrc === S.ALL) return LP
  LP = new Map(); LPsrc = S.ALL
  for (const d of S.ALL) { const k = `${d.cl}|${d.vendor}|${String(d.svc).toUpperCase()}|${nDst(d.dst)}|${Number(d.w) || 0}`, o = LP.get(k); if (!o || d.ymd > o.ymd) LP.set(k, d) }
  return LP
}
// Cadangan bila tujuan tidak ada di tabel tarif resmi: tarif per kg terakhir dari resi klien publish mana pun ke produk + tujuan yang sama.
let WR = null, WRsrc = null
const webIdx = () => {
  if (WR && WRsrc === S.ALL) return WR
  WR = new Map(); WRsrc = S.ALL
  for (const d of S.ALL) {
    const p = M.pricing[d.cl]; if (!p || !/publish/i.test(p.price_basis ?? '') || !(d.w > 0) || !(d.cost > 0)) continue
    const k = `${d.vendor}|${String(d.svc).toUpperCase()}|${nDst(d.dst)}`, o = WR.get(k), kg = (d.cost - (d.fw || 0)) / d.w
    if (kg > 0 && (!o || d.ymd > o.ymd)) WR.set(k, { kg, ymd: d.ymd })
  }
  return WR
}
function webRate(x) {
  if (x.pubT) return { price: x.pubT, how: 'tarif publish per area', tab: true }
  const fw = Number(x.fw) || 0
  const t = x.vendor === 'Lion Parcel' ? lionTariff(x) : x.vendor === 'Sicepat' ? sicepatTariff(x) : null
  if (t) return { price: t.price + fw, how: t.how + (fw ? ' + forward' : ''), tab: true }
  if (x.vendor !== 'Lion Parcel') return null
  const h = webIdx().get(`${x.vendor}|${String(x.svc ?? '').toUpperCase()}|${nDst(x.dst)}`)
  if (h) return { price: Math.round((h.kg * kgUp(x.w)) / 100) * 100 + fw, how: `tujuan tidak ada di tabel tarif; pakai ${rp(Math.round(h.kg))}/kg dari resi lama` }
  return null
}
// ID Express resi lama: Biaya Pengiriman Standar tidak disimpan, jadi dihitung balik dari harga klien dan biaya vendor.
export function idxParts(d) {
  if (d.vendor !== 'ID Express' || !(d.vc > 0)) return {}
  const truck = /truck/i.test(d.svc ?? ''), disc = truck ? 0.15 : 0.3, m2 = truck ? 0.1 : 0.15
  const p = M.pricing[d.cl], pub = p && /publish/i.test(p.price_basis ?? '')
  const std = pub ? Math.round((d.cost - d.vc) / disc) : Math.round(Math.round(((d.ours || d.cost) - d.vc) / m2) / (1 - disc))
  if (!(std > 0)) return {}
  const pass = Math.max(0, d.vc - Math.round(std * (1 - disc)))
  return { std, oth: pass, ins: d.insf || 0 }
}
// ---------- Mesin harga per klien (Kalkulator Internal, estimasi booking admin, faktor Cek Ongkir) ----------
// Rasio biaya PKS terhadap tarif publish: tetap (aturan vendor) atau median dari resi lama.
// Sicepat & ID Express dari file PKS resmi user 2026-12-11 (Sicepat Best 15%, bukan 20%).
const PKS_FIX = { 'Sicepat|REG': 0.65, 'Sicepat|BEST': 0.85, 'Sicepat|GOKIL': 0.85, 'Lion Parcel|REGPACK': 0.85, 'Lion Parcel|JAGOPACK': 0.95, 'Lion Parcel|BOSSPACK': 0.82, 'Lion Parcel|BIGPACK': 0.9, 'ID Express|REGULER': 0.7, 'ID Express|LITE': 0.85, 'ID Express|IDTRUCK': 0.85, 'Indah Cargo|CARGODARAT': 0.85, 'Indah Cargo|CARGOLAUT': 0.95 }
// Indah Cargo (2026-12-16): After Discount di quotation = Harga × 0,85 (Darat) / × 0,95 (Laut), sama di semua tujuan.
let PR = null, PRsrc = null
const pksRatio = (vendor, svc) => {
  const k = vendor + '|' + svcKey(vendor, svc)
  if (PKS_FIX[k]) return { r: PKS_FIX[k], how: 'aturan PKS' }
  if (!PR || PRsrc !== S.ALL) {
    PR = {}; PRsrc = S.ALL; const acc = {}
    for (const d of S.ALL) { if (!(d.vc > 0) || !['Lion Parcel', 'Sicepat'].includes(d.vendor)) continue; const t = vendorTariff(d.vendor, d.svc, d.dst, d.w); if (!t?.price) continue; const kk = d.vendor + '|' + svcKey(d.vendor, d.svc); (acc[kk] ||= []).push((d.vc - (d.fw || 0)) / t.price) }
    for (const [kk, a] of Object.entries(acc)) if (a.length >= 3) { a.sort((x, y) => x - y); PR[kk] = a[Math.floor(a.length / 2)] }
  }
  return PR[k] ? { r: PR[k], how: 'rasio PKS dari resi lama' } : { r: 0.85, how: 'rasio PKS perkiraan 85%' }
}
// ID Express (tanpa tabel tarif): biaya vendor & tarif standar per kg dari resi terakhir ke tujuan + layanan yang sama.
const idxHist = (svc, city) => {
  const k = svcKey('ID Express', svc), c = nDst(city).replace(/^KOTA /, ''); let best = null
  for (const d of S.ALL) if (d.vendor === 'ID Express' && d.vc > 0 && d.w > 0 && svcKey('ID Express', d.svc) === k && nDst(d.dst).replace(/^KOTA /, '') === c && (!best || d.ymd > best.ymd)) best = d
  if (!best) return null
  const kg = kgUp(best.w), p = idxParts(best)
  return { vc: best.vc / kg, std: p.std ? p.std / kg : null, ymd: best.ymd }
}
export const quote = (cl, vendor, svc, city, kgIn) => {
  const kg = kgUp(kgIn)
  let x, pub = null, vhow = ''
  if (vendor === 'ID Express') {
    const h = idxHist(svc, city); if (!h) return null
    x = { vendor, svc, dst: city, w: kg, vc: Math.round(h.vc * kg), std: h.std ? Math.round(h.std * kg) : 0, oth: 0 }
    pub = x.std || null; vhow = `biaya ID Express dari resi ${fd(h.ymd)}`
  } else {
    const t = vendorTariff(vendor, svc, city, kg); if (!t) return null
    const pr = pksRatio(vendor, svc); pub = t.price
    x = { vendor, svc, dst: city, w: kg, vc: Math.round(t.price * pr.r), rk: Math.round(t.price * pr.r), fw: 0 }
    vhow = `${t.how}; ${pr.how}`
  }
  const q = priceFor(cl, x)
  const ours = q.ours ?? q.price, ko = Math.round((q.profit_cut_rate || 0) * Math.max((ours || 0) - x.vc, 0))
  return { kg, pub, vc: x.vc, price: q.price, ours, titipan: q.titipan || 0, ko, how: q.how, vhow }
}
// Kalkulator per area: baris tarif publish (asal kecamatan → tujuan kecamatan/kelurahan) → harga klien menurut aturan Master Klien.
// Harga PKS Lion (rate lock CL32222, tabel 0022 khusus master): rate city per tier + forward PKS per kecamatan × berat.
async function lionPks(P, raw) {
  const oa = P.lion?.oa, da = P.lion?.da; if (!oa || !da) return null
  const [rt, fo, fd] = await Promise.all([
    S.sb.from('lion_pks_rate').select('product,w_from,w_to,flat,rate').eq('o3', oa.c3).eq('d3', da.c3),
    S.sb.from('lion_pks_fwd').select('product,kota,fwd_origin').eq('c3', oa.c3).eq('kec', oa.kec),
    S.sb.from('lion_pks_fwd').select('product,kota,fwd_dest').eq('c3', da.c3).eq('kec', da.kec)])
  if (rt.error || fo.error || fd.error) return null
  const tk = tolKg(raw), pick = (L, p, kota) => (L || []).find((x) => x.product === p && x.kota === kota) || (L || []).find((x) => x.product === p)
  return (r) => {
    const t = (rt.data || []).find((x) => x.product === r.svc && x.w_from <= r.kg && r.kg <= x.w_to); if (!t) return null
    const rk = Math.round(t.flat ? Number(t.rate) : Number(t.rate) * r.kg), fw = Math.round(((Number(pick(fo.data, r.svc, oa.kota)?.fwd_origin) || 0) + (Number(pick(fd.data, r.svc, da.kota)?.fwd_dest) || 0)) * (r.raw != null ? tolKg(r.raw) : tk))
    return { rk, fw }
  }
}
// Tarif Lion langsung dari API (akun B2C) untuk Cek Ongkir admin, khusus master saat lion_api_on aktif. Aturan Master Klien tidak berubah:
// publish_rate API dipakai sebagai rate (pengganti tarif file PKS) dan forward_rate sebagai forward.
async function lionApiRates(P, a) {
  const oa = P.lion?.oa, da = P.lion?.da
  if (!oa || !da || S.me?.role !== 'master' || String(M.settings.lion_api_on) !== 'true') return null
  const n = (v) => Number(v) || undefined
  const { data, error } = await S.sb.functions.invoke('lion-order', { body: { action: 'tariff', account: 'b2c', origin: `${oa.kec}, ${oa.kota}`, destination: `${da.kec}, ${da.kota}`, weight: Number(a.kg) || 0, length: n(a.p), width: n(a.l), height: n(a.t), price: n(a.nv) } })
  if (error || !data?.ok) return null
  const m = new Map((data.result || []).filter((x) => !x.is_embargo && Number(x.publish_rate) > 0).map((x) => [String(x.product).toUpperCase(), x]))
  return (r) => { const x = m.get(String(r.svc).toUpperCase()); return x ? { rk: Math.round(Number(x.publish_rate)), fw: Math.round(Number(x.forward_rate) || 0), how: `tarif API Lion B2C${x.chargeable_weight && Number(x.chargeable_weight) !== Number(r.kg) ? ` (berat Lion ${x.chargeable_weight} kg)` : ''}` } : null }
}
// Indah Cargo: harga klien = tarif publish (Master Klien belum punya rumus Indah, perintah Bos 2026-12-16).
// Keuntungan = publish − after diskon, dikurangi titipan (cashback % harga jual) dan cashback % keuntungan klien.
// Packing kayu diteruskan penuh (tidak didiskon, tidak ikut cashback).
const indahNet = (cl, svc) => {
  const p = M.pricing[cl] || {}, cv = String(p.cashback_value ?? ''), kom = /harga jual/i.test(cv) ? pctOf(cv) : 0, pc = /keuntungan/i.test(cv) ? pctOf(cv) : 0
  const ratio = PKS_FIX[INDAH + '|' + svcKey(INDAH, svc)] || 0.85, of = 1 - (kom > 0 && kom < 1 ? kom : 0)
  return { ratio, of, kf: pc * Math.max(of - ratio, 0), kom, pc }
}
const indahRow = (cl, r) => {
  const n = indahNet(cl, r.svc), pk = r.pk || 0, rb = (r.pub || 0) - pk, vc = Math.round(rb * n.ratio) + pk, ours = Math.round(rb * n.of) + pk
  return { vc, price: r.pub, ours, titipan: r.pub - ours, ko: Math.round(rb * n.kf), how: 'Indah Cargo: harga publish (rumus klien belum dibuat)', vhow: `after diskon ${Math.round((1 - n.ratio) * 100)}% dari publish${pk ? '; packing kayu diteruskan penuh' : ''}` }
}
const quoteRow = (cl, r, pk) => {
  if (r.vendor === INDAH) return indahRow(cl, r)
  const pr = pk ? { r: null, how: pk.how || 'harga PKS Lion (rate lock)' } : pksRatio(r.vendor, r.svc), rk = pk ? pk.rk : Math.round(r.base * pr.r), fwd = pk ? pk.fw : r.fwd || 0, vc = rk + fwd
  const q = priceFor(cl, { vendor: r.vendor, svc: r.svc, dst: r.area, w: r.kg, vc, rk, fw: fwd, pubT: r.pub, ...(r.vendor === 'ID Express' ? { std: r.pub, oth: 0 } : {}) })
  const ours = q.ours ?? q.price, ko = Math.round((q.profit_cut_rate || 0) * Math.max((ours || 0) - vc, 0))
  return { vc, price: q.price, ours, titipan: q.titipan || 0, ko, how: q.how, vhow: pr.how + (pk ? (fwd ? `; forward ${pk.how ? 'Lion' : 'PKS'} ${rp(fwd)}` : '') : r.fwd ? '; forward dibayar penuh ke vendor' : '') }
}
X.estBook = (cl, vendor, svc, city, kg) => { const q = vendor && quote(cl, vendor, svc, city, kg); return q?.price ? { price: q.price, how: q.how + ' (sistem)' } : null }
// Faktor Cek Ongkir: harga klien ÷ tarif publish, median dari contoh tujuan, per klien per vendor+layanan.
const QSVC = () => [...LION_SVC.map((s) => ['Lion Parcel', s]), ['Sicepat', 'REG'], ['Sicepat', 'BEST'], ['Sicepat', 'GOKIL'], ['ID Express', 'Reguler'], ['ID Express', 'Lite'], ['ID Express', 'iDtruck']]
const sampleDests = (vendor, svc) => { const d = tariffDests().filter((c) => vendorTariff(vendor, svc, c, 1)); return d.filter((_, i) => i % Math.max(1, Math.floor(d.length / 25)) === 0).slice(0, 25) }
export async function rebuildQuoteFactors(opt = {}) {
  const rows = [], now = new Date().toISOString()
  const net = []
  for (const c of S.CL) for (const [v, sv] of QSVC()) {
    const f = [], fo = [], fk = []
    // ID Express: aturan harga Master Klien terhadap contoh tarif publish (ratecard per kecamatan).
    if (v === 'ID Express') for (const std of [9000, 18000, 30000, 62000, 150000]) { const vc = Math.round(std * PKS_FIX['ID Express|' + svcKey(v, sv)]), q = priceFor(c.id, { vendor: v, svc: sv, w: 1, std, oth: 0, vc }); if (q?.price) { const ours = q.ours ?? q.price; f.push(q.price / std); fo.push(ours / std); fk.push(Math.round((q.profit_cut_rate || 0) * Math.max(ours - vc, 0)) / std) } }
    else for (const city of sampleDests(v, sv)) for (const kg of sv === 'GOKIL' ? [10, 20] : [1, 3]) { const q = quote(c.id, v, sv, city, kg); if (q?.price && q.pub) { f.push(q.price / q.pub); fo.push((q.ours ?? q.price) / q.pub); fk.push((q.ko || 0) / q.pub) } }
    const med = (a) => { a.sort((x, y) => x - y); return Math.round(a[Math.floor(a.length / 2)] * 10000) / 10000 }
    if (f.length >= 3) { rows.push({ client_id: c.id, vendor: v, service: svcKey(v, sv), factor: med(f), updated_at: now }); net.push({ client_id: c.id, vendor: v, service: svcKey(v, sv), ours_factor: med(fo), ko_factor: med(fk), updated_at: now }) }
  }
  // Indah Cargo: tanpa faktor harga (klien = publish), hanya komponen keuntungan untuk kolom 🔒 Cek Ongkir.
  for (const c of S.CL) for (const sv of ['Cargo Darat', 'Cargo Laut']) { const n = indahNet(c.id, sv); net.push({ client_id: c.id, vendor: INDAH, service: svcKey(INDAH, sv), ours_factor: Math.round(n.of * 10000) / 10000, ko_factor: Math.round(n.kf * 10000) / 10000, updated_at: now }) }
  // Komponen keuntungan (harga tanpa titipan, cashback dipotong) untuk Cek Ongkir master; tabel 0024, khusus master.
  const nr = await S.sb.from('client_quote_net').upsert(net); S.QN = nr.error ? S.QN || [] : net
  const { error } = await S.sb.from('client_quote_factor').upsert(rows)
  if (!error) { S.QF = S.QF.filter((q) => !rows.some((r) => r.client_id === q.client_id && r.vendor === q.vendor && r.service === q.service)).concat(rows); if (!opt.silent) logEv('export.quote_factor', 'Cek Ongkir', { baris: rows.length }) }
  return { n: rows.length, error }
}
export function priceFor(cl, x, pOver) {
  const p = pOver || M.pricing[cl]
  if (!cl || !p) return { price: null, how: '' }
  const mk = pctOf(p.markup_note), cv = String(p.cashback_value ?? ''), kom = /harga jual/i.test(cv) ? pctOf(cv) : 0, pk = /keuntungan/i.test(cv) ? pctOf(cv) : 0
  const pub = /publish/i.test(p.price_basis ?? ''), hkm = /forward terpisah/i.test(p.markup_note ?? '')
  const vc = Number(x.vc) || 0, rk = Number(x.rk) || 0, fw = Number(x.fw) || 0
  const base = { base_rate: vc, markup_rate: mk, cashback_rate: kom, profit_cut_rate: pk, publish_rate: pub, rate_kirim: rk || null, forward_fee: fw || null, special_rule_hkm: hkm }
  if (x.vendor === 'ID Express' && x.std) {
    // Rumus ID Express: publish = Biaya Pengiriman Standar (+ biaya lain, diteruskan).
    // Vendor + markup (HKM Grup, Lintas): harga PKS (setelah diskon) + markup Reguler 15% / iDtruck 10%, + titipan bila cashback % harga jual.
    // Asuransi TIDAK masuk harga: ditagih terpisah sebagai baris Asuransi (insurance_fee), keputusan user 2026-12-09.
    const pass = Number(x.oth) || 0, truck = /truck/i.test(x.svc ?? ''), lite = /lite/i.test(x.svc ?? ''), pks = Math.round(x.std * (1 - (truck || lite ? 0.15 : 0.3)))
    if (pub) return { ...base, base_rate: x.std + pass, markup_rate: 0, price: x.std + pass, ours: x.std + pass, titipan: 0, how: 'ID Express publish (standar)' }
    const m2 = truck ? 0.1 : 0.15, o = Math.round(pks * (1 + m2)), t = kom > 0 && kom < 1 ? Math.round(o / (1 - kom)) - o : 0
    return { ...base, base_rate: pks, markup_rate: m2, price: o + t + pass, ours: o + pass, titipan: t, how: `ID Express PKS + ${m2 * 100}%` }
  }
  // Aturan HKM baru (user 2026-12-12), aktif bila markup berbunyi "x% dari harga jual": khusus Lion Parcel, rate dan forward terpisah.
  // rate: A = ceil100(rate ÷ (1−x%)), ditagih A ÷ (1−cashback%) tanpa pembulatan; forward: B = ceil100(forward ÷ (1−x%)), ditagih ceil100(B ÷ (1−cashback%)).
  if (hkm && (rk || fw) && /dari harga jual/i.test(p.markup_note ?? '') && mk > 0 && mk < 1) {
    const A = c100(rk / (1 - mk)), B = c100(fw / (1 - mk)), k = kom > 0 && kom < 1, RA = k ? Math.round(A / (1 - kom)) : A, RB = k ? c100(B / (1 - kom)) : B
    return { ...base, price: RA + RB, ours: A + B, titipan: RA + RB - A - B, how: 'aturan HKM (÷ harga jual)' }
  }
  if (hkm && (rk || fw)) { const m = 1 + mk, A = c100(rk * m), B = c100(fw * m), o = A + B, t = kom > 0 && kom < 1 ? c100(kom * A) + c100(kom * B) : 0; return { ...base, price: o + t, ours: o, titipan: t, how: 'aturan HKM' } }
  // Lion "total rate + forward" (Lintas Tata Samudra, Bos 2026-12-18): c100((rate + forward) × (1+markup)).
  const lt = x.vendor === 'Lion Parcel' && lionMode(p.markup_note) === 'total'
  if (!pub && mk && vc) { const o = lt ? c100(vc * (1 + mk)) : Math.round(vc * (1 + mk)), t = kom > 0 && kom < 1 ? Math.round(o / (1 - kom)) - o : 0; return { ...base, price: o + t, ours: o, titipan: t, how: lt ? `Lion total + ${Math.round(mk * 1000) / 10}%, bulat Rp100` : 'vendor + markup' } }
  if (pub) {
    const web = x.vendor !== 'ID Express' && webRate(x)
    if (web?.tab) return { ...base, base_rate: web.price, price: web.price, ours: web.price, titipan: 0, how: web.how }
    const prev = lastPrice().get(`${cl}|${x.vendor}|${String(x.svc ?? '').toUpperCase()}|${nDst(x.dst)}|${Number(x.w) || 0}`)
    if (prev) return { ...base, base_rate: prev.cost, price: prev.cost, ours: prev.cost, titipan: 0, how: 'harga terakhir ke tujuan & berat sama' }
    if (web) return { ...base, base_rate: web.price, price: web.price, ours: web.price, titipan: 0, how: web.how }
    return { ...base, price: null, how: 'publish rate: isi manual' }
  }
  return { ...base, price: null, how: 'aturan harga belum lengkap: isi manual' }
}
const defaultPrice = (cl, vc, x = {}) => priceFor(cl, { ...x, vc }).price
// Rincian biaya internal untuk shipment_costs dari harga final (harga manual tetap dihormati).
const costRow = (cl, x, price) => {
  const q = priceFor(cl, x), tt = q.price === price ? q.titipan || 0 : 0, ours = price - tt, vc = Number(x.vc) || 0
  const ko = Math.round((q.profit_cut_rate || 0) * Math.max(ours - vc, 0))
  return { vendor_cost: vc, base_rate: q.publish_rate ? ours : q.base_rate ?? vc, markup_rate: q.markup_rate ?? 0, cashback_rate: q.cashback_rate ?? 0, profit_cut_rate: q.profit_cut_rate ?? 0, publish_rate: !!q.publish_rate, rate_kirim: q.rate_kirim ?? null, forward_fee: q.forward_fee ?? null, special_rule_hkm: !!q.special_rule_hkm, our_price: ours, titipan: tt, cashback_cut: ko, profit: ours - vc - ko }
}
// Asuransi (aturan user 2026-12-10): biaya vendor Lion 0,27%, ID Express 0,2%, Sicepat 0,25% dari nilai barang.
// Dijual ke klien 0,3% untuk semua vendor, kecuali Jannah Firdaus (KT100102) = asuransi asli vendor. Selisihnya keuntungan.
// Asuransi tetap tidak pernah dihitung dalam cashback/titipan.
const INS_RATE = { 'Lion Parcel': 0.0027, 'ID Express': 0.002, Sicepat: 0.0025, [INDAH]: 0.002 }, INS_SELL = 0.003
const insAsli = (cl) => cl === 'KT100102' || /jannah/i.test(S.CL.find((c) => c.id === cl)?.nama || '')
const insSell = (cl, vendor, vins, nv) => {
  vins = Number(vins) || 0
  if (!(vins > 0) || !cl || insAsli(cl)) return vins
  const r = INS_RATE[vendor], sell = nv > 0 ? Math.round(nv * INS_SELL) : r ? Math.round((vins * INS_SELL) / r) : vins
  return Math.max(sell, vins)
}
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

// Isi SLA + tanggal diterima untuk resi lama (user 2026-12-12, "jalankan dari data yang sudah ada"):
// 1) dari semua laporan vendor yang pernah diunggah (bucket vendor-reports), 2) bila tidak ada di file, SLA dari ratecard resmi.
// Berjalan otomatis saat admin dibuka (maks. sekali per 6 jam) hanya bila masih ada resi tanpa SLA.
export async function backfillSla(opt = {}) {
  const need = S.ALL.filter((d) => (!d.sla && d.st !== 4) || (d.st === 5 && !d.dlv))
  if (!need.length) return { n: 0 }
  const key = 'tanlogs_sla_fill2', last = Number(localStorage.getItem(key) || 0)
  if (!opt.force && Date.now() - last < 6 * 3600e3) return { n: 0, skip: true }
  localStorage.setItem(key, String(Date.now()))
  const byAwb = new Map(need.map((d) => [d.awb, d])), found = new Map()
  // 1) File laporan vendor yang tersimpan
  const days = await S.sb.storage.from('vendor-reports').list('', { limit: 1000 })
  for (const dir of days.data || []) {
    const fl = await S.sb.storage.from('vendor-reports').list(dir.name, { limit: 1000 })
    for (const f of fl.data || []) {
      if (!/\.xlsx$/i.test(f.name)) continue
      const dl = await S.sb.storage.from('vendor-reports').download(`${dir.name}/${f.name}`); if (dl.error) continue
      let raw; try { raw = await readSheet(dl.data) } catch { continue }
      const h = (raw[0] || []).map((x) => String(x ?? '').trim().toLowerCase())
      const kind = kindOf(h); if (!kind) continue
      for (const r0 of raw.slice(1)) {
        const r = Object.fromEntries(h.map((k, i) => [k, r0[i] instanceof Date ? r0[i].toISOString().slice(0, 10) : r0[i] ?? undefined])), x = ROWS[kind](r)
        if (!x.awb || !byAwb.has(x.awb)) continue
        const o = found.get(x.awb) || {}; if (!o.sla && x.sla) o.sla = x.sla; if (!o.dlv && x.dlv) o.dlv = x.dlv; if (!o.dkec && x.dkec) { o.dkec = x.dkec; o.dst = x.dst; o.svc = x.svc }
        found.set(x.awb, o)
      }
    }
  }
  // 2) SLA ratecard resmi (asal = kota asal pickup di pengaturan, bawaan Jakarta Barat)
  const oK = M.settings.idx_origin_city || 'JAKARTA BARAT', cache = {}
  for (const d of need) {
    const o = found.get(d.awb) || {}
    if (!d.sla && !o.sla) {
      if (d.vendor === 'ID Express' && o.dkec) { const k = `i|${o.dst}|${o.dkec}|${d.svc}`; if (!(k in cache)) cache[k] = await idxSla(oK, o.dst, o.dkec, d.svc || ''); o.sla = cache[k] }
      else if (d.vendor !== 'ID Express' && d.dst) {
        const k = `p|${d.vendor}|${d.dst}`
        if (!(k in cache)) { try { cache[k] = (await publishQuotes({ kota: oK }, { kota: d.dst, kec: '' }, 1)).rows } catch { cache[k] = [] } }
        const sv = String(d.svc || '').toUpperCase(), row = cache[k].find((r) => r.vendor === d.vendor && (String(r.svc).toUpperCase() === sv || String(r.label).toUpperCase().startsWith(sv.split(' ')[0]))) || null
        const m = String(row?.sla || '').match(/(\d+)\D*(\d+)?/); if (m) o.sla = Number(m[2] || m[1])
      }
    }
    found.set(d.awb, o)
  }
  // 3) Semua resi harus terbaca (user 2026-12-12): SLA yang masih kosong = median SLA vendor+layanan yang sama, lalu median vendor.
  const med = (a) => { const v = a.filter(Boolean).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null }
  const slaOf = (d) => d.sla || found.get(d.awb)?.sla || null, all = S.ALL
  for (const d of need) {
    const o = found.get(d.awb) || {}; if (d.sla || o.sla) continue
    o.sla = med(all.filter((x) => x.vendor === d.vendor && String(x.svc).toUpperCase() === String(d.svc).toUpperCase()).map(slaOf)) || med(all.filter((x) => x.vendor === d.vendor).map(slaOf)) || med(all.map(slaOf)) || 3
    found.set(d.awb, o)
  }
  // 4) Tanggal diterima yang tidak ada di laporan vendor: waktu status POD tercatat di riwayat resi, lalu waktu terakhir data resi diperbarui.
  const noDlv = need.filter((d) => d.st === 5 && !d.dlv && !found.get(d.awb)?.dlv)
  for (const part of chunk(noDlv.map((d) => d.awb), 200)) {
    const ev = await S.sb.from('shipment_events').select('awb,at').eq('status', 5).in('awb', part)
    for (const x of ev.data || []) { const o = found.get(x.awb) || {}; if (!o.dlv || x.at < o.dlv) o.dlv = x.at; found.set(x.awb, o) }
  }
  for (const d of noDlv) { const o = found.get(d.awb) || {}; if (!o.dlv && d.upd) { o.dlv = d.upd; found.set(d.awb, o) } }
  let n = 0
  for (const d of need) {
    const o = found.get(d.awb) || {}, patch = {}
    if (!d.sla && o.sla) patch.sla_days = o.sla
    if (d.st === 5 && !d.dlv && o.dlv) patch.delivered_at = o.dlv
    if (!Object.keys(patch).length) continue
    const r = await S.sb.from('shipments').update(patch).eq('awb', d.awb); if (r.error) { if (/sla_days|delivered_at/.test(r.error.message)) return { n, error: r.error }; continue }
    if (patch.sla_days) d.sla = patch.sla_days; if (patch.delivered_at) d.dlv = patch.delivered_at; n++
  }
  if (n) logEv('import.sla_backfill', 'otomatis', { resi: n })
  return { n }
}
// Status resi ID Express lama (perintah Bos 2026-12-18: "jangan ambil dari status"): dulu dibaca dari kolom Status Order
// yang sekarang selalu "Picked Up". Baca ulang semua file order ID Express yang tersimpan dengan aturan baru
// (Lokasi Terakhir + Update Terakhir, lihat idxStatus) dan majukan status yang tertinggal. Status tidak pernah mundur.
// Otomatis saat admin dibuka, maks. sekali per 6 jam, hanya bila masih ada resi ID Express yang belum Delivered.
export async function backfillIdxStatus(opt = {}) {
  if (isStaff()) return { n: 0 }
  const need = S.ALL.filter((d) => d.vendor === 'ID Express' && d.st !== 5 && !/^Dibatalkan/.test(d.issue || ''))
  if (!need.length) return { n: 0 }
  const key = 'tanlogs_idx_st2', lastRun = Number(localStorage.getItem(key) || 0)
  if (!opt.force && Date.now() - lastRun < 6 * 3600e3) return { n: 0, skip: true }
  localStorage.setItem(key, String(Date.now()))
  const byAwb = new Map(need.map((d) => [d.awb, d])), best = new Map()
  const days = await S.sb.storage.from('vendor-reports').list('', { limit: 1000 })
  for (const dir of days.data || []) {
    const fl = await S.sb.storage.from('vendor-reports').list(dir.name, { limit: 1000 })
    for (const f of fl.data || []) {
      if (!/\.xlsx$/i.test(f.name)) continue
      const dl = await S.sb.storage.from('vendor-reports').download(`${dir.name}/${f.name}`); if (dl.error) continue
      let raw; try { raw = await readSheet(dl.data) } catch { continue }
      const h = dupH((raw[0] || []).map((x) => String(x ?? '').trim().toLowerCase()))
      if (kindOf(h) !== 'ID Express') continue
      for (const r0 of raw.slice(1)) {
        const r = Object.fromEntries(h.map((k, i) => [k, r0[i] instanceof Date ? r0[i].toISOString().slice(0, 10) : r0[i] ?? undefined])), x = ROWS['ID Express'](r)
        const ns = x.map?.[0]
        if (!x.awb || !byAwb.has(x.awb) || ns == null) continue
        const o = best.get(x.awb)
        if (!o || ns > o.st) best.set(x.awb, { st: ns, last: x.last, dlv: x.dlv })
      }
    }
  }
  let n = 0
  for (const [awb, o] of best) {
    const d = byAwb.get(awb)
    if (o.st <= d.st) continue
    const patch = { status: o.st, updated_at: new Date().toISOString() }
    if (o.st === 5) { patch.issue = null; if (o.dlv && !d.dlv) patch.delivered_at = o.dlv }
    const r = await S.sb.from('shipments').update(patch).eq('awb', awb); if (r.error) continue
    await S.sb.from('shipment_events').insert({ awb, status: o.st, note: o.last })
    d.st = o.st; if (patch.delivered_at) d.dlv = patch.delivered_at; if (o.st === 5) d.issue = null
    n++
  }
  if (n) logEv('import.idx_status_backfill', 'otomatis', { resi: n })
  return { n }
}
// Isi data penerima + No Referensi untuk resi lama dari laporan vendor yang tersimpan (perintah Bos 2026-12-16:
// "data itu bisa diambil data laporan vendor dan otomatis terisi"). Otomatis saat admin dibuka, maks. sekali per 6 jam.
// Hanya mengisi yang kosong; penerima yang ternyata nama penerima POD diganti nama penerima tujuan.
export async function backfillRcv(opt = {}) {
  if (isStaff() || !SHIPCOL.addr) return { n: 0 }
  // Putaran pertama juga memeriksa semua resi Lion yang sudah ada penerimanya (dulu terisi nama penerima POD).
  const full = !localStorage.getItem('tanlogs_rcv_full1')
  const need = S.ALL.filter((d) => !d.addr || !d.rcv || !d.ext || (full && d.vendor === 'Lion Parcel'))
  if (!need.length) return { n: 0 }
  const key = 'tanlogs_rcv_fill1', last = Number(localStorage.getItem(key) || 0)
  if (!opt.force && Date.now() - last < 6 * 3600e3) return { n: 0, skip: true }
  localStorage.setItem(key, String(Date.now()))
  const byAwb = new Map(need.map((d) => [d.awb, d])), found = new Map()
  const days = await S.sb.storage.from('vendor-reports').list('', { limit: 1000 })
  for (const dir of days.data || []) {
    const fl = await S.sb.storage.from('vendor-reports').list(dir.name, { limit: 1000 })
    for (const f of fl.data || []) {
      if (!/\.xlsx$/i.test(f.name)) continue
      const dl = await S.sb.storage.from('vendor-reports').download(`${dir.name}/${f.name}`); if (dl.error) continue
      let raw; try { raw = await readSheet(dl.data) } catch { continue }
      const h = dupH((raw[0] || []).map((x) => String(x ?? '').trim().toLowerCase()))
      const kind = kindOf(h); if (!kind) continue
      for (const r0 of raw.slice(1)) {
        const r = Object.fromEntries(h.map((k, i) => [k, r0[i] ?? undefined])), x = { ...ROWS[kind](r), ...rcvOf(kind, r) }
        if (!x.awb || !byAwb.has(x.awb)) continue
        const o = found.get(x.awb) || {}
        for (const k of ['rcv', 'rcvPod', 'addr', 'ext']) if (!o[k] && x[k]) o[k] = x[k]
        found.set(x.awb, o)
      }
    }
  }
  let n = 0
  for (const d of need) {
    const o = found.get(d.awb); if (!o) continue
    const patch = {}
    if (o.rcv && o.rcv !== d.rcv && (!d.rcv || (o.rcvPod && d.rcv === o.rcvPod && o.rcv !== o.rcvPod))) patch.receiver = o.rcv
    if (o.addr && !d.addr) patch.receiver_address = o.addr.slice(0, 500)
    if (o.ext && !d.ext) patch.external_no = o.ext
    if (!Object.keys(patch).length) continue
    const r = await S.sb.from('shipments').update(patch).eq('awb', d.awb); if (r.error) { if (/receiver_address/.test(r.error.message)) return { n, error: r.error }; continue }
    if (patch.receiver) d.rcv = patch.receiver; if (patch.receiver_address) d.addr = patch.receiver_address; if (patch.external_no) d.ext = patch.external_no
    n++
  }
  localStorage.setItem('tanlogs_rcv_full1', '1')
  if (n) logEv('import.receiver_backfill', 'otomatis', { resi: n })
  return { n }
}
V.vd = () => `<div class="note">Seret semua file laporan vendor (.xlsx) sekaligus ke kotak di bawah. Untuk Lion Parcel: report_stt detail, report_stt biaya (TRILIONCGK), dan Daily Report digabung otomatis per nomor STT (harga, detail, shipper/klien, dan foto POD). ID Express (file order) dan Sicepat (Report Shipment) juga bisa ikut.</div><div class="c"><div id="vdrop" style="border:2px dashed var(--pr);border-radius:12px;padding:26px;text-align:center;background:var(--pl);cursor:pointer"><b>Tarik & lepas file laporan vendor di sini</b><br><small style="color:var(--mu)">atau klik untuk memilih (bisa beberapa file sekaligus)</small><input type="file" id="vf" accept=".xlsx" multiple hidden></div><div class="tools" style="margin-top:10px"><label style="color:var(--mu)">Lihat pemetaan kolom: <select id="vs">${VN.map((v) => `<option>${v}</option>`).join('')}</select></label></div><div id="vr"></div></div><div id="vimp"></div><div id="vinbox"></div>`
let VRX = null
I.vd = () => {
  // Riwayat laporan dari email (report_inbox), 10 terakhir.
  S.sb.from('report_inbox').select('received_at, file_name, status, note').order('received_at', { ascending: false }).limit(10).then(({ data, error }) => {
    if (error || !data?.length || !$('#vinbox')) return
    $('#vinbox').innerHTML = `<div class="c" style="margin-top:14px"><h3>📧 Laporan dari email (impor otomatis)</h3><div class="tw"><table><tr><th>Diterima</th><th>File</th><th>Status</th><th>Keterangan</th></tr>${data.map((r) => `<tr><td>${fd(r.received_at)} ${e(new Date(r.received_at).toTimeString().slice(0, 5))}</td><td>${e(r.file_name)}</td><td><span class="b ${r.status === 'diimpor' ? 'ok' : r.status === 'baru' ? 'wa' : 'er'}">${e(r.status)}</span></td><td style="white-space:normal">${e(r.note || '')}</td></tr>`).join('')}</table></div></div>`
  })
  const sh = () => { const v = $('#vs').value; $('#vr').innerHTML = `<table><tr><th>Kolom vendor (${v})</th><th>→ Kolom standar TANLOGSID</th></tr>${VM[v].map((c, i) => `<tr><td>${c}</td><td>${STD[i]}</td></tr>`).join('')}</table>` }
  $('#vs').onchange = sh
  sh()
  const drop = $('#vdrop')
  drop.onclick = (ev) => { if (ev.target.id !== 'vf') $('#vf').click() }
  drop.ondragover = (ev) => { ev.preventDefault(); drop.style.background = '#f1d5dc' }
  drop.ondragleave = () => { drop.style.background = '' }
  drop.ondrop = (ev) => { ev.preventDefault(); drop.style.background = ''; handle([...ev.dataTransfer.files]) }
  $('#vf').onchange = (ev) => { const fs = [...ev.target.files]; ev.target.value = ''; handle(fs) }
  const handle = async (files) => {
    files = files.filter((f) => /\.xlsx$/i.test(f.name))
    if (!files.length) return ($('#vr').innerHTML = '<p class="err">Pilih file .xlsx.</p>')
    $('#vr').innerHTML = '<p style="color:var(--mu)">Membaca file...</p>'; $('#vimp').innerHTML = ''
    const info = [], parsed = []
    let daily = null
    for (const [fi, f] of files.entries()) {
      $('#vr').innerHTML = `<p style="color:var(--mu)">Membaca file ${fi + 1} dari ${files.length}: ${e(f.name)}...</p>`
      await new Promise((r) => setTimeout(r, 0))
      let raw
      try { raw = await readSheet(f) } catch { info.push({ f, note: 'File tidak bisa dibaca. Simpan ulang sebagai .xlsx.', bad: 1 }); continue }
      const h = dupH((raw[0] || []).map((x) => String(x ?? '').trim().toLowerCase()))
      const j = raw.slice(1).filter((r) => r.some((v) => v !== null && v !== '')).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] instanceof Date ? r[i].toISOString().slice(0, k === 'tanggal_terima' ? 16 : 10) : r[i] ?? undefined])))
      const kind = kindOf(h)
      const label = kind === 'Lion Parcel' ? 'Lion Daily Report (shipper, foto POD)' : kind === 'Lion Parcel (portal)' ? (h.includes('total biaya kirim') ? 'Lion report STT: biaya' : 'Lion report STT: detail') : kind === 'ID Express' ? 'ID Express (file order)' : kind === 'Sicepat' ? 'Sicepat Report Shipment' : 'Tidak dikenali'
      if (!kind) { info.push({ f, label, n: j.length, note: 'Format belum dikenali, file dilewati.', bad: 1 }); continue }
      if (!j.length) { info.push({ f, label, n: 0, note: 'File tidak berisi data resi, dilewati.', bad: 1 }); continue }
      const miss = NEED[kind].filter((n) => !h.includes(n))
      if (miss.length) { info.push({ f, label, n: j.length, note: 'Kolom tidak ditemukan: ' + miss.join(', '), bad: 1 }); continue }
      const prio = label.endsWith('biaya') ? 0 : label.endsWith('detail') ? 1 : kind === 'ID Express' ? 2 : 3
      const pr = j.map((r) => ({ ...ROWS[kind](r), ...rcvOf(kind, r), kind }))
      // Laporan Sicepat bisa memuat resi yang sama dua kali (status lama dan baru): baris dengan status paling maju dipakai dulu.
      if (kind === 'Sicepat') pr.sort((a, b) => (b.map?.[0] ?? -1) - (a.map?.[0] ?? -1))
      parsed.push({ kind, prio, f, rows: pr })
      if (kind === 'Lion Parcel') daily = (daily || []).concat(j)
      info.push({ f, label, n: j.length, note: 'OK' })
    }
    parsed.sort((x, y) => x.prio - y.prio)
    const rows = mergeRows(parsed), dup = parsed.reduce((a, p) => a + p.rows.length, 0) - rows.length
    $('#vr').innerHTML = `<h3 style="margin-top:14px">File yang dibaca</h3><div class="tw"><table><tr><th>File</th><th>Format</th><th>Baris</th><th>Keterangan</th></tr>${info.map((x) => `<tr${x.bad ? ' style="background:#fff3b0"' : ''}><td>${e(x.f.name)}</td><td>${e(x.label || '–')}</td><td>${x.n ?? '–'}</td><td>${e(x.note)}</td></tr>`).join('')}</table></div>${parsed.length ? `<p><span class="b ok">${rows.length} resi unik setelah digabung</span>${dup ? ` <span style="color:var(--mu)">(${dup} baris dari file berbeda digabung per nomor resi)</span>` : ''}</p>` : ''}` + (daily ? lpSum(daily) : '')
    if (!parsed.length) return
    $('#vimp').innerHTML = '<p style="color:var(--mu)">Menyiapkan daftar resi...</p>'
    await new Promise((r) => setTimeout(r, 0))
    const f = { name: parsed.map((p) => p.f.name).join(', ') }, j = rows, kind = [...new Set(parsed.map((p) => p.kind))]
    VFILES = parsed.map((p) => ({ file: p.f, kind: p.kind }))
    OWN = {}
    // SLA ID Express: file tidak memuat SLA, jadi diambil dari ratecard resmi (asal = kota asal pickup di pengaturan Upload ID Express).
    { const oK = M.settings.idx_origin_city || 'JAKARTA BARAT', cache = {}
      for (const r of j) if (r.kind === 'ID Express' && !r.sla && r.dst && r.dkec) { const key = `${r.dst}|${r.dkec}|${r.svc}`; if (!(key in cache)) cache[key] = await idxSla(oK, r.dst, r.dkec, r.svc || ''); r.sla = cache[key] } }
    const draw = (cl) => {
      $('#vimp').innerHTML = importPreview(j, kind, cl)
      const save = $('#vsave')
      if (save) save.onclick = saveVendor
      const pick = $('#vcl')
      if (pick) pick.onchange = () => draw(pick.value)
      VRX.opts = clOpts()
      vMore(true)
      const tb = $('#vall tbody')
      if (tb) {
        tb.onchange = (ev) => { const c = ev.target.closest('[data-ci]'); if (!c) return; const a = VRX.add[c.dataset.ci], pi = tb.querySelector(`[data-pi="${c.dataset.ci}"]`); a.client_id = c.value; c.closest('tr').style.background = c.value ? '' : '#fff3b0'; if (pi && !a.manual) { const q = priceFor(c.value, { ...a, dst: a.destination }); pi.value = q.price ?? ''; a.price = q.price; a.how = q.how; const ph = tb.querySelector(`[data-ph="${c.dataset.ci}"]`); if (ph) ph.textContent = q.how || '' } const pt = tb.querySelector(`[data-pt="${c.dataset.ci}"]`); if (pt) pt.textContent = vTot(a); const pa = tb.querySelector(`[data-pa="${c.dataset.ci}"]`); if (pa && a.insf) pa.innerHTML = rp(vIns(a)) + (vIns(a) !== a.insf ? `<br><small style="color:var(--mu)">vendor ${rp(a.insf)}</small>` : '') }
        tb.oninput = (ev) => { const pi = ev.target.closest('[data-pi]'); if (pi) { const a = VRX.add[pi.dataset.pi]; a.price = pi.value === '' ? null : Math.round(Number(pi.value)); a.manual = pi.value !== ''; const pt = tb.querySelector(`[data-pt="${pi.dataset.pi}"]`); if (pt) pt.textContent = vTot(a) } }
      }
      const only = $('#vonly')
      if (only) only.onchange = () => vMore(true)
      const own = $('#vown')
      if (own) own.onchange = async (ev) => {
        const of = ev.target.files[0]
        ev.target.value = ''
        if (!of) return
        try { const { out, bad } = await readOwners(of); OWN = out; draw(pick?.value || ''); $('#vownm').textContent = `${Object.keys(out).length} resi dari Excel pemilik dipakai` + (bad.length ? `. Klien tidak dikenali: ${bad.slice(0, 5).join(', ')}` : ''); logEv('import.owner_list', of.name, { resi: Object.keys(out).length }) } catch (err) { tst('Gagal membaca: ' + (err.message || err)) }
      }
      const xl = $('#vxl')
      if (xl) xl.onclick = async () => {
        const rows = VRX.all.map((x) => { const a = x.ai != null ? VRX.add[x.ai] : null, c = a ? a.client_id : x.cl; return [x.awb, c ? cn(c) : 'BELUM ADA KLIEN', c || '', String(x.shipper || ''), a ? 'Baru' : 'Sudah ada', String(x.last || '')] })
        await writeExcelFile([['Resi', 'Klien', 'Kode klien', 'Shipper di file', 'Keterangan', 'Status vendor'], ...rows]).toFile(`resi-pemilik-${today()}.xlsx`)
        logEv('export.vendor_owner_list', f.name, { baris: rows.length })
      }
    }
    draw('')
    if (INBOX?.auto) inboxAuto()
  }
  X.vdHandle = handle
}
// Klien penampung "BELUM DIKENALI" (SQL 0046, perintah Bos 2026-12-18): resi dari email Lion yang shipper-nya belum
// dikenali tetap masuk Pengiriman dengan harga 0, lalu dipindah ke klien yang benar lewat detail resi (Pindah klien).
export const UNK = 'KT000000'
// Impor otomatis laporan dari email (perintah Bos 2026-12-14): n8n menitipkan lampiran "Daily operasional report" Lion ke
// report_inbox (Edge Function report-inbox). Saat admin master dibuka, file baru dibaca dengan alur Laporan Vendor yang sama,
// lalu disimpan otomatis bila semua resi baru yang kliennya dikenali sudah punya harga. Resi tanpa klien tidak disimpan
// (laporan Lion berisi data sebulan berjalan, jadi muncul lagi besok); bila ada resi berklien tanpa harga, admin melengkapi lalu simpan.
let INBOX = null
export async function inboxImport() {
  if (S.me?.role !== 'master' || INBOX) return
  let { data, error } = await S.sb.from('report_inbox').select('id, file_name, file_path').eq('status', 'baru').order('received_at').limit(10)
  let ulang = null
  // Perintah Bos 2026-12-18: resi yang dulu terlewat karena shipper belum dikenali ikut dimasukkan sebagai BELUM DIKENALI.
  // Laporan lama yang catatannya "tidak disimpan" dibaca ulang SEKALI (file terbaru saja, isinya sebulan berjalan), mode
  // tambah saja: resi yang sudah ada tidak diubah (tidak ada resi dobel, status dari API tidak mundur).
  if (!error && !data?.length && S.CL.some((c) => c.id === UNK)) {
    const r = await S.sb.from('report_inbox').select('id, file_name, file_path, note').eq('status', 'diimpor').like('note', '%tidak disimpan%').not('note', 'like', '%| ulang%').order('received_at', { ascending: false }).limit(20)
    if (!r.error && r.data?.length) { ulang = r.data; data = r.data.slice(0, 1) }
  }
  if (error || !data?.length) return
  const files = [], bad = []
  for (const r of data) {
    const dl = await S.sb.storage.from('vendor-reports').download(r.file_path)
    if (dl.error) bad.push(r.id); else files.push(new File([dl.data], r.file_name.replace(/\.xlsx$/i, '') + '.xlsx'))
  }
  if (bad.length) await S.sb.from('report_inbox').update({ status: 'gagal', note: 'File tidak bisa diunduh dari penyimpanan', processed_at: new Date().toISOString() }).in('id', bad)
  if (!files.length) return
  INBOX = { ids: data.filter((r) => !bad.includes(r.id)).map((r) => r.id), auto: true, n: files.length, ulang }
  go('vd')
  tst(ulang ? 'Laporan email lama dibaca ulang: resi yang dulu terlewat dimasukkan sebagai BELUM DIKENALI' : `${files.length} laporan dari email sedang diimpor otomatis`)
  await new Promise((r) => setTimeout(r, 50))
  if (X.vdHandle) await X.vdHandle(files)
}
function inboxAuto() {
  INBOX.auto = false
  if (INBOX.ulang) VRX.upd = []
  const add = VRX?.add || [], noPrice = add.filter((a) => a.client_id && !(a.price > 0)), noCl = add.filter((a) => !a.client_id)
  const box = document.createElement('div'); box.className = 'note'; box.style.marginTop = '10px'
  if (noPrice.length) {
    box.innerHTML = `📧 Laporan dari email: <b>${noPrice.length} resi baru belum punya harga klien</b>. Lengkapi harga di tabel di bawah lalu klik Simpan ke database.${noCl.length ? ` ${noCl.length} resi belum dikenali kliennya (kuning): pilih kliennya, atau pilih "BELUM DIKENALI" supaya tetap masuk Pengiriman.` : ''}`
    $('#vimp')?.prepend(box); return
  }
  if (S.CL.some((c) => c.id === UNK)) noCl.forEach((a) => { a.client_id = UNK; a.price = 0; a.unk = true })
  INBOX.skipped = S.CL.some((c) => c.id === UNK) ? [] : noCl.map((a) => a.awb)
  saveVendor()
}
async function inboxDone(add, upd) {
  if (!INBOX) return
  if (INBOX.ulang) {
    const n = (VRX?.add || []).filter((a) => a.unk).length, tgl = new Date().toLocaleDateString('id-ID')
    for (const r of INBOX.ulang) await S.sb.from('report_inbox').update({ note: `${r.note} | ulang ${tgl}: ${add} resi terlewat dimasukkan (${n} sebagai BELUM DIKENALI)` }).eq('id', r.id)
    logEv('import.email_report_ulang', INBOX.ulang.length + ' laporan', { resi_baru: add, belum_dikenali: n })
    INBOX = null
    return
  }
  const skip = (VRX?.add || []).filter((a) => !a.client_id).map((a) => a.awb)
  await S.sb.from('report_inbox').update({ status: 'diimpor', processed_at: new Date().toISOString(), note: `${add} resi baru, ${upd} diperbarui${(VRX?.add || []).some((a) => a.unk) ? `, ${(VRX?.add || []).filter((a) => a.unk).length} masuk sebagai BELUM DIKENALI` : ''}${skip.length ? `, ${skip.length} belum dikenali kliennya (tidak disimpan): ${skip.slice(0, 40).join(', ')}` : ''}` }).in('id', INBOX.ids)
  logEv('import.email_report', INBOX.n + ' file', { resi_baru: add, resi_diperbarui: upd, tanpa_klien: skip.length })
  INBOX = null
}
// Kolom asuransi / packing kayu di laporan vendor (bila ada) ikut tersimpan ke kiriman.
const INSCOL = (k) => /asuransi|insurance/.test(k) && !/value|nilai|harga barang/.test(k)
const PKCOL = (k) => /packing|kayu|wood/.test(k)
const numCol = (r, f) => { const k = Object.keys(r).find(f); const n = k ? Math.round(Number(String(r[k] ?? '').replace(/[^0-9.-]/g, '')) || 0) : 0; return n > 0 ? n : 0 }
// Status ID Express -> status standar.
// Status ID Express dari Lokasi Terakhir + Update Terakhir (perintah Bos 2026-12-18): sejak Des 2026 kolom Status Order
// menulis "Picked Up" untuk semua resi, jadi tidak dipakai lagi kecuali Cancel/retur.
// Kode lokasi: TH = titik antar (Delivered bila Tanggal Tiba terisi, kalau belum = kurir mengantar),
// DC = hub/DC tujuan, MH = hub transit, sama dengan Lokasi Pick Up = gudang asal, kosong = Pickup (atau dalam perjalanan
// bila Update Terakhir lebih baru dari Tanggal Pick Up).
const idxStatus = (s, r) => {
  const t = String(s ?? '').toLowerCase()
  if (String(r['paket dikembalikan'] ?? '').toLowerCase().startsWith('y')) return [4, 'Paket dikembalikan']
  if (/cancel|batal/.test(t)) return [null, 'Dibatalkan']
  if (/return|retur|kembali/.test(t)) return [4, 'Paket dikembalikan']
  if (/delivered|terkirim|diterima|selesai/.test(t)) return [5]
  const lok = String(r['lokasi terakhir'] ?? '').trim().toUpperCase(), pu = String(r['lokasi pick up'] ?? '').trim().toUpperCase()
  const tiba = String(r['tanggal tiba di tujuan'] ?? '').trim()
  // Lokasi Terakhir kosong tapi Update Terakhir lebih baru dari Tanggal Pick Up = paket sudah bergerak (dalam perjalanan).
  if (!lok) { if (tiba) return [5]; const up = String(r['update terakhir'] ?? '').trim(), tp = String(r['tanggal pick up'] ?? '').trim(); return tp && up > tp ? [2] : [0] }
  if (lok === pu) return [1]
  if (/^TH\b/.test(lok)) return tiba ? [5] : [4]
  if (/^DC\b/.test(lok)) return [3]
  if (/^MH\b/.test(lok)) return [2]
  return tiba ? [5] : [2]
}
const n0 = (v) => Math.round(Number(String(v ?? '').replace(/[^0-9.-]/g, '')) || 0)
// Ubah baris file vendor ke bentuk standar.
// Kolom penanda klien yang boleh ditambahkan tim sendiri di file vendor (mis. kolom "Inisial" berisi "Jannah Firdaus").
const TAGCOL = ['inisial', 'klien', 'nama klien', 'pengirim', 'nama pengirim', 'shipper', 'pemilik']
const tagCol = (r) => { for (const k of TAGCOL) { const v = String(r[k] ?? '').trim(); if (v) return v } return null }
// Performa SLA (user 2026-12-12): SLA hari + waktu diterima dari file vendor. Waktu di file = WIB.
const wibTs = (v) => { if (v instanceof Date) return v.toISOString(); const m = String(v ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/) || null; if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4] || '12'}:${m[5] || '00'}:${m[6] || '00'}+07:00`; const d = toDate(v); return d ? d + 'T12:00:00+07:00' : null }
const slaCol = (r) => { const v = n0(r['sla'] ?? r['sla (hari)']); return v > 0 && v < 60 ? v : null }
const dlvCol = (r) => wibTs(r['pod date'] ?? r['tanggal pod'] ?? r['tanggal diterima'] ?? r['tanggal tiba di tujuan'])
// Jenis file laporan vendor dari baris judul (huruf kecil).
const kindOf = (h) => (h.includes('no stt') ? 'Lion Parcel' : h.includes('nomor stt') ? 'Lion Parcel (portal)' : h.includes('nomor waybill') ? 'ID Express' : h.includes('no_resi') && h.includes('total_price') ? 'Sicepat' : null)
// Status Sicepat (kolom KODE, cadangan STATUS_AKHIR) -> status standar. Contoh laporan Bos 2026-12-16:
// OUT_FIRSTMILE / IN_HUB / OUT_HUB / OUT_LINEHAUL = dalam perjalanan, IN_BRANCH = di cabang tujuan, DLV = Delivered, RTS = dikembalikan.
const scStatus = (kode, akhir) => {
  const k = String(kode ?? '').trim().toUpperCase(), a = String(akhir ?? '').trim().toLowerCase()
  if (k === 'DLV' || /deliver|diterima/.test(a)) return [5]
  if (/^(RTS|RTN|RTA|RTD|RTR)|RETUR/.test(k) || /return|retur|kembali/.test(a)) return [4, 'Paket dikembalikan']
  if (/^(CANCEL|CNC|BATAL)/.test(k) || /cancel|batal/.test(a)) return [null, 'Dibatalkan']
  if (/^(LOST|HILANG)/.test(k)) return [null, 'Paket hilang']
  if (/^(BROKE|RUSAK)/.test(k)) return [null, 'Paket rusak']
  if (/^(ANT|OUT_DELIVERY|DELIVERY|WITH_COURIER)/.test(k)) return [4]
  if (/^(NTH|BA|CODA|CODB|AU|MR|CU|THP|PENDING|HOLD|OSD|NA|CNA)$/.test(k)) return [4, 'Gagal antar, diulang']
  if (/^(IN_BRANCH|IN_DESTINATION|IN_DC)/.test(k)) return [3]
  if (/^(OUT_|IN_|TRANSIT|LINEHAUL)/.test(k)) return [2]
  if (/^(PICK|PICKREQ|PICKUP|MANIFEST|DROP|SORT|RECEIVED)/.test(k)) return [1]
  if (/^(ENTRY|CREATED|BOOKED|BOOK)/.test(k)) return [0]
  return null
}
// Akun Sicepat atas nama TANLOGSID sendiri (dipakai banyak klien), jadi bukan penanda klien.
const OWNACC = /trilion\s*amanah/i
const scShipper = (r) => { for (const k of ['inisial', 'klien', 'nama klien', 'pemilik', 'reseller', 'pengirim']) { const v = String(r[k] ?? '').trim(); if (v && !OWNACC.test(v)) return v } return null }
const scAwb = (v) => (typeof v === 'number' ? v.toFixed(0) : String(v ?? '').trim().replace(/\.0+$/, ''))
const ROWS = {
  'Lion Parcel': (r) => { const last = String(r['last status'] ?? '').trim().toUpperCase(); return { awb: String(r['no stt'] ?? '').trim(), shipper: r['shipper name'], svc: String(r['product'] ?? '').trim().toUpperCase(), rk: n0(r['publish rate']), fw: n0(r['forward rate']), pod: /^https:\/\//.test(String(r['photo pod'] ?? '')) ? String(r['photo pod']).trim() : null, rcv: String(r['receiver name'] ?? '').trim() || null, ext: String(r['external number'] ?? '').trim() || null, date: r['booking date'], dst: String(r['destination city name'] ?? '').trim().toUpperCase(), w: r['chargeable weight'], vc: n0(r['total amount rate']), insf: numCol(r, INSCOL), pkf: numCol(r, PKCOL), sla: slaCol(r), dlv: dlvCol(r), last, map: lionMap(last) } },
  'Lion Parcel (portal)': (r) => { const last = String(r['status terakhir'] ?? '').trim().toUpperCase(), insf = n0(r['biaya asuransi']), pkf = n0(r['biaya packing kayu']), tb = 'total biaya kirim' in r ? n0(r['total biaya kirim']) : 0; return { awb: String(r['nomor stt'] ?? '').trim(), shipper: tagCol(r), svc: String(r['nama produk'] ?? '').trim().toUpperCase(), rk: n0(r['publish rate']), fw: n0(r['origin forward rate']) + n0(r['destination forward rate']), ext: String(r['nomor referensi eksternal'] ?? '').trim() || null, date: r['tanggal booking'], dst: String(r['kota tujuan'] ?? '').replace(/^[A-Z]{3}-/, '').trim().toUpperCase(), w: r['berat kena biaya'], vc: Math.max(0, tb - insf - pkf), insf, pkf, sla: slaCol(r), dlv: dlvCol(r), last, map: lionMap(last) } },
  // ID Express (rumus dashboard asli): biaya vendor = Biaya Pengiriman Standar setelah diskon PKS (iDtruck 15%, Reguler 30%)
  // + asuransi + biaya penanganan/lainnya. Asuransi ID Express ikut di harga dan biaya vendor (titipan murni), bukan baris asuransi terpisah.
  'ID Express': (r) => { const last = [String(r['lokasi terakhir'] ?? '').trim(), String(r['update terakhir'] ?? '').trim()].filter(Boolean).join(' · ') || String(r['status order'] ?? '').trim(), svc = String(r['tipe ekspress'] ?? '').trim(), std = n0(r['biaya pengiriman standar (rp)']), ins = n0(r['asuransi (rp)']), nv = n0(r['nilai barang (rp)']), oth = n0(r['biaya penanganan (rp)']) + n0(r['biaya lainnya (rp)']), disc = /truck/i.test(svc) ? 0.15 : 0.3; return { awb: String(r['nomor waybill'] ?? '').trim(), shipper: tagCol(r), ext: String(r['nomor order'] ?? '').trim() || null, svc, std, ins, oth, date: r['tanggal order dibuat'], dst: r['kota tujuan'], w: r['berat (kg)'], vc: Math.round(std * (1 - disc)) + oth, insf: ins, pkf: 0, nv, sla: null, dlv: dlvCol(r), okec: String(r['lokasi pick up'] ?? '').trim(), dkec: String(r['lokasi tujuan'] ?? '').trim(), last, map: idxStatus(r['status order'], r) } },
  // Sicepat "Report Shipment" (contoh Bos 2026-12-16): TOTAL_BIAYA = tarif publish, TOTAL_PRICE = biaya setelah diskon PKS (biaya vendor).
  // Tidak ada kolom asuransi, alamat penerima, dan forward. NO_KONFIRMASI = No Referensi.
  Sicepat: (r) => { const kode = String(r['kode'] ?? '').trim().toUpperCase(), akhir = String(r['status_akhir'] ?? '').trim(); return { awb: scAwb(r['no_resi']), shipper: scShipper(r), ext: txt(r['no_konfirmasi']), svc: String(r['layanan'] ?? '').trim().toUpperCase(), date: r['tgl_transaksi'], dst: String(r['tujuan_kota'] ?? '').trim(), dkec: String(r['tujuan_kecamatan'] ?? '').trim(), w: r['berat'], vc: n0(r['total_price']), pubT: n0(r['total_biaya']) || null, insf: numCol(r, INSCOL), pkf: 0, sla: slaCol({ sla: r['sla_maksimal'] }), dlv: wibTs(r['tanggal_terima']), last: [kode, akhir].filter(Boolean).join(' · '), map: scStatus(kode, akhir) } },
}
// Data penerima + No Referensi dari laporan vendor (perintah Bos 2026-12-16).
// rcv = penerima TUJUAN (consignee); rcvPod = nama orang yang menerima paket saat POD (dulu disimpan sebagai penerima).
const txt = (v) => String(v ?? '').trim() || null
const dupH = (h) => h.map((k, i) => { const n = h.slice(0, i).filter((x) => x === k).length; return n ? `${k} #${n + 1}` : k })
const RCV = {
  'Lion Parcel': (r) => ({ rcv: txt(r['consignee name']) || txt(r['receiver name']), rcvPod: txt(r['receiver name']), addr: txt(r['consignee address']) }),
  'Lion Parcel (portal)': (r) => ({ rcv: txt(r['nama penerima']), rcvPod: txt(r['nama penerima #2']), addr: txt(r['alamat penerima']) }),
  'ID Express': (r) => ({ rcv: txt(r['penerima']), addr: txt(r['alamat penerima']) }),
  // Sicepat: PENERIMA = penerima tujuan, NAMA_PENERIMA = orang yang menerima saat POD. Tidak ada kolom alamat.
  Sicepat: (r) => ({ rcv: txt(r['penerima']) || txt(r['nama_penerima']), rcvPod: txt(r['nama_penerima']), addr: pick(r, ['alamat_penerima', 'alamat penerima', 'alamat']) }),
}
// Berlaku untuk semua vendor (Bos 2026-12-16): format vendor baru (mis. Excel Sicepat nanti) dibaca dengan nama kolom umum.
const pick = (r, ks) => { for (const k of ks) { const v = txt(r[k]); if (v) return v } return null }
const RCVGEN = (r) => ({ rcv: pick(r, ['nama penerima', 'penerima', 'consignee name', 'consignee', 'recipient name', 'receiver name']), addr: pick(r, ['alamat penerima', 'consignee address', 'recipient address', 'alamat tujuan', 'alamat']), ext: pick(r, ['no referensi', 'nomor referensi', 'no ref', 'external number', 'nomor order', 'no order', 'reference']) })
const rcvOf = (kind, r) => (RCV[kind] || RCVGEN)(r)
const NEED = {
  'Lion Parcel': ['no stt', 'booking date', 'destination city name', 'chargeable weight', 'total amount rate', 'last status', 'shipper name'],
  'Lion Parcel (portal)': ['nomor stt', 'tanggal booking', 'kota tujuan', 'berat kena biaya', 'status terakhir'],
  'ID Express': ['nomor waybill', 'tanggal order dibuat', 'kota tujuan', 'berat (kg)', 'biaya pengiriman standar (rp)', 'status order'],
  Sicepat: ['no_resi', 'tgl_transaksi', 'tujuan_kota', 'berat', 'total_price', 'kode', 'status_akhir'],
}
// Daftar pemilik resi dari Excel (kolom Resi + Kode klien / Klien), mis. hasil "Unduh daftar resi & pemilik" yang sudah diisi.
let OWN = {}
const resolveClient = (code, name) => {
  const c = String(code ?? '').trim().toUpperCase(), n = String(name ?? '').trim()
  if (c && S.CL.some((x) => x.id === c)) return c
  if (!n || /^belum ada klien$/i.test(n)) return null
  const byName = S.CL.find((x) => x.nama.toUpperCase() === n.toUpperCase() || x.id === n.toUpperCase())
  return byName?.id || matchClient(n)?.id || null
}
async function readOwners(f) {
  const raw = await readSheet(f), h = (raw[0] || []).map((x) => String(x ?? '').trim().toLowerCase())
  const ia = h.indexOf('resi'), ic = h.indexOf('kode klien'), ik = h.indexOf('klien')
  if (ia < 0 || (ic < 0 && ik < 0)) throw new Error('Kolom "Resi" dan "Klien" / "Kode klien" tidak ditemukan')
  const out = {}, bad = []
  raw.slice(1).forEach((r) => { const awb = String(r[ia] ?? '').trim(); if (!awb) return; const name = ik >= 0 ? r[ik] : null, id = resolveClient(ic >= 0 ? r[ic] : null, name); if (id) out[awb] = id; else if (name && !/^belum ada klien$/i.test(String(name).trim())) bad.push(`${awb} (${name})`) })
  return { out, bad }
}
const VEND = { 'Lion Parcel': 'Lion Parcel', 'Lion Parcel (portal)': 'Lion Parcel', 'ID Express': 'ID Express', Sicepat: 'Sicepat' }
let VFILES = []
// Gabungkan baris dari beberapa file per nomor resi. File diurutkan menurut prioritas (biaya, detail, ID Express, Daily Report):
// nilai yang sudah terisi tidak ditimpa; status (last + map) diambil berpasangan dari file pertama yang statusnya dikenali.
const EMPTY = (v) => v == null || v === '' || v === 0
function mergeRows(parsed) {
  const by = new Map()
  for (const { rows } of parsed) for (const r of rows) {
    if (!r.awb) continue
    const o = by.get(r.awb)
    if (!o) { by.set(r.awb, { ...r }); continue }
    for (const [k, v] of Object.entries(r)) if (k !== 'last' && k !== 'map' && k !== 'kind' && EMPTY(o[k]) && !EMPTY(v)) o[k] = v
    if (!o.map && r.map) { o.map = r.map; o.last = r.last }
  }
  return [...by.values()]
}
const clOpts = () => S.CL.map((c) => `<option value="${e(c.id)}">${e(c.nama)}</option>`).join('')
const vIns = (a) => insSell(a.client_id, a.vendor, a.insf, a.nv)
const vTot = (a) => (a.price != null && a.price !== '' ? rp(Number(a.price) + vIns(a) + (a.pkf || 0)) : '–')
function vRow(x) {
  const { add } = VRX
  if (x.ai != null) {
    const a = add[x.ai], i = x.ai
    return `<tr data-new="1"${a.client_id ? '' : ' style="background:#fff3b0"'}><td>${x.no}</td><td><b>${e(a.awb)}</b></td><td><select data-ci="${i}"><option value="">— pilih klien —</option>${VRX.opts}</select>${a.hint === 'mirip' ? ' <small>(tebakan)</small>' : a.hint === 'excel' ? ' <small>(dari Excel)</small>' : ''}</td><td>${e(x.shipper || '–')}</td><td><span class="b ok">Baru</span></td><td>${e(x.last)}</td><td>${fd(a.ship_date)}</td><td>${e(a.destination)}</td><td>${a.vc ? rp(a.vc) : '–'}</td><td data-pa="${i}">${a.insf ? rp(vIns(a)) + (vIns(a) !== a.insf ? `<br><small style="color:var(--mu)">vendor ${rp(a.insf)}</small>` : '') : '–'}</td><td>${a.pkf ? rp(a.pkf) : '–'}</td><td><input type="number" min="0" step="100" data-pi="${i}" value="${a.price ?? ''}" placeholder="isi harga" style="width:120px"><br><small data-ph="${i}" style="color:var(--mu)">${e(a.how || '')}</small></td><td><b data-pt="${i}">${vTot(a)}</b></td></tr>`
  }
  const u = x.u
  return `<tr><td>${x.no}</td><td>${e(x.awb)}</td><td>${e(cn(x.cl))}</td><td>${e(x.shipper || '–')}</td><td>${u ? `Sudah ada · ${u.stCh ? `status → <span class="b ${bd(u.to)}">${ST[u.to]}</span>${u.issue ? ` <small>${e(u.issue)}</small>` : ''}` : ''}${u.extra.length ? ' ' + e(u.extra.join(', ')) : ''}` : 'Sudah ada · tidak berubah'}</td><td>${e(x.last)}</td><td colspan="7"></td></tr>`
}
// Tampilkan tabel bertahap (300 baris per klik) supaya file besar tetap ringan.
function vMore(reset) {
  const tb = $('#vall tbody'), only = $('#vonly')?.checked
  if (!tb) return
  const list = only ? VRX.all.filter((x) => x.ai != null || x.u) : VRX.all
  if (reset) { tb.innerHTML = ''; VRX.shown = 0 }
  const part = list.slice(VRX.shown, VRX.shown + 300)
  tb.insertAdjacentHTML('beforeend', part.map(vRow).join(''))
  part.forEach((x) => { if (x.ai != null) { const sel = tb.querySelector(`[data-ci="${x.ai}"]`); sel.value = VRX.add[x.ai].client_id || '' } })
  VRX.shown += part.length
  const left = list.length - VRX.shown
  $('#vmore').innerHTML = left > 0 ? `<button class="btn s" id="vmb">Tampilkan ${Math.min(300, left)} baris berikutnya (${left} lagi)</button>` : ''
  if (left > 0) $('#vmb').onclick = () => vMore(false)
}
function importPreview(j, kinds, pickCl) {
  const byAwb = Object.fromEntries(S.ALL.concat(S.CNX).map((d) => [d.awb, d]))
  const upd = [], add = [], unmatched = {}, unknownSt = {}, fuzzy = {}, all = []
  for (const r of j) {
    const { awb, last, map } = r, noDown = r.kind === 'ID Express' || r.kind === 'Sicepat' // laporan order ID Express sering tertinggal: status tidak boleh mundur
    if (!awb) continue
    if (!map) unknownSt[last] = (unknownSt[last] || 0) + 1
    const old = byAwb[awb]
    if (old) {
      // Resi sudah ada: perbarui status serta data tambahan (asuransi, packing kayu, no eksternal) bila ada di file.
      let ns = map?.[0]
      if (noDown && ns != null && ns < old.st) ns = null
      const patch = {}, extra = []
      let crow = null
      // Lion (aturan Bos 2026-12-18): kendala hanya DEX/CNX/NON STI/Shortland/Misroute/STT Adjusted-Remove;
      // status lain = dalam perjalanan, jadi kendala otomatis Lion yang lama dihapus (kendala isian manual tetap).
      const isLion = r.kind === 'Lion Parcel' || r.kind === 'Lion Parcel (portal)'
      const nIssue = isLion && last ? lionIssueAfter(last, old.issue) : (map?.[1] ?? (ns === 5 ? null : old.issue))
      const stCh = (ns != null && ns !== old.st) || (nIssue || null) !== (old.issue || null)
      // Paket terkirim (POD) => kendala lama otomatis selesai (riwayatnya tetap tersimpan di shipment_issues).
      const solved = !nIssue && old.issue
      if (stCh || solved) { patch.status = ns ?? old.st; patch.issue = nIssue || null }
      if (solved) extra.push(ns === 5 ? 'kendala selesai (POD)' : 'kendala Lion dihapus (dalam perjalanan)')
      // Asuransi: r.insf = biaya asuransi vendor; ke klien = insSell (0,3% kecuali Jannah).
      // Resi "Belum dikenali" (KT000000) otomatis pindah ke klien bila nama shipper sekarang sudah dikenali (alias baru).
      const own = OWN[awb] || (old.cl === UNK && r.shipper ? matchClient(r.shipper)?.id : null) || null
      const vins = r.insf > 0 ? r.insf : old.insc || 0, newCl = own || old.cl
      let cins = null
      if (vins > 0) {
        const sell = insSell(newCl, old.vendor, vins, r.nv || old.nv)
        if (sell !== old.insf) { patch.insurance_fee = sell; patch.insured = true; extra.push('asuransi ' + rp(sell)) }
        if (vins !== old.insc || sell !== old.insf) cins = vins
      }
      if (r.nv > 0 && r.insf > 0 && !old.nv) patch.goods_value = r.nv
      if (r.pkf > 0 && r.pkf !== (old.pkf || 0)) { patch.packing_fee = r.pkf; extra.push('packing kayu ' + rp(r.pkf)) }
      if (r.ext && !old.ext) { patch.external_no = r.ext; extra.push('no eksternal ' + r.ext) }
      if (r.svc && !old.svc) { patch.service = r.svc; extra.push('layanan ' + r.svc) }
      if (r.pod && !old.pod) { patch.pod = r.pod; extra.push('foto POD') }
      // Penerima: isi bila kosong, atau ganti bila yang tersimpan ternyata nama penerima POD (bukan penerima tujuan). Isian manual tidak ditimpa.
      if (r.rcv && r.rcv !== old.rcv && (!old.rcv || (r.rcvPod && old.rcv === r.rcvPod && r.rcv !== r.rcvPod))) { patch.receiver = r.rcv; extra.push('penerima ' + r.rcv) }
      if (r.addr && !old.addr && SHIPCOL.addr) { patch.receiver_address = r.addr.slice(0, 500); extra.push('alamat penerima') }
      if (r.sla && r.sla !== old.sla) { patch.sla_days = r.sla; extra.push('SLA ' + r.sla + ' hari') }
      if (r.dlv && !old.dlv && (ns === 5 || old.st === 5)) { patch.delivered_at = r.dlv; extra.push('tgl diterima') }
      if (own && own !== old.cl) {
        patch.client_id = own; extra.push('pindah klien ke ' + cn(own))
        // Harga klien ikut dihitung ulang untuk pemilik baru (data file bila ada, kalau tidak dari data resi lama).
        const xx = { ...idxParts(old), vc: r.vc || old.vc, rk: r.rk || old.rk, fw: r.fw || old.fw, std: r.std || idxParts(old).std, ins: r.std ? r.ins : idxParts(old).ins, oth: r.std ? r.oth : 0, svc: r.svc || old.svc, dst: old.dst, w: old.w, vendor: old.vendor, pubT: r.pubT || null, awb }
        const q = priceFor(own, xx)
        if (q.price) { patch.client_price = q.price; extra.push('harga ' + rp(q.price)); crow = costRow(own, xx, q.price) } else extra.push('harga isi manual di detail resi')
      }
      const u = { awb, from: old.st, to: patch.status ?? old.st, issue: patch.issue ?? old.issue, last, stCh, extra, patch, crow, cins }
      if (Object.keys(patch).length || cins != null) upd.push(u)
      all.push({ awb, cl: patch.client_id || old.cl, shipper: r.shipper, last, u: Object.keys(patch).length || cins != null ? u : null })
      continue
    }
    let m = null
    if (OWN[awb]) m = { id: OWN[awb], how: 'excel' }
    // Urutan: shipper / kolom inisial, lalu no referensi eksternal (mis. .../PTEPJ, LTS-...), lalu pilihan "isi semua".
    else m = (r.shipper && matchClient(r.shipper)) || (r.ext && matchClient(r.ext)) || (pickCl && { id: pickCl, how: 'pilih' }) || (!r.shipper && { id: '', how: 'kosong' }) || null
    const shipper = String(r.shipper ?? '').trim().toUpperCase()
    if (!m) { unmatched[shipper || '(kosong)'] = (unmatched[shipper || '(kosong)'] || 0) + 1; m = { id: '', how: 'kosong' } }
    const client_id = m.id
    if (m.how === 'mirip' && shipper) fuzzy[shipper] = client_id
    const { vc, insf, pkf } = r
    all.push({ awb, shipper: r.shipper, last, ai: add.length })
    add.push({ awb, client_id, shipper, hint: m.how, ext: r.ext || null, ship_date: toDate(r.date) ?? today(), vendor: VEND[r.kind], pod: r.pod || null, rcv: r.rcv || null, addr: r.addr || null, destination: String(r.dst ?? '').trim(), weight_kg: Number(r.w) || null, status: map?.[0] ?? 0, issue: map?.[1] ?? null, sla: r.sla || null, dlv: r.dlv || null, vc, rk: r.rk || 0, fw: r.fw || 0, std: r.std || 0, ins: r.ins || 0, oth: r.oth || 0, nv: r.nv || 0, svc: r.svc || '', kec: r.dkec || '', pubT: r.pubT || null, w: Number(r.w) || 0, price: null, how: '', insf, pkf, last })
    { const a = add[add.length - 1], q = priceFor(client_id, { ...a, vc, dst: a.destination }); a.price = q.price; a.how = q.how }
  }
  // Urutan tampilan: resi baru yang perlu diisi (klien/harga kosong) dulu, lalu resi baru lain, lalu yang berubah, lalu yang tidak berubah.
  const rank = (x) => (x.ai != null ? (!add[x.ai].client_id || !(add[x.ai].price > 0) ? 0 : 1) : x.u ? 2 : 3)
  all.forEach((x, k) => (x.no = k + 1))
  all.sort((p, q) => rank(p) - rank(q) || p.no - q.no)
  VRX = { upd, add, all, shown: 0 }
  const noShip = j.filter((r) => !r.shipper).length
  const nUn = Object.values(unmatched).reduce((a, b) => a + b, 0), nSt = upd.filter((u) => u.stCh).length, nEx = upd.filter((u) => u.extra.length).length
  return `<div class="c" style="margin-top:14px"><h3>Simpan ke database</h3>
    ${noShip ? `<div class="note">${noShip} resi tidak punya nama shipper di file (report STT Lion / ID Express tanpa Daily Report, atau resi akun Sicepat TRILION AMANAH sendiri). Resi yang sudah ada diperbarui otomatis. Untuk resi baru, pilih kliennya per baris (atau isi semua sekaligus di bawah). Resi tanpa klien dilewati. Tip: sertakan Daily Report Lion agar klien terbaca otomatis.</div>
      <p><label>Isi semua resi baru dengan klien: <select id="vcl"><option value="">— pilih klien —</option>${S.CL.map((c) => `<option value="${e(c.id)}"${c.id === pickCl ? ' selected' : ''}>${e(c.nama)} · ${e(c.id)}</option>`).join('')}</select></label></p>` : ''}
    ${kinds.includes('ID Express') ? `<p style="color:var(--mu)">Asuransi (Rp) masuk sebagai asuransi resi. Biaya Penanganan dan Biaya Lainnya ditambahkan ke biaya vendor (bukan packing kayu). Status tidak akan mundur.</p>` : ''}
    ${kinds.includes('Sicepat') ? `<p style="color:var(--mu)">Sicepat: biaya vendor = TOTAL_PRICE (setelah diskon PKS), tarif publish = TOTAL_BIAYA. Klien dibaca dari kolom RESELLER; resi atas nama akun TRILION AMANAH sendiri dipilih kliennya (kuning). Bila resi muncul dua kali, status paling maju yang dipakai. Status tidak akan mundur.</p>` : ''}
    ${kinds.includes('Lion Parcel (portal)') ? `<p style="color:var(--mu)">Lion: Biaya Asuransi dan Biaya Packing Kayu masuk ke resi. Biaya vendor = Total Biaya Kirim dikurangi asuransi dan packing kayu. Foto POD dan nama penerima diambil dari Daily Report.</p>` : ''}
    ${Object.keys(fuzzy).length ? `<div class="note">Dicocokkan otomatis berdasarkan kemiripan nama (cek sebelum menyimpan): ${Object.entries(fuzzy).map(([k, c]) => `${e(k)} → ${e(cn(c))}`).join(', ')}</div>` : ''}
    <p><span class="b in">${nSt} status berubah</span> ${nEx ? `<span class="b in">${nEx} resi dapat data tambahan</span> ` : ''}<span class="b ok">${add.length} resi baru</span> ${add.filter((a) => !a.client_id).length ? `<span class="b" style="background:#fff3b0;color:#5c4a00">${add.filter((a) => !a.client_id).length} resi belum ada klien</span>` : ''}</p>
    ${nUn ? `<div class="note" style="background:#fff3b0;color:#5c4a00">Shipper belum dikenal (ditandai kuning di tabel, pilih kliennya): ${Object.entries(unmatched).map(([k, n]) => `${e(k)} (${n})`).join(', ')}</div>` : ''}
    ${Object.keys(unknownSt).length ? `<div class="note">Status vendor belum dipetakan, status resi tidak diubah: ${Object.entries(unknownSt).map(([k, n]) => `${e(k)} (${n})`).join(', ')}</div>` : ''}
    <h3>Semua resi di file (${all.length}) dan pemiliknya</h3>
    <div class="tw"><table><tr><th>Klien</th><th>Resi</th></tr>${Object.entries(all.reduce((o, x) => { const c = x.ai != null ? add[x.ai].client_id : x.cl; o[c || ''] = (o[c || ''] || 0) + 1; return o }, {})).sort((p, q) => q[1] - p[1]).map(([c, n]) => `<tr${c ? '' : ' style="background:#fff3b0"'}><td>${c ? e(cn(c)) + ' · ' + e(c) : '<b>Belum ada klien</b>'}</td><td>${n}</td></tr>`).join('')}</table></div>
    <p style="color:var(--mu)">Baris <span style="background:#fff3b0;padding:0 6px">kuning</span> = klien belum diketahui: pilih kliennya di kolom Klien (atau tambahkan alias shipper di Master Klien supaya berikutnya otomatis). Resi kuning yang tidak dipilih kliennya dilewati saat simpan. Harga klien dihitung otomatis menurut aturan Master Klien (keterangan di bawah kolom harga); boleh diubah manual.</p>
    <p><button class="btn s" id="vxl">⬇ Unduh daftar resi & pemilik (Excel)</button> <label class="btn s" style="display:inline-block">⬆ Isi klien dari Excel daftar pemilik<input type="file" id="vown" accept=".xlsx" hidden></label> <span id="vownm" style="color:var(--mu)">${Object.keys(OWN).length ? Object.keys(OWN).length + ' resi dari Excel pemilik dipakai' : ''}</span> <label style="color:var(--mu)"><input type="checkbox" id="vonly"> Tampilkan hanya yang kuning / baru</label></p>
    <div class="tw"><table id="vall"><thead><tr><th>#</th><th>Resi</th><th>Klien</th><th>Shipper di file</th><th>Keterangan</th><th>Status vendor</th><th>Tanggal</th><th>Tujuan</th><th>Biaya vendor</th><th>Asuransi</th><th>Packing kayu</th><th>Harga klien (rate)</th><th>Total ke klien</th></tr></thead><tbody></tbody></table></div><p id="vmore"></p>
    <p class="err" id="vs-err"></p><button class="btn" id="vsave" ${upd.length + add.length ? '' : 'disabled'}>Simpan ke database</button></div>`
}
async function saveVendor() {
  const { upd } = VRX
  for (const i of document.querySelectorAll('[data-pi]')) if (!VRX.add[i.dataset.pi].unk) VRX.add[i.dataset.pi].price = i.value === '' ? null : Math.round(Number(i.value))
  for (const c of document.querySelectorAll('[data-ci]')) if (!VRX.add[c.dataset.ci].unk) VRX.add[c.dataset.ci].client_id = c.value
  const add = VRX.add.filter((a) => a.client_id)
  const noPrice = add.filter((a) => !(a.price > 0) && a.client_id !== UNK)
  if (noPrice.length) return ($('#vs-err').textContent = `Masih ada ${noPrice.length} resi baru tanpa harga klien (ada di bagian atas tabel), mis. ${noPrice.slice(0, 3).map((a) => a.awb).join(', ')}.`)
  const btn = $('#vsave'); btn.disabled = true; btn.textContent = 'Menyimpan...'
  const paths = []
  for (const { file, kind } of VFILES) {
    const path = `${today()}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`
    await S.sb.storage.from('vendor-reports').upload(path, file)
    paths.push({ path, kind })
  }
  try {
    for (const part of chunk(add, 500)) {
      let r = await S.sb.from('shipments').insert(part.map((a) => ({ awb: a.awb, client_id: a.client_id, ship_date: a.ship_date, vendor: a.vendor, destination: a.destination, weight_kg: a.weight_kg, client_price: a.client_id === UNK ? a.price || 0 : a.price, service: a.svc || null, status: a.status, issue: a.issue, external_no: a.ext || null, pod: a.pod || null, receiver: a.rcv || null, ...(SHIPCOL.addr && a.addr ? { receiver_address: a.addr.slice(0, 500) } : {}), insured: a.insf > 0 || a.ins > 0, goods_value: a.nv || 0, insurance_fee: vIns(a), packing_fee: a.pkf || 0, ...(a.sla ? { sla_days: a.sla } : {}), ...(a.dlv && a.status === 5 ? { delivered_at: a.dlv } : {}) })))
      if (r.error) throw r.error
      r = await S.sb.from('shipment_costs').insert(part.map((a) => ({ awb: a.awb, ...costRow(a.client_id, { ...a, dst: a.destination }, a.client_id === UNK ? a.price || 0 : a.price), ...(a.client_id === UNK ? { rate_kirim: a.rk || null, forward_fee: a.fw || null } : {}), insurance_cost: a.insf || 0 })))
      if (r.error) throw r.error
      r = await S.sb.from('shipment_events').insert(part.map((a) => ({ awb: a.awb, status: a.status, note: a.last })))
      if (r.error) throw r.error
    }
    for (const u of upd) {
      if (Object.keys(u.patch).length) { const r = await S.sb.from('shipments').update({ ...u.patch, updated_at: new Date().toISOString() }).eq('awb', u.awb); if (r.error) throw r.error }
      const cp = { ...(u.crow || {}), ...(u.cins != null ? { insurance_cost: u.cins } : {}) }
      if (Object.keys(cp).length) { const c = await S.sb.from('shipment_costs').update(cp).eq('awb', u.awb); if (c.error) throw c.error }
    }
    for (const part of chunk(upd.filter((u) => u.stCh), 500)) {
      const r = await S.sb.from('shipment_events').insert(part.map((u) => ({ awb: u.awb, status: u.to, note: u.last })))
      if (r.error) throw r.error
    }
    await S.sb.from('vendor_reports').insert(paths.map((p, i) => ({ vendor: VEND[p.kind], file_path: p.path, uploaded_by: S.me.id, rows_new: i ? 0 : add.length, rows_updated: i ? 0 : upd.length, rows_failed: 0 })))
    await logEv('import.vendor_report', paths.map((p) => p.path).join(', ').slice(0, 300), { file: paths.length, resi_baru: add.length, resi_diperbarui: upd.length })
  } catch (err) {
    $('#vs-err').textContent = 'Sebagian gagal disimpan: ' + err.message + '. Upload ulang file yang sama aman; resi yang sudah masuk akan dilewati.'
    btn.disabled = false; btn.textContent = 'Simpan ke database'
    return
  }
  const viaEmail = !!INBOX, skipN = (VRX?.add || []).filter((a) => !a.client_id).length
  await inboxDone(add.length, upd.length)
  await M.reload()
  go('vd')
  tst(`${viaEmail ? 'Laporan email diimpor otomatis. ' : ''}Tersimpan: ${add.length} resi baru, ${upd.length} resi diperbarui.${viaEmail && skipN ? ` ${skipN} resi belum dikenali kliennya, lihat riwayat di Laporan Vendor.` : ''}`)
}

// ---------- Master Klien ------------------------------------------------------------------
const VR = [['Semua vendor', 'Dasar tarif per klien', 'Diatur di Master Klien kolom W (dasar tarif) dan X sampai Z (markup per vendor: X Lion Parcel, Y ID Express, Z Sicepat): (a) harga PKS / setelah diskon + markup, atau (b) harga publish rate (website). ID Express HKM Grup dan Lintas: Reguler 15%, iDtruck 10%.'], ['Semua vendor', 'Cashback per klien', 'Master Klien kolom U dan V. TITIPAN = diteruskan ke klien, bukan keuntungan. POTONG angka (mis. 5% Jannah, 40% Famed/Damn Inc/Mido) = dikeluarkan dari keuntungan. POTONG "x% dari Harga Jual" = total ditagih harga saya / (1 - x%), selisih = titipan. TIDAK ADA = tanpa cashback. Untuk SEMUA klien, asuransi (dan packing kayu) tidak pernah dihitung dalam cashback/titipan: cashback hanya dari rate.'], ['Semua vendor', 'Service charge 1,1%', 'Toggle per klien (Master Klien kolom Q).'], ['Semua vendor', 'Keuntungan sebenarnya', 'Harga saya - biaya vendor - cashback dari keuntungan. Titipan tidak dihitung karena hanya diteruskan.'], ['Semua vendor', 'Format tanggal dan kode klien', 'Tanggal dd/mm/yyyy tanpa jam dan tanpa +0000. Kode klien KT100101 sampai KT100114 mengikuti Master Klien.'], ['Lion Parcel', 'Biaya vendor (PKS)', 'Rate kirim + forward (kolom rate + FWD laporan Desember; Publish Rate + Forward Rate laporan November).'], ['Lion Parcel', 'Harga website (publish rate)', 'Tarif All Indonesia 1 Oktober 2026 menurut produk, kota asal-tujuan dan berat kena biaya, ditambah forward yang sama.'], ['Lion Parcel', 'Tanggal kirim', 'Tanggal Booking.'], ['Lion Parcel', 'Status', 'BKD dan KONDISPATCH = Di gudang asal. STI, transit, cargo, trucking = Dalam perjalanan. STI-DEST = Di hub tujuan. DEL, DEX, HND = Kurir mengantar. POD = Delivered.'], ['Lion Parcel', 'Aturan khusus HKM Grup (HKM, EPJ, KSP)', 'Harga saya = [rate kirim PKS x 1,1 dibulatkan ke atas Rp100] + [forward PKS x 1,1 dibulatkan ke atas Rp100]. Titipan cashback 20% = [20% x komponen rate kirim, dibulatkan Rp100] + [20% x komponen forward, dibulatkan Rp100]. Total ditagih = harga saya + titipan. Berlaku hanya untuk Lion Parcel; vendor lain mengikuti aturan klien di Master Klien.'], ['Lion Parcel', 'Rumus Lion per klien (pilihan klik)', 'Dipilih di Master Klien → Ubah aturan harga klien → Rumus Lion Parcel. Total rate + forward (mis. Lintas Tata Samudra 10%): harga = (rate kirim + forward PKS) x (1 + markup), dibulatkan ke atas Rp100. Vendor lain klien tersebut tetap markup % biasa.'], ['ID Express', 'Biaya vendor (PKS)', 'Biaya Pengiriman Standar setelah diskon, ditambah biaya penanganan dan biaya lainnya. Asuransi dicatat terpisah.'], ['ID Express', 'Diskon PKS', 'iDtruck 15%, Reguler 30%.'], ['ID Express', 'Aturan khusus Jannah Firdaus', 'Harga = publish rate / website (Biaya Pengiriman Standar) + asuransi persis seperti di file ID Express (kolom Asuransi, baris terpisah di invoice). Cashback 5% dihitung dari keuntungan rate saja, asuransi tidak ikut dihitung.'], ['Semua vendor', 'Asuransi', 'Biaya asuransi vendor: Lion Parcel 0,27%, ID Express 0,2%, Sicepat 0,25% dari nilai barang (diambil dari file vendor). Dijual ke klien 0,3% dari nilai barang untuk semua vendor, kecuali Jannah Firdaus = asuransi asli vendor. Selisihnya keuntungan. Ditagih sebagai baris Asuransi terpisah di invoice dan tidak pernah dihitung dalam cashback/titipan.'], ['Semua vendor', 'e-Meterai', 'Invoice ≥ Rp5.000.000: klien membayar Rp10.000 (baris BIAYA E-METERAI), biaya sebenarnya Rp12.000.'], ['ID Express', 'Tanggal kirim', 'Tanggal Order Dibuat = tanggal resi dibuat = tanggal pickup.'], ['ID Express', 'Bukti POD', 'Link glink di kolom Bukti Pengiriman tampil sebagai "Lihat POD". Resi yang punya bukti berstatus Delivered. Tidak ada forward.'], ['Sicepat', 'Tarif publish (website)', 'Ratecard Sicepat "Special Rate Reg, BEST & Gokil publish rate": Reguler dan Best = harga per kg per rute kota asal ke kota tujuan (minimal 1 kg). Gokil (kargo) = harga kg pertama + kg berikutnya per kecamatan tujuan, minimal 10 kg.'], ['Sicepat', 'Diskon PKS', 'Reguler 35%, Best 20%, Gokil (kargo) 15% dari publish rate. Harga PKS = publish rate x (1 - diskon).'], ['Sicepat', 'Markup klien', 'Master Klien kolom Z: Reguler 15%, Kargo (Gokil) 10%, Best 10% (HKM Grup dan Lintas). Klien dasar publish memakai harga publish rate.'], ['Sicepat', 'Laporan pengiriman', 'File Report Shipment Sicepat (kolom NO_RESI, TOTAL_BIAYA, TOTAL_PRICE, KODE, STATUS_AKHIR). Biaya vendor = TOTAL_PRICE (setelah diskon PKS). Harga klien publish = TOTAL_BIAYA. Klien dibaca dari kolom RESELLER (mis. PT ENERSINDO PRIMAJAYA); akun TRILION AMANAH sendiri dipilih kliennya per baris (kuning). No Referensi = NO_KONFIRMASI. Penerima = PENERIMA (file tidak memuat alamat).'], ['Indah Cargo', 'Layanan & tarif publish', 'Cargo Darat dan Cargo Laut dari cabang Indah Tangerang (quotation Desember 2026), per kg dengan minimal berat per tujuan (kolom Varian, umumnya 10 kg). Berat volume ÷5.000 (pilihan Bos), toleransi 0,3 kg. Packing kayu wajib di atas 30 kg: (P+L+T)/3 × Rp3.500. Tampil di Cek Ongkir untuk asal Jabodetabek.'], ['Indah Cargo', 'Biaya vendor & harga klien', 'Biaya vendor = After Discount (Darat 85%, Laut 95% dari publish). Semua klien memakai harga publish sampai ada rumus harga Indah per klien. Keuntungan = publish − after diskon − titipan − cashback dipotong (− pajak 1,1% bila dicentang). Asuransi vendor 0,2%. Laporan vendor Indah belum ada (menunggu contoh file).'], ['Sicepat', 'Status', 'OUT_FIRSTMILE, IN_HUB, OUT_HUB, OUT_LINEHAUL = Dalam perjalanan. IN_BRANCH = Di hub tujuan. ANT = Kurir mengantar. DLV = Delivered. RTS = Paket dikembalikan. Status tidak pernah mundur.']]
const vrules = () => `<div class="c" style="margin-bottom:14px"><h3>Aturan umum setiap vendor</h3><div class="tw"><table><tr><th>Vendor</th><th>Aturan</th><th>Isi</th></tr>${VR.map((a) => `<tr><td><b>${a[0]}</b></td><td>${a[1]}</td><td style="white-space:normal;min-width:420px">${a[2]}</td></tr>`).join('')}</table></div></div>`
// Pemilik = akun master pertama (sama dengan aturan di database dan fungsi invite-user).
const owner = () => M.profiles.filter((p) => p.role === 'master').sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)))[0]
export const isOwner = () => owner()?.id === S.me?.id
const gname = (id) => M.groups.find((g) => g.id === id)?.name ?? id
const accOf = (cid) => M.profiles.filter((p) => p.client_id === cid)
// Tambah klien baru (user 2026-12-12). Aturan harga hanya memakai jenis yang sudah ada; bisa disalin dari klien lain.
const nextCode = () => { const n = S.CL.map((c) => /^KT(\d+)$/.exec(c.id)?.[1]).filter(Boolean).map(Number); return 'KT' + (n.length ? Math.max(...n) + 1 : 100101) }
const uniq = (k) => [...new Set(Object.values(M.pricing).map((p) => p[k]).filter(Boolean))]
const newClientCard = () => `<details class="c" style="margin-top:14px" id="nc-box"><summary style="cursor:pointer;font-weight:700">+ Tambah klien baru</summary>
  <p style="color:var(--mu)">Kolom bertanda * wajib. Setelah disimpan, klien langsung muncul di semua tab; akun login dibuat lewat "Buat akun dengan password" di bawah. Tarif Cek Ongkir klien baru dihitung otomatis.</p>
  <div class="g k2">
  <label class="mu">Kode klien *<br><input id="nc-id" value="${e(nextCode())}" style="width:100%"></label>
  <label class="mu">Nama klien *<br><input id="nc-name" placeholder="mis. PT Contoh Sejahtera" style="width:100%"></label>
  <label class="mu">Grup<br><select id="nc-grp" style="width:100%"><option value="">– tanpa grup –</option>${M.groups.map((g) => `<option value="${e(g.id)}">${e(g.id)} · ${e(g.name)}</option>`).join('')}</select></label>
  <label class="mu">Status<br><select id="nc-st" style="width:100%"><option>AKTIF</option><option>SLEEP</option></select></label>
  <label class="mu">Siklus tagihan (cut off)<br><select id="nc-cut" style="width:100%"><option>BULANAN</option><option>PROJECT</option></select></label>
  <label class="mu">Termin<br><select id="nc-top" style="width:100%">${[7, 14, 30].map((t) => `<option value="${t}"${t === 14 ? ' selected' : ''}>${t} hari</option>`).join('')}</select></label>
  <label class="mu">PIC (untuk invoice)<br><input id="nc-pic" placeholder="mis. Bp. Stephen" style="width:100%"></label>
  <label class="mu"><br><input type="checkbox" id="nc-npwp"> Punya NPWP</label>
  <label class="mu" style="grid-column:1/-1">Alamat tagihan<br><textarea id="nc-addr" rows="2" style="width:100%"></textarea></label>
  <label class="mu" style="grid-column:1/-1">Alias shipper di laporan vendor (pisahkan dengan koma, mis. CONTOH, PT CONTOH SEJAHTERA)<br><input id="nc-al" style="width:100%"></label>
  </div>
  <h4 style="margin:12px 0 6px">Aturan harga</h4>
  <div class="g k2">
  <label class="mu">Salin aturan dari klien<br><select id="nc-copy" style="width:100%"><option value="">– isi sendiri –</option>${S.CL.filter((c) => M.pricing[c.id]).map((c) => `<option value="${e(c.id)}">${e(c.id)} · ${e(c.nama)}</option>`).join('')}</select></label>
  <label class="mu">Dasar harga *<br><select id="nc-pb" style="width:100%">${uniq('price_basis').map((v) => `<option>${e(v)}</option>`).join('')}</select></label>
  <div id="nc-mkw">${mkCtl('', 'nc-mk')}</div>
  <label class="mu">Jenis cashback<br><select id="nc-ct" style="width:100%">${['TIDAK ADA', 'TITIPAN', 'POTONG'].map((v) => `<option>${v}</option>`).join('')}</select></label>
  <label class="mu">Nilai cashback<br><input id="nc-cv" list="nc-cvl" placeholder="mis. 20% dari Harga Jual / 5% dari keuntungan / NOMINAL" style="width:100%"><datalist id="nc-cvl">${uniq('cashback_value').map((v) => `<option value="${e(v)}">`).join('')}</datalist></label>
  <label class="mu"><br><input type="checkbox" id="nc-sc"> Service charge 1,1%</label>
  </div>
  <p class="err" id="nc-err"></p><p><button class="btn" id="nc-go">Simpan klien baru</button></p></details>`
// Ubah aturan harga klien yang sudah ada (user 2026-12-12). Contoh harga dihitung dengan rumus yang sama (priceFor).
// Kontrol markup: angka % + pilihan rumus Lion; teks markup_note disusun otomatis di input tersembunyi.
const mkCtl = (note, id = '') => { const n = note || '', pc = pctOf(n); return `<span data-mkc><input type="hidden" data-rf="markup_note"${id ? ` id="${id}"` : ''} value="${e(n)}" data-orig="${e(n)}"><label class="mu" style="white-space:nowrap">Markup <input type="number" data-mkp min="0" max="99" step="0.5" value="${pc ? Math.round(pc * 1000) / 10 : ''}" placeholder="–" style="width:70px"> %</label><br><label class="mu">Rumus Lion Parcel<br><select data-lm style="max-width:260px">${LION_MODES.map(([k, t]) => `<option value="${k}"${k === lionMode(n) ? ' selected' : ''}>${t}</option>`).join('')}</select></label><br><small class="mu" data-mkt>${e(n || '–')}</small></span>` }
const mkSync = (w) => { const h = w.querySelector('[data-rf="markup_note"]'), pc = w.querySelector('[data-mkp]').value.trim(); h.value = pc === '' ? h.dataset.orig : mkNote(Number(pc), w.querySelector('[data-lm]').value); w.querySelector('[data-mkt]').textContent = h.value || '–' }
const mkSet = (w, note) => { const h = w.querySelector('[data-rf="markup_note"]'), pc = pctOf(note); h.value = h.dataset.orig = note || ''; w.querySelector('[data-mkp]').value = pc ? Math.round(pc * 1000) / 10 : ''; w.querySelector('[data-lm]').value = lionMode(note); w.querySelector('[data-mkt]').textContent = note || '–' }
const rulePrev = (cl, p) => {
  if (/publish/i.test(p.price_basis || '')) return 'Mengikuti tarif publish (website)'
  const lm = lionMode(p.markup_note), L = priceFor(cl, { vendor: 'Lion Parcel', svc: 'REGPACK', rk: 12000, fw: 25050, vc: lm === 'total' ? 37050 : 37000 }, p), Sc = priceFor(cl, { vendor: 'Sicepat', svc: 'REG', vc: 10000 }, p)
  const lr = /forward terpisah/i.test(p.markup_note || '') ? `Lion rate 12.000 + forward 25.000 → <b>${rp(L.price || 0)}</b> (rate+forward kita ${rp(L.ours || 0)}, titipan ${rp(L.titipan || 0)})` : lm === 'total' ? `Lion rate 12.000 + forward 25.050 = 37.050 → <b>${L.price ? rp(L.price) : '–'}</b>` : `Lion biaya 37.000 → <b>${L.price ? rp(L.price) : '–'}</b>`
  return `${lr}<br>Sicepat biaya 10.000 → <b>${Sc.price ? rp(Sc.price) : '–'}</b>${Sc.titipan ? ` (titipan ${rp(Sc.titipan)})` : ''}`
}
const ruleCard = () => `<details class="c" style="margin-top:14px" id="rl-box"><summary style="cursor:pointer;font-weight:700">Ubah aturan harga klien</summary>
  <p style="color:var(--mu)">Perubahan berlaku untuk harga resi yang diimpor setelahnya dan tarif Cek Ongkir; resi dan invoice lama tidak berubah. Markup "x% dari harga jual" pada aturan Lion rate/forward terpisah: harga = ceil100(biaya ÷ (1−x%)); titipan "y% dari Harga Jual": rate ÷ (1−y%), forward ceil100(÷ (1−y%)). Rumus Lion "Total rate + forward": harga = ceil100((rate + forward) × (1+markup%)). ID Express dan Sicepat tetap memakai markup % biasa. Isi angka markup dan klik rumus Lion; teks aturan disusun otomatis. Kolom Contoh dihitung ulang saat diketik.</p>
  <datalist id="rl-cvl">${uniq('cashback_value').map((v) => `<option value="${e(v)}">`).join('')}</datalist>
  <div class="tw"><table><tr><th>Kode</th><th>Klien</th><th>Dasar harga</th><th>Markup</th><th>Jenis cashback</th><th>Nilai cashback</th><th>Contoh</th><th></th></tr>${S.CL.filter((c) => M.pricing[c.id]).map((c) => { const p = M.pricing[c.id]; return `<tr data-rl="${e(c.id)}"><td>${e(c.id)}</td><td><b>${e(c.nama)}</b>${c.grp ? `<br><small class="mu">${e(c.grp)}</small>` : ''}</td>
  <td><select data-rf="price_basis">${[...new Set(uniq('price_basis').concat(p.price_basis || []))].map((v) => `<option${v === p.price_basis ? ' selected' : ''}>${e(v)}</option>`).join('')}</select></td>
  <td style="min-width:230px">${mkCtl(p.markup_note)}</td>
  <td><select data-rf="cashback_type">${['TIDAK ADA', 'TITIPAN', 'POTONG'].map((v) => `<option${v === (p.cashback_type || 'TIDAK ADA') ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
  <td><input data-rf="cashback_value" list="rl-cvl" value="${e(p.cashback_value || '')}" style="width:170px"></td>
  <td data-rprev style="white-space:normal;min-width:260px"><small>${rulePrev(c.id, p)}</small></td>
  <td>${c.grp ? `<label class="mu" style="white-space:nowrap"><input type="checkbox" data-rgrp> Semua klien ${e(c.grp)}</label><br>` : ''}<button class="btn s" data-rlsave="${e(c.id)}">Simpan</button></td></tr>` }).join('')}</table></div>
  <h4 style="margin:14px 0 6px">Hitung ulang harga resi dengan aturan saat ini</h4>
  <p style="color:var(--mu);margin-top:0">Untuk resi yang sudah diunggah sebelum aturan diubah. Resi yang sudah masuk invoice terbit TIDAK diubah (ditampilkan di pratinjau). Semua perubahan tercatat di Audit Log.</p>
  <div class="tools"><select id="rp-cl"><option value="">– pilih –</option>${M.groups.map((g) => `<option value="g:${e(g.id)}">Grup ${e(g.id)} · ${e(g.name)}</option>`).join('')}${S.CL.map((c) => `<option value="${e(c.id)}">${e(c.id)} · ${e(c.nama)}</option>`).join('')}</select><select id="rp-v"><option>Lion Parcel</option><option>ID Express</option><option>Sicepat</option></select><label class="mu">Resi sejak <input type="date" id="rp-d" value="${today().slice(0, 8)}01"></label><button class="btn s" id="rp-go">Pratinjau</button></div><div id="rp-r"></div></details>`
V.mk = () => `<div class="note">Area internal TANLOGSID: seluruh klien dan laporan dapat dibaca di sini. Kunci klien = KODE KLIEN; laporan vendor dipetakan lewat alias shipper. Saklar Service charge 1,1% tersimpan di database dan berlaku untuk tagihan dan invoice yang diterbitkan setelahnya; invoice yang sudah terbit tidak berubah. Grup klien = PIC dan No HP sama.</div>${isOwner() ? '<div class="note" style="margin-bottom:14px">Angka keuntungan resmi ada di tab 🔒 Keuntungan Bersih (dan 🔒 Laba di Dashboard Finance). Kartu keuntungan lama di sini sudah dihapus supaya tidak ada dua angka yang berbeda.</div>' : ''}${vrules()}<div class="c" style="margin-bottom:14px"><h3>Aturan harga dan keuntungan (toggle)</h3><p style="margin-top:0;color:var(--mu)">Keuntungan sebenarnya = harga saya − biaya vendor − cashback dari keuntungan. Titipan cashback ditagihkan ke klien tetapi diteruskan, jadi tidak dihitung sebagai keuntungan. Centang Ambil markup / Ambil cashback per klien untuk simulasi di layar ini; harga di database dan di portal klien tidak berubah.</p><label>Dasar % margin: <select data-mb><option${MB === 'HARGA KLIEN' ? ' selected' : ''}>HARGA KLIEN</option><option${MB === 'BIAYA VENDOR' ? ' selected' : ''}>BIAYA VENDOR</option></select></label></div>
<div class="c"><h3>Master Klien (${S.CL.length})</h3><div class="tw"><table><tr><th>Kode</th><th>Klien</th><th>Akun login (email)</th><th>Grup (login grup)</th><th>Status</th><th>Cut off</th><th>TOP</th><th>NPWP</th><th>Aturan harga</th><th>Kiriman</th><th>Biaya vendor</th><th>Total ditagih</th><th>Titipan</th><th>Cashback (pengurang)</th><th>Keuntungan sebenarnya</th><th>Service charge 1,1%</th><th>Ambil markup</th><th>Ambil cashback</th></tr>${S.CL.map((c) => {
  const x = S.ALL.filter((d) => d.cl === c.id), p = M.pricing[c.id] || {}, g = TG[c.id] || { M: 1, K: 1 }, acc = accOf(c.id)
  const a = x.reduce((s, d) => s + d.vc, 0), b = x.reduce((s, d) => s + d.cost, 0), t = x.reduce((s, d) => s + d.tt, 0), f = x.reduce((s, d) => s + d.pf, 0), kk = x.reduce((s, d) => s + d.ko, 0), o = b - t, base = MB === 'HARGA KLIEN' ? o : a
  return `<tr><td>${e(c.id)}</td><td><b>${e(c.nama)}</b></td><td>${acc.map((p_) => `${e(p_.email || '–')}${p_.active ? '' : ' <span class="b er">nonaktif</span>'}`).join('<br>') || '<span style="color:var(--mu)">Belum diundang</span>'}</td><td>${c.grp ? e(c.grp) + ' · ' + e(gname(c.grp)) : '-'}</td><td><span class="b ${c.status === 'AKTIF' ? 'ok' : 'wa'}">${c.status === 'SLEEP' ? 'SLEEP (tanpa kiriman)' : e(c.status === 'AKTIF' ? 'Aktif' : c.status)}</span></td><td>${e(c.cut)}</td><td>${c.top} hari kalender</td><td>${c.npwp ? 'YA' : 'TIDAK'}</td><td><small>${e(p.price_basis || '')}<br>Markup: ${e(p.markup_note || '–')}<br>Cashback: ${e(p.cashback_type || '')}${p.cashback_value ? ' ' + e(p.cashback_value) : ''}</small></td><td>${x.length || '–'}</td>${x.length ? `<td>${rp(a)}</td><td>${rp(b)}</td><td>${rp(t)}</td><td>${kk ? '−' + rp(kk) : '–'}</td><td><b>${rp(f)}</b> (${(base ? (f / base) * 100 : 0).toFixed(1)}%)</td>` : '<td>–</td><td>–</td><td>–</td><td>–</td><td>–</td>'}<td><label><input type="checkbox" data-sc="${e(c.id)}"${S.SC[c.id] ? ' checked' : ''}> ${S.SC[c.id] ? 'Dikenakan' : 'Tidak dikenakan'}</label></td><td><input type="checkbox" data-tm="${e(c.id)}"${g.M ? ' checked' : ''}></td><td><input type="checkbox" data-tk="${e(c.id)}"${g.K ? ' checked' : ''}></td></tr>`
}).join('')}</table></div></div>
${newClientCard()}${ruleCard()}<div class="c" style="margin-top:14px"><h3>Data tagihan klien (BILL TO), termin, dan alias shipper</h3><p style="margin-top:0;color:var(--mu)">Dipakai di cetakan invoice. Alias shipper = nama pengirim/inisial di laporan vendor yang otomatis dicocokkan ke klien ini saat impor. CORP. CODE = kode klien di Master Klien. Termin menjadi default saat membuat draft invoice (bisa diubah per invoice). HKM Group dicetak tanpa kolom QTY.</p><div class="tw"><table><tr><th>Kode</th><th>Klien</th><th>PIC (mis. Bp. Stephen)</th><th>Email PIC (rapor bulanan, pisahkan koma)</th><th>Alamat</th><th>Termin</th><th>Alias shipper (pisahkan koma)</th><th>Format</th><th></th></tr>${S.CL.map((c) => `<tr data-bill="${e(c.id)}"><td>${e(c.id)}</td><td><b>${e(c.nama)}</b></td><td><input data-bf="pic_name" value="${e(c.pic || '')}" style="width:150px"></td><td><input data-bf="pic_email" type="text" value="${e(c.pe || '')}" placeholder="pic@klien.com" style="width:200px"></td><td><textarea data-bf="address" rows="2" style="min-width:260px;min-height:0">${e(c.addr || '')}</textarea></td><td><select data-bf="payment_terms_days">${[7, 14, 30].map((t) => `<option value="${t}"${t === c.top ? ' selected' : ''}>${t} hari</option>`).join('')}</select></td><td><textarea data-bf="aliases" rows="2" style="min-width:220px;min-height:0">${e(Object.keys(M.aliases).filter((k) => M.aliases[k] === c.id).sort().join(', '))}</textarea></td><td>${noQty(c.id) ? 'Tanpa QTY' : 'Dengan QTY'}</td><td><button class="btn s" data-billsave="${e(c.id)}">Simpan</button></td></tr>`).join('')}</table></div></div>
<div class="c" style="margin-top:14px"><h3>Akun admin tim, klien, dan grup</h3><p style="margin-top:0;color:var(--mu)">Pilih "Buat akun dengan password" untuk membuat akun langsung, lalu berikan email dan password ke PIC klien lewat jalur pribadi (WhatsApp/telepon), jangan di grup. Klien bisa mengganti password sendiri setelah masuk (tombol Ganti password di pojok kanan atas). "Kirim undangan email" baru berfungsi setelah SMTP dipasang.</p>
<form id="inv-f" class="tools"><select id="inv-mode"><option value="create">Buat akun dengan password</option><option value="invite">Kirim undangan email</option></select><input id="inv-email" type="email" placeholder="Email PIC" required autocomplete="off"><select id="inv-role"><option value="client">Akun klien</option><option value="group">Akun grup</option>${isOwner() ? '<option value="staff">Staf tim (operasional, tanpa angka keuntungan)</option><option value="master">Admin tim (akses penuh)</option>' : ''}</select><select id="inv-target"></select><input id="inv-name" placeholder="Nama tampilan (opsional)"><input id="inv-pass" type="text" placeholder="Password (min 10 karakter)" minlength="10" autocomplete="off" style="font-family:monospace"><button type="button" class="btn s" id="inv-gen">Buat acak</button><button class="btn" id="inv-go">Buat akun</button></form><p class="err" id="inv-err"></p>
<div class="tw"><table><tr><th>Email</th><th>Nama</th><th>Peran</th><th>Cakupan</th><th>Status</th><th></th></tr>${M.profiles.map((p) => `<tr><td><b>${e(p.email || '–')}</b></td><td>${e(p.display_name || '–')}</td><td>${p.role === 'master' ? (p.id === owner()?.id ? 'Pemilik' : p.staff ? 'Staf tim' : 'Admin tim') : p.role === 'group' ? 'Grup' : 'Klien'}</td><td>${p.role === 'master' ? (p.staff ? 'Semua klien, operasional saja (tanpa biaya vendor, margin, titipan/cashback, Laporan Vendor, Master Klien, Audit Log, Keuntungan Bersih, Finance, CRM)' : 'Semua klien, margin, dan biaya vendor') : p.client_id ? e(cn(p.client_id)) : e(gname(p.group_id)) + ' (' + S.CL.filter((c) => c.grp === p.group_id).map((c) => e(c.nama.replace(/^(PT|CV)\.? /, ''))).join(', ') + ')'}</td><td>${p.active ? '<span class="b ok">Aktif</span>' : '<span class="b er">Nonaktif</span>'}</td><td>${p.id === S.me.id ? '<span style="color:var(--mu)">Akun Anda' + (isOwner() ? ' (pemilik)' : '') + '</span>' : p.role === 'master' && !isOwner() ? '' : `<button class="btn s" data-act="${e(p.id)}">${p.active ? 'Nonaktifkan' : 'Aktifkan'}</button> <button class="btn s" data-pw="${e(p.id)}">Ganti password</button> <button class="btn s" data-em="${e(p.id)}">Ganti email</button>${p.role === 'master' && isOwner() ? ` <button class="btn s" data-stf="${e(p.id)}">${p.staff ? 'Jadikan admin penuh' : 'Jadikan staf'}</button>` : ''}`}</td></tr>`).join('')}</table></div></div>`
I.mk = () => {
  const fill = () => {
    const g = $('#inv-role').value === 'group', adm = ['master', 'staff'].includes($('#inv-role').value)
    $('#inv-target').hidden = adm
    if (adm) { $('#inv-mode').value = 'create'; mode() }
    $('#inv-target').innerHTML = (g ? M.groups.map((x) => [x.id, x.name]) : S.CL.map((x) => [x.id, `${x.id} · ${x.nama}`])).map(([v, n]) => `<option value="${e(v)}">${e(n)}</option>`).join('')
  }
  $('#inv-role').onchange = fill
  function mode() { const c = $('#inv-mode').value === 'create'; $('#inv-pass').hidden = $('#inv-gen').hidden = !c; $('#inv-pass').required = c; $('#inv-go').textContent = c ? 'Buat akun' : 'Kirim undangan'; if (!c && ['master', 'staff'].includes($('#inv-role').value)) { $('#inv-role').value = 'client'; fill() } }
  $('#inv-mode').onchange = mode
  fill()
  mode()
  $('#inv-gen').onclick = () => { $('#inv-pass').value = genPw() }
  $('#inv-f').onsubmit = async (ev) => {
    ev.preventDefault()
    $('#inv-err').textContent = ''
    const role = $('#inv-role').value, btn = $('#inv-go'), action = $('#inv-mode').value, password = $('#inv-pass').value
    if (action === 'create' && password.length < 10) return ($('#inv-err').textContent = 'Password minimal 10 karakter.')
    const body = { action, email: $('#inv-email').value.trim(), role, display_name: $('#inv-name').value.trim(), ...(role === 'master' || role === 'staff' ? {} : { [role === 'group' ? 'group_id' : 'client_id']: $('#inv-target').value }), ...(action === 'create' ? { password } : {}) }
    btn.disabled = true
    const { data, error } = await S.sb.functions.invoke('invite-user', { body })
    btn.disabled = false
    if (error || !data?.ok) {
      let msg = data?.error
      if (!msg && error?.context?.json) { try { msg = (await error.context.json()).error } catch { /* abaikan */ } }
      return ($('#inv-err').textContent = msg || 'Gagal. Pastikan fungsi invite-user versi terbaru sudah dipasang (Deploy ulang).')
    }
    await M.reload()
    go('mk')
    if (action === 'create') showCreds(body.email, password, 'Akun dibuat', role === 'master' || role === 'staff')
    else tst(`Undangan terkirim ke ${body.email}.`)
  }
  const rlRead = (tr) => { const f = (k) => tr.querySelector(`[data-rf="${k}"]`).value.trim(), ct = f('cashback_type'); return { price_basis: f('price_basis'), markup_note: f('markup_note') || null, cashback_type: ct, cashback_value: ct === 'TIDAK ADA' ? null : f('cashback_value') || null } }
  const rlPrev = (tr) => { const id = tr.dataset.rl; tr.querySelector('[data-rprev]').innerHTML = `<small>${rulePrev(id, { ...M.pricing[id], ...rlRead(tr) })}</small>` }
  if ($('#rl-box')) { $('#rl-box').oninput = $('#rl-box').onchange = (ev) => { const w = ev.target.closest('[data-mkc]'), tr = ev.target.closest('[data-rl]'); if (w) mkSync(w); if (tr) rlPrev(tr) } }
  let RP = null
  if ($('#rp-go')) $('#rp-go').onclick = async () => {
    const v = $('#rp-cl').value, ven = $('#rp-v').value, from = $('#rp-d').value
    if (!v) return tst('Pilih klien atau grup')
    const ids = v.startsWith('g:') ? S.CL.filter((c) => c.grp === v.slice(2)).map((c) => c.id) : [v]
    const L = S.ALL.filter((d) => ids.includes(d.cl) && d.vendor === ven && (!from || d.ymd >= from))
    $('#rp-r').innerHTML = '<p class="mu">Memeriksa invoice…</p>'
    const inv = {}
    for (const part of chunk(L.map((d) => d.awb), 200)) { const { data, error } = await S.sb.from('invoice_lines').select('awb, invoices(invoice_no,status)').in('awb', part); if (error) return ($('#rp-r').innerHTML = `<p class="err">${e(error.message)}</p>`); for (const l of data || []) { const x = Array.isArray(l.invoices) ? l.invoices[0] : l.invoices; if (x && !['Dibatalkan', 'Direvisi'].includes(x.status)) (inv[l.awb] = inv[l.awb] || []).push(x) } }
    const ch = [], lock = [], same = [], man = [], drafts = new Set()
    for (const d of L) {
      const xd = { vc: d.vc, rk: d.rk, fw: d.fw, dst: d.dst, w: d.w, vendor: d.vendor, svc: d.svc, awb: d.awb, ...idxParts(d) }, q = priceFor(d.cl, xd)
      const pub = (inv[d.awb] || []).filter((x) => x.status !== 'Draft'); (inv[d.awb] || []).filter((x) => x.status === 'Draft').forEach((x) => drafts.add(x.invoice_no))
      if (!q.price) { man.push(d); continue }
      if (q.price === d.cp) { same.push(d); continue }
      if (pub.length) { lock.push({ d, q, inv: pub.map((x) => x.invoice_no) }); continue }
      ch.push({ d, xd, q })
    }
    RP = ch
    const sum = ch.reduce((a, x) => a + x.q.price - x.d.cp, 0)
    $('#rp-r').innerHTML = `<p><b>${L.length}</b> resi ${e(ven)} · akan diubah <b>${ch.length}</b> (selisih total ${sum >= 0 ? '+' : ''}${rp(sum)}) · sudah sesuai ${same.length} · terkunci invoice terbit ${lock.length} · tidak bisa dihitung otomatis ${man.length}</p>
    ${lock.length ? `<div class="note" style="background:var(--erb);color:var(--er)">Tidak diubah karena sudah di invoice terbit: ${[...new Set(lock.flatMap((x) => x.inv))].map(e).join(', ')} (${lock.length} resi). Perlu revisi invoice bila harganya mau diganti.</div>` : ''}
    ${drafts.size ? `<div class="note">Resi ini juga ada di draft ${[...drafts].map(e).join(', ')}. Setelah disimpan, buat ulang draft tersebut supaya memakai harga baru.</div>` : ''}
    ${ch.length ? `<div class="tw" style="max-height:320px;overflow:auto"><table><tr><th>Resi</th><th>Klien</th><th>Tanggal</th><th>Layanan</th><th>Tujuan</th><th>Harga lama</th><th>Harga baru</th><th>Selisih</th></tr>${ch.slice(0, 500).map((x) => `<tr><td>${e(x.d.awb)}</td><td>${e(x.d.cl)}</td><td>${fd(x.d.date)}</td><td>${e(x.d.svc)}</td><td>${e(x.d.dst)}</td><td>${rp(x.d.cp)}</td><td><b>${rp(x.q.price)}</b></td><td>${rp(x.q.price - x.d.cp)}</td></tr>`).join('')}</table></div><p><button class="btn" id="rp-save">Simpan harga baru untuk ${ch.length} resi</button></p>` : ''}`
    if ($('#rp-save')) $('#rp-save').onclick = async () => {
      const b = $('#rp-save'); b.disabled = true; b.textContent = 'Menyimpan…'
      let n = 0
      try {
        for (const x of RP) {
          let r = await S.sb.from('shipments').update({ client_price: x.q.price, updated_at: new Date().toISOString() }).eq('awb', x.d.awb); if (r.error) throw r.error
          if (x.d.vc != null) { r = await S.sb.from('shipment_costs').update(costRow(x.d.cl, x.xd, x.q.price)).eq('awb', x.d.awb); if (r.error) throw r.error }
          n++
        }
        await logEv('pricing.reprice', v, { vendor: ven, sejak: from, resi: n, selisih: sum })
        tst(`${n} resi dihitung ulang`)
      } catch (er) { tst(`Berhenti setelah ${n} resi: ${er.message}`) }
      await M.reload(); go('mk')
    }
  }
  if ($('#nc-copy')) $('#nc-copy').onchange = (ev) => { const p = M.pricing[ev.target.value]; if (!p) return; $('#nc-pb').value = p.price_basis || ''; mkSet($('#nc-mkw'), p.markup_note || ''); $('#nc-ct').value = p.cashback_type || 'TIDAK ADA'; $('#nc-cv').value = p.cashback_value || ''; $('#nc-sc').checked = !!p.service_charge }
  if ($('#nc-mkw')) $('#nc-mkw').oninput = $('#nc-mkw').onchange = () => mkSync($('#nc-mkw'))
  if ($('#nc-go')) $('#nc-go').onclick = async () => {
    const v = (k) => $('#nc-' + k).value.trim(), id = v('id').toUpperCase(), name = v('name'), err = (m) => ($('#nc-err').textContent = m)
    err('')
    if (!/^[A-Z0-9]{3,20}$/.test(id)) return err('Kode klien hanya huruf/angka, 3–20 karakter (mis. ' + nextCode() + ').')
    if (/^KTDEMO/.test(id)) return err('Awalan KTDEMO khusus akun demo.')
    if (S.CL.some((c) => c.id === id) || M.pricing[id]) return err('Kode ' + id + ' sudah dipakai.')
    if (!name) return err('Nama klien wajib diisi.')
    const al = [...new Set(v('al').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean))], dup = al.filter((x) => M.aliases[x])
    if (dup.length) return err('Alias sudah dipakai klien lain: ' + dup.map((x) => x + ' (' + M.aliases[x] + ')').join(', '))
    $('#nc-go').disabled = true
    const r1 = await S.sb.from('clients').insert({ id, name, group_id: v('grp') || null, status: v('st'), billing_cycle: v('cut'), payment_terms_days: Number(v('top')), has_npwp: $('#nc-npwp').checked, pic_name: v('pic') || null, address: v('addr') || null })
    if (r1.error) { $('#nc-go').disabled = false; return err('Gagal menyimpan klien: ' + r1.error.message) }
    const ct = v('ct'), r2 = await S.sb.from('client_pricing').insert({ client_id: id, price_basis: v('pb'), markup_note: v('mk') || null, cashback_type: ct, cashback_value: ct === 'TIDAK ADA' ? null : v('cv') || null, service_charge: $('#nc-sc').checked })
    const r3 = al.length ? await S.sb.from('client_aliases').insert(al.map((alias) => ({ alias, client_id: id }))) : {}
    $('#nc-go').disabled = false
    if (r2.error || r3.error) err('Klien tersimpan, tetapi ' + (r2.error ? 'aturan harga gagal: ' + r2.error.message : 'alias gagal: ' + r3.error.message))
    await M.reload()
    rebuildQuoteFactors({ silent: true }).catch(() => {})
    go('mk')
    if (!r2.error && !r3.error) tst('Klien ' + id + ' · ' + name + ' tersimpan')
  }
  $('#m').onclick = async (ev) => {
    const rs = ev.target.closest('[data-rlsave]')
    if (rs) {
      const tr = rs.closest('tr'), id = rs.dataset.rlsave, patch = rlRead(tr), grp = tr.querySelector('[data-rgrp]')?.checked ? S.CL.find((c) => c.id === id)?.grp : null
      const ids = grp ? S.CL.filter((c) => c.grp === grp && M.pricing[c.id]).map((c) => c.id) : [id]
      if (!patch.price_basis) return tst('Dasar harga wajib diisi')
      rs.disabled = true
      const { error } = await S.sb.from('client_pricing').update(patch).in('client_id', ids)
      rs.disabled = false
      if (error) return tst('Gagal: ' + error.message)
      ids.forEach((x) => Object.assign(M.pricing[x], patch))
      await M.reload(); go('mk')
      tst('Aturan harga tersimpan: ' + ids.join(', ') + '. Tarif Cek Ongkir dihitung ulang…')
      rebuildQuoteFactors({ silent: true }).then(() => tst('Aturan harga tersimpan dan tarif Cek Ongkir diperbarui: ' + ids.join(', '))).catch(() => {})
      return
    }
    const bs = ev.target.closest('[data-billsave]')
    if (bs) {
      const tr = bs.closest('tr'), f = (k) => tr.querySelector(`[data-bf="${k}"]`).value.trim(), id = bs.dataset.billsave
      const pe = f('pic_email').split(/[,;\s]+/).filter(Boolean), badPe = pe.filter((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x))
      if (badPe.length) return tst('Email PIC tidak valid: ' + badPe.join(', '))
      const patch = { pic_name: f('pic_name') || null, pic_email: pe.map((x) => x.toLowerCase()).join(', ') || null, address: f('address') || null, payment_terms_days: Number(f('payment_terms_days')) }
      const { error } = await S.sb.from('clients').update(patch).eq('id', id)
      if (error) return tst('Gagal: ' + error.message)
      Object.assign(S.CL.find((c) => c.id === id), { pic: patch.pic_name, pe: patch.pic_email, addr: patch.address, top: patch.payment_terms_days })
      // Alias shipper (user 2026-12-12): tambah yang baru, hapus yang dihapus dari daftar; alias milik klien lain ditolak.
      const want = [...new Set(f('aliases').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean))], have = Object.keys(M.aliases).filter((k) => M.aliases[k] === id)
      const dup = want.filter((x) => M.aliases[x] && M.aliases[x] !== id)
      if (dup.length) return tst('Data tagihan tersimpan, alias TIDAK: sudah dipakai klien lain: ' + dup.map((x) => x + ' (' + M.aliases[x] + ')').join(', '))
      const add = want.filter((x) => !have.includes(x)), del = have.filter((x) => !want.includes(x))
      if (del.length) { const r = await S.sb.from('client_aliases').delete().in('alias', del).eq('client_id', id); if (r.error) return tst('Gagal hapus alias: ' + r.error.message); del.forEach((x) => delete M.aliases[x]) }
      if (add.length) { const r = await S.sb.from('client_aliases').insert(add.map((alias) => ({ alias, client_id: id }))); if (r.error) return tst('Gagal tambah alias: ' + r.error.message); add.forEach((x) => (M.aliases[x] = id)) }
      if (add.length || del.length) M.aliases = { ...M.aliases }
      return tst('Data tagihan ' + id + ' tersimpan' + (add.length || del.length ? ` · alias +${add.length} / −${del.length}` : ''))
    }
    const em = ev.target.closest('[data-em]')
    if (em) return emDrawer(M.profiles.find((x) => x.id === em.dataset.em))
    const pw = ev.target.closest('[data-pw]')
    if (pw) return pwDrawer(M.profiles.find((x) => x.id === pw.dataset.pw))
    // Pemilik mengubah admin tim <-> staf (SQL 0037; database menolak akun lain). Tercatat di Audit Log.
    const sf = ev.target.closest('[data-stf]')
    if (sf) {
      const p = M.profiles.find((x) => x.id === sf.dataset.stf), to = !p.staff
      if (!confirm(to ? `Jadikan ${p.email} STAF?\nAkun ini tidak lagi bisa melihat biaya vendor, margin, titipan/cashback, Laporan Vendor, Master Klien, Audit Log, Keuntungan Bersih, Finance, dan CRM.\nBerlaku saat akun itu memuat ulang halaman.` : `Jadikan ${p.email} ADMIN PENUH?\nAkun ini akan melihat semua angka keuntungan dan biaya vendor.`)) return
      const { error } = await S.sb.from('profiles').update({ staff: to }).eq('id', p.id).select().single()
      if (error) return tst('Gagal: ' + (/staff/.test(error.message) && /column/.test(error.message) ? 'jalankan SQL 0037_staff_role.sql dulu' : error.message))
      p.staff = to
      tst(to ? `${p.email} sekarang staf` : `${p.email} sekarang admin penuh`)
      return go('mk')
    }
    const b = ev.target.closest('[data-act]')
    if (!b) return
    const p = M.profiles.find((x) => x.id === b.dataset.act)
    const { error } = await S.sb.from('profiles').update({ active: !p.active }).eq('id', p.id).select().single()
    if (error) return tst('Gagal: ' + error.message)
    p.active = !p.active
    go('mk')
  }
}

// Password acak 12 karakter tanpa huruf yang mirip (0/O, 1/l/I).
const genPw = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint32Array(12)); return Array.from(r, (x) => a[x % a.length]).join('') }
const showCreds = (email, password, title, admin) => {
  $('#dr').innerHTML = `<button class="x">×</button><h3>${e(title)}</h3><p>Berikan data login ini lewat jalur pribadi. Password tidak disimpan di layar ini; setelah laci ditutup, password tidak bisa dilihat lagi (hanya bisa diganti).</p><div class="c" style="font-family:monospace">Alamat: ${e(location.origin)}/${admin ? 'admin.html' : ''}<br>Email: ${e(email)}<br>Password: ${e(password)}</div><p><button class="btn s" id="cr-copy">📋 Salin</button></p><div class="note">Sarankan pemilik akun menekan "Ganti password" setelah masuk pertama kali.</div>`
  $('#dr').classList.add('o')
  $('#cr-copy').onclick = () => navigator.clipboard.writeText(`Portal TANLOGSID\nAlamat: ${location.origin}/${admin ? 'admin.html' : ''}\nEmail: ${email}\nPassword: ${password}`).then(() => tst('Disalin'), () => tst('Gagal menyalin'))
}
const emDrawer = (p) => {
  $('#dr').innerHTML = `<button class="x">×</button><h3>Ganti email login</h3><p>Email sekarang: <b>${e(p.email || '–')}</b></p><input id="em-new" type="email" placeholder="Email baru" autocomplete="off" style="width:100%"><p style="color:var(--mu)">Email baru langsung bisa dipakai login (tanpa email konfirmasi). Password baru dibuat otomatis dan password lama tidak berlaku lagi. Tercatat di Audit Log.</p><p><button class="btn" id="em-save">Simpan</button></p><p class="err" id="em-err"></p>`
  $('#dr').classList.add('o')
  $('#em-save').onclick = async () => {
    const email = $('#em-new').value.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return ($('#em-err').textContent = 'Format email tidak valid.')
    $('#em-save').disabled = true
    const password = genPw()
    const { data, error } = await S.sb.functions.invoke('invite-user', { body: { action: 'set_email', user_id: p.id, email, password } })
    $('#em-save').disabled = false
    if (error || !data?.ok) {
      let msg = data?.error
      if (!msg && error?.context?.json) { try { msg = (await error.context.json()).error } catch { /* abaikan */ } }
      return ($('#em-err').textContent = msg || 'Gagal. Pastikan fungsi invite-user versi terbaru sudah dipasang (Deploy ulang).')
    }
    p.email = email
    go('mk')
    showCreds(email, password, 'Email dan password diganti', p.role === 'master')
  }
}
const pwDrawer = (p) => {
  $('#dr').innerHTML = `<button class="x">×</button><h3>Ganti password</h3><p>${e(p.email)}</p><input id="pw-new" type="text" placeholder="Password baru (min 10 karakter)" autocomplete="off" style="width:100%;font-family:monospace"> <p><button class="btn s" id="pw-gen">Buat acak</button> <button class="btn" id="pw-save">Simpan</button></p><p class="err" id="pw-err"></p>`
  $('#dr').classList.add('o')
  $('#pw-gen').onclick = () => { $('#pw-new').value = genPw() }
  $('#pw-save').onclick = async () => {
    const password = $('#pw-new').value
    if (password.length < 10) return ($('#pw-err').textContent = 'Password minimal 10 karakter.')
    $('#pw-save').disabled = true
    const { data, error } = await S.sb.functions.invoke('invite-user', { body: { action: 'set_password', user_id: p.id, password } })
    $('#pw-save').disabled = false
    if (error || !data?.ok) {
      let msg = data?.error
      if (!msg && error?.context?.json) { try { msg = (await error.context.json()).error } catch { /* abaikan */ } }
      return ($('#pw-err').textContent = msg || 'Gagal. Pastikan fungsi invite-user versi terbaru sudah dipasang (Deploy ulang).')
    }
    showCreds(p.email, password, 'Password diganti', p.role === 'master')
  }
}

// ---------- Kalkulator Internal ----------------------------------------------------------------
V.kl = () => {
  const cl = S.U.cl || S.CL[0]?.id || '', last = S.QF.reduce((a, q) => (q.updated_at > a ? q.updated_at : a), '')
  return `<div class="note">Cek Ongkir (versi admin, gabungan dengan Kalkulator Internal) per klien: tarif publish per area (asal pickup kecamatan → tujuan kecamatan/kelurahan, termasuk forward), harga jual menurut aturan Master Klien, biaya vendor, margin, SLA, dan angka yang dilihat klien di Cek Ongkir.</div>
  <div class="c"><div class="tools"><label class="mu">Klien<br><select id="kc">${S.CL.map((c) => `<option value="${e(c.id)}"${c.id === cl ? ' selected' : ''}>${e(c.nama)} · ${e(c.id)}</option>`).join('')}</select></label><label class="mu"><br><input type="checkbox" id="ksc"> Service charge 1,1%</label></div>${areaForm()}<div id="kr" style="margin-top:12px"></div></div>
  <div class="c" style="margin-top:14px"><h3>Tarif Cek Ongkir klien</h3><p class="mu">Klien melihat tarif publish per area × faktor harga akunnya (tanpa biaya vendor dan markup). Perbarui setelah mengubah aturan harga di Master Klien. Terakhir diperbarui: <b>${last ? fd(last) : 'belum pernah'}</b>${S.QF.length ? ` (${S.QF.length} faktor)` : ''}.</p><button class="btn" id="kqf">Perbarui tarif Cek Ongkir semua klien</button> <span id="kqm" class="mu"></span></div>`
}
I.kl = () => {
  let lastA = null
  const run = async (a) => {
    lastA = a
    const cl = $('#kc').value, sc = $('#ksc').checked, nv = Number(a.nv) || 0
    if (!a.dk || !(Number(a.kg) > 0)) return ($('#kr').innerHTML = '<p class="mu">Isi kota tujuan, kecamatan, dan berat.</p>')
    $('#kr').innerHTML = '<p class="mu">Menghitung…</p>'
    const { w, P, out } = await areaRowsFor(cl, a), IV = { 'Lion Parcel': 0.0027, 'ID Express': 0.002, Sicepat: 0.0025, [INDAH]: 0.002 }
    const LP0 = await lionPks(P, w.raw).catch(() => null), LA = await lionApiRates(P, a).catch(() => null)
    // Tarif Lion: API akun B2C (keputusan Bos 2026-12-14; sama dengan file PKS, tapi selalu terbaru), cadangan file PKS.
    const LP = LA || LP0 ? (r) => (LA && LA(r)) || (LP0 ? LP0(r) : null) : null
    const rows = P.rows.map((r) => { const q = quoteRow(cl, r, r.vendor === 'Lion Parcel' && LP ? LP(r) : null), insS = out.find((o) => o.vendor === r.vendor && o.svc === r.svc)?.ins || 0, insC = nv > 0 ? Math.round(nv * IV[r.vendor]) : 0, cv = out.find((o) => o.vendor === r.vendor && o.svc === r.svc)?.price; return { ...r, ...q, insS, insC, cv, tot: Math.round(((q.price || 0) + insS) * (sc ? 1.011 : 1)), mg: (q.ours || 0) - q.vc - q.ko + insS - insC } })
    if (!rows.some((r) => r.vendor === 'ID Express')) for (const sv of ['Reguler', 'iDtruck']) { const q = quote(cl, 'ID Express', sv, a.dk, sv === 'iDtruck' ? w.idx4 : w.idx); if (q) rows.push({ vendor: 'ID Express', svc: sv, label: sv, kg: q.kg, pub: q.pub, fwd: 0, sla: '', slaParts: '', notes: [], ...q, insS: nv > 0 ? Math.round(nv * (/jannah/i.test(cn(cl)) ? 0.002 : 0.003)) : 0, insC: nv > 0 ? Math.round(nv * 0.002) : 0, cv: null }) }
    rows.forEach((r) => { if (r.vendor === 'ID Express') { r.tot = Math.round(((r.price || 0) + r.insS) * (sc ? 1.011 : 1)); r.mg = (r.ours || 0) - r.vc - r.ko + r.insS - r.insC } })
    $('#kr').innerHTML = `<p>Berat aktual <b>${a.kg} kg</b>${w.vol ? ` · volume <b>${w.vol} kg</b> (÷6.000) / <b>${w.vol4} kg</b> (÷4.000, layanan kargo) / <b>${w.vol5} kg</b> (÷5.000, Indah Cargo)` : ''} · dibulatkan per layanan, lihat kolom berat${P.lion.da ? ` · tujuan Lion <b>${e((P.lion.da.kel ? P.lion.da.kel + ', ' : '') + P.lion.da.kec + ', ' + P.lion.da.kota)}</b> (${e(P.lion.da.ket)})` : ''}${P.lion.oa ? ` · asal Lion <b>${e(P.lion.oa.kec + ', ' + P.lion.oa.kota)}</b>` : ''}</p>${P.errs.length ? `<p class="mu">${e(P.errs.join(' · '))}</p>` : ''}` +
      (rows.length ? `<div class="tw"><table><tr><th>Vendor</th><th>Layanan</th><th>Kg</th><th>Tarif publish</th><th>Forward</th><th>Biaya vendor</th><th>Harga klien</th><th>Titipan</th><th>Cashback dipotong</th><th>Asuransi jual / vendor</th><th>Total ke klien</th><th>Margin bersih</th><th>Cek Ongkir klien</th><th>SLA</th><th>Dasar</th></tr>${rows.map((r) => `<tr><td><b>${e(r.vendor)}</b></td><td>${e(r.label || r.svc)}</td><td>${r.kg}</td><td>${r.pub ? rp(r.pub) : '–'}</td><td>${r.fwd ? rp(r.fwd) : '–'}</td><td>${rp(r.vc)}</td><td><b>${r.price ? rp(r.price) : '–'}</b></td><td>${r.titipan ? rp(r.titipan) : '–'}</td><td>${r.ko ? '−' + rp(r.ko) : '–'}</td><td>${r.insS ? rp(r.insS) + ' / ' + rp(r.insC) : '–'}</td><td><b>${r.price ? rp(r.tot) : '–'}</b></td><td style="color:var(--${r.mg >= 0 ? 'ok' : 'er'})">${r.price ? rp(r.mg) + (r.ours ? ` (${((r.mg / r.ours) * 100).toFixed(1).replace('.', ',')}%)` : '') : '–'}</td><td>${r.cv ? rp(r.cv) : r.vendor === 'ID Express' ? '<small>riwayat</small>' : '<small>belum ada faktor</small>'}</td><td>${e(r.sla || '–')}${r.slaParts ? `<br><small style="color:var(--mu)">${e(r.slaParts)}</small>` : ''}</td><td style="white-space:normal;min-width:240px;color:var(--mu)"><small>${e([...(r.notes || []), r.how, r.vhow].filter(Boolean).join('; '))}</small></td></tr>`).join('')}</table></div><small style="color:var(--mu)">Margin bersih = harga kita (tanpa titipan) − biaya vendor − cashback dipotong + selisih asuransi. Biaya vendor Lion = harga PKS rate lock (rate city + forward PKS per kecamatan); Sicepat & ID Express = tarif publish × rasio PKS resmi; Indah Cargo = after diskon quotation (+ packing kayu penuh). Pajak 1,1% hanya bila toggle service charge dicentang.</small>` : '<p class="mu">Tidak ada tarif untuk rute ini.</p>') + termsHtml(['Lion Parcel', 'Sicepat', 'ID Express', INDAH])
  }
  const go_ = bindArea(run)
  $('#kc').onchange = () => lastA && run(lastA); $('#ksc').onchange = () => lastA && run(lastA)
  go_()
  $('#kqf').onclick = async () => { $('#kqf').disabled = true; $('#kqm').textContent = 'Menghitung…'; await new Promise((r) => setTimeout(r, 30)); const r = await rebuildQuoteFactors(); $('#kqf').disabled = false; $('#kqm').textContent = r.error ? (/client_quote_factor/.test(r.error.message) ? 'Jalankan SQL 0021 dulu.' : r.error.message) : `${r.n} faktor tersimpan.`; if (!r.error && lastA) run(lastA) }
}

// Tab Tagihan (admin): tagihan vendor ke TANLOGSID berdampingan dengan tagihan ke klien, per vendor (perintah Bos 2026-12-14).
// Tagihan vendor = biaya kirim (vendor_cost) + asuransi vendor (insurance_cost, bila kosong asuransi resi) + pajak 1,1% dari biaya
// kirim, sama dengan hitungan Hutang Vendor di Keuangan. Khusus admin; portal klien tidak memuat bagian ini.
{
  const iTg = I.tg
  I.tg = () => {
    iTg()
    const add = () => {
      const m = $('#pr')?.value; if (isStaff() || !m || !$('#tgr') || $('#tgv')) return
      const l = S.D.filter((d) => d.ymd?.slice(0, 7) === m)
      const vs = ['Lion Parcel', 'ID Express', 'Sicepat'].concat([...new Set(l.map((d) => d.vendor))].filter((v) => !['Lion Parcel', 'ID Express', 'Sicepat'].includes(v)))
      const R = vs.map((v) => {
        const x = l.filter((d) => d.vendor === v), vc = x.reduce((a, d) => a + (d.vc || 0), 0), vi = x.reduce((a, d) => a + (d.insc != null ? d.insc : d.insf || 0), 0), tax = Math.round(vc * 0.011)
        const kl = x.reduce((a, d) => a + d.cp + (d.insf || 0) + (d.pkf || 0), 0), nv = x.filter((d) => !d.vc).length
        return { v, n: x.length, kl, vc, vi, tax, vt: vc + vi + tax, nv }
      }).filter((r) => r.n)
      const T = R.reduce((a, r) => ({ n: a.n + r.n, kl: a.kl + r.kl, vc: a.vc + r.vc, vi: a.vi + r.vi, tax: a.tax + r.tax, vt: a.vt + r.vt, nv: a.nv + r.nv }), { n: 0, kl: 0, vc: 0, vi: 0, tax: 0, vt: 0, nv: 0 })
      const row = (r, b) => `<tr${b ? ' style="font-weight:700;background:var(--pl)"' : ''}><td>${e(r.v)}</td><td>${r.n}</td><td>${rp(r.kl)}</td><td>${rp(r.vc)}</td><td>${rp(r.vi)}</td><td>${rp(r.tax)}</td><td><b>${rp(r.vt)}</b></td><td style="color:${r.kl - r.vt < 0 ? 'var(--er)' : 'inherit'}">${rp(r.kl - r.vt)}</td></tr>`
      const box = document.createElement('div'); box.id = 'tgv'; box.className = 'c'; box.style.marginTop = '14px'
      box.innerHTML = `<h3>🔒 Tagihan vendor vs tagihan ke klien</h3><p class="mu">Khusus admin, tidak tampil di portal klien. Tagihan ke klien = ongkos kirim + asuransi + packing kayu (tanpa service charge 1,1%). Tagihan vendor = biaya kirim + asuransi vendor + pajak 1,1%, sama dengan Hutang Vendor di Keuangan.${T.nv ? ` <span class="err">${T.nv} resi belum punya biaya vendor.</span>` : ''}</p><div class="tw"><table><tr><th>Vendor</th><th>Resi</th><th>Tagihan ke klien</th><th>Biaya kirim vendor</th><th>Asuransi vendor</th><th>Pajak 1,1%</th><th>Tagihan vendor</th><th>Selisih</th></tr>${R.map((r) => row(r)).join('')}${R.length > 1 ? row({ ...T, v: 'Total' }, 1) : ''}</table></div>`
      $('#tgr').appendChild(box)
    }
    add()
    new MutationObserver(add).observe($('#tgr'), { childList: true })
  }
}

// ---------- Booking masuk ------------------------------------------------------------------
V.bk = () => `<div class="note">Booking yang diunggah klien dari menu Upload Booking. Isi nomor resi lalu tandai Diproses.</div><div class="c"><div class="tools"><select id="bf"><option>Menunggu</option><option>Diproses</option><option>Dibatalkan</option><option value="">Semua</option></select><select id="bfv"><option value="">Semua vendor</option>${['Lion Parcel', 'ID Express', 'Sicepat'].map((v) => `<option>${v}</option>`).join('')}<option value="-">Vendor belum diisi</option></select><label class="mu">Dari <input type="date" id="bd1"></label><label class="mu">Sampai <input type="date" id="bd2"></label><button class="btn s" id="bex">⬇ Ekspor Excel (internal)</button><button class="btn" id="bvx" title="Tanpa harga, estimasi, atau data klien internal">⬇ Excel untuk vendor</button><button class="btn" id="bix" title="Format template upload massal ID Express (sheet Order)">⬇ Upload ID Express</button><button class="btn" id="blx" title="Format template bulk booking Lion Parcel (Domestik Klien)">⬇ Upload Lion Parcel</button></div>
<details class="c" style="margin-top:10px"><summary style="cursor:pointer;font-weight:700">Data asal (pickup) untuk file Upload ID Express dan Lion Parcel</summary><p style="color:var(--mu)">Telepon dan alamat pengirim dipakai di kedua file. Nama pengirim diambil dari kolom Nama Pengirim tiap booking. Origin Province/City/Area (khusus ID Express) harus persis sesuai daftar ID Express. Kode komoditas Lion diisi sesuai panduan Lion (dipakai bila booking tidak punya kode sendiri).</p><div class="tools"><input id="io-ph" placeholder="Sender Phone" value="${e(M.settings.idx_sender_phone || '')}"><input id="io-ad" placeholder="Sender Address" style="min-width:320px" value="${e(M.settings.idx_sender_address || '')}"><input id="io-pv" list="io-pvl" placeholder="Origin Province" value="${e(M.settings.idx_origin_province || 'DKI JAKARTA')}"><input id="io-ct" list="io-ctl" placeholder="Origin City" value="${e(M.settings.idx_origin_city || 'JAKARTA BARAT')}"><input id="io-ar" list="io-arl" placeholder="Origin Area" value="${e(M.settings.idx_origin_area || 'GROGOL PETAMBURAN')}"><input id="io-km" placeholder="Kode komoditas Lion (mis. ABR036)" value="${e(M.settings.lion_commodity || '')}" style="width:220px"><button class="btn s" id="io-sv">Simpan</button></div><datalist id="io-pvl">${Object.keys(IDXA).map((p) => `<option value="${e(p)}">`).join('')}</datalist><datalist id="io-ctl"></datalist><datalist id="io-arl"></datalist><p class="err" id="io-err"></p></details><p style="color:var(--mu);margin:6px 0 0">Excel untuk vendor hanya berisi data pengiriman (pengirim, penerima, alamat, berat, dimensi, layanan, isi, nilai barang), tanpa harga dan estimasi. Satu sheet per vendor.</p><div class="tw"><table id="btb"></table></div></div>`
// ---- Format upload massal ID Express (template "Order" dari user 2026-12-10) ----
const AN = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
let IDXC = null
const idxCities = () => IDXC || (IDXC = Object.entries(IDXA).flatMap(([p, cs]) => Object.entries(cs).map(([c, ds]) => ({ p, c, cn: AN(c), ds: new Map(ds.map((d) => [AN(d), d])) }))))
// Cocokkan kota + kecamatan booking ke Province/City/Area ID Express.
export const idxArea = (city, district, address) => {
  const n = AN(city), kab = /^(KAB|KABUPATEN) /.test(n), base = n.replace(/^(KABUPATEN|KAB|KOTA ADMINISTRASI|KOTA ADM|KOTA) /, '')
  const C = idxCities()
  let cand = C.filter((x) => (n.startsWith('KOTA ') ? x.cn === 'KOTA ' + base || x.cn === base : kab ? x.cn === base : x.cn === base || x.cn === 'KOTA ' + base))
  if (!cand.length) cand = C.filter((x) => x.cn.startsWith(base + ' ') || x.cn === 'KOTA ' + base)
  const kec = AN(district || (String(address || '').match(/kec(?:amatan)?\.?\s+([^,]+)/i) || [])[1] || '').replace(/^(KECAMATAN|KEC) /, '')
  if (kec) for (const x of cand) if (x.ds.has(kec)) return { p: x.p, c: x.c, d: x.ds.get(kec), ok: true }
  if (kec) for (const x of C) if (x.ds.has(kec) && (!cand.length || cand.some((y) => y.p === x.p))) return { p: x.p, c: x.c, d: x.ds.get(kec), ok: false, note: `kota disesuaikan dari kecamatan menjadi ${x.c}, mohon dicek` }
  if (cand.length === 1) return { p: cand[0].p, c: cand[0].c, d: '', ok: false, note: kec ? `kecamatan "${district || kec}" tidak ada di daftar ID Express` : 'kecamatan kosong' }
  return { p: cand[0]?.p || '', c: '', d: '', ok: false, note: cand.length ? `kota ambigu (${cand.map((x) => x.c).join(' / ')}), isi kecamatan` : `kota "${city}" tidak ada di daftar ID Express` }
}
const IDXH = ['No', 'Sender Name', 'Sender Phone', 'Sender Address', 'Origin Province', 'Origin City', 'Origin Area', 'Recipient Name', 'Recipient Phone', 'Destination Province', 'Destination City', 'Destination Area', 'Recipient Address Detail', 'Item Name', 'Item Value', 'Insurance', 'Weight(kg)', 'COD', 'Zip Code', 'Length', 'Width', 'Height', 'Total Quantity', 'Remark']
async function idxExport(L) {
  const st = M.settings, str = (v) => ({ value: String(v ?? ''), type: String }), n = (x) => (x == null || x === '' ? null : Number(x))
  const cek = [['Ref', 'Penerima', 'Kota di booking', 'Kecamatan di booking', 'Masalah']]
  const rows = L.map((b, i) => {
    const a = idxArea(b.city, b.district, b.address), ref = 'BK-' + String(b.id).slice(0, 8).toUpperCase()
    if (!a.ok) cek.push([ref, b.receiver_name, b.city, b.district || '', a.note || ''])
    const zip = b.zip_code || (String(b.address || '').match(/\b(\d{5})\b(?!.*\b\d{5}\b)/) || [])[1] || ''
    return [i + 1, b.shipper_name || st.company_name || '', str(st.idx_sender_phone), st.idx_sender_address || '', st.idx_origin_province || '', st.idx_origin_city || '', st.idx_origin_area || '', b.receiver_name, str(b.phone), a.p, a.c, a.d, b.address, b.contents || 'Paket', n(b.goods_value) || 0, b.goods_value > 0 ? 'yes' : 'no', n(b.weight_kg), 'no', str(zip), n(b.length_cm), n(b.width_cm), n(b.height_cm), 1, [b.client_ref, ref].filter(Boolean).join(' / ')]
  })
  const sheets = [{ sheet: 'Order', data: [IDXH.map((h) => ({ value: h, fontWeight: 'bold' })), ...rows], columns: IDXH.map((h, i) => ({ width: i ? 24 : 5 })) }]
  if (cek.length > 1) sheets.push({ sheet: 'Perlu dicek', data: cek, columns: [{ width: 14 }, { width: 24 }, { width: 24 }, { width: 24 }, { width: 60 }] })
  const nm = `upload-idexpress-${today()}.xlsx`
  await writeExcelFile(sheets).toFile(nm)
  logEv('export.booking_idx', nm, { baris: L.length, perlu_dicek: cek.length - 1 })
  tst(cek.length > 1 ? `${cek.length - 1} baris perlu dicek (lihat sheet "Perlu dicek"; hapus sheet itu sebelum upload)` : 'File ID Express siap diunggah')
}
// ---- Format bulk booking Lion Parcel (template "Domestik Klien", sheet bulk_booking; baris 2 = panduan asli Lion) ----
const LIONH = ['Shipment ID', 'External Number', 'No Manual STT', 'Kecamatan Tujuan', 'Kode Pos Tujuan', 'Nama Pengirim', 'Alamat Pengirim', 'No Telp Pengirim', 'Nama Penerima', 'Alamat Penerima', 'Tipe Alamat', 'No Telp Penerima', 'Total Koli', 'Total Berat', 'Komoditas', 'Jenis Pengiriman', 'Harga Barang', 'Asuransi', 'Layanan pengiriman', 'COD amount', 'Packing Kayu']
const LIONG = ["Opsional\n\nMasukkan Shipment ID yang digunakan untuk pengiriman ini.\n\nShipment yang dapat dimasukkan hanya shipment corporate yang menggunakan prefix CP", "Opsional\n\nMasukkan External Number yang akan digunakan untuk pengiriman ini.\n\nField ini akan wajib untuk booking STT client DO", "Opsional\n\nMasukkan jika ingin menggunakan nomor manual STT.", "Wajib\n\nMasukkan kecamatan tujuan dengan lengkap dan jelas sesuai format data pengisian yang telah disediakan di panduan.\n\nContoh: KEDOYA SELATAN, KEBON JERUK, JAKARTA BARAT, JAKARTA", "Opsional\n\nMasukkan kode pos tujuan dengan angka tanpa menggunakan huruf, koma dan titik. \n\nContoh: 12345", "Wajib\n\nMasukkan nama pengirim.\n\n", "Wajib\n\nMasukkan alamat pengirim.\n\nContoh: Jl. ABC no 1\n\n", "Wajib\n\nMasukkan nomor telepon pengirim.\n\nContoh: \n'08123456789012\n628123456789012\n+628123456789012\n\nJika menggunakan nomor telepon selain Indonesia, sertakan prefix kode negara tersebut.\n\nContoh:\n+60123456789012\n60123456789012\n+49123456789012\n49123456789012", "Wajib\n\nMasukkan nama penerima.", "Wajib\n\nMasukkan alamat penerima.\n\nContoh: Jl. ABC no 1", "Optional\n\nMasukkan tipe alamat penerima antara Kantor atau Rumah.\n\nKalau kosong, default jadi Rumah.\n\nContoh: Rumah", "Wajib\n\nMasukkan nomor telepon penerima.\n\nContoh: \n'08123456789012\n628123456789012\n+628123456789012\n\nJika menggunakan nomor telepon selain Indonesia, sertakan prefix kode negara tersebut.\n\nContoh:\n+60123456789012\n60123456789012\n+49123456789012\n49123456789012", "Wajib\n\nMasukkan Total koli dengan angka tanpa menggunakan koma dan titik. \n\nContoh: 2", "Wajib\n\nMasukkan Total berat dengan angka tanpa menggunakan titik. Jika berat memilki koma, maka gunakan koma pada berat \n\nBerat harus dalam satuan kg (kg).\n\nContoh: 3,5", "Wajib\n\nMasukkan kode komoditas dengan lengkap dan jelas sesuai format data pengisian yang telah disediakan di panduan.\n\n\nContoh: ABR036\n\n", "Wajib\n\nMasukkan jenis pengiriman sesuai dengan contoh dibawah ini tanpa menggunakan koma dan titik.\n\nContoh: BOSSPACK, REGPACK, JAGOPACK, BIGPACK, OTOPACK.\n\nCatatan: Jenis pengiriman INTERPACK belum tersedia saat ini.", "Wajib\n\nMasukkan harga barang. Harga dalam rupiah tanpa menggunakan koma dan titik. \n\nContoh: 10000", "Wajib\n\nMasukkan flag asuransi pada kolom ini dengan value Y atau N\nY jika menggunakan asuransi\n\nN jika tidak menggunakan asuransi", "Wajib\n\nMasukkan layanan pengirman. \n\nCOD: Jika pengiriman COD\n\nNon-COD: Jika pengiriman tidak menggunakan COD\n\nDFOD: Jika pengiriman menggunakan COD ongkir", "Opsional. Akan menjadi wajib jika layanan pengiriman yang dipilih COD dan DFOD\n\n\n\nMasukkan harga barang. Harga dalam rupiah tanpa menggunakan koma dan titik. \n\nContoh: 10000", "Opsional\n\nMasukkan apakah pengiriman tersebut menggunakan packing kayu dengan value Y atau N. Jika kosong, default jadi N \n\nY: Jika menggunakan packing kayu\n\nN: Jika tidak menggunakan packing kayu"]
async function lionExport(L) {
  const st = M.settings, str = (v) => ({ value: String(v ?? ''), type: String })
  const cek = [['Ref', 'Penerima', 'Kota di booking', 'Kecamatan di booking', 'Masalah']]
  const rows = L.map((b) => {
    const ref = 'BK-' + String(b.id).slice(0, 8).toUpperCase(), kec = b.district || (String(b.address || '').match(/kec(?:amatan)?\.?\s+([^,]+)/i) || [])[1] || ''
    const zip = b.zip_code || (String(b.address || '').match(/\b(\d{5})\b(?!.*\b\d{5}\b)/) || [])[1] || ''
    const svc = String(b.service || '').toUpperCase().replace(/[^A-Z]/g, ''), kg = Number(b.weight_kg) || 0
    const miss = [!kec && 'kecamatan kosong', !/^(REGPACK|BOSSPACK|JAGOPACK|BIGPACK|OTOPACK)$/.test(svc) && `layanan "${b.service || ''}" bukan REGPACK/BOSSPACK/JAGOPACK/BIGPACK/OTOPACK`, !st.lion_commodity && 'kode komoditas belum diisi di Data asal', !(Number(b.goods_value) > 0) && 'harga barang kosong (wajib di Lion, diisi 0)'].filter(Boolean)
    if (miss.length) cek.push([ref, b.receiver_name, b.city, kec, miss.join('; ')])
    return [null, b.client_ref || ref, null, [kec, b.city].map(AN).filter(Boolean).join(', '), str(zip), b.shipper_name || st.company_name || '', st.idx_sender_address || '', str(st.idx_sender_phone), b.receiver_name, b.address, 'Rumah', str(b.phone), 1, str(String(Math.round(kg * 100) / 100).replace('.', ',')), st.lion_commodity || '', svc, Number(b.goods_value) || 0, Number(b.goods_value) > 0 ? 'Y' : 'N', 'Non-COD', null, 'N']
  })
  const sheets = [{ sheet: 'bulk_booking', data: [LIONH.map((h) => ({ value: h, fontWeight: 'bold' })), LIONG.map((g) => ({ value: g, wrap: true, alignVertical: 'top' })), ...rows], columns: LIONH.map((h) => ({ width: /Alamat|Kecamatan/.test(h) ? 30 : 16 })) }]
  if (cek.length > 1) sheets.push({ sheet: 'Perlu dicek', data: cek, columns: [{ width: 14 }, { width: 24 }, { width: 24 }, { width: 24 }, { width: 80 }] })
  const nm = `upload-lion-${today()}.xlsx`
  await writeExcelFile(sheets).toFile(nm)
  logEv('export.booking_lion', nm, { baris: L.length, perlu_dicek: cek.length - 1 })
  tst(cek.length > 1 ? `${cek.length - 1} baris perlu dicek (lihat sheet "Perlu dicek"; hapus sheet itu sebelum upload)` : 'File Lion Parcel siap diunggah')
}
// Estimasi booking: yang tersimpan saat klien unggah, kalau kosong dihitung ulang dari aturan akun.
const bkEst = (b) => {
  if (b.est_price) return { price: Number(b.est_price), how: b.est_note || 'estimasi saat unggah' }
  const kg = Number(b.chargeable_kg) || Math.max(1, Math.ceil(Number(b.weight_kg) || 0)), r = estBook(b.client_id, b.vendor || '', b.service || '', b.city, kg)
  return r ? { price: r.price, how: r.how + ' (sistem)' } : null
}
I.bk = () => {
  const list = () => { const v = $('#bfv').value, d1 = $('#bd1').value, d2 = $('#bd2').value; return S.BK.filter((b) => (!$('#bf').value || b.status === $('#bf').value) && (!S.U.cl || b.client_id === S.U.cl) && (!v || (v === '-' ? !b.vendor : b.vendor === v)) && (!d1 || b.created_at.slice(0, 10) >= d1) && (!d2 || b.created_at.slice(0, 10) <= d2)) }
  const draw = () => {
    $('#btb').innerHTML = '<tr><th>Tanggal</th><th>Klien</th><th>No Referensi</th><th>Pengirim</th><th>Penerima</th><th>Alamat</th><th>Kota</th><th>Telepon</th><th>Berat aktual</th><th>Dimensi (cm)</th><th>Berat ditagih</th><th>Vendor</th><th>Layanan</th><th>Isi</th><th>Nilai barang</th><th>Estimasi ongkir</th><th>Resi</th><th></th></tr>' +
      (list().map((b) => { const es = bkEst(b); return `<tr><td>${fd(b.created_at)}</td><td>${e(cn(b.client_id))}</td><td>${e(b.client_ref || '–')}<br><small style="color:var(--mu)">BK-${e(String(b.id).slice(0, 8).toUpperCase())}</small></td><td>${e(b.shipper_name || '–')}</td><td>${e(b.receiver_name)}</td><td style="white-space:normal">${e(b.address)}</td><td>${e(b.city)}</td><td>${e(b.phone)}</td><td>${e(b.weight_kg)} kg</td><td>${b.length_cm ? `${b.length_cm}×${b.width_cm}×${b.height_cm}` : '–'}</td><td>${b.chargeable_kg ? b.chargeable_kg + ' kg' : '–'}</td><td>${e(b.vendor || '–')}</td><td>${e(b.service || '')}</td><td style="white-space:normal">${e(b.contents || '')}</td><td>${b.goods_value ? rp(b.goods_value) : '–'}</td><td>${es ? `<b>${rp(es.price)}</b><br><small style="color:var(--mu)">${e(es.how)}</small>` : '–'}</td><td>${b.status === 'Menunggu' ? `<input data-bawb="${e(b.id)}" placeholder="No resi" style="width:150px">` : e(b.awb || '–')}</td><td>${b.status === 'Menunggu' ? `<button class="btn s" data-proc="${e(b.id)}">Diproses</button> <button class="btn s" data-cancel="${e(b.id)}">Batalkan</button>` : `<span class="b ${b.status === 'Diproses' ? 'ok' : 'er'}">${e(b.status)}</span>`}</td></tr>` }).join('') || '<tr><td colspan="18" style="color:var(--mu)">Tidak ada booking.</td></tr>')
  }
  $('#bix').onclick = () => { const L = list().filter((b) => b.vendor === 'ID Express' || (!b.vendor && $('#bfv').value === 'ID Express')); if (!L.length) return tst('Tidak ada booking ID Express sesuai filter'); if (!M.settings.idx_sender_phone || !M.settings.idx_origin_area) tst('Isi dulu Data asal (pickup) di bawah, lalu simpan'); idxExport(L) }
  $('#blx').onclick = () => { const L = list().filter((b) => b.vendor === 'Lion Parcel' || (!b.vendor && $('#bfv').value === 'Lion Parcel')); if (!L.length) return tst('Tidak ada booking Lion Parcel sesuai filter'); lionExport(L) }
  const ioUpd = () => { const pv = IDXA[$('#io-pv').value] || {}; $('#io-ctl').innerHTML = Object.keys(pv).map((c) => `<option value="${e(c)}">`).join(''); $('#io-arl').innerHTML = (pv[$('#io-ct').value] || []).map((d) => `<option value="${e(d)}">`).join('') }
  $('#io-pv').oninput = ioUpd; $('#io-ct').oninput = ioUpd; ioUpd()
  $('#io-sv').onclick = async () => {
    if (isStaff()) return ($('#io-err').textContent = 'Data asal hanya bisa diubah admin penuh.')
    const v = { lion_commodity: $('#io-km').value.trim().toUpperCase(), idx_sender_phone: $('#io-ph').value.trim(), idx_sender_address: $('#io-ad').value.trim(), idx_origin_province: $('#io-pv').value.trim(), idx_origin_city: $('#io-ct').value.trim(), idx_origin_area: $('#io-ar').value.trim() }
    if (!(IDXA[v.idx_origin_province]?.[v.idx_origin_city] || []).includes(v.idx_origin_area)) return ($('#io-err').textContent = 'Province / City / Area tidak cocok dengan daftar ID Express. Pilih dari saran yang muncul.')
    const { error } = await S.sb.from('app_settings').upsert(Object.entries(v).map(([key, value]) => ({ key, value })))
    if (error) return ($('#io-err').textContent = error.message)
    Object.assign(M.settings, v); $('#io-err').textContent = ''; tst('Data asal tersimpan')
  }
  $('#bf').onchange = draw; $('#bfv').onchange = draw; $('#bd1').onchange = draw; $('#bd2').onchange = draw
  // Excel untuk dibagikan ke vendor (belum ada API): tanpa harga/estimasi/kode klien.
  $('#bvx').onclick = async () => {
    const L = list(); if (!L.length) return tst('Tidak ada booking sesuai filter')
    const H = ['No', 'Tanggal Booking', 'No Booking', 'No Referensi Klien', 'Nama Pengirim', 'Nama Penerima', 'No HP Penerima', 'Alamat Penerima', 'Kota/Kabupaten Tujuan', 'Layanan', 'Berat Aktual (kg)', 'Panjang (cm)', 'Lebar (cm)', 'Tinggi (cm)', 'Berat Ditagih (kg)', 'Isi Barang', 'Nilai Barang (Rp)', 'Asuransi']
    const bold = (v) => ({ value: v, fontWeight: 'bold', color: '#FFFFFF', backgroundColor: '#800020' })
    const n = (x) => (x == null || x === '' ? null : Number(x))
    const by = {}; L.forEach((b) => (by[b.vendor || 'Vendor belum diisi'] ||= []).push(b))
    const sheets = Object.entries(by).map(([v, l]) => ({ sheet: v.slice(0, 31), columns: H.map((h) => ({ width: /Alamat/.test(h) ? 40 : /Nama|Kota|Isi/.test(h) ? 22 : 14 })), data: [H.map(bold), ...l.map((b, i) => [i + 1, b.created_at.slice(0, 10), 'BK-' + String(b.id).slice(0, 8).toUpperCase(), b.client_ref || '', b.shipper_name || '', b.receiver_name, { value: String(b.phone || ''), type: String }, b.address, b.city, b.service || '', n(b.weight_kg), n(b.length_cm), n(b.width_cm), n(b.height_cm), n(b.chargeable_kg), b.contents || '', n(b.goods_value), b.goods_value ? 'Ya' : 'Tidak'])] }))
    const nm = `booking-vendor-${$('#bfv').value && $('#bfv').value !== '-' ? $('#bfv').value.replace(/\s+/g, '-').toLowerCase() + '-' : ''}${today()}.xlsx`
    await writeExcelFile(sheets).toFile(nm)
    logEv('export.booking_vendor', nm, { baris: L.length, vendor: Object.keys(by).join(', ') })
  }
  $('#bex').onclick = () => (logEv('export.booking_excel', 'Booking Masuk', { baris: list().length, filter: $('#bf').value || 'Semua' }), writeExcelFile([['Tanggal', 'Kode klien', 'Klien', 'No Referensi Klien', 'No Booking', 'Nama Pengirim', 'Nama Penerima', 'Alamat', 'Kota', 'Telepon', 'Berat aktual (kg)', 'Panjang (cm)', 'Lebar (cm)', 'Tinggi (cm)', 'Berat ditagih (kg)', 'Vendor', 'Layanan', 'Isi Barang', 'Nilai barang', 'Estimasi ongkir', 'Status', 'Resi'], ...list().map((b) => [b.created_at.slice(0, 10), b.client_id, cn(b.client_id), b.client_ref || '', 'BK-' + String(b.id).slice(0, 8).toUpperCase(), b.shipper_name || '', b.receiver_name, b.address, b.city, b.phone, Number(b.weight_kg), b.length_cm == null ? null : Number(b.length_cm), b.width_cm == null ? null : Number(b.width_cm), b.height_cm == null ? null : Number(b.height_cm), b.chargeable_kg == null ? null : Number(b.chargeable_kg), b.vendor || '', b.service || '', b.contents || '', b.goods_value == null ? null : Number(b.goods_value), bkEst(b)?.price ?? null, b.status, b.awb || ''])]).toFile(`booking-${today()}.xlsx`))
  $('#m').onclick = async (ev) => {
    const b = ev.target.closest('[data-proc],[data-cancel]')
    if (!b) return
    const id = b.dataset.proc || b.dataset.cancel
    const patch = b.dataset.proc ? { status: 'Diproses', awb: document.querySelector(`[data-bawb="${id}"]`).value.trim() || null } : { status: 'Dibatalkan' }
    const { error } = await S.sb.from('bookings').update(patch).eq('id', id)
    if (error) return tst('Gagal: ' + error.message)
    Object.assign(S.BK.find((x) => x.id === id), patch)
    draw()
  }
  draw()
}

// ---------- Audit log --------------------------------------------------------------------
const TBL = { client_groups: 'grup klien', clients: 'data klien', client_pricing: 'aturan harga klien', client_aliases: 'alias klien', profiles: 'akun', shipments: 'kiriman', shipment_costs: 'biaya & keuntungan kiriman', invoices: 'invoice', payments: 'pembayaran', bookings: 'booking', tickets: 'tiket', ticket_messages: 'pesan tiket', vendor_reports: 'laporan vendor' }
const OPS = { insert: 'menambah', update: 'mengubah', delete: 'menghapus' }
const EVT = { 'auth.login': 'Masuk (login)', 'auth.logout': 'Keluar (logout)', 'auth.password_change': 'Mengganti password sendiri', 'export.excel': 'Ekspor Excel', 'export.csv': 'Salin CSV', 'export.booking_excel': 'Ekspor Excel booking', 'export.audit_excel': 'Ekspor Excel audit log', 'download.invoice_pdf': 'Unduh PDF invoice', 'view.payment_proof': 'Melihat bukti bayar', 'import.vendor_report': 'Impor laporan vendor', 'invoice.approve': 'Klien menyetujui invoice', 'payment.submit': 'Klien mengirim bukti bayar', 'payment.verify': 'Verifikasi pembayaran', 'account.create': 'Membuat akun', 'account.invite': 'Mengundang akun', 'account.set_password': 'Mengganti password akun', 'account.set_email': 'Mengganti email login akun' }
const actLabel = (a) => { const [t, op] = String(a).split('.'); return EVT[a] || (TBL[t] && OPS[op] ? `${OPS[op][0].toUpperCase() + OPS[op].slice(1)} ${TBL[t]}` : a) }
const actKind = (a) => (/^(auth)\./.test(a) ? 'in' : /^(export|download|view)\./.test(a) ? 'wa' : /\.delete$/.test(a) ? 'er' : 'ok')
const val = (v) => (v === null || v === undefined ? '–' : typeof v === 'object' ? JSON.stringify(v) : String(v))
const summary = (x) => {
  const d = x.detail || {}
  if (d.before && d.after) return Object.keys(d.after).slice(0, 3).map((k) => `${k}: ${val(d.before[k])} → ${val(d.after[k])}`).join(' · ') + (Object.keys(d.after).length > 3 ? ' …' : '')
  if (d.after || d.before) return Object.entries(d.after || d.before).filter(([, v]) => v !== null && v !== '').slice(0, 3).map(([k, v]) => `${k}: ${val(v)}`).join(' · ') + ' …'
  return Object.entries(d).slice(0, 4).map(([k, v]) => `${k}: ${val(v)}`).join(' · ')
}
let AU = [], auDone = false
const auQuery = (from) => {
  let q = S.sb.from('audit_log').select('*').order('at', { ascending: false }).order('id', { ascending: false })
  const who = $('#af-who')?.value, kind = $('#af-kind')?.value, d1 = $('#af-d1')?.value, d2 = $('#af-d2')?.value, t = $('#af-q')?.value.trim()
  if (who) q = q.eq('actor_email', who)
  if (kind === 'auth') q = q.like('action', 'auth.%')
  if (kind === 'out') q = q.or('action.like.export.%,action.like.download.%,action.like.view.%')
  if (kind === 'data') q = q.or('action.like.%.insert,action.like.%.update,action.like.%.delete')
  if (kind && kind.startsWith('t:')) q = q.like('action', kind.slice(2) + '.%')
  if (d1) q = q.gte('at', d1 + 'T00:00:00+07:00')
  if (d2) q = q.lte('at', d2 + 'T23:59:59+07:00')
  if (t) q = q.ilike('target', '%' + t.replace(/[%_,()]/g, '') + '%')
  return q.range(from, from + 499)
}
V.au = () => `<div class="note">Semua yang dijalankan setiap akun: login, perubahan data (dengan nilai sebelum dan sesudah), unduhan, dan ekspor. Catatan ini tidak bisa diubah atau dihapus dari aplikasi. Klik baris untuk melihat rinciannya.</div><div class="c"><div class="tools"><select id="af-who"><option value="">Semua akun</option>${M.profiles.filter((p) => p.email).map((p) => `<option value="${e(p.email)}">${e(p.email)}</option>`).join('')}</select><select id="af-kind"><option value="">Semua aktivitas</option><option value="auth">Login / logout</option><option value="data">Perubahan data</option><option value="out">Unduh, ekspor, lihat file</option>${Object.entries(TBL).map(([k, v]) => `<option value="t:${k}">Perubahan ${v}</option>`).join('')}</select><label class="mu">Dari <input type="date" id="af-d1"></label><label class="mu">Sampai <input type="date" id="af-d2"></label><input id="af-q" placeholder="Cari resi / invoice / target"><button class="btn s" id="af-go">Terapkan</button><button class="btn s" id="af-ex">⬇ Ekspor Excel</button><span id="af-n" class="mu"></span></div><div class="tw"><table><thead><tr><th>Waktu</th><th>Akun</th><th>Aktivitas</th><th>Target</th><th>Rincian</th></tr></thead><tbody id="atb"><tr><td colspan="5" style="color:var(--mu)">Memuat...</td></tr></tbody></table></div><p><button class="btn s" id="af-more" hidden>Muat 500 lagi</button></p></div>`
const auRow = (x, i) => `<tr class="au" data-au="${i}" style="cursor:pointer"><td>${new Date(x.at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'medium' })}</td><td>${e(x.actor_email || (x.actor_role === 'sistem' ? 'Sistem' : x.actor || '–'))}${x.actor_role && x.actor_role !== 'sistem' ? ` <small style="color:var(--mu)">${e(x.actor_role === 'master' ? 'admin' : x.actor_role === 'group' ? 'grup' : 'klien')}</small>` : ''}</td><td><span class="b ${actKind(x.action)}">${e(actLabel(x.action))}</span></td><td>${e(x.target || '')}</td><td style="white-space:normal;max-width:420px;color:var(--mu);font-size:12px">${e(summary(x))}</td></tr>`
I.au = async () => {
  const load = async (more) => {
    if (!more) { AU = []; auDone = false }
    const { data, error } = await auQuery(AU.length)
    if (!$('#atb')) return
    if (error) return ($('#atb').innerHTML = `<tr><td colspan="5" class="err">Gagal memuat: ${e(error.message)}</td></tr>`)
    AU.push(...data); auDone = data.length < 500
    $('#atb').innerHTML = AU.map(auRow).join('') || '<tr><td colspan="5" style="color:var(--mu)">Tidak ada catatan.</td></tr>'
    $('#af-n').textContent = AU.length + ' catatan' + (auDone ? '' : '+')
    $('#af-more').hidden = auDone
  }
  $('#af-go').onclick = () => load(false)
  ;['#af-who', '#af-kind', '#af-d1', '#af-d2'].forEach((s) => ($(s).onchange = () => load(false)))
  $('#af-q').onkeydown = (ev) => { if (ev.key === 'Enter') load(false) }
  $('#af-more').onclick = () => load(true)
  $('#af-ex').onclick = async () => {
    await writeExcelFile([['Waktu', 'Akun', 'Peran', 'Aktivitas', 'Kode aksi', 'Target', 'Rincian', 'Detail lengkap (JSON)'], ...AU.map((x) => [new Date(x.at).toLocaleString('id-ID'), x.actor_email || '', x.actor_role || '', actLabel(x.action), x.action, x.target || '', summary(x), JSON.stringify(x.detail ?? {})])]).toFile(`audit-log-${today()}.xlsx`)
    logEv('export.audit_excel', 'Audit Log', { baris: AU.length })
  }
  $('#atb').onclick = (ev) => {
    const r = ev.target.closest('tr[data-au]')
    if (!r) return
    const x = AU[+r.dataset.au], d = x.detail || {}
    const keys = [...new Set(Object.keys(d.before || {}).concat(Object.keys(d.after || {})))]
    $('#dr').innerHTML = `<button class="x">×</button><h3>${e(actLabel(x.action))}</h3><p>${new Date(x.at).toLocaleString('id-ID', { dateStyle: 'full', timeStyle: 'medium' })}<br>Oleh: <b>${e(x.actor_email || 'Sistem')}</b>${x.actor_role ? ' (' + e(x.actor_role) + ')' : ''}<br>Target: ${e(x.target || '–')}<br><small style="color:var(--mu)">Kode aksi: ${e(x.action)}</small></p>` +
      (keys.length ? `<div class="tw"><table style="min-width:0"><tr><th>Kolom</th>${d.before ? '<th>Sebelum</th>' : ''}${d.after ? '<th>Sesudah</th>' : ''}</tr>${keys.map((k) => `<tr><td>${e(k)}</td>${d.before ? `<td style="white-space:normal">${e(val(d.before[k]))}</td>` : ''}${d.after ? `<td style="white-space:normal"><b>${e(val(d.after[k]))}</b></td>` : ''}</tr>`).join('')}</table></div>`
        : `<div class="tw"><table style="min-width:0">${Object.entries(d).map(([k, v]) => `<tr><td>${e(k)}</td><td style="white-space:normal">${e(val(v))}</td></tr>`).join('') || '<tr><td style="color:var(--mu)">Tidak ada rincian.</td></tr>'}</table></div>`)
    $('#dr').classList.add('o')
  }
  load(false)
}

export { mapShip, mapInv, again, costRow, insSell }

// ---------- Ubah klien pemilik resi (laci resi, khusus master) -------------------------------------
X.shipAdmin = async (d, dr) => {
  // Pindah pemilik menghitung ulang biaya internal: khusus admin penuh.
  if (isStaff()) return
  const box = document.createElement('div')
  box.className = 'c'
  box.style.margin = '14px 0'
  box.innerHTML = `<h3>Ubah klien pemilik resi</h3><p style="color:var(--mu);margin-top:0">Untuk resi yang salah posting. Tercatat di Audit Log.</p><div id="ow-inv" style="color:var(--mu)">Memeriksa invoice...</div>
    <div class="tools"><select id="ow-cl">${S.CL.map((c) => `<option value="${e(c.id)}"${c.id === d.cl ? ' selected' : ''}>${e(c.nama)} · ${e(c.id)}</option>`).join('')}</select>
    <label style="color:var(--mu)">Harga klien Rp <input type="number" id="ow-pr" min="0" step="100" value="${d.cost}" style="width:120px"></label><span id="ow-tot" style="color:var(--mu)"></span><button class="btn s" id="ow-calc" title="Hitung dari biaya vendor + markup klien baru">Hitung ulang</button><button class="btn" id="ow-go" disabled>Simpan perubahan</button></div><p id="ow-msg" style="color:var(--mu);margin:0"></p>`
  const h3 = dr.querySelector('h3')
  h3.nextElementSibling.after(box)
  const { data: li } = await S.sb.from('invoice_lines').select('invoice_id, invoices(invoice_no,status)').eq('awb', d.awb)
  const inv = (li || []).map((l) => (Array.isArray(l.invoices) ? l.invoices[0] : l.invoices)).filter((x) => x && !['Dibatalkan', 'Direvisi'].includes(x.status))
  const pub = inv.filter((x) => x.status !== 'Draft'), drf = inv.filter((x) => x.status === 'Draft')
  const lock = pub.length > 0
  $('#ow-inv').innerHTML = lock ? `<span class="b er">Terkunci</span> Resi ini sudah ada di invoice terbit ${pub.map((x) => '<b>' + e(x.invoice_no) + '</b>').join(', ')}. Minta/buat revisi invoice atau batalkan invoice dulu, baru pindahkan klien.` : drf.length ? `<span class="b wa">Perhatian</span> Resi ini ada di draft ${drf.map((x) => e(x.invoice_no)).join(', ')}. Setelah dipindah, hapus draft itu lalu buat ulang.` : 'Resi belum masuk invoice, aman dipindahkan.'
  const sel = $('#ow-cl'), pr = $('#ow-pr'), go = $('#ow-go')
  const insTo = () => (d.insc > 0 ? insSell(sel.value, d.vendor, d.insc, d.nv) : d.insf || 0)
  const chk = () => { const ex = insTo() + (d.pkf || 0); $('#ow-tot').innerHTML = ex ? `+ asuransi/packing ${rp(ex)} = <b>total ke klien ${rp((Number(pr.value) || 0) + ex)}</b>` : ''; go.disabled = lock || (sel.value === d.cl && Math.round(Number(pr.value)) === d.cost) || !(Number(pr.value) > 0) }
  const xd = { vc: d.vc, rk: d.rk, fw: d.fw, dst: d.dst, w: d.w, vendor: d.vendor, svc: d.svc, awb: d.awb, ...idxParts(d) }
  const qx = () => priceFor(sel.value, xd)
  sel.onchange = () => { const q = qx(); if (q.price) { pr.value = q.price; $('#ow-msg').textContent = `Harga klien dihitung otomatis (${q.how}): ${rp(q.price)}. Boleh diubah manual.` } else $('#ow-msg').textContent = `Harga tidak bisa dihitung otomatis (${q.how || 'aturan harga belum ada'}). Isi harga klien manual.`; chk() }
  pr.oninput = chk
  $('#ow-calc').onclick = () => { const q = qx(); if (q.price) { pr.value = q.price; chk() } else tst(`Tidak bisa dihitung otomatis (${q.how}). Isi harga manual.`) }
  chk()
  go.onclick = async () => {
    go.disabled = true
    const price = Math.round(Number(pr.value)), to = sel.value
    const insNew = insTo()
    let r = await S.sb.from('shipments').update({ client_id: to, client_price: price, insurance_fee: insNew, updated_at: new Date().toISOString() }).eq('awb', d.awb)
    if (r.error) { go.disabled = false; return tst('Gagal: ' + r.error.message) }
    if (d.vc != null) {
      r = await S.sb.from('shipment_costs').update({ ...costRow(to, xd, price), insurance_cost: d.insc || 0 }).eq('awb', d.awb)
      if (r.error) tst('Klien sudah dipindah, tapi biaya internal gagal diperbarui: ' + r.error.message)
    }
    await logEv('import.owner_change', d.awb, { dari: d.cl, ke: to, harga_lama: d.cost, harga_baru: price })
    tst(`${d.awb} dipindah ke ${cn(to)}`)
    $('#dr').classList.remove('o')
    await M.reload()
  }
}

// ---------- Keuntungan bersih (khusus pemilik) --------------------------------------------------
let NP = { from: '', to: '', rows: null, err: '' }
V.np = () => {
  if (!isOwner()) return '<div class="c">Khusus pemilik.</div>'
  const ms = months()
  if (!NP.from) { NP.from = ms[0] + '-01'; NP.to = ymBounds(ms[0])[1] }
  const R = NP.rows || [], S_ = (k) => R.reduce((a, r) => a + Number(r[k] || 0), 0)
  const net = S_('net_profit'), om = S_('omzet') - S_('titipan')
  const k = (t, v, c) => `<div class="c kpi"><small>${t}</small><div style="font-size:20px${c ? ';color:var(--' + c + ')' : ''}">${v}</div></div>`
  return `<div class="note">🔒 Hanya terlihat oleh akun pemilik. Admin tim dan klien tidak bisa membuka tab ini maupun datanya (ditolak di server). Keuntungan bersih = harga kita − biaya vendor − cashback dipotong − pajak vendor 1,1% − dampak diskon invoice ke harga asli + selisih asuransi − biaya e-Meterai. Asuransi: biaya vendor Lion 0,27%, ID Express 0,2%, Sicepat 0,25%, dijual 0,3% (Jannah Firdaus tetap harga asli vendor). e-Meterai: biaya Rp12.000, dibayar klien Rp10.000 (selisih Rp2.000; Rp12.000 bila ditanggung penuh). Titipan hanya diteruskan.</div>
  <div class="c"><div class="tools"><label class="mu">Dari <input type="date" id="np1" value="${NP.from}"></label><label class="mu">Sampai <input type="date" id="np2" value="${NP.to}"></label><select id="npm"><option value="">Pilih bulan…</option>${ms.map((m) => `<option value="${m}">${MNS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}</option>`).join('')}</select><button class="btn s" id="npg">Tampilkan</button><button class="btn s" id="npx">⬇ Ekspor Excel</button></div>
  ${NP.err ? `<p class="err">${e(NP.err)}</p>` : NP.rows ? `<div class="g" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin:12px 0">${k('Resi', S_('resi').toLocaleString('id-ID'))}${k('Omzet (tanpa titipan)', rp(om))}${k('Biaya vendor', rp(S_('vendor_cost')))}${k('Cashback dipotong', rp(S_('cashback_cut')))}${k('Pajak vendor 1,1%', rp(S_('vendor_tax')))}${k('Dampak diskon', rp(S_('discount_impact')))}${k('Untung asuransi', rp(S_('insurance_profit')), 'ok')}${k('Biaya e-Meterai (' + S_('meterai_count') + ' meterai)', rp(S_('meterai_cost')))}${k('Keuntungan bersih', rp(net), net >= 0 ? 'ok' : 'er')}${k('Margin bersih', om ? ((net / om) * 100).toFixed(1).replace('.', ',') + '%' : '–')}</div>
  <div class="tw"><table><tr><th>Bulan</th><th>Klien</th><th>Resi</th><th>Ditagih (termasuk titipan)</th><th>Titipan</th><th>Biaya vendor</th><th>Cashback</th><th>Pajak 1,1%</th><th>Diskon</th><th>Asuransi ditagih</th><th>Asuransi vendor</th><th>Untung asuransi</th><th>e-Meterai</th><th>Keuntungan bersih</th></tr>${R.map((r) => `<tr><td>${e(r.ym)}</td><td>${e(r.client_name || r.client_id)}</td><td>${r.resi}</td><td>${rp(r.omzet)}</td><td>${rp(r.titipan)}</td><td>${rp(r.vendor_cost)}</td><td>${rp(r.cashback_cut)}</td><td>${rp(r.vendor_tax)}</td><td>${rp(r.discount_impact)}</td><td>${rp(r.insurance_billed || 0)}</td><td>${rp(r.insurance_cost || 0)}</td><td>${rp(r.insurance_profit || 0)}</td><td>${rp(r.meterai_cost || 0)}</td><td><b style="color:var(--${Number(r.net_profit) >= 0 ? 'ok' : 'er'})">${rp(r.net_profit)}</b></td></tr>`).join('') || '<tr><td colspan="14" style="color:var(--mu)">Tidak ada data di periode ini.</td></tr>'}</table></div>` : '<p class="mu">Memuat…</p>'}</div>`
}
const MNS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
async function npLoad() {
  const { data, error } = await S.sb.rpc('owner_profit_summary', { p_from: NP.from, p_to: NP.to })
  NP.err = error ? (/owner_profit_summary|function/i.test(error.message) && !/Khusus/.test(error.message) ? 'Jalankan SQL 0016, 0017, lalu 0018 dulu.' : error.message) : ''
  NP.rows = error ? [] : (data || []).filter((r) => /^KTDEMO/i.test(r.client_id || '') === !!M.demo?.())
  if (!error) logEv('view.owner_profit', `${NP.from}..${NP.to}`, { baris: NP.rows.length })
  again()
}
I.np = () => {
  if (!isOwner()) return
  $('#npm').onchange = () => { const m = $('#npm').value; if (!m) return; const [a, b] = ymBounds(m); $('#np1').value = a; $('#np2').value = b }
  $('#npg').onclick = () => { NP.from = $('#np1').value; NP.to = $('#np2').value; NP.rows = null; again(); npLoad() }
  $('#npx').onclick = async () => {
    if (!NP.rows?.length) return tst('Tampilkan data dulu')
    const H = ['Bulan', 'Kode klien', 'Klien', 'Resi', 'Ditagih (termasuk titipan)', 'Titipan', 'Biaya vendor', 'Cashback dipotong', 'Pajak vendor 1,1%', 'Dampak diskon', 'Asuransi ditagih', 'Asuransi vendor', 'Untung asuransi', 'Jumlah e-Meterai', 'Biaya e-Meterai bersih', 'Keuntungan bersih']
    const nm = `keuntungan-bersih-${NP.from}-sd-${NP.to}.xlsx`
    await writeExcelFile([H, ...NP.rows.map((r) => [r.ym, r.client_id, r.client_name || '', Number(r.resi), Number(r.omzet), Number(r.titipan), Number(r.vendor_cost), Number(r.cashback_cut), Number(r.vendor_tax), Number(r.discount_impact), Number(r.insurance_billed || 0), Number(r.insurance_cost || 0), Number(r.insurance_profit || 0), Number(r.meterai_count || 0), Number(r.meterai_cost || 0), Number(r.net_profit)])]).toFile(nm)
    logEv('export.owner_profit', nm, { baris: NP.rows.length })
  }
  if (!NP.rows && !NP.err) npLoad()
}

// Cek Ongkir dan Kalkulator Internal disatukan di admin (user 2026-12-12): tab "Cek Ongkir" memakai versi kalkulator.
// Portal klien tidak memuat file ini, jadi Cek Ongkir klien tetap seperti sebelumnya.
// Staf memakai Cek Ongkir versi klien (harga jual akun klien saja, tanpa biaya vendor/margin).
// Mode demo (presentasi ke calon klien) juga memakai versi klien: harga publish, tanpa kolom internal.
{ const cv = () => isStaff() || !!M.demo?.(), vOk = V.ok, iOk = I.ok; V.ok = () => (cv() ? vOk() : V.kl()); I.ok = () => (cv() ? iOk() : I.kl()) }
