-- Pemeriksaan hanya-baca.
begin read only;
select ship_date, count(*) from public.shipments where vendor = 'Lion Parcel' and ship_date >= '2026-12-08' group by 1 order by 1 desc;
select max(created_at) terakhir_dibuat from public.shipments where vendor = 'Lion Parcel';
select date(created_at) tgl, status, count(*), count(awb) ada_stt from public.bookings where vendor = 'Lion Parcel' and created_at >= '2026-12-12' group by 1,2 order by 1 desc;
commit;
