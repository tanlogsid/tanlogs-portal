// Pembanding "hemat" dengan kurir lain untuk layanan sejenis (perintah Bos 2026-12-15).
// Untuk tiap resi: tarif publish resmi Lion, ID Express, dan Sicepat ke kota dan berat yang sama, kelas layanan yang sama.
// Hanya tarif publish (data publik). Biaya vendor/PKS tidak pernah dipakai.
// Tarif Lion & Sicepat: tabel kota asal Jakarta (tarif-publik.js). ID Express: ratecard publish asal Jakarta Barat;
// karena resi tidak menyimpan kecamatan, dipakai tarif per kg tengah (median) kecamatan di kota tujuan.
import { lionTariff, sicepatTariff } from './tarif-publik.js'

export const KELAS_LABEL = { REG: 'Reguler', CEPAT: 'Cepat', KARGO: 'Kargo' }
// Kelas layanan dari vendor + kunci layanan (svcKey).
export const kelasOf = (vendor, key) => {
  if (vendor === 'Lion Parcel') return key === 'REGPACK' ? 'REG' : key === 'BOSSPACK' || key === 'VIPPACK' ? 'CEPAT' : key === 'BIGPACK' || key === 'JAGOPACK' ? 'KARGO' : null
  if (vendor === 'ID Express') return key === 'REGULER' || key === 'LITE' ? 'REG' : key === 'IDTRUCK' ? 'KARGO' : null
  if (vendor === 'Sicepat') return key === 'REG' ? 'REG' : key === 'BEST' ? 'CEPAT' : key === 'GOKIL' ? 'KARGO' : null
  return null
}
// Layanan pembanding tiap vendor per kelas.
const REP = {
  REG: [['Lion Parcel', 'REGPACK'], ['ID Express', 'r'], ['Sicepat', 'Reguler']],
  CEPAT: [['Lion Parcel', 'BOSSPACK'], ['Sicepat', 'Best']],
  KARGO: [['Lion Parcel', 'BIGPACK'], ['ID Express', 'c'], ['Sicepat', 'Gokil']],
}
export const REP_LABEL = { 'Lion Parcel|REGPACK': 'Regpack', 'ID Express|r': 'Reguler', 'Sicepat|Reguler': 'Reguler', 'Lion Parcel|BOSSPACK': 'Bosspack', 'Sicepat|Best': 'Best', 'Lion Parcel|BIGPACK': 'Bigpack', 'ID Express|c': 'iDtruck', 'Sicepat|Gokil': 'Gokil' }

const U = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const base = (v) => U(v).replace(/^(KOTA ADMINISTRASI|KOTA ADM|KABUPATEN|KAB|KOTA) /, '')
const tolKg = (w) => { const x = Number(w) || 0; return x <= 1.3 ? 1 : Math.ceil(Math.round((x - 0.3) * 100) / 100 - 1e-9) }

// Muat tabel publik asal Jakarta Barat dari folder /rates portal. get(path) -> Promise<json|null>.
// Hasil: { I, T } untuk tarif ID Express + { lion, sc } untuk estimasi SLA. Bagian yang gagal dimuat dibiarkan null.
export async function loadPublik(get, asal = 'JAKARTA BARAT') {
  const ok = (p) => new Promise((res) => res(get(p))).catch(() => null)
  const [I, LI, SI] = await Promise.all([ok('idx/idx.json'), ok('lion/idx.json'), ok('sc/idx.json')])
  const oi = I ? Math.max(0, I.o.findIndex((x) => x[0] === asal)) : 0
  const lc = LI?.k?.[asal]?.[0], si = Array.isArray(SI) ? SI.findIndex((x) => base(x) === base(asal)) : -1
  const [T, LO, SR, SG] = await Promise.all([I ? ok(`idx/o/${oi}.json`) : null, lc ? ok(`lion/o/${lc}.json`) : null, si >= 0 ? ok(`sc/r/${si}.json`) : null, si >= 0 ? ok(`sc/g/${si}.json`) : null])
  return { I, T, lion: LI && LO ? { I: LI, O: LO } : null, sc: SR ? { R: SR, G: SG } : null }
}

// Estimasi SLA publish [min, maks] hari per vendor/layanan pembanding ke kota tujuan (antar kota, tanpa forward).
const slaCache = new Map()
const rng = (a, b) => { const x = Number(a), y = Number(b); return x || y ? [x || y, y || x] : null }
function slaFor(vendor, svc, dst, P) {
  const ck = `${vendor}|${svc}|${base(dst)}`
  if (slaCache.has(ck)) return slaCache.get(ck)
  let out = null
  if (vendor === 'Lion Parcel' && P?.lion) {
    const d = U(dst), b = base(dst)
    const codes = [d, b, b + ' KAB', 'KOTA ' + b].flatMap((k) => P.lion.I.k[k] || [])
    for (const c of codes) { const e = P.lion.O[svc]?.[c]; if (e) { const m = String(e[0]).match(/(\d+)\D+(\d+)/); if (m) { out = rng(m[1], m[2]); break } } }
  } else if (vendor === 'Sicepat' && P?.sc) {
    const ks = Object.keys(P.sc.R).concat(Object.keys(P.sc.G?.d || {})).filter((x, i, a) => a.indexOf(x) === i && base(x) === base(dst))
    const dk = ks.find((x) => /^Kota/.test(x)) || ks[0]
    if (dk && svc === 'Gokil') { const g = P.sc.G?.d?.[dk]; const gi = g ? Object.values(g)[0] : null; if (gi != null) out = rng(P.sc.G.u[gi][3], P.sc.G.u[gi][4]) }
    else if (dk && P.sc.R[dk]) out = rng(P.sc.R[dk][3], P.sc.R[dk][4])
  } else if (vendor === 'ID Express' && P?.I && P?.T) {
    const b = base(dst), cnt = new Map()
    P.I.d.forEach((x, i) => { if (base(x[1]) === b) { const v = P.I.sla[P.T['s' + svc]?.[i]]; if (v) cnt.set(v, (cnt.get(v) || 0) + 1) } })
    const top = [...cnt].sort((p, q) => q[1] - p[1])[0]
    if (top) { const m = String(top[0]).match(/(\d+)(?:\D+(\d+))?/); if (m) out = rng(m[1], m[2] || m[1]) }
  }
  slaCache.set(ck, out)
  return out
}

// idx = hasil loadPublik() (atau { I, T }) atau null bila tidak tersedia.
const idxCache = new Map()
function idxPerKg(idx, city, key) {
  if (!idx?.I || !idx?.T) return null
  const ck = key + '|' + base(city)
  if (idxCache.has(ck)) return idxCache.get(ck)
  const b = base(city), v = []
  idx.I.d.forEach((x, i) => { if (base(x[1]) === b && idx.T[key]?.[i] > 0) v.push(idx.T[key][i]) })
  v.sort((p, q) => p - q)
  const m = v.length ? v[Math.floor((v.length - 1) / 2)] : null
  idxCache.set(ck, m)
  return m
}

function publishFor(vendor, svc, dst, w, idx) {
  if (vendor === 'Lion Parcel') return lionTariff({ svc, dst, w })?.price ?? null
  if (vendor === 'Sicepat') return sicepatTariff({ svc, dst, w })?.price ?? null
  if (vendor === 'ID Express') { const per = idxPerKg(idx, dst, svc); return per ? per * (svc === 'c' ? Math.max(10, tolKg(w)) : tolKg(w)) : null }
  return null
}

/**
 * ships: { vendor, client_price, destination, weight_kg, kelas } (kelas dari kelasOf).
 * Hasil: pasar = rata-rata publish semua vendor sejenis (hanya resi yang punya ≥2 pembanding),
 *        vendor = per vendor: resi yang bisa dibandingkan, total publish, total harga klien.
 */
export function pembanding(ships, idx) {
  const per = new Map(), pasar = { n: 0, pub: 0, cp: 0 }
  for (const s of ships) {
    const cp = Number(s.client_price) || 0, w = Number(s.weight_kg) || 0
    if (!cp || !w || !s.kelas || !s.destination) continue
    const got = []
    for (const [v, svc] of REP[s.kelas]) {
      const p = publishFor(v, svc, s.destination, w, idx)
      if (!p) continue
      got.push(p)
      const k = `${v}|${svc}`, g = per.get(k) ?? { vendor: v, svc: REP_LABEL[k], kelas: s.kelas, n: 0, pub: 0, cp: 0, smin: 0, smax: 0, sn: 0 }
      g.n++; g.pub += p; g.cp += cp
      const sl = slaFor(v, svc, s.destination, idx); if (sl) { g.smin += sl[0]; g.smax += sl[1]; g.sn++ }
      per.set(k, g)
    }
    if (got.length >= 2) { pasar.n++; pasar.pub += got.reduce((a, b) => a + b, 0) / got.length; pasar.cp += cp }
  }
  pasar.pub = Math.round(pasar.pub)
  // Estimasi SLA rata-rata per kurir (hari, dibulatkan) dari resi yang punya data SLA.
  for (const g of per.values()) g.sla = g.sn ? [Math.round(g.smin / g.sn), Math.round(g.smax / g.sn)] : null
  return { pasar, vendor: [...per.values()] }
}
