-- Pemeriksaan hanya-baca.
begin read only;
select received_at at time zone 'Asia/Jakarta' wib, file_name, status, processed_at at time zone 'Asia/Jakarta' diproses, left(note,160) from public.report_inbox order by received_at desc limit 4;
select ship_date, count(*) from public.shipments where vendor='Lion Parcel' and ship_date>='2026-12-12' group by 1 order by 1;
commit;
