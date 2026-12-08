// TANLOGS Admin (area master)
// Akses data master hanya terbuka setelah login + 2FA (aal2), dijaga oleh RLS.
import './style.css'
import { createClient } from '@supabase/supabase-js'
import { readSheet } from 'read-excel-file/browser'
import writeExcelFile from 'write-excel-file/browser'

// URL proyek saja (https://xxxx.supabase.co); buang /rest/v1 atau garis miring bila ikut tertempel.
const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '')
const sb = createClient(SUPABASE_URL, String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim(), {
  // Sesi portal dan admin disimpan terpisah supaya tidak saling mengeluarkan.
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'tanlogs-admin-auth' },
})

// ---------- util -------------------------------------------------------------
const $ = (s) => document.querySelector(s)
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const rp = (n) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID')
const fd = (d) => (d ? new Date(d).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '–')
const show = (el, on) => el.classList.toggle('hidden', !on)
const today = () => new Date().toISOString().slice(0, 10)
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))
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
const IDLE_LIMIT_MS = 2 * 60 * 60 * 1000 // master: keluar otomatis setelah 2 jam tidak aktif

const ST = ['Pickup', 'Di gudang asal', 'Dalam perjalanan', 'Di hub tujuan', 'Kurir mengantar', 'Delivered (POD)']
const stBadge = (s) => `<span class="b ${s === 5 ? 'ok' : s >= 2 ? 'in' : 'wa'}">${esc(ST[s] ?? '–')}</span>`
const invBadge = (s) => `<span class="b ${s === 'Lunas' ? 'ok' : s === 'Jatuh Tempo' ? 'er' : s === 'Dibatalkan' ? '' : 'wa'}">${esc(s)}</span>`

// Status Lion Parcel -> status standar (0..5). null = tidak mengubah status.
const LION = {
  POD: [5], 'STI-DEST': [3], 'CARGO SHIP': [2], 'CARGO TRUCK': [2], 'CARGO PLANE': [2], TRANSIT: [2],
  PICKUP_TRUCKING: [2], DROPOFF_TRUCKING: [2], STI: [2], KONDISPATCH: [1], BKD: [0], PUP: [0],
  HND: [4], DEL: [4], DEX: [4, 'Gagal antar, diulang'], CNX: [null, 'Dibatalkan'], 'STT REMOVE': [null, 'Dibatalkan / ditolak'],
}

// ---------- state ------------------------------------------------------------
const S = { me: null, clients: [], groups: [], pricing: {}, aliases: {}, shipments: [], profiles: [], invoices: [], payments: [], bookings: [], tickets: [] }
const cname = (id) => S.clients.find((c) => c.id === id)?.name ?? id

// ---------- login + 2FA ------------------------------------------------------
let factorId = null
const busy = (on) => { const b = $('#f-login button'); b.disabled = on; b.textContent = on ? 'Memproses...' : 'Masuk' }
$('#f-login').onsubmit = async (e) => {
  e.preventDefault()
  $('#lg-err').textContent = ''
  busy(true)
  const t = setTimeout(() => { busy(false); $('#lg-err').textContent = 'Tidak ada jawaban dari server. Tutup tab portal lain, lalu muat ulang halaman ini.' }, 20000)
  let error
  try {
    ;({ error } = await sb.auth.signInWithPassword({ email: $('#lg-email').value.trim(), password: $('#lg-pass').value }))
  } catch (err) { error = err }
  clearTimeout(t)
  busy(false)
  $('#lg-pass').value = ''
  if (error) {
    const why = { invalid_credentials: 'Email atau password salah.', email_not_confirmed: 'Email akun belum dikonfirmasi di Supabase.',
      user_banned: 'Akun diblokir.', over_request_rate_limit: 'Terlalu banyak percobaan. Tunggu beberapa menit.' }
    $('#lg-err').textContent = why[error.code] ?? `Gagal masuk (${error.code || error.status || 'tidak diketahui'}): ${error.message}`
  }
}

$('#f-mfa').onsubmit = async (e) => {
  e.preventDefault()
  $('#mfa-err').textContent = ''
  const code = $('#mfa-code').value.trim()
  $('#mfa-code').value = ''
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code })
  if (error) return ($('#mfa-err').textContent = 'Kode salah atau kedaluwarsa. Coba kode terbaru.')
  start()
}

$('#logout').onclick = () => sb.auth.signOut()
$('#mfa-out').onclick = () => sb.auth.signOut({ scope: 'local' })

sb.auth.onAuthStateChange((event, session) => {
  if (!session) return stop()
  if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') setTimeout(runGate, 0)
})

let lastActive = Date.now()
;['click', 'keydown', 'scroll'].forEach((ev) => addEventListener(ev, () => (lastActive = Date.now()), { passive: true }))
setInterval(() => { if (S.me && Date.now() - lastActive > IDLE_LIMIT_MS) sb.auth.signOut() }, 60_000)

function stop() {
  S.me = null
  $('#m').innerHTML = ''
  ;['#hd', '#nav'].forEach((s) => show($(s), false))
  show($('#lg'), true)
  show($('#f-login'), true)
  show($('#f-mfa'), false)
}

// Pengecekan login terbaru selalu menang; pengecekan lama berhenti sendiri.
let gateSeq = 0
const runGate = () => {
  if ($('#lg').classList.contains('hidden')) return // sudah di dalam aplikasi
  const my = ++gateSeq
  gate(() => my === gateSeq).catch((err) => {
    if (my !== gateSeq) return
    $('#lg-err').textContent = 'Gagal memeriksa akun: ' + (err?.message ?? err)
    $('#mfa-err').textContent = 'Gagal: ' + (err?.message ?? err)
  })
}

async function gate(current) {
  const { data: { session } } = await sb.auth.getSession()
  if (!current()) return
  if (!session) return stop()
  const { data: prof, error: pErr } = await sb.from('profiles').select('*').maybeSingle()
  if (pErr || !prof || prof.role !== 'master' || !prof.active) {
    await sb.auth.signOut({ scope: 'local' })
    $('#lg-err').textContent = pErr ? `Profil tidak bisa dibaca: ${pErr.message}` : !prof ? 'Profil master belum dibuat untuk akun ini.'
      : !prof.active ? 'Akun master dinonaktifkan.' : 'Akun ini bukan akun master.'
    return
  }
  if (!current()) return
  S.me = prof
  const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal?.currentLevel === 'aal2') return start()

  const { data: f } = await sb.auth.mfa.listFactors()
  if (!current()) return
  const verified = (f?.totp ?? []).find((x) => x.status === 'verified')
  show($('#f-login'), false)
  show($('#f-mfa'), true)
  if (verified) {
    factorId = verified.id
    show($('#mfa-setup'), false)
    return
  }
  // Belum punya 2FA: hapus pendaftaran lama yang belum selesai, lalu daftar baru.
  for (const x of (f?.all ?? []).filter((x) => x.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: x.id })
  const enroll = () => sb.auth.mfa.enroll({ factorType: 'totp', issuer: 'TANLOGS', friendlyName: 'TANLOGS Master ' + Date.now() })
  let { data: en, error } = await enroll()
  if (error && /bearer|jwt|session/i.test(error.message)) {
    await sb.auth.refreshSession()
    ;({ data: en, error } = await enroll())
  }
  if (!current()) return
  if (error) return ($('#mfa-err').textContent = 'Gagal menyiapkan 2FA: ' + error.message + '. Keluar lalu login ulang.')
  factorId = en.id
  $('#mfa-qr').src = en.totp.qr_code
  $('#mfa-secret').textContent = en.totp.secret
  show($('#mfa-setup'), true)
}

async function start() {
  await loadAll()
  show($('#lg'), false)
  ;['#hd', '#nav'].forEach((s) => show($(s), true))
  $('#who').textContent = S.me.display_name || S.me.email || 'Master'
  go('rs')
}

async function loadAll() {
  const q = await Promise.all([
    sb.from('clients').select('*').order('id'),
    sb.from('client_groups').select('*').order('id'),
    sb.from('client_pricing').select('*'),
    sb.from('client_aliases').select('*'),
    fetchAll(() => sb.from('shipments').select('*, shipment_costs(*)').order('ship_date', { ascending: false }).order('awb')),
    sb.from('profiles').select('*').order('created_at'),
    sb.from('invoices').select('*').order('created_at', { ascending: false }),
    sb.from('payments').select('*').order('submitted_at', { ascending: false }),
    fetchAll(() => sb.from('bookings').select('*').order('created_at', { ascending: false }).order('id')),
    sb.from('tickets').select('*').order('created_at', { ascending: false }),
  ])
  const err = q.find((r) => r.error)
  if (err) alertBox('Gagal memuat data: ' + err.error.message)
  ;[S.clients, S.groups] = [q[0].data ?? [], q[1].data ?? []]
  S.pricing = Object.fromEntries((q[2].data ?? []).map((p) => [p.client_id, p]))
  S.aliases = Object.fromEntries((q[3].data ?? []).map((a) => [a.alias, a.client_id]))
  ;[S.shipments, S.profiles, S.invoices, S.payments, S.bookings, S.tickets] = q.slice(4).map((r) => r.data ?? [])
}
const alertBox = (msg) => { $('#m').insertAdjacentHTML('afterbegin', `<div class="note" style="color:var(--er)">${esc(msg)}</div>`) }
const cost = (d) => (Array.isArray(d.shipment_costs) ? d.shipment_costs[0] : d.shipment_costs) ?? {}

// ---------- navigasi ---------------------------------------------------------
const TABS = [['rs', 'Ringkasan'], ['kl', 'Klien & Akun'], ['pg', 'Kiriman'], ['vd', 'Laporan Vendor'],
  ['bk', 'Booking'], ['tk', 'Tiket'], ['iv', 'Invoice & Pembayaran'], ['au', 'Audit Log']]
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
const V = {}, I = {}
const drawer = (html) => {
  $('#dr').innerHTML = `<button class="x" id="drx" aria-label="Tutup">×</button>${html}`
  $('#dr').classList.add('o')
  $('#drx').onclick = () => $('#dr').classList.remove('o')
}

// ---------- Ringkasan -------------------------------------------------------------
V.rs = () => {
  const month = today().slice(0, 7)
  const L = S.shipments.filter((d) => d.ship_date.startsWith(month))
  const sum = (l, f) => l.reduce((a, d) => a + (Number(f(d)) || 0), 0)
  const per = S.clients.map((c) => {
    const x = L.filter((d) => d.client_id === c.id)
    return [c, x.length, sum(x, (d) => d.client_price), sum(x, (d) => cost(d).vendor_cost), sum(x, (d) => cost(d).profit)]
  }).filter((r) => r[1]).sort((a, b) => b[2] - a[2])
  const waitPay = S.payments.filter((p) => p.status === 'Menunggu Verifikasi').length
  const newBk = S.bookings.filter((b) => b.status === 'Menunggu').length
  const openTk = S.tickets.filter((t) => t.status !== 'Selesai').length
  return `<div class="g k4">
    <div class="c kpi"><small>Kiriman bulan ini</small><div>${L.length}</div></div>
    <div class="c kpi"><small>Omzet bulan ini</small><div style="font-size:20px">${rp(sum(L, (d) => d.client_price))}</div></div>
    <div class="c kpi"><small>Biaya vendor</small><div style="font-size:20px">${rp(sum(L, (d) => cost(d).vendor_cost))}</div></div>
    <div class="c kpi"><small>Keuntungan sebenarnya</small><div style="font-size:20px;color:var(--ok)">${rp(sum(L, (d) => cost(d).profit))}</div></div>
  </div>
  <div class="g k4" style="margin-top:14px">
    <div class="c kpi"><small>Bukti bayar menunggu verifikasi</small><div>${waitPay}</div></div>
    <div class="c kpi"><small>Booking baru</small><div>${newBk}</div></div>
    <div class="c kpi"><small>Tiket terbuka</small><div>${openTk}</div></div>
  </div>
  <div class="c" style="margin-top:14px"><h3>Per klien, bulan ini</h3><div class="tw"><table>
    <tr><th>Klien</th><th>Kiriman</th><th>Ditagih</th><th>Biaya vendor</th><th>Keuntungan</th><th>Margin</th></tr>
    ${per.map(([c, n, o, v, p]) => `<tr><td>${esc(c.name)}</td><td>${n}</td><td>${rp(o)}</td><td>${rp(v)}</td><td>${rp(p)}</td><td>${o ? ((p / o) * 100).toFixed(1) : 0}%</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Belum ada kiriman bulan ini.</td></tr>'}
  </table></div></div>`
}

// ---------- Klien & Akun -------------------------------------------------------------
V.kl = () => `<div class="c"><h3>Undang akun</h3>
  <p class="muted" style="margin-top:0">Klien menerima email undangan dan membuat password sendiri. Master tidak pernah tahu password klien.</p>
  <form id="inv-f" class="tools">
    <input id="inv-email" type="email" placeholder="Email PIC" required>
    <select id="inv-role"><option value="client">Akun klien</option><option value="group">Akun grup</option></select>
    <select id="inv-target">${S.clients.map((c) => `<option value="${esc(c.id)}">${esc(c.id)} · ${esc(c.name)}</option>`).join('')}</select>
    <input id="inv-name" placeholder="Nama tampilan (opsional)">
    <button class="btn">Kirim undangan</button>
  </form><p class="err" id="inv-err"></p><p class="ok-msg" id="inv-ok"></p></div>
  <div class="c" style="margin-top:14px"><h3>Akun</h3><div class="tw"><table>
    <tr><th>Email</th><th>Nama</th><th>Peran</th><th>Klien / grup</th><th>Status</th><th></th></tr>
    ${S.profiles.map((p) => `<tr><td>${esc(p.email || '–')}</td><td>${esc(p.display_name || '–')}</td><td>${esc(p.role)}</td>
      <td>${esc(p.client_id ? cname(p.client_id) : p.group_id ? S.groups.find((g) => g.id === p.group_id)?.name ?? p.group_id : '–')}</td>
      <td>${p.active ? '<span class="b ok">Aktif</span>' : '<span class="b er">Nonaktif</span>'}</td>
      <td>${p.id === S.me.id ? '' : `<button class="btn s" data-act="${esc(p.id)}">${p.active ? 'Nonaktifkan' : 'Aktifkan'}</button>`}</td></tr>`).join('')}
  </table></div></div>
  <div class="c" style="margin-top:14px"><h3>Master klien</h3><div class="tw"><table>
    <tr><th>Kode</th><th>Klien</th><th>Grup</th><th>Status</th><th>Siklus</th><th>TOP</th><th>Email PIC</th><th>Aturan harga</th><th>Service charge 1,1%</th><th></th></tr>
    ${S.clients.map((c) => { const p = S.pricing[c.id] ?? {}; return `<tr data-cl="${esc(c.id)}"><td>${esc(c.id)}</td><td><b>${esc(c.name)}</b></td>
      <td>${esc(c.group_id ? S.groups.find((g) => g.id === c.group_id)?.name ?? c.group_id : '–')}</td>
      <td><select data-f="status">${['AKTIF', 'SLEEP', 'NONAKTIF'].map((s) => `<option${s === c.status ? ' selected' : ''}>${s}</option>`).join('')}</select></td>
      <td>${esc(c.billing_cycle)}</td><td>${esc(c.payment_terms_days)} hari</td>
      <td><input data-f="pic_email" type="email" value="${esc(c.pic_email || '')}" placeholder="email PIC" style="min-width:180px"></td>
      <td><small>${esc(p.price_basis || '')}<br>Markup: ${esc(p.markup_note || '–')}<br>Cashback: ${esc(p.cashback_type || '')} ${esc(p.cashback_value || '')}</small></td>
      <td><input type="checkbox" data-f="service_charge"${p.service_charge ? ' checked' : ''}></td>
      <td><button class="btn s" data-save="${esc(c.id)}">Simpan</button></td></tr>` }).join('')}
  </table></div><p class="ok-msg" id="cl-ok"></p></div>`
I.kl = () => {
  const fillTarget = () => {
    const g = $('#inv-role').value === 'group'
    $('#inv-target').innerHTML = (g ? S.groups.map((x) => [x.id, x.name]) : S.clients.map((x) => [x.id, `${x.id} · ${x.name}`]))
      .map(([v, n]) => `<option value="${esc(v)}">${esc(n)}</option>`).join('')
  }
  $('#inv-role').onchange = fillTarget
  $('#inv-f').onsubmit = async (e) => {
    e.preventDefault()
    $('#inv-err').textContent = $('#inv-ok').textContent = ''
    const role = $('#inv-role').value
    const body = { email: $('#inv-email').value.trim(), role, display_name: $('#inv-name').value.trim(),
      [role === 'group' ? 'group_id' : 'client_id']: $('#inv-target').value }
    const { data, error } = await sb.functions.invoke('invite-user', { body })
    if (error || !data?.ok) {
      let msg = data?.error
      if (!msg && error?.context?.json) { try { msg = (await error.context.json()).error } catch { /* abaikan */ } }
      return ($('#inv-err').textContent = msg || 'Undangan gagal. Pastikan fungsi invite-user sudah dipasang.')
    }
    await loadAll()
    go('kl')
    $('#inv-ok').textContent = `Undangan terkirim ke ${body.email}.`
  }
  $('#m').onclick = async (e) => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.act) {
      const p = S.profiles.find((x) => x.id === b.dataset.act)
      const { error } = await sb.from('profiles').update({ active: !p.active }).eq('id', p.id)
      if (!error) {
        await sb.from('audit_log').insert({ actor: S.me.id, action: p.active ? 'account.deactivate' : 'account.activate', target: p.email })
        p.active = !p.active
        go('kl')
      }
    }
    if (b.dataset.save) {
      const tr = b.closest('tr'), id = b.dataset.save
      const v = (f) => tr.querySelector(`[data-f="${f}"]`)
      const e1 = await sb.from('clients').update({ status: v('status').value, pic_email: v('pic_email').value.trim() || null }).eq('id', id)
      const e2 = await sb.from('client_pricing').update({ service_charge: v('service_charge').checked }).eq('client_id', id)
      $('#cl-ok').textContent = e1.error || e2.error ? 'Gagal menyimpan.' : `Data ${id} tersimpan.`
      if (!e1.error && !e2.error) await sb.from('audit_log').insert({ actor: S.me.id, action: 'client.update', target: id })
    }
  }
}

// ---------- Kiriman ------------------------------------------------------------------
V.pg = () => `<div class="c"><div class="tools">
  <select id="fc"><option value="">Semua klien</option>${S.clients.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>
  <input id="q" placeholder="Cari resi, tujuan, penerima"><input id="d1" type="date"><input id="d2" type="date">
  <select id="sf"><option value="">Semua status</option>${ST.map((s, i) => `<option value="${i}">${s}</option>`).join('')}</select>
  <button class="btn s" id="ex">Unduh Excel (internal)</button></div>
  <div class="tw"><table id="tb"></table></div><p class="muted" id="cnt"></p></div>`
I.pg = () => {
  const filtered = () => {
    const fc = $('#fc').value, q = $('#q').value.toLowerCase(), d1 = $('#d1').value, d2 = $('#d2').value, sf = $('#sf').value
    return S.shipments.filter((d) => (!fc || d.client_id === fc) &&
      (!q || [d.awb, d.external_no, d.destination, d.receiver].some((v) => String(v ?? '').toLowerCase().includes(q))) &&
      (!d1 || d.ship_date >= d1) && (!d2 || d.ship_date <= d2) && (sf === '' || d.status === Number(sf)))
  }
  const draw = () => {
    const L = filtered()
    $('#tb').innerHTML = `<tr><th>Resi</th><th>Klien</th><th>Tanggal</th><th>Vendor</th><th>Tujuan</th><th>Berat</th><th>Ditagih</th><th>Titipan</th><th>Biaya vendor</th><th>Keuntungan</th><th>Status</th></tr>` +
      L.slice(0, 500).map((d) => { const c = cost(d); return `<tr><td><b>${esc(d.awb)}</b></td><td>${esc(cname(d.client_id))}</td><td>${fd(d.ship_date)}</td>
        <td>${esc(d.vendor)} · ${esc(d.service)}</td><td>${esc(d.destination)}</td><td>${esc(d.weight_kg)}</td><td>${rp(d.client_price)}</td>
        <td>${rp(c.titipan)}</td><td>${rp(c.vendor_cost)}</td><td>${rp(c.profit)}</td><td>${stBadge(d.status)}</td></tr>` }).join('')
    $('#cnt').textContent = `${L.length} kiriman${L.length > 500 ? ' (500 teratas ditampilkan)' : ''}`
  }
  ;['#fc', '#q', '#d1', '#d2', '#sf'].forEach((s) => ($(s).oninput = draw))
  $('#ex').onclick = async () => {
    const head = ['Resi', 'Kode klien', 'Klien', 'Tanggal', 'Vendor', 'Layanan', 'Tujuan', 'Berat', 'Ditagih', 'Asuransi', 'Harga TANLOGS', 'Titipan', 'Biaya vendor', 'Cashback dipotong', 'Keuntungan', 'Status']
    const rows = filtered().map((d) => { const c = cost(d); return [d.awb, d.client_id, cname(d.client_id), d.ship_date, d.vendor, d.service || '', d.destination || '',
      Number(d.weight_kg) || 0, Number(d.client_price), Number(d.insurance_fee), Number(c.our_price ?? 0), Number(c.titipan ?? 0), Number(c.vendor_cost ?? 0),
      Number(c.cashback_cut ?? 0), Number(c.profit ?? 0), ST[d.status]] })
    await writeExcelFile([head, ...rows]).toFile(`kiriman-internal-${today()}.xlsx`)
  }
  draw()
}

// ---------- Laporan vendor ------------------------------------------------------------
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
  const p = S.pricing[client_id]
  const m = String(p?.markup_note ?? '').match(/^(\d+(?:[.,]\d+)?)\s*%/)
  if (!p || !/markup/i.test(p.price_basis ?? '') || !m) return null
  return Math.ceil((vc * (1 + Number(m[1].replace(',', '.')) / 100)) / 100) * 100
}
let VR = null // hasil baca laporan terakhir
V.vd = () => `<div class="c"><h3>Upload laporan vendor (Lion Parcel)</h3>
  <p class="muted" style="margin-top:0">Kolom yang dibaca: no stt, booking date, destination city name, chargeable weight, total amount rate, last status, shipper name.
  Resi lama: status diperbarui. Resi baru: masuk dengan harga klien yang perlu Anda cek sebelum disimpan.</p>
  <label class="drop" style="display:block;cursor:pointer">Pilih file Excel laporan vendor (.xlsx)<input type="file" id="vf" accept=".xlsx" class="hidden"></label>
  <p class="err" id="vf-err"></p></div><div id="vr"></div>`
I.vd = () => {
  $('#vf').onchange = async (e) => {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    $('#vf-err').textContent = ''
    let rows
    try { rows = await readSheet(f) } catch { return ($('#vf-err').textContent = 'File tidak bisa dibaca.') }
    const head = (rows[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase())
    const col = (n) => head.indexOf(n)
    const need = ['no stt', 'booking date', 'destination city name', 'chargeable weight', 'total amount rate', 'last status', 'shipper name']
    const miss = need.filter((n) => col(n) < 0)
    if (miss.length) return ($('#vf-err').textContent = 'Kolom tidak ditemukan: ' + miss.join(', '))
    const byAwb = Object.fromEntries(S.shipments.map((d) => [d.awb, d]))
    const upd = [], add = [], unmatched = {}, unknownSt = {}
    for (const r of rows.slice(1)) {
      const awb = String(r[col('no stt')] ?? '').trim()
      if (!awb) continue
      const last = String(r[col('last status')] ?? '').trim().toUpperCase()
      const map = LION[last]
      if (!map) unknownSt[last] = (unknownSt[last] || 0) + 1
      const old = byAwb[awb]
      if (old) {
        const ns = map?.[0]
        if ((ns != null && ns !== old.status) || (map?.[1] && map[1] !== old.issue)) upd.push({ awb, from: old.status, to: ns ?? old.status, issue: map?.[1] ?? old.issue, last })
        continue
      }
      const shipper = String(r[col('shipper name')] ?? '').trim().toUpperCase()
      const client_id = S.aliases[shipper]
      if (!client_id) { unmatched[shipper || '(kosong)'] = (unmatched[shipper || '(kosong)'] || 0) + 1; continue }
      const vc = Math.round(Number(r[col('total amount rate')]) || 0)
      add.push({ awb, client_id, ship_date: toDate(r[col('booking date')]) ?? today(), vendor: 'Lion Parcel',
        destination: String(r[col('destination city name')] ?? '').trim(), weight_kg: Number(r[col('chargeable weight')]) || null,
        status: map?.[0] ?? 0, issue: map?.[1] ?? null, vc, price: defaultPrice(client_id, vc), last })
    }
    VR = { file: f, upd, add }
    $('#vr').innerHTML = `<div class="c" style="margin-top:14px"><h3>Pratinjau</h3>
      <p><span class="b in">${upd.length} status berubah</span> <span class="b ok">${add.length} resi baru</span>
      ${Object.keys(unmatched).length ? `<span class="b er">${Object.values(unmatched).reduce((a, b) => a + b, 0)} resi tanpa klien</span>` : ''}</p>
      ${Object.keys(unmatched).length ? `<div class="note" style="color:var(--er)">Shipper belum dikenal (tambahkan alias dulu, lalu upload ulang): ${Object.entries(unmatched).map(([k, n]) => `${esc(k)} (${n})`).join(', ')}</div>` : ''}
      ${Object.keys(unknownSt).length ? `<div class="note">Status vendor belum dipetakan, status resi tidak diubah: ${Object.entries(unknownSt).map(([k, n]) => `${esc(k)} (${n})`).join(', ')}</div>` : ''}
      ${add.length ? `<h3>Resi baru: cek harga klien</h3><p class="muted" style="margin-top:0">Harga awal = biaya vendor + markup klien, dibulatkan ke atas Rp100. Klien dengan aturan publish rate, cashback, atau aturan khusus HKM wajib diisi manual.</p>
        <div class="tw"><table><tr><th>Resi</th><th>Klien</th><th>Tanggal</th><th>Tujuan</th><th>Berat</th><th>Biaya vendor</th><th>Harga klien</th></tr>
        ${add.map((a, i) => `<tr><td>${esc(a.awb)}</td><td>${esc(cname(a.client_id))}</td><td>${fd(a.ship_date)}</td><td>${esc(a.destination)}</td><td>${esc(a.weight_kg)}</td><td>${rp(a.vc)}</td>
          <td><input type="number" min="0" step="100" data-pi="${i}" value="${a.price ?? ''}" placeholder="isi harga" style="width:120px"></td></tr>`).join('')}</table></div>` : ''}
      ${upd.length ? `<h3>Perubahan status</h3><div class="tw"><table><tr><th>Resi</th><th>Status vendor</th><th>Dari</th><th>Ke</th></tr>
        ${upd.slice(0, 300).map((u) => `<tr><td>${esc(u.awb)}</td><td>${esc(u.last)}</td><td>${stBadge(u.from)}</td><td>${stBadge(u.to)}${u.issue ? ` <small>${esc(u.issue)}</small>` : ''}</td></tr>`).join('')}</table></div>` : ''}
      <p class="err" id="vs-err"></p><button class="btn" id="vs" ${upd.length + add.length ? '' : 'disabled'}>Simpan ke database</button></div>`
    const save = $('#vs')
    if (save) save.onclick = saveVendor
  }
}
async function saveVendor() {
  const { file, upd, add } = VR
  for (const i of document.querySelectorAll('[data-pi]')) add[i.dataset.pi].price = i.value === '' ? null : Math.round(Number(i.value))
  if (add.some((a) => !(a.price > 0))) return ($('#vs-err').textContent = 'Masih ada resi baru tanpa harga klien.')
  $('#vs').disabled = true
  $('#vs').textContent = 'Menyimpan...'
  const path = `${today()}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`
  await sb.storage.from('vendor-reports').upload(path, file)
  try {
    for (const part of chunk(add, 500)) {
      let r = await sb.from('shipments').insert(part.map((a) => ({ awb: a.awb, client_id: a.client_id, ship_date: a.ship_date, vendor: a.vendor,
        destination: a.destination, weight_kg: a.weight_kg, client_price: a.price, status: a.status, issue: a.issue })))
      if (r.error) throw r.error
      r = await sb.from('shipment_costs').insert(part.map((a) => ({ awb: a.awb, vendor_cost: a.vc, our_price: a.price, titipan: 0, cashback_cut: 0, profit: a.price - a.vc })))
      if (r.error) throw r.error
      r = await sb.from('shipment_events').insert(part.map((a) => ({ awb: a.awb, status: a.status, note: a.last })))
      if (r.error) throw r.error
    }
    for (const u of upd) {
      const r = await sb.from('shipments').update({ status: u.to, issue: u.issue, updated_at: new Date().toISOString() }).eq('awb', u.awb)
      if (r.error) throw r.error
    }
    for (const part of chunk(upd, 500)) {
      const r = await sb.from('shipment_events').insert(part.map((u) => ({ awb: u.awb, status: u.to, note: u.last })))
      if (r.error) throw r.error
    }
    await sb.from('vendor_reports').insert({ vendor: 'Lion Parcel', file_path: path, uploaded_by: S.me.id, rows_new: add.length, rows_updated: upd.length, rows_failed: 0 })
    await sb.from('audit_log').insert({ actor: S.me.id, action: 'vendor.import', target: path, detail: { new: add.length, updated: upd.length } })
  } catch (err) {
    $('#vs-err').textContent = 'Sebagian gagal disimpan: ' + err.message + '. Upload ulang file yang sama aman; resi yang sudah masuk akan dilewati.'
    $('#vs').disabled = false
    $('#vs').textContent = 'Simpan ke database'
    return
  }
  await loadAll()
  go('vd')
  $('#vf-err').insertAdjacentHTML('beforebegin', `<p class="ok-msg">Tersimpan: ${add.length} resi baru, ${upd.length} status diperbarui.</p>`)
}

// ---------- Booking -----------------------------------------------------------------
V.bk = () => `<div class="c"><h3>Booking dari klien</h3><div class="tools"><select id="bf"><option>Menunggu</option><option>Diproses</option><option>Dibatalkan</option><option value="">Semua</option></select>
  <button class="btn s" id="bex">Unduh Excel</button></div><div class="tw"><table id="btb"></table></div></div>`
I.bk = () => {
  const list = () => S.bookings.filter((b) => !$('#bf').value || b.status === $('#bf').value)
  const draw = () => {
    $('#btb').innerHTML = `<tr><th>Tanggal</th><th>Klien</th><th>Penerima</th><th>Alamat</th><th>Kota</th><th>Telepon</th><th>Berat</th><th>Layanan</th><th>Isi</th><th>Resi</th><th></th></tr>` +
      list().map((b) => `<tr><td>${fd(b.created_at)}</td><td>${esc(cname(b.client_id))}</td><td>${esc(b.receiver_name)}</td><td>${esc(b.address)}</td><td>${esc(b.city)}</td>
      <td>${esc(b.phone)}</td><td>${esc(b.weight_kg)}</td><td>${esc(b.service || '')}</td><td>${esc(b.contents || '')}</td>
      <td>${b.status === 'Menunggu' ? `<input data-awb="${esc(b.id)}" placeholder="No resi" style="width:150px">` : esc(b.awb || '–')}</td>
      <td>${b.status === 'Menunggu' ? `<button class="btn s" data-proc="${esc(b.id)}">Diproses</button> <button class="btn s" data-cancel="${esc(b.id)}">Batalkan</button>` : esc(b.status)}</td></tr>`).join('')
  }
  $('#bf').onchange = draw
  $('#bex').onclick = () => writeExcelFile([['Tanggal', 'Kode klien', 'Klien', 'Nama Penerima', 'Alamat', 'Kota', 'Telepon', 'Berat', 'Layanan', 'Isi Barang', 'Status', 'Resi'],
    ...list().map((b) => [b.created_at.slice(0, 10), b.client_id, cname(b.client_id), b.receiver_name, b.address, b.city, b.phone, Number(b.weight_kg), b.service || '', b.contents || '', b.status, b.awb || ''])])
    .toFile(`booking-${today()}.xlsx`)
  $('#m').onclick = async (e) => {
    const b = e.target.closest('button')
    if (!b || !(b.dataset.proc || b.dataset.cancel)) return
    const id = b.dataset.proc || b.dataset.cancel
    const patch = b.dataset.proc ? { status: 'Diproses', awb: document.querySelector(`[data-awb="${id}"]`).value.trim() || null } : { status: 'Dibatalkan' }
    const { error } = await sb.from('bookings').update(patch).eq('id', id)
    if (!error) { Object.assign(S.bookings.find((x) => x.id === id), patch); draw() }
  }
  draw()
}

// ---------- Tiket ---------------------------------------------------------------------
V.tk = () => `<div class="c"><h3>Tiket kendala</h3><div class="tw"><table>
  <tr><th>Tanggal</th><th>Klien</th><th>Judul</th><th>Resi</th><th>Status</th></tr>
  ${S.tickets.map((t) => `<tr class="r" data-tk="${esc(t.id)}"><td>${fd(t.created_at)}</td><td>${esc(cname(t.client_id))}</td><td>${esc(t.subject)}</td><td>${esc(t.awb || '–')}</td>
    <td><span class="b ${t.status === 'Selesai' ? 'ok' : t.status === 'Baru' ? 'er' : 'wa'}">${esc(t.status)}</span></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Belum ada tiket.</td></tr>'}
  </table></div></div>`
I.tk = () => { $('#m').onclick = (e) => { const r = e.target.closest('tr[data-tk]'); if (r) openTicket(r.dataset.tk) } }
async function openTicket(id) {
  const t = S.tickets.find((x) => x.id === id)
  const { data: msgs } = await sb.from('ticket_messages').select('*').eq('ticket_id', id).order('created_at')
  drawer(`<h3>${esc(t.subject)}</h3><p>${esc(cname(t.client_id))}${t.awb ? ' · ' + esc(t.awb) : ''}</p>
    <select id="tk-st">${['Baru', 'Diproses', 'Selesai'].map((s) => `<option${s === t.status ? ' selected' : ''}>${s}</option>`).join('')}</select>
    ${(msgs ?? []).map((m) => `<div class="c" style="margin:8px 0"><small class="muted">${m.author === S.me.id ? 'TANLOGS' : 'Klien'} · ${fd(m.created_at)}</small><br>${esc(m.body)}</div>`).join('')}
    <textarea id="tm-body" placeholder="Balasan untuk klien"></textarea><button class="btn" id="tm-send">Kirim & simpan status</button>`)
  $('#tm-send').onclick = async () => {
    const body = $('#tm-body').value.trim(), st = $('#tk-st').value
    if (body) await sb.from('ticket_messages').insert({ ticket_id: id, body })
    if (st !== t.status) { await sb.from('tickets').update({ status: st }).eq('id', id); t.status = st }
    go('tk')
    openTicket(id)
  }
}

// ---------- Invoice & pembayaran ---------------------------------------------------------
const nextInvoiceNo = (client_id, end) => {
  const base = `INV-TAN-${end.slice(2, 4)}${end.slice(5, 7)}-${client_id.slice(-3)}`
  const n = S.invoices.filter((x) => x.invoice_no.startsWith(base)).length + 1
  return `${base}-${String(n).padStart(2, '0')}`
}
V.iv = () => {
  const waiting = S.payments.filter((p) => p.status === 'Menunggu Verifikasi')
  const first = today().slice(0, 8) + '01'
  return `<div class="c"><h3>Terbitkan invoice</h3><form id="ivf" class="tools">
    <select id="ivc">${S.clients.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>
    <label>Dari <input id="iv1" type="date" value="${first}" required></label><label>Sampai <input id="iv2" type="date" value="${today()}" required></label>
    <select id="ivs"><option value="Menunggu Persetujuan">Minta persetujuan klien dulu</option><option value="Menunggu Pembayaran">Langsung tagih</option></select>
    <label>PDF (opsional) <input id="ivp" type="file" accept=".pdf"></label>
    <button type="button" class="btn s" id="ivcalc">Hitung</button></form><div id="ivr"></div></div>
  <div class="c" style="margin-top:14px"><h3>Bukti bayar menunggu verifikasi (${waiting.length})</h3><div class="tw"><table>
    <tr><th>Tanggal</th><th>Klien</th><th>Invoice</th><th>Jumlah</th><th>Bukti</th><th></th></tr>
    ${waiting.map((p) => `<tr><td>${fd(p.submitted_at)}</td><td>${esc(cname(p.client_id))}</td><td>${esc(S.invoices.find((i) => i.id === p.invoice_id)?.invoice_no ?? '')}</td>
      <td>${rp(p.amount)}</td><td><button class="btn s" data-proof="${esc(p.id)}">Lihat</button></td>
      <td><button class="btn" data-acc="${esc(p.id)}">Terima</button> <button class="btn s" data-rej="${esc(p.id)}">Tolak</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">Tidak ada.</td></tr>'}
  </table></div></div>
  <div class="c" style="margin-top:14px"><h3>Semua invoice</h3><div class="tw"><table>
    <tr><th>No</th><th>Klien</th><th>Periode</th><th>Total</th><th>Jatuh tempo</th><th>Status</th><th></th></tr>
    ${S.invoices.map((x) => `<tr><td><b>${esc(x.invoice_no)}</b></td><td>${esc(cname(x.client_id))}</td><td>${fd(x.period_start)} – ${fd(x.period_end)}</td><td>${rp(x.total)}</td>
      <td>${fd(x.due_date)}</td><td>${invBadge(x.status)}</td>
      <td>${['Lunas', 'Dibatalkan'].includes(x.status) ? '' : `<button class="btn s" data-cxl="${esc(x.id)}">Batalkan</button>`}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Belum ada invoice.</td></tr>'}
  </table></div></div>`
}
I.iv = () => {
  let calc = null
  $('#ivcalc').onclick = () => {
    const cl = S.clients.find((c) => c.id === $('#ivc').value), d1 = $('#iv1').value, d2 = $('#iv2').value
    const L = S.shipments.filter((d) => d.client_id === cl.id && d.ship_date >= d1 && d.ship_date <= d2 && (cl.billing_cycle !== 'PROJECT' || d.status === 5))
    const sc = !!S.pricing[cl.id]?.service_charge
    const ongkir = L.reduce((a, d) => a + Number(d.client_price), 0), ins = L.reduce((a, d) => a + Number(d.insurance_fee), 0)
    const total = Math.round((ongkir + ins) * (sc ? 1.011 : 1))
    const overlap = S.invoices.filter((x) => x.client_id === cl.id && x.status !== 'Dibatalkan' && x.period_start <= d2 && x.period_end >= d1)
    const due = new Date(Date.parse(d2) + cl.payment_terms_days * 864e5).toISOString().slice(0, 10)
    calc = { cl, d1, d2, sc, total, due, n: L.length }
    $('#ivr').innerHTML = `<p>${L.length} kiriman${cl.billing_cycle === 'PROJECT' ? ' (siklus PROJECT: hanya yang sudah POD)' : ''} · Ongkir ${rp(ongkir)} · Asuransi ${rp(ins)}
      ${sc ? ' · Service charge 1,1%' : ''} · <b>Total ${rp(total)}</b> · Jatuh tempo ${fd(due)}</p>
      ${overlap.length ? `<div class="note" style="color:var(--er)">Periode ini tumpang tindih dengan invoice ${overlap.map((x) => esc(x.invoice_no)).join(', ')}.</div>` : ''}
      <p class="err" id="iv-err"></p><button class="btn" id="ivgo" ${L.length ? '' : 'disabled'}>Terbitkan ${esc(nextInvoiceNo(cl.id, d2))}</button>`
    $('#ivgo').onclick = issue
  }
  const issue = async () => {
    const { cl, d1, d2, sc, total, due } = calc
    const invoice_no = nextInvoiceNo(cl.id, d2)
    let pdf_path = null
    const f = $('#ivp').files[0]
    if (f) {
      pdf_path = `${cl.id}/${invoice_no}.pdf`
      const up = await sb.storage.from('invoices').upload(pdf_path, f, { contentType: 'application/pdf', upsert: true })
      if (up.error) return ($('#iv-err').textContent = 'Upload PDF gagal.')
    }
    const { error } = await sb.from('invoices').insert({ invoice_no, client_id: cl.id, period_start: d1, period_end: d2, total, service_charge: sc,
      status: $('#ivs').value, due_date: due, pdf_path, created_by: S.me.id })
    if (error) return ($('#iv-err').textContent = 'Gagal: ' + error.message)
    await sb.from('audit_log').insert({ actor: S.me.id, action: 'invoice.issue', target: invoice_no, detail: { total } })
    await loadAll()
    go('iv')
  }
  $('#m').onclick = async (e) => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.proof) {
      const p = S.payments.find((x) => x.id === b.dataset.proof)
      const { data } = await sb.storage.from('payment-proofs').createSignedUrl(p.proof_path, 300)
      if (data) window.open(data.signedUrl, '_blank', 'noopener')
    }
    if (b.dataset.acc || b.dataset.rej) {
      const { error } = await sb.rpc('verify_payment', { p_payment: b.dataset.acc || b.dataset.rej, p_accept: !!b.dataset.acc })
      if (!error) { await loadAll(); go('iv') }
    }
    if (b.dataset.cxl) {
      const { error } = await sb.from('invoices').update({ status: 'Dibatalkan' }).eq('id', b.dataset.cxl)
      if (!error) { await sb.from('audit_log').insert({ actor: S.me.id, action: 'invoice.cancel', target: b.dataset.cxl }); await loadAll(); go('iv') }
    }
  }
}

// ---------- Audit log ----------------------------------------------------------------
V.au = () => '<div class="c"><h3>Audit log (200 terakhir)</h3><div class="tw"><table id="atb"><tr><td class="muted">Memuat...</td></tr></table></div></div>'
I.au = async () => {
  const { data } = await sb.from('audit_log').select('*').order('at', { ascending: false }).limit(200)
  const who = (id) => S.profiles.find((p) => p.id === id)?.email ?? id ?? '–'
  $('#atb').innerHTML = '<tr><th>Waktu</th><th>Akun</th><th>Aksi</th><th>Target</th></tr>' +
    (data ?? []).map((a) => `<tr><td>${new Date(a.at).toLocaleString('id-ID')}</td><td>${esc(who(a.actor))}</td><td>${esc(a.action)}</td><td>${esc(a.target || '')}</td></tr>`).join('')
}
