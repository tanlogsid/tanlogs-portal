// Sinkron status ID Express lewat get-tracking untuk resi ID Express yang belum POD (cadangan bila webhook terlewat).
// Dipanggil terjadwal (GitHub Actions) dengan header Authorization: Bearer <IDX_SYNC_TOKEN> (secret Supabase + GitHub).
import { admin, idxGetTracking, mapName, applyEvent, idxCall, areaId, cityId, APP_ID, BASE, viaRelay } from '../_shared/idx.ts'

Deno.serve(async (req) => {
  const tok = Deno.env.get('IDX_SYNC_TOKEN') ?? ''
  if (!tok || (req.headers.get('Authorization') ?? '') !== 'Bearer ' + tok) return new Response('forbidden', { status: 403 })
  const sb = admin()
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
      tracking: { code: tr?.code, desc: tr?.desc, cf_ray: tr?.cf_ray, cf_mitigated: tr?.cf_mitigated, waktu_utc: tr?.waktu_utc, resi: awbs, ditemukan: items.map((it: any) => ({ awb: it.basicInfo?.waybillNo ?? it.waybillNo, riwayat: (it.historys ?? it.history ?? []).length, terakhir: (it.historys ?? it.history ?? []).slice(-1)[0]?.operationType ?? null })) },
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
