-- Pemeriksaan hanya-baca.
begin read only;
select o3, d3, product, w_from, w_to, flat, rate from public.lion_pks_rate where product in ('REGPACK','JAGOPACK','BOSSPACK') and o3 = 'CGK' and d3 = 'BDO' order by product, w_from limit 12;
select product, kota, kec, fwd_origin, fwd_dest from public.lion_pks_fwd where c3 in ('CGK','BDO') and (kec ilike 'kebon jeruk' or kec ilike 'andir') limit 10;
select account, count(*) from public.lion_tariff group by 1;
commit;
