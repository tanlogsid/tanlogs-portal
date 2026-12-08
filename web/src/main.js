// TANLOGS Portal Klien
// Semua data diambil dari Supabase SETELAH login. Database (RLS) yang
// memastikan setiap akun hanya menerima datanya sendiri; kode ini tidak
// memuat data, password, atau kolom internal apa pun.
import './style.css'
import { createClient } from '@supabase/supabase-js'
import { readSheet } from 'read-excel-file/browser'
import writeExcelFile from 'write-excel-file/browser'

// URL proyek saja (https://xxxx.supabase.co); buang /rest/v1 atau garis miring bila ikut tertempel.
const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '')
const sb = createClient(SUPABASE_URL, String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim(), {
  // Sesi portal dan admin disimpan terpisah supaya tidak saling mengeluarkan.
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'tanlogs-portal-auth' },
})

// ---------- util -----------------------------------------------------------
const $ = (s) => document.querySelector(s)
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const rp = (n) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID')
const fd = (d) => (d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '–')
const show = (el, on) => el.classList.toggle('hidden', !on)
// Supabase membatasi 1.000 baris per permintaan; ambil bertahap.
async function fetchAll(build, page = 1000) {
  const out = []
  for (let from = 0; ; from += page) {
    const { data, error } = await build().range(from, from + page - 1)
    if (error) return { data: out, error }
    out.push(...data)
    if (data.length < page) return { data: out, error: null }
  }
}
const IDLE_LIMIT_MS = 8 * 60 * 60 * 1000 // keluar otomatis setelah 8 jam tidak aktif

const ST = ['Pickup', 'Di gudang asal', 'Dalam perjalanan', 'Di hub tujuan', 'Kurir mengantar', 'Delivered (POD)']
const stBadge = (s) => `<span class="b ${s === 5 ? 'ok' : s >= 2 ? 'in' : 'wa'}">${esc(ST[s] ?? '–')}</span>`
const invBadge = (s) => `<span class="b ${s === 'Lunas' ? 'ok' : s === 'Jatuh Tempo' ? 'er' : s === 'Dibatalkan' ? '' : 'wa'}">${esc(s)}</span>`

// ---------- state ------------------------------------------------------------
const S = {
  profile: null,
  clients: [],   // klien yang boleh dilihat akun ini (1 untuk klien, beberapa untuk grup)
  pick: '',      // filter klien untuk akun grup ('' = semua anggota)
  shipments: [],
  invoices: [],
  tickets: [],
  bookings: [],
}
const scoped = (list) => (S.pick ? list.filter((x) => x.client_id === S.pick) : list)
const clientName = (id) => S.clients.find((c) => c.id === id)?.name ?? id
const multi = () => S.clients.length > 1

// ---------- login -------------------------------------------------------------
const forms = ['f-login', 'f-forgot', 'f-newpass']
const showForm = (id) => forms.forEach((f) => show($('#' + f), f === id))

$('#go-forgot').onclick = () => showForm('f-forgot')
$('#go-login').onclick = () => showForm('f-login')

$('#f-login').onsubmit = async (e) => {
  e.preventDefault()
  $('#lg-err').textContent = ''
  const { error } = await sb.auth.signInWithPassword({ email: $('#lg-email').value.trim(), password: $('#lg-pass').value })
  $('#lg-pass').value = ''
  if (error) $('#lg-err').textContent = 'Email atau password salah.'
}

$('#f-forgot').onsubmit = async (e) => {
  e.preventDefault()
  await sb.auth.resetPasswordForEmail($('#fg-email').value.trim(), { redirectTo: location.origin })
  // Pesan sama untuk email terdaftar atau tidak, supaya daftar akun tidak bisa ditebak.
  $('#fg-msg').textContent = 'Jika email terdaftar, link reset sudah dikirim. Cek inbox dan folder spam.'
}

$('#f-newpass').onsubmit = async (e) => {
  e.preventDefault()
  const a = $('#np-1').value, b = $('#np-2').value
  if (a.length < 10) return ($('#np-err').textContent = 'Minimal 10 karakter.')
  if (a !== b) return ($('#np-err').textContent = 'Kedua password tidak sama.')
  const { error } = await sb.auth.updateUser({ password: a })
  $('#np-1').value = $('#np-2').value = ''
  if (error) return ($('#np-err').textContent = 'Gagal menyimpan: ' + error.message)
  history.replaceState(null, '', location.pathname)
  start()
}

$('#logout').onclick = () => sb.auth.signOut()

let needNewPassword = /type=(invite|recovery)/.test(location.hash)
sb.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') needNewPassword = true
  if (!session) return stop()
  if (needNewPassword) {
    show($('#lg'), true)
    $('#lg-title').textContent = 'Atur password akun Anda'
    return showForm('f-newpass')
  }
  if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') start()
})

let lastActive = Date.now()
;['click', 'keydown', 'scroll'].forEach((ev) => addEventListener(ev, () => (lastActive = Date.now()), { passive: true }))
setInterval(() => { if (S.profile && Date.now() - lastActive > IDLE_LIMIT_MS) sb.auth.signOut() }, 60_000)

function stop() {
  Object.assign(S, { profile: null, clients: [], pick: '', shipments: [], invoices: [], tickets: [], bookings: [] })
  $('#m').innerHTML = ''
  ;['#hd', '#nav'].forEach((s) => show($(s), false))
  show($('#lg'), true)
  $('#lg-title').textContent = 'Masuk ke portal klien'
  showForm('f-login')
}

let starting = false
async function start() {
  if (starting) return
  starting = true
  try {
    const { data: { user } } = await sb.auth.getUser()
    const { data: prof, error } = await sb.from('profiles').select('*').eq('id', user?.id).maybeSingle()
    if (error || !prof || !prof.active) {
      await sb.auth.signOut({ scope: 'local' })
      $('#lg-err').textContent = 'Akun belum aktif. Hubungi TANLOGS.'
      return
    }
    if (prof.role === 'master') {
      // Area master ada di aplikasi terpisah (admin). Portal klien tidak memuatnya.
      $('#lg-err').textContent = 'Akun master masuk lewat alamat admin, bukan portal klien.'
      await sb.auth.signOut({ scope: 'local' })
      return
    }
    S.profile = prof
    await loadAll()
    show($('#lg'), false)
    ;['#hd', '#nav'].forEach((s) => show($(s), true))
    renderHeader()
    go('rs')
  } finally {
    starting = false
  }
}

async function loadAll() {
  const [c, s, i, t, b] = await Promise.all([
    sb.from('clients').select('id,name,billing_cycle,payment_terms_days').order('id'),
    fetchAll(() => sb.from('shipments').select('*').order('ship_date', { ascending: false }).order('awb')),
    sb.from('invoices').select('*').order('period_start', { ascending: false }),
    sb.from('tickets').select('*').order('created_at', { ascending: false }),
    sb.from('bookings').select('*').order('created_at', { ascending: false }).limit(500),
  ])
  S.clients = c.data ?? []
  S.shipments = s.data ?? []
  S.invoices = i.data ?? []
  S.tickets = t.data ?? []
  S.bookings = b.data ?? []
}

function renderHeader() {
  $('#who').textContent = S.profile.display_name || (multi() ? 'Akun grup' : clientName(S.clients[0]?.id))
  const sel = $('#client-pick')
  show(sel, multi())
  if (multi()) {
    sel.innerHTML = '<option value="">Semua klien grup</option>' +
      S.clients.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')
    sel.onchange = () => { S.pick = sel.value; go(cur) }
  }
}

// ---------- navigasi -------------------------------------------------------------
const TABS = [['rs', 'Ringkasan'], ['pg', 'Pengiriman'], ['cr', 'Cek Resi'], ['kd', 'Kendala & Tiket'],
  ['up', 'Upload Booking'], ['iv', 'Invoice & Pembayaran']]
let cur = 'rs'
$('#nav').innerHTML = TABS.map(([k, n]) => `<button data-t="${k}">${n}</button>`).join('')
$('#nav').onclick = (e) => { if (e.target.dataset.t) go(e.target.dataset.t) }
function go(t) {
  cur = t
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.t === t))
  $('#m').onclick = null
  $('#m').innerHTML = V[t]()
  I[t]?.()
  $('#dr').classList.remove('o')
}

// ---------- tampilan --------------------------------------------------------------
const V = {}, I = {}

const bars = (pairs) => {
  const max = Math.max(1, ...pairs.map((p) => p[1]))
  return pairs.slice(0, 6).map(([k, v]) =>
    `<div class="bar"><span>${esc(k)}</span><i style="width:${(v / max) * 100}%"></i><span>${v}</span></div>`).join('') || '<p class="muted">Belum ada data.</p>'
}
const countBy = (list, f) => Object.entries(list.reduce((o, x) => ((o[f(x)] = (o[f(x)] || 0) + 1), o), {})).sort((a, b) => b[1] - a[1])

V.rs = () => {
  const L = scoped(S.shipments)
  const month = new Date().toISOString().slice(0, 7)
  const thisMonth = L.filter((d) => d.ship_date.startsWith(month))
  const open = scoped(S.invoices).filter((x) => !['Lunas', 'Dibatalkan'].includes(x.status))
  return `<div class="g k4">
    <div class="c kpi"><small>Total kiriman</small><div>${L.length}</div></div>
    <div class="c kpi"><small>Kiriman bulan ini</small><div>${thisMonth.length}</div></div>
    <div class="c kpi"><small>Sudah diterima (POD)</small><div>${L.filter((d) => d.status === 5).length}</div></div>
    <div class="c kpi"><small>Tagihan belum lunas</small><div>${rp(open.reduce((a, x) => a + Number(x.total), 0))}</div></div>
  </div>
  <div class="g k2" style="margin-top:14px">
    <div class="c"><h3>Status kiriman</h3>${bars(countBy(L, (d) => ST[d.status]))}</div>
    <div class="c"><h3>Top tujuan</h3>${bars(countBy(L, (d) => d.destination || '–'))}</div>
  </div>`
}

const shipRow = (d) => `<tr class="r" data-awb="${esc(d.awb)}"><td><b>${esc(d.awb)}</b></td><td>${esc(d.external_no || '–')}</td>
  ${multi() ? `<td>${esc(clientName(d.client_id))}</td>` : ''}<td>${fd(d.ship_date)}</td><td>${esc(d.vendor)}</td>
  <td>${esc(d.service)}</td><td>${esc(d.destination)}</td><td>${esc(d.weight_kg)}</td><td>${rp(d.client_price)}</td><td>${stBadge(d.status)}</td></tr>`
const shipHead = () => `<tr><th>Resi</th><th>No eksternal</th>${multi() ? '<th>Klien</th>' : ''}<th>Tanggal</th><th>Vendor</th>
  <th>Layanan</th><th>Tujuan</th><th>Berat (kg)</th><th>Harga</th><th>Status</th></tr>`

V.pg = () => `<div class="c"><div class="tools">
    <input id="q" placeholder="Cari resi, tujuan, penerima">
    <input id="d1" type="date" aria-label="Dari tanggal"><input id="d2" type="date" aria-label="Sampai tanggal">
    <select id="sf"><option value="">Semua status</option>${ST.map((s, i) => `<option value="${i}">${s}</option>`).join('')}</select>
    <button class="btn s" id="ex">Unduh Excel</button></div>
  <div class="tw"><table id="tb"></table></div><p class="muted" id="cnt"></p></div>`
I.pg = () => {
  const filtered = () => {
    const q = $('#q').value.toLowerCase(), d1 = $('#d1').value, d2 = $('#d2').value, sf = $('#sf').value
    return scoped(S.shipments).filter((d) =>
      (!q || [d.awb, d.external_no, d.destination, d.receiver].some((v) => String(v ?? '').toLowerCase().includes(q))) &&
      (!d1 || d.ship_date >= d1) && (!d2 || d.ship_date <= d2) && (sf === '' || d.status === Number(sf)))
  }
  const draw = () => {
    const L = filtered()
    $('#tb').innerHTML = shipHead() + L.slice(0, 500).map(shipRow).join('')
    $('#cnt').textContent = `${L.length} kiriman${L.length > 500 ? ' (500 teratas ditampilkan; unduh Excel untuk semua)' : ''}`
  }
  ;['#q', '#d1', '#d2', '#sf'].forEach((s) => ($(s).oninput = draw))
  $('#tb').onclick = (e) => { const r = e.target.closest('tr[data-awb]'); if (r) openShipment(r.dataset.awb) }
  $('#ex').onclick = async () => {
    const L = filtered()
    const head = ['Resi', 'No Eksternal', ...(multi() ? ['Klien'] : []), 'Tanggal', 'Vendor', 'Layanan', 'Tujuan', 'Berat (kg)', 'Harga', 'Status', 'Penerima']
    const rows = L.map((d) => [d.awb, d.external_no || '', ...(multi() ? [clientName(d.client_id)] : []), d.ship_date, d.vendor,
      d.service || '', d.destination || '', Number(d.weight_kg) || 0, Number(d.client_price), ST[d.status], d.receiver || ''])
    await writeExcelFile([head, ...rows]).toFile(`laporan-kiriman-${new Date().toISOString().slice(0, 10)}.xlsx`)
  }
  draw()
}

async function openShipment(awb) {
  const d = S.shipments.find((x) => x.awb === awb)
  if (!d) return
  const { data: ev } = await sb.from('shipment_events').select('*').eq('awb', awb).order('at', { ascending: false })
  const steps = (ev && ev.length)
    ? ev.map((e) => `<li class="d"><b>${esc(ST[e.status] ?? e.note ?? '')}</b><small>${fd(e.at)} ${esc(e.location || '')}</small>${e.note ? `<small>${esc(e.note)}</small>` : ''}</li>`).join('')
    : ST.map((s, i) => `<li class="${i <= d.status ? 'd' : ''}"><b>${esc(s)}</b></li>`).join('')
  $('#dr').innerHTML = `<button class="x" id="drx" aria-label="Tutup">×</button><h3>${esc(d.awb)}</h3>
    <p>${stBadge(d.status)}</p>
    <p><span class="muted">Tujuan</span><br>${esc(d.destination)} ${d.province ? '· ' + esc(d.province) : ''}</p>
    <p><span class="muted">Penerima</span><br>${esc(d.receiver || '–')}</p>
    <p><span class="muted">Layanan</span><br>${esc(d.vendor)} · ${esc(d.service)} · ${esc(d.weight_kg)} kg</p>
    <p><span class="muted">Harga</span><br>${rp(d.client_price)}${Number(d.insurance_fee) ? ` + asuransi ${rp(d.insurance_fee)}` : ''}</p>
    ${d.issue ? `<div class="note">Kendala: ${esc(d.issue)}</div>` : ''}
    <ul class="tl">${steps}</ul>
    <button class="btn s" id="tk-from">Laporkan kendala resi ini</button>`
  $('#dr').classList.add('o')
  $('#drx').onclick = () => $('#dr').classList.remove('o')
  $('#tk-from').onclick = () => { go('kd'); $('#tk-awb').value = d.awb }
}

V.cr = () => `<div class="c"><h3>Cek resi</h3><div class="tools"><input id="awb" placeholder="Nomor resi atau no eksternal" style="flex:1">
  <button class="btn" id="cek">Cek</button></div><p class="err" id="cr-err"></p></div>`
I.cr = () => {
  const run = () => {
    const q = $('#awb').value.trim()
    const d = S.shipments.find((x) => x.awb === q || x.external_no === q)
    $('#cr-err').textContent = d ? '' : 'Resi tidak ditemukan di akun Anda.'
    if (d) openShipment(d.awb)
  }
  $('#cek').onclick = run
  $('#awb').onkeydown = (e) => { if (e.key === 'Enter') run() }
}

// ---------- tiket ------------------------------------------------------------------
const clientSelect = (id) => multi()
  ? `<select id="${id}" required><option value="">Pilih klien</option>${S.clients.map((c) => `<option value="${esc(c.id)}"${c.id === S.pick ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`
  : ''
const chosenClient = (id) => (multi() ? $('#' + id).value : S.clients[0]?.id)

V.kd = () => `<div class="g k2">
  <div class="c"><h3>Buat tiket kendala</h3><form id="tk-f">${clientSelect('tk-cl')}
    <input id="tk-awb" placeholder="Nomor resi (opsional)" style="width:100%;margin:4px 0">
    <input id="tk-sub" placeholder="Judul kendala, mis. paket rusak" required style="width:100%;margin:4px 0">
    <textarea id="tk-body" placeholder="Jelaskan kendalanya" required></textarea>
    <p class="err" id="tk-err"></p><button class="btn">Kirim tiket</button></form></div>
  <div class="c"><h3>Tiket saya</h3><div class="tw"><table><tr><th>Tanggal</th><th>Judul</th><th>Resi</th><th>Status</th></tr>
    ${scoped(S.tickets).map((t) => `<tr class="r" data-tk="${esc(t.id)}"><td>${fd(t.created_at)}</td><td>${esc(t.subject)}</td><td>${esc(t.awb || '–')}</td>
      <td><span class="b ${t.status === 'Selesai' ? 'ok' : 'wa'}">${esc(t.status)}</span></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Belum ada tiket.</td></tr>'}
  </table></div></div></div>`
I.kd = () => {
  $('#tk-f').onsubmit = async (e) => {
    e.preventDefault()
    const client_id = chosenClient('tk-cl')
    const awb = $('#tk-awb').value.trim() || null
    if (awb && !S.shipments.some((s) => s.awb === awb && s.client_id === client_id)) {
      return ($('#tk-err').textContent = 'Resi tidak ditemukan untuk klien ini.')
    }
    const { data: t, error } = await sb.from('tickets').insert({ client_id, awb, subject: $('#tk-sub').value.trim() }).select().single()
    if (error) return ($('#tk-err').textContent = 'Gagal mengirim tiket.')
    await sb.from('ticket_messages').insert({ ticket_id: t.id, body: $('#tk-body').value.trim() })
    S.tickets.unshift(t)
    go('kd')
  }
  $('#m').querySelector('table').onclick = (e) => { const r = e.target.closest('tr[data-tk]'); if (r) openTicket(r.dataset.tk) }
}

async function openTicket(id) {
  const t = S.tickets.find((x) => x.id === id)
  const { data: msgs } = await sb.from('ticket_messages').select('*').eq('ticket_id', id).order('created_at')
  $('#dr').innerHTML = `<button class="x" id="drx" aria-label="Tutup">×</button><h3>${esc(t.subject)}</h3>
    <p><span class="b ${t.status === 'Selesai' ? 'ok' : 'wa'}">${esc(t.status)}</span> ${t.awb ? '· ' + esc(t.awb) : ''}</p>
    ${(msgs ?? []).map((m) => `<div class="c" style="margin:8px 0"><small class="muted">${m.author === S.profile.id ? 'Anda' : 'TANLOGS'} · ${fd(m.created_at)}</small><br>${esc(m.body)}</div>`).join('')}
    ${t.status !== 'Selesai' ? '<textarea id="tm-body" placeholder="Tulis balasan"></textarea><button class="btn" id="tm-send">Kirim</button>' : ''}`
  $('#dr').classList.add('o')
  $('#drx').onclick = () => $('#dr').classList.remove('o')
  const send = $('#tm-send')
  if (send) send.onclick = async () => {
    const body = $('#tm-body').value.trim()
    if (!body) return
    await sb.from('ticket_messages').insert({ ticket_id: id, body })
    openTicket(id)
  }
}

// ---------- upload booking -------------------------------------------------------------
const BOOK_COLS = ['Nama Penerima', 'Alamat', 'Kota', 'Telepon', 'Berat', 'Layanan', 'Isi Barang']
V.up = () => `<div class="c"><h3>Upload booking</h3>
  <p class="muted">Unduh template, isi satu baris per paket, lalu upload. Booking masuk dengan status "Menunggu" dan diproses tim TANLOGS.</p>
  <div class="tools">${clientSelect('bk-cl')}<button class="btn s" id="tpl">Unduh template</button></div>
  <label class="drop" style="display:block;cursor:pointer">Pilih file Excel (.xlsx)<input type="file" id="bk-file" accept=".xlsx" class="hidden"></label>
  <p class="err" id="bk-err"></p><p class="ok-msg" id="bk-ok"></p></div>
  <div class="c" style="margin-top:14px"><h3>Booking terakhir</h3><div class="tw"><table><tr><th>Tanggal</th>${multi() ? '<th>Klien</th>' : ''}<th>Penerima</th><th>Kota</th><th>Berat</th><th>Status</th><th>Resi</th></tr>
  ${scoped(S.bookings).slice(0, 100).map((b) => `<tr><td>${fd(b.created_at)}</td>${multi() ? `<td>${esc(clientName(b.client_id))}</td>` : ''}<td>${esc(b.receiver_name)}</td><td>${esc(b.city)}</td><td>${esc(b.weight_kg)}</td><td>${esc(b.status)}</td><td>${esc(b.awb || '–')}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Belum ada booking.</td></tr>'}
  </table></div></div>`
I.up = () => {
  $('#tpl').onclick = () => writeExcelFile([BOOK_COLS, ['Budi', 'Jl. Contoh No 1', 'Bandung', '08123456789', 2, 'REG', 'Pakaian']]).toFile('template-booking-tanlogs.xlsx')
  $('#bk-file').onchange = async (e) => {
    $('#bk-err').textContent = $('#bk-ok').textContent = ''
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    const client_id = chosenClient('bk-cl')
    if (!client_id) return ($('#bk-err').textContent = 'Pilih klien dulu.')
    if (f.size > 5 * 1024 * 1024) return ($('#bk-err').textContent = 'File terlalu besar (maks 5 MB).')
    let rows
    try { rows = await readSheet(f) } catch { return ($('#bk-err').textContent = 'File tidak bisa dibaca. Pakai template .xlsx.') }
    const head = (rows[0] ?? []).map((h) => String(h ?? '').trim())
    const ix = BOOK_COLS.map((c) => head.indexOf(c))
    if (ix.slice(0, 5).some((i) => i < 0)) return ($('#bk-err').textContent = 'Kolom tidak sesuai template: ' + BOOK_COLS.slice(0, 5).join(', '))
    const out = [], bad = []
    rows.slice(1).forEach((r, n) => {
      if (!r.some((v) => v !== null && v !== '')) return
      const v = (i) => (ix[i] >= 0 ? String(r[ix[i]] ?? '').trim().slice(0, 300) : '')
      const w = Number(String(r[ix[4]] ?? '').replace(',', '.'))
      if (!v(0) || !v(1) || !v(2) || !v(3) || !(w > 0)) return bad.push(n + 2)
      out.push({ client_id, receiver_name: v(0), address: v(1), city: v(2), phone: v(3), weight_kg: w, service: v(5) || null, contents: v(6) || null })
    })
    if (!out.length) return ($('#bk-err').textContent = 'Tidak ada baris yang valid.')
    if (out.length > 1000) return ($('#bk-err').textContent = 'Maksimal 1.000 baris per upload.')
    const { data, error } = await sb.from('bookings').insert(out).select()
    if (error) return ($('#bk-err').textContent = 'Gagal menyimpan booking.')
    S.bookings.unshift(...data)
    go('up')
    $('#bk-ok').textContent = `${data.length} booking tersimpan.` + (bad.length ? ` Baris dilewati karena data kurang: ${bad.join(', ')}.` : '')
  }
}

// ---------- invoice & pembayaran ------------------------------------------------------------
V.iv = () => `<div class="c"><h3>Invoice</h3><div class="tw"><table>
  <tr><th>No invoice</th>${multi() ? '<th>Klien</th>' : ''}<th>Periode</th><th>Total</th><th>Jatuh tempo</th><th>Status</th><th></th></tr>
  ${scoped(S.invoices).map((x) => `<tr><td><b>${esc(x.invoice_no)}</b></td>${multi() ? `<td>${esc(clientName(x.client_id))}</td>` : ''}
    <td>${fd(x.period_start)} – ${fd(x.period_end)}</td><td>${rp(x.total)}</td><td>${fd(x.due_date)}</td><td>${invBadge(x.status)}</td>
    <td class="row">${x.pdf_path ? `<button class="btn s" data-pdf="${esc(x.id)}">PDF</button>` : ''}
      ${x.status === 'Menunggu Persetujuan' ? `<button class="btn" data-ok="${esc(x.id)}">Setujui</button>` : ''}
      ${['Menunggu Pembayaran', 'Jatuh Tempo'].includes(x.status) ? `<button class="btn" data-pay="${esc(x.id)}">Upload bukti bayar</button>` : ''}</td></tr>`).join('') ||
    '<tr><td colspan="7" class="muted">Belum ada invoice.</td></tr>'}
  </table></div><p class="err" id="iv-err"></p></div>
  <input type="file" id="pay-file" accept="image/*,.pdf" class="hidden">`
I.iv = () => {
  let payFor = null
  $('#m').onclick = async (e) => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.pdf) {
      const x = S.invoices.find((i) => i.id === b.dataset.pdf)
      const { data, error } = await sb.storage.from('invoices').createSignedUrl(x.pdf_path, 300)
      if (error) return ($('#iv-err').textContent = 'File invoice tidak tersedia.')
      window.open(data.signedUrl, '_blank', 'noopener')
    }
    if (b.dataset.ok) {
      const { error } = await sb.rpc('approve_invoice', { p_invoice: b.dataset.ok })
      if (error) return ($('#iv-err').textContent = 'Gagal menyetujui invoice.')
      S.invoices.find((i) => i.id === b.dataset.ok).status = 'Menunggu Pembayaran'
      go('iv')
    }
    if (b.dataset.pay) { payFor = b.dataset.pay; $('#pay-file').click() }
  }
  $('#pay-file').onchange = async (e) => {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f || !payFor) return
    if (f.size > 5 * 1024 * 1024) return ($('#iv-err').textContent = 'File terlalu besar (maks 5 MB).')
    const x = S.invoices.find((i) => i.id === payFor)
    const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)
    const path = `${x.client_id}/${x.invoice_no}-${Date.now()}.${ext}`
    const up = await sb.storage.from('payment-proofs').upload(path, f, { contentType: f.type, upsert: false })
    if (up.error) return ($('#iv-err').textContent = 'Upload bukti gagal.')
    const { error } = await sb.from('payments').insert({ invoice_id: x.id, client_id: x.client_id, amount: x.total, proof_path: path })
    if (error) return ($('#iv-err').textContent = 'Bukti terupload, tetapi gagal dicatat. Hubungi TANLOGS.')
    x.status = 'Menunggu Verifikasi'
    go('iv')
  }
}
