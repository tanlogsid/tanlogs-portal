// Edge Function: undang akun klien / grup (khusus master dengan 2FA).
// Kunci service_role tersedia otomatis di server Supabase dan TIDAK pernah
// dikirim ke browser.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const PORTAL_URL = Deno.env.get('PORTAL_URL') ?? 'https://tanlogs-portal.pages.dev'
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

  // 1) Pastikan pemanggil adalah master aktif yang sudah lolos 2FA.
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: u } = await admin.auth.getUser(token)
  if (!u?.user) return json(401, { error: 'Belum login' })
  let aal = ''
  try { aal = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal ?? '' } catch { /* abaikan */ }
  const { data: me } = await admin.from('profiles').select('role, active').eq('id', u.user.id).maybeSingle()
  if (!me || me.role !== 'master' || !me.active || aal !== 'aal2') return json(403, { error: 'Khusus master dengan 2FA' })

  // 2) Validasi isi permintaan.
  let b: Record<string, string>
  try { b = await req.json() } catch { return json(400, { error: 'Format tidak valid' }) }
  const email = String(b.email ?? '').trim().toLowerCase()
  const role = b.role === 'group' ? 'group' : 'client'
  const client_id = role === 'client' ? String(b.client_id ?? '') : null
  const group_id = role === 'group' ? String(b.group_id ?? '') : null
  const display_name = String(b.display_name ?? '').trim().slice(0, 120) || null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: 'Email tidak valid' })
  if (role === 'client') {
    const { data } = await admin.from('clients').select('id').eq('id', client_id).maybeSingle()
    if (!data) return json(400, { error: 'Kode klien tidak ditemukan' })
  } else {
    const { data } = await admin.from('client_groups').select('id').eq('id', group_id).maybeSingle()
    if (!data) return json(400, { error: 'Grup tidak ditemukan' })
  }

  // 3) Kirim undangan; klien membuat password sendiri lewat link email.
  const { data: inv, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: PORTAL_URL })
  if (error || !inv?.user) return json(400, { error: 'Undangan gagal: ' + (error?.message ?? 'tidak diketahui') })

  const { error: pe } = await admin.from('profiles')
    .insert({ id: inv.user.id, role, client_id, group_id, display_name, email, active: true })
  if (pe) {
    await admin.auth.admin.deleteUser(inv.user.id)
    return json(400, { error: 'Gagal membuat profil: ' + pe.message })
  }
  await admin.from('audit_log').insert({
    actor: u.user.id, action: 'account.invite', target: email, detail: { role, client_id, group_id },
  })
  return json(200, { ok: true })
})
