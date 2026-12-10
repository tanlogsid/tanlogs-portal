-- 0020: No referensi dari klien (mis. no DO / no order) per booking. Aman dijalankan ulang.
alter table public.bookings add column if not exists client_ref text;
