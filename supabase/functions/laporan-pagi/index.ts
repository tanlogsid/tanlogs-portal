// Laporan pagi untuk Bos (perintah Bos 2026-12-15, karyawan AI "Data Analis", tanpa VPS, Rp0).
// Dipanggil Google Apps Script di Gmail Bos tiap pagi; Apps Script yang mengirim emailnya.
//   GET https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/laporan-pagi
//   header Authorization: Bearer <LAPORAN_PAGI_TOKEN>   (dipasang --no-verify-jwt)
// Balasan JSON { subject, html, text }. Hanya membaca data; tidak mengubah apa pun.
// Isi: kiriman kemarin, kendala terbuka, Performa SLA bulan berjalan per vendor, invoice jatuh tempo.
// Akun demo (KTDEMO*) tidak dihitung.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const env = (k: string) => (Deno.env.get(k) ?? '').trim()
const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const PORTAL = 'https://tanlogsid.pages.dev'

const jktYmd = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10)
const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
const dayN = (ymd: string) => Math.floor(Date.parse(ymd.slice(0, 10) + 'T00:00:00Z') / 864e5)
const rp = (n: number) => 'Rp' + Math.round(n).toLocaleString('id-ID')
const pct = (a: number, b: number) => (b ? ((a / b) * 100).toFixed(1).replace('.', ',') + '%' : '–')
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const tgl = (ymd: string) => `${Number(ymd.slice(8, 10))} ${BULAN[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}`
const demo = (id: string) => /^KTDEMO/i.test(id ?? '')

// Ambil semua baris (Supabase membatasi 1.000 baris per permintaan).
async function all<T>(q: () => any): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return out
  }
}

// Sama dengan kartu Performa SLA di dashboard (web/src/ui.js slaCat/slaInfo).
function slaCat(s: { status: number; sla_days: number | null; delivered_at: string | null; ship_date: string }) {
  if (s.status < 4) return 'on'
  if (s.status === 4) return 'late' // retur dihitung terlambat
  if (!s.sla_days || !s.delivered_at) return 'na'
  return dayN(jktYmd(new Date(s.delivered_at))) - dayN(s.ship_date) <= s.sla_days ? 'ok' : 'late'
}

Deno.serve(async (req) => {
  const want = env('LAPORAN_PAGI_TOKEN')
  const got = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!want || got !== want) return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 })

  try {
    const today = jktYmd(new Date()), kemarin = addDays(today, -1), awalBulan = kemarin.slice(0, 8) + '01'
    const { data: cl } = await sb.from('clients').select('id, name')
    const nama = new Map<string, string>((cl ?? []).map((c: any) => [c.id, c.name]))

    // 1) Kiriman: bulan berjalan (untuk SLA + total bulan), kemarin diambil darinya.
    const bulan = (await all<any>(() => sb.from('shipments').select('awb, client_id, vendor, ship_date, client_price, insurance_fee, status, sla_days, delivered_at').or('issue.is.null,issue.not.like.Dibatalkan*').gte('ship_date', awalBulan).lte('ship_date', kemarin).order('awb'))).filter((s) => !demo(s.client_id))
    const kmr = bulan.filter((s) => s.ship_date === kemarin)
    const omzet = (l: any[]) => l.reduce((a, s) => a + Number(s.client_price || 0) + Number(s.insurance_fee || 0), 0)
    const perVendor = new Map<string, any[]>()
    for (const s of kmr) perVendor.set(s.vendor, [...(perVendor.get(s.vendor) ?? []), s])
    const perKlien = new Map<string, number>()
    for (const s of kmr) perKlien.set(s.client_id, (perKlien.get(s.client_id) ?? 0) + 1)
    const topKlien = [...perKlien].sort((a, b) => b[1] - a[1]).slice(0, 5)

    // 2) Kendala terbuka
    const issues = (await all<any>(() => sb.from('shipment_issues').select('awb, client_id, vendor, issue, opened_at').is('resolved_at', null).order('opened_at'))).filter((i) => !demo(i.client_id))
    const baru = issues.filter((i) => jktYmd(new Date(i.opened_at)) === kemarin).length
    const umur = (i: any) => dayN(today) - dayN(jktYmd(new Date(i.opened_at)))

    // 3) SLA bulan berjalan per vendor
    const sla = new Map<string, Record<string, number>>()
    for (const s of bulan) {
      const g = sla.get(s.vendor) ?? { ok: 0, late: 0, on: 0, na: 0 }
      g[slaCat(s)]++
      sla.set(s.vendor, g)
    }
    const slaAll = { ok: 0, late: 0, on: 0, na: 0 }
    for (const g of sla.values()) for (const k of Object.keys(slaAll) as (keyof typeof slaAll)[]) slaAll[k] += g[k]

    // 4) Invoice belum lunas (sama dengan Finance > Piutang): jatuh tempo s/d 7 hari ke depan + yang sudah lewat
    const inv = (await all<any>(() => sb.from('invoices').select('id, invoice_no, client_id, total, due_date, status').in('status', ['Menunggu Pembayaran', 'Menunggu Verifikasi', 'Jatuh Tempo']).order('id'))).filter((i) => !demo(i.client_id))
    const ids = inv.map((i) => i.id)
    const paid = new Map<string, number>()
    if (ids.length) {
      for (const p of await all<any>(() => sb.from('payments').select('invoice_id, amount').eq('status', 'Diterima').in('invoice_id', ids).order('id'))) paid.set(p.invoice_id, (paid.get(p.invoice_id) ?? 0) + Number(p.amount))
      for (const c of await all<any>(() => sb.from('fin_cash_in').select('invoice_id, jumlah').in('invoice_id', ids).order('id'))) paid.set(c.invoice_id, (paid.get(c.invoice_id) ?? 0) + Number(c.jumlah))
    }
    const piutang = inv.map((i) => ({ ...i, sisa: Number(i.total) - (paid.get(i.id) ?? 0) })).filter((i) => i.sisa > 0)
    const batas = addDays(today, 7)
    const lewat = piutang.filter((i) => i.due_date && i.due_date < today).sort((a, b) => a.due_date.localeCompare(b.due_date))
    const segera = piutang.filter((i) => i.due_date && i.due_date >= today && i.due_date <= batas).sort((a, b) => a.due_date.localeCompare(b.due_date))
    const totalPiutang = piutang.reduce((a, i) => a + i.sisa, 0)

    // ---------- Susun email ----------
    const th = 'style="text-align:left;padding:4px 8px;border-bottom:1px solid #ddd;background:#f6f0f0"'
    const td = 'style="padding:4px 8px;border-bottom:1px solid #eee"'
    const table = (head: string[], rows: (string | number)[][]) =>
      `<table style="border-collapse:collapse;font-size:13px;margin:6px 0 14px">${'<tr>' + head.map((h) => `<th ${th}>${h}</th>`).join('') + '</tr>'}${rows.map((r) => '<tr>' + r.map((c) => `<td ${td}>${c}</td>`).join('') + '</tr>').join('')}</table>`
    const h2 = (t: string) => `<h3 style="color:#7a1f2b;margin:18px 0 4px">${t}</h3>`

    let html = `<div style="font-family:Arial,sans-serif;color:#222;max-width:720px">`
    html += `<h2 style="color:#7a1f2b;margin-bottom:2px">Laporan pagi TANLOGSID</h2><div style="color:#777">${tgl(today)} · data sampai ${tgl(kemarin)}</div>`

    html += h2(`1. Kiriman kemarin (${tgl(kemarin)})`)
    html += kmr.length
      ? `<p style="margin:4px 0"><b>${kmr.length} resi</b> · omzet <b>${rp(omzet(kmr))}</b></p>` +
        table(['Vendor', 'Resi', 'Omzet'], [...perVendor].sort((a, b) => b[1].length - a[1].length).map(([v, l]) => [esc(v), l.length, rp(omzet(l))])) +
        (topKlien.length ? table(['Klien teratas', 'Resi'], topKlien.map(([id, n]) => [esc(nama.get(id) ?? id), n])) : '')
      : '<p>Tidak ada resi bertanggal kemarin (laporan vendor mungkin belum diimpor).</p>'
    html += `<p style="margin:4px 0;color:#555">Bulan ${BULAN[Number(kemarin.slice(5, 7)) - 1]} s/d kemarin: ${bulan.length} resi · ${rp(omzet(bulan))}</p>`

    html += h2(`2. Kendala terbuka: ${issues.length}${baru ? ` (${baru} baru kemarin)` : ''}`)
    html += issues.length
      ? table(['Resi', 'Klien', 'Vendor', 'Kendala', 'Umur'], issues.slice(0, 15).map((i) => [esc(i.awb), esc(nama.get(i.client_id) ?? i.client_id), esc(i.vendor ?? '-'), esc(i.issue), umur(i) + ' hari'])) +
        (issues.length > 15 ? `<p style="color:#777">+${issues.length - 15} kendala lain, lihat di dashboard.</p>` : '')
      : '<p>Tidak ada kendala terbuka. 👍</p>'

    html += h2(`3. Performa SLA ${BULAN[Number(kemarin.slice(5, 7)) - 1]}`)
    html += sla.size
      ? table(['Vendor', 'Tercapai', 'Terlambat', '% tercapai', 'Masih proses', 'Belum bisa dinilai'], [
          ...[...sla].sort().map(([v, g]) => [esc(v), g.ok, g.late, pct(g.ok, g.ok + g.late), g.on, g.na]),
          ['<b>Semua</b>', `<b>${slaAll.ok}</b>`, `<b>${slaAll.late}</b>`, `<b>${pct(slaAll.ok, slaAll.ok + slaAll.late)}</b>`, slaAll.on, slaAll.na],
        ])
      : '<p>Belum ada kiriman bulan ini.</p>'

    html += h2(`4. Invoice belum lunas: ${piutang.length} · total ${rp(totalPiutang)}`)
    html += lewat.length
      ? `<p style="margin:4px 0;color:#b00020"><b>Sudah lewat jatuh tempo (${lewat.length})</b></p>` +
        table(['Invoice', 'Klien', 'Jatuh tempo', 'Telat', 'Sisa'], lewat.map((i) => [esc(i.invoice_no), esc(nama.get(i.client_id) ?? i.client_id), tgl(i.due_date), dayN(today) - dayN(i.due_date) + ' hari', rp(i.sisa)]))
      : '<p>Tidak ada invoice yang lewat jatuh tempo.</p>'
    html += segera.length
      ? `<p style="margin:4px 0"><b>Jatuh tempo 7 hari ke depan (${segera.length})</b></p>` +
        table(['Invoice', 'Klien', 'Jatuh tempo', 'Sisa'], segera.map((i) => [esc(i.invoice_no), esc(nama.get(i.client_id) ?? i.client_id), tgl(i.due_date), rp(i.sisa)]))
      : ''

    html += `<p style="margin-top:20px;color:#777;font-size:12px">Detail lengkap: <a href="${PORTAL}/admin.html">${PORTAL}/admin.html</a> · Email otomatis dari karyawan AI TANLOGSID.</p></div>`

    const subject = `Laporan pagi TANLOGSID ${tgl(today)}: ${kmr.length} resi kemarin, ${issues.length} kendala, ${lewat.length} invoice telat`
    const text = [
      subject,
      `Kiriman kemarin: ${kmr.length} resi, omzet ${rp(omzet(kmr))}`,
      `Kendala terbuka: ${issues.length} (${baru} baru)`,
      `SLA bulan ini: ${pct(slaAll.ok, slaAll.ok + slaAll.late)} tercapai`,
      `Invoice belum lunas: ${piutang.length} (${rp(totalPiutang)}), ${lewat.length} lewat jatuh tempo`,
    ].join('\n')
    return new Response(JSON.stringify({ subject, html, text }), { headers: { 'Content-Type': 'application/json' } })
  } catch (e) {
    console.error(e)
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), { status: 500 })
  }
})
