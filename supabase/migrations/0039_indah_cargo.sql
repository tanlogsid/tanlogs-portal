-- 0039: Vendor baru Indah Cargo (perintah Bos 2026-12-16). Aman dijalankan ulang.
-- Rasio After Discount terhadap tarif publish (Harga) dari Quotation Indah Cargo: sama di semua tujuan.
-- Dipakai kolom 🔒 Cek Ongkir (biaya vendor & keuntungan bersih), HANYA terbaca akun master (RLS 0023).
insert into public.vendor_pks_ratio (vendor, service, ratio, note) values
  ('Indah Cargo', 'CARGODARAT', 0.85, 'Quotation Indah Cargo: After Discount = Harga x 0,85'),
  ('Indah Cargo', 'CARGOLAUT', 0.95, 'Quotation Indah Cargo: After Discount = Harga x 0,95'),
  ('Indah Cargo', 'ASURANSI', 0.002, 'Premi asuransi Indah 0,2% dari nilai barang (S&K quotation)')
on conflict (vendor, service) do update set ratio = excluded.ratio, note = excluded.note;
