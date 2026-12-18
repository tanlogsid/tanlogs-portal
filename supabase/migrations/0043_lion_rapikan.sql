-- 0043 Rapikan data resi Lion Parcel (perintah Bos 2026-12-18). Aman dijalankan berulang.
-- 1) Layanan dan kota tujuan Lion ditulis huruf besar (Regpack/REGPACK, Jakarta/JAKARTA jadi satu ejaan).
-- 2) Kendala Lion hanya: DEX, CNX, NON STI, Shortland, Misroute, STT Adjusted / STT Remove / Truck STT Remove.
--    Kendala otomatis Lion lain yang lama (mis. "Kurir pickup tidak tersedia") dihapus karena paketnya masih dalam
--    perjalanan. Riwayatnya tetap ada di shipment_issues (ditutup otomatis oleh trigger). Kendala isian manual tidak disentuh.
begin;

update public.shipments set service = upper(trim(service)), updated_at = now()
 where vendor = 'Lion Parcel' and service is not null and service <> upper(trim(service));

update public.shipments set destination = upper(trim(destination)), updated_at = now()
 where vendor = 'Lion Parcel' and destination is not null and destination <> upper(trim(destination));

-- Label lama yang artinya sama dengan kendala Bos: ganti ke label baru.
update public.shipments set issue = 'Salah arah (misroute)', updated_at = now()
 where vendor = 'Lion Parcel' and issue = 'Salah kirim kota (misroute)';
update public.shipments set issue = 'Paket tidak tiba di kota tujuan (shortland)', updated_at = now()
 where vendor = 'Lion Parcel' and issue = 'Paket belum ditemukan di kota tujuan';
update public.shipments set issue = 'STT dicabut dari muatan (STT remove)', updated_at = now()
 where vendor = 'Lion Parcel' and issue in ('Dikeluarkan dari muatan', 'Dibatalkan / ditolak');

-- Bukan kendala menurut aturan Bos: hapus.
update public.shipments set issue = null, updated_at = now()
 where vendor = 'Lion Parcel' and issue in ('Kurir pickup tidak tersedia', 'Ditahan di hub tujuan', 'Di luar area antar',
   'Paket belum diterima hub', 'Data booking salah', 'Alamat dikoreksi (reroute), lanjut STT baru');

update public.shipment_issues set resolution = 'Bukan kendala menurut aturan Lion baru (masih dalam perjalanan)'
 where vendor = 'Lion Parcel' and resolution = 'Kendala ditutup' and issue = 'Kurir pickup tidak tersedia'
   and resolved_at > now() - interval '10 minutes';

commit;

-- Cek hasil:
select issue, count(*) from public.shipments where vendor = 'Lion Parcel' and issue is not null group by 1 order by 2 desc;
select service, count(*) from public.shipments where vendor = 'Lion Parcel' group by 1 order by 2 desc;
