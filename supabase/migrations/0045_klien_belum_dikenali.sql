-- 0045 Klien penampung "BELUM DIKENALI" (perintah Bos 2026-12-18).
-- Resi dari email Daily Report Lion yang nama shipper-nya belum dikenali tetap masuk Pengiriman di klien ini
-- (harga klien 0), lalu dipindah ke klien yang benar lewat detail resi > Pindah klien. Bila alias shipper kemudian
-- ditambahkan di Master Klien, impor laporan berikutnya memindahkannya otomatis. Aman dijalankan berulang.
insert into public.clients (id, name, status, billing_cycle, payment_terms_days)
values ('KT000000', 'BELUM DIKENALI', 'AKTIF', 'BULANAN', 14)
on conflict (id) do nothing;
select id, name, status from public.clients where id = 'KT000000';
