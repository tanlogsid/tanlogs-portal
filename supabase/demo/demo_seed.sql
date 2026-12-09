-- AKUN DEMO untuk presentasi ke calon klien. SEMUA DATA FIKTIF (bukan data klien asli).
-- Kode klien: KTDEMO01 · nama: PT Demo Klien (contoh) · semua resi berawalan DEMO-
-- Hapus kapan saja dengan supabase/demo/demo_remove.sql. Aman dijalankan ulang (data demo lama dihapus dulu).
-- Butuh migrasi 0001 sampai 0011 (0012/0013 opsional).
begin;

-- bersihkan demo lama bila ada
delete from public.tickets   where client_id = 'KTDEMO01';
delete from public.bookings  where client_id = 'KTDEMO01';
delete from public.payments  where client_id = 'KTDEMO01';
delete from public.invoices  where client_id = 'KTDEMO01';
delete from public.shipments where client_id = 'KTDEMO01';

insert into public.clients (id, name, status, billing_cycle, payment_terms_days, has_npwp, pic_name, address)
values ('KTDEMO01', 'PT Demo Klien (contoh)', 'AKTIF', 'BULANAN', 14, false, 'Bapak/Ibu Demo', 'Jl. Contoh Raya No. 1, Jakarta')
on conflict (id) do update set name = excluded.name, status = 'AKTIF';
insert into public.client_pricing (client_id, service_charge, cashback_type, cashback_value, price_basis, markup_note)
values ('KTDEMO01', false, 'TIDAK ADA', null, 'Publish rate (website)', 'publish − vendor')
on conflict (client_id) do nothing;

-- 84 resi fiktif, 1 Nov sampai 9 Des 2026, tiga vendor, semua status
with base as (
  select g as i,
         (date '2026-11-01' + ((g - 1) * 39 / 84))::date as d,
         (array['Lion Parcel','Lion Parcel','Lion Parcel','ID Express','ID Express','Sicepat'])[1 + g % 6] as v,
         (array['Jakarta','Bandung','Surabaya','Semarang','Yogyakarta','Medan','Makassar','Denpasar','Bekasi','Tangerang','Bogor','Malang','Palembang','Balikpapan'])[1 + (g * 7) % 14] as dst,
         (array['Andi Pratama','Siti Rahma','Budi Santoso','Dewi Lestari','Rudi Hartono','Maya Sari','Agus Salim','Rina Wati','Joko Susilo','Nina Kartika','Toko Maju Jaya','CV Sentosa'])[1 + (g * 5) % 12] as rcv,
         1 + (g * 3) % 9 as w
  from generate_series(1, 84) g
), x as (
  select b.*,
    case b.v when 'Lion Parcel' then (array['Regpack','Bosspack','Jagopack'])[1 + b.i % 3]
             when 'ID Express' then (array['Reguler','iDtruck'])[1 + b.i % 2]
             else (array['Reguler','Best'])[1 + b.i % 2] end as svc,
    case when b.dst in ('Jakarta','Bekasi','Tangerang','Bogor') then 9000
         when b.dst in ('Bandung','Semarang','Yogyakarta','Surabaya','Malang') then 15000
         else 28000 end as perkg,
    case when b.d < date '2026-12-03' then 5 else (b.i % 5) end as st
  from base b
)
insert into public.shipments (awb, client_id, external_no, ship_date, vendor, service, destination, weight_kg,
                              client_price, goods_value, insured, insurance_fee, status, receiver, issue, pod)
select 'DEMO-' || case v when 'Lion Parcel' then 'LP' when 'ID Express' then 'IDX' else 'SC' end || lpad(i::text, 5, '0'),
       'KTDEMO01', 'ORD-DEMO-' || lpad(i::text, 4, '0'), d, v, svc, dst, w,
       perkg * w, case when i % 7 = 0 then 1500000 else 0 end, i % 7 = 0, case when i % 7 = 0 then 3000 else 0 end,
       st, rcv,
       case when i in (78, 81) then (array['Alamat tidak lengkap','Penerima tidak di tempat'])[1 + i % 2] end,
       case when st = 5 then 'https://tanlogs-portal.pages.dev/demo-pod.svg' end
from x;

-- biaya internal (khusus master) supaya tampilan admin lengkap; angka fiktif
insert into public.shipment_costs (awb, vendor_cost, base_rate, markup_rate, cashback_rate, profit_cut_rate, publish_rate, our_price, titipan, cashback_cut, profit)
select awb, round(client_price * 0.8), client_price, 0, 0, 0, true, client_price, 0, 0, client_price - round(client_price * 0.8)
from public.shipments where client_id = 'KTDEMO01';

-- jejak perjalanan per resi (untuk drawer "jejak lengkap")
insert into public.shipment_events (awb, at, status, location, note)
select s.awb, s.ship_date + make_interval(hours => 9 + k * 14), k,
       (array['Jakarta (gudang asal)','Jakarta (gudang asal)','Hub transit','Hub ' || s.destination,'Kurir ' || s.destination,s.destination])[k + 1],
       (array['Paket dijemput','Diterima di gudang asal','Dalam perjalanan','Tiba di hub tujuan','Kurir mengantar','Diterima oleh ' || s.receiver])[k + 1]
from public.shipments s cross join generate_series(0, 5) k
where s.client_id = 'KTDEMO01' and k <= s.status;

-- satu kendala yang sudah selesai (riwayat evaluasi bulanan, butuh 0012)
update public.shipments set issue = 'Paket tertahan di gudang transit' where awb = 'DEMO-LP00012';
update public.shipments set status = 5, issue = null where awb = 'DEMO-LP00012';

-- invoice November (Lunas) dan awal Desember (Menunggu Pembayaran); nomor DEMO tidak memakai urutan INVTAN asli
insert into public.invoices (invoice_no, client_id, period_start, period_end, total, subtotal, insurance_total, status, due_date, term_days, published_at)
select v.no, 'KTDEMO01', v.a, v.b,
       (select coalesce(sum(client_price + insurance_fee), 0) from public.shipments where client_id = 'KTDEMO01' and ship_date between v.a and v.b),
       (select coalesce(sum(client_price), 0) from public.shipments where client_id = 'KTDEMO01' and ship_date between v.a and v.b),
       (select coalesce(sum(insurance_fee), 0) from public.shipments where client_id = 'KTDEMO01' and ship_date between v.a and v.b),
       v.st, v.b + 14, 14, v.b + 1
from (values ('DEMO.11/2026/000001', date '2026-11-01', date '2026-11-30', 'Lunas'),
             ('DEMO.12/2026/000002', date '2026-12-01', date '2026-12-07', 'Menunggu Pembayaran')) v(no, a, b, st);

insert into public.invoice_lines (invoice_id, awb, external_no, vendor, ship_date, destination, service, weight_kg, qty, amount, insurance_fee)
select i.id, s.awb, s.external_no, s.vendor, s.ship_date, s.destination, s.service, s.weight_kg, 1, s.client_price, s.insurance_fee
from public.invoices i join public.shipments s on s.client_id = i.client_id and s.ship_date between i.period_start and i.period_end
where i.client_id = 'KTDEMO01';

-- tiket komplain dan booking contoh (dibuat atas nama akun master pertama)
with m as (select id from public.profiles where role = 'master' order by created_at limit 1),
t as (insert into public.tickets (client_id, awb, subject, status, created_by)
      select 'KTDEMO01', 'DEMO-IDX00081', 'Paket belum sampai, mohon dicek', 'Diproses', m.id from m returning id, created_by)
insert into public.ticket_messages (ticket_id, author, body)
select t.id, t.created_by, x from t, unnest(array['Halo, paket ini belum sampai ke penerima.','Sedang kami cek ke vendor, update maksimal 1x24 jam.']) x;

insert into public.bookings (client_id, receiver_name, address, city, phone, weight_kg, service, contents, status, created_by)
select 'KTDEMO01', r.n, r.a, r.c, '0812000000' || r.k, r.w, 'REG', 'Pakaian', 'Menunggu', m.id
from (select id from public.profiles where role = 'master' order by created_at limit 1) m,
     (values ('Lina Putri','Jl. Melati No. 5','Bandung',1,2),('Toko Berkah','Jl. Kenanga No. 9','Surabaya',2,5)) r(n,a,c,k,w);

commit;

select 'Demo siap' as hasil, count(*) as resi from public.shipments where client_id = 'KTDEMO01';
