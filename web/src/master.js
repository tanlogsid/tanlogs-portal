// Bagian khusus master (hanya dibundel di admin.html): kolom internal, Top klien,
// Laporan Vendor, Master Klien, Kalkulator Internal, Booking masuk, Audit log,
// penerbitan invoice dan verifikasi pembayaran. Disalin dari dashboard HTML asli.
import { readSheet } from 'read-excel-file/browser'
import writeExcelFile from 'write-excel-file/browser'
import { live, logEv, $, e, rp, fd, S, X, V, I, VN, ST, IST, VM, STD, INS, go, again, cn, bars, ag, tp5, tst, calc, mo2, months, ymBounds, today, mapShip, mapInv, bd } from './ui.js'

// Data internal master (tidak pernah dimuat di portal klien).
export const M = { pricing: {}, aliases: {}, groups: [], profiles: [], reload: null }

// ---------- perhitungan harga (sama dengan dashboard asli) ------------------------------
const c100 = (x) => Math.ceil(Math.round(x * 100) / 100 / 100 - 1e-12) * 100
const rc = (d, Mk, K) => {
  let o, t
  if (d.kp) { const m = 1 + d.mk * Mk, A = c100(d.rk * m), B = c100(d.fw * m); o = A + B; t = K && d.kom > 0 && d.kom < 1 ? c100(d.kom * A) + c100(d.kom * B) : 0 }
  else { o = d.pub ? Math.round(d.vc + (d.b - d.vc) * Mk) : Math.round(d.b * (1 + d.mk * Mk)); t = K && d.kom > 0 && d.kom < 1 ? Math.round(o / (1 - d.kom)) - o : 0 }
  d.ours = o; d.tt = t; d.cost = o + d.tt; d.ko = K ? d.pk * Math.max(o - d.vc, 0) : 0; d.pf = o - d.vc - d.ko; d.mg = o ? d.pf / o : 0; d.px = Math.round(d.vc * 0.011); d.pn = d.pf - d.px
}
// Saklar "Ambil markup / Ambil cashback" = simulasi di layar (harga di database tidak berubah).
const TG = {}
let MB = 'HARGA KLIEN'
X.enrich = (d, r) => {
  const c = (Array.isArray(r.shipment_costs) ? r.shipment_costs[0] : r.shipment_costs) || {}
  d.vc = Number(c.vendor_cost) || 0
  if (c.base_rate != null) {
    Object.assign(d, { b: Number(c.base_rate), mk: Number(c.markup_rate) || 0, kom: Number(c.cashback_rate) || 0, pk: Number(c.profit_cut_rate) || 0, pub: c.publish_rate ? 1 : 0, rk: Number(c.rate_kirim) || 0, fw: Number(c.forward_fee) || 0, kp: c.special_rule_hkm ? 1 : 0, sim: true })
    const g = TG[d.cl] || { M: 1, K: 1 }
    rc(d, g.M, g.K)
  } else {
    d.ours = Number(c.our_price) || d.cp; d.tt = Number(c.titipan) || 0; d.ko = Number(c.cashback_cut) || 0; d.pf = Number(c.profit) || d.ours - d.vc - d.ko
    d.mg = d.ours ? d.pf / d.ours : 0; d.px = Math.round(d.vc * 0.011); d.pn = d.pf - d.px
  }
}
X.th = () => '<th>Titipan</th><th>Biaya vendor</th><th>Keuntungan kotor</th><th>Cashback (pengurang)</th><th>Keuntungan setelah cashback</th><th>Pajak vendor 1,1%</th><th>Keuntungan bersih</th><th>Margin bersih</th>'
X.row = (d) => `<td>${rp(d.tt)}</td><td>${rp(d.vc)}</td><td>${rp(d.pf + d.ko)}</td><td>${d.ko ? '−' + rp(d.ko) : '–'}</td><td>${rp(d.pf)}</td><td>${rp(d.px)}</td><td><b>${rp(d.pn)}</b></td><td>${d.ours ? ((d.pn / d.ours) * 100).toFixed(1) : 0}%</td>`
X.xr = (d) => ({ 'Titipan cashback': d.tt, 'Biaya vendor': d.vc, 'Keuntungan kotor': d.pf + d.ko, 'Cashback (pengurang)': d.ko, 'Keuntungan setelah cashback': d.pf, 'Pajak vendor 1,1%': d.px, 'Keuntungan bersih': d.pn, 'Margin bersih %': d.ours ? +((d.pn / d.ours) * 100).toFixed(2) : 0 })
X.tabs = [['vd', 'Laporan Vendor'], ['mk', 'Master Klien'], ['kl', 'Kalkulator Internal'], ['bk', 'Booking Masuk'], ['au', 'Audit Log']]

X.tp = () => {
  const rv = ag((d) => d.cost), mg = ag((d) => d.cost * d.mg), vc = ag((d) => d.cost * (1 - d.mg)), dl = ag((d) => (d.st === 5 ? 1 : 0)), n = ag(() => 1), is = ag((d) => (d.issue ? 1 : 0)), K = Object.keys(n)
  const jt = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(v / 1e6).toFixed(2)]))
  const mk = Object.fromEntries(K.map((k) => [k, vc[k] ? +((mg[k] / vc[k]) * 100).toFixed(1) : 0])), pf = Object.fromEntries(K.map((k) => [k, Math.round((dl[k] / n[k]) * 100)]))
  return `<div class="c"><h3>🔒 Top klien (jumlah kiriman)</h3>${bars(tp5(n))}</div><div class="c"><h3>🔒 Top klien (omzet, Rp juta)</h3>${bars(tp5(jt(rv)))}</div><div class="c"><h3>🔒 Top margin (Rp juta)</h3>${bars(tp5(jt(mg)))}</div><div class="c"><h3>🔒 Top markup (%)</h3>${bars(tp5(mk))}</div><div class="c"><h3>🔒 Top performa klien (% terkirim)</h3>${bars(tp5(pf))}</div><div class="c"><h3>🔒 Klien paling banyak kendala</h3>${bars(tp5(is))}</div>`
}

// ---------- Invoice (master) ---------------------------------------------------------------------
const nextInvoiceNo = (client_id, end) => {
  const base = `INV-TAN-${end.slice(2, 4)}${end.slice(5, 7)}-${client_id.slice(-3)}`
  const n = S.INV.filter((x) => x.no.startsWith(base)).length + 1
  return `${base}-${String(n).padStart(2, '0')}`
}
X.ivStatusCell = (x) => `<select data-s="${e(x.id)}">${IST.map((s) => `<option${s === x.st ? ' selected' : ''}>${s}</option>`).join('')}</select>`
X.ivTop = () => {
  const waiting = S.PAY.filter((p) => p.status === 'Menunggu Verifikasi'), ml = (m) => { const [y, mm] = m.split('-'); return ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][mm - 1] + ' ' + y }
  const rv = S.INV.filter((x) => x.st === 'Revisi Diminta')
  return (rv.length ? `<div class="c" style="margin-top:14px;border-color:var(--er)"><h3>Permintaan revisi dari klien (${rv.length})</h3><div class="tw"><table><tr><th>No Invoice</th><th>Klien</th><th>Total</th><th>Diminta</th><th>Catatan klien</th></tr>${rv.map((x) => `<tr class="r" data-i="${e(x.id)}"><td><b>${e(x.no)}</b></td><td>${e(cn(x.cl))}</td><td>${rp(x.tot)}</td><td>${fd(x.rat)}</td><td style="white-space:normal">${e(x.rnote)}</td></tr>`).join('')}</table></div><p style="color:var(--mu);margin-bottom:0">Klik baris untuk menerbitkan revisi atau menolak permintaan.</p></div>` : '') + `<div class="c" style="margin-top:14px"><h3>Terbitkan invoice manual</h3><p style="color:var(--mu);margin-top:0">Berdasarkan rekap periode. Pilih "Minta persetujuan klien" agar klien menekan tombol Setuju di menu Tagihan, atau "Langsung tagih".</p><div class="tools"><select id="mc">${S.CL.map((c) => `<option value="${e(c.id)}"${c.id === S.U.cl ? ' selected' : ''}>${e(c.nama)}</option>`).join('')}</select><select id="mp">${months().map((m) => `<option value="${m}">${ml(m)}</option>`).join('')}</select><select id="ms"><option value="Menunggu Persetujuan">Minta persetujuan klien</option><option value="Menunggu Pembayaran">Langsung tagih</option></select><label style="color:var(--mu)">PDF (opsional) <input type="file" id="mpdf" accept=".pdf"></label><button class="btn" id="mi">Terbitkan Invoice</button></div><p id="mir" style="color:var(--mu);margin:0"></p></div>
  <div class="c" style="margin-top:14px"><h3>Bukti bayar menunggu verifikasi (${waiting.length})</h3><div class="tw"><table><tr><th>Tanggal</th><th>Klien</th><th>Invoice</th><th>Jumlah</th><th>Bukti</th><th></th></tr>${waiting.map((p) => `<tr><td>${fd(p.submitted_at)}</td><td>${e(cn(p.client_id))}</td><td>${e(S.INV.find((i) => i.id === p.invoice_id)?.no ?? '')}</td><td>${rp(p.amount)}</td><td><button class="btn s" data-proof="${e(p.id)}">Lihat</button></td><td><button class="btn" data-acc="${e(p.id)}">Terima</button> <button class="btn s" data-rej="${e(p.id)}">Tolak</button></td></tr>`).join('') || '<tr><td colspan="6" style="color:var(--mu)">Tidak ada.</td></tr>'}</table></div></div>`
}
// Laci invoice (master): terbitkan revisi atau tolak permintaan revisi.
X.invAdmin = (v) => {
  if (!['Revisi Diminta', 'Menunggu Persetujuan', 'Menunggu Pembayaran', 'Jatuh Tempo'].includes(v.st)) return ''
  const re = calc(mo2(v.cl, v.ym), v.cl)
  return `<div class="c" style="margin:10px 0"><h3>Terbitkan revisi</h3><p style="color:var(--mu);margin-top:0">Invoice ini akan berstatus Direvisi dan diganti nomor baru ${e(nextInvoiceNo(v.cl, v.pe))}. Total dihitung ulang dari data kiriman saat ini: <b>${rp(re)}</b>. Ubah jika perlu.</p>
    <div class="tools"><label style="color:var(--mu)">Total baru<br><input type="number" id="rv-tot" value="${re}" min="0" style="width:160px"></label><label style="color:var(--mu)">Status<br><select id="rv-st"><option value="Menunggu Persetujuan">Minta persetujuan klien</option><option value="Menunggu Pembayaran">Langsung tagih</option></select></label><label style="color:var(--mu)">PDF (opsional)<br><input type="file" id="rv-pdf" accept=".pdf"></label></div>
    <textarea id="rv-msg" placeholder="Catatan untuk klien (mis. harga resi X sudah dikoreksi)"></textarea><p><button class="btn" id="rv-go">Terbitkan revisi</button></p>
    ${v.st === 'Revisi Diminta' ? '<p><button class="btn s" id="rv-no">Tolak permintaan revisi (pakai catatan di atas sebagai alasan)</button></p>' : ''}</div>`
}
X.invAdminInit = (v, reopen) => {
  const go_ = $('#rv-go')
  if (!go_) return
  go_.onclick = async () => {
    const total = Math.round(Number($('#rv-tot').value)), msg = $('#rv-msg').value.trim()
    if (!(total > 0)) return tst('Isi total baru')
    go_.disabled = true
    const invoice_no = nextInvoiceNo(v.cl, v.pe)
    let pdf_path = null
    const f = $('#rv-pdf').files[0]
    if (f) {
      pdf_path = `${v.cl}/${invoice_no}.pdf`
      const up = await S.sb.storage.from('invoices').upload(pdf_path, f, { contentType: 'application/pdf', upsert: true })
      if (up.error) { go_.disabled = false; return tst('Upload PDF gagal: ' + up.error.message) }
    }
    // Tandai invoice lama dulu supaya tidak ada dua invoice berlaku untuk periode yang sama.
    const o = await S.sb.from('invoices').update({ status: 'Direvisi', revision_reply: msg || 'Diganti dengan ' + invoice_no }).eq('id', v.id)
    if (o.error) { go_.disabled = false; return tst('Gagal: ' + o.error.message) }
    const c = S.CL.find((x) => x.id === v.cl), due = new Date(Date.now() + (c?.top || 14) * 864e5).toISOString().slice(0, 10)
    const { data, error } = await S.sb.from('invoices').insert({ invoice_no, client_id: v.cl, period_start: v.ps, period_end: v.pe, total, service_charge: !!S.SC[v.cl], status: $('#rv-st').value, due_date: due, pdf_path, created_by: S.me.id, replaces: v.id, revision_reply: msg || null }).select().single()
    if (error) {
      await S.sb.from('invoices').update({ status: v.st }).eq('id', v.id)
      go_.disabled = false
      return tst('Gagal menerbitkan revisi: ' + error.message)
    }
    v.st = 'Direvisi'; v.rreply = msg || 'Diganti dengan ' + invoice_no
    S.INV.unshift(mapInv(data))
    tst('Revisi ' + invoice_no + ' diterbitkan')
    go('iv'); reopen()
  }
  const no = $('#rv-no')
  if (no) no.onclick = async () => {
    const msg = $('#rv-msg').value.trim()
    if (msg.length < 5) return tst('Tulis alasan penolakan di kotak catatan')
    const back = v.approved ? 'Menunggu Pembayaran' : 'Menunggu Persetujuan'
    const { error } = await S.sb.from('invoices').update({ status: back, revision_reply: msg }).eq('id', v.id)
    if (error) return tst('Gagal: ' + error.message)
    v.st = back; v.rreply = msg
    tst('Permintaan revisi ditolak')
    go('iv'); reopen()
  }
}
X.ivInit = () => {
  const preview = () => {
    const cl = $('#mc').value, m = $('#mp').value, l = mo2(cl, m), dup = S.INV.find((x) => x.cl === cl && x.ym === m && live(x))
    $('#mir').innerHTML = dup ? `Sudah ada invoice <b>${e(dup.no)}</b> untuk periode ini.` : `${l.length} kiriman · total <b>${rp(calc(l, cl))}</b>${S.SC[cl] ? ' (termasuk service charge 1,1%)' : ''} · nomor ${e(nextInvoiceNo(cl, ymBounds(m)[1]))}`
    $('#mi').disabled = !!dup || !l.length
  }
  ;['#mc', '#mp'].forEach((s) => ($(s).onchange = preview))
  preview()
  $('#mi').onclick = async () => {
    const cl = $('#mc').value, m = $('#mp').value, [ps, pe] = ymBounds(m), c = S.CL.find((x) => x.id === cl)
    const invoice_no = nextInvoiceNo(cl, pe), total = calc(mo2(cl, m), cl)
    $('#mi').disabled = true
    let pdf_path = null
    const f = $('#mpdf').files[0]
    if (f) {
      pdf_path = `${cl}/${invoice_no}.pdf`
      const up = await S.sb.storage.from('invoices').upload(pdf_path, f, { contentType: 'application/pdf', upsert: true })
      if (up.error) { $('#mi').disabled = false; return tst('Upload PDF gagal: ' + up.error.message) }
    }
    const due = new Date(Date.now() + (c?.top || 14) * 864e5).toISOString().slice(0, 10)
    const { data, error } = await S.sb.from('invoices').insert({ invoice_no, client_id: cl, period_start: ps, period_end: pe, total, service_charge: !!S.SC[cl], status: $('#ms').value, due_date: due, pdf_path, created_by: S.me.id }).select().single()
    if (error) { $('#mi').disabled = false; return tst('Gagal: ' + error.message) }
    S.INV.unshift(mapInv(data))
    tst('Invoice ' + invoice_no + ' diterbitkan')
    go('iv')
  }
}
document.addEventListener('change', async (ev) => {
  if (!S.U || S.U.role !== 'm') return
  const s = ev.target.closest('select[data-s]')
  if (s) {
    const v = S.INV.find((y) => y.id === s.dataset.s)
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
const LPM = { POD: ['Delivered (POD)', 0], 'STI-DEST': ['Di hub tujuan', 0], 'CARGO SHIP': ['Dalam perjalanan', 0], 'CARGO TRUCK': ['Dalam perjalanan', 0], 'CARGO PLANE': ['Dalam perjalanan', 0], TRANSIT: ['Dalam perjalanan', 0], PICKUP_TRUCKING: ['Dalam perjalanan', 0], DROPOFF_TRUCKING: ['Dalam perjalanan', 0], KONDISPATCH: ['Di gudang asal', 1], HND: ['Kurir mengantar', 0], DEX: ['Gagal antar, diulang', 0], CNX: ['Dibatalkan', 0], 'STT REMOVE': ['Dibatalkan / ditolak', 1] }
// Status Lion Parcel -> status standar (0..5). null = tidak mengubah status.
const LION = { POD: [5], 'STI-DEST': [3], 'CARGO SHIP': [2], 'CARGO TRUCK': [2], 'CARGO PLANE': [2], TRANSIT: [2], PICKUP_TRUCKING: [2], DROPOFF_TRUCKING: [2], STI: [2], KONDISPATCH: [1], BKD: [0], PUP: [0], HND: [4], DEL: [4], DEX: [4, 'Gagal antar, diulang'], CNX: [null, 'Dibatalkan'], 'STT REMOVE': [null, 'Dibatalkan / ditolak'] }
const als = (n) => { const c = M.aliases[String(n).trim().toUpperCase()]; return c ? e(cn(c)) + ' · ' + e(c) : '<span class="b er">Belum ada alias</span>' }
const lpSum = (j) => {
  const n = (f) => j.filter(f).length, cntk = (k) => { const o = {}; j.forEach((r) => { const v = r[k] ?? '-'; o[v] = (o[v] || 0) + 1 }); return Object.entries(o).sort((a, b) => b[1] - a[1]) }
  const tot = j.reduce((a, r) => a + (+r['total amount rate'] || 0), 0), ls = cntk('last status'), sh = cntk('shipper name').slice(0, 20), kp = (l, v) => `<div class="c kpi"><small>${l}</small><div style="font-size:20px">${v}</div></div>`
  return `<h3 style="margin-top:18px">Ringkasan laporan Lion Parcel</h3><div class="g k4">${kp('Jumlah STT', j.length)}${kp('Delivered', n((r) => r['status delivery'] === 'Delivered'))}${kp('On process', n((r) => r['status delivery'] === 'ON PROCESS'))}${kp('Failed', n((r) => r['status delivery'] === 'Failed'))}${kp('Late SLA', n((r) => /Late SLA/.test(r['shipment monitoring'] || '')))}${kp('Total biaya vendor', rp(tot))}</div><div class="g k2" style="margin-top:14px"><div class="c"><h3>Pemetaan status Lion Parcel ke status standar</h3><div class="tw"><table style="min-width:420px"><tr><th>Last status</th><th>Jumlah</th><th>Status standar</th><th></th></tr>${ls.map(([k, c]) => { const m = LPM[k]; return `<tr><td>${e(k)}</td><td>${c}</td><td>${m ? m[0] : 'Belum dipetakan'}</td><td>${m && m[1] ? '<span class="b wa">Mohon konfirmasi</span>' : m ? '<span class="b ok">OK</span>' : '<span class="b er">Baru</span>'}</td></tr>` }).join('')}</table></div></div><div class="c"><h3>Pengirim terbanyak (shipper name = kunci klien)</h3><div class="tw"><table style="min-width:320px"><tr><th>Shipper</th><th>STT</th><th>Klien (kode klien)</th></tr>${sh.map(([k, c]) => `<tr><td>${e(k)}</td><td>${c}</td><td>${als(k)}</td></tr>`).join('')}</table></div></div></div>`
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
const defaultPrice = (client_id, vc) => {
  const p = M.pricing[client_id], m = String(p?.markup_note ?? '').match(/^(\d+(?:[.,]\d+)?)\s*%/)
  if (!p || !/markup/i.test(p.price_basis ?? '') || !m) return null
  return Math.ceil((vc * (1 + Number(m[1].replace(',', '.')) / 100)) / 100) * 100
}
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

V.vd = () => `<div class="note">Pilih vendor untuk melihat pemetaan kolom. Format ID Express dan Sicepat masih sementara sampai laporan aslinya kami terima. Unggah laporan asli vendor (.xlsx), sistem membaca formatnya otomatis. Laporan Lion Parcel bisa langsung disimpan ke database.</div><div class="c"><div class="tools"><select id="vs">${VN.map((v) => `<option>${v}</option>`).join('')}</select><input type="file" id="vf" accept=".xlsx"></div><div id="vr"></div></div><div id="vimp"></div>`
let VRX = null
I.vd = () => {
  const sh = () => { const v = $('#vs').value; $('#vr').innerHTML = `<table><tr><th>Kolom vendor (${v})</th><th>→ Kolom standar TANLOGS</th></tr>${VM[v].map((c, i) => `<tr><td>${c}</td><td>${STD[i]}</td></tr>`).join('')}</table>` }
  $('#vs').onchange = sh
  sh()
  $('#vf').onchange = async (ev) => {
    const f = ev.target.files[0]
    if (!f) return
    let raw
    try { raw = await readSheet(f) } catch { return ($('#vr').innerHTML = '<p class="err">File tidak bisa dibaca. Simpan ulang sebagai .xlsx.</p>') }
    const h = (raw[0] || []).map((x) => String(x ?? '').trim().toLowerCase())
    const j = raw.slice(1).filter((r) => r.some((v) => v !== null && v !== '')).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] instanceof Date ? r[i].toISOString().slice(0, 10) : r[i] ?? undefined])))
    const lion = h.includes('no stt'), v = lion ? (($('#vs').value = 'Lion Parcel'), sh(), 'Lion Parcel') : $('#vs').value, ok = VM[v].filter((c) => h.includes(c.toLowerCase()))
    $('#vr').innerHTML = `<p><span class="b ${ok.length >= 4 ? 'ok' : 'er'}">${ok.length}/${VM[v].length} kolom cocok format ${v}</span> · ${j.length} baris terbaca</p><div class="tw"><table><tr>${VM[v].map((c, i) => `<th>${STD[i]}</th>`).join('')}</tr>${j.slice(0, 8).map((r) => `<tr>${VM[v].map((c) => `<td>${e(r[c.toLowerCase()] ?? '-')}</td>`).join('')}</tr>`).join('')}</table></div>` + (lion ? lpSum(j) : '')
    $('#vimp').innerHTML = lion ? importPreview(f, j) : ''
    const save = $('#vsave')
    if (save) save.onclick = saveVendor
  }
}
function importPreview(file, j) {
  const need = ['no stt', 'booking date', 'destination city name', 'chargeable weight', 'total amount rate', 'last status', 'shipper name']
  const miss = need.filter((n) => !(n in (j[0] || {})))
  if (miss.length) return `<div class="note" style="margin-top:14px;color:var(--er)">Tidak bisa disimpan: kolom tidak ditemukan (${miss.join(', ')}).</div>`
  const byAwb = Object.fromEntries(S.ALL.map((d) => [d.awb, d]))
  const upd = [], add = [], unmatched = {}, unknownSt = {}
  for (const r of j) {
    const awb = String(r['no stt'] ?? '').trim()
    if (!awb) continue
    const last = String(r['last status'] ?? '').trim().toUpperCase(), map = LION[last]
    if (!map) unknownSt[last] = (unknownSt[last] || 0) + 1
    const old = byAwb[awb]
    if (old) {
      const ns = map?.[0]
      if ((ns != null && ns !== old.st) || (map?.[1] && map[1] !== old.issue)) upd.push({ awb, from: old.st, to: ns ?? old.st, issue: map?.[1] ?? old.issue, last })
      continue
    }
    const shipper = String(r['shipper name'] ?? '').trim().toUpperCase(), client_id = M.aliases[shipper]
    if (!client_id) { unmatched[shipper || '(kosong)'] = (unmatched[shipper || '(kosong)'] || 0) + 1; continue }
    const vc = Math.round(Number(r['total amount rate']) || 0)
    add.push({ awb, client_id, ship_date: toDate(r['booking date']) ?? today(), vendor: 'Lion Parcel', destination: String(r['destination city name'] ?? '').trim(), weight_kg: Number(r['chargeable weight']) || null, status: map?.[0] ?? 0, issue: map?.[1] ?? null, vc, price: defaultPrice(client_id, vc), last })
  }
  VRX = { file, upd, add }
  const nUn = Object.values(unmatched).reduce((a, b) => a + b, 0)
  return `<div class="c" style="margin-top:14px"><h3>Simpan ke database</h3>
    <p><span class="b in">${upd.length} status berubah</span> <span class="b ok">${add.length} resi baru</span> ${nUn ? `<span class="b er">${nUn} resi tanpa klien</span>` : ''}</p>
    ${nUn ? `<div class="note" style="color:var(--er)">Shipper belum dikenal (tambahkan alias dulu, lalu upload ulang): ${Object.entries(unmatched).map(([k, n]) => `${e(k)} (${n})`).join(', ')}</div>` : ''}
    ${Object.keys(unknownSt).length ? `<div class="note">Status vendor belum dipetakan, status resi tidak diubah: ${Object.entries(unknownSt).map(([k, n]) => `${e(k)} (${n})`).join(', ')}</div>` : ''}
    ${add.length ? `<h3>Resi baru: cek harga klien</h3><p style="color:var(--mu);margin-top:0">Harga awal = biaya vendor + markup klien, dibulatkan ke atas Rp100. Klien dengan aturan publish rate, cashback, atau aturan khusus HKM wajib diisi manual.</p><div class="tw"><table><tr><th>Resi</th><th>Klien</th><th>Tanggal</th><th>Tujuan</th><th>Berat</th><th>Biaya vendor</th><th>Harga klien</th></tr>${add.map((a, i) => `<tr><td>${e(a.awb)}</td><td>${e(cn(a.client_id))}</td><td>${fd(a.ship_date)}</td><td>${e(a.destination)}</td><td>${e(a.weight_kg)}</td><td>${rp(a.vc)}</td><td><input type="number" min="0" step="100" data-pi="${i}" value="${a.price ?? ''}" placeholder="isi harga" style="width:120px"></td></tr>`).join('')}</table></div>` : ''}
    ${upd.length ? `<h3>Perubahan status</h3><div class="tw"><table><tr><th>Resi</th><th>Status vendor</th><th>Dari</th><th>Ke</th></tr>${upd.slice(0, 300).map((u) => `<tr><td>${e(u.awb)}</td><td>${e(u.last)}</td><td><span class="b ${bd(u.from)}">${ST[u.from]}</span></td><td><span class="b ${bd(u.to)}">${ST[u.to]}</span>${u.issue ? ` <small>${e(u.issue)}</small>` : ''}</td></tr>`).join('')}</table></div>` : ''}
    <p class="err" id="vs-err"></p><button class="btn" id="vsave" ${upd.length + add.length ? '' : 'disabled'}>Simpan ke database</button></div>`
}
async function saveVendor() {
  const { file, upd, add } = VRX
  for (const i of document.querySelectorAll('[data-pi]')) add[i.dataset.pi].price = i.value === '' ? null : Math.round(Number(i.value))
  if (add.some((a) => !(a.price > 0))) return ($('#vs-err').textContent = 'Masih ada resi baru tanpa harga klien.')
  const btn = $('#vsave'); btn.disabled = true; btn.textContent = 'Menyimpan...'
  const path = `${today()}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`
  await S.sb.storage.from('vendor-reports').upload(path, file)
  try {
    for (const part of chunk(add, 500)) {
      let r = await S.sb.from('shipments').insert(part.map((a) => ({ awb: a.awb, client_id: a.client_id, ship_date: a.ship_date, vendor: a.vendor, destination: a.destination, weight_kg: a.weight_kg, client_price: a.price, status: a.status, issue: a.issue })))
      if (r.error) throw r.error
      r = await S.sb.from('shipment_costs').insert(part.map((a) => ({ awb: a.awb, vendor_cost: a.vc, our_price: a.price, titipan: 0, cashback_cut: 0, profit: a.price - a.vc })))
      if (r.error) throw r.error
      r = await S.sb.from('shipment_events').insert(part.map((a) => ({ awb: a.awb, status: a.status, note: a.last })))
      if (r.error) throw r.error
    }
    for (const u of upd) {
      const r = await S.sb.from('shipments').update({ status: u.to, issue: u.issue, updated_at: new Date().toISOString() }).eq('awb', u.awb)
      if (r.error) throw r.error
    }
    for (const part of chunk(upd, 500)) {
      const r = await S.sb.from('shipment_events').insert(part.map((u) => ({ awb: u.awb, status: u.to, note: u.last })))
      if (r.error) throw r.error
    }
    await S.sb.from('vendor_reports').insert({ vendor: 'Lion Parcel', file_path: path, uploaded_by: S.me.id, rows_new: add.length, rows_updated: upd.length, rows_failed: 0 })
    await logEv('import.vendor_report', path, { vendor: 'Lion Parcel', resi_baru: add.length, status_diperbarui: upd.length })
  } catch (err) {
    $('#vs-err').textContent = 'Sebagian gagal disimpan: ' + err.message + '. Upload ulang file yang sama aman; resi yang sudah masuk akan dilewati.'
    btn.disabled = false; btn.textContent = 'Simpan ke database'
    return
  }
  await M.reload()
  go('vd')
  tst(`Tersimpan: ${add.length} resi baru, ${upd.length} status diperbarui.`)
}

// ---------- Master Klien ------------------------------------------------------------------
const profit = () => {
  const ALL = S.ALL, Sm = (f, l = ALL) => l.reduce((s, d) => s + f(d), 0)
  const blk = (t, l) => { const b = Sm((d) => d.cost, l), tt = Sm((d) => d.tt, l), vc = Sm((d) => d.vc, l), ko = Sm((d) => d.ko, l), f = Sm((d) => d.pf, l), px = Sm((d) => d.px, l), pn = Sm((d) => d.pn, l), o = b - tt, base = MB === 'HARGA KLIEN' ? o : vc; return `<tr><td><b>${e(t)}</b></td><td>${l.length}</td><td>${rp(b)}</td><td>${rp(tt)}</td><td>${rp(o)}</td><td>${rp(vc)}</td><td>${rp(o - vc)}</td><td>${ko ? '−' + rp(ko) : '–'}</td><td><b>${rp(f)}</b></td><td>${base ? ((f / base) * 100).toFixed(1) : 0}%</td><td>${rp(px)}</td><td><b>${rp(pn)}</b></td><td><b>${base ? ((pn / base) * 100).toFixed(1) : 0}%</b></td></tr>` }
  return `<div class="c" style="margin-bottom:14px"><h3>Keuntungan sebenarnya TANLOGS</h3><p style="margin-top:0;color:var(--mu)">Total ditagih − titipan cashback (diteruskan ke klien) = pendapatan ongkir. Pendapatan ongkir − biaya vendor = keuntungan kotor. Keuntungan kotor − cashback yang diambil dari keuntungan = keuntungan sebenarnya. Dikurangi pajak vendor 1,1% = keuntungan bersih. Persentase dihitung terhadap pendapatan ongkir (sesuai pilihan margin).</p><div class="tw"><table><tr><th>Kelompok</th><th>Kiriman</th><th>Total ditagih</th><th>Titipan cashback</th><th>Pendapatan ongkir</th><th>Biaya vendor</th><th>Keuntungan kotor</th><th>Cashback (pengurang keuntungan)</th><th>Keuntungan sebenarnya</th><th>Margin %</th><th>Pajak vendor 1,1%</th><th>Keuntungan bersih setelah pajak</th><th>Margin bersih %</th></tr>${blk('SEMUA', ALL)}${VN.map((v) => (ALL.some((d) => d.vendor === v) ? blk(v, ALL.filter((d) => d.vendor === v)) : '')).join('')}</table></div></div>`
}
const VR = [['Semua vendor', 'Dasar tarif per klien', 'Diatur di Master Klien kolom W (dasar tarif) dan X sampai Z (markup per vendor: X Lion Parcel, Y ID Express, Z Sicepat): (a) harga PKS / setelah diskon + markup, atau (b) harga publish rate (website). ID Express HKM Grup dan Lintas: Reguler 15%, iDtruck 10%.'], ['Semua vendor', 'Cashback per klien', 'Master Klien kolom U dan V. TITIPAN = diteruskan ke klien, bukan keuntungan. POTONG angka (mis. 5% Jannah, 40% Famed/Damn Inc/Mido) = dikeluarkan dari keuntungan. POTONG "x% dari Harga Jual" = total ditagih harga saya / (1 - x%), selisih = titipan. TIDAK ADA = tanpa cashback.'], ['Semua vendor', 'Service charge 1,1%', 'Toggle per klien (Master Klien kolom Q).'], ['Semua vendor', 'Keuntungan sebenarnya', 'Harga saya - biaya vendor - cashback dari keuntungan. Titipan tidak dihitung karena hanya diteruskan.'], ['Semua vendor', 'Format tanggal dan kode klien', 'Tanggal dd/mm/yyyy tanpa jam dan tanpa +0000. Kode klien KT100101 sampai KT100114 mengikuti Master Klien.'], ['Lion Parcel', 'Biaya vendor (PKS)', 'Rate kirim + forward (kolom rate + FWD laporan Desember; Publish Rate + Forward Rate laporan November).'], ['Lion Parcel', 'Harga website (publish rate)', 'Tarif All Indonesia 1 Oktober 2026 menurut produk, kota asal-tujuan dan berat kena biaya, ditambah forward yang sama.'], ['Lion Parcel', 'Tanggal kirim', 'Tanggal Booking.'], ['Lion Parcel', 'Status', 'BKD dan KONDISPATCH = Di gudang asal. STI, transit, cargo, trucking = Dalam perjalanan. STI-DEST = Di hub tujuan. DEL, DEX, HND = Kurir mengantar. POD = Delivered.'], ['Lion Parcel', 'Aturan khusus HKM Grup (HKM, EPJ, KSP)', 'Harga saya = [rate kirim PKS x 1,1 dibulatkan ke atas Rp100] + [forward PKS x 1,1 dibulatkan ke atas Rp100]. Titipan cashback 20% = [20% x komponen rate kirim, dibulatkan Rp100] + [20% x komponen forward, dibulatkan Rp100]. Total ditagih = harga saya + titipan. Berlaku hanya untuk Lion Parcel; vendor lain mengikuti aturan klien di Master Klien.'], ['ID Express', 'Biaya vendor (PKS)', 'Biaya Pengiriman Standar setelah diskon, ditambah asuransi bila ada.'], ['ID Express', 'Diskon PKS', 'iDtruck 15%, Reguler 30%.'], ['ID Express', 'Asuransi Jannah', '0,2% x nilai barang. Ditambahkan ke harga dan biaya vendor sebagai titipan murni tanpa keuntungan. Hanya untuk Jannah di ID Express.'], ['ID Express', 'Tanggal kirim', 'Tanggal Order Dibuat = tanggal resi dibuat = tanggal pickup.'], ['ID Express', 'Bukti POD', 'Link glink di kolom Bukti Pengiriman tampil sebagai "Lihat POD". Resi yang punya bukti berstatus Delivered. Tidak ada forward.'], ['Sicepat', 'Tarif publish (website)', 'Ratecard Sicepat "Special Rate Reg, BEST & Gokil publish rate": Reguler dan Best = harga per kg per rute kota asal ke kota tujuan (minimal 1 kg). Gokil (kargo) = harga kg pertama + kg berikutnya per kecamatan tujuan, minimal 10 kg.'], ['Sicepat', 'Diskon PKS', 'Reguler 35%, Best 20%, Gokil (kargo) 15% dari publish rate. Harga PKS = publish rate x (1 - diskon).'], ['Sicepat', 'Markup klien', 'Master Klien kolom Z: Reguler 15%, Kargo (Gokil) 10%, Best 10% (HKM Grup dan Lintas). Klien dasar publish memakai harga publish rate.'], ['Sicepat', 'Status data', 'Tarif sudah ada, tetapi belum ada laporan pengiriman Sicepat. Resi Sicepat masuk setelah contoh laporan diterima.']]
const vrules = () => `<div class="c" style="margin-bottom:14px"><h3>Aturan umum setiap vendor</h3><div class="tw"><table><tr><th>Vendor</th><th>Aturan</th><th>Isi</th></tr>${VR.map((a) => `<tr><td><b>${a[0]}</b></td><td>${a[1]}</td><td style="white-space:normal;min-width:420px">${a[2]}</td></tr>`).join('')}</table></div></div>`
// Pemilik = akun master pertama (sama dengan aturan di database dan fungsi invite-user).
const owner = () => M.profiles.filter((p) => p.role === 'master').sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)))[0]
export const isOwner = () => owner()?.id === S.me?.id
const gname = (id) => M.groups.find((g) => g.id === id)?.name ?? id
const accOf = (cid) => M.profiles.filter((p) => p.client_id === cid)
V.mk = () => `<div class="note">Area internal TANLOGS: seluruh klien dan laporan dapat dibaca di sini. Kunci klien = KODE KLIEN; laporan vendor dipetakan lewat alias shipper. Saklar Service charge 1,1% tersimpan di database dan berlaku untuk tagihan dan invoice yang diterbitkan setelahnya; invoice yang sudah terbit tidak berubah. Grup klien = PIC dan No HP sama.</div>${profit()}${vrules()}<div class="c" style="margin-bottom:14px"><h3>Aturan harga dan keuntungan (toggle)</h3><p style="margin-top:0;color:var(--mu)">Keuntungan sebenarnya = harga saya − biaya vendor − cashback dari keuntungan. Titipan cashback ditagihkan ke klien tetapi diteruskan, jadi tidak dihitung sebagai keuntungan. Centang Ambil markup / Ambil cashback per klien untuk simulasi di layar ini; harga di database dan di portal klien tidak berubah.</p><label>Dasar % margin: <select data-mb><option${MB === 'HARGA KLIEN' ? ' selected' : ''}>HARGA KLIEN</option><option${MB === 'BIAYA VENDOR' ? ' selected' : ''}>BIAYA VENDOR</option></select></label></div>
<div class="c"><h3>Master Klien (${S.CL.length})</h3><div class="tw"><table><tr><th>Kode</th><th>Klien</th><th>Akun login (email)</th><th>Grup (login grup)</th><th>Status</th><th>Cut off</th><th>TOP</th><th>NPWP</th><th>Aturan harga</th><th>Kiriman</th><th>Biaya vendor</th><th>Total ditagih</th><th>Titipan</th><th>Cashback (pengurang)</th><th>Keuntungan sebenarnya</th><th>Service charge 1,1%</th><th>Ambil markup</th><th>Ambil cashback</th></tr>${S.CL.map((c) => {
  const x = S.ALL.filter((d) => d.cl === c.id), p = M.pricing[c.id] || {}, g = TG[c.id] || { M: 1, K: 1 }, acc = accOf(c.id)
  const a = x.reduce((s, d) => s + d.vc, 0), b = x.reduce((s, d) => s + d.cost, 0), t = x.reduce((s, d) => s + d.tt, 0), f = x.reduce((s, d) => s + d.pf, 0), kk = x.reduce((s, d) => s + d.ko, 0), o = b - t, base = MB === 'HARGA KLIEN' ? o : a
  return `<tr><td>${e(c.id)}</td><td><b>${e(c.nama)}</b></td><td>${acc.map((p_) => `${e(p_.email || '–')}${p_.active ? '' : ' <span class="b er">nonaktif</span>'}`).join('<br>') || '<span style="color:var(--mu)">Belum diundang</span>'}</td><td>${c.grp ? e(c.grp) + ' · ' + e(gname(c.grp)) : '-'}</td><td><span class="b ${c.status === 'AKTIF' ? 'ok' : 'wa'}">${c.status === 'SLEEP' ? 'SLEEP (tanpa kiriman)' : e(c.status === 'AKTIF' ? 'Aktif' : c.status)}</span></td><td>${e(c.cut)}</td><td>${c.top} hari kalender</td><td>${c.npwp ? 'YA' : 'TIDAK'}</td><td><small>${e(p.price_basis || '')}<br>Markup: ${e(p.markup_note || '–')}<br>Cashback: ${e(p.cashback_type || '')}${p.cashback_value ? ' ' + e(p.cashback_value) : ''}</small></td><td>${x.length || '–'}</td>${x.length ? `<td>${rp(a)}</td><td>${rp(b)}</td><td>${rp(t)}</td><td>${kk ? '−' + rp(kk) : '–'}</td><td><b>${rp(f)}</b> (${(base ? (f / base) * 100 : 0).toFixed(1)}%)</td>` : '<td>–</td><td>–</td><td>–</td><td>–</td><td>–</td>'}<td><label><input type="checkbox" data-sc="${e(c.id)}"${S.SC[c.id] ? ' checked' : ''}> ${S.SC[c.id] ? 'Dikenakan' : 'Tidak dikenakan'}</label></td><td><input type="checkbox" data-tm="${e(c.id)}"${g.M ? ' checked' : ''}></td><td><input type="checkbox" data-tk="${e(c.id)}"${g.K ? ' checked' : ''}></td></tr>`
}).join('')}</table></div></div>
<div class="c" style="margin-top:14px"><h3>Akun admin tim, klien, dan grup</h3><p style="margin-top:0;color:var(--mu)">Pilih "Buat akun dengan password" untuk membuat akun langsung, lalu berikan email dan password ke PIC klien lewat jalur pribadi (WhatsApp/telepon), jangan di grup. Klien bisa mengganti password sendiri setelah masuk (tombol Ganti password di pojok kanan atas). "Kirim undangan email" baru berfungsi setelah SMTP dipasang.</p>
<form id="inv-f" class="tools"><select id="inv-mode"><option value="create">Buat akun dengan password</option><option value="invite">Kirim undangan email</option></select><input id="inv-email" type="email" placeholder="Email PIC" required autocomplete="off"><select id="inv-role"><option value="client">Akun klien</option><option value="group">Akun grup</option>${isOwner() ? '<option value="master">Admin tim (akses penuh)</option>' : ''}</select><select id="inv-target"></select><input id="inv-name" placeholder="Nama tampilan (opsional)"><input id="inv-pass" type="text" placeholder="Password (min 10 karakter)" minlength="10" autocomplete="off" style="font-family:monospace"><button type="button" class="btn s" id="inv-gen">Buat acak</button><button class="btn" id="inv-go">Buat akun</button></form><p class="err" id="inv-err"></p>
<div class="tw"><table><tr><th>Email</th><th>Nama</th><th>Peran</th><th>Cakupan</th><th>Status</th><th></th></tr>${M.profiles.map((p) => `<tr><td><b>${e(p.email || '–')}</b></td><td>${e(p.display_name || '–')}</td><td>${p.role === 'master' ? (p.id === owner()?.id ? 'Pemilik' : 'Admin tim') : p.role === 'group' ? 'Grup' : 'Klien'}</td><td>${p.role === 'master' ? 'Semua klien, margin, dan biaya vendor' : p.client_id ? e(cn(p.client_id)) : e(gname(p.group_id)) + ' (' + S.CL.filter((c) => c.grp === p.group_id).map((c) => e(c.nama.replace(/^(PT|CV)\.? /, ''))).join(', ') + ')'}</td><td>${p.active ? '<span class="b ok">Aktif</span>' : '<span class="b er">Nonaktif</span>'}</td><td>${p.id === S.me.id ? '<span style="color:var(--mu)">Akun Anda' + (isOwner() ? ' (pemilik)' : '') + '</span>' : p.role === 'master' && !isOwner() ? '' : `<button class="btn s" data-act="${e(p.id)}">${p.active ? 'Nonaktifkan' : 'Aktifkan'}</button> <button class="btn s" data-pw="${e(p.id)}">Ganti password</button>`}</td></tr>`).join('')}</table></div></div>`
I.mk = () => {
  const fill = () => {
    const g = $('#inv-role').value === 'group'
    $('#inv-target').hidden = $('#inv-role').value === 'master'
    if ($('#inv-role').value === 'master') { $('#inv-mode').value = 'create'; mode() }
    $('#inv-target').innerHTML = (g ? M.groups.map((x) => [x.id, x.name]) : S.CL.map((x) => [x.id, `${x.id} · ${x.nama}`])).map(([v, n]) => `<option value="${e(v)}">${e(n)}</option>`).join('')
  }
  $('#inv-role').onchange = fill
  function mode() { const c = $('#inv-mode').value === 'create'; $('#inv-pass').hidden = $('#inv-gen').hidden = !c; $('#inv-pass').required = c; $('#inv-go').textContent = c ? 'Buat akun' : 'Kirim undangan'; if (!c && $('#inv-role').value === 'master') { $('#inv-role').value = 'client'; fill() } }
  $('#inv-mode').onchange = mode
  fill()
  mode()
  $('#inv-gen').onclick = () => { $('#inv-pass').value = genPw() }
  $('#inv-f').onsubmit = async (ev) => {
    ev.preventDefault()
    $('#inv-err').textContent = ''
    const role = $('#inv-role').value, btn = $('#inv-go'), action = $('#inv-mode').value, password = $('#inv-pass').value
    if (action === 'create' && password.length < 10) return ($('#inv-err').textContent = 'Password minimal 10 karakter.')
    const body = { action, email: $('#inv-email').value.trim(), role, display_name: $('#inv-name').value.trim(), ...(role === 'master' ? {} : { [role === 'group' ? 'group_id' : 'client_id']: $('#inv-target').value }), ...(action === 'create' ? { password } : {}) }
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
    if (action === 'create') showCreds(body.email, password, 'Akun dibuat', role === 'master')
    else tst(`Undangan terkirim ke ${body.email}.`)
  }
  $('#m').onclick = async (ev) => {
    const pw = ev.target.closest('[data-pw]')
    if (pw) return pwDrawer(M.profiles.find((x) => x.id === pw.dataset.pw))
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
  $('#cr-copy').onclick = () => navigator.clipboard.writeText(`Portal TANLOGS\nAlamat: ${location.origin}/${admin ? 'admin.html' : ''}\nEmail: ${email}\nPassword: ${password}`).then(() => tst('Disalin'), () => tst('Gagal menyalin'))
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
const CT = ['Jakarta', 'Bandung', 'Surabaya', 'Medan', 'Makassar', 'Denpasar', 'Semarang', 'Balikpapan'], SV = ['Reguler', 'Express', 'Cargo']
V.kl = () => {
  const f = (id, l, v) => `<label style="font-size:12px;color:var(--mu)">${l}<br><input id="${id}" type="number" value="${v}" style="width:130px"></label>`, o = (a) => a.map((x) => `<option>${x}</option>`).join('')
  return `<div class="note">Kalkulator internal TANLOGS: biaya vendor, harga jual, dan margin. Tarif per kg adalah contoh, sesuaikan dengan tarif kontrak vendor.</div><div class="g k2"><div class="c"><h3>Input</h3><div class="tools"><select id="kd">${o(CT)}</select><select id="ks">${o(SV)}</select><select id="kv6"><option value="6000">Darat (volumetrik 6000)</option><option value="5000">Udara (volumetrik 5000)</option></select></div><div class="tools">${f('ka', 'Berat aktual (kg)', 3)}${f('kp', 'Panjang (cm)', 30)}${f('kw', 'Lebar (cm)', 20)}${f('kt', 'Tinggi (cm)', 20)}</div><div class="tools">${f('km', 'Markup ongkir (%)', 15)}${f('kn', 'Nilai barang (Rp)', 2000000)}<label><br><input id="ki" type="checkbox" checked> Pakai asuransi</label><label><br><input id="ksc" type="checkbox" checked> Service charge 1,1%</label></div></div><div class="c"><h3>Hasil</h3><div id="kr"></div></div></div>`
}
I.kl = () => {
  const T = { 'Lion Parcel': 9500, 'ID Express': 8800, Sicepat: 8500 }, IV = { 'Lion Parcel': 0.0027, 'ID Express': 0.002, Sicepat: 0.0025 }, SM = { Reguler: 1, Express: 1.5, Cargo: 0.7 }, DM = { Jakarta: 0.7, Bandung: 0.85, Semarang: 0.9, Surabaya: 1, Denpasar: 1.15, Balikpapan: 1.35, Makassar: 1.4, Medan: 1.5 }, g = (id) => +$('#' + id).value || 0
  const f = () => {
    const act = g('ka'), vol = (g('kp') * g('kw') * g('kt')) / +$('#kv6').value, ch = Math.max(1, Math.ceil(Math.max(act, vol))), nv = g('kn'), ia = $('#ki').checked, sc = $('#ksc').checked, mk = g('km') / 100, m = SM[$('#ks').value] * DM[$('#kd').value]
    const R = VN.map((v) => { const vo = T[v] * m * ch, vi = ia ? nv * IV[v] : 0, sub = vo * (1 + mk) + (ia ? nv * INS : 0), tot = sub * (1 + (sc ? 0.011 : 0)), mg = sub - vo - vi; return [v, vo + vi, tot, mg, (mg / sub) * 100] }), best = Math.min(...R.map((r) => r[2]))
    $('#kr').innerHTML = `<p>Berat aktual <b>${act} kg</b> · volumetrik <b>${vol.toFixed(1)} kg</b> · dikenakan <b>${ch} kg</b></p><div class="tw"><table style="min-width:420px"><tr><th>Vendor</th><th>Biaya vendor</th><th>Harga jual + service charge</th><th>Margin</th></tr>${R.map((r) => `<tr><td>${r[0]}${r[2] === best ? ' <span class="b ok">Termurah</span>' : ''}</td><td>${rp(r[1])}</td><td><b>${rp(r[2])}</b></td><td>${rp(r[3])} (${r[4].toFixed(1)}%)</td></tr>`).join('')}</table></div><small style="color:var(--mu)">Asuransi dijual 0,3% (biaya vendor: Lion 0,27%, ID Express 0,2%, Sicepat 0,25%). Service charge 1,1% (bisa dimatikan).</small>`
  }
  ;['ka', 'kp', 'kw', 'kt', 'km', 'kn', 'ki', 'ksc', 'kd', 'ks', 'kv6'].forEach((i) => { $('#' + i).oninput = f; $('#' + i).onchange = f })
  f()
}

// ---------- Booking masuk ------------------------------------------------------------------
V.bk = () => `<div class="note">Booking yang diunggah klien dari menu Upload Booking. Isi nomor resi lalu tandai Diproses.</div><div class="c"><div class="tools"><select id="bf"><option>Menunggu</option><option>Diproses</option><option>Dibatalkan</option><option value="">Semua</option></select><button class="btn s" id="bex">⬇ Ekspor Excel</button></div><div class="tw"><table id="btb"></table></div></div>`
I.bk = () => {
  const list = () => S.BK.filter((b) => (!$('#bf').value || b.status === $('#bf').value) && (!S.U.cl || b.client_id === S.U.cl))
  const draw = () => {
    $('#btb').innerHTML = '<tr><th>Tanggal</th><th>Klien</th><th>Penerima</th><th>Alamat</th><th>Kota</th><th>Telepon</th><th>Berat</th><th>Layanan</th><th>Isi</th><th>Resi</th><th></th></tr>' +
      (list().map((b) => `<tr><td>${fd(b.created_at)}</td><td>${e(cn(b.client_id))}</td><td>${e(b.receiver_name)}</td><td style="white-space:normal">${e(b.address)}</td><td>${e(b.city)}</td><td>${e(b.phone)}</td><td>${e(b.weight_kg)} kg</td><td>${e(b.service || '')}</td><td>${e(b.contents || '')}</td><td>${b.status === 'Menunggu' ? `<input data-bawb="${e(b.id)}" placeholder="No resi" style="width:150px">` : e(b.awb || '–')}</td><td>${b.status === 'Menunggu' ? `<button class="btn s" data-proc="${e(b.id)}">Diproses</button> <button class="btn s" data-cancel="${e(b.id)}">Batalkan</button>` : `<span class="b ${b.status === 'Diproses' ? 'ok' : 'er'}">${e(b.status)}</span>`}</td></tr>`).join('') || '<tr><td colspan="11" style="color:var(--mu)">Tidak ada booking.</td></tr>')
  }
  $('#bf').onchange = draw
  $('#bex').onclick = () => (logEv('export.booking_excel', 'Booking Masuk', { baris: list().length, filter: $('#bf').value || 'Semua' }), writeExcelFile([['Tanggal', 'Kode klien', 'Klien', 'Nama Penerima', 'Alamat', 'Kota', 'Telepon', 'Berat', 'Layanan', 'Isi Barang', 'Status', 'Resi'], ...list().map((b) => [b.created_at.slice(0, 10), b.client_id, cn(b.client_id), b.receiver_name, b.address, b.city, b.phone, Number(b.weight_kg), b.service || '', b.contents || '', b.status, b.awb || ''])]).toFile(`booking-${today()}.xlsx`))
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
const EVT = { 'auth.login': 'Masuk (login)', 'auth.logout': 'Keluar (logout)', 'auth.password_change': 'Mengganti password sendiri', 'export.excel': 'Ekspor Excel', 'export.csv': 'Salin CSV', 'export.booking_excel': 'Ekspor Excel booking', 'export.audit_excel': 'Ekspor Excel audit log', 'download.invoice_pdf': 'Unduh PDF invoice', 'view.payment_proof': 'Melihat bukti bayar', 'import.vendor_report': 'Impor laporan vendor', 'invoice.approve': 'Klien menyetujui invoice', 'payment.submit': 'Klien mengirim bukti bayar', 'payment.verify': 'Verifikasi pembayaran', 'account.create': 'Membuat akun', 'account.invite': 'Mengundang akun', 'account.set_password': 'Mengganti password akun' }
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

export { mapShip, mapInv, again }
