// Sinkron status ID Express lewat get-tracking untuk resi ID Express yang belum POD (cadangan bila webhook terlewat).
// Dipanggil terjadwal (GitHub Actions) dengan header Authorization: Bearer <IDX_SYNC_TOKEN> (secret Supabase + GitHub).
import { admin, idxGetTracking, mapName, applyEvent, idxCall, areaId, cityId, APP_ID, BASE, viaRelay, phone, expressType } from '../_shared/idx.ts'

Deno.serve(async (req) => {
  const tok = Deno.env.get('IDX_SYNC_TOKEN') ?? ''
  if (!tok || (req.headers.get('Authorization') ?? '') !== 'Bearer ' + tok) return new Response('forbidden', { status: 403 })
  const sb = admin()
  // Uji order (?mode=order-test): HANYA di server staging. Buat 1 order uji (drop off, asal = tujuan = Data asal),
  // cek tracking-nya, lalu batalkan. Tidak menulis ke resi/booking dashboard.
  if (new URL(req.url).searchParams.get('mode') === 'order-test') try {
    if (!/stg/.test(BASE)) return new Response(JSON.stringify({ error: 'Uji order hanya untuk server staging' }), { status: 400 })
    const { data: st } = await sb.from('app_settings').select('key, value').in('key', ['company_name', 'idx_sender_phone', 'idx_sender_address', 'idx_origin_province', 'idx_origin_city', 'idx_origin_area'])
    const S: Record<string, string> = Object.fromEntries((st ?? []).map((x) => [x.key, String(x.value ?? '')]))
    const org = areaId(S.idx_origin_province, S.idx_origin_city, S.idx_origin_area)
    if (!org || !S.idx_sender_phone || !S.idx_sender_address) return new Response(JSON.stringify({ error: 'Data asal (pickup) ID Express belum lengkap: provinsi/kota/kecamatan, telepon, alamat' }), { status: 400 })
    const orderNo = 'TES' + Date.now()
    const o = { orderNo, orderTime: Math.floor(Date.now() / 1000), expressType: expressType('Reguler'), itemName: 'Dokumen uji API', insured: '0', itemRemarks: 'UJI API TANLOGSID', itemQuantity: 1, itemCategory: '00', weight: '1.00',
      senderName: S.company_name || 'TANLOGSID', senderCellphone: phone(S.idx_sender_phone), senderProvinceId: org.p, senderCityId: org.c, senderDistrictId: org.d, senderAddress: S.idx_sender_address,
      recipientName: 'UJI API TANLOGSID', recipientCellphone: phone(S.idx_sender_phone), recipientProvinceId: org.p, recipientCityId: org.c, recipientDistrictId: org.d, recipientAddress: S.idx_sender_address,
      serviceType: '01', paymentType: '01' }
    const cr = await idxCall('/open/v1/waybill/create', [o])
    const row = Array.isArray(cr?.data) ? cr.data[0] : cr?.data
    const wb = row?.waybillNo || ''
    await sb.from('idx_api_log').insert({ kind: 'test.order', waybill_no: wb || null, payload: { orderNo, res: cr }, applied: false, note: 'uji staging' })
    const tr = wb ? await idxGetTracking([wb]).catch((e) => ({ code: -1, desc: String(e) })) : null
    const cn = wb ? await idxCall('/open/v1/waybill/cancel', { waybillNo: wb }).catch((e) => ({ code: -1, desc: String(e) })) : null
    return new Response(JSON.stringify({ mode: 'order-test', base: BASE, buat: { code: cr?.code, desc: cr?.desc, orderNo, waybillNo: wb, data: row }, tracking: { code: tr?.code, desc: tr?.desc, cara: tr?.cara }, batal: { code: cn?.code, desc: cn?.desc } }, null, 1), { headers: { 'Content-Type': 'application/json' } })
  } catch (e) { return new Response(JSON.stringify({ mode: 'order-test', error: String((e as Error)?.message ?? e) }), { status: 500 }) }
  // Mode uji hanya-baca (?mode=test[&awb=A,B]): cek kunci (tracking + tarif standar), tanpa menulis ke resi. Tidak menampilkan kunci.
  const url = new URL(req.url)
  if (url.searchParams.get('mode') === 'test') try {
    let awbs = (url.searchParams.get('awb') ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 5)
    if (!awbs.length) { const { data } = await sb.from('shipments').select('awb').eq('vendor', 'ID Express').order('ship_date', { ascending: false }).limit(2); awbs = (data ?? []).map((x) => x.awb) }
    const tr = awbs.length ? await idxGetTracking(awbs).catch((e) => ({ code: -1, desc: (e as Error)?.name ?? 'error' })) : null
    const items = Array.isArray(tr?.data) ? tr.data : tr?.data ? [tr.data] : []
    const { data: st } = await sb.from('app_settings').select('key, value').in('key', ['idx_origin_province', 'idx_origin_city', 'idx_origin_area'])
    const S = Object.fromEntries((st ?? []).map((x) => [x.key, x.value]))
    const oc = cityId(S.idx_origin_province ?? '', S.idx_origin_city ?? ''), od = areaId(S.idx_origin_province ?? '', S.idx_origin_city ?? '', S.idx_origin_area ?? '')
    const ip = await fetch('https://api.ipify.org').then((r) => r.text()).catch(() => '?')
    const fee = oc && od ? await idxCall('/open/v2/waybill/get-standard-fee', { senderCityId: oc, recipientDistrictId: od.d, weight: 1 }).catch((e) => ({ code: -1, desc: (e as Error)?.name })) : { code: null, desc: 'Data asal (pickup) ID Express belum diisi di admin' }
    return new Response(JSON.stringify({ mode: 'test', base: BASE, lewat_vps: viaRelay, ip_keluar: viaRelay ? 'IP VPS perantara' : ip, app_id_set: !!APP_ID, security_key_set: !!Deno.env.get('IDX_SECURITY_KEY'),
      tracking: { code: tr?.code, desc: tr?.desc, cara: tr?.cara, coba: tr?.coba, waktu_utc: tr?.waktu_utc, resi: awbs, ditemukan: items.map((it: any) => ({ awb: it.basicInfo?.waybillNo ?? it.waybillNo, riwayat: (it.historys ?? it.history ?? []).length, terakhir: (it.historys ?? it.history ?? []).slice(-1)[0]?.operationType ?? null })) },
      tarif: { code: fee?.code, desc: fee?.desc, rute: `${S.idx_origin_city ?? '?'} → ${S.idx_origin_area ?? '?'} 1 kg`, hasil: (Array.isArray(fee?.data) ? fee.data : fee?.data ? [fee.data] : []).map((x: any) => ({ layanan: x.expressType ?? x.serviceType, publish: x.publishRate, akun: x.clientRate, sla: `${x.minSla ?? '?'}-${x.maxSla ?? '?'}` })) } }, null, 1), { headers: { 'Content-Type': 'application/json' } })
  } catch (e) { return new Response(JSON.stringify({ mode: 'test', error: (e as Error)?.name ?? 'error' }), { status: 500 }) }
  const since = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10)
  const { data: open } = await sb.from('shipments').select('awb').eq('vendor', 'ID Express').lt('status', 5).gte('ship_date', since).limit(500)
  let n = 0, upd = 0
  for (let i = 0; i < (open ?? []).length; i += 20) {
    const part = open!.slice(i, i + 20).map((x) => x.awb)
    const j = await idxGetTracking(part).catch((e) => ({ code: -1, desc: String(e) }))
    await sb.from('idx_api_log').insert({ kind: 'sync', waybill_no: part.join(','), payload: j, applied: j?.code === 0 })
    const items = Array.isArray(j?.data) ? j.data : j?.data ? [j.data] : []
    for (const it of items) {
      const h = (it.historys ?? it.history ?? []).slice().sort((a: any, b: any) => a.operationTime - b.operationTime)
      for (const ev of h) {
        const code = mapName(ev.operationType); if (!code) continue
        const r = await applyEvent(sb, { waybill: ev.waybillNo ?? it.basicInfo?.waybillNo, code, time: ev.operationTime, desc: ev.description, signer: ev.signer, proof: ev.proofOfStatus, branch: ev.currentBranch })
        if (r.patch) upd++
      }
      n++
    }
  }
  return new Response(JSON.stringify({ ok: true, resi: n, update: upd }), { headers: { 'Content-Type': 'application/json' } })
})
