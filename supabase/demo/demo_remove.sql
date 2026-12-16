-- Hapus TOTAL akun demo KTDEMO01 (perintah Bos 2026-12-16). Data klien asli tidak tersentuh.
-- Jalankan sekali di Supabase SQL Editor. Semua dalam satu transaksi: bila satu langkah gagal, tidak ada yang terhapus.
-- Isi demo yang dihapus (dicek 16 Des 2026): 84 resi DEMO-* (+ biaya, jejak, kendala), 2 invoice (+ baris),
-- 2 booking, 1 tiket (+ pesan), aturan harga & faktor Cek Ongkir demo, 1 akun login demo, dan klien KTDEMO01.
-- Audit Log TIDAK dihapus: riwayat tetap ada dan penghapusan ini ikut tercatat.
begin;

-- Pengaman: berhenti bila ada data asli yang ikut terhubung ke KTDEMO01.
do $$
begin
  if exists (select 1 from public.shipments where client_id = 'KTDEMO01' and awb not like 'DEMO-%') then
    raise exception 'Ada resi bukan DEMO- milik KTDEMO01. Dibatalkan, tidak ada yang dihapus.';
  end if;
  if exists (select 1 from public.shipments where awb like 'DEMO-%' and client_id <> 'KTDEMO01') then
    raise exception 'Ada resi DEMO- milik klien lain. Dibatalkan, tidak ada yang dihapus.';
  end if;
  if exists (select 1 from public.clients where id = 'KTDEMO01' and group_id is not null) then
    raise exception 'KTDEMO01 masuk grup klien. Dibatalkan, tidak ada yang dihapus.';
  end if;
  if exists (select 1 from public.profiles where client_id = 'KTDEMO01' and role <> 'client') then
    raise exception 'Ada akun bukan klien di KTDEMO01. Dibatalkan, tidak ada yang dihapus.';
  end if;
end $$;

create temp table _demo_users on commit drop as
  select id from public.profiles where client_id = 'KTDEMO01';

delete from public.ticket_messages where ticket_id in (select id from public.tickets where client_id = 'KTDEMO01');
delete from public.tickets   where client_id = 'KTDEMO01';
delete from public.bookings  where client_id = 'KTDEMO01';
delete from public.payments  where client_id = 'KTDEMO01';
update public.invoices set replaces = null where client_id = 'KTDEMO01' and replaces is not null;
delete from public.invoices  where client_id = 'KTDEMO01';   -- baris invoice ikut terhapus (cascade)
delete from public.shipments where client_id = 'KTDEMO01';   -- biaya, jejak, riwayat kendala ikut terhapus (cascade)
delete from public.profiles  where client_id = 'KTDEMO01';
delete from auth.users       where id in (select id from _demo_users);   -- akun login demo
delete from public.clients   where id = 'KTDEMO01';           -- aturan harga, alias, faktor Cek Ongkir ikut terhapus (cascade)

-- Hasil: semua angka harus 0.
select 'klien' as data, count(*) from public.clients where id ilike 'KTDEMO%'
union all select 'resi', count(*) from public.shipments where client_id ilike 'KTDEMO%' or awb like 'DEMO-%'
union all select 'invoice', count(*) from public.invoices where client_id ilike 'KTDEMO%'
union all select 'booking', count(*) from public.bookings where client_id ilike 'KTDEMO%'
union all select 'tiket', count(*) from public.tickets where client_id ilike 'KTDEMO%'
union all select 'akun login', count(*) from public.profiles where client_id ilike 'KTDEMO%';

commit;
