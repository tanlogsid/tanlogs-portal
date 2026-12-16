// Edge Function order Lion Parcel, KHUSUS akun master; dipanggil dari admin dengan token login master.
// Sesuai konfirmasi Lion (2026-12-14): integrasi TRILION memakai STT Booking for Client, Cek Tarif Client, Tracking, Print STT.
// Request pickup dan Cancel TIDAK tersedia lewat API untuk STT Booking (dikoordinasikan lewat tim operasional / Genesis).
// Token B2B dan B2C dipakai terpisah: setiap aksi memilih akun ('b2b' | 'b2c'). action:
//   send     {items:[{id, dest:'KECAMATAN, KOTA'}], account}   STT Booking for Client: STT langsung terbit
//   label    {ids:[booking]} | {awbs:[STT]}                    Print STT (PDF A6) dengan token akun pembuat STT
//            (awbs: akun dari booking / lion_tariff; bila tidak diketahui dicoba B2B lalu B2C)
//   track    {awbs:[]}                                         sinkron Tracking API sekarang (status, retur/reroute, tarif final)
//   tariff   {destination, weight, length?, width?, height?, price?, origin?, account}  Cek Tarif Client
import { admin, lion, msg, tok, tokBad, acctOf, hasToken, syncTrack } from '../_shared/lion.ts'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const AN = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const phone = (v: unknown) => { let s = String(v ?? '').replace(/[^\d]/g, ''); if (s.startsWith('62')) s = '0' + s.slice(2); if (s.startsWith('8')) s = '0' + s; return s }
const svcOf = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z]/g, '')
const SVC = /^(REGPACK|BOSSPACK|JAGOPACK|BIGPACK|OTOPACK|INTERPACK)$/

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'Metode tidak diizinkan' })
  if (!hasToken()) return json(503, { error: 'Token Lion Parcel belum diisi di Supabase Secrets (LION_TOKEN_B2B / LION_TOKEN_B2C)' })
  const sb = admin()
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: u } = await sb.auth.getUser(token)
  if (!u?.user) return json(401, { error: 'Belum login' })
  const { data: me } = await sb.from('profiles').select('*').eq('id', u.user.id).maybeSingle()
  if (!me || me.role !== 'master' || !me.active) return json(403, { error: 'Khusus akun master' })
  let b: Record<string, any>
  try { b = await req.json() } catch { return json(400, { error: 'Format tidak valid' }) }
  const log = (kind: string, stt: string | null, payload: unknown, ok: boolean, note?: string) => sb.from('lion_api_log').insert({ kind, stt_no: stt, payload, applied: ok, note: note ?? null })
  const audit = (action: string, target: string, detail: unknown) => sb.from('audit_log').insert({ actor: u.user.id, action, target, detail })

  const { data: set } = await sb.from('app_settings').select('key, value').in('key', ['company_name', 'idx_sender_phone', 'idx_sender_address', 'idx_origin_city', 'idx_origin_area', 'lion_origin', 'lion_commodity'])
  const S: Record<string, string> = Object.fromEntries((set ?? []).map((r) => [r.key, String(r.value ?? '')]))
  const origin = S.lion_origin || [S.idx_origin_area, S.idx_origin_city].filter(Boolean).map(AN).join(', ')

  if (b.action === 'send') {
    const acct = acctOf(b.account)
    if (!tok(acct) || tokBad(acct)) return json(400, { error: `Token Lion ${acct.toUpperCase()} belum diisi atau isinya salah di Supabase Secrets` })
    const items: { id: string; dest: string }[] = Array.isArray(b.items) ? b.items.slice(0, 100) : []
    if (!items.length) return json(400, { error: 'Pilih booking dulu' })
    if (!origin) return json(400, { error: 'Asal Lion (Data asal pickup) belum diisi' })
    if (!S.lion_commodity) return json(400, { error: 'Kode komoditas Lion belum diisi di Data asal (pickup)' })
    const { data: bks } = await sb.from('bookings').select('*').in('id', items.map((x) => x.id))
    const res: Record<string, unknown>[] = []
    for (const it of items) {
      const bk = (bks ?? []).find((x) => x.id === it.id)
      if (!bk) { res.push({ id: it.id, ok: false, error: 'Booking tidak ditemukan' }); continue }
      if (bk.lion_state === 'terkirim') { res.push({ id: it.id, ok: false, error: 'Sudah dikirim ke Lion (' + (bk.awb || '') + ')' }); continue }
      const svc = svcOf(bk.service)
      if (!SVC.test(svc)) { res.push({ id: it.id, ok: false, error: `Layanan "${bk.service || ''}" bukan layanan Lion (REGPACK/BOSSPACK/JAGOPACK/BIGPACK/OTOPACK)` }); continue }
      if (!it.dest) { res.push({ id: it.id, ok: false, error: 'Kecamatan/kota tujuan kosong' }); continue }
      // No referensi eksternal wajib unik di Lion: kirim ulang setelah gagal memakai akhiran baru.
      const ref = (bk.client_ref || 'BK-' + String(bk.id).slice(0, 8).toUpperCase()) + (bk.lion_state ? '-R' + Date.now().toString(36).slice(-4).toUpperCase() : '')
      const val = Math.round(Number(bk.goods_value) || 0), kg = Number(bk.weight_kg) || 0
      const dim = (v: unknown) => Math.max(1, Math.round(Number(v) || 10))
      const body = { stt: {
        stt_no_ref_external: ref, stt_goods_estimate_price: val, stt_goods_status: 'ecommerce', stt_origin: origin, stt_destination: it.dest,
        stt_sender_name: String(bk.shipper_name || S.company_name || 'TANLOGSID').slice(0, 100), stt_sender_phone: phone(S.idx_sender_phone), stt_sender_address: S.idx_sender_address,
        stt_recipient_name: bk.receiver_name, stt_recipient_address: bk.address, stt_recipient_phone: phone(bk.phone),
        stt_insurance_type: val > 0 ? 'basic' : 'free', stt_product_type: svc, stt_commodity_code: S.lion_commodity,
        stt_is_cod: false, stt_is_dfod: false, stt_is_woodpacking: false, stt_cod_amount: 0,
        stt_pieces: [{ stt_piece_length: dim(bk.length_cm), stt_piece_width: dim(bk.width_cm), stt_piece_height: dim(bk.height_cm), stt_piece_gross_weight: kg }],
        products: [{ name: String(bk.contents || 'Paket').slice(0, 50), variant: '', qty: 1 }],
      } }
      const r = await lion('/client/booking', { method: 'POST', token: tok(acct), body })
      const stt: string | null = r.j?.data?.stt?.[0]?.stt_no ?? null
      const ok = r.ok && !!stt, err = ok ? null : msg(r.j)
      await log('order.stt', stt, { ref, akun: acct, res: r.j }, ok, err ?? undefined)
      const patch: Record<string, unknown> = { lion_account: acct, lion_state: ok ? 'terkirim' : 'gagal', lion_error: err, vendor: 'Lion Parcel' }
      if (ok) Object.assign(patch, { lion_sent_at: new Date().toISOString(), awb: stt, status: 'Diproses' })
      await sb.from('bookings').update(patch).eq('id', bk.id)
      res.push({ id: bk.id, ok, stt, error: err })
    }
    await audit('lion.order_stt', String(res.filter((x) => x.ok).length) + ' booking', { akun: acct, hasil: res })
    return json(200, { ok: true, results: res })
  }

  if (b.action === 'label' && Array.isArray(b.awbs)) {
    // Cetak resi dari menu Cek Resi (satu atau banyak STT, dari API maupun Genesis). Dikelompokkan per akun (B2B/B2C):
    // akun dari booking / lion_tariff, bila tidak diketahui B2B dulu; STT yang ditolak dicoba ulang dengan akun lain.
    const stts = [...new Set(b.awbs.map((x: unknown) => String(x ?? '').trim().toUpperCase()).filter(Boolean))].slice(0, 150) as string[]
    if (!stts.length) return json(400, { error: 'Isi nomor STT' })
    const { data: bk } = await sb.from('bookings').select('awb, lion_account').in('awb', stts)
    const { data: lt } = await sb.from('lion_tariff').select('awb, account').in('awb', stts)
    const known = new Map<string, string>(); (lt ?? []).forEach((x) => x.account && known.set(x.awb, x.account)); (bk ?? []).forEach((x) => x.lion_account && known.set(x.awb, x.lion_account))
    const other = (a: 'b2b' | 'b2c') => (a === 'b2b' ? 'b2c' : 'b2b') as 'b2b' | 'b2c'
    const pdfs: { account: string; pdf_url: string; stts: string[] }[] = [], gagal = new Map<string, string>()
    const print = async (a: 'b2b' | 'b2c', list: string[]) => {
      if (!list.length) return [] as string[]
      if (!tok(a) || tokBad(a)) { list.forEach((x) => gagal.set(x, `token ${a.toUpperCase()} belum diisi`)); return list }
      const r = await lion('/v2/client/shipment/print-stt', { method: 'POST', token: tok(a), body: { stt_no: list } })
      const url = r.j?.pdf_url ?? r.j?.data?.pdf_url, items: any[] = r.j?.items ?? r.j?.data?.items ?? []
      await log('label', list.join(','), { akun: a, summary: r.j?.summary, items }, r.ok && !!url)
      const bad = new Set(items.filter((x) => x?.stt_no && String(x.status ?? 'ok').toLowerCase() !== 'ok').map((x) => { gagal.set(String(x.stt_no), String(x.status ?? x.message ?? 'ditolak')); return String(x.stt_no) }))
      if (!r.ok || !url) { list.forEach((x) => gagal.set(x, msg(r.j))); return list }
      const ok = list.filter((x) => !bad.has(x)); if (ok.length) { pdfs.push({ account: a, pdf_url: url, stts: ok }); ok.forEach((x) => gagal.delete(x)) }
      return [...bad]
    }
    for (const a of ['b2b', 'b2c'] as const) {
      const rej = await print(a, stts.filter((x) => acctOf(known.get(x) ?? 'b2b') === a))
      // Coba ulang dengan akun lain: satu panggilan bila banyak, lalu satu per satu bila panggilan gabungan gagal total.
      const rej2 = await print(other(a), rej)
      if (rej2.length > 1 && rej2.length === rej.length && rej2.length <= 20) for (const x of rej2) { const r1 = await print(a, [x]); if (r1.length) await print(other(a), [x]) }
    }
    await audit('lion.label', stts.length + ' STT', { pdf: pdfs.map((x) => ({ akun: x.account, jumlah: x.stts.length })), gagal: gagal.size })
    if (!pdfs.length) return json(400, { error: 'Resi tidak bisa dicetak: ' + [...gagal].map(([k, v]) => `${k} (${v})`).join(', ') })
    return json(200, { ok: true, pdfs, pdf_url: pdfs[0].pdf_url, account: pdfs[0].account, gagal: [...gagal].map(([stt, why]) => ({ stt, why })) })
  }

  if (b.action === 'label') {
    const { data: bks } = await sb.from('bookings').select('id, awb, lion_account').in('id', (b.ids ?? []).map(String)).not('awb', 'is', null)
    // Label hanya bisa dicetak dengan token akun yang membuat STT: satu permintaan per akun.
    const accts = [...new Set((bks ?? []).map((x) => acctOf(x.lion_account)))]
    if (accts.length > 1) return json(400, { error: 'Pilih label dari satu akun saja (B2B atau B2C) per cetak' })
    const stts = (bks ?? []).map((x) => x.awb).slice(0, 150)
    if (!stts.length) return json(400, { error: 'Belum ada STT untuk dicetak' })
    const r = await lion('/v2/client/shipment/print-stt', { method: 'POST', token: tok(accts[0]), body: { stt_no: stts } })
    await log('label', stts.join(','), { summary: r.j?.summary, items: r.j?.items ?? r.j?.data?.items }, r.ok)
    const url = r.j?.pdf_url ?? r.j?.data?.pdf_url
    if (!r.ok || !url) return json(400, { error: msg(r.j) })
    return json(200, { ok: true, pdf_url: url, expires_at: r.j?.expires_at ?? r.j?.data?.expires_at, items: r.j?.items ?? r.j?.data?.items ?? [] })
  }

  if (b.action === 'track') {
    const awbs: string[] = (Array.isArray(b.awbs) ? b.awbs : []).map(String).slice(0, 50)
    const out = []
    const { data: bk } = await sb.from('bookings').select('awb, lion_account').in('awb', awbs)
    for (const a of awbs) { const ac = bk?.find((x) => x.awb === a)?.lion_account; out.push({ awb: a, ...(await syncTrack(sb, a, ac ? acctOf(ac) : undefined).catch((e) => ({ ok: false, why: String(e) }))) }) }
    return json(200, { ok: true, results: out })
  }

  // Tarif akun Lion = biaya vendor kita: akun staf (SQL 0037) ditolak.
  if (b.action === 'tariff' && me.staff) return json(403, { error: 'Akun staf tidak bisa melihat tarif vendor' })
  if (b.action === 'tariff') {
    const q = { origin: b.origin || origin, destination: String(b.destination ?? ''), weight: Number(b.weight) || 0, commodity: b.commodity || S.lion_commodity || 'ABR036', length: b.length, width: b.width, height: b.height, price: b.price }
    if (!q.destination || !(q.weight > 0)) return json(400, { error: 'Isi tujuan dan berat' })
    const acct = acctOf(b.account)
    if (!tok(acct) || tokBad(acct)) return json(400, { error: `Token Lion ${acct.toUpperCase()} belum diisi atau isinya salah` })
    const r = await lion('/v3/tariff', { token: tok(acct), query: q as Record<string, string | number | undefined> })
    if (!r.ok) return json(400, { error: msg(r.j) })
    const d = r.j?.data ?? r.j
    return json(200, { ok: true, origin: d.origin, destination: d.destination, forward_area: d.forward_area, result: d.result ?? [] })
  }
  return json(400, { error: 'Aksi tidak dikenal' })
})
