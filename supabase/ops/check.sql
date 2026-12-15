-- Pemeriksaan hanya-baca.
begin read only;
select ship_date, count(*) from public.shipments where vendor = 'Lion Parcel' and ship_date >= '2026-12-13' group by 1 order by 1 desc;
select p.client_id, left(p.markup_note,70) from public.client_pricing p where p.client_id in ('KT100109','KT100110','KT100112');
commit;
