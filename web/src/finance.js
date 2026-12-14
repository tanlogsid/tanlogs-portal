// TANLOGSID Dashboard Finance (perintah Bos 2026-12-14).
// Satu sumber data: Supabase portal. Login sama dengan Dashboard Master; hanya admin (akun master), klien ditolak (RLS + fungsi server).
// Tab Laba khusus pemilik, sama seperti 🔒 Keuntungan Bersih (owner_profit_summary menolak akun lain).
if (location.hostname === 'tanlogs-portal.pages.dev') location.replace('https://tanlogsid.pages.dev' + location.pathname + location.search + location.hash)
import './style.css'
import { createClient } from '@supabase/supabase-js'
import writeExcelFile from 'write-excel-file/browser'

const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '')
// Kunci sesi sama dengan Dashboard Master: sudah masuk di admin berarti langsung masuk di sini.
const sb = createClient(SUPABASE_URL, String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim(), {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'tanlogs-admin-auth' },
})

// ---------- util -------------------------------------------------------------
const $ = (s) => document.querySelector(s)
const show = (el, on) => el.classList.toggle('hidden', !on)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const rp = (n) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID')
const sum = (a, k) => a.reduce((t, r) => t + (Number(typeof k === 'function' ? k(r) : r[k]) || 0), 0)
const MNS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const ymLabel = (ym) => { const [y, m] = String(ym).split('-'); return `${MNS[+m - 1] || m} ${y}` }
const pad = (n) => String(n).padStart(2, '0')
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const ymEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(new Date(y, m, 0).getDate())}` }
const isDemo = (id) => /^KTDEMO/i.test(id || '')
const VENDORS = ['Lion Parcel', 'ID Express', 'Sicepat']
const KATEGORI = ['Gaji', 'Sewa', 'Listrik & Internet', 'Bensin & Transport', 'e-Meterai', 'Packing', 'Marketing', 'Pajak', 'Bank & Admin', 'Lain-lain']
const logEv = (action, target, detail) => sb.rpc('log_event', { p_action: action, p_target: target ?? null, p_detail: detail ?? null }).then(() => {}, () => {})
let toastT
const tst = (msg) => { let t = $('#tst'); if (!t) { t = document.createElement('div'); t.id = 'tst'; t.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#1f1a1c;color:#fff;padding:10px 16px;border-radius:10px;z-index:60;font-size:13px'; document.body.append(t) } t.textContent = msg; show(t, true); clearTimeout(toastT); toastT = setTimeout(() => show(t, false), 3500) }

async function xlsx(name, head, rows) {
  const nm = `${name}-${today()}.xlsx`
  try {
    await writeExcelFile([head.map((v) => ({ value: v, fontWeight: 'bold' })), ...rows.map((r) => r.map((v) => ({ value: v === '' || v == null ? null : v })))]).toFile(nm)
    logEv('export.finance', nm, { baris: rows.length })
    tst('Excel disimpan: ' + nm)
  } catch (err) { tst('Unduhan gagal: ' + (err?.message || err)) }
}
const table = (head, rows, opt = {}) => `<div class="tw"><table><thead><tr>${head.map((h, i) => `<th${opt.num?.includes(i) ? ' style="text-align:right"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr>${r.map((v, i) => `<td${opt.num?.includes(i) ? ' style="text-align:right"' : ''}>${v}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${head.length}" class="muted">Belum ada data.</td></tr>`}</tbody></table></div>`
const kpi = (label, val, color) => `<div class="c kpi"><small>${label}</small><div style="font-size:20px${color ? ';color:var(--' + color + ')' : ''}">${val}</div></div>`

// ---------- state ------------------------------------------------------------
const thisYm = today().slice(0, 7)
const S = { me: null, owner: false, from: `${thisYm.slice(0, 4)}-01`, to: thisYm, tab: 'rk', data: null, err: '' }
const ALL_TABS = [['rk', 'Ringkasan'], ['ak', 'Arus Kas'], ['pi', 'Piutang Klien'], ['hv', 'Hutang Vendor'], ['lb', '🔒 Laba'], ['by', 'Biaya Operasional'], ['km', 'Kas Masuk Lain']]
const tabs = () => ALL_TABS.filter(([k]) => k !== 'lb' || S.owner)

async function load() {
  S.data = null; S.err = ''; render()
  const from = `${S.from}-01`, to = ymEnd(S.to)
  const [cf, ar, vp, pf, ex, vpay, ci, cl] = await Promise.all([
    sb.rpc('fin_cashflow', { p_from: from, p_to: to }),
    sb.rpc('fin_receivables'),
    sb.rpc('fin_vendor_payable', { p_from: from, p_to: to }),
    S.owner ? sb.rpc('owner_profit_summary', { p_from: from, p_to: to }) : Promise.resolve({ data: [] }),
    sb.from('fin_expenses').select('*').gte('tgl', from).lte('tgl', to).order('tgl', { ascending: false }),
    sb.from('fin_vendor_payments').select('*').order('tgl', { ascending: false }).limit(500),
    sb.from('fin_cash_in').select('*, clients(name), invoices(invoice_no)').gte('tgl', from).lte('tgl', to).order('tgl', { ascending: false }),
    sb.from('clients').select('id, name').order('name'),
  ])
  const e = [cf, ar, vp, pf, ex, vpay, ci, cl].find((r) => r.error)?.error
  if (e) {
    S.err = /fin_|does not exist|function/i.test(e.message) && !/Khusus/.test(e.message) ? 'Tabel finance belum ada. Jalankan SQL 0029_finance.sql di Supabase dulu.' : e.message
    S.data = {}; return render()
  }
  S.data = {
    cf: cf.data || [], ar: (ar.data || []).filter((r) => !isDemo(r.client_id)), vp: vp.data || [],
    pf: (pf.data || []).filter((r) => !isDemo(r.client_id)), ex: ex.data || [], vpay: vpay.data || [], ci: ci.data || [],
    cl: (cl.data || []).filter((r) => !isDemo(r.id)),
  }
  logEv('view.finance', `${from}..${to}`)
  render()
}

// ---------- tampilan -----------------------------------------------------------
function render() {
  $('#nav').innerHTML = tabs().map(([k, t]) => `<button data-t="${k}" class="${S.tab === k ? 'on' : ''}">${t}</button>`).join('')
  const per = `<div class="tools" style="align-items:center"><span class="muted">Periode</span><input type="month" id="p1" value="${S.from}"><span class="muted">s.d.</span><input type="month" id="p2" value="${S.to}"><button class="btn s" id="pg">Tampilkan</button></div>`
  if (!S.data) return ($('#m').innerHTML = per + '<p class="muted">Memuat data...</p>')
  if (S.err) return ($('#m').innerHTML = per + `<div class="note" style="background:var(--erb);color:var(--er)">${esc(S.err)}</div>`)
  $('#m').innerHTML = per + V[S.tab]()
}

const opsByYm = () => { const o = {}; S.data.ex.forEach((r) => { const k = r.tgl.slice(0, 7); o[k] = (o[k] || 0) + Number(r.jumlah) }); return o }
const profitByYm = () => { const o = {}; S.data.pf.forEach((r) => { const x = (o[r.ym] ||= { omzet: 0, net: 0, resi: 0 }); x.omzet += Number(r.omzet); x.net += Number(r.net_profit); x.resi += Number(r.resi) }); return o }

const V = {
  rk() {
    const d = S.data, ops = sum(d.ex, 'jumlah'), net = sum(d.pf, 'net_profit')
    const masuk = sum(d.cf, (r) => +r.masuk_portal + +r.masuk_lain), keluar = sum(d.cf, (r) => +r.bayar_vendor + +r.biaya)
    const ar = sum(d.ar, 'sisa'), arLate = sum(d.ar.filter((r) => r.telat_hari > 0), 'sisa'), ap = sum(d.vp, (r) => Math.max(0, +r.sisa))
    const top = [...d.ar].sort((a, b) => b.telat_hari - a.telat_hari || b.sisa - a.sisa).slice(0, 5)
    return `<div class="g k4">${kpi('Kas masuk', rp(masuk), 'ok')}${kpi('Kas keluar', rp(keluar), 'er')}${kpi('Saldo arus kas', rp(masuk - keluar))}${S.owner ? kpi('🔒 Laba bersih setelah biaya', rp(net - ops), net - ops >= 0 ? 'ok' : 'er') : kpi('Invoice belum lunas', d.ar.length + ' invoice', 'wa')}</div>
      <div class="g k4" style="margin-top:14px">${kpi('Piutang klien (belum dibayar)', rp(ar), 'wa')}${kpi('Piutang lewat jatuh tempo', rp(arLate), 'er')}${kpi('Hutang vendor (sisa)', rp(ap), 'wa')}${kpi('Biaya operasional', rp(ops))}</div>
      <div class="g k2" style="margin-top:14px"><div class="c"><h3>Tagihan yang perlu dikejar</h3>${table(['Invoice', 'Klien', 'Sisa', 'Telat'], top.map((r) => [esc(r.invoice_no), esc(r.client_name), rp(r.sisa), r.telat_hari ? `<span class="b er">${r.telat_hari} hari</span>` : '<span class="b wa">belum</span>']), { num: [2] })}</div>
      ${S.owner ? '' : '<div class="c"><h3>Arus kas per bulan</h3>' + (d.cf.length ? d.cf.map((x) => `<div class="bar" style="grid-template-columns:70px 1fr 120px"><span>${ymLabel(x.ym)}</span><i style="width:${Math.max(2, (Math.abs(x.bersih) / Math.max(1, ...d.cf.map((y) => Math.abs(y.bersih)))) * 100)}%;${x.bersih < 0 ? 'background:var(--er)' : ''}"></i><span>${rp(x.bersih)}</span></div>`).join('') : '<p class="muted">Belum ada data.</p>') + '</div>'}${!S.owner ? '' : `<div class="c"><h3>🔒 Laba per bulan</h3>${(() => { const p = profitByYm(), o = opsByYm(); const ks = [...new Set([...Object.keys(p), ...Object.keys(o)])].sort(); const mx = Math.max(1, ...ks.map((k) => Math.abs((p[k]?.net || 0) - (o[k] || 0)))); return ks.length ? ks.map((k) => { const v = (p[k]?.net || 0) - (o[k] || 0); return `<div class="bar" style="grid-template-columns:70px 1fr 120px"><span>${ymLabel(k)}</span><i style="width:${Math.max(2, (Math.abs(v) / mx) * 100)}%;${v < 0 ? 'background:var(--er)' : ''}"></i><span>${rp(v)}</span></div>` }).join('') : '<p class="muted">Belum ada data.</p>' })()}</div>`}</div>
      <p class="muted" style="font-size:12px;margin-top:14px">${S.owner ? '🔒 Laba bersih memakai hitungan yang sama dengan menu 🔒 Keuntungan Bersih di Dashboard Master, lalu dikurangi biaya operasional (khusus pemilik). ' : ''}Data demo (KTDEMO) tidak dihitung.</p>`
  },
  ak() {
    const r = S.data.cf
    return `<div class="c"><div class="tools"><h3 style="margin:0;flex:1">Arus kas per bulan</h3><button class="btn s" data-x="ak">Download Excel</button></div>
      ${table(['Bulan', 'Masuk (bukti bayar portal)', 'Masuk lain', 'Bayar vendor', 'Biaya operasional', 'Bersih'], r.map((x) => [ymLabel(x.ym), rp(x.masuk_portal), rp(x.masuk_lain), rp(x.bayar_vendor), rp(x.biaya), `<b>${rp(x.bersih)}</b>`]), { num: [1, 2, 3, 4, 5] })}
      <p class="muted" style="font-size:12px">Uang masuk dihitung saat bukti bayar diterima (Lunas) di portal, ditambah catatan di tab Kas Masuk Lain. Uang keluar dari catatan pembayaran vendor dan biaya operasional.</p></div>`
  },
  pi() {
    const r = S.data.ar
    const bk = [['Belum jatuh tempo', (x) => x.telat_hari === 0], ['Telat 1–30 hari', (x) => x.telat_hari >= 1 && x.telat_hari <= 30], ['Telat 31–60 hari', (x) => x.telat_hari > 30 && x.telat_hari <= 60], ['Telat > 60 hari', (x) => x.telat_hari > 60]]
    return `<div class="g k4">${bk.map(([l, f], i) => kpi(l, rp(sum(r.filter(f), 'sisa')), i === 0 ? 'wa' : 'er')).join('')}</div>
      <div class="c" style="margin-top:14px"><div class="tools"><h3 style="margin:0;flex:1">Invoice belum lunas (semua periode)</h3><button class="btn s" data-x="pi">Download Excel</button></div>
      ${table(['Invoice', 'Klien', 'Periode', 'Jatuh tempo', 'Total', 'Dibayar', 'Sisa', 'Status'], r.map((x) => [esc(x.invoice_no), esc(x.client_name), `${x.period_start} s.d. ${x.period_end}`, x.due_date || '-', rp(x.total), rp(x.dibayar), `<b>${rp(x.sisa)}</b>`, x.telat_hari ? `<span class="b er">Telat ${x.telat_hari} hari</span>` : `<span class="b wa">${esc(x.status)}</span>`]), { num: [4, 5, 6] })}
      <p class="muted" style="font-size:12px">Invoice yang dibayar lewat transfer langsung (tanpa unggah bukti di portal) bisa dicatat di tab Kas Masuk Lain dengan memilih nomor invoicenya.</p></div>`
  },
  hv() {
    const r = S.data.vp
    return `<div class="c"><div class="tools"><h3 style="margin:0;flex:1">Tagihan vendor per bulan kiriman</h3><button class="btn s" data-x="hv">Download Excel</button></div>
      ${table(['Bulan', 'Vendor', 'Resi', 'Biaya kirim', 'Asuransi', 'Pajak 1,1%', 'Tagihan', 'Dibayar', 'Sisa'], r.map((x) => [ymLabel(x.ym), esc(x.vendor), x.resi, rp(x.biaya_kirim), rp(x.biaya_asuransi), rp(x.pajak), rp(x.tagihan), rp(x.dibayar), `<b style="color:var(--${x.sisa > 0 ? 'wa' : 'ok'})">${rp(x.sisa)}</b>`]), { num: [2, 3, 4, 5, 6, 7, 8] })}
      <p class="muted" style="font-size:12px">Tagihan dihitung dari biaya vendor per resi di portal. Bila tagihan asli vendor berbeda, catat pembayaran sesuai yang dibayar; selisihnya terlihat di kolom Sisa.</p></div>
      <div class="c" style="margin-top:14px"><h3>Catat pembayaran ke vendor</h3>
      <div class="tools"><input type="date" id="vp-t" value="${today()}"><input id="vp-v" list="vp-vl" placeholder="Vendor"><datalist id="vp-vl">${VENDORS.map((v) => `<option value="${v}">`).join('')}</datalist>
      <input type="month" id="vp-p" value="${S.to}" title="Bulan kiriman yang dibayar"><input id="vp-j" inputmode="numeric" placeholder="Jumlah (Rp)"><input id="vp-k" placeholder="Keterangan (opsional)"><button class="btn" id="vp-go">Simpan</button></div><p class="err" id="vp-err"></p>
      ${table(['Tanggal', 'Vendor', 'Untuk bulan', 'Jumlah', 'Keterangan', ''], S.data.vpay.map((x) => [x.tgl, esc(x.vendor), ymLabel(x.periode), rp(x.jumlah), esc(x.keterangan), `<button class="btn s" data-del="fin_vendor_payments:${x.id}" style="padding:3px 10px">Hapus</button>`]), { num: [3] })}</div>`
  },
  lb() {
    const p = profitByYm(), o = opsByYm(), ks = [...new Set([...Object.keys(p), ...Object.keys(o)])].sort()
    const cl = {}; S.data.pf.forEach((r) => { const x = (cl[r.client_id] ||= { n: r.client_name, resi: 0, omzet: 0, net: 0 }); x.resi += +r.resi; x.omzet += +r.omzet; x.net += +r.net_profit })
    const cr = Object.entries(cl).sort((a, b) => b[1].net - a[1].net)
    return `<div class="c"><div class="tools"><h3 style="margin:0;flex:1">Laba per bulan</h3><button class="btn s" data-x="lb">Download Excel</button></div>
      ${table(['Bulan', 'Resi', 'Omzet', 'Laba bersih kiriman', 'Biaya operasional', 'Laba setelah biaya', 'Margin'], ks.map((k) => { const a = p[k] || { omzet: 0, net: 0, resi: 0 }, b = o[k] || 0, v = a.net - b; return [ymLabel(k), a.resi, rp(a.omzet), rp(a.net), rp(b), `<b style="color:var(--${v >= 0 ? 'ok' : 'er'})">${rp(v)}</b>`, a.omzet ? ((v / a.omzet) * 100).toFixed(1) + '%' : '-'] }), { num: [1, 2, 3, 4, 5, 6] })}</div>
      <div class="c" style="margin-top:14px"><div class="tools"><h3 style="margin:0;flex:1">Laba per klien</h3><button class="btn s" data-x="lbk">Download Excel</button></div>
      ${table(['Kode', 'Klien', 'Resi', 'Omzet', 'Laba bersih kiriman', 'Margin'], cr.map(([id, x]) => [esc(id), esc(x.n), x.resi, rp(x.omzet), `<b>${rp(x.net)}</b>`, x.omzet ? ((x.net / x.omzet) * 100).toFixed(1) + '%' : '-']), { num: [2, 3, 4, 5] })}
      <p class="muted" style="font-size:12px">Laba bersih kiriman = sama dengan 🔒 Keuntungan Bersih (sudah dikurangi titipan, cashback, pajak vendor, diskon, selisih asuransi dan e-Meterai). Biaya operasional tidak dibagi per klien.</p></div>`
  },
  by() {
    const r = S.data.ex, kat = {}; r.forEach((x) => (kat[x.kategori] = (kat[x.kategori] || 0) + +x.jumlah))
    return `<div class="c"><h3>Catat biaya operasional</h3>
      <div class="tools"><input type="date" id="by-t" value="${today()}"><input id="by-c" list="by-cl" placeholder="Kategori"><datalist id="by-cl">${KATEGORI.map((v) => `<option value="${v}">`).join('')}</datalist>
      <input id="by-j" inputmode="numeric" placeholder="Jumlah (Rp)"><input id="by-k" placeholder="Keterangan" style="flex:1;min-width:180px"><button class="btn" id="by-go">Simpan</button></div><p class="err" id="by-err"></p></div>
      <div class="g k2" style="margin-top:14px"><div class="c"><h3>Per kategori</h3>${table(['Kategori', 'Jumlah'], Object.entries(kat).sort((a, b) => b[1] - a[1]).map(([k, v]) => [esc(k), rp(v)]), { num: [1] })}</div>
      <div class="c"><div class="tools"><h3 style="margin:0;flex:1">Daftar biaya (${r.length})</h3><button class="btn s" data-x="by">Download Excel</button></div>
      ${table(['Tanggal', 'Kategori', 'Keterangan', 'Jumlah', ''], r.map((x) => [x.tgl, esc(x.kategori), esc(x.keterangan), rp(x.jumlah), `<button class="btn s" data-del="fin_expenses:${x.id}" style="padding:3px 10px">Hapus</button>`]), { num: [3] })}</div></div>`
  },
  km() {
    const inv = S.data.ar
    return `<div class="c"><h3>Catat uang masuk di luar portal</h3><p class="muted" style="margin-top:0">Untuk transfer klien yang tidak diunggah buktinya di portal, atau pemasukan lain. Bila untuk invoice tertentu, pilih invoicenya supaya piutang berkurang.</p>
      <div class="tools"><input type="date" id="km-t" value="${today()}"><select id="km-c"><option value="">(bukan dari klien)</option>${S.data.cl.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.id)})</option>`).join('')}</select>
      <select id="km-i"><option value="">(tanpa invoice)</option>${inv.map((x) => `<option value="${x.invoice_id}" data-c="${esc(x.client_id)}">${esc(x.invoice_no)} · sisa ${rp(x.sisa)}</option>`).join('')}</select>
      <input id="km-j" inputmode="numeric" placeholder="Jumlah (Rp)"><input id="km-k" placeholder="Keterangan"><button class="btn" id="km-go">Simpan</button></div><p class="err" id="km-err"></p></div>
      <div class="c" style="margin-top:14px"><div class="tools"><h3 style="margin:0;flex:1">Kas masuk lain di periode ini</h3><button class="btn s" data-x="km">Download Excel</button></div>
      ${table(['Tanggal', 'Klien', 'Invoice', 'Jumlah', 'Keterangan', ''], S.data.ci.map((x) => [x.tgl, esc(x.clients?.name || '-'), esc(x.invoices?.invoice_no || '-'), rp(x.jumlah), esc(x.keterangan), `<button class="btn s" data-del="fin_cash_in:${x.id}" style="padding:3px 10px">Hapus</button>`]), { num: [3] })}</div>`
  },
}

const X = {
  ak: () => xlsx('arus-kas', ['Bulan', 'Masuk portal', 'Masuk lain', 'Bayar vendor', 'Biaya operasional', 'Bersih'], S.data.cf.map((x) => [x.ym, +x.masuk_portal, +x.masuk_lain, +x.bayar_vendor, +x.biaya, +x.bersih])),
  pi: () => xlsx('piutang-klien', ['Invoice', 'Kode klien', 'Klien', 'Periode awal', 'Periode akhir', 'Jatuh tempo', 'Total', 'Dibayar', 'Sisa', 'Telat (hari)', 'Status'], S.data.ar.map((x) => [x.invoice_no, x.client_id, x.client_name, x.period_start, x.period_end, x.due_date, +x.total, +x.dibayar, +x.sisa, x.telat_hari, x.status])),
  hv: () => xlsx('hutang-vendor', ['Bulan', 'Vendor', 'Resi', 'Biaya kirim', 'Asuransi', 'Pajak 1,1%', 'Tagihan', 'Dibayar', 'Sisa'], S.data.vp.map((x) => [x.ym, x.vendor, +x.resi, +x.biaya_kirim, +x.biaya_asuransi, +x.pajak, +x.tagihan, +x.dibayar, +x.sisa])),
  lb: () => { const p = profitByYm(), o = opsByYm(); return xlsx('laba-bulanan', ['Bulan', 'Resi', 'Omzet', 'Laba bersih kiriman', 'Biaya operasional', 'Laba setelah biaya'], [...new Set([...Object.keys(p), ...Object.keys(o)])].sort().map((k) => [k, p[k]?.resi || 0, p[k]?.omzet || 0, p[k]?.net || 0, o[k] || 0, (p[k]?.net || 0) - (o[k] || 0)])) },
  lbk: () => xlsx('laba-per-klien', ['Bulan', 'Kode', 'Klien', 'Resi', 'Omzet', 'Titipan', 'Biaya vendor', 'Laba bersih kiriman'], S.data.pf.map((x) => [x.ym, x.client_id, x.client_name, +x.resi, +x.omzet, +x.titipan, +x.vendor_cost, +x.net_profit])),
  by: () => xlsx('biaya-operasional', ['Tanggal', 'Kategori', 'Keterangan', 'Jumlah'], S.data.ex.map((x) => [x.tgl, x.kategori, x.keterangan, +x.jumlah])),
  km: () => xlsx('kas-masuk-lain', ['Tanggal', 'Kode klien', 'Klien', 'Invoice', 'Jumlah', 'Keterangan'], S.data.ci.map((x) => [x.tgl, x.client_id, x.clients?.name, x.invoices?.invoice_no, +x.jumlah, x.keterangan])),
}

const num = (s) => Math.round(Number(String(s).replace(/[^\d]/g, '')) || 0)
async function save(table, row, errEl, btn) {
  $(errEl).textContent = ''
  $(btn).disabled = true
  const { error } = await sb.from(table).insert(row)
  $(btn).disabled = false
  if (error) return ($(errEl).textContent = 'Gagal menyimpan: ' + error.message)
  tst('Tersimpan')
  load()
}

$('#m').addEventListener('click', async (ev) => {
  const t = ev.target
  if (t.id === 'pg') { S.from = $('#p1').value || S.from; S.to = $('#p2').value || S.to; if (S.from > S.to) [S.from, S.to] = [S.to, S.from]; return load() }
  if (t.dataset.x) return X[t.dataset.x]()
  if (t.dataset.del) {
    const [tb, id] = t.dataset.del.split(':')
    if (!confirm('Hapus catatan ini? Penghapusan tetap tercatat di Audit Log.')) return
    const { error } = await sb.from(tb).delete().eq('id', id)
    if (error) return tst('Gagal menghapus: ' + error.message)
    tst('Dihapus'); return load()
  }
  if (t.id === 'by-go') {
    const j = num($('#by-j').value), k = $('#by-c').value.trim()
    if (!k) return ($('#by-err').textContent = 'Isi kategori.')
    if (!j) return ($('#by-err').textContent = 'Isi jumlah.')
    return save('fin_expenses', { tgl: $('#by-t').value, kategori: k, keterangan: $('#by-k').value.trim() || null, jumlah: j }, '#by-err', '#by-go')
  }
  if (t.id === 'vp-go') {
    const j = num($('#vp-j').value), v = $('#vp-v').value.trim()
    if (!v) return ($('#vp-err').textContent = 'Isi vendor.')
    if (!j) return ($('#vp-err').textContent = 'Isi jumlah.')
    return save('fin_vendor_payments', { tgl: $('#vp-t').value, vendor: v, periode: $('#vp-p').value, jumlah: j, keterangan: $('#vp-k').value.trim() || null }, '#vp-err', '#vp-go')
  }
  if (t.id === 'km-go') {
    const j = num($('#km-j').value), inv = $('#km-i').value
    let c = $('#km-c').value
    if (inv) c = $('#km-i').selectedOptions[0].dataset.c
    if (!j) return ($('#km-err').textContent = 'Isi jumlah.')
    return save('fin_cash_in', { tgl: $('#km-t').value, client_id: c || null, invoice_id: inv || null, jumlah: j, keterangan: $('#km-k').value.trim() || null }, '#km-err', '#km-go')
  }
})
$('#m').addEventListener('change', (ev) => { if (ev.target.id === 'km-i' && ev.target.value) $('#km-c').value = ev.target.selectedOptions[0].dataset.c })
$('#nav').onclick = (ev) => { const b = ev.target.closest('[data-t]'); if (!b) return; S.tab = b.dataset.t; render() }

// ---------- login ------------------------------------------------------------------
$('#f-login').onsubmit = async (e) => {
  e.preventDefault()
  $('#lg-err').textContent = ''
  const b = $('#f-login button'); b.disabled = true; b.textContent = 'Memproses...'
  const { error } = await sb.auth.signInWithPassword({ email: $('#lg-email').value.trim(), password: $('#lg-pass').value })
  b.disabled = false; b.textContent = 'Masuk'; $('#lg-pass').value = ''
  if (error) $('#lg-err').textContent = error.code === 'invalid_credentials' ? 'Email atau password salah.' : 'Gagal masuk: ' + error.message
}
$('#lo').onclick = async () => { await logEv('auth.logout', 'finance'); sb.auth.signOut() }

function stop() { S.me = null; S.data = null; $('#m').innerHTML = ''; show($('#lg'), true); show($('#f-login'), true) }
let gating = false
async function gate() {
  if (gating || S.me) return
  gating = true
  try {
    const { data: { session } } = await sb.auth.getSession()
    if (!session) return stop()
    const [{ data: prof }, { data: owner }] = await Promise.all([
      sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle(),
      sb.rpc('is_owner'),
    ])
    if (!prof || prof.role !== 'master' || !prof.active) {
      // Tidak dikeluarkan dari Dashboard Master (sesi dipakai bersama); cukup ditolak di sini.
      stop()
      show($('#f-login'), false)
      $('#lg-err').innerHTML = 'Dashboard Finance hanya untuk admin TANLOGSID. <a href="/">Kembali ke portal</a>'
      return
    }
    S.me = prof
    S.owner = owner === true
    if (!S.owner && S.tab === 'lb') S.tab = 'rk'
    $('#un').textContent = prof.display_name || session.user.email
    show($('#lg'), false)
    logEv('auth.open', 'finance')
    load()
  } finally { gating = false }
}
sb.auth.onAuthStateChange((event, session) => { if (!session) return stop(); if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') setTimeout(gate, 0) })

// Keluar otomatis setelah 2 jam tidak aktif (sama dengan Dashboard Master).
let lastActive = Date.now()
;['click', 'keydown', 'scroll'].forEach((ev) => addEventListener(ev, () => (lastActive = Date.now()), { passive: true }))
setInterval(() => { if (S.me && Date.now() - lastActive > 2 * 60 * 60 * 1000) sb.auth.signOut() }, 60_000)
