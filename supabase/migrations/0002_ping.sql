-- Fungsi ringan untuk keep-alive harian (paket Free Supabase dijeda
-- bila 7 hari tidak ada aktivitas). Tidak membaca tabel apa pun.
create function public.ping() returns int
language sql stable as $$ select 1 $$;
grant execute on function public.ping() to anon, authenticated;
