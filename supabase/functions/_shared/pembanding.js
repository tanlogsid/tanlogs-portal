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

// idx = { I: rates/idx/idx.json, T: rates/idx/o/<asal>.json } atau null bila tidak tersedia.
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
      const k = `${v}|${svc}`, g = per.get(k) ?? { vendor: v, svc: REP_LABEL[k], kelas: s.kelas, n: 0, pub: 0, cp: 0 }
      g.n++; g.pub += p; g.cp += cp; per.set(k, g)
    }
    if (got.length >= 2) { pasar.n++; pasar.pub += got.reduce((a, b) => a + b, 0) / got.length; pasar.cp += cp }
  }
  pasar.pub = Math.round(pasar.pub)
  return { pasar, vendor: [...per.values()] }
}
