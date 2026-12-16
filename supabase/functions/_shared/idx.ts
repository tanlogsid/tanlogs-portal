// Bantuan bersama untuk API ID Express (Open API v2.5.0).
// Kunci HANYA dari Supabase Secrets: IDX_APP_ID, IDX_SECURITY_KEY, IDX_BASE_URL (sandbox: https://api-stg.idexpress.tech).
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { crypto } from 'jsr:@std/crypto@1'
import { encodeHex } from 'jsr:@std/encoding@1/hex'

export const APP_ID = Deno.env.get('IDX_APP_ID') ?? ''
const SEC = Deno.env.get('IDX_SECURITY_KEY') ?? ''
export const BASE = (Deno.env.get('IDX_BASE_URL') ?? 'https://api-stg.idexpress.tech').replace(/\/$/, '')
// ID Express hanya mengizinkan 1 IP: panggilan lewat perantara VPS (IP tetap) bila IDX_RELAY_TOKEN diisi.
const RELAY = (Deno.env.get('IDX_RELAY_TOKEN') ?? '').trim()
const RH: Record<string, string> = RELAY ? { 'X-Relay-Token': RELAY } : {}
export const viaRelay = !!RELAY

export const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })

// sign = md5(data + appId + securityKey), data = string JSON persis yang dikirim.
export async function sign(data: string): Promise<string> {
  const buf = await crypto.subtle.digest('MD5', new TextEncoder().encode(data + APP_ID + SEC))
  return encodeHex(new Uint8Array(buf))
}

export async function idxGetTracking(nos: string[]) {
  const data = JSON.stringify(nos)
  const u = new URL(BASE + '/open/v1/waybill/get-tracking')
  u.searchParams.set('data', data); u.searchParams.set('appId', APP_ID); u.searchParams.set('sign', await sign(data))
  const r = await fetch(u, { method: 'GET', headers: RH })
  const t = await r.text()
  try { return JSON.parse(t) } catch { /* lanjut ke cadangan */ }
  // Cadangan: sebagian server ID Express hanya menerima form (seperti koleksi Postman resmi).
  const body = new URLSearchParams({ data, appId: APP_ID, sign: await sign(data) })
  const r2 = await fetch(BASE + '/open/v1/waybill/get-tracking', { method: 'POST', headers: { ...RH, 'Content-Type': 'application/x-www-form-urlencoded' }, body })
  const t2 = await r2.text()
  try { return JSON.parse(t2) } catch {
    const title = (t2.match(/<title>([^<]*)<\/title>/i) || t.match(/<title>([^<]*)<\/title>/i) || [])[1] || ''
    const cf = /cloudflare/i.test(t + t2) ? ' (diblokir Cloudflare/firewall ID Express)' : ''
    // Data diagnosis untuk tim IT ID Express (tidak memuat kunci): Ray ID Cloudflare dan jenis penolakan.
    const ray = [r.headers.get('cf-ray'), r2.headers.get('cf-ray')].filter(Boolean).join(', ') || (t2.match(/Ray ID:\s*(?:<[^>]*>)*\s*([0-9a-f]+)/i) || [])[1] || ''
    const mit = r2.headers.get('cf-mitigated') || r.headers.get('cf-mitigated') || ''
    return { code: -1, desc: `HTTP ${r.status}/${r2.status}: ${title.trim() || t2.slice(0, 120).replace(/\s+/g, ' ')}${cf}`, cf_ray: ray, cf_mitigated: mit, waktu_utc: new Date().toISOString() }
  }
}

// Kode operasi webhook 4.1 → status dashboard (0 Pickup … 5 POD) + kendala.
// 00 Pick up, 04 Sending, 05 Arrival, 09 Delivery, 10 POD, 16 Return POD, 18 Problem, 20 Confirm Return Bill, 22 Pickup failure, 28 Drop off store, 54 Auto cancel.
export function mapOp(code: string, desc = ''): { st: number | null; issue?: string | null } | null {
  switch (String(code).padStart(2, '0')) {
    case '00': case '28': return { st: 0 }
    case '04': return { st: 2 }
    case '05': return { st: 3 }
    case '09': return { st: 4 }
    case '10': return { st: 5, issue: null }
    case '16': case '20': return { st: 4, issue: 'Paket dikembalikan' }
    case '18': return { st: null, issue: desc ? 'Kendala ID Express: ' + desc : 'Kendala ID Express (problem on shipment)' }
    case '22': return { st: null, issue: 'Pickup gagal' }
    case '54': return { st: null, issue: 'Dibatalkan otomatis' }
  }
  return null
}
// Riwayat get-tracking memakai nama operasi (bukan kode).
export function mapName(name: string): string | null {
  const t = String(name).toLowerCase()
  if (/^pod|pod scan|pod entry/.test(t) && !/return/.test(t)) return '10'
  if (/return pod/.test(t)) return '16'
  if (/confirm return|create return|return confirm/.test(t)) return '20'
  if (/problem/.test(t)) return '18'
  if (/pickup failure/.test(t)) return '22'
  if (/cancel/.test(t)) return '54'
  if (/delivery/.test(t)) return '09'
  if (/arrival|unloading/.test(t)) return '05'
  if (/sending|loading/.test(t)) return '04'
  if (/pick ?up|dropped off/.test(t)) return '00'
  return null
}

// Terapkan satu kejadian ke resi: status tidak pernah mundur (kecuali retur/kendala), POD mengisi tanggal diterima, penerima, foto.
export async function applyEvent(sb: ReturnType<typeof admin>, ev: { waybill: string; code: string; time: number; desc?: string; signer?: string; proof?: string; branch?: string }) {
  const m = mapOp(ev.code, ev.desc); if (!m) return { ok: false, why: 'kode tidak dipetakan' }
  const { data: s } = await sb.from('shipments').select('awb,status,issue,delivered_at,receiver,pod').eq('awb', ev.waybill).maybeSingle()
  if (!s) return { ok: false, why: 'resi belum ada di dashboard' }
  const at = new Date((String(ev.time).length <= 10 ? ev.time * 1000 : ev.time)).toISOString()
  const patch: Record<string, unknown> = {}
  if (m.st != null && (m.st > s.status || m.issue)) patch.status = m.st
  if (m.issue !== undefined && m.issue !== s.issue) patch.issue = m.issue
  if (m.st === 5) {
    if (!s.delivered_at) patch.delivered_at = at
    if (ev.signer && !s.receiver) patch.receiver = ev.signer
    if (ev.proof && /^https:\/\//.test(ev.proof) && !s.pod) patch.pod = ev.proof
  }
  if (!Object.keys(patch).length) return { ok: true, why: 'tidak ada perubahan' }
  patch.updated_at = new Date().toISOString()
  const u = await sb.from('shipments').update(patch).eq('awb', ev.waybill); if (u.error) return { ok: false, why: u.error.message }
  if (patch.status != null) await sb.from('shipment_events').insert({ awb: ev.waybill, at, status: patch.status as number, location: ev.branch ?? null, note: 'ID Express API ' + ev.code + (ev.desc ? ': ' + ev.desc : '') })
  return { ok: true, why: 'diperbarui', patch }
}

// ---------- Tahap 2/3: order, batal, ubah, nomor cadangan, cabang terdekat, tarif ----------
// Kirim form x-www-form-urlencoded {data, appId, sign} ke endpoint ID Express.
export async function idxCall(path: string, payload: unknown, method: 'POST' | 'PUT' = 'POST') {
  const data = JSON.stringify(payload)
  const body = new URLSearchParams({ data, appId: APP_ID, sign: await sign(data) })
  const r = await fetch(BASE + path, { method, headers: { ...RH, 'Content-Type': 'application/x-www-form-urlencoded' }, body })
  const t = await r.text()
  try { return JSON.parse(t) } catch { return { code: -1, desc: 'HTTP ' + r.status + ': ' + t.slice(0, 300) } }
}

// Nama Province/City/District (daftar area ID Express) → ID angka.
import AREA from './idx-area-ids.json' with { type: 'json' }
const AN = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
type Tree = Record<string, [number, Record<string, [number, Record<string, number>]>]>
let IDX_N: Map<string, { p: number; c: number; d: number }> | null = null
let CITY_N: Map<string, number> | null = null
function index() {
  if (IDX_N) return
  IDX_N = new Map(); CITY_N = new Map()
  for (const [pn, [pid, cs]] of Object.entries(AREA as unknown as Tree)) for (const [cn, [cid, ds]] of Object.entries(cs)) {
    CITY_N.set(AN(pn) + '|' + AN(cn), cid)
    for (const [dn, did] of Object.entries(ds)) IDX_N.set(AN(pn) + '|' + AN(cn) + '|' + AN(dn), { p: pid, c: cid, d: did })
  }
}
export function areaId(p: string, c: string, d: string) { index(); return IDX_N!.get(AN(p) + '|' + AN(c) + '|' + AN(d)) ?? null }
export function cityId(p: string, c: string) { index(); return CITY_N!.get(AN(p) + '|' + AN(c)) ?? null }

// No HP wajib diawali 0 atau 62, maks 16 karakter.
export function phone(v: unknown) {
  let s = String(v ?? '').replace(/[^\d]/g, '')
  if (s.startsWith('8')) s = '0' + s
  return s.slice(0, 16)
}
// Layanan booking → expressType ID Express.
export function expressType(svc: unknown) {
  const t = String(svc ?? '').toUpperCase()
  if (/TRUCK|CARGO|KARGO/.test(t)) return '06'
  if (/LITE/.test(t)) return '03'
  return '00'
}
export const IDX_ERR: Record<string, string> = {
  '100001': 'Resi sudah di-pickup, tidak bisa diubah/dibatalkan', '1100': 'Resi sudah di-pickup, tidak bisa diubah/dibatalkan',
  '100002': 'Resi tidak ditemukan', '100003': 'Tarif standar tidak ditemukan untuk rute ini', '100005': 'Provinsi/kota/kecamatan tidak valid',
  '100006': 'Resi tidak ada', '100007': 'Resi sudah ada', '100011': 'Jam pickup wajib diisi', '100012': 'Jam selesai pickup minimal 4 jam setelah jam mulai',
  '100013': 'Jam mulai pickup minimal 1,5 jam setelah waktu order', '100019': 'Berat harus lebih dari 0', '100020': 'Provinsi, kota, dan kecamatan tujuan tidak cocok',
  '-100001': 'Tanda tangan (sign) salah: cek IDX_APP_ID / IDX_SECURITY_KEY', '-100003': 'Barang diasuransikan, nilai barang wajib diisi', '-100004': 'Parameter tidak valid',
}
export const errText = (code: unknown, desc: unknown) => (IDX_ERR[String(code)] ?? '') + (desc ? (IDX_ERR[String(code)] ? ' (' + desc + ')' : String(desc)) : '') || 'Kode ' + code
