// Edge Function order Lion Parcel (Tahap 2 + 3), KHUSUS akun master; dipanggil dari admin dengan token login master.
// Token Lion hanya di Supabase Secrets. action:
//   send     {items:[{id, dest:'KECAMATAN, KOTA'}], mode:'stt'|'pickup'|'dropoff'}
//            stt     = STT Booking for Client (/client/booking): STT langsung terbit.
//            pickup / dropoff = Create Shipment (/v2/client/shipment/create): Shipment ID dulu, STT terbit saat paket diterima.
//   pickup   {ids:[booking], start?, end?}   Request Pickup untuk shipment pickup (format waktu WIB dd/mm/yyyy HH:mm)
//   cancel   {id}                            batalkan shipment (sebelum diproses Lion)
//   label    {ids:[booking]}                 Print STT (PDF A6) → pdf_url sementara
//   track    {awbs:[]}                       sinkron Tracking API sekarang (status, retur/reroute, tarif final)
//   tariff   {destination, weight, length?, width?, height?, price?, origin?}  Cek Tarif Client
import { admin, lion, msg, TOK, hasToken, syncTrack } from '../_shared/lion.ts'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const AN = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const phone = (v: unknown) => { let s = String(v ?? '').replace(/[^\d]/g, ''); if (s.startsWith('62')) s = '0' + s.slice(2); if (s.startsWith('8')) s = '0' + s; return s }
const svcOf = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z]/g, '')
const SVC = /^(REGPACK|BOSSPACK|JAGOPACK|BIGPACK|OTOPACK|INTERPACK)$/
const wib = (d: Date) => { const x = new Date(d.getTime() + 7 * 3600e3), p = (n: number) => String(n).padStart(2, '0'); return `${p(x.getUTCDate())}/${p(x.getUTCMonth() + 1)}/${x.getUTCFullYear()} ${p(x.getUTCHours())}:${p(x.getUTCMinutes())}` }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'Metode tidak diizinkan' })
  if (!hasToken()) return json(503, { error: 'Token Lion Parcel belum diisi di Supabase Secrets (LION_TOKEN_BOOK / LION_TOKEN_TRACK / LION_TOKEN_TARIFF)' })
  const sb = admin()
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: u } = await sb.auth.getUser(token)
  if (!u?.user) return json(401, { error: 'Belum login' })
  const { data: me } = await sb.from('profiles').select('role, active').eq('id', u.user.id).maybeSingle()
  if (!me || me.role !== 'master' || !me.active) return json(403, { error: 'Khusus akun master' })
  let b: Record<string, any>
  try { b = await req.json() } catch { return json(400, { error: 'Format tidak valid' }) }
  const log = (kind: string, stt: string | null, payload: unknown, ok: boolean, note?: string) => sb.from('lion_api_log').insert({ kind, stt_no: stt, payload, applied: ok, note: note ?? null })
  const audit = (action: string, target: string, detail: unknown) => sb.from('audit_log').insert({ actor: u.user.id, action, target, detail })

  const { data: set } = await sb.from('app_settings').select('key, value').in('key', ['company_name', 'idx_sender_phone', 'idx_sender_address', 'idx_origin_city', 'idx_origin_area', 'lion_origin', 'lion_commodity', 'lion_sender_zip', 'lion_geoloc'])
  const S: Record<string, string> = Object.fromEntries((set ?? []).map((r) => [r.key, String(r.value ?? '')]))
  const origin = S.lion_origin || [S.idx_origin_area, S.idx_origin_city].filter(Boolean).map(AN).join(', ')

  if (b.action === 'send') {
    const mode = ['stt', 'pickup', 'dropoff'].includes(b.mode) ? b.mode : 'stt'
    const items: { id: string; dest: string }[] = Array.isArray(b.items) ? b.items.slice(0, 100) : []
    if (!items.length) return json(400, { error: 'Pilih booking dulu' })
    if (!origin) return json(400, { error: 'Asal Lion (Data asal pickup) belum diisi' })
    if (!S.lion_commodity) return json(400, { error: 'Kode komoditas Lion belum diisi di Data asal (pickup)' })
    if (mode === 'pickup' && !S.lion_geoloc) return json(400, { error: 'Titik lokasi pickup (lat,long) belum diisi di Data asal (pickup)' })
    const { data: bks } = await sb.from('bookings').select('*').in('id', items.map((x) => x.id))
    const res: Record<string, unknown>[] = []
    for (const it of items) {
      const bk = (bks ?? []).find((x) => x.id === it.id)
      if (!bk) { res.push({ id: it.id, ok: false, error: 'Booking tidak ditemukan' }); continue }
      if (bk.lion_state === 'terkirim' || bk.lion_state === 'pickup') { res.push({ id: it.id, ok: false, error: 'Sudah dikirim ke Lion' }); continue }
      const svc = svcOf(bk.service)
      if (!SVC.test(svc)) { res.push({ id: it.id, ok: false, error: `Layanan "${bk.service || ''}" bukan layanan Lion (REGPACK/BOSSPACK/JAGOPACK/BIGPACK/OTOPACK)` }); continue }
      if (!it.dest) { res.push({ id: it.id, ok: false, error: 'Kecamatan/kota tujuan kosong' }); continue }
      const ref = (bk.client_ref || 'BK-' + String(bk.id).slice(0, 8).toUpperCase()) + (bk.lion_state ? '-R' + Date.now().toString(36).slice(-4).toUpperCase() : '')
      const val = Math.round(Number(bk.goods_value) || 0), kg = Number(bk.weight_kg) || 0
      const dim = (v: unknown) => Math.max(1, Math.round(Number(v) || 10))
      const sender = String(bk.shipper_name || S.company_name || 'TANLOGS').slice(0, 100)
      let r, stt: string | null = null, sid: string | null = null
      if (mode === 'stt') {
        const body = { stt: {
          stt_no_ref_external: ref, stt_goods_estimate_price: val, stt_goods_status: 'ecommerce', stt_origin: origin, stt_destination: it.dest,
          stt_sender_name: sender, stt_sender_phone: phone(S.idx_sender_phone), stt_sender_address: S.idx_sender_address,
          stt_recipient_name: bk.receiver_name, stt_recipient_address: bk.address, stt_recipient_phone: phone(bk.phone),
          stt_insurance_type: val > 0 ? 'basic' : 'free', stt_product_type: svc, stt_commodity_code: S.lion_commodity,
          stt_is_cod: false, stt_is_dfod: false, stt_is_woodpacking: false, stt_cod_amount: 0,
          stt_pieces: [{ stt_piece_length: dim(bk.length_cm), stt_piece_width: dim(bk.width_cm), stt_piece_height: dim(bk.height_cm), stt_piece_gross_weight: kg }],
          products: [{ name: String(bk.contents || 'Paket').slice(0, 50), variant: '', qty: 1 }],
        } }
        r = await lion('/client/booking', { method: 'POST', token: TOK.book(), body })
        stt = r.j?.data?.stt?.[0]?.stt_no ?? null
      } else {
        const body = {
          shipment_type: mode === 'pickup' ? 'PICKUP' : 'DROPOFF', service_code: svc, order_id: ref,
          sender: { name: sender, phone: phone(S.idx_sender_phone), address: S.idx_sender_address, post_code: S.lion_sender_zip || '', origin, ...(mode === 'pickup' ? { geoloc: S.lion_geoloc } : {}) },
          receiver: { name: bk.receiver_name, phone: phone(bk.phone), address: bk.address, post_code: String(bk.zip_code || ''), destination: it.dest },
          detail: { use_insurance: val > 0, invoice_no: ref, commodity: S.lion_commodity, is_cod: false, is_dfod: false, cod_value: 0,
            items: [{ weight: Math.round(kg * 1000), name: String(bk.contents || 'Paket').slice(0, 50), price: val, length: dim(bk.length_cm), width: dim(bk.width_cm), height: dim(bk.height_cm), currency: 'IDR' }] },
          products: [{ name: String(bk.contents || 'Paket').slice(0, 50), variant: '', qty: 1 }],
        }
        r = await lion('/v2/client/shipment/create', { method: 'POST', token: TOK.book(), body })
        sid = r.j?.data?.shipment_id ?? null
      }
      const ok = r.ok && !!(stt || sid), err = ok ? null : msg(r.j)
      await log('order.' + mode, stt || sid, { ref, res: r.j }, ok, err ?? undefined)
      const patch: Record<string, unknown> = { lion_mode: mode, lion_state: ok ? (stt ? 'terkirim' : 'pickup') : 'gagal', lion_error: err, vendor: 'Lion Parcel' }
      if (ok) Object.assign(patch, { lion_sent_at: new Date().toISOString(), lion_shipment_id: sid, ...(stt ? { awb: stt, status: 'Diproses' } : {}) })
      await sb.from('bookings').update(patch).eq('id', bk.id)
      res.push({ id: bk.id, ok, stt, shipment_id: sid, error: err })
    }
    await audit('lion.order_' + mode, String(res.filter((x) => x.ok).length) + ' booking', { hasil: res })
    return json(200, { ok: true, results: res })
  }

  if (b.action === 'pickup') {
    const { data: bks } = await sb.from('bookings').select('id, lion_shipment_id, lion_mode').in('id', (b.ids ?? []).map(String))
    const ids = (bks ?? []).filter((x) => x.lion_shipment_id && x.lion_mode === 'pickup').map((x) => x.lion_shipment_id)
    if (!ids.length) return json(400, { error: 'Tidak ada shipment pickup terpilih' })
    const st = b.start ? new Date(b.start) : new Date(Date.now() + 30 * 60e3), en = b.end ? new Date(b.end) : new Date(st.getTime() + 3 * 3600e3)
    const r = await lion('/v2/client/shipment/request-pickup', { method: 'POST', token: TOK.book(), body: { shipment_ids: ids, pickup_start_date: wib(st), pickup_end_date: wib(en) } })
    await log('order.pickup', ids.join(','), r.j, r.ok)
    if (!r.ok) return json(400, { error: msg(r.j) })
    await audit('lion.pickup', ids.length + ' shipment', { ids, mulai: wib(st), selesai: wib(en) })
    return json(200, { ok: true, statuses: r.j?.data?.pickup_statuses ?? [] })
  }

  if (b.action === 'cancel') {
    const { data: bk } = await sb.from('bookings').select('*').eq('id', String(b.id ?? '')).maybeSingle()
    if (!bk?.lion_shipment_id) return json(400, { error: bk?.lion_mode === 'stt' ? 'STT Booking tidak bisa dibatalkan lewat API. Hubungi tim Lion.' : 'Booking ini belum punya Shipment ID Lion' })
    const r = await lion('/v2/client/shipment/cancel/' + encodeURIComponent(bk.lion_shipment_id), { method: 'POST', token: TOK.book() })
    await log('order.cancel', bk.lion_shipment_id, r.j, r.ok)
    if (!r.ok) return json(400, { error: msg(r.j) })
    await sb.from('bookings').update({ lion_state: 'dibatalkan', status: 'Menunggu', awb: null, lion_error: 'Shipment ' + bk.lion_shipment_id + ' dibatalkan' }).eq('id', bk.id)
    await audit('lion.cancel', bk.lion_shipment_id, { booking: bk.id })
    return json(200, { ok: true })
  }

  if (b.action === 'label') {
    const { data: bks } = await sb.from('bookings').select('id, awb').in('id', (b.ids ?? []).map(String)).not('awb', 'is', null)
    const stts = (bks ?? []).map((x) => x.awb).slice(0, 150)
    if (!stts.length) return json(400, { error: 'Belum ada STT untuk dicetak (shipment pickup/drop off mendapat STT setelah paket diterima Lion)' })
    const r = await lion('/v2/client/shipment/print-stt', { method: 'POST', token: TOK.book(), body: { stt_no: stts } })
    await log('label', stts.join(','), { summary: r.j?.summary, items: r.j?.items ?? r.j?.data?.items }, r.ok)
    const url = r.j?.pdf_url ?? r.j?.data?.pdf_url
    if (!r.ok || !url) return json(400, { error: msg(r.j) })
    return json(200, { ok: true, pdf_url: url, expires_at: r.j?.expires_at ?? r.j?.data?.expires_at, items: r.j?.items ?? r.j?.data?.items ?? [] })
  }

  if (b.action === 'track') {
    const awbs: string[] = (Array.isArray(b.awbs) ? b.awbs : []).map(String).slice(0, 50)
    const out = []
    for (const a of awbs) out.push({ awb: a, ...(await syncTrack(sb, a).catch((e) => ({ ok: false, why: String(e) }))) })
    return json(200, { ok: true, results: out })
  }

  if (b.action === 'tariff') {
    const q = { origin: b.origin || origin, destination: String(b.destination ?? ''), weight: Number(b.weight) || 0, commodity: b.commodity || S.lion_commodity || 'ABR036', length: b.length, width: b.width, height: b.height, price: b.price }
    if (!q.destination || !(q.weight > 0)) return json(400, { error: 'Isi tujuan dan berat' })
    const r = await lion('/v3/tariff', { token: TOK.tariff(), query: q as Record<string, string | number | undefined> })
    if (!r.ok) return json(400, { error: msg(r.j) })
    const d = r.j?.data ?? r.j
    return json(200, { ok: true, origin: d.origin, destination: d.destination, forward_area: d.forward_area, result: d.result ?? [] })
  }
  return json(400, { error: 'Aksi tidak dikenal' })
})
