-- Aturan harga HKM Group (GRP02) baru, perintah user 2026-12-12, berlaku untuk resi Lion Parcel sejak 1 Desember 2026.
-- Rate     : A = ceil100(rate ÷ 90%), ditagih A ÷ 80% (tanpa pembulatan)
-- Forward  : B = ceil100(forward ÷ 90%), ditagih ceil100(B ÷ 80%)
-- Resi yang sudah ada di invoice TERBIT (bukan Draft/Dibatalkan/Direvisi) tidak diubah.
-- Aman dijalankan ulang (hasilnya sama).
begin;

update public.client_pricing
   set markup_note = '10% dari harga jual (Lion Parcel: rate kirim dan forward terpisah, pembulatan Rp100)'
 where client_id in (select id from public.clients where group_id = 'GRP02');

create temp table hkm_calc on commit drop as
with base as (
  select s.awb, s.client_id, s.client_price as old_price, c.vendor_cost, c.rate_kirim rk, c.forward_fee fw,
         exists (select 1 from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
                  where l.awb = s.awb and i.status not in ('Draft', 'Dibatalkan', 'Direvisi')) as locked
    from public.shipments s join public.shipment_costs c on c.awb = s.awb
   where s.client_id in (select id from public.clients where group_id = 'GRP02')
     and s.vendor = 'Lion Parcel' and s.ship_date >= date '2026-12-01'
     and c.special_rule_hkm and (coalesce(c.rate_kirim, 0) > 0 or coalesce(c.forward_fee, 0) > 0)
), ab as (
  select *, ceil(round(coalesce(rk, 0) / 0.9, 2) / 100) * 100 as a,
            ceil(round(coalesce(fw, 0) / 0.9, 2) / 100) * 100 as b
    from base
)
select *, round(a / 0.8) as ra, ceil(round(b / 0.8, 2) / 100) * 100 as rb from ab;

update public.shipments s
   set client_price = (h.ra + h.rb)::bigint, updated_at = now()
  from hkm_calc h
 where s.awb = h.awb and not h.locked and s.client_price <> (h.ra + h.rb)::bigint;

update public.shipment_costs c
   set markup_rate = 0.1, cashback_rate = 0.2, profit_cut_rate = 0,
       our_price = (h.a + h.b)::bigint, titipan = (h.ra + h.rb - h.a - h.b)::bigint,
       cashback_cut = 0, profit = h.a + h.b - coalesce(h.vendor_cost, 0), updated_at = now()
  from hkm_calc h
 where c.awb = h.awb and not h.locked;

-- Laporan
select count(*) filter (where not locked)                        as resi_dihitung_ulang,
       count(*) filter (where not locked and old_price <> ra + rb) as harga_berubah,
       sum(ra + rb - old_price) filter (where not locked)         as selisih_total,
       count(*) filter (where locked)                             as resi_di_invoice_terbit
  from hkm_calc;
select h.awb, string_agg(distinct i.invoice_no, ', ') as invoice
  from hkm_calc h join public.invoice_lines l on l.awb = h.awb join public.invoices i on i.id = l.invoice_id
 where h.locked and i.status not in ('Draft', 'Dibatalkan', 'Direvisi')
 group by h.awb order by h.awb;
select distinct i.invoice_no as draft_berisi_resi_ini
  from hkm_calc h join public.invoice_lines l on l.awb = h.awb join public.invoices i on i.id = l.invoice_id
 where i.status = 'Draft';

commit;
