-- Pemeriksaan hanya-baca.
begin read only;
select vendor, service, count(*), min(factor), max(factor) from public.client_quote_factor group by 1,2 order by 1,2;
select id, name, status, pic_email is not null as ada_email from public.clients where id not like 'KTDEMO%' order by id;
select vendor, service, count(*), sum(client_price) from public.shipments where ship_date>='2026-11-01' and ship_date<'2026-12-01' group by 1,2 order by 1,2;
select vendor, service, count(*) from public.shipments where ship_date>='2026-12-01' group by 1,2 order by 1,2;
select k.publish_rate, count(*), sum(k.base_rate), sum(s.client_price) from public.shipment_costs k join public.shipments s using(awb) where s.ship_date>='2026-12-01' group by 1;
select column_name from information_schema.columns where table_name='shipments' and table_schema='public';
select column_name from information_schema.columns where table_name='clients' and table_schema='public';
commit;
