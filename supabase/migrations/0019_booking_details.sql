-- 0019: Booking dari template baru (permintaan user 2026-12-10):
-- nama pengirim (shipper), dimensi P/L/T untuk berat volume, vendor, nilai barang, dan estimasi harga per akun.
-- Aman dijalankan ulang.
alter table public.bookings add column if not exists shipper_name  text;
alter table public.bookings add column if not exists length_cm     numeric(8,1);
alter table public.bookings add column if not exists width_cm      numeric(8,1);
alter table public.bookings add column if not exists height_cm     numeric(8,1);
alter table public.bookings add column if not exists chargeable_kg numeric(10,2);
alter table public.bookings add column if not exists vendor        text;
alter table public.bookings add column if not exists goods_value   bigint;
alter table public.bookings add column if not exists est_price     bigint;
alter table public.bookings add column if not exists est_note      text;
-- Kecamatan dan kode pos terpisah (dipakai untuk format upload ID Express: Destination Area & Zip Code).
alter table public.bookings add column if not exists district      text;
alter table public.bookings add column if not exists zip_code      text;
