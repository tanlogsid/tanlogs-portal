// Rapor bulanan klien (perintah Bos 2026-12-15): Performa SLA + laporan "hemat berapa" dibanding tarif publish.
// Satu sumber untuk dua tempat: tab "Rapor Bulanan" di portal (web/src/ui.js) dan email awal bulan
// (Edge Function rapor-bulanan + Apps Script). JavaScript murni tanpa dependensi supaya bisa dipakai Vite dan Deno.
//
// Aturan: klien TIDAK pernah melihat biaya vendor, titipan, cashback, atau keuntungan. Rapor hanya memakai
// harga klien, tanggal, status, SLA, kendala, dan faktor harga Cek Ongkir milik klien itu sendiri
// (client_quote_factor = harga klien ÷ tarif publish resmi, sudah terbuka untuk klien lewat RLS 0021).
// Asuransi tidak ikut dihitung di "hemat" (asuransi tidak pernah masuk cashback/titipan atau diskon).

import { pembanding, kelasOf, KELAS_LABEL } from './pembanding.js'

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
export const bulanLabel = (ym) => `${BULAN[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`
const dayN = (ymd) => Math.floor(Date.parse(String(ymd).slice(0, 10) + 'T00:00:00Z') / 864e5)
const jktYmd = (iso) => new Date(new Date(iso).getTime() + 7 * 36e5).toISOString().slice(0, 10)
const rp = (n) => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID')
const pct = (a, b) => (b ? ((a / b) * 100).toFixed(1).replace('.', ',') + '%' : '–')
const num1 = (x) => (Math.round(x * 10) / 10).toLocaleString('id-ID')
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// Sama dengan svcKey di web/src/ui.js (kunci layanan pada client_quote_factor).
export const svcKey = (vendor, svc) => { const s = String(svc || '').toUpperCase().replace(/[^A-Z]/g, ''); return vendor === 'Sicepat' ? (/GOKIL|CARGO|KARGO/.test(s) ? 'GOKIL' : /BEST/.test(s) ? 'BEST' : 'REG') : s }

// Sama dengan kartu Performa SLA (web/src/ui.js slaCat) dan laporan pagi: status 4 (retur) dihitung terlambat.
export function slaCat(s) {
  if (s.status < 4) return 'on'
  if (s.status === 4) return 'late'
  if (!s.sla_days || !s.delivered_at) return 'na'
  return dayN(jktYmd(s.delivered_at)) - dayN(s.ship_date) <= s.sla_days ? 'ok' : 'late'
}

/**
 * Hitung isi rapor satu bulan.
 * ships:   baris shipments { awb, client_id, vendor, service, destination, ship_date, weight_kg, client_price, insurance_fee, packing_fee, status, sla_days, delivered_at }
 * issues:  baris shipment_issues { client_id, awb, opened_at, resolved_at }
 * factors: baris client_quote_factor { client_id, vendor, service, factor }
 * ym:      'YYYY-MM'
 * idx:     tabel publish ID Express { I, T } (opsional) untuk pembanding kurir lain
 */
export function raporData(ships, issues, factors, ym, idx = null) {
  const S = ships.filter((s) => String(s.ship_date).slice(0, 7) === ym)
  const sla = { ok: 0, late: 0, on: 0, na: 0 }, per = new Map()
  let leadSum = 0, leadN = 0, retur = 0
  for (const s of S) {
    const c = slaCat(s); sla[c]++
    const v = per.get(s.vendor) ?? { n: 0, ok: 0, late: 0, on: 0, na: 0, ls: 0, ln: 0 }
    v.n++; v[c]++
    if (s.status === 4) retur++
    if (s.status === 5 && s.delivered_at) { const l = Math.max(0, dayN(jktYmd(s.delivered_at)) - dayN(s.ship_date)); leadSum += l; leadN++; v.ls += l; v.ln++ }
    per.set(s.vendor, v)
  }
  const tuj = new Map()
  for (const s of S) { const k = String(s.destination || '–').trim().toUpperCase() || '–'; const t = tuj.get(k) ?? { n: 0, b: 0 }; t.n++; t.b += Number(s.client_price) || 0; tuj.set(k, t) }
  // Kendala yang dibuka bulan ini untuk resi klien ini
  const ids = new Set(S.map((s) => s.client_id))
  const I = issues.filter((i) => ids.has(i.client_id) && jktYmd(i.opened_at).slice(0, 7) === ym)
  const done = I.filter((i) => i.resolved_at)
  // Hemat dibanding tarif publish: hanya layanan yang harga klien di bawah tarif publish (faktor < 1).
  const fx = new Map(factors.map((f) => [`${f.client_id}|${f.vendor}|${f.service}`, Number(f.factor)]))
  const hm = new Map()
  for (const s of S) {
    const cp = Number(s.client_price) || 0, f = fx.get(`${s.client_id}|${s.vendor}|${svcKey(s.vendor, s.service)}`)
    if (!cp || !s.service || !f || !(f < 0.995)) continue
    const pub = Math.max(cp, Math.round(cp / f / 100) * 100), k = `${s.vendor}|${String(s.service).trim()}`
    const h = hm.get(k) ?? { vendor: s.vendor, svc: String(s.service).trim(), n: 0, cp: 0, pub: 0 }
    h.n++; h.cp += cp; h.pub += pub; hm.set(k, h)
  }
  // Layanan yang sama bisa tertulis beda huruf (REGPACK / Regpack): gabungkan per kunci layanan.
  const hg = new Map()
  for (const h of hm.values()) { const k = `${h.vendor}|${svcKey(h.vendor, h.svc)}`; const g = hg.get(k); if (g) { g.n += h.n; g.cp += h.cp; g.pub += h.pub } else hg.set(k, { ...h, svc: h.svc[0].toUpperCase() + h.svc.slice(1).toLowerCase() }) }
  const hemat = [...hg.values()].sort((a, b) => b.pub - b.cp - (a.pub - a.cp))
  const hc = hemat.reduce((a, h) => a + h.cp, 0), hp = hemat.reduce((a, h) => a + h.pub, 0)
  // Pembanding kurir lain untuk layanan sejenis (perintah Bos 2026-12-15): rata-rata pasar + per vendor.
  const cmp = pembanding(S.map((s) => ({ ...s, kelas: kelasOf(s.vendor, svcKey(s.vendor, s.service)) })), idx)
  const pasarHemat = cmp.pasar.pub - cmp.pasar.cp
  const vend = cmp.vendor.filter((v) => v.pub > v.cp).sort((a, b) => (a.kelas + a.vendor).localeCompare(b.kelas + b.vendor))
  return {
    ym, n: S.length,
    berat: S.reduce((a, s) => a + (Number(s.weight_kg) || 0), 0),
    ongkir: S.reduce((a, s) => a + (Number(s.client_price) || 0), 0),
    asuransi: S.reduce((a, s) => a + (Number(s.insurance_fee) || 0), 0),
    sla, slaPct: pct(sla.ok, sla.ok + sla.late), lead: leadN ? leadSum / leadN : null, retur,
    vendors: [...per].sort((a, b) => b[1].n - a[1].n).map(([v, g]) => ({ vendor: v, ...g, pct: pct(g.ok, g.ok + g.late), lead: g.ln ? g.ls / g.ln : null })),
    tujuan: [...tuj].sort((a, b) => b[1].n - a[1].n).slice(0, 5).map(([k, t]) => ({ kota: k, ...t })),
    kendala: { dibuka: I.length, selesai: done.length, rata: done.length ? done.reduce((a, i) => a + Math.max(0, dayN(jktYmd(i.resolved_at)) - dayN(jktYmd(i.opened_at))), 0) / done.length : null },
    hemat, hematTotal: hp - hc, hematPct: pct(hp - hc, hp), hematResi: hemat.reduce((a, h) => a + h.n, 0),
    pasar: { ...cmp.pasar, hemat: pasarHemat, pct: pct(pasarHemat, cmp.pasar.pub) }, banding: vend,
  }
}

/** HTML rapor dengan gaya inline (aman untuk email, tampilan portal, dan cetak PDF). */
export function raporHtml(r, nama, portal = 'https://tanlogsid.pages.dev') {
  const M = '#7a1f2b'
  const th = `style="text-align:left;padding:5px 8px;border-bottom:1px solid #ddd;background:#f6f0f0;font-size:12px"`
  const td = `style="padding:5px 8px;border-bottom:1px solid #eee"`
  const table = (head, rows) => `<table style="border-collapse:collapse;font-size:13px;margin:6px 0 4px;width:100%">${'<tr>' + head.map((h) => `<th ${th}>${h}</th>`).join('') + '</tr>'}${rows.map((x) => '<tr>' + x.map((c) => `<td ${td}>${c}</td>`).join('') + '</tr>').join('')}</table>`
  const h3 = (t) => `<h3 style="color:${M};margin:20px 0 4px;font-size:16px">${t}</h3>`
  const kpi = (t, v, sub, c = '#222') => `<td style="padding:10px 12px;border:1px solid #eee;border-radius:8px;vertical-align:top;width:25%"><div style="font-size:12px;color:#777">${t}</div><div style="font-size:20px;font-weight:700;color:${c};margin:2px 0">${v}</div><div style="font-size:11px;color:#999">${sub}</div></td>`
  const hari = (x) => (x == null ? '–' : num1(x) + ' hari')
  let h = `<div style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:760px;line-height:1.45">`
  h += `<div style="border-bottom:3px solid ${M};padding-bottom:8px;margin-bottom:12px"><div style="font-size:12px;color:#777;letter-spacing:.5px">TANLOGSID · RAPOR PENGIRIMAN BULANAN</div><div style="font-size:22px;font-weight:700;color:${M}">${esc(nama)}</div><div style="color:#555">Periode ${bulanLabel(r.ym)}</div></div>`
  if (!r.n) return h + `<p>Tidak ada kiriman pada ${bulanLabel(r.ym)}.</p></div>`
  h += `<table style="border-collapse:separate;border-spacing:6px;width:100%;margin:0 -6px"><tr>${kpi('Total kiriman', r.n + ' resi', num1(r.berat) + ' kg')}${kpi('Tepat waktu (SLA)', r.slaPct, `${r.sla.ok} dari ${r.sla.ok + r.sla.late} paket selesai`, '#1b7f3b')}${kpi('Rata-rata lama kirim', hari(r.lead), 'tanggal kirim s/d diterima')}${r.pasar.hemat > 0 ? kpi('Anda hemat', rp(r.pasar.hemat), r.pasar.pct + ' di bawah rata-rata tarif publish kurir sejenis', '#1b7f3b') : r.hematTotal > 0 ? kpi('Anda hemat', rp(r.hematTotal), r.hematPct + ' di bawah tarif publish', '#1b7f3b') : kpi('Biaya kirim', rp(r.ongkir), 'tanpa asuransi')}</tr></table>`

  h += h3('1. Performa SLA per vendor')
  h += `<p style="margin:2px 0 4px;color:#666;font-size:12px">SLA = janji waktu kirim vendor untuk layanan di resi tersebut. Paket retur dihitung terlambat.</p>`
  h += table(['Vendor', 'Resi', 'Tepat waktu', 'Terlambat', 'Masih proses', '% tepat waktu', 'Rata-rata lama kirim'], [
    ...r.vendors.map((v) => [`<b>${esc(v.vendor)}</b>`, v.n, v.ok, v.late, v.on, `<b>${v.pct}</b>`, hari(v.lead)]),
    ...(r.vendors.length > 1 ? [['<b>Semua</b>', `<b>${r.n}</b>`, `<b>${r.sla.ok}</b>`, `<b>${r.sla.late}</b>`, `<b>${r.sla.on}</b>`, `<b>${r.slaPct}</b>`, `<b>${hari(r.lead)}</b>`]] : []),
  ])
  if (r.sla.na) h += `<p style="margin:2px 0;color:#999;font-size:12px">${r.sla.na} resi belum bisa dinilai karena data SLA dari vendor belum lengkap.</p>`

  h += h3('2. Kendala dan retur')
  h += r.kendala.dibuka || r.retur
    ? `<p style="margin:4px 0;font-size:13px">${r.kendala.dibuka} kendala tercatat, ${r.kendala.selesai} sudah selesai${r.kendala.rata != null ? ` (rata-rata ${hari(r.kendala.rata)})` : ''}. ${r.retur ? `${r.retur} paket retur.` : 'Tidak ada paket retur.'}</p>`
    : `<p style="margin:4px 0;font-size:13px">Tidak ada kendala atau retur bulan ini. 👍</p>`

  h += h3('3. Tujuan terbanyak')
  h += table(['Kota tujuan', 'Resi', 'Biaya kirim'], r.tujuan.map((t) => [esc(t.kota), t.n, rp(t.b)]))

  if (r.pasar.hemat > 0 || r.banding.length) {
    h += h3(r.pasar.hemat > 0 ? `4. Hemat ${rp(r.pasar.hemat)} dibanding kurir lain` : '4. Dibanding kurir lain')
    if (r.pasar.hemat > 0) h += `<p style="margin:4px 0;font-size:13px">Untuk <b>${r.pasar.n} resi</b>, harga Anda <b>${rp(r.pasar.cp)}</b>, sedangkan rata-rata tarif publish Lion Parcel, ID Express, dan Sicepat untuk layanan sejenis ke kota dan berat yang sama adalah <b>${rp(r.pasar.pub)}</b>. Anda hemat <b style="color:#1b7f3b">${rp(r.pasar.hemat)} (${r.pasar.pct})</b>.</p>`
    if (r.banding.length) h += `<p style="margin:8px 0 2px;color:#666;font-size:12px">Jika resi yang sama dikirim dengan tarif publish tiap kurir:</p>` + table(['Kelas', 'Kurir', 'Layanan', 'Resi', 'Tarif publish', 'Harga Anda', 'Hemat', 'Estimasi SLA', 'SLA aktual Anda'], r.banding.map((x) => { const a = r.vendors.find((v) => v.vendor === x.vendor); return [KELAS_LABEL[x.kelas], esc(x.vendor), esc(x.svc), x.n, rp(x.pub), rp(x.cp), `<b style="color:#1b7f3b">${rp(x.pub - x.cp)} (${pct(x.pub - x.cp, x.pub)})</b>`, x.sla ? (x.sla[0] === x.sla[1] ? x.sla[0] : x.sla[0] + '–' + x.sla[1]) + ' hari' : '–', a && a.ok + a.late ? `${a.pct} tepat waktu` : '–'] }))
    h += `<p style="margin:2px 0;color:#999;font-size:11px">Kelas sejenis: Reguler (Lion Regpack, ID Express Reguler, Sicepat Reguler), Cepat (Lion Bosspack, Sicepat Best), Kargo (Lion Bigpack, ID Express iDtruck, Sicepat Gokil). Tarif dan estimasi SLA publish resmi asal Jakarta per kota tujuan (antar kota); perkiraan, asuransi tidak dihitung. SLA aktual = % paket Anda bulan ini yang sampai tepat waktu dengan kurir tersebut.</p>`
  } else if (r.hematTotal > 0) {
    h += h3(`4. Hemat ${rp(r.hematTotal)} dibanding tarif publish`)
    h += `<p style="margin:2px 0 4px;color:#666;font-size:12px">Perbandingan harga Anda dengan tarif publish resmi vendor untuk ${r.hematResi} resi pada layanan berikut. Tarif publish adalah perkiraan dari tarif resmi vendor; asuransi tidak dihitung.</p>`
    h += table(['Vendor', 'Layanan', 'Resi', 'Tarif publish', 'Harga Anda', 'Hemat'], [
      ...r.hemat.map((x) => [esc(x.vendor), esc(x.svc), x.n, rp(x.pub), rp(x.cp), `<b style="color:#1b7f3b">${rp(x.pub - x.cp)}</b>`]),
      ...(r.hemat.length > 1 ? [['<b>Total</b>', '', `<b>${r.hematResi}</b>`, `<b>${rp(r.hematTotal + r.hemat.reduce((a, x) => a + x.cp, 0))}</b>`, `<b>${rp(r.hemat.reduce((a, x) => a + x.cp, 0))}</b>`, `<b style="color:#1b7f3b">${rp(r.hematTotal)} (${r.hematPct})</b>`]] : []),
    ])
  }
  h += `<p style="margin-top:22px;color:#777;font-size:12px">Detail per resi dan unduhan Excel ada di portal: <a href="${portal}" style="color:${M}">${portal.replace(/^https:\/\//, '')}</a> (tab Rapor Bulanan dan Ringkasan). Pertanyaan atau masukan? Balas email ini, tim TANLOGSID siap membantu.</p></div>`
  return h
}

const hematOf = (r) => (r.pasar.hemat > 0 ? r.pasar.hemat : r.hematTotal > 0 ? r.hematTotal : 0)
export const raporSubject = (r, nama) => `Rapor pengiriman ${bulanLabel(r.ym)} · ${nama}: ${r.n} resi, ${r.slaPct} tepat waktu${hematOf(r) ? `, hemat ${rp(hematOf(r))}` : ''}`
export const raporText = (r, nama) => [
  raporSubject(r, nama),
  `Total kiriman: ${r.n} resi (${num1(r.berat)} kg)`,
  `Tepat waktu (SLA): ${r.slaPct} (${r.sla.ok} dari ${r.sla.ok + r.sla.late} paket selesai)`,
  `Kendala: ${r.kendala.dibuka} tercatat, ${r.kendala.selesai} selesai; retur ${r.retur}`,
  ...(r.pasar.hemat > 0 ? [`Hemat dibanding rata-rata tarif publish kurir sejenis: ${rp(r.pasar.hemat)} (${r.pasar.pct})`] : r.hematTotal > 0 ? [`Hemat dibanding tarif publish: ${rp(r.hematTotal)} (${r.hematPct})`] : []),
].join('\n')
