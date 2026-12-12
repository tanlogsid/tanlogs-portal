// Webhook 4.2 ID Express: Push Weight & Shipping Fee. Deploy dengan "Verify JWT" MATI.
// Disimpan di idx_fee (khusus master) untuk dicek; harga klien TIDAK diubah otomatis (aturan harga tetap dari Master Klien).
import { admin, APP_ID } from '../_shared/idx.ts'

const res = (status: number, message: string) => new Response(JSON.stringify({ status, message }), { status: 200, headers: { 'Content-Type': 'application/json' } })
const int = (v: unknown) => { const n = Math.round(Number(String(v ?? '').replace(/[^0-9.-]/g, ''))); return Number.isFinite(n) ? n : null }

Deno.serve(async (req) => {
  if (req.method !== 'POST') return res(400, 'Invalid data sent')
  let x: Record<string, any>
  try { const t = await req.text(); x = t.trim().startsWith('{') ? JSON.parse(t) : Object.fromEntries(new URLSearchParams(t)) } catch { return res(400, 'Invalid data sent') }
  const sb = admin()
  const ok = APP_ID && String(x.clientCode ?? '') === APP_ID && x.waybillNo
  await sb.from('idx_api_log').insert({ kind: 'fee', waybill_no: x.waybillNo ?? null, payload: x, applied: !!ok, note: ok ? 'disimpan' : 'clientCode/waybillNo tidak valid' })
  if (!ok) return res(400, 'Invalid data sent')
  const r = await sb.from('idx_fee').upsert({ waybill_no: String(x.waybillNo), express_type: x.expressType ?? null, actual_weight_g: int(x.actualWeight), volumetric_weight_g: int(x.volumetricWeight), calculated_weight_g: int(x.calculatedWeight), city_name: x.cityName ?? null, actual_city_name: x.actualCityName ?? null, actual_district: x.actualDistrictName ?? null, total_shipping_fee: int(x.totalShippingFee), received_at: new Date().toISOString() })
  return r.error ? res(400, 'Invalid data sent') : res(200, 'Success')
})
