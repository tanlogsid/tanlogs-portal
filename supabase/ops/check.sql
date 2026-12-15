-- Pemeriksaan hanya-baca.
begin read only;
select ship_date, count(*), max(created_at) dibuat_terakhir from public.shipments where vendor = 'Lion Parcel' and ship_date >= '2026-12-10' group by 1 order by 1 desc;
select created_at, action, left(target, 80), left(detail::text, 200) from public.audit_log where action like 'import.%' order by created_at desc limit 6;
commit;
