// TANLOGS Portal Klien
// Alamat lama dipindah ke alamat baru (perintah Bos 2026-12-14).
if (location.hostname === 'tanlogs-portal.pages.dev') location.replace('https://tanlogsid.pages.dev' + location.pathname + location.search + location.hash)
// Semua data diambil dari Supabase SETELAH login. Database (RLS) yang
// memastikan setiap akun hanya menerima datanya sendiri; kode ini tidak
// memuat data, password, atau kolom internal apa pun.
import './style.css'
import { createClient } from '@supabase/supabase-js'
import { S as UI, logEv, startUI, stopUI, mapShip, splitCnx, mapInv } from './ui.js'

// URL proyek saja (https://xxxx.supabase.co); buang /rest/v1 atau garis miring bila ikut tertempel.
const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '')
const sb = createClient(SUPABASE_URL, String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim(), {
  // Sesi portal dan admin disimpan terpisah supaya tidak saling mengeluarkan.
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'tanlogs-portal-auth' },
})
UI.sb = sb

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
const IDLE_LIMIT_MS = 8 * 60 * 60 * 1000 // keluar otomatis setelah 8 jam tidak aktif

// ---------- login -------------------------------------------------------------
const forms = ['f-login', 'f-forgot', 'f-newpass']
const showForm = (id) => forms.forEach((f) => show($('#' + f), f === id))
$('#go-forgot').onclick = () => showForm('f-forgot')
$('#go-login').onclick = () => showForm('f-login')

$('#f-login').onsubmit = async (e) => {
  e.preventDefault()
  $('#le').textContent = ''
  const { error } = await sb.auth.signInWithPassword({ email: $('#lu').value.trim(), password: $('#lp').value })
  $('#lp').value = ''
  if (error) $('#le').textContent = 'Email atau password salah.'
  else justLoggedIn = true
}
$('#lp').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#f-login').requestSubmit() } }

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
  needNewPassword = false
  history.replaceState(null, '', location.pathname)
  start()
}

$('#lo').onclick = async () => { await logEv('auth.logout', 'portal'); sb.auth.signOut() }

// Klien mengganti password sendiri setelah masuk.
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
    logEv('auth.password_change', 'portal')
    dr.innerHTML = '<button class="x">×</button><h3>Password tersimpan</h3><p>Gunakan password baru saat masuk berikutnya.</p>'
  }
}

let justLoggedIn = false
let needNewPassword = /type=(invite|recovery)/.test(location.hash)
sb.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') needNewPassword = true
  if (!session) return stop()
  if (needNewPassword) {
    show($('#lg'), true)
    $('#lg-title').textContent = 'Atur password akun Anda'
    return showForm('f-newpass')
  }
  if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') setTimeout(start, 0)
})

// Aktivitas dibagi antar tab/halaman (admin, Keuangan, CRM memakai login yang sama): tab yang lama tidak disentuh tidak lagi
// mengeluarkan tab lain yang sedang dipakai. Keluar hanya di browser ini (scope local), bukan di semua perangkat. Perbaikan 2026-12-14.
const ACT = 'tanlogs-portal-active'
let lastActive = Date.now()
const touch = () => { const n = Date.now(); if (n - lastActive < 30_000) return; lastActive = n; try { localStorage.setItem(ACT, String(n)) } catch { /* abaikan */ } }
;['click', 'keydown', 'scroll', 'mousemove', 'touchstart'].forEach((ev) => addEventListener(ev, touch, { passive: true }))
try { localStorage.setItem(ACT, String(lastActive)) } catch { /* abaikan */ }
setInterval(() => { const last = Math.max(lastActive, Number(localStorage.getItem(ACT)) || 0); if (UI.me && Date.now() - last > IDLE_LIMIT_MS) sb.auth.signOut({ scope: 'local' }) }, 60_000)

function stop() {
  UI.me = null
  stopUI()
  show($('#lg'), true)
  $('#lg-title').textContent = 'Masuk ke portal klien'
  showForm('f-login')
}

let starting = false
async function start() {
  if (starting || UI.me) return
  starting = true
  try {
    const { data: { user } } = await sb.auth.getUser()
    const { data: prof, error } = await sb.from('profiles').select('*').eq('id', user?.id).maybeSingle()
    if (error || !prof || !prof.active) {
      await sb.auth.signOut({ scope: 'local' })
      $('#le').textContent = 'Akun belum aktif. Hubungi TANLOGSID.'
      return
    }
    if (prof.role === 'master') {
      // Area master ada di aplikasi terpisah (admin). Portal klien tidak memuatnya.
      await sb.auth.signOut({ scope: 'local' })
      $('#le').textContent = 'Akun master masuk lewat alamat admin (/admin.html), bukan portal klien.'
      return
    }
    UI.me = prof
    await loadAll()
    show($('#lg'), false)
    const cls = UI.CL.map((c) => c.id)
    const nama = prof.display_name || (cls.length > 1 ? 'Akun grup' : UI.CL[0]?.nama || '')
    startUI({ role: 'c', cls }, nama)
    if (justLoggedIn) { justLoggedIn = false; logEv('auth.login', 'portal') }
  } finally {
    starting = false
  }
}

async function loadAll() {
  const [c, s, i, p, t, b] = await Promise.all([
    sb.from('clients').select('*').order('id'),
    fetchAll(() => sb.from('shipments').select('*').order('ship_date', { ascending: false }).order('awb')),
    sb.from('invoices').select('*').order('period_start', { ascending: false }),
    sb.from('payments').select('*').order('submitted_at', { ascending: false }),
    sb.from('tickets').select('*').order('created_at', { ascending: false }),
    sb.from('bookings').select('*').order('created_at', { ascending: false }).limit(500),
  ])
  UI.CL = (c.data ?? []).map((x) => ({ id: x.id, nama: x.name, cut: x.billing_cycle, top: x.payment_terms_days, grp: x.group_id, pic: x.pic_name, addr: x.address, logo: x.logo_url }))
  UI.ALL = splitCnx((s.data ?? []).map(mapShip))
  UI.INV = (i.data ?? []).map(mapInv)
  UI.PAY = p.data ?? []
  UI.TK = t.data ?? []
  UI.BK = b.data ?? []
  // Riwayat kendala (tabel dari 0012; bila belum dijalankan, dibiarkan kosong tanpa pesan error).
  const iss = await fetchAll(() => sb.from('shipment_issues').select('*').order('opened_at', { ascending: false }).order('id'))
  UI.ISS = iss.error ? [] : iss.data
  // Faktor Cek Ongkir (0021); bila tabel belum ada, Cek Ongkir memakai riwayat kiriman saja.
  const qf = await sb.from('client_quote_factor').select('client_id,vendor,service,factor,updated_at')
  UI.QF = qf.error ? [] : qf.data
  // Service charge mengikuti invoice terakhir klien (aturan harga internal tidak dibuka ke klien).
  UI.SC = {}
  ;[...UI.INV].reverse().forEach((x) => { UI.SC[x.cl] = x.sc })
}
