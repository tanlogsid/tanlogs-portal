// TANLOGS Admin (area master)
// Alamat lama dipindah ke alamat baru (perintah Bos 2026-12-14).
if (location.hostname === 'tanlogs-portal.pages.dev') location.replace('https://tanlogsid.pages.dev' + location.pathname + location.search + location.hash)
// Akses data master hanya untuk akun berperan master yang aktif, dijaga oleh RLS.
import './style.css'
import { createClient } from '@supabase/supabase-js'
import { S as UI, logEv, startUI, stopUI, mapShip, splitCnx, mapInv, scope, X, tst, again } from './ui.js'
import { M, rebuildQuoteFactors, backfillSla, backfillRcv, backfillIdxStatus, inboxImport } from './master.js'
import './lion-api.js'

// URL proyek saja (https://xxxx.supabase.co); buang /rest/v1 atau garis miring bila ikut tertempel.
const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '')
const sb = createClient(SUPABASE_URL, String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim(), {
  // Sesi portal dan admin disimpan terpisah supaya tidak saling mengeluarkan.
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'tanlogs-admin-auth' },
})

// ---------- util -------------------------------------------------------------
const $ = (s) => document.querySelector(s)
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
const IDLE_LIMIT_MS = 2 * 60 * 60 * 1000 // master: keluar otomatis setelah 2 jam tidak aktif

UI.sb = sb

// ---------- login --------------------------------------------------------------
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
  if (!error) justLoggedIn = true
  if (error) {
    const why = { invalid_credentials: 'Email atau password salah.', email_not_confirmed: 'Email akun belum dikonfirmasi di Supabase.',
      user_banned: 'Akun diblokir.', over_request_rate_limit: 'Terlalu banyak percobaan. Tunggu beberapa menit.' }
    $('#lg-err').textContent = why[error.code] ?? `Gagal masuk (${error.code || error.status || 'tidak diketahui'}): ${error.message}`
  }
}

let justLoggedIn = false
$('#lo').onclick = async () => { await logEv('auth.logout', 'admin'); sb.auth.signOut() }

// Admin mengganti password sendiri setelah masuk.
$('#cpw').onclick = () => {
  const dr = $('#dr')
  dr.innerHTML = `<button class="x">×</button><h3>Ganti password</h3><p style="color:var(--mu)">Minimal 10 karakter. Password lama tidak berlaku lagi setelah disimpan.</p>
    <input id="cp-1" type="password" autocomplete="new-password" placeholder="Password baru" style="width:100%;margin:4px 0">
    <input id="cp-2" type="password" autocomplete="new-password" placeholder="Ulangi password baru" style="width:100%;margin:4px 0">
    <button class="btn" id="cp-go" style="margin-top:6px">Simpan password</button><p class="err" id="cp-err"></p>`
  dr.classList.add('o')
  $('#cp-go').onclick = async () => {
    const a = $('#cp-1').value, b = $('#cp-2').value
    if (a.length < 10) return ($('#cp-err').textContent = 'Minimal 10 karakter.')
    if (a !== b) return ($('#cp-err').textContent = 'Kedua password tidak sama.')
    $('#cp-go').disabled = true
    const { error } = await sb.auth.updateUser({ password: a })
    $('#cp-go').disabled = false
    if (error) return ($('#cp-err').textContent = /same|different/i.test(error.message) ? 'Password baru harus berbeda dari yang lama.' : 'Gagal menyimpan: ' + error.message)
    logEv('auth.password_change', 'admin')
    dr.innerHTML = '<button class="x">×</button><h3>Password tersimpan</h3><p>Gunakan password baru saat masuk berikutnya.</p>'
  }
}

sb.auth.onAuthStateChange((event, session) => {
  if (!session) return stop()
  if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') setTimeout(runGate, 0)
})

// Aktivitas dibagi antar tab/halaman (admin, Keuangan, CRM memakai login yang sama): tab yang lama tidak disentuh tidak lagi
// mengeluarkan tab lain yang sedang dipakai. Keluar hanya di browser ini (scope local), bukan di semua perangkat. Perbaikan 2026-12-14.
const ACT = 'tanlogs-admin-active'
let lastActive = Date.now()
const touch = () => { const n = Date.now(); if (n - lastActive < 30_000) return; lastActive = n; try { localStorage.setItem(ACT, String(n)) } catch { /* abaikan */ } }
;['click', 'keydown', 'scroll', 'mousemove', 'touchstart'].forEach((ev) => addEventListener(ev, touch, { passive: true }))
try { localStorage.setItem(ACT, String(lastActive)) } catch { /* abaikan */ }
setInterval(() => { const last = Math.max(lastActive, Number(localStorage.getItem(ACT)) || 0); if (UI.me && Date.now() - last > IDLE_LIMIT_MS) sb.auth.signOut({ scope: 'local' }) }, 60_000)

function stop() {
  UI.me = null
  stopUI()
  show($('#lg'), true)
  show($('#f-login'), true)
}

// Pengecekan login terbaru selalu menang; pengecekan lama berhenti sendiri.
let gateSeq = 0
const runGate = () => {
  if ($('#lg').classList.contains('hidden')) return // sudah di dalam aplikasi
  const my = ++gateSeq
  gate(() => my === gateSeq).catch((err) => {
    if (my !== gateSeq) return
    $('#lg-err').textContent = 'Gagal memeriksa akun: ' + (err?.message ?? err)
  })
}

async function gate(current) {
  const { data: { session } } = await sb.auth.getSession()
  if (!current()) return
  if (!session) return stop()
  const { data: prof, error: pErr } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle()
  // Gangguan jaringan sesaat saat membaca profil tidak membuat keluar: sesi tetap disimpan, cukup muat ulang halaman.
  if (pErr || !prof || prof.role !== 'master' || !prof.active) {
    if (!pErr) await sb.auth.signOut({ scope: 'local' })
    $('#lg-err').textContent = pErr ? `Profil tidak bisa dibaca (${pErr.message}). Muat ulang halaman; Anda tidak perlu masuk lagi.` : !prof ? 'Profil master belum dibuat untuk akun ini.'
      : !prof.active ? 'Akun master dinonaktifkan.' : 'Akun ini bukan akun master.'
    return
  }
  if (!current()) return
  UI.me = prof
  await start()
}

async function start() {
  await loadAll()
  show($('#lg'), false)
  startUI({ role: 'm', cls: UI.CL.map((c) => c.id) }, (UI.me.display_name || UI.me.email || 'TANLOGSID Master (Internal)') + (UI.me.staff ? ' · Staf' : ''))
  if (justLoggedIn) { justLoggedIn = false; logEv('auth.login', 'admin') }
  // Tombol Finance hanya terlihat oleh pemilik (keputusan Bos 2026-12-14).
  sb.rpc('is_owner').then(({ data }) => { $('#fin-link').hidden = data !== true }, () => {})
  // Akun STAF (SQL 0037, perintah Bos 2026-12-16): operasional saja. Tanpa CRM, dan tidak menjalankan
  // hitungan harga otomatis (butuh aturan harga dan biaya vendor yang memang ditolak database untuk staf).
  if (UI.me.staff) { $('#crm-link').hidden = true; return }
  autoQuoteFactors().then(() => backfillSla()).then((r) => { if (r?.n) { tst(`Performa SLA: ${r.n} resi terisi dari data yang ada`); again() } }).catch(() => {}).then(() => backfillRcv()).then((r) => { if (r?.n) { tst(`Data penerima: ${r.n} resi terisi dari laporan vendor`); again() } }).catch(() => {}).then(() => backfillIdxStatus()).then((r) => { if (r?.n) { tst(`Status ID Express: ${r.n} resi diperbarui dari Lokasi Terakhir`); again() } }).catch(() => {}).then(() => inboxImport()).catch(() => {})
}
// Faktor harga Cek Ongkir diperbarui otomatis (tanpa menekan tombol) bila ada klien yang belum punya
// faktor atau faktornya lebih tua dari 12 jam. Aturan harga tetap dari Master Klien.
async function autoQuoteFactors() {
  try {
    const old = Date.now() - 12 * 3600e3, has = new Set(UI.QF.map((q) => q.client_id))
    const qn = await sb.from('client_quote_net').select('client_id').limit(1)
    const stale = UI.CL.some((c) => !has.has(c.id)) || !UI.QF.some((q) => q.vendor === 'ID Express') || (!qn.error && !qn.data.length) || UI.QF.some((q) => Date.parse(q.updated_at) < old)
    if (stale) await rebuildQuoteFactors({ silent: true })
  } catch { /* tombol manual di Kalkulator tetap ada */ }
}

// Akun demo (kode klien KTDEMO...) berdiri sendiri: disembunyikan dari semua tampilan admin,
// kecuali "Mode demo" dinyalakan, lalu admin HANYA melihat data demo (untuk presentasi).
const isDemo = (id) => /^KTDEMO/i.test(String(id || ''))
const demoOn = () => sessionStorage.getItem('tanlogs_demo') === '1'
M.demo = demoOn
const keep = (id) => isDemo(id) === demoOn()
const dmoBtn = () => { const b = $('#dmo'); if (!b) return; b.textContent = 'Mode demo: ' + (demoOn() ? 'NYALA' : 'mati'); b.style.background = demoOn() ? '#f5a623' : ''; b.style.color = demoOn() ? '#000' : '' }
dmoBtn()
X.banner = () => (demoOn() ? '<div class="note" style="background:#fff3b0;color:#5c4a00"><b>Mode demo NYALA.</b> Yang tampil hanya akun demo (data contoh). Data klien asli disembunyikan. Matikan lewat tombol "Mode demo" di kanan atas sebelum bekerja dengan data asli.</div>' : '')
if ($('#dmo')) $('#dmo').onclick = async () => { sessionStorage.setItem('tanlogs_demo', demoOn() ? '0' : '1'); location.reload() }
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
    sb.from('app_settings').select('*'),
  ])
  const err = q.find((r) => r.error)
  if (err) setTimeout(() => $('#m').insertAdjacentHTML('afterbegin', `<div class="note" style="color:var(--er)">Sebagian data gagal dimuat: ${String(err.error.message).replace(/[<>&]/g, '')}</div>`), 50)
  let [clients, groups, pricing, aliases, ships, profiles, invoices, payments, bookings, tickets, settings] = q.map((r) => r.data ?? [])
  M.settings = Object.fromEntries(settings.map((r) => [r.key, r.value || '']))
  M.groups = groups
  M.pricing = Object.fromEntries(pricing.map((p) => [p.client_id, p]))
  M.aliases = Object.fromEntries(aliases.map((a) => [a.alias, a.client_id]))
  // Akun login demo ikut dipisah; akun master (tanpa client) selalu tampil.
  M.profiles = profiles.filter((p) => p.role === 'master' || (p.client_id ? keep(p.client_id) : !demoOn()))
  clients = clients.filter((c) => keep(c.id))
  UI.CL = clients.map((c) => ({ id: c.id, nama: c.name, cut: c.billing_cycle, top: c.payment_terms_days, grp: c.group_id, status: c.status, npwp: c.has_npwp, pic: c.pic_name, pe: c.pic_email, addr: c.address }))
  UI.SC = Object.fromEntries(pricing.map((p) => [p.client_id, !!p.service_charge]))
  // Staf tidak bisa membaca aturan harga; saklar service charge (untuk invoice) diambil lewat fungsi server.
  if (UI.me?.staff) { const r = await sb.rpc('client_service_charges'); if (!r.error) UI.SC = Object.fromEntries(r.data.map((p) => [p.client_id, !!p.service_charge])) }
  UI.ALL = splitCnx(ships.filter((r) => keep(r.client_id)).map(mapShip))
  UI.INV = invoices.filter((r) => keep(r.client_id)).map(mapInv)
  UI.PAY = payments.filter((r) => keep(r.client_id))
  UI.BK = bookings.filter((r) => keep(r.client_id))
  UI.TK = tickets.filter((r) => keep(r.client_id))
  // Riwayat kendala (tabel dari 0012; bila belum dijalankan, dibiarkan kosong tanpa pesan error).
  const iss = await fetchAll(() => sb.from('shipment_issues').select('*').order('opened_at', { ascending: false }).order('id'))
  UI.ISS = iss.error ? [] : iss.data.filter((r) => keep(r.client_id))
  const qf = await sb.from('client_quote_factor').select('*')
  UI.QF = qf.error ? [] : qf.data.filter((r) => keep(r.client_id))
}
M.reload = async () => { await loadAll(); scope(UI.U?.cl || '') }
