-- 0032: Daftar kategori biaya dan vendor untuk Dashboard Finance (perintah Bos 2026-12-14). Jalankan setelah 0029.
-- Hanya MENAMBAH satu tabel baru. Tidak menghapus apa pun. Aman dijalankan ulang.
begin;

create table if not exists public.fin_categories (
  id          bigint generated always as identity primary key,
  jenis       text not null check (jenis in ('biaya', 'vendor')),
  nama        text not null,
  created_by  uuid default auth.uid() references auth.users(id),
  created_at  timestamptz not null default now(),
  unique (jenis, nama)
);
alter table public.fin_categories enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'fin_categories' and policyname = 'master_all') then
    create policy master_all on public.fin_categories for all to authenticated
      using (public.is_master()) with check (public.is_master());
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'audit_row' and tgrelid = 'public.fin_categories'::regclass) then
    create trigger audit_row after insert or update or delete on public.fin_categories
      for each row execute function public.audit_row();
  end if;
end $$;

grant select, insert, update, delete on public.fin_categories to authenticated;
grant all on public.fin_categories to service_role;

insert into public.fin_categories (jenis, nama)
select 'biaya', x from unnest(array['Gaji', 'Sewa', 'Listrik & Internet', 'Bensin & Transport', 'e-Meterai', 'Packing',
                                    'Marketing', 'Pajak', 'Bank & Admin', 'Lain-lain']) x
union all
select 'vendor', x from unnest(array['Lion Parcel', 'ID Express', 'Sicepat']) x
on conflict (jenis, nama) do nothing;

commit;
