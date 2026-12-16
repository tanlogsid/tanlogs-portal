// Tarif publish per area (asal pickup kecamatan → tujuan kecamatan/kelurahan), permintaan user 2026-12-10.
// Sumber: Lion "All Indonesia 1 Oktober 2026" (RATE CITY-CITY + DATA FORWARD RATE) dan Sicepat
// "Special Rate Reg, BEST & Gokil publish rate". File dipecah per kota di /rates/ dan dimuat saat dibutuhkan.
const C = {}
const getJ = (u) => (C[u] ||= fetch('/rates/' + u).then((r) => (r.ok ? r.json() : null)).catch(() => null))
const U = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const base = (v) => U(v).replace(/^(KOTA ADMINISTRASI|KOTA ADM|KABUPATEN|KAB|KOTA) /, '')
export const kgUp = (w) => Math.max(1, Math.ceil((Number(w) || 0) - 1e-9))
// Toleransi 0,30 kg (S&K Lion & ID Express): 0–1,30 = 1 kg, 1,31–2,30 = 2 kg, dst.
export const tolKg = (w) => { const x = Number(w) || 0; return x <= 1.3 ? 1 : Math.ceil(Math.round((x - 0.3) * 100) / 100 - 1e-9) }
const rp = (n) => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID')
const lidx = () => getJ('lion/idx.json')
export const LPROD = { VIPPACK: 'Vippack (sameday/udara)', REGPACK: 'Regpack (reguler)', JAGOPACK: 'Jagopack (ekonomis)', BOSSPACK: 'Bosspack (cepat)', BIGPACK: 'Bigpack (kargo)' }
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
// Berat volume per layanan (user 2026-12-11): kargo (ID Express iDtruck, Lion Bigpack & Jagopack, Sicepat Gokil) P×L×T ÷ 4.000, lainnya ÷ 6.000.
// kg boleh angka (berat dasar sama untuk semua layanan) atau { n: dasar ÷6000, c: dasar ÷4000 }.
const kgOf = (kg, cargo) => (kg && typeof kg === 'object' ? (cargo ? kg.c : kg.n) : kg)
export const isCargoSvc = (vendor, svc) => /BIGPACK|JAGOPACK|GOKIL|IDTRUCK|KARGO|CARGO|TRUCK/i.test(`${vendor || ''} ${svc || ''}`)
async function lionQuotes(o, d, kg0) {
  const oa = await findArea(o.kota, o.kec, ''), da = await findArea(d.kota, d.kec, d.kel)
  if (!oa || !da) return { rows: [], err: !oa ? 'Asal tidak ditemukan di data Lion' : 'Tujuan tidak ditemukan di data Lion' }
  const oc = await getJ(`lion/o/${oa.c3}.json`); if (!oc) return { rows: [] }
  const i = await lidx(), rows = []
  const errs = []
  i.p.forEach((p, bit) => {
    const e = oc[p]?.[da.c3]; if (!e || !(da.mask & (1 << bit))) return
    if (p === 'MINIPACK' || p === 'BIGPACKFAST') return // tidak ditawarkan TANLOGS (user 2026-12-10/11)
    const big = /^BIGPACK/.test(p), kg = kgOf(kg0, big || /^JAGOPACK/.test(p)), tk = tolKg(kg)
    if (big && tk > 100) return errs.push(`${LPROD[p] || p}: maksimal 100 kg per STT, pecah jadi beberapa STT`)
    if (p === 'VIPPACK' && tk > 10) return errs.push('Vippack: maksimal 10 kg')
    // Bigpack minimal 10 kg.
    const k = big ? Math.max(10, tk) : tk, bp = bandPrice(e.slice(1), k), fwdKg = (oa.fo || 0) + (da.fd || 0), fwd = fwdKg * tk // forward × berat dibulatkan tanpa minimum 10 kg (sesuai file PKS)
    const s0 = sla(e[0]), so = sla(oa.so), sd = sla(da.sd), tot = [s0[0] + so[0] + sd[0], s0[1] + so[1] + sd[1]]
    const notes = [`Tarif ${bp.note}`]
    if (fwd) notes.push(`forward ${rp(fwdKg)}/kg (${da.fd ? 'tujuan ' + da.ket : ''}${oa.fo ? (da.fd ? ', ' : '') + 'asal pickup' : ''})`)
    const bands = e.slice(1), terms = [bands.length > 1 || /-/.test(bands[0][0]) ? `Berat ${bands[0][0].replace('-', '–')} kg dihitung flat, selanjutnya per kg` : 'Dihitung per kg']
    terms.push(big ? 'Kargo minimal 10 kg, maksimal 100 kg per STT' : 'Berat dibulatkan dengan toleransi 0,30 kg (1,30 kg = 1 kg; 1,31 kg = 2 kg)')
    if (fwd) terms.push(`Termasuk biaya forward${da.fd ? ' ke area ' + da.ket : ''}${oa.fo ? ' dan dari area pickup' : ''}`)
    rows.push({ terms, vendor: 'Lion Parcel', svc: p, label: LPROD[p] || p, kg: k, raw: kg, base: Math.round(bp.price), fwd, pub: Math.round(bp.price + fwd), sla: slaTxt(tot), slaParts: `kota–kota ${slaTxt(s0) || '–'}${sd[1] ? ', forward tujuan ' + slaTxt(sd) : ''}${so[1] ? ', forward asal ' + slaTxt(so) : ''}`, notes, area: `${da.kel ? da.kel + ', ' : ''}${da.kec}, ${da.kota}` })
  })
  return { rows, oa, da, err: errs.join(' · ') || undefined }
}
async function scQuotes(o, d, kg0) {
  const ori = await getJ('sc/idx.json'); if (!ori) return { rows: [] }
  const oi = ori.findIndex((x) => base(x) === base(o.kota)); if (oi < 0) return { rows: [], err: 'Kota asal belum dilayani tarif Sicepat' }
  const [R, G] = await Promise.all([getJ(`sc/r/${oi}.json`), getJ(`sc/g/${oi}.json`)])
  const cand = Object.keys(R || {}).concat(Object.keys(G?.d || {})).filter((x, i, a) => a.indexOf(x) === i && base(x) === base(d.kota))
  const kc = U(d.kec)
  // Kota & kabupaten bernama sama (mis. Bandung): pilih yang punya kecamatan tujuan.
  const dk = cand.find((x) => G?.d?.[x] && Object.keys(G.d[x]).some((k) => U(k) === kc)) || cand.find((x) => /^Kota/.test(x)) || cand[0]
  if (!dk) return { rows: [] }
  const rows = [], k = kgUp(kgOf(kg0, false)), r = R?.[dk]
  if (r) {
    const [mn, best, reg, s1, s2] = r, kk = Math.max(mn || 1, k)
    if (reg) rows.push({ vendor: 'Sicepat', svc: 'REG', label: 'Reguler', kg: kk, raw: kgOf(kg0, false), base: reg * kk, fwd: 0, pub: reg * kk, sla: slaTxt([+s1, +s2]), slaParts: '', notes: [`Tarif ${rp(reg)}/kg, minimal ${mn || 1} kg`], terms: [`Per kg, minimal ${mn || 1} kg`], area: dk })
    if (best) rows.push({ vendor: 'Sicepat', svc: 'BEST', label: 'Best (besok sampai)', kg: kk, raw: kgOf(kg0, false), base: best * kk, fwd: 0, pub: best * kk, sla: slaTxt([+s1, +s2]), slaParts: '', notes: [`Tarif ${rp(best)}/kg, minimal ${mn || 1} kg`], terms: [`Per kg, minimal ${mn || 1} kg`], area: dk })
  }
  const gk = G?.d?.[dk]; const gi = gk && (Object.entries(gk).find(([kn]) => U(kn) === kc)?.[1] ?? null)
  if (gi != null) { const [first, next, mn, s1, s2] = G.u[gi], kk = Math.max(mn, kgUp(kgOf(kg0, true))); rows.push({ vendor: 'Sicepat', svc: 'GOKIL', label: 'Gokil (kargo)', kg: kk, raw: kgOf(kg0, true), base: first + (kk - mn) * next, fwd: 0, pub: first + (kk - mn) * next, sla: slaTxt([+s1, +s2]), slaParts: '', notes: [`${mn} kg pertama ${rp(first)}, berikutnya ${rp(next)}/kg, minimal ${mn} kg`], terms: [`Kargo, minimal ${mn} kg`], area: `${d.kec}, ${dk}` }) }
  return { rows }
}
// ID Express: ratecard publish resmi (Regular, Lite 1 Okt 2026; Cargo 15 Apr 2026) per kota asal → kecamatan tujuan.
// PKS resmi = publish × 0,70 (Regular) / × 0,85 (Lite, Cargo), sesuai file "Rate PKS diskon" dari user 2026-12-11.
export const IDX_PKS = { REGULER: 0.7, LITE: 0.85, IDTRUCK: 0.85 }
async function idxQuotes(o, d, kg0) {
  const I = await getJ('idx/idx.json'); if (!I) return { rows: [] }
  const pick = (names, kota) => { const k = U(kota), b = base(kota); return names.findIndex((n) => U(n) === k) >= 0 ? names.findIndex((n) => U(n) === k) : names.findIndex((n) => U(n) === 'KOTA ' + b) >= 0 ? names.findIndex((n) => U(n) === 'KOTA ' + b) : names.findIndex((n) => base(n) === b) }
  const oi = pick(I.o.map((x) => x[0]), o.kota); if (oi < 0) return { rows: [], err: 'Kota asal belum dilayani tarif ID Express' }
  const kc = U(d.kec).replace(/^(KECAMATAN|KEC) /, ''), b = base(d.kota)
  const cand = I.d.map((x, i) => [x, i]).filter(([x]) => base(x[1]) === b)
  const hit = (kc && (cand.find(([x]) => U(x[0]) === kc && U(x[1]) === U(d.kota)) || cand.find(([x]) => U(x[0]) === kc))) || null
  if (!hit) return { rows: [], err: kc ? 'Kecamatan tujuan tidak ada di tarif ID Express' : '' }
  const T = await getJ(`idx/o/${oi}.json`); if (!T) return { rows: [] }
  const di = hit[1], rows = []
  for (const [key, svc, label, mn] of [['r', 'Reguler', 'Reguler', 1], ['l', 'Lite', 'Lite (ekonomis)', 1], ['c', 'iDtruck', 'iDtruck (kargo)', 10]]) {
    const per = T[key][di]; if (!per) continue
    const kg = kgOf(kg0, key === 'c'), tk = tolKg(kg)
    if (key === 'l' && Number(kg) > 0.3) continue // Lite hanya untuk paket maksimal 300 gram (user 2026-12-11)
    const kk = Math.max(mn, tk), s = I.sla[T['s' + key][di]] || ''
    rows.push({ vendor: 'ID Express', svc, label, kg: kk, raw: kg, base: per * kk, fwd: 0, pub: per * kk, sla: s ? s.replace('-', '–') + ' hari' : '', slaParts: '', notes: [`Tarif ${rp(per)}/kg${mn > 1 ? `, minimal ${mn} kg` : ''}`], terms: [mn > 1 ? `Kargo per kg, minimal ${mn} kg` : key === 'l' ? 'Lite: khusus paket maksimal 300 gram' : 'Per kg', 'Berat dibulatkan dengan toleransi 0,30 kg (1,30 kg = 1 kg; 1,31 kg = 2 kg)'], area: `${hit[0][0]}, ${hit[0][1]}` })
  }
  return { rows }
}
// SLA ID Express dari ratecard resmi (hari maksimum), untuk performa SLA per resi (user 2026-12-12).
export async function idxSla(oKota, dKota, dKec, svc) {
  const r = await idxQuotes({ kota: oKota }, { kota: dKota, kec: dKec }, 0.2).catch(() => null)
  const row = (r?.rows || []).find((x) => (/truck|cargo|kargo/i.test(svc) ? x.svc === 'iDtruck' : /lite/i.test(svc) ? x.svc === 'Lite' : x.svc === 'Reguler'))
  const m = String(row?.sla || '').match(/(\d+)\D*(\d+)?/)
  return m ? Number(m[2] || m[1]) : null
}
// Indah Cargo (vendor baru, perintah Bos 2026-12-16): Cargo Darat & Cargo Laut, tarif publish per kg dari cabang Tangerang
// (file Quotation Indah Cargo, hanya kolom Harga; biaya vendor after diskon tidak pernah ada di file publik).
// S&K Indah: berat volume P × L × T ÷ 5.000 (dipilih Bos, bukan ÷4.000), toleransi 0,3 kg, minimal berat per tujuan
// (kolom Varian, mis. ">10" = minimal 10 kg), packing kayu wajib di atas 30 kg = (P + L + T) ÷ 3 × Rp3.500.
export const INDAH = 'Indah Cargo'
export const INDAH_SVC = { D: 'Cargo Darat', L: 'Cargo Laut' }
// Asal yang dilayani: barang dibawa/di-pickup ke cabang Indah Tangerang, jadi hanya asal Jabodetabek.
const INDAH_ASAL = /^(JAKARTA|TANGERANG|BEKASI|DEPOK|BOGOR)/
export const indahPacking = (p, l, t) => (p > 0 && l > 0 && t > 0 ? Math.round(((p + l + t) / 3) * 3500) : 0)
async function indahQuotes(o, d, kg0) {
  if (o.kota && !INDAH_ASAL.test(base(o.kota))) return { rows: [] }
  const T = await getJ('indah/rates.json'); if (!T) return { rows: [] }
  const k = U(d.kota), b = base(d.kota), key = T.k[k] ? k : Object.keys(T.k).find((x) => base(x) === b)
  const slot = key && T.k[key]; if (!slot) return { rows: [] }
  const kc = U(d.kec).replace(/^(KECAMATAN|KEC) /, '')
  const raw = kg0 && typeof kg0 === 'object' ? (kg0.i ?? kg0.c) : kg0, act = kg0 && typeof kg0 === 'object' ? Number(kg0.act) || 0 : Number(kg0) || 0
  const dim = (kg0 && kg0.dim) || [], pk = act > 30 ? indahPacking(...dim) : 0
  const rows = []
  for (const via of ['D', 'L']) {
    const m = slot[via]; if (!m) continue
    const i = kc && m[kc] != null ? m[kc] : m._; if (i == null) continue
    const [mn, s1, s2, per] = T.u[i], tk = tolKg(raw), kk = Math.max(mn, tk), base0 = per * kk
    const terms = [`Kargo per kg, minimal ${mn} kg`, 'Berat volume P × L × T ÷ 5.000; pembulatan toleransi 0,3 kg', 'Dikirim dari cabang Indah Cargo Tangerang']
    if (act > 30) terms.push(pk ? `Wajib packing kayu (di atas 30 kg): (P + L + T) ÷ 3 × Rp3.500 = ${rp(pk)}, sudah termasuk` : 'Wajib packing kayu (di atas 30 kg): isi P × L × T agar biayanya ikut dihitung')
    terms.push('Belum termasuk biaya karantina, biaya terusan, dan handling surcharge')
    rows.push({ vendor: INDAH, svc: INDAH_SVC[via], label: INDAH_SVC[via], kg: kk, raw, base: base0, fwd: 0, pk, pub: base0 + pk, sla: slaTxt([s1, s2]), slaParts: '', notes: [`Tarif ${rp(per)}/kg, minimal ${mn} kg${m[kc] == null ? ' (tarif kota)' : ''}`], terms, area: `${kc && m[kc] != null ? d.kec + ', ' : ''}${key}` })
  }
  return { rows }
}
export async function publishQuotes(o, d, kg) {
  const [L, Sc, Ix, Ic] = await Promise.all([lionQuotes(o, d, kg), scQuotes(o, d, kg), idxQuotes(o, d, kg), indahQuotes(o, d, kg).catch(() => ({ rows: [] }))])
  return { rows: [...L.rows, ...Sc.rows, ...Ix.rows, ...Ic.rows], errs: [L.err, Sc.err, Ix.err].filter(Boolean), lion: L }
}
// Pembulatan berat ID Express (S&K resmi): toleransi 0,30 kg, 0–1,30 = 1 kg, 1,31–2,30 = 2 kg, dst.
export const idxKg = (w) => tolKg(w)
// Syarat & ketentuan yang ditampilkan di Cek Ongkir / Kalkulator.
export const TERMS = {
  umum: ['Berat ditagih = yang lebih besar antara berat aktual dan berat volume. Berat volume = P × L × T ÷ 6.000, kecuali layanan kargo (ID Express iDtruck, Lion Bigpack & Jagopack, Sicepat Gokil) ÷ 4.000 dan Indah Cargo (Cargo Darat & Cargo Laut) ÷ 5.000. Dibulatkan per layanan.', 'Harga di sini adalah perkiraan sesuai harga akun Anda; tagihan final mengikuti berat dan data di resi serta invoice.', 'Asuransi opsional: 0,3% dari nilai barang (ditagih terpisah, tidak dihitung dalam cashback).', 'SLA adalah estimasi hari kerja sejak paket diproses vendor, belum termasuk hari libur, force majeure, dan kendala alamat.', 'Paket wajib dikemas dengan baik; isi dan nilai barang wajib diisi dengan benar.'],
  'Lion Parcel': [
    'Berat ditagih = yang lebih besar antara berat aktual dan berat volume (P × L × T ÷ 6.000; Bigpack dan Jagopack ÷ 4.000).',
    'Pembulatan berat untuk semua layanan Lion (toleransi 0,30 kg): 1,30 kg dibulatkan ke 1 kg, mulai 1,31 kg dibulatkan ke 2 kg, dan seterusnya.',
    'Total = tarif kota–kota (per kg atau per pita berat) + biaya forward per kg bila asal/tujuan di luar jangkauan kota (keterangan "TERUSAN"). SLA total = SLA kota–kota + SLA forward (asal dan tujuan).',
    { t: 'Batas per layanan', l: [
      'VIPPACK: pengiriman cepat/sameday antarkota dan antarpulau via udara, maksimal 10 kg.',
      'REGPACK: pengiriman reguler domestik, estimasi 2–3 hari (tidak termasuk Minggu dan hari libur nasional).',
      'BIGPACK: paket kargo minimal 10 kg, maksimal 100 kg per STT. Pita berat pertama dihitung flat, kg berikutnya per kg.',
      'INTERPACK (internasional): maksimal 30 kg per STT (berat aktual atau volume); untuk Singapura dan Malaysia salah satu sisi maksimal 100 cm.',
    ] },
    { t: 'Barang terlarang & Dangerous Goods', l: [
      'Ditolak: barang berbahaya/mudah meledak, narkotika/obat terlarang, barang curian, serta barang berharga tertentu (uang logam, perhiasan, batu mulia, binatang/tanaman hidup, barang antik) kecuali diatur khusus.',
      'Dangerous Goods mengikuti aturan IATA, IMO, dan UN Number, serta wajib melampirkan MSDS sesuai kelas dan jalur kirim (udara/darat/laut).',
    ] },
    { t: 'Pengemasan, asuransi & klaim', l: [
      'Gunakan kemasan layak (kardus, bubble wrap, lakban) atau packing kayu standar bila perlu (kayu pinus/sengon 130 × 9 × 1,5 cm, paku beton 3–5 cm).',
      'Tersedia asuransi Non Premi dan Premi.',
      'Klaim barang rusak atau hilang pada REGPACK diajukan maksimal 7 hari setelah paket diterima.',
      'INTERPACK: wajib melampirkan foto paket; identitas penerima dapat diminta untuk verifikasi; proses customs clearance dapat memengaruhi waktu tempuh dan meminta dokumen tambahan.',
    ] },
  ],
  'Indah Cargo': [
    'Cargo Darat (Sumatra, Jawa, Bali, NTB) dan Cargo Laut (Kalimantan, Sulawesi, Maluku, Nusa Tenggara, Papua, kepulauan): tarif per kg dari cabang Indah Cargo Tangerang, minimal berat sesuai tujuan (umumnya 10 kg).',
    'Berat volume untuk paket kemasan besar: P × L × T (cm) ÷ 5.000. Pembulatan berat: kelebihan di atas 0,3 kg dibulatkan ke atas.',
    'Harga belum termasuk biaya karantina, biaya terusan, dan handling surcharge.',
    'Berat di atas 30 kg dan/atau barang mudah pecah wajib packing kayu: (P + L + T) ÷ 3 × Rp3.500.',
    'Ganti rugi barang hilang tanpa asuransi: 10× ongkos kirim, maksimal Rp1.000.000. Dengan asuransi (premi dari nilai barang), penggantian sesuai harga barang, maksimal Rp1.000.000.000.',
    'Estimasi waktu (lead time) sesuai tujuan; Cargo Laut umumnya 1–4 minggu.',
  ],
  Sicepat: ['Reguler dan Best: tarif per kg dengan minimal berat sesuai tujuan. Gokil (kargo): harga kg pertama sesuai minimal berat (umumnya 10 kg), lalu per kg.', 'Packing kayu: (P+5) + (L+5) + (T+5) × Rp1.300, minimum Rp14.672 (ketentuan Sicepat).', 'Ganti rugi tanpa asuransi maksimal 10× ongkir atau harga barang (diambil yang terendah), maksimal Rp1.000.000; dokumen maksimal Rp50.000. Dengan asuransi maksimal Rp50.000.000.', 'Klaim: kehilangan total maksimal 14 hari kalender, kehilangan sebagian 2 hari kalender, kerusakan 2 hari kerja.', 'Barang berbahaya dan barang terlarang (narkotika, senjata, emas/logam mulia, uang tunai, makanan mudah busuk, hewan, dll.) tidak diterima.'],
  'ID Express': [
    'Pembulatan berat ID Express (toleransi 0,30 kg): 0–1,30 kg = 1 kg; 1,31–2,30 kg = 2 kg; 2,31–3,30 kg = 3 kg; dan seterusnya. Berat volume (P × L × T ÷ 6.000; iDtruck/kargo ÷ 4.000) tetap dibandingkan dengan berat aktual.',
    'Tarif mengikuti ratecard publish resmi ID Express per kecamatan tujuan: Reguler per kg (1 Oktober 2026), Lite khusus paket maksimal 300 gram (1 Oktober 2026), iDtruck/kargo per kg minimal 10 kg (15 April 2026).',
    'Ganti rugi tanpa asuransi: nilai barang atau 10× ongkir, diambil yang terendah, maksimal Rp1.000.000. Dengan asuransi maksimal Rp250.000.000.',
    'Klaim wajib disertai video unboxing atau foto barang, dan tidak diterima bila barang sudah diterima lebih dari 3 hari kalender. Penggantian paling lambat 14 hari kerja setelah dokumen lengkap dan investigasi selesai.',
    'ID Express hanya mengganti kerugian akibat kelalaian karyawan/agennya. Tidak bertanggung jawab atas kerusakan karena kemasan pengirim yang tidak sempurna, kelalaian penjual, atau paket yang ditahan Bea Cukai/pihak berwenang.',
    'Tidak melayani pengiriman multikoli. Pengirim wajib mengisi identitas pengirim, penerima, dan isi barang dengan benar.',
    { t: 'Standar kemasan', l: [
      'Pengirim bertanggung jawab atas kemasan yang layak dan aman; tempel label penanganan khusus (misalnya fragile) bila perlu.',
      'Dilarang memakai kontainer foam (expanded polystyrene) kecuali dengan wadah kokoh/disetujui ID Express, termasuk benda medis. Dilarang memakai wet ice sebagai pendingin.',
      'Baterai kering: disusun paralel dan dilapisi bubble wrap (kecuali lithium-ion), tiap susunan diberi pemisah non-konduktif, diberi label, packing kayu, hanya lewat jalur darat.',
      'Elektronik, komputer/laptop/komponen, mesin/otomotif: kemasan asli, dilapisi plastik, styrofoam/bubble wrap 3–6 cm, kotak disegel metode H-taping, packing kayu. Handphone kurang dari 6 unit per alamat tujuan tidak wajib packing kayu.',
      'Pecah belah: setiap ruang diberi peredam, bubble wrap/busa polyester, kotak disegel H-taping, packing kayu.',
      'Barang tajam/runcing: bubble wrap/busa polyester, kotak disegel H-taping, packing kayu.',
      'Barang kecil dalam jumlah banyak: dibungkus goni atau wadah kokoh, disegel H-taping.',
      'Botol cairan (maks 100 ml): dibungkus plastik, tutup disegel rapat dan divakum, bubble wrap minimal 3 lapis dilakban menyeluruh; boleh ditambah kardus dengan peredam.',
      'Sampel klinis: hanya tujuan Pulau Jawa lewat jalur darat, dikemas 4 lapis (wadah kedap air primer, bahan penyerap, wadah kedap air sekunder, kemasan luar kokoh).',
    ] },
    { t: 'Wajib packing kayu', l: [
      'Baterai; komputer atau komponennya; handphone 6 unit atau lebih per alamat tujuan; mesin atau benda otomotif; sepeda full set belum dirakit, jari-jari/rims atau frame; barang pecah belah; kaca; tabung fluorescent, lampu neon, x-ray dan segala jenis penerangan; kontainer foam; benda tajam/runcing; barang berat dengan dimensi tertentu.',
      'Ketentuan packing kayu: dikemas sesuai ketentuan isi, memakai kayu, setiap sudut memakai three-way corner, dan barang wajib diasuransikan.',
    ] },
    { t: 'Barang berbahaya (Dangerous Goods)', l: [
      'Identifikasi, klasifikasi, pengemasan, label, dan perizinan barang berbahaya adalah tanggung jawab pengirim.',
      'Contoh: bahan peledak (kembang api, petasan, amunisi); cairan mudah terbakar (bahan bakar, cat minyak, parfum/cologne, pelarut); gas bertekanan (aerosol, cat semprot, pemantik, cartridge CO2); korosif (pembersih, aki, produk bermerkuri); lain-lain (peralatan kimia dan P3K, makanan cepat basi, dry ice, baterai lithium, mesin pembakaran dalam).',
    ] },
    { t: 'Barang yang dilarang dikirim', l: [
      'Barang mudah meledak/terbakar, obat terlarang, minuman keras, dan barang yang dilarang pihak berwajib.',
      'Perhiasan dan barang berharga (emas, perak, berlian, dan lainnya).',
      'Binatang dan tumbuhan hidup, hasil olahan satwa/tumbuhan dilindungi, dan bagian hewan langka yang diawetkan.',
      'Barang ilegal: organ manusia, barang curian, alat judi, senjata api, senjata tajam, airsoft gun.',
      'Uang tunai dan dokumen berharga: cek, warkat pos, kartu pos, buku nikah/paspor/ijazah asli, dokumen tender, giro, efek, obligasi, saham, sertifikat, tiket pesawat, B/L, L/C, kartu kredit, BPKB asli.',
      'Barang cetakan/rekaman yang melanggar kesusilaan atau mengganggu keamanan dan ketertiban umum.',
      'Bahan berbahaya dan beracun (B3) yang membahayakan kurir: bahan kimia mudah terbakar/meledak, iritan, beracun, cairan korosif.',
    ] },
    { t: 'Tidak diterima untuk tujuan internasional', l: [
      'Tujuan kantor pos militer; uang dan surat berharga setara kas; organ tubuh manusia/hewan; bahan peledak (kecuali Divisi 1.4 ke Kanada, Jerman, Perancis, Jepang, UEA, Inggris); senjata dan komponennya tanpa izin; makanan mudah busuk; hewan dan tanaman hidup/mati tanpa izin; tiket undian/alat judi; materi pornografi; limbah berbahaya termasuk jarum suntik dan limbah klinis; barang terlarang menurut hukum internasional/negara tujuan; produk basah, lengket, atau berbau tajam; satwa dilindungi.',
    ] },
    'Dengan menyerahkan barang ke ID Express, pengirim dianggap telah membaca dan menyetujui seluruh syarat dan ketentuan ID Express.',
  ],
}
