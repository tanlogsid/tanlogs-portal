// Pembanding kurir untuk rapor bulanan (perintah Bos 2026-12-15).
// 1) "Hemat dibanding kurir lain": untuk tiap resi, tarif publish resmi Lion, ID Express, dan Sicepat
//    ke kota dan berat yang sama, kelas layanan yang sama (Reguler / Cepat / Kargo), plus estimasi SLA publish.
// 2) "Saran pilihan kurir": per kota tujuan + kelas, harga AKUN klien di kurir lain (tarif publish × faktor
//    harga akun dari aturan Master Klien, sama dengan Cek Ongkir) dibanding harga yang sekarang ditagihkan.
// Hanya tarif publish (data publik) dan faktor harga akun klien sendiri. Biaya vendor/PKS/margin tidak pernah dipakai.
// Asal Jakarta (Lion CGK, Sicepat & ID Express asal Jakarta Barat). Resi tidak menyimpan kecamatan, jadi tarif
// ID Express = median per kg kecamatan di kota tujuan, Lion = tarif antar kota (tanpa forward), Sicepat = tarif kota.
import { lionTariff, sicepatTariff } from './tarif-publik.js'

export const KELAS_LABEL = { REG: 'Reguler', CEPAT: 'Cepat', KARGO: 'Kargo' }
// Kelas layanan dari vendor + kunci layanan (svcKey).
export const kelasOf = (vendor, key) => {
  if (vendor === 'Lion Parcel') return key === 'REGPACK' ? 'REG' : key === 'BOSSPACK' || key === 'VIPPACK' ? 'CEPAT' : key === 'BIGPACK' || key === 'JAGOPACK' ? 'KARGO' : null
  if (vendor === 'ID Express') return key === 'REGULER' || key === 'LITE' ? 'REG' : key === 'IDTRUCK' ? 'KARGO' : null
  if (vendor === 'Sicepat') return key === 'REG' ? 'REG' : key === 'BEST' ? 'CEPAT' : key === 'GOKIL' ? 'KARGO' : null
  if (vendor === 'Indah Cargo') return 'KARGO' // Cargo Darat & Cargo Laut (Bos 2026-12-16: sekelas Bigpack/iDtruck/Gokil)
  return null
}
// Layanan pembanding tiap vendor per kelas: [vendor, kode tarif, kunci faktor harga akun (client_quote_factor.service), label]
const REP = {
  REG: [['Lion Parcel', 'REGPACK', 'REGPACK', 'Regpack'], ['ID Express', 'r', 'REGULER', 'Reguler'], ['Sicepat', 'Reguler', 'REG', 'Reguler']],
  CEPAT: [['Lion Parcel', 'BOSSPACK', 'BOSSPACK', 'Bosspack'], ['Sicepat', 'Best', 'BEST', 'Best']],
  KARGO: [['Lion Parcel', 'BIGPACK', 'BIGPACK', 'Bigpack'], ['ID Express', 'c', 'IDTRUCK', 'iDtruck'], ['Sicepat', 'Gokil', 'GOKIL', 'Gokil'], ['Indah Cargo', 'I', 'CARGODARAT', 'Cargo']],
}

const U = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const base = (v) => U(v).replace(/^(KOTA ADMINISTRASI|KOTA ADM|KABUPATEN|KAB|KOTA) /, '').replace(/ (KABUPATEN|KAB|KOTA)$/, '')
const tolKg = (w) => { const x = Number(w) || 0; return x <= 1.3 ? 1 : Math.ceil(Math.round((x - 0.3) * 100) / 100 - 1e-9) }
const r100 = (x) => Math.round(x / 100) * 100
const tc = (s) => String(s).toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase())

// Nama tujuan di resi ditulis bebas (nama kota Lion, singkatan, "Bogor Kab"). Diseragamkan ke nama kota/kabupaten resmi.
const ALIAS = {
  JAKARTA: 'JAKARTA PUSAT', MAKASAR: 'MAKASSAR', JOGJAKARTA: 'YOGYAKARTA', JOGJA: 'YOGYAKARTA', JOGYAKARTA: 'YOGYAKARTA', SOLO: 'SURAKARTA',
  TIMIKA: 'MIMIKA', CIKARANG: 'BEKASI|K', 'BANDUNG SELATAN': 'BANDUNG|K', LOMBOK: 'MATARAM', PURWOKERTO: 'BANYUMAS', LAMPUNG: 'BANDAR LAMPUNG',
  'TANJUNG SELOR': 'BULUNGAN', 'GUNUNG SITOLI': 'GUNUNGSITOLI', 'TANJUNG PANDAN': 'BELITUNG', 'PANGKALAN BUN': 'KOTAWARINGIN BARAT', MAUMERE: 'SIKKA',
  'TANJUNG BALAI KARIMUN': 'KARIMUN', SIDIKALANG: 'DAIRI', 'LABUHAN BATU': 'LABUHANBATU', 'AEK GODANG': 'PADANG LAWAS UTARA', SILANGIT: 'TAPANULI UTARA',
  'DENPASAR KOTA': 'DENPASAR', PANGKALPINANG: 'PANGKAL PINANG', 'PALANGKA RAYA': 'PALANGKARAYA', 'BAU BAU': 'BAUBAU',
}
const cityCache = new Map()
export function resolveCity(dst, P) {
  const raw = U(dst); if (!raw) return null
  if (cityCache.has(raw)) return cityCache.get(raw)
  let kab = /^(KABUPATEN|KAB) | (KABUPATEN|KAB)$/.test(raw) && !/^KOTA /.test(raw), name = base(raw)
  const a = ALIAS[name]; if (a) { const [n, k] = a.split('|'); name = n; if (k) kab = true }
  const K = P?.lion?.I?.k
  if (K && !K[name]) {
    // Nama kota versi Lion (mis. "BANDUNG SELATAN") → kode kota Lion → nama kota resmi pertama dengan kode itu.
    const c3 = Object.entries(P.lion.I.c || {}).find(([, v]) => U(v) === name)?.[0]
    const hit = c3 && Object.keys(K).find((k) => K[k].includes(c3))
    if (hit) name = hit
  }
  const out = { name, kab }
  cityCache.set(raw, out)
  return out
}

// Muat tabel publik asal Jakarta Barat dari folder /rates portal. get(path) -> json atau Promise<json|null>.
export async function loadPublik(get, asal = 'JAKARTA BARAT') {
  const ok = (p) => new Promise((res) => res(get(p))).catch(() => null)
  const [I, LI, SI, IC] = await Promise.all([ok('idx/idx.json'), ok('lion/idx.json'), ok('sc/idx.json'), ok('indah/rates.json')])
  const oi = I ? Math.max(0, I.o.findIndex((x) => x[0] === asal)) : 0
  const lc = LI?.k?.[asal]?.[0], si = Array.isArray(SI) ? SI.findIndex((x) => base(x) === base(asal)) : -1
  const [T, LO, SR, SG] = await Promise.all([I ? ok(`idx/o/${oi}.json`) : null, lc ? ok(`lion/o/${lc}.json`) : null, si >= 0 ? ok(`sc/r/${si}.json`) : null, si >= 0 ? ok(`sc/g/${si}.json`) : null])
  return { I, T, lion: LI && LO ? { I: LI, O: LO } : null, sc: SR ? { R: SR, G: SG } : null, indah: IC || null }
}

const rng = (a, b) => { const x = Number(a), y = Number(b); return x || y ? [x || y, y || x] : null }
const lionC3 = (c, P, svc) => { const L = P?.lion?.I?.k?.[c.name] || []; const ok = L.filter((x) => P.lion.O[svc]?.[x]); return (c.kab && ok.length > 1 ? ok.find((x) => U(P.lion.I.c[x]) !== c.name) : ok.find((x) => U(P.lion.I.c[x]) === c.name)) || ok[0] || null }
const scKeyOf = (c, P) => { if (!P?.sc) return null; const ks = Object.keys(P.sc.R).concat(Object.keys(P.sc.G?.d || {})).filter((x, i, a) => a.indexOf(x) === i && base(x) === c.name); return (c.kab ? ks.find((x) => /^Kab/.test(x)) : ks.find((x) => /^Kota/.test(x))) || ks[0] || null }
const idxRows = (c, P) => { const out = []; P?.I?.d?.forEach((x, i) => { if (base(x[1]) === c.name) out.push(i) }); return out }

// Tarif publish + estimasi SLA [min, maks] hari satu layanan pembanding ke kota tujuan.
const qCache = new Map()
function quote(vendor, svc, c, w, P) {
  const ck = `${vendor}|${svc}|${c.name}|${c.kab}|${w}`
  if (qCache.has(ck)) return qCache.get(ck)
  let price = null, sla = null
  if (vendor === 'Lion Parcel') {
    const c3 = P?.lion ? lionC3(c, P, svc) : null
    if (c3) { price = lionTariff({ svc, dst: P.lion.I.c[c3], w })?.price ?? null; const m = String(P.lion.O[svc][c3][0]).match(/(\d+)\D+(\d+)/); if (m) sla = rng(m[1], m[2]) }
    if (!price) price = lionTariff({ svc, dst: c.name, w })?.price ?? null
  } else if (vendor === 'Sicepat') {
    const k = scKeyOf(c, P)
    price = sicepatTariff({ svc, dst: k || (c.kab ? 'Kab. ' : 'Kota ') + tc(c.name), w })?.price ?? null
    if (k && svc === 'Gokil') { const g = P.sc.G?.d?.[k]; const gi = g ? Object.values(g)[0] : null; if (gi != null) sla = rng(P.sc.G.u[gi][3], P.sc.G.u[gi][4]) } else if (k && P.sc.R[k]) sla = rng(P.sc.R[k][3], P.sc.R[k][4])
  } else if (vendor === 'ID Express' && P?.I && P?.T) {
    const rows = idxRows(c, P), v = rows.map((i) => P.T[svc]?.[i]).filter((x) => x > 0).sort((a, b) => a - b)
    const per = v.length ? v[Math.floor((v.length - 1) / 2)] : null
    if (per) price = per * (svc === 'c' ? Math.max(10, tolKg(w)) : tolKg(w))
    const cnt = new Map(); rows.forEach((i) => { const s = P.I.sla[P.T['s' + svc]?.[i]]; if (s) cnt.set(s, (cnt.get(s) || 0) + 1) })
    const top = [...cnt].sort((p, q) => q[1] - p[1])[0]; if (top) { const m = String(top[0]).match(/(\d+)(?:\D+(\d+))?/); if (m) sla = rng(m[1], m[2] || m[1]) }
  } else if (vendor === 'Indah Cargo' && P?.indah) {
    // Tarif kota (baris cabang) Cargo Darat, bila tidak ada median kecamatan; bila tidak ada Darat, Cargo Laut. Asal cabang Tangerang.
    const key = Object.keys(P.indah.k).find((k) => base(k) === c.name), m = key && P.indah.k[key]
    const slot = m && (m.D || m.L)
    if (slot) {
      const ids = slot._ != null ? [slot._] : Object.values(slot), us = ids.map((i) => P.indah.u[i]).sort((a, b) => a[3] - b[3]), u = us[Math.floor((us.length - 1) / 2)]
      price = u[3] * Math.max(u[0], tolKg(w)); sla = rng(u[1], u[2])
    }
  }
  const out = { price, sla }
  qCache.set(ck, out)
  return out
}
const avgSla = (g) => (g.sn ? [Math.round(g.smin / g.sn), Math.round(g.smax / g.sn)] : null)
export const slaTxt = (s) => (s ? (s[0] === s[1] ? s[0] : s[0] + '–' + s[1]) + ' hari' : '–')

/**
 * ships:   { awb, client_id, vendor, service, client_price, destination, weight_kg, kelas }
 * factors: client_quote_factor milik klien (harga akun ÷ tarif publish, dari aturan Master Klien)
 * Hasil:
 *  Semua bagian memakai kumpulan resi yang sama: resi yang tarifnya ada di semua kurir sejenis.
 *  pasar  = harga klien vs rata-rata publish semua kurir sejenis
 *  vendor = per kurir pembanding: resi, total publish, total harga klien, estimasi SLA, daftar resi
 *  saran  = per kota tujuan + kelas: kurir lain yang lebih hemat / lebih cepat dengan harga akun klien
 */
export function pembanding(ships, P, factors = []) {
  const per = new Map(), pasar = { n: 0, pub: 0, cp: 0, awbs: [] }, rute = new Map()
  const fx = new Map(factors.map((f) => [`${f.client_id}|${f.vendor}|${f.service}`, Number(f.factor)]))
  for (const s of ships) {
    const cp = Number(s.client_price) || 0, w = Number(s.weight_kg) || 0
    if (!cp || !w || !s.kelas || !s.destination) continue
    const c = resolveCity(s.destination, P); if (!c) continue
    // Satu kumpulan resi untuk semua bagian (pilihan Bos 2026-12-15 "Samakan semua"):
    // resi hanya dihitung bila SEMUA kurir sejenis punya tarif publish ke kota & berat itu.
    const qs = REP[s.kelas].map(([v, svc, fkey, label]) => ({ v, fkey, label, q: quote(v, svc, c, w, P) }))
    if (qs.some((x) => !x.q.price)) continue
    const rk = `${c.name}|${s.kelas}`
    const R = rute.get(rk) ?? { kota: c.name, kelas: s.kelas, n: 0, cp: 0, awbs: [], used: new Map(), alt: new Map() }
    R.n++; R.cp += cp; R.awbs.push(s.awb); R.used.set(s.vendor, (R.used.get(s.vendor) || 0) + 1)
    for (const { v, fkey, label, q } of qs) {
      const k = `${v}|${label}|${s.kelas}`
      const g = per.get(k) ?? { vendor: v, svc: label, kelas: s.kelas, n: 0, pub: 0, cp: 0, smin: 0, smax: 0, sn: 0, awbs: [] }
      g.n++; g.pub += q.price; g.cp += cp; g.awbs.push(s.awb)
      if (q.sla) { g.smin += q.sla[0]; g.smax += q.sla[1]; g.sn++ }
      per.set(k, g)
      // Harga akun klien di kurir ini (aturan Master Klien lewat faktor Cek Ongkir).
      const a = R.alt.get(k) ?? { vendor: v, svc: label, n: 0, price: 0, smin: 0, smax: 0, sn: 0, ok: true }
      // Indah Cargo belum punya faktor harga akun: semua klien = harga publish (Bos 2026-12-16).
      const f = fx.get(`${s.client_id}|${v}|${fkey}`) ?? (v === 'Indah Cargo' ? 1 : undefined)
      if (f) { a.n++; a.price += Math.max(100, r100(q.price * f)); if (q.sla) { a.smin += q.sla[0]; a.smax += q.sla[1]; a.sn++ } } else a.ok = false
      R.alt.set(k, a)
    }
    rute.set(rk, R)
    pasar.n++; pasar.pub += qs.reduce((t, x) => t + x.q.price, 0) / qs.length; pasar.cp += cp; pasar.awbs.push(s.awb)
  }
  pasar.pub = Math.round(pasar.pub)
  for (const g of per.values()) g.sla = avgSla(g)

  // Saran: rute dengan ≥ 2 resi. Kurir sekarang = kurir terbanyak di rute itu.
  const saran = []
  for (const R of rute.values()) {
    if (R.n < 2) continue
    const now = [...R.used].sort((a, b) => b[1] - a[1])[0][0]
    const alts = [...R.alt.values()].filter((a) => a.ok && a.n === R.n).map((a) => ({ ...a, sla: avgSla(a) }))
    const curSla = [...R.alt.values()].filter((a) => a.vendor === now).map((a) => avgSla(a))[0] ?? null
    let best = null, why = ''
    for (const a of alts) {
      if (a.vendor === now) continue
      const hemat = R.cp - a.price, slower = curSla && a.sla ? a.sla[1] - curSla[1] : 0
      if (hemat >= Math.max(5000, R.cp * 0.05) && slower <= 1 && (!best || hemat > R.cp - best.price)) { best = a; why = 'hemat' }
    }
    if (!best && curSla) for (const a of alts) {
      if (a.vendor === now || !a.sla) continue
      if (a.sla[1] <= curSla[1] - 1 && a.price <= R.cp * 1.05 && (!best || a.sla[1] < best.sla[1])) { best = a; why = 'cepat' }
    }
    if (best) saran.push({ kota: R.kota, kelas: R.kelas, n: R.n, cp: R.cp, now, nowSla: curSla, alt: best.vendor, altSvc: best.svc, altPrice: best.price, altSla: best.sla, hemat: R.cp - best.price, why, awbs: R.awbs })
  }
  saran.sort((a, b) => b.hemat - a.hemat)
  return { pasar, vendor: [...per.values()], saran: saran.slice(0, 8) }
}
