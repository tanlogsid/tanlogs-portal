-- Akun admin tim (8 Des 2026).
-- Admin tim = akun berperan master (akses penuh ke data internal).
-- Pemilik = akun master PERTAMA yang dibuat. Hanya pemilik yang boleh
-- membuat, menonaktifkan, atau mengubah akun master lain.
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and auth.uid() = (
    select id from public.profiles where role = 'master' order by created_at, id limit 1
  );
$$;
grant execute on function public.is_owner() to authenticated;

create or replace function public.guard_master_profiles() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- auth.uid() kosong = server (Edge Function dengan service role) atau SQL Editor.
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.role = 'master' then raise exception 'Akun master tidak bisa dihapus dari aplikasi'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.role = 'master' then raise exception 'Akun master dibuat lewat fungsi invite-user'; end if;
    return new;
  end if;
  -- UPDATE
  if new.role is distinct from old.role and (old.role = 'master' or new.role = 'master') then
    raise exception 'Peran master tidak bisa diubah dari aplikasi';
  end if;
  if old.role = 'master' and old.id <> auth.uid() and not public.is_owner() then
    raise exception 'Hanya pemilik yang boleh mengubah akun admin lain';
  end if;
  if old.role = 'master' and old.id = auth.uid() and new.active is distinct from old.active then
    raise exception 'Tidak bisa menonaktifkan akun sendiri';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_master_profiles on public.profiles;
create trigger guard_master_profiles
  before insert or update or delete on public.profiles
  for each row execute function public.guard_master_profiles();
