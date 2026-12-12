// Edge Function order ID Express (Tahap 2 + 3), KHUSUS akun master. Dipanggil dari admin (Booking Masuk / Cek Ongkir)
// dengan token login master. Kunci ID Express hanya di Supabase Secrets, tidak pernah ke browser.
// action:
//   create        {items:[{id, p, c, d}], serviceType:'00'|'01', pickupStart?: unix}  kirim booking → order ID Express
//   update        {id, p, c, d}                      kirim ulang data booking (sebelum pickup)
//   cancel        {id}                               batalkan resi (sebelum pickup)
//   book          {total, days}                      ambil nomor resi cadangan
//   rebook        {waybills:[], days}                perpanjang masa berlaku nomor cadangan
//   nearest       {latitude, longitude}              cabang ID Express terdekat
//   fee           {p, c, d, weight, expressType?}    tarif publish/klien + SLA dari ID Express (pembanding Cek Ongkir)
import { admin, APP_ID, idxCall, areaId, cityId, phone, expressType, errText } from '../_shared/idx.ts'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const now = () => Math.floor(Date.now() / 1000)
const kg = (v: unknown) => (Math.round(Number(v || 0) * 100) / 100).toFixed(2)
const int = (v: unknown) => (v == null || v === '' ? undefined : Math.max(1, Math.round(Number(v))))

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'Metode tidak diizinkan' })
  if (!APP_ID) return json(503, { error: 'Kunci ID Express belum diisi di Supabase Secrets (IDX_APP_ID, IDX_SECURITY_KEY)' })
  const sb = admin()
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: u } = await sb.auth.getUser(token)
  if (!u?.user) return json(401, { error: 'Belum login' })
  const { data: me } = await sb.from('profiles').select('role, active').eq('id', u.user.id).maybeSingle()
  if (!me || me.role !== 'master' || !me.active) return json(403, { error: 'Khusus akun master' })

  let b: Record<string, any>
  try { b = await req.json() } catch { return json(400, { error: 'Format tidak valid' }) }
  const log = (kind: string, waybill: string | null, payload: unknown, ok: boolean, note?: string) =>
    sb.from('idx_api_log').insert({ kind, waybill_no: waybill, payload, applied: ok, note: note ?? null })
  const audit = (action: string, target: string, detail: unknown) => sb.from('audit_log').insert({ actor: u.user.id, action, target, detail })

  // Data asal (pickup) dari app_settings, sama dengan file Upload ID Express.
  const { data: set } = await sb.from('app_settings').select('key, value').in('key', ['company_name', 'idx_sender_phone', 'idx_sender_address', 'idx_origin_province', 'idx_origin_city', 'idx_origin_area'])
  const S: Record<string, string> = Object.fromEntries((set ?? []).map((r) => [r.key, String(r.value ?? '')]))
  const org = areaId(S.idx_origin_province, S.idx_origin_city, S.idx_origin_area)

  // Susun satu order dari booking + area tujuan (nama dari admin, dicocokkan ke ID di sini).
  const order = (bk: Record<string, any>, dst: { p: string; c: string; d: string }, orderNo: string, svcType: string, pick?: number) => {
    const to = areaId(dst.p, dst.c, dst.d)
    if (!org) throw new Error('Data asal (pickup) belum lengkap / tidak cocok daftar ID Express')
    if (!to) throw new Error(`Area tujuan tidak ada di daftar ID Express: ${dst.p} / ${dst.c} / ${dst.d}`)
    const insured = Number(bk.goods_value) > 0
    const o: Record<string, unknown> = {
      orderNo, orderTime: now(), expressType: expressType(bk.service),
      itemName: String(bk.contents || 'Paket').slice(0, 1024), insured: insured ? '1' : '0',
      itemRemarks: [bk.client_ref, 'BK-' + String(bk.id).slice(0, 8).toUpperCase()].filter(Boolean).join(' / '),
      itemQuantity: 1, itemCategory: '00', weight: kg(bk.weight_kg),
      length: int(bk.length_cm), width: int(bk.width_cm), height: int(bk.height_cm),
      itemValue: insured ? String(Math.round(Number(bk.goods_value))) : undefined,
      senderName: String(bk.shipper_name || S.company_name || 'TANLOGS').slice(0, 128), senderCellphone: phone(S.idx_sender_phone),
      senderProvinceId: org.p, senderCityId: org.c, senderDistrictId: org.d, senderAddress: S.idx_sender_address,
      recipientName: String(bk.receiver_name).slice(0, 128), recipientCellphone: phone(bk.phone),
      recipientProvinceId: to.p, recipientCityId: to.c, recipientDistrictId: to.d,
      recipientAddress: String(bk.address).slice(0, 512), recipientZipCode: bk.zip_code ? String(bk.zip_code).slice(0, 5) : undefined,
      serviceType: svcType, paymentType: '01',
    }
    if (svcType === '00') { const st = Math.max(pick ?? 0, now() + 95 * 60); o.pickupStartTime = st; o.pickupEndTime = st + 4 * 3600 + 300 }
    return o
  }

  if (b.action === 'create') {
    const items: { id: string; p: string; c: string; d: string }[] = Array.isArray(b.items) ? b.items.slice(0, 100) : []
    if (!items.length) return json(400, { error: 'Pilih booking dulu' })
    const svcType = b.serviceType === '01' ? '01' : '00'
    const { data: bks } = await sb.from('bookings').select('*').in('id', items.map((x) => x.id))
    const byId = new Map((bks ?? []).map((x) => [x.id, x]))
    // Nomor cadangan yang masih berlaku dipakai lebih dulu (jika ada).
    const { data: pool } = await sb.from('idx_waybill_pool').select('waybill_no').is('used_at', null).gt('expire_at', new Date(Date.now() + 3600e3).toISOString()).order('created_at').limit(items.length)
    const free = (pool ?? []).map((x) => x.waybill_no)
    const res: Record<string, unknown>[] = [], orders: Record<string, unknown>[] = [], map: Record<string, string> = {}
    for (const it of items) {
      const bk = byId.get(it.id)
      if (!bk) { res.push({ id: it.id, ok: false, error: 'Booking tidak ditemukan' }); continue }
      if (bk.idx_state === 'terkirim') { res.push({ id: it.id, ok: false, error: 'Sudah dikirim ke ID Express (' + (bk.awb || '') + ')' }); continue }
      // Kirim ulang setelah batal/gagal memakai nomor order baru (…R1, R2, …).
      const prev = String(bk.idx_order_no || ''), pr = prev.match(/R(\d+)$/), n = !prev ? 0 : pr ? Number(pr[1]) + 1 : 1
      const orderNo = 'TAN' + String(bk.id).replace(/-/g, '').slice(0, 20).toUpperCase() + (n ? 'R' + n : '')
      try {
        const o = order(bk, it, orderNo, svcType, Number(b.pickupStart) || undefined)
        const wb = free.shift(); if (wb) o.waybillNo = wb
        orders.push(o); map[orderNo] = bk.id
      } catch (e) { res.push({ id: it.id, ok: false, error: (e as Error).message }) }
    }
    if (orders.length) {
      const j = await idxCall('/open/v1/waybill/create', orders)
      await log('order.create', null, { req: orders.map((o) => ({ orderNo: o.orderNo, waybillNo: o.waybillNo })), res: j }, j?.code === 0)
      const rows: Record<string, any>[] = Array.isArray(j?.data) ? j.data : []
      for (const o of orders) {
        const id = map[o.orderNo as string], r = rows.find((x) => x.orderNo === o.orderNo)
        const ok = !!r?.waybillNo && (r.code == null || Number(r.code) === 0)
        const err = ok ? null : errText(r?.code ?? j?.code, r?.msg ?? j?.desc)
        const patch: Record<string, unknown> = { idx_order_no: o.orderNo, idx_express_type: o.expressType, idx_service_type: svcType, idx_state: ok ? 'terkirim' : 'gagal', idx_error: err }
        if (ok) Object.assign(patch, { awb: r!.waybillNo, idx_sorting_code: r!.sortingCode ?? null, idx_min_sla: r!.minSla ?? null, idx_max_sla: r!.maxSla ?? null, idx_sent_at: new Date().toISOString(), status: 'Diproses', vendor: 'ID Express' })
        await sb.from('bookings').update(patch).eq('id', id)
        if (ok && o.waybillNo) await sb.from('idx_waybill_pool').update({ booking_id: id, used_at: new Date().toISOString() }).eq('waybill_no', o.waybillNo)
        res.push({ id, ok, awb: r?.waybillNo, sortingCode: r?.sortingCode, minSla: r?.minSla, maxSla: r?.maxSla, error: err })
      }
    }
    await audit('idx.order_create', String(res.filter((r) => r.ok).length) + ' resi', { hasil: res.map((r) => ({ id: r.id, ok: r.ok, awb: r.awb, error: r.error })) })
    return json(200, { ok: true, results: res })
  }

  if (b.action === 'update' || b.action === 'cancel') {
    const { data: bk } = await sb.from('bookings').select('*').eq('id', String(b.id ?? '')).maybeSingle()
    if (!bk || !bk.awb || bk.idx_state !== 'terkirim') return json(400, { error: 'Booking ini belum punya resi ID Express aktif' })
    if (b.action === 'cancel') {
      const j = await idxCall('/open/v1/waybill/cancel', { waybillNo: bk.awb })
      const ok = j?.code === 0
      await log('order.cancel', bk.awb, j, ok)
      if (!ok) return json(400, { error: errText(j?.code, j?.desc) })
      await sb.from('bookings').update({ idx_state: 'dibatalkan', status: 'Menunggu', awb: null, idx_error: 'Resi ' + bk.awb + ' dibatalkan' }).eq('id', bk.id)
      await audit('idx.order_cancel', bk.awb, { booking: bk.id })
      return json(200, { ok: true })
    }
    let o: Record<string, unknown>
    try { o = order(bk, b as any, bk.idx_order_no, bk.idx_service_type || '00') } catch (e) { return json(400, { error: (e as Error).message }) }
    o.waybillNo = bk.awb
    const j = await idxCall('/open/v1/waybill/update', o)
    const ok = j?.code === 0
    await log('order.update', bk.awb, j, ok)
    if (!ok) return json(400, { error: errText(j?.code, j?.desc) })
    await audit('idx.order_update', bk.awb, { booking: bk.id })
    return json(200, { ok: true })
  }

  if (b.action === 'book' || b.action === 'rebook') {
    const exp = now() + Math.min(Math.max(Number(b.days) || 30, 1), 365) * 86400
    if (b.action === 'book') {
      const total = Math.min(Math.max(Math.round(Number(b.total) || 0), 1), 10000)
      const j = await idxCall('/open/v1/book', { total, expireTime: exp })
      const list: string[] = (Array.isArray(j?.data) ? j.data : []).map((x: any) => (typeof x === 'string' ? x : x?.waybillNo)).filter(Boolean)
      await log('book', null, { total, n: list.length, code: j?.code, desc: j?.desc }, j?.code === 0)
      if (j?.code !== 0) return json(400, { error: errText(j?.code, j?.desc) })
      if (list.length) await sb.from('idx_waybill_pool').upsert(list.map((w) => ({ waybill_no: w, expire_at: new Date(exp * 1000).toISOString() })))
      await audit('idx.book', String(list.length) + ' nomor', { berlaku_sampai: new Date(exp * 1000).toISOString() })
      return json(200, { ok: true, count: list.length })
    }
    const wbs: string[] = (Array.isArray(b.waybills) ? b.waybills : []).map(String).slice(0, 10000)
    if (!wbs.length) return json(400, { error: 'Tidak ada nomor untuk diperpanjang' })
    const j = await idxCall('/open/v1/rebook', { waybillNo: wbs, expireTime: exp }, 'PUT')
    await log('rebook', null, { n: wbs.length, code: j?.code, desc: j?.desc }, j?.code === 0)
    if (j?.code !== 0) return json(400, { error: errText(j?.code, j?.desc) })
    await sb.from('idx_waybill_pool').update({ expire_at: new Date(exp * 1000).toISOString() }).in('waybill_no', wbs)
    return json(200, { ok: true, count: wbs.length })
  }

  if (b.action === 'nearest') {
    const j = await idxCall('/open/v1/waybill/get-nearest-branch', { latitude: String(b.latitude ?? ''), longitude: String(b.longitude ?? '') })
    if (j?.code !== 0) return json(400, { error: errText(j?.code, j?.desc) })
    return json(200, { ok: true, branches: j.data ?? [] })
  }

  if (b.action === 'fee') {
    const ocid = org?.c ?? cityId(S.idx_origin_province, S.idx_origin_city)
    const to = areaId(b.p, b.c, b.d)
    if (!ocid) return json(400, { error: 'Data asal (pickup) belum lengkap' })
    if (!to) return json(400, { error: 'Kecamatan tujuan tidak ada di daftar ID Express' })
    const q: Record<string, unknown> = { senderCityId: ocid, recipientDistrictId: to.d, weight: kg(b.weight) }
    if (b.expressType) q.expressType = String(b.expressType)
    const j = await idxCall('/open/v2/waybill/get-standard-fee', q)
    if (j?.code !== 0) return json(400, { error: errText(j?.code, j?.desc) })
    return json(200, { ok: true, rates: Array.isArray(j.data) ? j.data : j.data ? [j.data] : [] })
  }

  return json(400, { error: 'Aksi tidak dikenal' })
})
