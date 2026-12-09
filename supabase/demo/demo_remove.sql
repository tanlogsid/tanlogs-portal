-- Hapus SEMUA data akun demo KTDEMO01. Data klien asli tidak tersentuh.
begin;
delete from public.tickets   where client_id = 'KTDEMO01';
delete from public.bookings  where client_id = 'KTDEMO01';
delete from public.payments  where client_id = 'KTDEMO01';
delete from public.invoices  where client_id = 'KTDEMO01';
delete from public.shipments where client_id = 'KTDEMO01';
update public.profiles set active = false where client_id = 'KTDEMO01';
commit;
-- Akun login demo dinonaktifkan. Untuk menghapusnya total: Supabase > Authentication > Users > hapus user demo,
-- lalu jalankan:  delete from public.clients where id = 'KTDEMO01';
