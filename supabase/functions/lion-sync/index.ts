// Sinkron Tracking API Lion untuk resi Lion yang belum final (cadangan webhook) + resi final yang belum punya tarif final,
// termasuk STT yang dibuat manual (webhook Lion hanya untuk STT dari API). Dipanggil terjadwal dengan Authorization: Bearer <LION_SYNC_TOKEN>.
import { admin, syncTrack } from '../_shared/lion.ts'

Deno.serve(async (req) => {
  const tok = Deno.env.get('LION_SYNC_TOKEN') ?? ''
  if (!tok || (req.headers.get('Authorization') ?? '') !== 'Bearer ' + tok) return new Response('forbidden', { status: 403 })
  const sb = admin()
  const since = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10)
  // Resi Lion terbuka (belum POD atau masih kendala/retur) + yang tarif finalnya belum tercatat.
  const { data: open } = await sb.from('shipments').select('awb').eq('vendor', 'Lion Parcel').gte('ship_date', since).or('status.lt.5,issue.not.is.null').limit(400)
  const { data: lt } = await sb.from('lion_tariff').select('awb, account, is_final')
  const done = new Set((lt ?? []).filter((x) => x.is_final).map((x) => x.awb)), acc = new Map((lt ?? []).map((x) => [x.awb, x.account]))
  const { data: pod } = await sb.from('shipments').select('awb').eq('vendor', 'Lion Parcel').eq('status', 5).gte('ship_date', since).limit(1000)
  const todo = [...new Set([...(open ?? []).map((x) => x.awb), ...(pod ?? []).map((x) => x.awb).filter((a) => !done.has(a))])].slice(0, 400)
  let n = 0, upd = 0
  for (const awb of todo) { const r = await syncTrack(sb, awb, acc.get(awb) || undefined).catch(() => null); if (r?.ok) { n++; upd += r.update ?? 0 } }
  return new Response(JSON.stringify({ ok: true, resi: n, update: upd }), { headers: { 'Content-Type': 'application/json' } })
})
