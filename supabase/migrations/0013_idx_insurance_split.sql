-- 0013: Asuransi ID Express ditagih terpisah (keputusan user 2026-12-09).
-- Sebelumnya asuransi (0,2% x nilai barang) dimasukkan ke harga klien dan biaya vendor.
-- Sekarang: harga klien dan biaya vendor TANPA asuransi; asuransi di shipments.insurance_fee (baris Asuransi di invoice).
-- Aman dijalankan ulang: hanya resi yang insurance_fee-nya belum sama dengan 0,2% x nilai barang.
begin;

with t as (
  select s.awb, round(s.goods_value * 0.002)::bigint as ins
  from public.shipments s
  where s.vendor = 'ID Express' and s.insured and s.goods_value > 0
    and s.insurance_fee is distinct from round(s.goods_value * 0.002)
    and s.client_price > round(s.goods_value * 0.002)
), c as (
  update public.shipment_costs k
     set vendor_cost = greatest(k.vendor_cost - t.ins, 0),
         base_rate   = case when k.publish_rate then greatest(k.base_rate - t.ins, 0) else k.base_rate end,
         rate_kirim  = case when k.rate_kirim is not null then greatest(k.rate_kirim - t.ins, 0) end,
         our_price   = greatest(k.our_price - t.ins, 0)
    from t where k.awb = t.awb
  returning k.awb
)
update public.shipments s
   set client_price = s.client_price - t.ins,
       insurance_fee = t.ins,
       updated_at = now()
  from t where s.awb = t.awb;

commit;
