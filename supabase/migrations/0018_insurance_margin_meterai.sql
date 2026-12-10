-- 0018: Aturan asuransi & e-Meterai (keputusan user 2026-12-10). Jalankan setelah 0017.
-- 1) Biaya asuransi vendor: Lion Parcel 0,27%, ID Express 0,2%, Sicepat 0,25% dari nilai barang.
--    Dijual ke klien 0,3% untuk semua vendor, KECUALI Jannah Firdaus (KT100102) = asuransi asli vendor.
--    Selisih asuransi = keuntungan. Asuransi tetap tidak dihitung dalam cashback/titipan.
--    Biaya asuransi vendor disimpan di shipment_costs.insurance_cost (internal, khusus master).
-- 2) e-Meterai: klien membayar Rp10.000 (meterai_fee), biaya sebenarnya Rp12.000.
-- Aman dijalankan ulang.
begin;

alter table public.shipment_costs add column if not exists insurance_cost bigint;

insert into public.shipment_costs (awb)
select s.awb from public.shipments s
 where s.insurance_fee > 0 and not exists (select 1 from public.shipment_costs c where c.awb = s.awb)
on conflict do nothing;

-- Resi lama: insurance_fee berasal dari file vendor = biaya asuransi vendor.
-- Resi yang sudah ada di invoice terbit tidak diubah harganya (selisihnya dianggap 0, sesuai yang sudah ditagih).
with t as (
  select s.awb, s.insurance_fee as vins, s.client_id, s.goods_value,
         case s.vendor when 'Lion Parcel' then 0.0027 when 'ID Express' then 0.002 when 'Sicepat' then 0.0025 end as rate,
         exists (select 1 from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
                  where l.awb = s.awb and i.status not in ('Draft', 'Dibatalkan', 'Direvisi')) as billed
    from public.shipments s join public.shipment_costs c on c.awb = s.awb
   where s.insurance_fee > 0 and c.insurance_cost is null
), k as (
  update public.shipment_costs c set insurance_cost = t.vins from t where c.awb = t.awb returning c.awb
)
update public.shipments s
   set insurance_fee = greatest(t.vins, case when t.goods_value > 0 then round(t.goods_value * 0.003) else round(t.vins * 0.003 / t.rate) end)::bigint,
       updated_at = now()
  from t
 where s.awb = t.awb and not t.billed and t.client_id <> 'KT100102' and t.rate is not null;

drop function if exists public.owner_profit_summary(date, date);
create function public.owner_profit_summary(p_from date, p_to date)
returns table (ym text, client_id text, client_name text, resi bigint, omzet bigint, titipan bigint,
               vendor_cost bigint, cashback_cut bigint, vendor_tax bigint, discount_impact bigint,
               insurance_billed bigint, insurance_cost bigint, insurance_profit bigint,
               meterai_count bigint, meterai_cost bigint, net_profit bigint)
language plpgsql stable security definer set search_path = public as $$
declare meterai_real constant bigint := 12000;
begin
  if not public.is_owner() then raise exception 'Khusus pemilik'; end if;
  return query
  with s as (
    select to_char(sh.ship_date, 'YYYY-MM') as ym, sh.client_id,
           count(*) as resi, sum(sh.client_price) as omzet, sum(coalesce(c.titipan, 0)) as titipan,
           sum(coalesce(c.vendor_cost, 0)) as vc, sum(coalesce(c.cashback_cut, 0)) as ko,
           sum(coalesce(c.profit, sh.client_price - coalesce(c.titipan, 0) - coalesce(c.vendor_cost, 0))) as pf,
           sum(sh.insurance_fee) as ib, sum(coalesce(c.insurance_cost, sh.insurance_fee)) as ic
      from public.shipments sh left join public.shipment_costs c on c.awb = sh.awb
     where sh.ship_date between p_from and p_to
     group by 1, 2
  ), inv as (
    select i.id, to_char(i.period_start, 'YYYY-MM') as ym, i.client_id, i.discount_amount, i.discount_pct,
           i.discount_on_original, i.discount_from_cashback, i.meterai, i.meterai_fee,
           sum(coalesce(x.original_price, l.amount)) as sub_orig,
           bool_or(l.amount <> coalesce(x.original_price, l.amount)) as is_tit,
           sum(coalesce(c.cashback_cut, 0)) as ko
      from public.invoices i
      join public.invoice_lines l on l.invoice_id = i.id
      left join public.invoice_line_internal x on x.line_id = l.id
      left join public.shipment_costs c on c.awb = l.awb
     where i.status not in ('Draft', 'Dibatalkan', 'Direvisi') and i.period_start between p_from and p_to
     group by i.id
  ), d as (
    select inv.ym, inv.client_id,
           sum(case when inv.is_tit then (case when inv.discount_on_original then round(inv.sub_orig * inv.discount_pct / 100) else 0 end)
                    else inv.discount_amount - (case when inv.discount_from_cashback then least(inv.ko, inv.discount_amount) else 0 end) end) as disc,
           count(*) filter (where inv.meterai) as mn,
           sum(case when inv.meterai then meterai_real - coalesce(inv.meterai_fee, 0) else 0 end) as mt
      from inv group by 1, 2
  )
  select coalesce(s.ym, d.ym), coalesce(s.client_id, d.client_id), cl.name,
         coalesce(s.resi, 0), coalesce(s.omzet, 0)::bigint, coalesce(s.titipan, 0)::bigint, coalesce(s.vc, 0)::bigint,
         round(coalesce(s.ko, 0))::bigint, round(coalesce(s.vc, 0) * 0.011)::bigint, coalesce(d.disc, 0)::bigint,
         coalesce(s.ib, 0)::bigint, coalesce(s.ic, 0)::bigint, (coalesce(s.ib, 0) - coalesce(s.ic, 0))::bigint,
         coalesce(d.mn, 0)::bigint, coalesce(d.mt, 0)::bigint,
         round(coalesce(s.pf, 0) + coalesce(s.ib, 0) - coalesce(s.ic, 0) - coalesce(s.vc, 0) * 0.011 - coalesce(d.disc, 0) - coalesce(d.mt, 0))::bigint
    from s full join d on d.ym = s.ym and d.client_id = s.client_id
    left join public.clients cl on cl.id = coalesce(s.client_id, d.client_id)
   order by 1 desc, 16 desc;
end $$;
revoke all on function public.owner_profit_summary(date, date) from public, anon;
grant execute on function public.owner_profit_summary(date, date) to authenticated;

commit;
