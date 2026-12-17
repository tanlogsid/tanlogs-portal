-- 0041: Bukti pengeluaran (opsional) pada biaya operasional (perintah Bos 2026-12-17). Jalankan setelah 0040.
-- Hanya MENAMBAH satu kolom. File disimpan di bucket privat 'finance-docs' (khusus pemilik, dari 0040).
alter table public.fin_expenses add column if not exists file_path text;  -- path di bucket finance-docs, boleh kosong
