// Rapor bulanan per klien (perintah Bos 2026-12-15): Performa SLA + "hemat berapa" dibanding tarif publish.
// Dipanggil Google Apps Script tiap tanggal 1; Apps Script yang mengirim emailnya.
//   GET https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/rapor-bulanan[?bulan=YYYY-MM][&klien=KT100109]
//   header Authorization: Bearer <LAPORAN_PAGI_TOKEN>   (token yang sama dengan laporan pagi; dipasang --no-verify-jwt)
// Default bulan = bulan lalu (WIB). Hanya membaca data; tidak mengubah apa pun.
// Balasan JSON { bulan, reports: [{ client_id, name, to: [email...], subject, html, text, resi }] }
// Penerima = email PIC di Master Klien + email akun portal klien itu (akun klien dan akun grupnya yang aktif).
// Isi rapor sama dengan tab "Rapor Bulanan" di portal (supabase/functions/_shared/rapor.js).
// Klien tidak pernah melihat biaya vendor, titipan, cashback, atau keuntungan. Akun demo (KTDEMO*) dilewati.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { raporData, raporHtml, raporSubject, raporText } from '../_shared/rapor.js'
import { setTariffTables } from '../_shared/tarif-publik.js'
import LION_T from '../_shared/rates-lion-cgk.json' with { type: 'json' }
import SC_T from '../_shared/rates-sicepat-cgk.json' with { type: 'json' }
setTariffTables(LION_T, SC_T)

const env = (k: string) => (Deno.env.get(k) ?? '').trim()
const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const PORTAL = 'https://tanlogsid.pages.dev'
const demo = (id: string) => /^KTDEMO/i.test(id ?? '')

async function all<T>(q: () => any): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return out
  }
}

Deno.serve(async (req) => {
  const want = env('LAPORAN_PAGI_TOKEN')
  const got = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!want || got !== want) return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 })

  try {
    const u = new URL(req.url)
    const now = new Date(Date.now() + 7 * 3600e3)
    const lalu = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7)
    const ym = /^\d{4}-\d{2}$/.test(u.searchParams.get('bulan') ?? '') ? u.searchParams.get('bulan')! : lalu
    const only = (u.searchParams.get('klien') ?? '').trim()
    const [y, m] = ym.split('-').map(Number)
    const awal = `${ym}-01`, akhir = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)

    const { data: cl, error: ce } = await sb.from('clients').select('id, name, group_id, pic_email')
    if (ce) throw new Error(ce.message)
    const ships = (await all<any>(() => sb.from('shipments').select('awb, client_id, vendor, service, destination, ship_date, weight_kg, client_price, insurance_fee, packing_fee, status, sla_days, delivered_at').gte('ship_date', awal).lte('ship_date', akhir).order('awb'))).filter((s) => !demo(s.client_id))
    const issues = await all<any>(() => sb.from('shipment_issues').select('id, client_id, awb, opened_at, resolved_at').gte('opened_at', `${awal}T00:00:00+07:00`).order('id'))
    const factors = await all<any>(() => sb.from('client_quote_factor').select('client_id, vendor, service, factor').order('client_id'))

    // Email akun portal: profiles (klien / grup, aktif) + auth.users
    const profs = await all<any>(() => sb.from('profiles').select('id, role, client_id, group_id, active').in('role', ['client', 'group']).eq('active', true).order('id'))
    const mail = new Map<string, string>()
    for (let page = 1; ; page++) {
      const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 })
      if (error) throw new Error(error.message)
      for (const x of data.users) if (x.email) mail.set(x.id, x.email)
      if (data.users.length < 1000) break
    }

    // Tarif publish ID Express (file publik portal) untuk pembanding kurir lain; asal = pengaturan admin, bawaan Jakarta Barat.
    let idx: any = null
    try {
      const { data: st } = await sb.from('app_settings').select('value').eq('key', 'idx_origin_city').maybeSingle()
      const I = await (await fetch(`${PORTAL}/rates/idx/idx.json`)).json()
      const asal = String(st?.value || 'JAKARTA BARAT').toUpperCase().trim()
      const oi = Math.max(0, I.o.findIndex((x: string[]) => x[0] === asal))
      idx = { I, T: await (await fetch(`${PORTAL}/rates/idx/o/${oi}.json`)).json() }
    } catch (e) { console.error('Tarif ID Express tidak terbaca, pembanding tanpa ID Express', e) }

    const reports = []
    for (const c of cl ?? []) {
      if (demo(c.id) || (only && c.id !== only)) continue
      const S = ships.filter((s) => s.client_id === c.id)
      if (!S.length) continue
      const to = new Set<string>()
      for (const e of String(c.pic_email ?? '').split(/[,;\s]+/)) if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) to.add(e.toLowerCase())
      for (const p of profs) if ((p.role === 'client' && p.client_id === c.id) || (p.role === 'group' && c.group_id && p.group_id === c.group_id)) { const e = mail.get(p.id); if (e) to.add(e.toLowerCase()) }
      const r = raporData(S, issues.filter((i) => i.client_id === c.id), factors.filter((f) => f.client_id === c.id), ym, idx)
      reports.push({ client_id: c.id, name: c.name, to: [...to], subject: raporSubject(r, c.name), html: raporHtml(r, c.name), text: raporText(r, c.name), resi: r.n })
    }
    return new Response(JSON.stringify({ bulan: ym, reports }), { headers: { 'Content-Type': 'application/json' } })
  } catch (e) {
    console.error(e)
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), { status: 500 })
  }
})
