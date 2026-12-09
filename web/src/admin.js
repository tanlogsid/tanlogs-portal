// TANLOGS Admin (area master)
// Akses data master hanya untuk akun berperan master yang aktif, dijaga oleh RLS.
import './style.css'
import { createClient } from '@supabase/supabase-js'
import { S as UI, logEv, startUI, stopUI, mapShip, mapInv, scope } from './ui.js'
import { M } from './master.js'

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

let lastActive = Date.now()
;['click', 'keydown', 'scroll'].forEach((ev) => addEventListener(ev, () => (lastActive = Date.now()), { passive: true }))
setInterval(() => { if (UI.me && Date.now() - lastActive > IDLE_LIMIT_MS) sb.auth.signOut() }, 60_000)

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
  if (pErr || !prof || prof.role !== 'master' || !prof.active) {
    await sb.auth.signOut({ scope: 'local' })
    $('#lg-err').textContent = pErr ? `Profil tidak bisa dibaca: ${pErr.message}` : !prof ? 'Profil master belum dibuat untuk akun ini.'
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
  startUI({ role: 'm', cls: UI.CL.map((c) => c.id) }, UI.me.display_name || UI.me.email || 'TANLOGS Master (Internal)')
  if (justLoggedIn) { justLoggedIn = false; logEv('auth.login', 'admin') }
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
    sb.from('app_settings').select('*'),
  ])
  const err = q.find((r) => r.error)
  if (err) setTimeout(() => $('#m').insertAdjacentHTML('afterbegin', `<div class="note" style="color:var(--er)">Sebagian data gagal dimuat: ${String(err.error.message).replace(/[<>&]/g, '')}</div>`), 50)
  const [clients, groups, pricing, aliases, ships, profiles, invoices, payments, bookings, tickets, settings] = q.map((r) => r.data ?? [])
  M.settings = Object.fromEntries(settings.map((r) => [r.key, r.value || '']))
  M.groups = groups
  M.pricing = Object.fromEntries(pricing.map((p) => [p.client_id, p]))
  M.aliases = Object.fromEntries(aliases.map((a) => [a.alias, a.client_id]))
  M.profiles = profiles
  UI.CL = clients.map((c) => ({ id: c.id, nama: c.name, cut: c.billing_cycle, top: c.payment_terms_days, grp: c.group_id, status: c.status, npwp: c.has_npwp, pic: c.pic_name, addr: c.address }))
  UI.SC = Object.fromEntries(pricing.map((p) => [p.client_id, !!p.service_charge]))
  UI.ALL = ships.map(mapShip)
  UI.INV = invoices.map(mapInv)
  UI.PAY = payments
  UI.BK = bookings
  UI.TK = tickets
  // Riwayat kendala (tabel dari 0012; bila belum dijalankan, dibiarkan kosong tanpa pesan error).
  const iss = await fetchAll(() => sb.from('shipment_issues').select('*').order('opened_at', { ascending: false }).order('id'))
  UI.ISS = iss.error ? [] : iss.data
}
M.reload = async () => { await loadAll(); scope(UI.U?.cl || '') }
