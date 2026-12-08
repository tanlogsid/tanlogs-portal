-- Proyek Supabase baru bisa dibuat tanpa memberi izin tabel ke peran
-- 'authenticated' secara otomatis. Izin ini wajib agar aplikasi bisa
-- membaca data; pembatasan per baris tetap dijaga oleh RLS.
-- Peran 'anon' (belum login) sengaja TIDAK diberi izin tabel.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
revoke all on all tables in schema public from anon;
