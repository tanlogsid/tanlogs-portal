// TANLOGSID Dashboard Finance (perintah Bos 2026-12-14).
// Satu sumber data: Supabase portal. Login sama dengan Dashboard Master; KHUSUS PEMILIK (keputusan Bos 2026-12-14),
// admin tim dan klien ditolak (RLS + fungsi server, SQL 0034).
if (location.hostname === 'tanlogs-portal.pages.dev') location.replace('https://tanlogsid.pages.dev' + location.pathname + location.search + location.hash)
import './style.css'
import { createClient } from '@supabase/supabase-js'
import writeExcelFile from 'write-excel-file/browser'
import { syncInvoicePaid } from './paystatus.js'
import { readInvoiceFile, parseInvoice } from './invparse.js'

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
// Daftar bawaan dipakai bila SQL 0032 (tabel fin_categories) belum dijalankan.
const DEF_CAT = [...['Gaji', 'Sewa', 'Listrik & Internet', 'Bensin & Transport', 'e-Meterai', 'Packing', 'Marketing', 'Pajak', 'Bank & Admin', 'Lain-lain'].map((nama) => ({ jenis: 'biaya', nama })),
  ...['Lion Parcel', 'ID Express', 'Sicepat', 'Indah Cargo'].map((nama) => ({ jenis: 'vendor', nama }))]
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
// Tabel kecil (≤ 4 kolom) tidak memakai lebar minimum supaya muat di kartu setengah layar.
const table = (head, rows, opt = {}) => `<div class="tw"><table${head.length <= 4 ? ' style="min-width:0"' : ''}><thead><tr>${head.map((h, i) => `<th${opt.num?.includes(i) ? ' style="text-align:right"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map((r) => `<tr>${r.map((v, i) => `<td${opt.num?.includes(i) ? ' style="text-align:right"' : ''}>${v}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${head.length}" class="muted">Belum ada data.</td></tr>`}</tbody></table></div>`
const kpi = (label, val, color) => `<div class="c kpi"><small>${label}</small><div style="font-size:20px${color ? ';color:var(--' + color + ')' : ''}">${val}</div></div>`

// ---------- state ------------------------------------------------------------
const thisYm = today().slice(0, 7)
const S = { me: null, owner: false, from: `${thisYm.slice(0, 4)}-01`, to: thisYm, tab: 'rk', data: null, err: '' }
const ALL_TABS = [['rk', 'Ringkasan'], ['ak', 'Arus Kas'], ['pi', 'Piutang Klien'], ['hv', 'Hutang Vendor'], ['lb', '🔒 Laba'], ['by', 'Biaya Operasional'], ['km', 'Kas Masuk Lain'], ['tg', 'Penagihan']]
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
  const cat = await sb.from('fin_categories').select('*').order('nama')
  // Invoice yang diupload (SQL 0040). Bila SQL belum dijalankan, bagian lain tetap tampil.
  const [bl, cb, bp, cbp] = await Promise.all([
    sb.from('fin_bills').select('*').order('due_date'),
    sb.from('fin_client_bills').select('*, clients(name)').order('due_date'),
    sb.from('fin_vendor_payments').select('bill_id, jumlah').not('bill_id', 'is', null),
    sb.from('fin_cash_in').select('client_bill_id, jumlah').not('client_bill_id', 'is', null),
  ])
  const billsMissing = !![bl, cb, bp, cbp].find((r) => r.error)
  const arIds = (ar.data || []).map((r) => r.invoice_id)
  const pdfs = arIds.length ? await sb.from('invoices').select('id, pdf_path').in('id', arIds) : { data: [] }
  const e = [cf, ar, vp, pf, ex, vpay, ci, cl].find((r) => r.error)?.error
  if (e) {
    S.err = /fin_|does not exist|function/i.test(e.message) && !/Khusus/.test(e.message) ? 'Tabel finance belum ada. Jalankan SQL 0029_finance.sql di Supabase dulu.' : e.message
    S.data = {}; return render()
  }
  S.data = {
    cf: cf.data || [], ar: (ar.data || []).filter((r) => !isDemo(r.client_id)), vp: vp.data || [],
    pf: (pf.data || []).filter((r) => !isDemo(r.client_id)), ex: ex.data || [], vpay: vpay.data || [], ci: ci.data || [],
    cl: (cl.data || []).filter((r) => !isDemo(r.id)),
    cat: cat.error ? DEF_CAT : cat.data || [], catMissing: !!cat.error,
    billsMissing, pdf: Object.fromEntries((pdfs.data || []).map((x) => [x.id, x.pdf_path])),
    bills: billsMissing ? [] : withPaid(bl.data || [], bp.data || [], 'bill_id'),
    cbills: billsMissing ? [] : withPaid(cb.data || [], cbp.data || [], 'client_bill_id').filter((r) => !isDemo(r.client_id)),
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

// ---------- jatuh tempo -------------------------------------------------------------
const withPaid = (rows, pays, key) => { const s = {}; pays.forEach((p) => (s[p[key]] = (s[p[key]] || 0) + Number(p.jumlah))); return rows.map((r) => ({ ...r, dibayar: s[r.id] || 0, sisa: Math.max(0, Number(r.jumlah) - (s[r.id] || 0)) })) }
const dayN = (d) => Math.round(Date.UTC(...d.split('-').map((x, i) => (i === 1 ? x - 1 : +x))) / 864e5)
const dueIn = (d) => (d ? dayN(d) - dayN(today()) : null) // negatif = telat
const dueBadge = (d, sisa) => {
  if (sisa <= 0) return '<span class="b ok">Lunas</span>'
  const n = dueIn(d)
  if (n == null) return '<span class="b in">Tanpa jatuh tempo</span>'
  if (n < 0) return `<span class="b er">Telat ${-n} hari</span>`
  if (n === 0) return '<span class="b er">Hari ini</span>'
  return `<span class="b ${n <= 7 ? 'wa' : 'in'}">H-${n}</span>`
}
const BUCKETS = [['Lewat jatuh tempo', (n) => n != null && n < 0, 'er'], ['Jatuh tempo 7 hari ke depan', (n) => n != null && n >= 0 && n <= 7, 'wa'], ['Jatuh tempo nanti', (n) => n == null || n > 7, '']]
const fileBtn = (bucket, path) => (path ? `<button class="btn s" data-file="${bucket}|${esc(path)}" title="Lihat file" style="padding:3px 8px">📄</button>` : '<span class="muted">-</span>')
// Piutang gabungan: invoice portal (otomatis) + invoice manual yang diupload, yang belum lunas.
const arAll = () => [
  ...S.data.ar.map((x) => ({ src: 'Portal', key: 'p' + x.invoice_id, no: x.invoice_no, client_id: x.client_id, client: x.client_name, ket: `${x.period_start} s.d. ${x.period_end}`, due: x.due_date, total: +x.total, dibayar: +x.dibayar, sisa: +x.sisa, file: S.data.pdf[x.invoice_id] ? ['invoices', S.data.pdf[x.invoice_id]] : null, pre: { invoice_id: x.invoice_id, client_id: x.client_id, jumlah: x.sisa, keterangan: 'Pembayaran ' + x.invoice_no } })),
  ...S.data.cbills.filter((x) => x.sisa > 0).map((x) => ({ src: 'Manual', key: 'm' + x.id, no: x.invoice_no, client_id: x.client_id || '', client: x.clients?.name || x.client_name || '-', ket: x.tgl_invoice ? 'Tgl ' + x.tgl_invoice : esc(x.keterangan || ''), due: x.due_date, total: +x.jumlah, dibayar: x.dibayar, sisa: x.sisa, file: x.file_path ? ['finance-docs', x.file_path] : null, pre: { client_bill_id: x.id, client_id: x.client_id, jumlah: x.sisa, keterangan: 'Pembayaran ' + x.invoice_no } })),
].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.no.localeCompare(b.no))
const need40 = () => (S.data.billsMissing ? '<div class="note" style="background:var(--wab);color:var(--wa)">Fitur upload invoice belum aktif. Jalankan SQL <b>0040_finance_invoice_upload.sql</b> di Supabase dulu.</div>' : '')
const billFilter = (id) => `<select id="${id}" data-flt="${id}"><option value="buka"${S[id] !== 'lunas' && S[id] !== 'semua' ? ' selected' : ''}>Belum lunas</option><option value="lunas"${S[id] === 'lunas' ? ' selected' : ''}>Sudah lunas</option><option value="semua"${S[id] === 'semua' ? ' selected' : ''}>Semua</option></select>`
const byFilter = (rows, id) => rows.filter((r) => (S[id] === 'semua' ? true : S[id] === 'lunas' ? r.sisa <= 0 : r.sisa > 0))

const opsByYm = () => { const o = {}; S.data.ex.forEach((r) => { const k = r.tgl.slice(0, 7); o[k] = (o[k] || 0) + Number(r.jumlah) }); return o }
const profitByYm = () => { const o = {}; S.data.pf.forEach((r) => { const x = (o[r.ym] ||= { omzet: 0, net: 0, resi: 0 }); x.omzet += Number(r.omzet); x.net += Number(r.net_profit); x.resi += Number(r.resi) }); return o }

const V = {
  rk() {
    const d = S.data, ops = sum(d.ex, 'jumlah'), net = sum(d.pf, 'net_profit')
    const masuk = sum(d.cf, (r) => +r.masuk_portal + +r.masuk_lain), keluar = sum(d.cf, (r) => +r.bayar_vendor + +r.biaya)
    const aa = arAll(), ar = sum(aa, 'sisa'), arLate = sum(aa.filter((r) => dueIn(r.due) < 0), 'sisa')
    const ob = d.bills.filter((r) => r.sisa > 0), ap = ob.length ? sum(ob, 'sisa') : sum(d.vp, (r) => Math.max(0, +r.sisa))
    const top = aa.slice(0, 5), nextBills = ob.slice(0, 5)
    return `<div class="tools" style="justify-content:flex-end">${addBar(['biaya', 'vendorpay', 'kasmasuk'])}</div><div class="g k4">${kpi('Kas masuk', rp(masuk), 'ok')}${kpi('Kas keluar', rp(keluar), 'er')}${kpi('Saldo arus kas', rp(masuk - keluar))}${S.owner ? kpi('🔒 Laba bersih setelah biaya', rp(net - ops), net - ops >= 0 ? 'ok' : 'er') : kpi('Invoice belum lunas', d.ar.length + ' invoice', 'wa')}</div>
      <div class="g k4" style="margin-top:14px">${kpi('Piutang klien (belum dibayar)', rp(ar), 'wa')}${kpi('Piutang lewat jatuh tempo', rp(arLate), 'er')}${kpi(ob.length ? 'Hutang vendor (invoice belum dibayar)' : 'Hutang vendor (perkiraan dari resi)', rp(ap), 'wa')}${kpi('Biaya operasional', rp(ops))}</div>
      <div class="g k2" style="margin-top:14px"><div class="c"><h3>Piutang jatuh tempo terdekat</h3>${table(['Jatuh tempo', 'Invoice', 'Klien', 'Sisa'], top.map((r) => [`${r.due || '-'}<br>${dueBadge(r.due, r.sisa)}`, esc(r.no), esc(r.client), rp(r.sisa)]), { num: [3] })}</div>
      <div class="c"><h3>Bayar vendor terdekat</h3>${table(['Jatuh tempo', 'Vendor', 'Invoice', 'Sisa'], nextBills.map((r) => [`${r.due_date}<br>${dueBadge(r.due_date, r.sisa)}`, esc(r.vendor), esc(r.bill_no), rp(r.sisa)]), { num: [3] })}${d.bills.length ? '' : '<p class="muted" style="font-size:12px">Upload invoice vendor di tab Hutang Vendor supaya jadwal bayar muncul di sini.</p>'}</div></div>
      <div class="g k2" style="margin-top:14px">
      ${S.owner ? '' : '<div class="c"><h3>Arus kas per bulan</h3>' + (d.cf.length ? d.cf.map((x) => `<div class="bar" style="grid-template-columns:70px 1fr 120px"><span>${ymLabel(x.ym)}</span><i style="width:${Math.max(2, (Math.abs(x.bersih) / Math.max(1, ...d.cf.map((y) => Math.abs(y.bersih)))) * 100)}%;${x.bersih < 0 ? 'background:var(--er)' : ''}"></i><span>${rp(x.bersih)}</span></div>`).join('') : '<p class="muted">Belum ada data.</p>') + '</div>'}${!S.owner ? '' : `<div class="c"><h3>🔒 Laba per bulan</h3>${(() => { const p = profitByYm(), o = opsByYm(); const ks = [...new Set([...Object.keys(p), ...Object.keys(o)])].sort(); const mx = Math.max(1, ...ks.map((k) => Math.abs((p[k]?.net || 0) - (o[k] || 0)))); return ks.length ? ks.map((k) => { const v = (p[k]?.net || 0) - (o[k] || 0); return `<div class="bar" style="grid-template-columns:70px 1fr 120px"><span>${ymLabel(k)}</span><i style="width:${Math.max(2, (Math.abs(v) / mx) * 100)}%;${v < 0 ? 'background:var(--er)' : ''}"></i><span>${rp(v)}</span></div>` }).join('') : '<p class="muted">Belum ada data.</p>' })()}</div>`}</div>
      <p class="muted" style="font-size:12px;margin-top:14px">${S.owner ? '🔒 Laba bersih memakai hitungan yang sama dengan menu 🔒 Keuntungan Bersih di Dashboard Master, lalu dikurangi biaya operasional (khusus pemilik). ' : ''}Data demo (KTDEMO) tidak dihitung.</p>`
  },
  ak() {
    const r = S.data.cf
    return `<div class="c"><div class="tools"><h3 style="margin:0;flex:1">Arus kas per bulan</h3>${addBar(['biaya', 'vendorpay', 'kasmasuk'])}<button class="btn s" data-x="ak">Download Excel</button></div>
      ${table(['Bulan', 'Masuk (bukti bayar portal)', 'Masuk lain', 'Bayar vendor', 'Biaya operasional', 'Bersih'], r.map((x) => [ymLabel(x.ym), rp(x.masuk_portal), rp(x.masuk_lain), rp(x.bayar_vendor), rp(x.biaya), `<b>${rp(x.bersih)}</b>`]), { num: [1, 2, 3, 4, 5] })}
      <p class="muted" style="font-size:12px">Uang masuk dihitung saat bukti bayar diterima (Lunas) di portal, ditambah catatan Kas Masuk Lain. Uang keluar dari catatan pembayaran vendor dan biaya operasional.</p></div>`
  },
  pi() {
    const r = arAll()
    const bk = [['Belum jatuh tempo', (x) => !(dueIn(x.due) < 0)], ['Telat 1–30 hari', (x) => dueIn(x.due) <= -1 && dueIn(x.due) >= -30], ['Telat 31–60 hari', (x) => dueIn(x.due) < -30 && dueIn(x.due) >= -60], ['Telat > 60 hari', (x) => dueIn(x.due) < -60]]
    const man = byFilter(S.data.cbills, 'fpk')
    return `${need40()}<div class="g k4">${bk.map(([l, f], i) => kpi(l, rp(sum(r.filter(f), 'sisa')), i === 0 ? 'wa' : 'er')).join('')}</div>
      <div class="c" style="margin-top:14px"><div class="tools"><h3 style="margin:0;flex:1">Piutang belum lunas, urut jatuh tempo (${r.length})</h3>${S.data.billsMissing ? '' : '<button class="btn" data-bill="k">⬆ Upload invoice klien</button>'}${addBar(['kasmasuk'], 'Catat pembayaran')}<button class="btn s" data-x="pi">Download Excel</button></div>
      ${table(['Jatuh tempo', 'Status', 'Sumber', 'Invoice', 'Klien', 'Total', 'Dibayar', 'Sisa', 'File', ''], r.map((x) => [x.due || '-', dueBadge(x.due, x.sisa), `<span class="b ${x.src === 'Portal' ? 'in' : 'wa'}">${x.src}</span>`, `${esc(x.no)}<br><small class="muted">${esc(x.ket)}</small>`, esc(x.client), rp(x.total), rp(x.dibayar), `<b>${rp(x.sisa)}</b>`, x.file ? fileBtn(...x.file) : '-', `<button class="btn s" data-add="kasmasuk" data-pre='${esc(JSON.stringify(x.pre))}' style="padding:3px 10px">+ Catat bayar</button>`]), { num: [5, 6, 7] })}
      <p class="muted" style="font-size:12px">Sumber <b>Portal</b> = invoice INVTAN yang terbit di portal, masuk otomatis (jatuh tempo dari termin). Sumber <b>Manual</b> = invoice yang Bos upload sendiri. Pembayaran yang dicatat di sini mengurangi piutang dan masuk ke Kas Masuk Lain; invoice portal yang sudah dibayar penuh otomatis berstatus Lunas di Dashboard Master dan portal klien.</p></div>
      ${S.data.billsMissing ? '' : `<div class="c" style="margin-top:14px"><div class="tools"><h3 style="margin:0;flex:1">Invoice klien manual (upload)</h3>${billFilter('fpk')}<button class="btn" data-bill="k">⬆ Upload invoice klien</button><button class="btn s" data-x="pim">Download Excel</button></div>
      ${table(['Jatuh tempo', 'Status', 'Invoice', 'Klien', 'Tgl invoice', 'Jumlah', 'Dibayar', 'Sisa', 'File', ''], man.map((x) => [x.due_date, dueBadge(x.due_date, x.sisa), esc(x.invoice_no), esc(x.clients?.name || x.client_name || '-'), x.tgl_invoice || '-', rp(x.jumlah), rp(x.dibayar), `<b>${rp(x.sisa)}</b>`, fileBtn('finance-docs', x.file_path), `<button class="btn s" data-bill="k:${x.id}" style="padding:3px 10px">Ubah</button> <button class="btn s" data-delbill="k:${x.id}" style="padding:3px 10px">Hapus</button>`]), { num: [5, 6, 7] })}</div>`}`
  },
  hv() {
    const r = S.data.vp, d = S.data, ob = d.bills.filter((x) => x.sisa > 0)
    const est = (b) => { const e = b.periode && d.vp.find((v) => v.ym === b.periode && v.vendor.toLowerCase() === b.vendor.toLowerCase()); return e ? `<br><small class="muted" title="Perkiraan dari resi portal untuk vendor dan bulan yang sama">portal: ${rp(e.tagihan)}</small>` : '' }
    const list = byFilter(d.bills, 'fhv')
    return `${need40()}<div class="g k4">${BUCKETS.map(([l, f, c]) => { const x = ob.filter((b) => f(dueIn(b.due_date))); return kpi(`${l} (${x.length})`, rp(sum(x, 'sisa')), c) }).join('')}${kpi(`Total belum dibayar (${ob.length})`, rp(sum(ob, 'sisa')))}</div>
      ${d.billsMissing ? '' : `<div class="c" style="margin-top:14px"><div class="tools"><h3 style="margin:0;flex:1">Jadwal bayar invoice vendor</h3>${billFilter('fhv')}<button class="btn" data-bill="v">⬆ Upload invoice vendor</button><button class="btn s" data-x="hvb">Download Excel</button></div>
      ${table(['Jatuh tempo', 'Status', 'Vendor', 'No. invoice', 'Jumlah', 'Dibayar', 'Sisa', 'File', ''], list.map((x) => [`<b>${x.due_date}</b>`, dueBadge(x.due_date, x.sisa), `${esc(x.vendor)}${x.periode ? `<br><small class="muted">kiriman ${ymLabel(x.periode)}</small>` : ''}`, `${esc(x.bill_no)}${x.tgl_invoice ? `<br><small class="muted">Tgl ${x.tgl_invoice}</small>` : ''}`, rp(x.jumlah) + est(x), rp(x.dibayar), `<b style="color:var(--${x.sisa > 0 ? 'wa' : 'ok'})">${rp(x.sisa)}</b>`, fileBtn('finance-docs', x.file_path), `${x.sisa > 0 ? `<button class="btn s" data-add="vendorpay" data-pre='${esc(JSON.stringify({ bill_id: x.id, vendor: x.vendor, periode: x.periode || (x.tgl_invoice || x.due_date).slice(0, 7), jumlah: x.sisa, keterangan: 'Bayar invoice ' + x.bill_no }))}' style="padding:3px 10px">✔ Dibayar</button> ` : ''}<button class="btn s" data-bill="v:${x.id}" style="padding:3px 10px">Ubah</button> <button class="btn s" data-delbill="v:${x.id}" style="padding:3px 10px">Hapus</button>`]), { num: [4, 5, 6] })}
      <p class="muted" style="font-size:12px">Upload PDF/Excel invoice dari vendor: nomor, jumlah dan jatuh tempo dibaca otomatis lalu Bos periksa sebelum simpan. Foto/scan dibaca dengan OCR (lebih lambat, cek angkanya). "Dibayar" mencatat pembayaran (masuk Arus Kas sebagai bayar vendor). Angka kecil "portal" di bawah Jumlah = perkiraan dari resi portal untuk vendor dan bulan kiriman yang sama, untuk mencocokkan tagihan vendor.</p></div>`}
      <div class="c" style="margin-top:14px"><div class="tools"><h3 style="margin:0;flex:1">Perkiraan tagihan vendor dari resi portal (per bulan kiriman)</h3>${addBar(['vendorpay', 'vendor'])}<button class="btn s" data-x="hv">Download Excel</button></div>
      ${table(['Bulan', 'Vendor', 'Resi', 'Biaya kirim', 'Asuransi', 'Pajak 1,1%', 'Tagihan', 'Dibayar', 'Sisa', ''], r.map((x) => [ymLabel(x.ym), esc(x.vendor), x.resi, rp(x.biaya_kirim), rp(x.biaya_asuransi), rp(x.pajak), rp(x.tagihan), rp(x.dibayar), `<b style="color:var(--${x.sisa > 0 ? 'wa' : 'ok'})">${rp(x.sisa)}</b>`, x.sisa > 0 ? `<button class="btn s" data-add="vendorpay" data-pre='${esc(JSON.stringify({ vendor: x.vendor, periode: x.ym, jumlah: x.sisa }))}' style="padding:3px 10px">+ Bayar</button>` : '']), { num: [2, 3, 4, 5, 6, 7, 8] })}
      <p class="muted" style="font-size:12px">Tagihan dihitung dari biaya vendor per resi di portal. Bila tagihan asli vendor berbeda, catat pembayaran sesuai yang dibayar; selisihnya terlihat di kolom Sisa.</p></div>
      <div class="c" style="margin-top:14px"><div class="tools"><h3 style="margin:0;flex:1">Pembayaran ke vendor</h3>${addBar(['vendorpay'])}</div>
      ${table(['Tanggal', 'Vendor', 'Untuk bulan', 'Invoice vendor', 'Jumlah', 'Keterangan', ''], S.data.vpay.map((x) => [x.tgl, esc(x.vendor), ymLabel(x.periode), esc(d.bills.find((b) => b.id === x.bill_id)?.bill_no || '-'), rp(x.jumlah), esc(x.keterangan), rowBtns('vendorpay', x.id)]), { num: [4] })}</div>
      ${catCard('vendor', 'Daftar vendor')}`
  },
  lb() {
    const p = profitByYm(), o = opsByYm(), ks = [...new Set([...Object.keys(p), ...Object.keys(o)])].sort()
    const cl = {}; S.data.pf.forEach((r) => { const x = (cl[r.client_id] ||= { n: r.client_name, resi: 0, omzet: 0, net: 0 }); x.resi += +r.resi; x.omzet += +r.omzet; x.net += +r.net_profit })
    const cr = Object.entries(cl).sort((a, b) => b[1].net - a[1].net)
    return `<div class="c"><div class="tools"><h3 style="margin:0;flex:1">Laba per bulan</h3>${addBar(['biaya'])}<button class="btn s" data-x="lb">Download Excel</button></div>
      ${table(['Bulan', 'Resi', 'Omzet', 'Laba bersih kiriman', 'Biaya operasional', 'Laba setelah biaya', 'Margin'], ks.map((k) => { const a = p[k] || { omzet: 0, net: 0, resi: 0 }, b = o[k] || 0, v = a.net - b; return [ymLabel(k), a.resi, rp(a.omzet), rp(a.net), rp(b), `<b style="color:var(--${v >= 0 ? 'ok' : 'er'})">${rp(v)}</b>`, a.omzet ? ((v / a.omzet) * 100).toFixed(1) + '%' : '-'] }), { num: [1, 2, 3, 4, 5, 6] })}</div>
      <div class="c" style="margin-top:14px"><div class="tools"><h3 style="margin:0;flex:1">Laba per klien</h3><button class="btn s" data-x="lbk">Download Excel</button></div>
      ${table(['Kode', 'Klien', 'Resi', 'Omzet', 'Laba bersih kiriman', 'Margin'], cr.map(([id, x]) => [esc(id), esc(x.n), x.resi, rp(x.omzet), `<b>${rp(x.net)}</b>`, x.omzet ? ((x.net / x.omzet) * 100).toFixed(1) + '%' : '-']), { num: [2, 3, 4, 5] })}
      <p class="muted" style="font-size:12px">Laba bersih kiriman = sama dengan 🔒 Keuntungan Bersih (sudah dikurangi titipan, cashback, pajak vendor, diskon, selisih asuransi dan e-Meterai). Biaya operasional tidak dibagi per klien.</p></div>`
  },
  by() {
    const r = S.data.ex, kat = {}; r.forEach((x) => (kat[x.kategori] = (kat[x.kategori] || 0) + +x.jumlah))
    return `<div class="c"><div class="tools"><h3 style="margin:0;flex:1">Biaya operasional (${r.length})</h3>${addBar(['biaya', 'kategori'])}<button class="btn s" data-x="by">Download Excel</button></div>
      ${table(['Tanggal', 'Kategori', 'Keterangan', 'Jumlah', 'Bukti', ''], r.map((x) => [x.tgl, esc(x.kategori), esc(x.keterangan), rp(x.jumlah), fileBtn('finance-docs', x.file_path), rowBtns('biaya', x.id)]), { num: [3] })}</div>
      <div class="g k2" style="margin-top:14px"><div class="c"><h3>Total per kategori</h3>${table(['Kategori', 'Jumlah'], Object.entries(kat).sort((a, b) => b[1] - a[1]).map(([k, v]) => [esc(k), rp(v)]), { num: [1] })}</div>
      ${catCard('biaya', 'Daftar kategori biaya')}</div>`
  },
  km() {
    return `<div class="c"><div class="tools"><h3 style="margin:0;flex:1">Kas masuk di luar portal</h3>${addBar(['kasmasuk'])}<button class="btn s" data-x="km">Download Excel</button></div>
      <p class="muted" style="margin-top:0">Untuk transfer klien yang tidak diunggah buktinya di portal, atau pemasukan lain. Bila untuk invoice tertentu, pilih invoicenya supaya piutang berkurang.</p>
      ${table(['Tanggal', 'Klien', 'Invoice', 'Jumlah', 'Keterangan', ''], S.data.ci.map((x) => [x.tgl, esc(x.clients?.name || '-'), esc(x.invoices?.invoice_no || S.data.cbills.find((b) => b.id === x.client_bill_id)?.invoice_no || '-'), rp(x.jumlah), esc(x.keterangan), rowBtns('kasmasuk', x.id)]), { num: [3] })}</div>`
  },
}

// ---------- Penagihan otomatis (n8n, SQL 0042, perintah Bos 2026-12-17) ----------------------------
// n8n mengirim email pengingat dari finance@ setiap pagi. Halaman ini: pengaturan, antrian hari ini, riwayat, jeda per klien, kunci n8n.
const TG = { st: null, q: [], log: [], keys: [], cl: [], err: '', newKey: '', loading: false, open: null }
async function loadTagih() {
  TG.loading = true; TG.err = ''; render()
  const [st, q, lg, ks, cl] = await Promise.all([
    sb.from('fin_tagih_setting').select('*').eq('id', 1).maybeSingle(),
    sb.rpc('fin_tagih_preview', { p_today: null }),
    sb.from('fin_tagih_log').select('*').order('sent_at', { ascending: false }).limit(200),
    sb.from('fin_api_keys').select('id, label, created_at, last_used_at, revoked_at').order('created_at', { ascending: false }),
    sb.from('clients').select('id, name, pic_email, tagih_off').order('name'),
  ])
  const e = [st, q, lg, ks, cl].find((r) => r.error)?.error
  TG.loading = false
  if (e) TG.err = /fin_tagih|fin_api|tagih_off|does not exist|function/i.test(e.message) ? 'Fitur penagihan belum aktif. Jalankan SQL 0042_penagihan.sql di Supabase dulu.' : e.message
  else Object.assign(TG, { st: st.data, q: q.data || [], log: lg.data || [], keys: ks.data || [], cl: (cl.data || []).filter((c) => !isDemo(c.id)) })
  render()
}
const tgStatus = { kirim: ['wa', 'Akan dikirim'], sudah: ['ok', 'Sudah dikirim'], tanpa_email: ['er', 'Email PIC kosong'], dijeda: ['in', 'Dijeda'] }
const tahapTxt = (n) => (n < 0 ? `H${n}` : n === 0 ? 'H0' : `H+${n}`)
V.tg = () => {
  if (TG.loading) return '<p class="muted">Memuat penagihan...</p>'
  if (TG.err) return `<div class="note" style="background:var(--wab);color:var(--wa)">${esc(TG.err)}</div>`
  if (!TG.st) return '<p class="muted">Memuat penagihan...</p>'
  const s = TG.st, live = s.mode === 'live'
  const keyBox = TG.newKey ? `<div class="note" style="background:var(--okb);color:var(--ok)"><b>Kunci baru (hanya tampil sekali, simpan sekarang di n8n):</b><br><code style="word-break:break-all">${esc(TG.newKey)}</code> <button class="btn s" id="tg-cpk">Salin</button></div>` : ''
  return `<div class="note" style="background:var(--${live ? 'okb' : 'wab'});color:var(--${live ? 'ok' : 'wa'})">${live ? '<b>Mode LIVE:</b> email pengingat dikirim ke Email PIC klien.' : `<b>Mode TES:</b> semua email pengingat hanya dikirim ke ${esc(s.email_tes)}, tidak ke klien.`}</div>
    <div class="g k2"><div class="c"><h3>Pengaturan</h3>
      <div class="frm" style="display:grid;gap:8px">
        <label>Mode <select id="tg-mode"><option value="tes"${live ? '' : ' selected'}>TES (hanya ke email tes)</option><option value="live"${live ? ' selected' : ''}>LIVE (ke klien)</option></select></label>
        <label>Email tes <input id="tg-tes" value="${esc(s.email_tes)}"></label>
        <label>Jadwal (hari terhadap jatuh tempo, minus = sebelum) <input id="tg-jd" value="${esc((s.jadwal || []).join(', '))}" placeholder="-3, 1, 7"></label>
        <label>Setelah tahap terakhir, ulangi tiap (hari, 0 = berhenti) <input id="tg-ul" type="number" min="0" value="${s.ulang_hari}"></label>
        <label>BCC (salinan) <input id="tg-bcc" value="${esc(s.bcc || '')}"></label>
        <div><button class="btn" id="tg-save">Simpan pengaturan</button> <button class="btn s" id="tg-reset" title="Hapus riwayat mode tes supaya tes bisa diulang">Ulang tes</button></div>
      </div>
      <p class="muted" style="font-size:12px">Invoice yang diingatkan: INVTAN portal berstatus Menunggu Pembayaran / Jatuh Tempo, dan invoice manual di tab Piutang Klien, selama masih ada sisa. Yang sudah unggah bukti bayar (Menunggu Verifikasi) tidak diingatkan. Setiap tahap hanya dikirim sekali per invoice.</p></div>
      <div class="c"><h3>Kunci n8n</h3><p class="muted" style="margin-top:0">Dipakai n8n untuk membaca daftar tagihan dan mencatat email terkirim. Tidak bisa membuka data lain.</p>${keyBox}
        <div class="tools"><input id="tg-kl" placeholder="Label, mis. n8n VPS" style="flex:1"><button class="btn s" id="tg-mkk">Buat kunci</button></div>
        ${table(['Label', 'Dibuat', 'Terakhir dipakai', ''], TG.keys.map((k) => [esc(k.label), k.created_at.slice(0, 10), k.last_used_at ? k.last_used_at.slice(0, 16).replace('T', ' ') : '-', k.revoked_at ? '<span class="b in">Dicabut</span>' : `<button class="btn s" data-tgrv="${k.id}" style="padding:3px 10px">Cabut</button>`]))}</div></div>
    <div class="c" style="margin-top:14px"><div class="tools"><h3 style="margin:0;flex:1">Antrian hari ini</h3><button class="btn s" id="tg-ref">Muat ulang</button></div>
      ${table(['Invoice', 'Klien', 'Email PIC', 'Jatuh tempo', 'Tahap', 'Sisa', 'Status', ''], TG.q.map((x, i) => [`${esc(x.invoice_no)}<br><small class="muted">${x.sumber}</small>`, esc(x.client_name), esc(x.email_klien || '-'), x.due_date, tahapTxt(x.tahap), rp(x.sisa), `<span class="b ${tgStatus[x.status]?.[0] || 'in'}">${tgStatus[x.status]?.[1] || x.status}</span>`, `<button class="btn s" data-tgv="${i}" style="padding:3px 10px">Lihat email</button>`]), { num: [5] })}
      ${TG.open != null && TG.q[TG.open] ? `<div class="c" style="margin-top:10px;background:#faf7f8"><b>${esc(TG.q[TG.open].subjek)}</b><br><small class="muted">Ke: ${esc(TG.q[TG.open].kirim_ke || '(belum ada email)')}${s.bcc ? ' · BCC: ' + esc(s.bcc) : ''}</small><pre style="white-space:pre-wrap;font-family:inherit;font-size:13px">${esc(TG.q[TG.open].isi)}</pre></div>` : ''}</div>
    <div class="g k2" style="margin-top:14px"><div class="c"><h3>Jeda penagihan per klien</h3><p class="muted" style="margin-top:0">Centang untuk berhenti mengirim pengingat ke klien itu. Email PIC diisi di Dashboard Master &gt; Master Klien.</p>
      ${table(['Klien', 'Email PIC', 'Jeda'], TG.cl.map((c) => [`${esc(c.name)}<br><small class="muted">${esc(c.id)}</small>`, c.pic_email ? esc(c.pic_email) : '<span class="b er">kosong</span>', `<input type="checkbox" data-tgoff="${esc(c.id)}"${c.tagih_off ? ' checked' : ''}>`]))}</div>
      <div class="c"><h3>Riwayat email terkirim</h3>
      ${table(['Waktu', 'Invoice', 'Tahap', 'Mode', 'Ke', 'Sisa'], TG.log.map((l) => [l.sent_at.slice(0, 16).replace('T', ' '), esc(l.invoice_no), tahapTxt(l.tahap), l.mode === 'live' ? 'Live' : 'Tes', esc(l.kirim_ke || '-'), rp(l.sisa)]), { num: [5] })}</div></div>`
}
$('#m').addEventListener('click', async (ev) => {
  const t = ev.target.closest('button'); if (!t || S.tab !== 'tg') return
  if (t.id === 'tg-ref') return loadTagih()
  if (t.dataset.tgv != null) { TG.open = TG.open === +t.dataset.tgv ? null : +t.dataset.tgv; return render() }
  if (t.id === 'tg-cpk') { navigator.clipboard?.writeText(TG.newKey).then(() => tst('Kunci disalin'), () => tst('Salin manual teks kuncinya')); return }
  if (t.id === 'tg-mkk') {
    t.disabled = true
    const { data, error } = await sb.rpc('fin_new_api_key', { p_label: $('#tg-kl').value })
    t.disabled = false
    if (error) return tst('Gagal membuat kunci: ' + error.message)
    TG.newKey = data; return loadTagih()
  }
  if (t.dataset.tgrv) {
    if (!confirm('Cabut kunci ini? n8n yang memakainya langsung berhenti menagih.')) return
    const { error } = await sb.rpc('fin_revoke_api_key', { p_id: +t.dataset.tgrv })
    if (error) return tst('Gagal: ' + error.message)
    tst('Kunci dicabut'); return loadTagih()
  }
  if (t.id === 'tg-reset') {
    if (!confirm('Hapus riwayat email TES? Email tes akan dikirim lagi pada jadwal n8n berikutnya.')) return
    const { data, error } = await sb.rpc('fin_tagih_reset_tes')
    if (error) return tst('Gagal: ' + error.message)
    tst(`${data} riwayat tes dihapus`); return loadTagih()
  }
  if (t.id === 'tg-save') {
    const jd = $('#tg-jd').value.split(/[,;\s]+/).filter(Boolean).map(Number)
    if (!jd.length || jd.some((n) => !Number.isInteger(n) || Math.abs(n) > 365)) return tst('Jadwal harus angka bulat, dipisah koma. Contoh: -3, 1, 7')
    const mails = (v) => v.split(/[,;\s]+/).filter(Boolean)
    const okMail = (x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)
    const tes = $('#tg-tes').value.trim(), bcc = mails($('#tg-bcc').value)
    if (!okMail(tes) || bcc.some((x) => !okMail(x))) return tst('Periksa penulisan email tes / BCC.')
    const mode = $('#tg-mode').value
    if (mode === 'live' && TG.st.mode !== 'live' && !confirm('Nyalakan mode LIVE? Mulai jadwal n8n berikutnya, email pengingat dikirim ke klien sungguhan.')) return
    const { error } = await sb.from('fin_tagih_setting').update({ mode, email_tes: tes, jadwal: [...new Set(jd)].sort((a, b) => a - b), ulang_hari: Math.max(0, Math.round(+$('#tg-ul').value) || 0), bcc: bcc.join(', ') || null, updated_at: new Date().toISOString() }).eq('id', 1)
    if (error) return tst('Gagal menyimpan: ' + error.message)
    tst('Pengaturan penagihan disimpan'); return loadTagih()
  }
})
$('#m').addEventListener('change', async (ev) => {
  const id = ev.target.dataset?.tgoff; if (!id) return
  const { error } = await sb.from('clients').update({ tagih_off: ev.target.checked }).eq('id', id)
  if (error) { tst('Gagal: ' + error.message); return loadTagih() }
  tst(ev.target.checked ? 'Penagihan klien ini dijeda' : 'Penagihan klien ini aktif lagi'); return loadTagih()
})

// ---------- tombol Tambah / Ubah: satu formulir di panel samping untuk setiap jenis data -------------
const catNames = (j) => S.data.cat.filter((c) => c.jenis === j).map((c) => c.nama)
// Invoice yang sudah lunas tidak ada di daftar piutang; saat mengubah catatan lama, invoicenya tetap ditampilkan supaya tidak hilang.
const invOpts = (row) => { const o = S.data.ar.map((x) => [x.invoice_id, `${x.invoice_no} · ${x.client_name} · sisa ${rp(x.sisa)}`]); return row?.invoice_id && !o.some((x) => x[0] === row.invoice_id) ? [[row.invoice_id, `${row.invoices?.invoice_no || 'Invoice'} · sudah lunas`], ...o] : o }
const billOpts = (row) => S.data.bills.filter((b) => b.sisa > 0 || b.id === row?.bill_id).map((b) => [b.id, `${b.vendor} · ${b.bill_no} · jatuh tempo ${b.due_date} · sisa ${rp(b.sisa)}`])
const cbillOpts = (row) => S.data.cbills.filter((b) => b.sisa > 0 || b.id === row?.client_bill_id).map((b) => [b.id, `${b.invoice_no} · ${b.clients?.name || b.client_name || '-'} · sisa ${rp(b.sisa)}`])
// Kolom ke-5 'b40' = isian yang baru ada setelah SQL 0040; disembunyikan bila SQL itu belum dijalankan.
const FORMS = {
  biaya: { label: 'Biaya', title: 'biaya operasional', table: 'fin_expenses', list: () => S.data.ex, fields: [
    ['tgl', 'Tanggal', 'date'], ['kategori', 'Kategori', 'pick', () => catNames('biaya')], ['jumlah', 'Jumlah (Rp)', 'money'], ['keterangan', 'Keterangan', 'text'],
    ['file_path', 'Bukti pengeluaran (opsional): foto, PDF atau Excel', 'file']] },
  vendorpay: { label: 'Pembayaran vendor', title: 'pembayaran ke vendor', table: 'fin_vendor_payments', list: () => S.data.vpay, fields: [
    ['tgl', 'Tanggal bayar', 'date'], ['bill_id', 'Untuk invoice vendor (opsional)', 'select', billOpts, 'b40'], ['vendor', 'Vendor', 'pick', () => catNames('vendor')], ['periode', 'Untuk bulan kiriman', 'month'], ['jumlah', 'Jumlah (Rp)', 'money'], ['keterangan', 'Keterangan', 'text']] },
  kasmasuk: { label: 'Kas masuk', title: 'kas masuk', table: 'fin_cash_in', list: () => S.data.ci, fields: [
    ['tgl', 'Tanggal', 'date'], ['invoice_id', 'Untuk invoice portal (opsional)', 'select', invOpts], ['client_bill_id', 'Untuk invoice manual (opsional)', 'select', cbillOpts, 'b40'], ['client_id', 'Dari klien (opsional)', 'select', () => S.data.cl.map((c) => [c.id, `${c.name} (${c.id})`])],
    ['jumlah', 'Jumlah (Rp)', 'money'], ['keterangan', 'Keterangan', 'text']] },
  kategori: { label: 'Kategori', title: 'kategori biaya', table: 'fin_categories', fixed: { jenis: 'biaya' }, fields: [['nama', 'Nama kategori', 'text']] },
  vendor: { label: 'Vendor', title: 'vendor', table: 'fin_categories', fixed: { jenis: 'vendor' }, fields: [['nama', 'Nama vendor', 'text']] },
}
const addBar = (keys, text) => keys.map((k) => `<button class="btn" data-add="${k}">+ ${keys.length === 1 && text ? text : 'Tambah ' + FORMS[k].label.toLowerCase()}</button>`).join('')
const rowBtns = (k, id) => `<button class="btn s" data-edit="${k}:${id}" style="padding:3px 10px">Ubah</button> <button class="btn s" data-del="${FORMS[k].table}:${id}" style="padding:3px 10px">Hapus</button>`
const catCard = (j, title) => `<div class="c"${j === 'vendor' ? ' style="margin-top:14px"' : ''}><div class="tools"><h3 style="margin:0;flex:1">${title}</h3>${addBar([j === 'biaya' ? 'kategori' : 'vendor'])}</div>
  ${S.data.catMissing ? '<p class="note">Jalankan SQL 0032_finance_categories.sql supaya daftar ini bisa ditambah.</p>' : ''}
  ${table(['Nama', ''], S.data.cat.filter((c) => c.jenis === j).map((c) => [esc(c.nama), c.id ? `<button class="btn s" data-del="fin_categories:${c.id}" style="padding:3px 10px">Hapus</button>` : '']))}</div>`

function openForm(key, id, pre = {}) {
  const f0 = FORMS[key], f = { ...f0, fields: f0.fields.filter((fd) => fd[4] !== 'b40' || !S.data.billsMissing) }, row = id ? f.list().find((x) => String(x.id) === String(id)) : { tgl: today(), periode: S.to, ...pre }
  if (!row) return tst('Data tidak ditemukan. Muat ulang halaman.')
  const v = (k) => row[k] ?? ''
  const input = ([k, label, type, opts]) => {
    const st = 'style="width:100%;margin:4px 0 10px"'
    if (type === 'select') return `<select id="ff-${k}" ${st}><option value="">(kosong)</option>${opts(row).map(([val, t]) => `<option value="${esc(val)}"${String(val) === String(v(k)) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`
    if (type === 'pick') return `<input id="ff-${k}" list="ff-${k}-l" value="${esc(v(k))}" placeholder="Pilih atau ketik baru" ${st}><datalist id="ff-${k}-l">${opts().map((o) => `<option value="${esc(o)}">`).join('')}</datalist>`
    if (type === 'file') return `${v(k) ? `<p style="margin:4px 0">${fileBtn('finance-docs', v(k))} <label class="muted" style="font-size:13px"><input type="checkbox" id="ff-${k}-del"> hapus bukti ini</label></p><small class="muted">Pilih file baru untuk mengganti:</small>` : ''}<input id="ff-${k}" type="file" accept=".pdf,.xlsx,.csv,image/*" ${st}>`
    if (type === 'money') return `<input id="ff-${k}" inputmode="numeric" value="${v(k) ? Number(v(k)).toLocaleString('id-ID') : ''}" placeholder="0" ${st}>`
    return `<input id="ff-${k}" type="${type}" value="${esc(v(k))}" ${st}>`
  }
  const dr = $('#dr')
  dr.innerHTML = `<button class="x">×</button><h3>${id ? 'Ubah' : 'Tambah'} ${f.title}</h3>
    ${f.fields.map((fd) => `<label class="muted" style="font-size:13px">${fd[1]}</label>${input(fd)}`).join('')}
    <button class="btn" id="ff-go" style="width:100%">Simpan</button><p class="err" id="ff-err"></p>`
  dr.classList.add('o')
  const inv = $('#ff-invoice_id')
  if (inv) inv.onchange = () => { const x = S.data.ar.find((a) => a.invoice_id === inv.value); if (x) { $('#ff-client_id').value = x.client_id; if (!num($('#ff-jumlah').value)) $('#ff-jumlah').value = Number(x.sisa).toLocaleString('id-ID') } }
  const cbs = $('#ff-client_bill_id')
  if (cbs) cbs.onchange = () => { const x = S.data.cbills.find((a) => String(a.id) === cbs.value); if (x) { if (x.client_id) $('#ff-client_id').value = x.client_id; if (!num($('#ff-jumlah').value)) $('#ff-jumlah').value = Number(x.sisa).toLocaleString('id-ID') } }
  const bs = $('#ff-bill_id')
  if (bs) bs.onchange = () => { const x = S.data.bills.find((a) => String(a.id) === bs.value); if (x) { $('#ff-vendor').value = x.vendor; $('#ff-periode').value = x.periode || (x.tgl_invoice || x.due_date).slice(0, 7); if (!num($('#ff-jumlah').value)) $('#ff-jumlah').value = Number(x.sisa).toLocaleString('id-ID') } }
  dr.querySelector('.x').onclick = () => dr.classList.remove('o')
  $('#ff-go').onclick = async () => {
    const out = { ...(f.fixed || {}) }
    let upFile = null, dropOld = false
    for (const [k, label, type] of f.fields) {
      if (type === 'file') {
        upFile = $('#ff-' + k).files[0] || null
        dropOld = !!row[k] && (!!upFile || !!$('#ff-' + k + '-del')?.checked)
        if (upFile && upFile.size > 15 * 1024 * 1024) return ($('#ff-err').textContent = 'File terlalu besar (maks 15 MB).')
        if (dropOld && !upFile) out[k] = null
        continue
      }
      const raw = $('#ff-' + k).value.trim()
      out[k] = type === 'money' ? num(raw) : raw || null
      if (['bill_id', 'client_bill_id'].includes(k) && out[k]) out[k] = Number(out[k])
      if (['tgl', 'periode', 'jumlah', 'kategori', 'vendor', 'nama'].includes(k) && !out[k]) return ($('#ff-err').textContent = `Isi ${label.toLowerCase()}.`)
    }
    $('#ff-go').disabled = true
    // Bukti pengeluaran: diunggah dulu ke bucket privat finance-docs, lalu path-nya disimpan bersama data.
    let newPath = null
    if (upFile) {
      newPath = `biaya/${out.tgl || today()}/${Date.now()}-${safeName(upFile.name)}`
      const up = await sb.storage.from('finance-docs').upload(newPath, upFile, { contentType: upFile.type || undefined })
      if (up.error) { $('#ff-go').disabled = false; return ($('#ff-err').textContent = 'Upload bukti gagal: ' + up.error.message + (/bucket/i.test(up.error.message) ? ' (jalankan SQL 0040 dulu)' : '')) }
      out.file_path = newPath
    }
    const q = id ? sb.from(f.table).update(out).eq('id', id) : sb.from(f.table).insert(out)
    const { error } = await q
    $('#ff-go').disabled = false
    if (error && newPath) await sb.storage.from('finance-docs').remove([newPath])
    if (!error && dropOld && row.file_path) await sb.storage.from('finance-docs').remove([row.file_path])
    let lun = false
    // Kas masuk untuk invoice: status invoice ikut berubah (Lunas bila sudah penuh), juga invoice lama bila pilihannya diganti.
    if (!error && key === 'kasmasuk') { const ids = [...new Set([out.invoice_id, id ? row.invoice_id : null].filter(Boolean))]; const st = await Promise.all(ids.map((x) => syncInvoicePaid(sb, x))); lun = st.includes('Lunas') }
    if (error) return ($('#ff-err').textContent = /file_path/.test(error.message) ? 'Jalankan SQL 0041_finance_expense_receipt.sql dulu supaya bukti bisa disimpan.' : /duplicate|unique/i.test(error.message) ? 'Nama itu sudah ada.' : /fin_categories/.test(error.message) ? 'Jalankan SQL 0032_finance_categories.sql dulu.' : 'Gagal menyimpan: ' + error.message)
    // Kategori/vendor baru yang diketik di formulir ikut disimpan ke daftar supaya muncul lagi berikutnya.
    const nc = key === 'biaya' ? ['biaya', out.kategori] : key === 'vendorpay' ? ['vendor', out.vendor] : null
    if (nc && !S.data.catMissing && !catNames(nc[0]).includes(nc[1])) await sb.from('fin_categories').insert({ jenis: nc[0], nama: nc[1] })
    dr.classList.remove('o')
    tst((id ? 'Perubahan tersimpan' : 'Tersimpan') + (lun ? '. Invoice ditandai Lunas.' : ''))
    load()
  }
}

// ---------- upload invoice (hutang vendor 'v' / piutang klien manual 'k') ---------------------------------
const BILL = {
  v: { table: 'fin_bills', title: 'invoice vendor', dir: 'hutang', list: () => S.data.bills, noKey: 'bill_no' },
  k: { table: 'fin_client_bills', title: 'invoice klien (manual)', dir: 'piutang', list: () => S.data.cbills, noKey: 'invoice_no' },
}
const safeName = (n) => n.normalize('NFKD').replace(/[^\w.-]+/g, '_').slice(-80)
function openBill(kind, id) {
  const B = BILL[kind], row = id ? B.list().find((x) => String(x.id) === String(id)) : {}
  if (!row) return tst('Data tidak ditemukan. Muat ulang halaman.')
  const v = (k) => esc(row[k] ?? ''), st = 'style="width:100%;margin:4px 0 10px"', lb = (t) => `<label class="muted" style="font-size:13px">${t}</label>`
  const who = kind === 'v'
    ? `${lb('Vendor')}<input id="bf-vendor" list="bf-vl" value="${v('vendor')}" placeholder="Pilih atau ketik" ${st}><datalist id="bf-vl">${catNames('vendor').map((o) => `<option value="${esc(o)}">`).join('')}</datalist>`
    : `${lb('Klien')}<select id="bf-client" ${st}><option value="">(belum ada di Master Klien, ketik nama di bawah)</option>${S.data.cl.map((c) => `<option value="${esc(c.id)}"${c.id === row.client_id ? ' selected' : ''}>${esc(c.name)} (${esc(c.id)})</option>`).join('')}</select>
       ${lb('Nama penagihan (bila klien belum ada di daftar)')}<input id="bf-cname" value="${v('client_name')}" ${st}>`
  const dr = $('#dr')
  dr.innerHTML = `<button class="x">×</button><h3>${id ? 'Ubah' : 'Upload'} ${B.title}</h3>
    ${lb(id ? 'Ganti file (opsional)' : 'File invoice: PDF, Excel (.xlsx/.csv) atau foto')}<input type="file" id="bf-file" accept=".pdf,.xlsx,.csv,image/*" ${st}>
    ${row.file_path ? `<p style="margin:0 0 8px">${fileBtn('finance-docs', row.file_path)}</p>` : ''}
    <div id="bf-msg" class="note" style="display:none"></div><div id="bf-prev"></div>
    ${who}
    ${lb('Nomor invoice')}<input id="bf-no" value="${v(B.noKey)}" ${st}>
    ${lb('Tanggal invoice')}<input id="bf-tgl" type="date" value="${v('tgl_invoice')}" ${st}>
    ${lb('<b>Jatuh tempo</b>')}<input id="bf-due" type="date" value="${v('due_date')}" ${st}>
    ${kind === 'v' ? `${lb('Untuk bulan kiriman (opsional)')}<input id="bf-per" type="month" value="${v('periode')}" ${st}>` : ''}
    ${lb('Jumlah tagihan (Rp)')}<input id="bf-jml" inputmode="numeric" value="${row.jumlah ? Number(row.jumlah).toLocaleString('id-ID') : ''}" placeholder="0" ${st}>
    ${lb('Keterangan')}<input id="bf-ket" value="${v('keterangan')}" ${st}>
    <button class="btn" id="bf-go" style="width:100%">Simpan</button><p class="err" id="bf-err"></p>`
  dr.classList.add('o')
  dr.querySelector('.x').onclick = () => dr.classList.remove('o')
  const msg = (t, warn) => { const m = $('#bf-msg'); m.style.display = t ? '' : 'none'; m.style.background = warn ? 'var(--wab)' : ''; m.style.color = warn ? 'var(--wa)' : ''; m.innerHTML = t }
  const set = (sel, val) => { if (val && $(sel)) $(sel).value = val }
  $('#bf-file').onchange = async () => {
    const f = $('#bf-file').files[0]
    $('#bf-prev').innerHTML = ''
    if (!f) return msg('')
    if (f.size > 15 * 1024 * 1024) { $('#bf-file').value = ''; return msg('File terlalu besar (maks 15 MB).', true) }
    if (f.type.startsWith('image/')) { const u = URL.createObjectURL(f); $('#bf-prev').innerHTML = `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="" style="width:100%;border:1px solid var(--bd);border-radius:8px;margin-bottom:10px"></a>` }
    msg('Membaca file...')
    let got
    const prog = (st, p) => msg(`File hasil scan/foto, sedang dibaca (OCR)... ${/recogniz/i.test(st) ? Math.round((p || 0) * 100) + '%' : ''}<br><small>Pertama kali bisa 10–30 detik.</small>`)
    try { got = await readInvoiceFile(f, prog) } catch (e) { return msg('File tidak bisa dibaca otomatis (' + esc(e?.message || e) + '). Isi manual di bawah.', true) }
    if (got.text.replace(/\s/g, '').length < 20) return msg('Tulisan di file ini tidak terbaca. Isi manual di bawah.', true)
    const p = parseInvoice(got.lines, catNames('vendor'), S.data.cl)
    if (kind === 'v') { if (!$('#bf-vendor').value) set('#bf-vendor', p.vendor); set('#bf-per', p.periode) } else if (p.client_id && !$('#bf-client').value) set('#bf-client', p.client_id)
    set('#bf-no', p.bill_no); set('#bf-tgl', p.tgl_invoice); set('#bf-due', p.due_date)
    if (p.jumlah) $('#bf-jml').value = p.jumlah.toLocaleString('id-ID')
    const miss = [!p.bill_no && 'nomor invoice', !p.due_date && 'jatuh tempo', !p.jumlah && 'jumlah'].filter(Boolean)
    msg(`${got.kind === 'scan' || got.kind === 'image' ? 'Dibaca dengan OCR, <b>cek angkanya teliti</b>. ' : ''}Terbaca: ${p.found.length ? esc(p.found.join(', ')) : 'tidak ada'}.${miss.length ? ` <b>Belum terbaca: ${miss.join(', ')}</b>, isi manual.` : ''} Periksa semua isian sebelum Simpan.`, miss.length > 0)
    logEv('finance.parse_invoice', f.name, { jenis: kind, terbaca: p.found, kurang: miss })
  }
  $('#bf-go').onclick = async () => {
    const out = { [B.noKey]: $('#bf-no').value.trim(), tgl_invoice: $('#bf-tgl').value || null, due_date: $('#bf-due').value || null, jumlah: num($('#bf-jml').value), keterangan: $('#bf-ket').value.trim() || null }
    if (kind === 'v') { out.vendor = $('#bf-vendor').value.trim(); out.periode = $('#bf-per').value || null } else { out.client_id = $('#bf-client').value || null; out.client_name = $('#bf-cname').value.trim() || null }
    const err = (t) => ($('#bf-err').textContent = t)
    if (kind === 'v' && !out.vendor) return err('Isi vendor.')
    if (kind === 'k' && !out.client_id && !out.client_name) return err('Pilih klien atau isi nama penagihan.')
    if (!out[B.noKey]) return err('Isi nomor invoice.')
    if (!out.due_date) return err('Isi tanggal jatuh tempo.')
    if (!out.jumlah) return err('Isi jumlah tagihan.')
    const f = $('#bf-file').files[0]
    $('#bf-go').disabled = true; err('')
    let path = null
    if (f) {
      path = `${B.dir}/${(out.tgl_invoice || out.due_date).slice(0, 7)}/${Date.now()}-${safeName(f.name)}`
      const up = await sb.storage.from('finance-docs').upload(path, f, { contentType: f.type || undefined })
      if (up.error) { $('#bf-go').disabled = false; return err('Upload file gagal: ' + up.error.message + (/bucket/i.test(up.error.message) ? ' (jalankan SQL 0040 dulu)' : '')) }
      out.file_path = path
    }
    const { error } = id ? await sb.from(B.table).update(out).eq('id', id) : await sb.from(B.table).insert(out)
    $('#bf-go').disabled = false
    if (error) {
      if (path) await sb.storage.from('finance-docs').remove([path])
      return err(/duplicate|unique/i.test(error.message) ? 'Nomor invoice itu sudah pernah disimpan.' : 'Gagal menyimpan: ' + error.message)
    }
    if (path && id && row.file_path) await sb.storage.from('finance-docs').remove([row.file_path])
    if (kind === 'v' && !S.data.catMissing && !catNames('vendor').includes(out.vendor)) await sb.from('fin_categories').insert({ jenis: 'vendor', nama: out.vendor })
    if (f) logEv('finance.upload_invoice', path, { jenis: kind, nomor: out[B.noKey] })
    dr.classList.remove('o')
    tst(id ? 'Perubahan tersimpan' : 'Invoice tersimpan')
    load()
  }
}

$('#m').addEventListener('change', (ev) => { const t = ev.target; if (t.dataset?.flt) { S[t.dataset.flt] = t.value; render() } })

$('#m').addEventListener('click', async (ev) => {
  const t = ev.target.closest('button')
  if (!t) return
  if (t.id === 'pg') { S.from = $('#p1').value || S.from; S.to = $('#p2').value || S.to; if (S.from > S.to) [S.from, S.to] = [S.to, S.from]; return load() }
  if (t.dataset.x) return X[t.dataset.x]()
  if (t.dataset.bill) { const [k, id] = t.dataset.bill.split(':'); return openBill(k, id) }
  if (t.dataset.file) {
    const [bucket, path] = t.dataset.file.split('|')
    const w = window.open('', '_blank')
    const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, 300)
    if (error || !data?.signedUrl) { w?.close(); return tst('File tidak bisa dibuka: ' + (error?.message || '')) }
    logEv('finance.open_file', bucket + '/' + path)
    if (w) w.location = data.signedUrl; else location.href = data.signedUrl
    return
  }
  if (t.dataset.delbill) {
    const [k, id] = t.dataset.delbill.split(':'), B = BILL[k], row = B.list().find((x) => String(x.id) === id)
    if (!confirm(`Hapus ${B.title} ${row?.[B.noKey] || ''}? Pembayaran yang sudah dicatat tetap ada (tidak lagi tertaut). Penghapusan tercatat di Audit Log.`)) return
    const { error } = await sb.from(B.table).delete().eq('id', id)
    if (error) return tst('Gagal menghapus: ' + error.message)
    if (row?.file_path) await sb.storage.from('finance-docs').remove([row.file_path])
    tst('Dihapus'); return load()
  }
  if (t.dataset.add) return openForm(t.dataset.add, null, t.dataset.pre ? JSON.parse(t.dataset.pre) : {})
  if (t.dataset.edit) { const [k, id] = t.dataset.edit.split(':'); return openForm(k, id) }
  if (t.dataset.del) {
    const [tb, id] = t.dataset.del.split(':')
    if (!confirm('Hapus catatan ini? Penghapusan tetap tercatat di Audit Log.')) return
    const inv = tb === 'fin_cash_in' ? S.data.ci.find((x) => String(x.id) === String(id))?.invoice_id : null
    const bukti = tb === 'fin_expenses' ? S.data.ex.find((x) => String(x.id) === String(id))?.file_path : null
    const { error } = await sb.from(tb).delete().eq('id', id)
    if (error) return tst('Gagal menghapus: ' + error.message)
    if (bukti) await sb.storage.from('finance-docs').remove([bukti])
    if (inv) await syncInvoicePaid(sb, inv)
    tst('Dihapus'); return load()
  }
})

const X = {
  ak: () => xlsx('arus-kas', ['Bulan', 'Masuk portal', 'Masuk lain', 'Bayar vendor', 'Biaya operasional', 'Bersih'], S.data.cf.map((x) => [x.ym, +x.masuk_portal, +x.masuk_lain, +x.bayar_vendor, +x.biaya, +x.bersih])),
  pi: () => xlsx('piutang-klien', ['Jatuh tempo', 'Telat (hari)', 'Sumber', 'Invoice', 'Kode klien', 'Klien', 'Keterangan', 'Total', 'Dibayar', 'Sisa'], arAll().map((x) => [x.due, x.due ? Math.max(0, -dueIn(x.due)) : '', x.src, x.no, x.client_id, x.client, x.ket, x.total, x.dibayar, x.sisa])),
  pim: () => xlsx('invoice-klien-manual', ['Jatuh tempo', 'Invoice', 'Kode klien', 'Klien', 'Tgl invoice', 'Jumlah', 'Dibayar', 'Sisa', 'Keterangan'], byFilter(S.data.cbills, 'fpk').map((x) => [x.due_date, x.invoice_no, x.client_id, x.clients?.name || x.client_name, x.tgl_invoice, +x.jumlah, x.dibayar, x.sisa, x.keterangan])),
  hvb: () => xlsx('jadwal-bayar-vendor', ['Jatuh tempo', 'Telat (hari)', 'Vendor', 'No. invoice', 'Tgl invoice', 'Bulan kiriman', 'Jumlah', 'Dibayar', 'Sisa', 'Keterangan'], byFilter(S.data.bills, 'fhv').map((x) => [x.due_date, x.sisa > 0 ? Math.max(0, -dueIn(x.due_date)) : '', x.vendor, x.bill_no, x.tgl_invoice, x.periode, +x.jumlah, x.dibayar, x.sisa, x.keterangan])),
  hv: () => xlsx('hutang-vendor', ['Bulan', 'Vendor', 'Resi', 'Biaya kirim', 'Asuransi', 'Pajak 1,1%', 'Tagihan', 'Dibayar', 'Sisa'], S.data.vp.map((x) => [x.ym, x.vendor, +x.resi, +x.biaya_kirim, +x.biaya_asuransi, +x.pajak, +x.tagihan, +x.dibayar, +x.sisa])),
  lb: () => { const p = profitByYm(), o = opsByYm(); return xlsx('laba-bulanan', ['Bulan', 'Resi', 'Omzet', 'Laba bersih kiriman', 'Biaya operasional', 'Laba setelah biaya'], [...new Set([...Object.keys(p), ...Object.keys(o)])].sort().map((k) => [k, p[k]?.resi || 0, p[k]?.omzet || 0, p[k]?.net || 0, o[k] || 0, (p[k]?.net || 0) - (o[k] || 0)])) },
  lbk: () => xlsx('laba-per-klien', ['Bulan', 'Kode', 'Klien', 'Resi', 'Omzet', 'Titipan', 'Biaya vendor', 'Laba bersih kiriman'], S.data.pf.map((x) => [x.ym, x.client_id, x.client_name, +x.resi, +x.omzet, +x.titipan, +x.vendor_cost, +x.net_profit])),
  by: () => xlsx('biaya-operasional', ['Tanggal', 'Kategori', 'Keterangan', 'Jumlah', 'Ada bukti'], S.data.ex.map((x) => [x.tgl, x.kategori, x.keterangan, +x.jumlah, x.file_path ? 'Ya' : 'Tidak'])),
  km: () => xlsx('kas-masuk-lain', ['Tanggal', 'Kode klien', 'Klien', 'Invoice', 'Jumlah', 'Keterangan'], S.data.ci.map((x) => [x.tgl, x.client_id, x.clients?.name, x.invoices?.invoice_no, +x.jumlah, x.keterangan])),
}

const num = (s) => Math.round(Number(String(s).replace(/[^\d]/g, '')) || 0)
$('#nav').onclick = (ev) => { const b = ev.target.closest('[data-t]'); if (!b) return; S.tab = b.dataset.t; render(); if (S.tab === 'tg') loadTagih() }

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
    if (!prof || prof.role !== 'master' || !prof.active || owner !== true) {
      // Tidak dikeluarkan dari Dashboard Master (sesi dipakai bersama); cukup ditolak di sini.
      stop()
      show($('#f-login'), false)
      $('#lg-err').innerHTML = (prof?.role === 'master' ? 'Dashboard Finance khusus akun pemilik. <a href="/admin.html">Kembali ke Dashboard Master</a>' : 'Dashboard Finance khusus akun pemilik TANLOGSID. <a href="/">Kembali ke portal</a>')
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
// Aktivitas dibagi antar tab/halaman (admin, Keuangan, CRM memakai login yang sama): tab yang lama tidak disentuh tidak lagi
// mengeluarkan tab lain yang sedang dipakai. Keluar hanya di browser ini (scope local), bukan di semua perangkat. Perbaikan 2026-12-14.
const ACT = 'tanlogs-admin-active'
let lastActive = Date.now()
const touch = () => { const n = Date.now(); if (n - lastActive < 30_000) return; lastActive = n; try { localStorage.setItem(ACT, String(n)) } catch { /* abaikan */ } }
;['click', 'keydown', 'scroll', 'mousemove', 'touchstart'].forEach((ev) => addEventListener(ev, touch, { passive: true }))
try { localStorage.setItem(ACT, String(lastActive)) } catch { /* abaikan */ }
setInterval(() => { const last = Math.max(lastActive, Number(localStorage.getItem(ACT)) || 0); if (S.me && Date.now() - last > 2 * 60 * 60 * 1000) sb.auth.signOut({ scope: 'local' }) }, 60_000)
