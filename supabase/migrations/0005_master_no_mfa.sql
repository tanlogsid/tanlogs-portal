-- Keputusan pemilik (8 Des 2026): login master cukup email + password, tanpa 2FA.
-- Data master tetap hanya bisa dibaca akun berperan master yang aktif.
create or replace function public.is_master() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'master' and active
  );
$$;
