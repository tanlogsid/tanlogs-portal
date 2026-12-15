-- Pemeriksaan hanya-baca.
begin read only;
select received_at, subject, sender, file_path from public.report_inbox order by received_at desc limit 4;
select name, created_at, (metadata->>'size') sz from storage.objects where bucket_id='vendor-reports' order by created_at desc limit 8;
select ship_date, count(*), min(created_at), max(created_at) from public.shipments where vendor='Lion Parcel' and ship_date>='2026-12-12' group by 1 order by 1;
commit;
