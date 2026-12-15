// Tarif publish resmi asal Jakarta (data publik): logika bersama untuk portal/admin (web/src/tariff.js)
// dan Edge Function rapor-bulanan (pembanding vendor lain). Tabel JSON disuntik lewat setTariffTables()
// karena Vite dan Deno memuat JSON dengan cara berbeda.
let LION_T = {}, SC_T = { reg: {}, gokil: {} }
export const setTariffTables = (lion, sc) => { LION_T = lion; SC_T = sc; SCX = null; DL = null }
const rp = (n) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID')
export const nDst = (v) => String(v ?? '').trim().toUpperCase().replace(/\bKAB\b\.?/g, 'KABUPATEN').replace(/\s+/g, ' ')
// Tarif publish resmi asal Jakarta: Lion "All Indonesia 1 Oktober 2026" dan Sicepat "Special Rate Reg, BEST & Gokil publish rate".
export const kgUp = (w) => Math.max(1, Math.ceil((Number(w) || 0) - 1e-9))
const LDST = (dst) => { const d = nDst(dst); return [d, d.replace(/ KABUPATEN$/, ' KAB'), d.replace(/^KOTA /, ''), d.replace(/^KAB(UPATEN)?\.? /, '') + ' KAB'] }
export function lionTariff(x) {
  const t = LION_T[String(x.svc ?? '').toUpperCase().replace(/\s+/g, '')]; if (!t) return null
  let bands = null; for (const k of LDST(x.dst)) if (t[k]) { bands = t[k]; break }
  if (!bands) return null
  const w = Number(x.w) || 0
  if (bands.length === 1 && !/-/.test(bands[0][0])) return { price: bands[0][1] * kgUp(w), how: `tarif Lion ${rp(bands[0][1])}/kg` }
  if (bands.length === 1) return { price: bands[0][1], how: 'tarif Lion (flat)' }
  // Bigpack: pita pertama (mis. 1-10 kg) harga flat, kg berikutnya × tarif per kg pita tempat berat itu berada.
  const rg = bands.map(([b, r]) => { const [lo, hi] = String(b).split('-').map(Number); return { lo, hi, r } }).sort((p, q) => p.lo - q.lo)
  const kg = kgUp(w), first = rg[0]
  if (kg <= first.hi) return { price: first.r, how: `tarif Lion ${first.lo}-${first.hi} kg flat` }
  const band = rg.find((q) => kg >= q.lo && kg <= q.hi) || rg[rg.length - 1]
  return { price: first.r + (kg - first.hi) * band.r, how: `tarif Lion ${rp(first.r)} + ${kg - first.hi} kg × ${rp(band.r)}` }
}
const sNorm = (v) => String(v ?? '').toLowerCase().replace(/kota administrasi|kabupaten|kab\.?|kota/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()
let SCX = null
const scKey = (dst) => {
  if (!SCX) { SCX = new Map(); for (const k of Object.keys(SC_T.reg).concat(Object.keys(SC_T.gokil))) { const n = sNorm(k), o = SCX.get(n); if (!o || /^Kota/.test(k)) SCX.set(n, k) } }
  const raw = String(dst ?? '').trim(); if (SC_T.reg[raw] || SC_T.gokil[raw]) return raw
  return SCX.get(sNorm(raw)) || null
}
export function sicepatTariff(x) {
  const k = scKey(x.dst); if (!k) return null
  const svc = String(x.svc ?? '').toLowerCase(), w = Number(x.w) || 0
  if (/gokil|cargo|kargo/.test(svc)) {
    let g = SC_T.gokil[k]; if (!g) return null
    if (!Array.isArray(g)) g = g[x.kec] || g._
    const [first, next, min] = g, kg = Math.max(min, kgUp(w))
    return { price: first + (kg - min) * next, how: `tarif Sicepat Gokil min ${min} kg` }
  }
  const r = SC_T.reg[k]; if (!r) return null
  const per = /best/.test(svc) ? r[2] : r[1]; if (!per) return null
  return { price: per * Math.max(r[0] || 1, kgUp(w)), how: `tarif Sicepat ${/best/.test(svc) ? 'Best' : 'Reguler'} ${rp(per)}/kg` }
}
// Daftar tujuan yang punya tarif resmi (untuk saran isian kota).
let DL = null
export const tariffDests = () => DL || (DL = [...new Set([...Object.values(LION_T).flatMap((t) => Object.keys(t)).map((k) => k.replace(/ KAB$/, ' (KAB)')), ...Object.keys(SC_T.reg)])].sort())
// Minipack dan Bigpack Fast tidak ditawarkan TANLOGS (user 2026-12-10/11).
export const lionSvc = () => Object.keys(LION_T).filter((k) => !['MINIPACK', 'BIGPACKFAST'].includes(k))
export const vendorTariff = (vendor, svc, dst, w) => (vendor === 'Lion Parcel' ? lionTariff({ svc, dst, w }) : vendor === 'Sicepat' ? sicepatTariff({ svc, dst, w }) : null)
