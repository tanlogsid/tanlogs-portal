-- 0016: pilihan per draft invoice titipan: diskon juga memotong harga asli kita (true) atau hanya harga titipan (false, bawaan).
alter table public.invoices add column if not exists discount_on_original boolean not null default false;
