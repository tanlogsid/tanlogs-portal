// Sinkron status ID Express lewat get-tracking untuk resi ID Express yang belum POD (cadangan bila webhook terlewat).
// Dipanggil terjadwal (GitHub Actions) dengan header Authorization: Bearer <IDX_SYNC_TOKEN> (secret Supabase + GitHub).
import { admin, idxGetTracking, mapName, applyEvent } from '../_shared/idx.ts'

Deno.serve(async (req) => {
  const tok = Deno.env.get('IDX_SYNC_TOKEN') ?? ''
  if (!tok || (req.headers.get('Authorization') ?? '') !== 'Bearer ' + tok) return new Response('forbidden', { status: 403 })
  const sb = admin()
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
