-- 1) Email akun disimpan di profiles agar master bisa melihat daftar akun.
alter table public.profiles add column if not exists email text;

-- 2) Akses master WAJIB 2FA: data master hanya terbuka bila sesi login
--    sudah lolos kode authenticator (aal2). Tanpa 2FA, akun master tidak
--    bisa membaca apa pun selain profilnya sendiri.
create or replace function public.is_master() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'master' and active
  ) and coalesce(auth.jwt() ->> 'aal', '') = 'aal2';
$$;

-- 3) Isi email untuk profil yang sudah ada (akun master pertama).
update public.profiles p set email = u.email
  from auth.users u where u.id = p.id and p.email is null;
