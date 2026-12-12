// Sinkron Tracking API Lion untuk resi Lion yang belum final (cadangan webhook) + resi final yang belum punya tarif final,
// dan menautkan Shipment ID (pickup/drop off) ke STT. Dipanggil terjadwal dengan Authorization: Bearer <LION_SYNC_TOKEN>.
import { admin, syncTrack, lion, TOK } from '../_shared/lion.ts'

Deno.serve(async (req) => {
  const tok = Deno.env.get('LION_SYNC_TOKEN') ?? ''
  if (!tok || (req.headers.get('Authorization') ?? '') !== 'Bearer ' + tok) return new Response('forbidden', { status: 403 })
  const sb = admin()
  const since = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10)
  // 1) Booking Create Shipment yang belum punya STT.
  const { data: bks } = await sb.from('bookings').select('id, lion_shipment_id').not('lion_shipment_id', 'is', null).is('awb', null).neq('lion_state', 'dibatalkan').limit(200)
  let linked = 0
  for (const b of bks ?? []) {
    const r = await lion('/v3/stt/track', { token: TOK.track(), query: { q: b.lion_shipment_id } })
    const stt = (r.j?.stts ?? [])[0]?.stt_no
    if (r.ok && stt) { await sb.from('bookings').update({ awb: stt, lion_state: 'terkirim', status: 'Diproses' }).eq('id', b.id); linked++ }
  }
  // 2) Resi Lion terbuka (belum POD atau masih kendala/retur) + yang tarif finalnya belum tercatat.
  const { data: open } = await sb.from('shipments').select('awb').eq('vendor', 'Lion Parcel').gte('ship_date', since).or('status.lt.5,issue.not.is.null').limit(400)
  const { data: fin } = await sb.from('lion_tariff').select('awb').eq('is_final', true)
  const done = new Set((fin ?? []).map((x) => x.awb))
  const { data: pod } = await sb.from('shipments').select('awb').eq('vendor', 'Lion Parcel').eq('status', 5).gte('ship_date', since).limit(1000)
  const todo = [...new Set([...(open ?? []).map((x) => x.awb), ...(pod ?? []).map((x) => x.awb).filter((a) => !done.has(a))])].slice(0, 400)
  let n = 0, upd = 0
  for (const awb of todo) { const r = await syncTrack(sb, awb).catch(() => null); if (r?.ok) { n++; upd += r.update ?? 0 } }
  return new Response(JSON.stringify({ ok: true, linked, resi: n, update: upd }), { headers: { 'Content-Type': 'application/json' } })
})
