// Sinkron Tracking API Lion untuk resi Lion yang belum final (cadangan webhook) + resi final yang belum punya tarif final,
// termasuk STT yang dibuat manual (webhook Lion hanya untuk STT dari API). Dipanggil terjadwal dengan Authorization: Bearer <LION_SYNC_TOKEN>.
import { admin, syncTrack, lion, tok, tokBad, ACCTS, msg } from '../_shared/lion.ts'

Deno.serve(async (req) => {
  const syncTok = Deno.env.get('LION_SYNC_TOKEN') ?? ''
  if (!syncTok || (req.headers.get('Authorization') ?? '') !== 'Bearer ' + syncTok) return new Response('forbidden', { status: 403 })
  const sb = admin()
  // Mode uji (hanya baca): ?mode=test[&awb=STT,STT] → tracking tanpa menulis ke resi + cek tarif per akun.
  const url = new URL(req.url)
  if (url.searchParams.get('mode') === 'test') try {
    let awbs = (url.searchParams.get('awb') ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 5)
    if (!awbs.length) {
      const { data } = await sb.from('shipments').select('awb').eq('vendor', 'Lion Parcel').order('ship_date', { ascending: false }).limit(2)
      awbs = (data ?? []).map((x) => x.awb)
    }
    const accounts: Record<string, unknown> = {}
    for (const a of ACCTS) {
      if (!tok(a)) { accounts[a] = 'token kosong'; continue }
      if (tokBad(a)) { accounts[a] = 'isi secret salah: harus token saja (satu baris, tanpa judul/teks lain)'; continue }
      const r = await lion('/v3/tariff', { token: tok(a), query: { origin: 'KEBON JERUK, JAKARTA BARAT', destination: 'ANDIR, BANDUNG', weight: 1, commodity: 'ABR036' } })
      const d = r.j?.data ?? r.j
      accounts[a] = r.ok ? { tarif_ok: true, produk: (d?.result ?? []).map((x: any) => `${x.product} total ${x.total_tariff} (publish ${x.publish_rate} + forward ${x.forward_rate}) SLA ${x.estimasi_sla}`) } : { tarif_ok: false, http: r.status, pesan: msg(r.j) }
    }
    const track = []
    for (const a of awbs) track.push(await syncTrack(sb, a, undefined, true).catch((e) => ({ awb: a, ok: false, why: String(e) })))
    return new Response(JSON.stringify({ mode: 'test', base: Deno.env.get('LION_BASE_URL') ?? '(default)', webhook_token: !!Deno.env.get('LION_WEBHOOK_TOKEN'), accounts, track }, null, 1), { headers: { 'Content-Type': 'application/json' } })
  } catch (e) {
    return new Response(JSON.stringify({ mode: 'test', error: (e as Error)?.name ?? 'error' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
  }
  const since = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10)
  // Resi Lion terbuka (belum POD atau masih kendala/retur) + yang tarif finalnya belum tercatat.
  // Resi demo (KTDEMO01 / DEMO-…) tidak ada di Lion: dilewati supaya waktu sinkron habis untuk resi asli (2026-12-18).
  const { data: open } = await sb.from('shipments').select('awb').eq('vendor', 'Lion Parcel').neq('client_id', 'KTDEMO01').not('awb', 'like', 'DEMO-%').gte('ship_date', since).or('status.lt.5,issue.not.is.null').limit(400)
  const { data: lt } = await sb.from('lion_tariff').select('awb, account, is_final, updated_at')
  const done = new Set((lt ?? []).filter((x) => x.is_final).map((x) => x.awb)), acc = new Map((lt ?? []).map((x) => [x.awb, x.account]))
  const { data: pod } = await sb.from('shipments').select('awb').eq('vendor', 'Lion Parcel').neq('client_id', 'KTDEMO01').not('awb', 'like', 'DEMO-%').eq('status', 5).gte('ship_date', since).limit(1000)
  const todo = [...new Set([...(open ?? []).map((x) => x.awb), ...(pod ?? []).map((x) => x.awb).filter((a) => !done.has(a))])].slice(0, 400)
  // Batas waktu Edge Function (±150 dtk): berhenti di 100 dtk, sisanya diproses di jadwal berikutnya. Resi yang belum
  // punya catatan lion_tariff didahulukan, lalu yang terlama dicek.
  const t0 = Date.now(), seen = new Map((lt ?? []).map((x) => [x.awb, String(x.updated_at ?? '')]))
  todo.sort(() => Math.random() - 0.5).sort((a, b) => (seen.get(a) ?? '').localeCompare(seen.get(b) ?? ''))
  let n = 0, upd = 0, cek = 0
  for (const awb of todo) {
    if (Date.now() - t0 > 100e3) break
    cek++
    const r = await syncTrack(sb, awb, acc.get(awb) || undefined).catch(() => null); if (r?.ok) { n++; upd += (r as any).update ?? 0 }
  }
  return new Response(JSON.stringify({ ok: true, antrean: todo.length, dicek: cek, resi: n, update: upd, sisa: todo.length - cek }), { headers: { 'Content-Type': 'application/json' } })
})
