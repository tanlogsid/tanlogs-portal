-- Pemeriksaan hanya-baca: hasil SQL 0043 + 0044 (rapikan Lion), 2026-12-18.
begin read only;
select issue, count(*) from public.shipments where vendor = 'Lion Parcel' and issue is not null group by 1 order by 2 desc;
select service, count(*) from public.shipments where vendor = 'Lion Parcel' group by 1 order by 2 desc;
select count(*) as kota_huruf_kecil from public.shipments where vendor = 'Lion Parcel' and destination <> upper(destination);
select count(*) as riwayat_crrnfd from public.shipment_issues where vendor = 'Lion Parcel' and issue = 'Kurir pickup tidak tersedia';
select count(*) as kendala_terbuka from public.shipment_issues where resolved_at is null;
commit;
