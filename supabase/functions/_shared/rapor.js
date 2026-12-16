// Rapor bulanan klien (perintah Bos 2026-12-15): Performa SLA + laporan "hemat berapa" dibanding tarif publish.
// Satu sumber untuk dua tempat: tab "Rapor Bulanan" di portal (web/src/ui.js) dan email awal bulan
// (Edge Function rapor-bulanan + Apps Script). JavaScript murni tanpa dependensi supaya bisa dipakai Vite dan Deno.
//
// Aturan: klien TIDAK pernah melihat biaya vendor, titipan, cashback, atau keuntungan. Rapor hanya memakai
// harga klien, tanggal, status, SLA, kendala, dan faktor harga Cek Ongkir milik klien itu sendiri
// (client_quote_factor = harga klien ÷ tarif publish resmi, sudah terbuka untuk klien lewat RLS 0021).
// Asuransi tidak ikut dihitung di "hemat" (asuransi tidak pernah masuk cashback/titipan atau diskon).

import { pembanding, kelasOf, KELAS_LABEL, slaTxt } from './pembanding.js'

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
 * factors: baris client_quote_factor { client_id, vendor, service, factor } (harga akun ÷ publish, dari aturan Master Klien)
 * ym:      'YYYY-MM'
 * P:       tabel publik dari loadPublik() (opsional) untuk pembanding kurir lain dan saran kurir
 * Hasil r.lists[key] = daftar resi di balik tiap angka (untuk klik di portal).
 */
export function raporData(ships, issues, factors, ym, P = null) {
  const S = ships.filter((s) => String(s.ship_date).slice(0, 7) === ym)
  const L = {}, add = (k, awb) => (L[k] ||= []).push(awb)
  const sla = { ok: 0, late: 0, on: 0, na: 0 }, per = new Map()
  let leadSum = 0, leadN = 0, retur = 0
  for (const s of S) {
    const c = slaCat(s); sla[c]++
    add('all', s.awb); add(c, s.awb); add(`v|${s.vendor}|all`, s.awb); add(`v|${s.vendor}|${c}`, s.awb)
    const v = per.get(s.vendor) ?? { n: 0, ok: 0, late: 0, on: 0, na: 0, ls: 0, ln: 0 }
    v.n++; v[c]++
    if (s.status === 4) { retur++; add('retur', s.awb) }
    if (s.status === 5 && s.delivered_at) { const l = Math.max(0, dayN(jktYmd(s.delivered_at)) - dayN(s.ship_date)); leadSum += l; leadN++; v.ls += l; v.ln++; add('lead', s.awb) }
    per.set(s.vendor, v)
  }
  const tuj = new Map()
  for (const s of S) { const k = String(s.destination || '–').trim().toUpperCase() || '–'; const t = tuj.get(k) ?? { n: 0, b: 0 }; t.n++; t.b += Number(s.client_price) || 0; tuj.set(k, t); add('kota|' + k, s.awb) }
  // Kendala yang dibuka bulan ini untuk resi klien ini
  const ids = new Set(S.map((s) => s.client_id))
  const I = issues.filter((i) => ids.has(i.client_id) && jktYmd(i.opened_at).slice(0, 7) === ym)
  const done = I.filter((i) => i.resolved_at)
  I.forEach((i) => add('kendala', i.awb))
  // Hemat dibanding tarif publish vendor sendiri: hanya layanan yang harga klien di bawah tarif publish (faktor < 1).
  const fx = new Map(factors.map((f) => [`${f.client_id}|${f.vendor}|${f.service}`, Number(f.factor)]))
  const hg = new Map()
  for (const s of S) {
    const cp = Number(s.client_price) || 0, f = fx.get(`${s.client_id}|${s.vendor}|${svcKey(s.vendor, s.service)}`)
    if (!cp || !s.service || !f || !(f < 0.995)) continue
    const pub = Math.max(cp, Math.round(cp / f / 100) * 100), key = svcKey(s.vendor, s.service), k = `${s.vendor}|${key}`
    const h = hg.get(k) ?? { vendor: s.vendor, svc: key[0] + key.slice(1).toLowerCase(), n: 0, cp: 0, pub: 0, key: 'own|' + k }
    h.n++; h.cp += cp; h.pub += pub; hg.set(k, h); add('own|' + k, s.awb); add('own', s.awb)
  }
  const hemat = [...hg.values()].sort((a, b) => b.pub - b.cp - (a.pub - a.cp))
  const hc = hemat.reduce((a, h) => a + h.cp, 0), hp = hemat.reduce((a, h) => a + h.pub, 0)
  // Pembanding kurir lain untuk layanan sejenis + saran kurir (perintah Bos 2026-12-15).
  const K = S.map((s) => ({ ...s, kelas: kelasOf(s.vendor, svcKey(s.vendor, s.service)) }))
  const cmp = pembanding(K, P, factors)
  K.filter((s) => !s.kelas).forEach((s) => add('tanpa', s.awb))
  const pasarHemat = cmp.pasar.pub - cmp.pasar.cp
  L.pasar = cmp.pasar.awbs
  const vend = cmp.vendor.sort((a, b) => (a.kelas + a.vendor).localeCompare(b.kelas + b.vendor))
  vend.forEach((v) => (L[`b|${v.vendor}|${v.svc}|${v.kelas}`] = v.awbs))
  cmp.saran.forEach((x) => (L[`s|${x.kota}|${x.kelas}`] = x.awbs))
  const compared = new Set(cmp.pasar.awbs)
  L.tidak = S.filter((s) => !compared.has(s.awb)).map((s) => s.awb)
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
    pasar: { ...cmp.pasar, hemat: pasarHemat, pct: pct(pasarHemat, cmp.pasar.pub) }, banding: vend, saran: cmp.saran,
    tidak: L.tidak.length, lists: L,
  }
}

/** HTML rapor dengan gaya inline (aman untuk email, tampilan portal, dan cetak PDF). data-rb = kunci daftar resi (dipakai portal). */
export function raporHtml(r, nama, portal = 'https://tanlogsid.pages.dev') {
  const M = '#7a1f2b'
  const th = `style="text-align:left;padding:5px 8px;border-bottom:1px solid #ddd;background:#f6f0f0;font-size:12px"`
  const td = `style="padding:5px 8px;border-bottom:1px solid #eee"`
  const table = (head, rows) => `<table style="border-collapse:collapse;font-size:13px;margin:6px 0 4px;width:100%">${'<tr>' + head.map((h) => `<th ${th}>${h}</th>`).join('') + '</tr>'}${rows.map((x) => '<tr>' + x.map((c) => `<td ${td}>${c}</td>`).join('') + '</tr>').join('')}</table>`
  const h3 = (t) => `<h3 style="color:${M};margin:20px 0 4px;font-size:16px">${t}</h3>`
  // Angka yang bisa diklik di portal untuk melihat daftar resinya (di email tampil sebagai teks biasa).
  const lk = (key, v) => (r.lists?.[key]?.length ? `<span data-rb="${esc(key)}">${v}</span>` : v)
  const kpi = (t, v, sub, c = '#222', key = '') => `<td style="padding:10px 12px;border:1px solid #eee;border-radius:8px;vertical-align:top;width:25%"${key && r.lists?.[key]?.length ? ` data-rb="${esc(key)}"` : ''}><div style="font-size:12px;color:#777">${t}</div><div style="font-size:20px;font-weight:700;color:${c};margin:2px 0">${v}</div><div style="font-size:11px;color:#999">${sub}</div></td>`
  const hari = (x) => (x == null ? '–' : num1(x) + ' hari')
  let h = `<div style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:760px;line-height:1.45">`
  h += `<div style="border-bottom:3px solid ${M};padding-bottom:8px;margin-bottom:12px"><div style="font-size:12px;color:#777;letter-spacing:.5px">TANLOGSID · RAPOR PENGIRIMAN BULANAN</div><div style="font-size:22px;font-weight:700;color:${M}">${esc(nama)}</div><div style="color:#555">Periode ${bulanLabel(r.ym)}</div></div>`
  if (!r.n) return h + `<p>Tidak ada kiriman pada ${bulanLabel(r.ym)}.</p></div>`
  h += `<table style="border-collapse:separate;border-spacing:6px;width:100%;margin:0 -6px"><tr>${kpi('Total kiriman', r.n + ' resi', num1(r.berat) + ' kg', '#222', 'all')}${kpi('Tepat waktu (SLA)', r.slaPct, `${r.sla.ok} dari ${r.sla.ok + r.sla.late} paket selesai`, '#1b7f3b', 'ok')}${kpi('Rata-rata lama kirim', hari(r.lead), 'tanggal kirim s/d diterima', '#222', 'lead')}${r.pasar.hemat > 0 ? kpi('Anda hemat', rp(r.pasar.hemat), r.pasar.pct + ' di bawah rata-rata tarif publish kurir sejenis', '#1b7f3b', 'pasar') : r.hematTotal > 0 ? kpi('Anda hemat', rp(r.hematTotal), r.hematPct + ' di bawah tarif publish', '#1b7f3b', 'own') : kpi('Biaya kirim', rp(r.ongkir), 'tanpa asuransi', '#222', 'all')}</tr></table>`

  h += h3('1. Performa SLA per vendor')
  h += `<p style="margin:2px 0 4px;color:#666;font-size:12px">SLA = janji waktu kirim vendor untuk layanan di resi tersebut. Paket retur dihitung terlambat.</p>`
  const vk = (v, c, n) => lk(`v|${v}|${c}`, n)
  h += table(['Vendor', 'Resi', 'Tepat waktu', 'Terlambat', 'Masih proses', '% tepat waktu', 'Rata-rata lama kirim'], [
    ...r.vendors.map((v) => [`<b>${esc(v.vendor)}</b>`, vk(v.vendor, 'all', v.n), vk(v.vendor, 'ok', v.ok), vk(v.vendor, 'late', v.late), vk(v.vendor, 'on', v.on), `<b>${v.pct}</b>`, hari(v.lead)]),
    ...(r.vendors.length > 1 ? [['<b>Semua</b>', `<b>${lk('all', r.n)}</b>`, `<b>${lk('ok', r.sla.ok)}</b>`, `<b>${lk('late', r.sla.late)}</b>`, `<b>${lk('on', r.sla.on)}</b>`, `<b>${r.slaPct}</b>`, `<b>${hari(r.lead)}</b>`]] : []),
  ])
  if (r.sla.na) h += `<p style="margin:2px 0;color:#999;font-size:12px">${lk('na', r.sla.na + ' resi')} belum bisa dinilai karena data SLA dari vendor belum lengkap.</p>`

  h += h3('2. Kendala dan retur')
  h += r.kendala.dibuka || r.retur
    ? `<p style="margin:4px 0;font-size:13px">${lk('kendala', r.kendala.dibuka + ' kendala')} tercatat, ${r.kendala.selesai} sudah selesai${r.kendala.rata != null ? ` (rata-rata ${hari(r.kendala.rata)})` : ''}. ${r.retur ? `${lk('retur', r.retur + ' paket')} retur.` : 'Tidak ada paket retur.'}</p>`
    : `<p style="margin:4px 0;font-size:13px">Tidak ada kendala atau retur bulan ini. 👍</p>`

  h += h3('3. Tujuan terbanyak')
  h += table(['Kota tujuan', 'Resi', 'Biaya kirim'], r.tujuan.map((t) => [esc(t.kota), lk('kota|' + t.kota, t.n), rp(t.b)]))

  if (r.pasar.hemat > 0) {
    h += h3(r.pasar.hemat > 0 ? `4. Hemat ${rp(r.pasar.hemat)} dibanding kurir lain` : '4. Dibanding kurir lain')
    if (r.pasar.hemat > 0) h += `<p style="margin:4px 0;font-size:13px">Untuk <b>${lk('pasar', r.pasar.n + ' resi')}</b>, harga Anda <b>${rp(r.pasar.cp)}</b>, sedangkan rata-rata tarif publish Lion Parcel, ID Express, dan Sicepat untuk layanan sejenis ke kota dan berat yang sama adalah <b>${rp(r.pasar.pub)}</b>. Anda hemat <b style="color:#1b7f3b">${rp(r.pasar.hemat)} (${r.pasar.pct})</b>.</p>`
    if (r.banding.length) h += `<p style="margin:8px 0 2px;color:#666;font-size:12px">Jika ${r.pasar.n} resi yang sama dikirim dengan tarif publish tiap kurir:</p>` + table(['Kelas', 'Kurir', 'Layanan', 'Resi', 'Tarif publish', 'Harga Anda', 'Hemat', 'Estimasi SLA', 'SLA aktual Anda'], r.banding.map((x) => { const a = r.vendors.find((v) => v.vendor === x.vendor); return [KELAS_LABEL[x.kelas], esc(x.vendor), esc(x.svc), lk(`b|${x.vendor}|${x.svc}|${x.kelas}`, x.n), rp(x.pub), rp(x.cp), (x.pub >= x.cp ? `<b style="color:#1b7f3b">${rp(x.pub - x.cp)} (${pct(x.pub - x.cp, x.pub)})</b>` : `<span style="color:#b00020">−${rp(x.cp - x.pub)}</span>`), slaTxt(x.sla), a && a.ok + a.late ? `${a.pct} tepat waktu` : '–'] }))
    h += `<p style="margin:2px 0;color:#999;font-size:11px">Kelas sejenis: Reguler (Lion Regpack, ID Express Reguler, Sicepat Reguler), Cepat (Lion Bosspack, Sicepat Best), Kargo (Lion Bigpack, ID Express iDtruck, Sicepat Gokil, Indah Cargo Darat/Laut). Tarif dan estimasi SLA publish resmi asal Jakarta (Indah Cargo dari cabang Tangerang) per kota tujuan (antar kota); perkiraan, asuransi tidak dihitung. SLA aktual = % paket Anda bulan ini yang sampai tepat waktu dengan kurir tersebut.${r.tidak ? ` ${lk('tidak', r.tidak + ' resi')} tidak ikut dibandingkan karena layanannya kosong di data vendor atau kota tujuannya tidak dilayani semua kurir sejenis.` : ''} Semua angka di bagian ini dan bagian saran memakai kumpulan resi yang sama.</p>`
  } else if (r.hematTotal > 0) {
    h += h3(`4. Hemat ${rp(r.hematTotal)} dibanding tarif publish`)
    h += `<p style="margin:2px 0 4px;color:#666;font-size:12px">Perbandingan harga Anda dengan tarif publish resmi vendor untuk ${lk('own', r.hematResi + ' resi')} pada layanan berikut. Tarif publish adalah perkiraan dari tarif resmi vendor; asuransi tidak dihitung.</p>`
    h += table(['Vendor', 'Layanan', 'Resi', 'Tarif publish', 'Harga Anda', 'Hemat'], [
      ...r.hemat.map((x) => [esc(x.vendor), esc(x.svc), lk(x.key, x.n), rp(x.pub), rp(x.cp), `<b style="color:#1b7f3b">${rp(x.pub - x.cp)}</b>`]),
      ...(r.hemat.length > 1 ? [['<b>Total</b>', '', `<b>${r.hematResi}</b>`, `<b>${rp(r.hematTotal + r.hemat.reduce((a, x) => a + x.cp, 0))}</b>`, `<b>${rp(r.hemat.reduce((a, x) => a + x.cp, 0))}</b>`, `<b style="color:#1b7f3b">${rp(r.hematTotal)} (${r.hematPct})</b>`]] : []),
    ])
  }

  if (r.saran?.length) {
    h += h3('5. Saran pilihan kurir untuk bulan depan')
    h += `<p style="margin:2px 0 4px;color:#666;font-size:12px">Dihitung dengan harga akun Anda di tiap kurir (sesuai kesepakatan harga dengan TANLOGSID) untuk resi bulan ini ke kota yang sama, kelas layanan sama.</p>`
    h += table(['Kota tujuan', 'Kelas', 'Resi', 'Sekarang', 'Disarankan', 'Perkiraan biaya', 'Selisih', 'Estimasi SLA'], r.saran.map((x) => [
      `<b>${esc(x.kota)}</b>`, KELAS_LABEL[x.kelas], lk(`s|${x.kota}|${x.kelas}`, x.n), `${esc(x.now)}<br><small style="color:#777">${rp(x.cp)}</small>`,
      `<b>${esc(x.alt)} ${esc(x.altSvc)}</b><br><small style="color:#1b7f3b">${x.why === 'hemat' ? 'lebih hemat' : 'lebih cepat'}</small>`, rp(x.altPrice),
      x.hemat > 0 ? `<b style="color:#1b7f3b">hemat ${rp(x.hemat)}</b>` : x.hemat < 0 ? `+${rp(-x.hemat)}` : 'sama',
      `${slaTxt(x.altSla)}<br><small style="color:#777">sekarang ${slaTxt(x.nowSla)}</small>`,
    ]))
    h += `<p style="margin:2px 0;color:#999;font-size:11px">Perkiraan dari tarif publish resmi × harga akun Anda; tarif final mengikuti kecamatan tujuan di Cek Ongkir portal. Hubungi tim TANLOGSID untuk mengubah kurir.</p>`
  }
  h += `<p style="margin-top:22px;color:#777;font-size:12px">Detail per resi dan unduhan Excel ada di portal: <a href="${portal}" style="color:${M}">${portal.replace(/^https:\/\//, '')}</a> (tab Rapor Bulanan; klik angka untuk melihat daftar resinya). Pertanyaan atau masukan? Balas email ini, tim TANLOGSID siap membantu.</p></div>`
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
