// Penerima webhook status Lion Parcel. URL didaftarkan oleh tim Lion:
//   https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/lion-webhook  (dipasang --no-verify-jwt)
// Lion mengirim token yang sama dengan token order kita di header Authorization; diperiksa di sini.
// Sesuai panduan UAT: webhook hanya pemicu; harga final diambil dari Tracking API saat status final.
import { admin, applyLion, syncTrack, lionTime, TOK } from '../_shared/lion.ts'

const ok = (b: unknown = { success: true }) => new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } })
const FINAL = /^(POD|STT ADJUSTED POD|RTS|RTSHQ|REROUTE|CNX|CSTCNC|ADMCNC|SCRAP|CLAIM|STT ADJUSTED)$/

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok')
  const allowed = [Deno.env.get('LION_WEBHOOK_TOKEN'), TOK.track(), TOK.book()].filter(Boolean)
  const got = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!allowed.length || !allowed.includes(got)) return new Response(JSON.stringify({ success: false, message: 'unauthorized' }), { status: 401 })
  let body: any
  try { body = await req.json() } catch { return new Response('bad json', { status: 400 }) }
  const sb = admin()
  const list: any[] = Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : [body?.data ?? body]
  for (const w of list) {
    const stt = String(w.stt_no ?? ''), root = String(w.root_stt_number || stt)
    // Shipment pickup/drop off: STT terbit setelah paket diterima → tautkan ke booking.
    if (w.shipment_id && stt) await sb.from('bookings').update({ awb: stt, lion_state: 'terkirim', status: 'Diproses' }).eq('lion_shipment_id', w.shipment_id).is('awb', null)
    if (!stt) { await sb.from('lion_api_log').insert({ kind: 'webhook', stt_no: w.shipment_id ?? null, payload: w, note: 'tanpa STT' }); continue }
    const { data: has } = await sb.from('shipments').select('awb').eq('awb', root).maybeSingle()
    const awb = has ? root : stt
    const r = await applyLion(sb, awb, [{ code: String(w.status_code ?? ''), journey: w.stt_journey_type, at: lionTime(w.datetime), reason: w.reason || w.in_remarks, receiver: w.recipient?.name ?? w.receiver_name, location: w.city, stt }])
    await sb.from('lion_api_log').insert({ kind: 'webhook', stt_no: stt, payload: w, applied: r.ok, note: r.why })
    if (FINAL.test(String(w.status_code ?? '').toUpperCase()) || w.is_shipment_done) await syncTrack(sb, awb).catch(() => null)
  }
  return ok()
})
