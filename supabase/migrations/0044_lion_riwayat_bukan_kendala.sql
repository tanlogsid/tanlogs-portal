-- 0044 Hapus riwayat "kendala" Lion yang menurut aturan Bos (2026-12-18) bukan kendala, supaya laporan pagi,
-- email kendala Trilion, rapor bulanan klien, evaluasi vendor, dan tab Kendala tidak menghitungnya.
-- Jalankan SETELAH 0043. Kendala yang dihitung tetap: DEX, CNX, NON STI, Shortland, Misroute, STT Adjusted/Remove,
-- retur, hilang, rusak, klaim. Kendala isian manual tidak disentuh.
begin;
delete from public.shipment_issues
 where vendor = 'Lion Parcel'
   and issue in ('Kurir pickup tidak tersedia', 'Ditahan di hub tujuan', 'Di luar area antar',
     'Paket belum diterima hub', 'Data booking salah', 'Alamat dikoreksi (reroute), lanjut STT baru')
   and resolved_at is not null;
commit;
-- Cek: harus 0
select count(*) as sisa from public.shipment_issues where vendor = 'Lion Parcel' and issue = 'Kurir pickup tidak tersedia';
