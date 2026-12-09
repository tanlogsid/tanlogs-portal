-- Fungsi server (Edge Function invite-user) memakai peran 'service_role'.
-- Proyek Supabase baru tidak otomatis memberi izin tabel ke peran ini, sehingga
-- fungsi tidak bisa membaca profil master dan menjawab "Khusus akun master".
-- service_role hanya ada di server Supabase; kuncinya tidak pernah ke browser.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
