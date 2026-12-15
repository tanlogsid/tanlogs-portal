-- Pemeriksaan hanya-baca.
begin read only;
select received_at, file_name, status, left(note,120) from public.report_inbox order by received_at desc limit 6;
select ship_date, count(*) from public.shipments where vendor = 'Lion Parcel' and ship_date >= '2026-12-10' group by 1 order by 1 desc;
select count(*) filter (where client_price is null or client_price = 0) tanpa_harga, count(*) total from public.shipments where vendor='Lion Parcel' and ship_date >= '2026-12-01';
select kind, count(*), count(*) filter (where note ilike '%gagal%' or note ilike '%error%') err, max(at) from public.lion_api_log where at > now() - interval '24 hours' group by 1;
select key, value from public.app_settings where key in ('lion_api_on','idx_api_on');
select c.code, left(p.markup_note,60) from public.client_pricing p join public.clients c on c.id=p.client_id where c.code in ('KT100109','KT100110','KT100112');
commit;
