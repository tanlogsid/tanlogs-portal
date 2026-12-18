// Kendala Lion Parcel (aturan Bos 2026-12-18). HANYA status berikut yang dihitung kendala:
//   DEX (gagal antar), CNX (batal), NON STI, Shortland, Misroute, STT Adjusted / STT Remove / Truck STT Remove.
// Status Lion lain = masih dalam perjalanan: kendala otomatis Lion yang lama dihapus (kendala isian manual tetap).
// Pengecualian sementara (belum dikonfirmasi Bos): retur, hilang, rusak, klaim, scrap tetap dicatat sebagai kendala.
// Dipakai bersama oleh portal (impor laporan Lion) dan Edge Function Lion (webhook / sinkron).
const KENDALA = {
  DEX: 'Gagal antar, diulang',
  CNX: 'Dibatalkan', CSTCNC: 'Dibatalkan', ADMCNC: 'Dibatalkan',
  'NON STI': 'Belum ter-scan di hub (NON STI)',
  SHORTLAND: 'Paket tidak tiba di kota tujuan (shortland)',
  MISROUTE: 'Salah arah (misroute)',
  'STT ADJUSTED': 'STT disesuaikan (STT adjusted)',
  'STT REMOVE': 'STT dicabut dari muatan (STT remove)',
  'TRUCK STT REMOVE': 'STT dicabut dari truk (truck STT remove)',
}
const TETAP = { RTS: 'Retur ke pengirim', RTSHQ: 'Retur ke HQ Lion Parcel', MISSING: 'Paket hilang', DAMAGE: 'Paket rusak', SCRAP: 'Paket dimusnahkan (scrap)', CLAIM: 'Klaim' }
// Ejaan lain dari laporan/API: "NON-STI", "NONSTI", "MISS-ROUTE", "MISS ROUTE", "STT-REMOVE", "TRUCK_STT_REMOVE" …
export const lionCode = (v) => String(v ?? '').toUpperCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/^NONSTI$/, 'NON STI').replace(/^MISS ?ROUTE$/, 'MISROUTE')
// Label kendala untuk status Lion; undefined = bukan kendala (masih dalam perjalanan).
export const lionKendala = (code) => { const c = lionCode(code); return KENDALA[c] ?? TETAP[c] }
// Semua label yang pernah ditulis otomatis dari status Lion (termasuk aturan lama sebelum 2026-12-18).
const LAMA = ['Kurir pickup tidak tersedia', 'Ditahan di hub tujuan', 'Di luar area antar', 'Salah kirim kota (misroute)', 'Paket belum ditemukan di kota tujuan', 'Paket belum diterima hub', 'Data booking salah', 'Dikeluarkan dari muatan', 'Dibatalkan / ditolak', 'Alamat dikoreksi (reroute), lanjut STT baru', 'Retur ke HQ Lion Parcel (terkirim)', 'Dibatalkan, paket kembali ke pengirim', 'Retur, paket kembali ke pengirim']
const AUTO = new Set([...Object.values(KENDALA), ...Object.values(TETAP), ...LAMA])
export const isLionAutoIssue = (s) => !!s && (AUTO.has(s) || /^Gagal antar, diulang/.test(s))
// Kendala baru setelah status Lion terakhir: label kendala, atau null (hapus kendala otomatis), atau kendala lama bila isian manual.
export const lionIssueAfter = (code, oldIssue) => lionKendala(code) ?? (isLionAutoIssue(oldIssue) ? null : oldIssue ?? null)
