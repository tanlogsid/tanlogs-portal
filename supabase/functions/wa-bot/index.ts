// CS WhatsApp bot TANLOGSID (perintah Bos 2026-12-15). Tanpa VPS: Meta WhatsApp Cloud API -> Edge Function ini.
// URL webhook yang didaftarkan di Meta (dipasang --no-verify-jwt):
//   https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/wa-bot
// Secrets (Supabase > Edge Functions > Secrets):
//   WA_VERIFY_TOKEN      teks bebas buatan kita, diisi sama persis di kolom "Verify token" Meta
//   WA_APP_SECRET        App secret aplikasi Meta (memeriksa tanda tangan X-Hub-Signature-256)
//   WA_ACCESS_TOKEN      token permanen System User Meta (whatsapp_business_messaging)
//   WA_PHONE_NUMBER_ID   Phone number ID nomor bot
//   WA_ADMIN_NUMBER      nomor WA admin untuk menu "bicara dengan admin", format 62xxx
//   WA_FAQ_CSV_URL       (opsional) link CSV Google Sheet "Publish to web" berisi kolom kunci,jawaban
//   WA_PORTAL_URL        (opsional) default https://tanlogsid.pages.dev
// Bot hanya MEMBACA data resi (status, kota tujuan, riwayat terakhir); tidak pernah menampilkan harga atau data klien.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const env = (k: string, d = '') => (Deno.env.get(k) ?? d).trim()
const GRAPH = `https://graph.facebook.com/${env('WA_GRAPH_VERSION', 'v23.0')}`
const PORTAL = env('WA_PORTAL_URL', 'https://tanlogsid.pages.dev')
const ST = ['Pickup', 'Di gudang asal', 'Dalam perjalanan', 'Di hub tujuan', 'Kurir mengantar', 'Terkirim (POD)']
const HANDOFF_HOURS = 2

const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })

// ---------- Isi bawaan (dipakai bila Google Sheet belum diisi / kunci tidak ada di sheet) ----------
const DEFAULTS: Record<string, string> = {
  menu:
    'Halo{nama}, terima kasih sudah menghubungi *TANLOGSID* 🙏\n\nSilakan balas dengan angka:\n' +
    '1️⃣ Cek resi\n2️⃣ Cek ongkir\n3️⃣ Layanan & ekspedisi\n4️⃣ Jadwal pickup / booking\n5️⃣ Daftar jadi klien\n6️⃣ Lapor kendala kiriman\n7️⃣ Bicara dengan admin\n\n' +
    'Atau langsung kirim nomor resi Anda untuk cek status.',
  '1': 'Silakan kirim nomor resi Anda (boleh beberapa sekaligus, pisahkan dengan spasi atau baris baru).',
  '2': 'Untuk cek ongkir, kirim: *kota asal, kota tujuan, berat (kg)* dan ukuran paket bila besar. Admin kami akan membalas dengan harga terbaik.\nKlien terdaftar bisa cek sendiri di ' + PORTAL,
  '3': 'TANLOGSID melayani pengiriman ke seluruh Indonesia lewat Lion Parcel, ID Express, dan SiCepat: reguler, ekonomis, dan kargo untuk paket besar.',
  '4': 'Pickup bisa dijadwalkan setiap hari kerja. Klien terdaftar dapat booking lewat portal: ' + PORTAL + '\nUntuk jadwal khusus, pilih 7 untuk bicara dengan admin.',
  '5': 'Mau jadi klien TANLOGSID? Kirim: *nama usaha, kota, perkiraan jumlah kiriman per bulan*. Tim kami akan menghubungi Anda.',
  '6': 'Mohon maaf atas kendalanya 🙏 Kirim *nomor resi* dan *ceritakan kendalanya* (foto boleh). Tim kami akan menindaklanjuti.',
  '7': 'Silakan chat admin kami langsung di wa.me/{admin}\nBot akan diam selama ' + HANDOFF_HOURS + ' jam. Ketik *menu* untuk kembali ke bot.',
  notfound: 'Resi *{resi}* belum ditemukan di sistem kami. Pastikan nomornya benar, atau pilih 7 untuk bicara dengan admin.',
  fallback: 'Maaf, kami belum mengerti pesan Anda. Ketik *menu* untuk melihat pilihan, atau kirim nomor resi.',
}

let faqCache: { at: number; rows: Map<string, string> } | null = null
function parseCsv(text: string): string[][] {
  const out: string[][] = []
  let row: string[] = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false; else cell += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); out.push(row) }
  return out
}
// Sheet: kolom A "kunci" (angka 1-7, "menu", atau kata kunci dipisah | seperti "harga|ongkir"), kolom B "jawaban".
async function faq(): Promise<Map<string, string>> {
  const url = env('WA_FAQ_CSV_URL')
  if (!url) return new Map()
  if (faqCache && Date.now() - faqCache.at < 5 * 60e3) return faqCache.rows
  try {
    const r = await fetch(url)
    if (!r.ok) throw new Error(String(r.status))
    const rows = new Map<string, string>()
    for (const [k, v] of parseCsv(await r.text()).slice(1)) {
      if (!k?.trim() || !v?.trim()) continue
      for (const key of k.split('|')) rows.set(key.trim().toLowerCase(), v.trim())
    }
    faqCache = { at: Date.now(), rows }
  } catch (e) {
    console.error('FAQ sheet gagal dibaca', e)
    if (!faqCache) return new Map()
  }
  return faqCache!.rows
}
const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '')

// ---------- Cek resi ----------
const mask = (s: string) => s.split(/\s+/).map((w) => (w.length <= 2 ? w : w.slice(0, 2) + '*'.repeat(Math.min(w.length - 2, 5)))).join(' ')
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' WIB'

async function track(no: string): Promise<string | null> {
  let { data: s } = await sb.from('shipments').select('awb, vendor, service, destination, status, receiver, issue, ship_date').eq('awb', no).maybeSingle()
  if (!s) {
    const r = await sb.from('shipments').select('awb, vendor, service, destination, status, receiver, issue, ship_date').eq('external_no', no).limit(1)
    s = r.data?.[0] ?? null
  }
  if (!s) return null
  const { data: ev } = await sb.from('shipment_events').select('at, status, location, note').eq('awb', s.awb).order('at', { ascending: false }).limit(3)
  const lines = [
    `📦 *${s.awb}*`,
    `Ekspedisi: ${s.vendor}${s.service ? ' ' + s.service : ''}`,
    `Tujuan: ${s.destination ?? '-'}`,
    `Status: *${s.status === 4 && /retur/i.test(s.issue ?? '') ? 'Retur' : ST[s.status] ?? '-'}*`,
  ]
  if (s.status === 5 && s.receiver) lines.push(`Diterima oleh: ${mask(s.receiver)}`)
  if (s.issue && s.status !== 5) lines.push('⚠️ Ada kendala pada kiriman ini, sedang ditangani tim kami.')
  if (ev?.length) {
    lines.push('', 'Riwayat terakhir:')
    for (const e of ev) lines.push(`• ${fmtTime(e.at)}${e.location ? ' - ' + e.location : ''}${e.note ? ': ' + e.note : e.status != null ? ': ' + ST[e.status] : ''}`)
  }
  return lines.join('\n')
}
// Nomor resi: 8-25 huruf/angka, minimal 6 angka (mis. 11LP..., JX..., 0042...). Angka 1-7 saja = menu.
const RESI = /\b(?=[A-Z0-9-]{8,25}\b)(?=(?:[A-Z-]*\d){6})[A-Z0-9-]+\b/g

// ---------- Kirim pesan ----------
async function send(to: string, body: string, note?: string) {
  const r = await fetch(`${GRAPH}/${env('WA_PHONE_NUMBER_ID')}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('WA_ACCESS_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { preview_url: false, body: body.slice(0, 4000) } }),
  })
  const j = await r.json().catch(() => ({}))
  await sb.from('wa_messages').insert({ phone: to, direction: 'out', wa_id: j?.messages?.[0]?.id ?? null, kind: 'text', body, note: r.ok ? note ?? null : `GAGAL ${r.status}: ${JSON.stringify(j?.error ?? j).slice(0, 300)}` })
  if (!r.ok) console.error('Kirim WA gagal', r.status, j)
}

async function reply(phone: string, name: string, text: string) {
  const rows = await faq()
  const t = (k: string) => fill(rows.get(k) ?? DEFAULTS[k] ?? '', { nama: name ? ' ' + name : '', admin: env('WA_ADMIN_NUMBER') })
  const low = text.trim().toLowerCase()

  const { data: c } = await sb.from('wa_contacts').select('handoff_until').eq('phone', phone).maybeSingle()
  const back = /^(menu|0|bot|halo bot)$/.test(low)
  if (c?.handoff_until && new Date(c.handoff_until) > new Date() && !back) return // admin yang melayani
  if (back && c?.handoff_until) await sb.from('wa_contacts').update({ handoff_until: null }).eq('phone', phone)

  const resi = [...new Set(text.toUpperCase().match(RESI) ?? [])].slice(0, 5)
  if (resi.length) {
    const parts = []
    for (const no of resi) parts.push((await track(no)) ?? fill(t('notfound'), { resi: no }))
    return send(phone, parts.join('\n\n────────\n\n') + '\n\nKetik *menu* untuk pilihan lain.', 'cek resi')
  }
  if (/^[1-7]$/.test(low)) {
    if (low === '7') await sb.from('wa_contacts').update({ handoff_until: new Date(Date.now() + HANDOFF_HOURS * 3600e3).toISOString() }).eq('phone', phone)
    return send(phone, t(low), 'menu ' + low)
  }
  if (/^(menu|0|hi|hai|halo|hallo|hello|p|ping|assalamualaikum|selamat (pagi|siang|sore|malam)|info)\b/.test(low)) return send(phone, t('menu'), 'menu')
  for (const [k, v] of rows) if (!/^([1-7]|menu|notfound|fallback)$/.test(k) && low.includes(k)) return send(phone, fill(v, { admin: env('WA_ADMIN_NUMBER') }), 'faq ' + k)
  return send(phone, t('fallback') + '\n\n' + t('menu'), 'fallback')
}

// ---------- Tanda tangan Meta ----------
async function validSig(raw: string, header: string | null) {
  const secret = env('WA_APP_SECRET')
  if (!secret || !header?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))
  const hex = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('')
  const got = header.slice(7)
  if (got.length !== hex.length) return false
  let d = 0
  for (let i = 0; i < hex.length; i++) d |= hex.charCodeAt(i) ^ got.charCodeAt(i)
  return d === 0
}

Deno.serve(async (req) => {
  const url = new URL(req.url)
  // Verifikasi webhook oleh Meta
  if (req.method === 'GET') {
    const ok = url.searchParams.get('hub.mode') === 'subscribe' && env('WA_VERIFY_TOKEN') && url.searchParams.get('hub.verify_token') === env('WA_VERIFY_TOKEN')
    return ok ? new Response(url.searchParams.get('hub.challenge') ?? '') : new Response('forbidden', { status: 403 })
  }
  if (req.method !== 'POST') return new Response('ok')
  const raw = await req.text()
  if (!(await validSig(raw, req.headers.get('X-Hub-Signature-256')))) return new Response('bad signature', { status: 401 })
  let body: any
  try { body = JSON.parse(raw) } catch { return new Response('bad json', { status: 400 }) }

  for (const entry of body?.entry ?? []) for (const ch of entry?.changes ?? []) {
    const v = ch?.value
    if (!v?.messages?.length) continue // laporan status terkirim/dibaca: diabaikan
    const names = new Map<string, string>((v.contacts ?? []).map((c: any) => [c.wa_id, c.profile?.name ?? '']))
    for (const m of v.messages) {
      const phone = String(m.from ?? ''), name = names.get(phone) ?? ''
      const text = m.text?.body ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.id ?? m.button?.text ?? m.image?.caption ?? ''
      // Simpan pesan masuk; bila id sudah ada (Meta mengirim ulang) jangan dibalas lagi.
      const ins = await sb.from('wa_messages').insert({ phone, direction: 'in', wa_id: m.id, kind: m.type, body: text || `[${m.type}]` })
      if (ins.error) { if (ins.error.code !== '23505') console.error(ins.error); continue }
      await sb.from('wa_contacts').upsert({ phone, name: name || null, last_seen: new Date().toISOString() }, { onConflict: 'phone', ignoreDuplicates: false })
      try {
        if (text) await reply(phone, name, text)
        else if (m.type !== 'reaction') {
          const { data: c } = await sb.from('wa_contacts').select('handoff_until').eq('phone', phone).maybeSingle()
          if (!(c?.handoff_until && new Date(c.handoff_until) > new Date())) await send(phone, 'Terima kasih, file/foto sudah kami terima 🙏 Mohon tulis juga nomor resi dan keterangannya. Ketik *menu* untuk pilihan lain.', 'media')
        }
      } catch (e) { console.error('Balas gagal', e) }
    }
  }
  return new Response('ok') // Meta harus selalu dapat 200 supaya tidak kirim ulang terus
})
