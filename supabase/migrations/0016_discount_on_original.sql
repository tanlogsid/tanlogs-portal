-- 0016: pilihan diskon per draft invoice.
-- discount_on_original : invoice titipan, diskon juga memotong harga asli kita (bawaan: tidak).
-- discount_from_cashback: klien cashback potong, diskon dihitung sebagai bagian cashback (cashback yang dipotong dari keuntungan berkurang sebesar diskon).
alter table public.invoices add column if not exists discount_on_original   boolean not null default false;
alter table public.invoices add column if not exists discount_from_cashback boolean not null default false;
