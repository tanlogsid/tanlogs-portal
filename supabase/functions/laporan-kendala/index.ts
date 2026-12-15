// Laporan resi bermasalah untuk tim internal Trilion (perintah Bos 2026-12-15: dilaporkan ke tim, BUKAN ke klien; lewat email dulu).
// Dipanggil Google Apps Script; Apps Script yang mengirim email ke alamat tim (Script Property TRILION_EMAIL).
//   GET https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/laporan-kendala            → ringkasan harian
//   GET ...?sejak=<ISO waktu>                                                            → hanya kendala BARU sejak waktu itu
//   header Authorization: Bearer <LAPORAN_PAGI_TOKEN>   (token yang sama dengan laporan pagi; dipasang --no-verify-jwt)
// Balasan JSON { ada, subject, html, text, sampai } — ada=false bila tidak ada yang perlu dilaporkan.
// Isi: kendala baru/terbuka dari vendor (gagal antar, retur, alamat salah, dll. dari tabel shipment_issues)
// + resi "tertahan": belum diterima dan sudah lewat SLA lebih dari 2 hari. Hanya membaca data. Akun demo dilewati.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const env = (k: string) => (Deno.env.get(k) ?? '').trim()
const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const PORTAL = 'https://tanlogsid.pages.dev'
const jktYmd = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10)
const dayN = (ymd: string) => Math.floor(Date.parse(ymd.slice(0, 10) + 'T00:00:00Z') / 864e5)
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const jam = (iso: string) => new Date(iso).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Jakarta' })
const demo = (id: string) => /^KTDEMO/i.test(id ?? '')
const ST = ['Pickup', 'Di gudang asal', 'Dalam perjalanan', 'Di hub tujuan', 'Kurir mengantar', 'Diterima']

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
    const sejak = new URL(req.url).searchParams.get('sejak') ?? ''
    const baruSaja = !!sejak && !isNaN(Date.parse(sejak))
    const sampai = new Date().toISOString(), today = jktYmd(new Date())
    const { data: cl } = await sb.from('clients').select('id, name')
    const nama = new Map<string, string>((cl ?? []).map((c: any) => [c.id, c.name]))

    let q = () => sb.from('shipment_issues').select('awb, client_id, vendor, issue, opened_at').is('resolved_at', null).order('opened_at', { ascending: false }).order('id')
    if (baruSaja) q = () => sb.from('shipment_issues').select('awb, client_id, vendor, issue, opened_at').gt('opened_at', sejak).lte('opened_at', sampai).order('opened_at', { ascending: false }).order('id')
    const issues = (await all<any>(q)).filter((i) => !demo(i.client_id))
    const awbs = [...new Set(issues.map((i) => i.awb))]
    const ship = new Map<string, any>()
    for (let i = 0; i < awbs.length; i += 200) {
      const { data } = await sb.from('shipments').select('awb, service, destination, ship_date, status, receiver').in('awb', awbs.slice(i, i + 200))
      for (const s of data ?? []) ship.set(s.awb, s)
    }

    // Tertahan: belum diterima, lewat SLA > 2 hari (hanya di ringkasan harian), kiriman 60 hari terakhir.
    let tertahan: any[] = []
    if (!baruSaja) {
      const dari = new Date(Date.parse(today + 'T00:00:00Z') - 60 * 864e5).toISOString().slice(0, 10)
      tertahan = (await all<any>(() => sb.from('shipments').select('awb, client_id, vendor, service, destination, ship_date, status, sla_days').lt('status', 5).gte('ship_date', dari).not('sla_days', 'is', null).order('awb')))
        .filter((s) => !demo(s.client_id) && s.sla_days > 0 && dayN(today) - dayN(s.ship_date) > s.sla_days + 2)
        .map((s) => ({ ...s, telat: dayN(today) - dayN(s.ship_date) - s.sla_days }))
        .sort((a, b) => b.telat - a.telat)
    }

    const th = 'style="text-align:left;padding:4px 8px;border-bottom:1px solid #ddd;background:#f6f0f0"'
    const td = 'style="padding:4px 8px;border-bottom:1px solid #eee"'
    const table = (head: string[], rows: (string | number)[][]) => `<table style="border-collapse:collapse;font-size:13px;margin:6px 0 14px">${'<tr>' + head.map((h) => `<th ${th}>${h}</th>`).join('') + '</tr>'}${rows.map((r) => '<tr>' + r.map((c) => `<td ${td}>${c}</td>`).join('') + '</tr>').join('')}</table>`
    const h3 = (t: string) => `<h3 style="color:#7a1f2b;margin:16px 0 4px">${t}</h3>`
    let html = `<div style="font-family:Arial,sans-serif;color:#222;max-width:900px"><h2 style="color:#7a1f2b;margin-bottom:2px">${baruSaja ? 'Resi bermasalah BARU' : 'Ringkasan resi bermasalah'}</h2><div style="color:#777">Internal tim Trilion · ${jam(sampai)} WIB${baruSaja ? ` · sejak ${jam(sejak)}` : ''}</div>`
    html += h3(`${baruSaja ? 'Kendala baru' : 'Kendala terbuka'}: ${issues.length}`)
    html += issues.length
      ? table(['Resi', 'Klien', 'Vendor', 'Kendala', 'Tujuan', 'Status', 'Sejak'], issues.slice(0, 100).map((i) => { const s = ship.get(i.awb) ?? {}; return [`<b>${esc(i.awb)}</b>`, esc(nama.get(i.client_id) ?? i.client_id), esc(i.vendor ?? '-'), esc(i.issue), esc(s.destination ?? '-'), esc(ST[s.status] ?? '-'), jam(i.opened_at)] })) + (issues.length > 100 ? `<p style="color:#777">+${issues.length - 100} lainnya di dashboard.</p>` : '')
      : '<p>Tidak ada.</p>'
    if (!baruSaja) {
      html += h3(`Tertahan (lewat SLA lebih dari 2 hari, belum diterima): ${tertahan.length}`)
      html += tertahan.length
        ? table(['Resi', 'Klien', 'Vendor', 'Layanan', 'Tujuan', 'Tgl kirim', 'SLA', 'Lewat', 'Status'], tertahan.slice(0, 100).map((s) => [`<b>${esc(s.awb)}</b>`, esc(nama.get(s.client_id) ?? s.client_id), esc(s.vendor), esc(s.service ?? '-'), esc(s.destination ?? '-'), esc(s.ship_date), s.sla_days + ' hari', s.telat + ' hari', esc(ST[s.status] ?? '-')]))
        : '<p>Tidak ada.</p>'
    }
    html += `<p style="margin-top:18px;color:#777;font-size:12px">Tindak lanjuti dengan vendor, lalu tandai selesai di dashboard (tab Kendala & Tiket): <a href="${PORTAL}/admin.html">${PORTAL}/admin.html</a>. Email otomatis internal, jangan diteruskan ke klien.</p></div>`
    const subject = baruSaja ? `[Trilion] ${issues.length} resi bermasalah baru` : `[Trilion] Ringkasan resi bermasalah: ${issues.length} kendala terbuka, ${tertahan.length} tertahan`
    const text = [subject, ...issues.slice(0, 50).map((i) => `${i.awb} · ${nama.get(i.client_id) ?? i.client_id} · ${i.vendor ?? '-'} · ${i.issue}`)].join('\n')
    return new Response(JSON.stringify({ ada: issues.length + tertahan.length > 0, subject, html, text, sampai }), { headers: { 'Content-Type': 'application/json' } })
  } catch (e) {
    console.error(e)
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), { status: 500 })
  }
})
