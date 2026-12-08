-- Uji hak akses (RLS). Jalankan setelah semua migrasi dan seed.sql.
-- Setiap baris hasil harus berakhir dengan "OK". Bila ada yang gagal, skrip berhenti.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'master@test'),
  ('00000000-0000-0000-0000-00000000000b', 'lintas@test'),
  ('00000000-0000-0000-0000-00000000000c', 'hkm@test'),
  ('00000000-0000-0000-0000-00000000000d', 'nonaktif@test');
insert into public.profiles (id, role, client_id, group_id, active) values
  ('00000000-0000-0000-0000-00000000000a', 'master', null, null, true),
  ('00000000-0000-0000-0000-00000000000b', 'client', 'KT100113', null, true),
  ('00000000-0000-0000-0000-00000000000c', 'group', null, 'GRP02', true),
  ('00000000-0000-0000-0000-00000000000d', 'client', 'KT100113', null, false);
insert into public.invoices (id, invoice_no, client_id, period_start, period_end, total) values
  ('11111111-0000-0000-0000-000000000001', 'TEST-LINTAS', 'KT100113', '2026-12-01', '2026-12-31', 100000),
  ('11111111-0000-0000-0000-000000000002', 'TEST-HKM', 'KT100109', '2026-12-01', '2026-12-31', 200000);

create function pg_temp.check(label text, ok boolean) returns text language plpgsql as $$
begin
  if not ok then raise exception 'GAGAL: %', label; end if;
  return label || ': OK';
end $$;

-- ---------- Pengunjung tanpa login --------------------------------------
set role anon;
do $$ begin
  perform 1 from public.shipments limit 1;
  raise exception 'GAGAL: anon bisa membaca shipments';
exception when insufficient_privilege then null;
end $$;
select 'anon ditolak membaca shipments: OK';
reset role;

-- ---------- Klien tunggal (Lintas, KT100113) ----------------------------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check('klien hanya melihat kirimannya sendiri',
  (select count(*) from public.shipments) = (select count(*) from public.shipments where client_id = 'KT100113'));
select pg_temp.check('klien tidak melihat kiriman klien lain',
  not exists (select 1 from public.shipments where client_id <> 'KT100113'));
select pg_temp.check('klien tidak bisa membaca biaya vendor/margin',
  (select count(*) from public.shipment_costs) = 0);
select pg_temp.check('klien tidak bisa membaca aturan harga',
  (select count(*) from public.client_pricing) = 0);
select pg_temp.check('klien tidak bisa membaca alias & laporan vendor & audit',
  (select count(*) from public.client_aliases) + (select count(*) from public.vendor_reports)
  + (select count(*) from public.audit_log) = 0);
select pg_temp.check('klien hanya melihat 1 data klien',
  (select count(*) from public.clients) = 1);
select pg_temp.check('klien hanya melihat invoicenya',
  (select string_agg(invoice_no, ',') from public.invoices) = 'TEST-LINTAS');
select pg_temp.check('klien hanya melihat profilnya',
  (select count(*) from public.profiles) = 1);

-- tidak bisa mengubah data
update public.shipments set client_price = 1;
select pg_temp.check('klien tidak bisa mengubah harga', not exists
  (select 1 from public.shipments where client_price = 1));
update public.profiles set role = 'master';
select pg_temp.check('klien tidak bisa menaikkan perannya', (select role from public.profiles) = 'client');

-- booking untuk klien lain ditolak, untuk diri sendiri diterima
do $$ begin
  insert into public.bookings (client_id, receiver_name, address, city, phone, weight_kg)
  values ('KT100109', 'X', 'X', 'X', '0', 1);
  raise exception 'GAGAL: klien bisa booking atas nama klien lain';
exception when insufficient_privilege then null;
end $$;
insert into public.bookings (client_id, receiver_name, address, city, phone, weight_kg)
values ('KT100113', 'Budi', 'Jl. Contoh 1', 'Bandung', '0812', 2);
select pg_temp.check('klien bisa booking untuk dirinya', (select count(*) from public.bookings) = 1);

-- persetujuan invoice milik klien lain ditolak
do $$ begin
  perform public.approve_invoice('11111111-0000-0000-0000-000000000002');
  raise exception 'GAGAL: klien bisa menyetujui invoice klien lain';
exception when raise_exception then
  if sqlerrm like 'GAGAL%' then raise; end if;
end $$;
select public.approve_invoice('11111111-0000-0000-0000-000000000001');
select pg_temp.check('klien bisa menyetujui invoicenya',
  (select status from public.invoices) = 'Menunggu Pembayaran');
insert into public.payments (invoice_id, client_id, amount, proof_path)
values ('11111111-0000-0000-0000-000000000001', 'KT100113', 100000, 'KT100113/bukti.jpg');
select pg_temp.check('kirim bukti bayar -> Menunggu Verifikasi',
  (select status from public.invoices) = 'Menunggu Verifikasi');

-- storage: file klien lain tidak terlihat
reset role;
insert into storage.objects (bucket_id, name) values
  ('invoices', 'KT100113/inv.pdf'), ('invoices', 'KT100109/inv.pdf'), ('vendor-reports', 'lion/des.xlsx');
set role authenticated;
select pg_temp.check('klien hanya melihat file invoicenya',
  (select string_agg(name, ',') from storage.objects where bucket_id <> 'payment-proofs') = 'KT100113/inv.pdf');
reset role;

-- ---------- Akun nonaktif ------------------------------------------------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check('akun nonaktif tidak melihat apa pun',
  (select count(*) from public.shipments) + (select count(*) from public.invoices) = 0);
reset role;

-- ---------- Akun grup HKM (KT100109, KT100110, KT100112) ----------------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check('grup hanya melihat kiriman anggotanya',
  not exists (select 1 from public.shipments
               where client_id not in ('KT100109', 'KT100110', 'KT100112')));
select pg_temp.check('grup melihat kiriman anggota',
  (select count(distinct client_id) from public.shipments) >= 1);
select pg_temp.check('grup melihat 3 klien anggota',
  (select count(*) from public.clients) = 3);
select pg_temp.check('grup tidak bisa membaca biaya vendor/margin',
  (select count(*) from public.shipment_costs) = 0);
select pg_temp.check('grup hanya melihat invoice anggotanya',
  (select string_agg(invoice_no, ',') from public.invoices) = 'TEST-HKM');
reset role;

-- ---------- Master -------------------------------------------------------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
set request.jwt.claims = '{"aal":"aal1"}';
select pg_temp.check('master tanpa 2FA tidak melihat kiriman', (select count(*) from public.shipments) = 0);
set request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.check('master melihat semua kiriman', (select count(*) from public.shipments) = 291);
select pg_temp.check('master melihat biaya & margin', (select count(*) from public.shipment_costs) = 291);
select public.verify_payment((select id from public.payments limit 1), true);
select pg_temp.check('master verifikasi -> Lunas',
  (select status from public.invoices where invoice_no = 'TEST-LINTAS') = 'Lunas');
select pg_temp.check('audit log tercatat', (select count(*) from public.audit_log) = 3);
reset role;
