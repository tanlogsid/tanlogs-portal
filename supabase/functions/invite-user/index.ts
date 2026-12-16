// Edge Function akun klien / grup (khusus master):
//   action 'invite'       : kirim undangan email (butuh SMTP sendiri)
//   action 'create'       : buat akun langsung dengan password dari master (tanpa email)
//   action 'set_password' : master mengganti password akun klien / grup
//   action 'set_email'    : master mengganti email login akun klien / grup (langsung aktif, tanpa email konfirmasi)
//                           sekaligus password baru (password lama tidak berlaku lagi)
// Kunci service_role tersedia otomatis di server Supabase dan TIDAK pernah
// dikirim ke browser.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const PORTAL_URL = Deno.env.get('PORTAL_URL') ?? 'https://tanlogsid.pages.dev'
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'Metode tidak diizinkan' })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // 1) Pastikan pemanggil adalah master aktif.
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: u } = await admin.auth.getUser(token)
  if (!u?.user) return json(401, { error: 'Belum login' })
  const { data: me, error: meErr } = await admin.from('profiles').select('role, active, staff').eq('id', u.user.id).maybeSingle()
  if (meErr) return json(500, { error: 'Fungsi tidak bisa membaca profil (' + meErr.message + '). Jalankan SQL 0008_service_role_grants.sql dan 0037_staff_role.sql.' })
  if (!me || me.role !== 'master' || !me.active) return json(403, { error: 'Khusus akun master' })
  // Akun staf (SQL 0037) tidak mengelola akun (Master Klien khusus admin penuh).
  if (me.staff) return json(403, { error: 'Akun staf tidak bisa mengelola akun' })
  // Pemilik = akun master pertama. Hanya pemilik yang boleh membuat / mengubah akun admin lain.
  const { data: owner } = await admin.from('profiles').select('id').eq('role', 'master')
    .order('created_at').order('id').limit(1).maybeSingle()
  const isOwner = owner?.id === u.user.id

  // 2) Validasi isi permintaan.
  let b: Record<string, string>
  try { b = await req.json() } catch { return json(400, { error: 'Format tidak valid' }) }
  const action = ['create', 'set_password', 'set_email'].includes(b.action) ? b.action : 'invite'
  const password = String(b.password ?? '')
  const pwOk = password.length >= 10 && password.length <= 72
  if (action !== 'invite' && !pwOk) return json(400, { error: 'Password minimal 10 karakter' })

  if (action === 'set_email') {
    const { data: target } = await admin.from('profiles').select('id, role, email').eq('id', String(b.user_id ?? '')).maybeSingle()
    if (!target) return json(400, { error: 'Akun tidak ditemukan' })
    if (target.role === 'master' && !isOwner) return json(403, { error: 'Hanya pemilik yang boleh mengganti email admin' })
    const nu = String(b.email ?? '').trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nu) || nu.length > 254) return json(400, { error: 'Format email tidak valid' })
    if (nu === (target.email ?? '').toLowerCase()) return json(400, { error: 'Email sama dengan yang lama' })
    const { error } = await admin.auth.admin.updateUserById(target.id, { email: nu, email_confirm: true, password })
    if (error) return json(400, { error: /already|registered|exists/i.test(error.message) ? 'Email ini sudah dipakai akun lain' : 'Gagal mengganti email: ' + error.message })
    await admin.from('profiles').update({ email: nu }).eq('id', target.id)
    await admin.from('audit_log').insert({ actor: u.user.id, action: 'account.set_email', target: nu, detail: { dari: target.email, ke: nu, password_baru: true } })
    return json(200, { ok: true })
  }

  if (action === 'set_password') {
    const { data: target } = await admin.from('profiles').select('id, role, email').eq('id', String(b.user_id ?? '')).maybeSingle()
    if (!target) return json(400, { error: 'Akun tidak ditemukan' })
    if (target.role === 'master' && (!isOwner || target.id === u.user.id)) {
      return json(403, { error: target.id === u.user.id ? 'Ganti password sendiri lewat tombol Ganti password di atas' : 'Hanya pemilik yang boleh mengganti password admin lain' })
    }
    const { error } = await admin.auth.admin.updateUserById(target.id, { password })
    if (error) return json(400, { error: 'Gagal mengganti password: ' + error.message })
    await admin.from('audit_log').insert({ actor: u.user.id, action: 'account.set_password', target: target.email })
    return json(200, { ok: true })
  }

  const email = String(b.email ?? '').trim().toLowerCase()
  // 'staff' = admin tim operasional (peran master + staff = true), hanya pemilik yang boleh membuat.
  const staff = b.role === 'staff'
  const role = b.role === 'group' ? 'group' : b.role === 'master' || staff ? 'master' : 'client'
  if (role === 'master' && !isOwner) return json(403, { error: 'Hanya pemilik yang boleh membuat akun admin tim' })
  if (role === 'master' && action !== 'create') return json(400, { error: 'Akun admin tim dibuat dengan password, bukan undangan email' })
  const client_id = role === 'client' ? String(b.client_id ?? '') : null
  const group_id = role === 'group' ? String(b.group_id ?? '') : null
  const display_name = String(b.display_name ?? '').trim().slice(0, 120) || null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: 'Email tidak valid' })
  if (role === 'client') {
    const { data } = await admin.from('clients').select('id').eq('id', client_id).maybeSingle()
    if (!data) return json(400, { error: 'Kode klien tidak ditemukan' })
  } else if (role === 'group') {
    const { data } = await admin.from('client_groups').select('id').eq('id', group_id).maybeSingle()
    if (!data) return json(400, { error: 'Grup tidak ditemukan' })
  }

  // 3) Buat akun: langsung dengan password (tanpa email), atau kirim undangan.
  const { data: inv, error } = action === 'create'
    ? await admin.auth.admin.createUser({ email, password, email_confirm: true })
    : await admin.auth.admin.inviteUserByEmail(email, { redirectTo: PORTAL_URL })
  if (error || !inv?.user) {
    const why = /already|registered|exists/i.test(error?.message ?? '') ? 'Email ini sudah punya akun' : (error?.message ?? 'tidak diketahui')
    return json(400, { error: (action === 'create' ? 'Gagal membuat akun: ' : 'Undangan gagal: ') + why })
  }

  const { error: pe } = await admin.from('profiles')
    .insert({ id: inv.user.id, role, client_id, group_id, display_name, email, active: true, ...(staff ? { staff: true } : {}) })
  if (pe) {
    await admin.auth.admin.deleteUser(inv.user.id)
    return json(400, { error: 'Gagal membuat profil: ' + pe.message })
  }
  await admin.from('audit_log').insert({
    actor: u.user.id, action: action === 'create' ? 'account.create' : 'account.invite', target: email, detail: { role: staff ? 'staff' : role, client_id, group_id },
  })
  return json(200, { ok: true })
})
