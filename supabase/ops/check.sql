-- Pemeriksaan hanya-baca: contoh "hemat" Desember per klien (harga klien ÷ faktor Cek Ongkir, faktor < 0,995).
begin read only;
with s as (
  select s.client_id, s.vendor, s.client_price cp,
    case when s.vendor='Sicepat' then case when upper(s.service) ~ 'GOKIL|CARGO|KARGO' then 'GOKIL' when upper(s.service) ~ 'BEST' then 'BEST' else 'REG' end
         else upper(regexp_replace(coalesce(s.service,''),'[^A-Za-z]','','g')) end k
  from public.shipments s where s.ship_date >= '2026-12-01' and s.client_id not like 'KTDEMO%')
select c.name, s.vendor, s.k, count(*) resi, sum(s.cp) harga_klien,
  sum(greatest(s.cp, round(s.cp / f.factor / 100) * 100)) publish, round(min(f.factor),3) faktor
from s join public.client_quote_factor f on f.client_id=s.client_id and f.vendor=s.vendor and f.service=s.k
join public.clients c on c.id=s.client_id
where f.factor < 0.995 and s.cp > 0
group by 1,2,3 order by 1,2,3;
commit;
