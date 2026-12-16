// Webhook 4.1 ID Express: Push Tracking Status. Deploy dengan "Verify JWT" MATI (ID Express tidak mengirim token Supabase).
// Keamanan: clientCode wajib sama dengan IDX_APP_ID, dan resi wajib sudah ada di dashboard. Semua payload dicatat di idx_api_log.
import { admin, APP_ID, applyEvent } from '../_shared/idx.ts'

const res = (status: number, message: string) => new Response(JSON.stringify({ status, message }), { status: 200, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return res(400, 'Invalid data sent')
  let b: Record<string, any>
  try { const t = await req.text(); b = t.trim().startsWith('{') || t.trim().startsWith('[') ? JSON.parse(t) : Object.fromEntries(new URLSearchParams(t)) } catch { return res(400, 'Invalid data sent') }
  const list = Array.isArray(b) ? b : [b]
  const sb = admin()
  for (const x of list) {
    const ok = APP_ID && String(x.clientCode ?? '') === APP_ID && x.waybillNo
    let r: any = { ok: false, why: 'clientCode/waybillNo tidak valid' }
    if (ok) r = await applyEvent(sb, { waybill: String(x.waybillNo), code: String(x.operationType ?? ''), time: Number(x.lastOperationTime) || Math.floor(Date.now() / 1000), desc: x.problemDescription, signer: x.signer, proof: x.proofOfStatus, branch: x.currentBranch })
    await sb.from('idx_api_log').insert({ kind: 'status', waybill_no: x.waybillNo ?? null, payload: x, applied: !!r.patch, note: r.why })
    if (!ok) return res(400, 'Invalid data sent')
  }
  return res(200, 'Success')
})
