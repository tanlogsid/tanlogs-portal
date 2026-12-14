// Bantuan bersama API Lion Parcel. Token HANYA dari Supabase Secrets:
//   LION_BASE_URL   produksi https://api-middleware.lionparcel.com (sandbox https://api-stg-middleware.thelionparcel.com)
//   LION_TOKEN_B2B, LION_TOKEN_B2C   token production existing dari Lion, dipakai terpisah sesuai akunnya
//   LION_WEBHOOK_TOKEN   token buatan kita sendiri; Lion menyertakannya di header Authorization setiap webhook
import { createClient } from 'jsr:@supabase/supabase-js@2'

export const BASE = (Deno.env.get('LION_BASE_URL') ?? 'https://api-middleware.lionparcel.com').replace(/\/$/, '')
export type Acct = 'b2b' | 'b2c'
export const ACCTS: Acct[] = ['b2b', 'b2c']
export const acctOf = (v: unknown): Acct => (String(v ?? '').toLowerCase() === 'b2c' ? 'b2c' : 'b2b')
// Token ditempel apa adanya bisa membawa awalan "Bearer" atau spasi/baris baru: dibersihkan di sini.
export const tok = (a: Acct) => String(Deno.env.get(a === 'b2c' ? 'LION_TOKEN_B2C' : 'LION_TOKEN_B2B') ?? '').trim().replace(/^Bearer\s+/i, '').trim()
// Token valid hanya satu baris tanpa spasi; selain itu dianggap salah isi (tanpa menampilkan isinya).
export const tokBad = (a: Acct) => { const t = tok(a); return !!t && /\s/.test(t) }
export const hasToken = () => !!(tok('b2b') || tok('b2c'))

export const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })

export async function lion(path: string, opt: { method?: string; token: string; body?: unknown; query?: Record<string, string | number | undefined> }) {
  const u = new URL(BASE + path)
  for (const [k, v] of Object.entries(opt.query ?? {})) if (v !== undefined && v !== '') u.searchParams.set(k, String(v))
  let r: Response
  try { r = await fetch(u, { method: opt.method ?? 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + opt.token, Timezone: '+07:00', Platform: 'API' }, body: opt.body === undefined ? undefined : JSON.stringify(opt.body) }) } catch (e) { return { ok: false, status: 0, j: { message: { id: 'Gagal menghubungi Lion (' + ((e as Error)?.name ?? 'error') + ')' } } } }
  const t = await r.text()
  let j: any; try { j = JSON.parse(t) } catch { j = { message: { id: 'HTTP ' + r.status + ': ' + t.slice(0, 300) } } }
  return { ok: r.ok && j?.success !== false, status: r.status, j }
}
export const msg = (j: any) => (typeof j?.message === 'string' ? j.message : j?.message?.id || j?.message?.en) || 'Gagal (' + (j?.code ?? '?') + ')'

// Waktu Lion: "2026-12-12 10:00:00" (WIB bila tanpa zona) atau ISO.
export function lionTime(v: unknown): string {
  const s = String(v ?? '').trim(); if (!s) return new Date().toISOString()
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + '+07:00'
  const d = new Date(iso); return isNaN(+d) ? new Date().toISOString() : d.toISOString()
}

// Status Lion → status dashboard (0 Pickup … 5 POD) + kendala. Aturan UAT:
// - DEX dan STT ADJUSTED bukan status final.
// - POD dengan stt_journey_type '' / reroute = terkirim. POD dengan return / return-reroute / returnhq / cancel = paket kembali (retur).
// - RTS / RTSHQ / REROUTE / CNX membuat STT baru yang terhubung lewat root_stt_number.
export function mapLion(code: string, journey = ''): { st: number | null; issue?: string | null } | null {
  const c = String(code).toUpperCase().trim(), jt = String(journey || '').toLowerCase()
  if (c === 'POD' || c === 'STT ADJUSTED POD') {
    if (!jt || jt === 'reroute') return { st: 5, issue: null }
    return { st: 4, issue: jt === 'returnhq' ? 'Retur ke HQ Lion Parcel (terkirim)' : jt === 'cancel' ? 'Dibatalkan, paket kembali ke pengirim' : 'Retur, paket kembali ke pengirim' }
  }
  if (/^(SHPCRT|SHPSCD|CRRSRC|CRROTW|CRRPIC|CRRCNC|CRRSCD|DRPCRT|BKD|PUP|CRRDON)$/.test(c)) return { st: 0 }
  if (/^(STI-SC|KONDISPATCH)$/.test(c)) return { st: 1 }
  if (/^(STI|IN-HUB|OUT-HUB|BAGGING|TRANSIT|INTHND|INT-STI|OCC|OCC-EXP)$/.test(c) || /^CARGO|TRUCK/.test(c)) return { st: 2 }
  if (/^(STI-DEST|STI DEST-SC)$/.test(c)) return { st: 3 }
  if (/^(DEL|HND|STO-SC|STLDISPATCH)$/.test(c)) return { st: 4 }
  if (c === 'DEX') return { st: 4, issue: 'Gagal antar, diulang' }
  if (c === 'RTS') return { st: 4, issue: 'Retur ke pengirim' }
  if (c === 'RTSHQ') return { st: 4, issue: 'Retur ke HQ Lion Parcel' }
  if (c === 'REROUTE') return { st: null, issue: 'Alamat dikoreksi (reroute), lanjut STT baru' }
  if (/^(CNX|CSTCNC|ADMCNC)$/.test(c)) return { st: null, issue: 'Dibatalkan' }
  if (c === 'CRRNFD') return { st: null, issue: 'Kurir pickup tidak tersedia' }
  const K: Record<string, string> = { HAL: 'Ditahan di hub tujuan', ODA: 'Di luar area antar', MISROUTE: 'Salah kirim kota (misroute)', SHORTLAND: 'Paket belum ditemukan di kota tujuan', MISSING: 'Paket hilang', DAMAGE: 'Paket rusak', 'NOT RECEIVE': 'Paket belum diterima hub', MISBOOKING: 'Data booking salah', 'STT REMOVE': 'Dikeluarkan dari muatan', SCRAP: 'Paket dimusnahkan (scrap)', CLAIM: 'Klaim' }
  if (K[c]) return { st: null, issue: K[c] }
  return null // STT ADJUSTED, dll.: dicatat saja
}

type Ev = { code: string; journey?: string; at: string; reason?: string; receiver?: string; photo?: string; location?: string; stt?: string }
// Terapkan kejadian (urut waktu) ke resi dashboard (awb = STT awal). Dilipat dulu di memori lalu ditulis sekali,
// jadi sinkron ulang riwayat yang sama tidak membuat perubahan baru. Status tidak mundur kecuali retur/kendala.
export async function applyLion(sb: ReturnType<typeof admin>, awb: string, evs: Ev[], dry = false) {
  const { data: s } = await sb.from('shipments').select('awb,status,issue,delivered_at,receiver,pod').eq('awb', awb).maybeSingle()
  if (!s) return { ok: false, why: 'resi belum ada di dashboard' }
  let st = s.status as number, issue = s.issue as string | null, dlv = s.delivered_at, rcv = s.receiver, pod = s.pod, lastEv: Ev | null = null
  for (const ev of evs) {
    const m = mapLion(ev.code, ev.journey); if (!m) continue
    let is = m.issue
    if (is && ev.reason && /Gagal antar/.test(is)) is += ': ' + ev.reason
    if (m.st != null && (m.st > st || m.issue)) { st = m.st; lastEv = ev }
    if (is !== undefined) issue = is
    if (m.st === 5) {
      if (!dlv) dlv = ev.at
      if (ev.receiver && !rcv) rcv = ev.receiver
      if (ev.photo && /^https:\/\//.test(ev.photo) && !pod) pod = ev.photo
    }
  }
  const patch: Record<string, unknown> = {}
  if (st !== s.status) patch.status = st
  if (issue !== s.issue) patch.issue = issue
  if (dlv !== s.delivered_at) patch.delivered_at = dlv
  if (rcv !== s.receiver) patch.receiver = rcv
  if (pod !== s.pod) patch.pod = pod
  if (!Object.keys(patch).length) return { ok: true, why: 'tidak ada perubahan' }
  if (dry) return { ok: true, why: 'uji (tidak ditulis)', patch }
  patch.updated_at = new Date().toISOString()
  const u = await sb.from('shipments').update(patch).eq('awb', awb); if (u.error) return { ok: false, why: u.error.message }
  if (patch.status != null && lastEv) await sb.from('shipment_events').insert({ awb, at: lastEv.at, status: st, location: lastEv.location ?? null, note: 'Lion API ' + lastEv.code + (lastEv.journey ? ' (' + lastEv.journey + ')' : '') + (lastEv.stt && lastEv.stt !== awb ? ' STT ' + lastEv.stt : '') + (lastEv.reason ? ': ' + lastEv.reason : '') })
  return { ok: true, why: 'diperbarui', patch }
}

const FINAL = /^(CSTCNC|CRRDON|ADMCNC|POD|CNX|SCRAP|RTS|RTSHQ|CLAIM|STT ADJUSTED POD|REROUTE)$/
// Tracking API → terapkan seluruh riwayat (rantai STT) ke resi + simpan tarif final.
// STT dicari dengan token akun yang diketahui dulu, lalu akun lainnya (STT manual / akun tidak tercatat).
export async function syncTrack(sb: ReturnType<typeof admin>, q: string, first?: Acct, dry = false) {
  let r: Awaited<ReturnType<typeof lion>> | null = null, stts: any[] = [], acct: Acct = first ?? 'b2b'
  for (const a of first ? [first, ...ACCTS.filter((x) => x !== first)] : ACCTS) {
    if (!tok(a)) continue
    r = await lion('/v3/stt/track', { token: tok(a), query: { q } })
    stts = Array.isArray(r.j?.stts) ? r.j.stts : Array.isArray(r.j?.data?.stts) ? r.j.data.stts : []
    if (r.ok && stts.length) { acct = a; break }
  }
  await sb.from('lion_api_log').insert({ kind: 'track', stt_no: q, payload: r?.j ?? null, applied: !!stts.length, note: stts.length ? 'akun ' + acct : null })
  if (!r) return { ok: false, why: 'Token Lion belum diisi' }
  if (!stts.length) return { ok: false, why: r.ok ? 'STT tidak ditemukan' : msg(r.j) }
  // STT awal = yang tidak punya root (atau root = dirinya); STT retur/reroute merujuk ke root.
  const root = String(stts.find((x) => !x.root_stt_number || x.root_stt_number === x.stt_no)?.stt_no ?? stts[0].root_stt_number ?? stts[0].stt_no)
  const { data: has } = await sb.from('shipments').select('awb').eq('awb', root).maybeSingle()
  const awb = has ? root : String(stts[0].stt_no)
  const evs = stts.flatMap((x) => (x.history ?? []).map((h: any) => ({ ...h, _stt: x.stt_no, _rcv: x.recipient_name })))
    .sort((a: any, b: any) => lionTime(a.datetime).localeCompare(lionTime(b.datetime)))
  const a = await applyLion(sb, awb, evs.map((h: any) => ({ code: h.status_code, journey: h.stt_journey_type, at: lionTime(h.datetime), reason: h.reason || h.problem_reason_code, receiver: h.received_by || h.proof?.name || h._rcv, photo: Array.isArray(h.attachment) ? h.attachment[0] : h.attachment, location: h.city || h.location, stt: h._stt })), dry)
  const upd = a.patch ? 1 : 0
  const last = evs.at(-1) ?? {}, top = stts.find((x) => x.stt_no === root) ?? stts[0]
  const fin = FINAL.test(String(last.status_code ?? '').toUpperCase()) && !/^(RTS|RTSHQ|REROUTE)$/.test(String(last.status_code ?? '').toUpperCase())
  const row = {
    awb, account: acct, last_stt: last._stt ?? top.stt_no, journey_type: last.stt_journey_type ?? '', status_code: last.status_code ?? top.status_code, is_final: fin,
    chargeable_weight: top.chargeable_weight ?? null, chargeable_total_tariff: top.chargeable_total_tariff ?? null, total_tariff: last.total_tariff ?? null,
    summary_shipping_fee: top.summary_shipping_fee ?? null, reason_code: last.problem_reason_code ?? null, updated_at: new Date().toISOString(),
  }
  if (!dry) await sb.from('lion_tariff').upsert(row)
  return { ok: true, awb, account: acct, events: evs.length, update: upd, final: fin, stts: stts.map((x) => x.stt_no), ...(dry ? { preview: a.patch ?? null, why: a.why, last_status: last.status_code, journey: last.stt_journey_type ?? '', tariff: row.chargeable_total_tariff, weight: row.chargeable_weight } : {}) }
}
