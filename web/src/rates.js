// Tarif publish per area (asal pickup kecamatan → tujuan kecamatan/kelurahan), permintaan user 2026-12-10.
// Sumber: Lion "All Indonesia 1 Oktober 2026" (RATE CITY-CITY + DATA FORWARD RATE) dan Sicepat
// "Special Rate Reg, BEST & Gokil publish rate". File dipecah per kota di /rates/ dan dimuat saat dibutuhkan.
const C = {}
const getJ = (u) => (C[u] ||= fetch('/rates/' + u).then((r) => (r.ok ? r.json() : null)).catch(() => null))
const U = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const base = (v) => U(v).replace(/^(KOTA ADMINISTRASI|KOTA ADM|KABUPATEN|KAB|KOTA) /, '')
export const kgUp = (w) => Math.max(1, Math.ceil((Number(w) || 0) - 1e-9))
const rp = (n) => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID')
const lidx = () => getJ('lion/idx.json')
export const LPROD = { REGPACK: 'Regpack (reguler)', JAGOPACK: 'Jagopack (ekonomis)', BOSSPACK: 'Bosspack (cepat)', MINIPACK: 'Minipack', BIGPACK: 'Bigpack (kargo)', BIGPACKFAST: 'Bigpack Fast' }
export async function kotaList() { const i = await lidx(); return i ? Object.keys(i.k) : [] }
// Semua kecamatan/kelurahan di kota (bisa lebih dari satu kode kota Lion, mis. Bandung kota & kabupaten).
async function areaRows(kota) {
  const i = await lidx(); if (!i) return []
  const k = U(kota), b = base(kota), keys = Object.keys(i.k).filter((x) => x === k || x === b || base(x) === b)
  const c3 = [...new Set(keys.flatMap((x) => i.k[x]))]
  const lists = await Promise.all(c3.map((c) => getJ(`lion/a/${c}.json`).then((l) => (l || []).map((r) => ({ c3: c, kel: r[0], kec: r[1], kota: r[2], fo: r[3], fd: r[4], so: r[5], sd: r[6], ket: r[7], mask: r[8] })))))
  const all = lists.flat()
  return all.filter((r) => keys.includes(r.kota))
}
export async function kecList(kota) { return [...new Set((await areaRows(kota)).map((r) => r.kec))].sort() }
export async function kelList(kota, kec) { return [...new Set((await areaRows(kota)).filter((r) => r.kec === U(kec)).map((r) => r.kel).filter(Boolean))].sort() }
export async function findArea(kota, kec, kel) {
  const R = await areaRows(kota); if (!R.length) return null
  const kc = U(kec).replace(/^(KECAMATAN|KEC) /, ''), kl = U(kel).replace(/^(KELURAHAN|KEL|DESA) /, '')
  const inKec = kc ? R.filter((r) => r.kec === kc) : []
  return (kl && inKec.find((r) => r.kel === kl)) || inKec.find((r) => !r.kel) || inKec[0] || (kc ? null : R.find((r) => r.ket === 'KOTA') || R[0])
}
const sla = (s) => { const m = String(s || '').match(/(\d+)\D+(\d+)/); return m ? [Number(m[1]), Number(m[2])] : [0, 0] }
const slaTxt = (a, b) => (a[1] ? (a[0] === a[1] ? `${a[0]} hari` : `${a[0]}–${a[1]} hari`) : '')
const bandPrice = (bands, kg) => {
  if (bands.length === 1 && !/-/.test(bands[0][0])) return { price: bands[0][1] * kg, note: `${rp(bands[0][1])}/kg` }
  const rg = bands.map(([b, r]) => { const [lo, hi] = String(b).split('-').map(Number); return { lo, hi, r } }).sort((p, q) => p.lo - q.lo), first = rg[0]
  if (kg <= first.hi) return { price: first.r, note: `${first.lo}–${first.hi} kg flat ${rp(first.r)}` }
  const band = rg.find((q) => kg >= q.lo && kg <= q.hi) || rg[rg.length - 1]
  return { price: first.r + (kg - first.hi) * band.r, note: `${first.lo}–${first.hi} kg flat ${rp(first.r)}, berikutnya ${rp(band.r)}/kg` }
}
async function lionQuotes(o, d, kg) {
  const oa = await findArea(o.kota, o.kec, ''), da = await findArea(d.kota, d.kec, d.kel)
  if (!oa || !da) return { rows: [], err: !oa ? 'Asal tidak ditemukan di data Lion' : 'Tujuan tidak ditemukan di data Lion' }
  const oc = await getJ(`lion/o/${oa.c3}.json`); if (!oc) return { rows: [] }
  const i = await lidx(), rows = []
  i.p.forEach((p, bit) => {
    const e = oc[p]?.[da.c3]; if (!e || !(da.mask & (1 << bit))) return
    const k = kgUp(kg), bp = bandPrice(e.slice(1), k), fwdKg = (oa.fo || 0) + (da.fd || 0), fwd = fwdKg * k
    const s0 = sla(e[0]), so = sla(oa.so), sd = sla(da.sd), tot = [s0[0] + so[0] + sd[0], s0[1] + so[1] + sd[1]]
    const notes = [`Tarif ${bp.note}`]
    if (fwd) notes.push(`forward ${rp(fwdKg)}/kg (${da.fd ? 'tujuan ' + da.ket : ''}${oa.fo ? (da.fd ? ', ' : '') + 'asal pickup' : ''})`)
    const bands = e.slice(1), terms = [bands.length > 1 || /-/.test(bands[0][0]) ? `Berat ${bands[0][0].replace('-', '–')} kg dihitung flat, selanjutnya per kg` : 'Dihitung per kg']
    if (fwd) terms.push(`Termasuk biaya forward${da.fd ? ' ke area ' + da.ket : ''}${oa.fo ? ' dan dari area pickup' : ''}`)
    rows.push({ terms, vendor: 'Lion Parcel', svc: p, label: LPROD[p] || p, kg: k, base: Math.round(bp.price), fwd, pub: Math.round(bp.price + fwd), sla: slaTxt(tot), slaParts: `kota–kota ${slaTxt(s0) || '–'}${sd[1] ? ', forward tujuan ' + slaTxt(sd) : ''}${so[1] ? ', forward asal ' + slaTxt(so) : ''}`, notes, area: `${da.kel ? da.kel + ', ' : ''}${da.kec}, ${da.kota}` })
  })
  return { rows, oa, da }
}
async function scQuotes(o, d, kg) {
  const ori = await getJ('sc/idx.json'); if (!ori) return { rows: [] }
  const oi = ori.findIndex((x) => base(x) === base(o.kota)); if (oi < 0) return { rows: [], err: 'Kota asal belum dilayani tarif Sicepat' }
  const [R, G] = await Promise.all([getJ(`sc/r/${oi}.json`), getJ(`sc/g/${oi}.json`)])
  const cand = Object.keys(R || {}).concat(Object.keys(G?.d || {})).filter((x, i, a) => a.indexOf(x) === i && base(x) === base(d.kota))
  const kc = U(d.kec)
  // Kota & kabupaten bernama sama (mis. Bandung): pilih yang punya kecamatan tujuan.
  const dk = cand.find((x) => G?.d?.[x] && Object.keys(G.d[x]).some((k) => U(k) === kc)) || cand.find((x) => /^Kota/.test(x)) || cand[0]
  if (!dk) return { rows: [] }
  const rows = [], k = kgUp(kg), r = R?.[dk]
  if (r) {
    const [mn, best, reg, s1, s2] = r, kk = Math.max(mn || 1, k)
    if (reg) rows.push({ vendor: 'Sicepat', svc: 'REG', label: 'Reguler', kg: kk, base: reg * kk, fwd: 0, pub: reg * kk, sla: slaTxt([+s1, +s2]), slaParts: '', notes: [`Tarif ${rp(reg)}/kg, minimal ${mn || 1} kg`], terms: [`Per kg, minimal ${mn || 1} kg`], area: dk })
    if (best) rows.push({ vendor: 'Sicepat', svc: 'BEST', label: 'Best (besok sampai)', kg: kk, base: best * kk, fwd: 0, pub: best * kk, sla: slaTxt([+s1, +s2]), slaParts: '', notes: [`Tarif ${rp(best)}/kg, minimal ${mn || 1} kg`], terms: [`Per kg, minimal ${mn || 1} kg`], area: dk })
  }
  const gk = G?.d?.[dk]; const gi = gk && (Object.entries(gk).find(([kn]) => U(kn) === kc)?.[1] ?? null)
  if (gi != null) { const [first, next, mn, s1, s2] = G.u[gi], kk = Math.max(mn, k); rows.push({ vendor: 'Sicepat', svc: 'GOKIL', label: 'Gokil (kargo)', kg: kk, base: first + (kk - mn) * next, fwd: 0, pub: first + (kk - mn) * next, sla: slaTxt([+s1, +s2]), slaParts: '', notes: [`${mn} kg pertama ${rp(first)}, berikutnya ${rp(next)}/kg, minimal ${mn} kg`], terms: [`Kargo, minimal ${mn} kg`], area: `${d.kec}, ${dk}` }) }
  return { rows }
}
export async function publishQuotes(o, d, kg) {
  const [L, Sc] = await Promise.all([lionQuotes(o, d, kg), scQuotes(o, d, kg)])
  return { rows: [...L.rows, ...Sc.rows], errs: [L.err, Sc.err].filter(Boolean), lion: L }
}
// Syarat & ketentuan yang ditampilkan di Cek Ongkir / Kalkulator.
export const TERMS = {
  umum: ['Berat ditagih = yang lebih besar antara berat aktual dan berat volume (P × L × T ÷ 6.000), dibulatkan ke atas per kg.', 'Harga di sini adalah perkiraan sesuai harga akun Anda; tagihan final mengikuti berat dan data di resi serta invoice.', 'Asuransi opsional: 0,3% dari nilai barang (ditagih terpisah, tidak dihitung dalam cashback).', 'SLA adalah estimasi hari kerja sejak paket diproses vendor, belum termasuk hari libur, force majeure, dan kendala alamat.', 'Paket wajib dikemas dengan baik; isi dan nilai barang wajib diisi dengan benar.'],
  'Lion Parcel': ['Total = tarif kota–kota (per kg atau per pita berat) + biaya forward per kg bila asal/tujuan di luar jangkauan kota (keterangan "TERUSAN").', 'Bigpack: pita berat pertama dihitung flat, kg berikutnya per kg.', 'SLA total = SLA kota–kota + SLA forward (asal dan tujuan).'],
  Sicepat: ['Reguler dan Best: tarif per kg dengan minimal berat sesuai tujuan. Gokil (kargo): harga kg pertama sesuai minimal berat (umumnya 10 kg), lalu per kg.', 'Packing kayu: (P+5) + (L+5) + (T+5) × Rp1.300, minimum Rp14.672 (ketentuan Sicepat).', 'Ganti rugi tanpa asuransi maksimal 10× ongkir atau harga barang (diambil yang terendah), maksimal Rp1.000.000; dokumen maksimal Rp50.000. Dengan asuransi maksimal Rp50.000.000.', 'Klaim: kehilangan total maksimal 14 hari kalender, kehilangan sebagian 2 hari kalender, kerusakan 2 hari kerja.', 'Barang berbahaya dan barang terlarang (narkotika, senjata, emas/logam mulia, uang tunai, makanan mudah busuk, hewan, dll.) tidak diterima.'],
  'ID Express': ['Tarif ID Express dihitung dari riwayat kiriman ke kota yang sama (belum ada tabel tarif resmi per kecamatan).'],
}
