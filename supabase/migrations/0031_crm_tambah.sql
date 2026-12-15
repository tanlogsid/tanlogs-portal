-- 0031: CRM – tahap pipeline dan daftar pilihan bisa ditambah sendiri (perintah Bos 2026-12-14).
-- Jalankan setelah 0030_crm.sql. Hanya menyentuh tabel CRM; data prospek yang sudah ada tetap.
--   crm_stages  : tahap pipeline (Baru, Dihubungi, ... bisa ditambah). Tipe: aktif / won / lost.
--   crm_options : daftar pilihan Sumber, Industri, dan Jenis aktivitas (bisa ditambah).
-- Aman dijalankan ulang.
begin;

create table if not exists public.crm_stages (
  key        text primary key check (key ~ '^[a-z0-9_]{1,40}$'),
  label      text not null,
  tipe       text not null default 'aktif' check (tipe in ('aktif', 'won', 'lost')),
  warna      text not null default 'in' check (warna in ('in', 'wa', 'ok', 'er')),
  urutan     integer not null default 50,
  canvass    boolean not null default false,   -- prospek di tahap ini boleh dikirimi email canvassing oleh n8n
  created_at timestamptz not null default now()
);
insert into public.crm_stages (key, label, tipe, warna, urutan, canvass) values
  ('baru', 'Baru', 'aktif', 'in', 10, true),
  ('dihubungi', 'Dihubungi', 'aktif', 'in', 20, true),
  ('follow_up', 'Follow up', 'aktif', 'wa', 30, true),
  ('negosiasi', 'Negosiasi', 'aktif', 'wa', 40, false),
  ('won', 'Won', 'won', 'ok', 900, false),
  ('lost', 'Lost', 'lost', 'er', 910, false)
on conflict (key) do nothing;

create table if not exists public.crm_options (
  id         bigint generated always as identity primary key,
  kind       text not null check (kind in ('sumber', 'industri', 'aktivitas')),
  value      text not null check (length(trim(value)) between 1 and 40),
  urutan     integer not null default 50,
  created_at timestamptz not null default now()
);
create unique index if not exists crm_options_uq on public.crm_options (kind, lower(value));
insert into public.crm_options (kind, value, urutan) values
  ('aktivitas', 'WhatsApp', 10), ('aktivitas', 'Telepon', 20), ('aktivitas', 'Email', 30),
  ('aktivitas', 'Kunjungan', 40), ('aktivitas', 'Meeting', 50), ('aktivitas', 'Catatan', 60),
  ('sumber', 'Canvassing email', 10), ('sumber', 'Referensi', 20), ('sumber', 'Website', 30),
  ('sumber', 'Media sosial', 40), ('sumber', 'Pameran', 50)
on conflict do nothing;

do $$
declare t text;
begin
  foreach t in array array['crm_stages', 'crm_options'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated using (public.is_master()) with check (public.is_master())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop trigger if exists audit_row on public.%I', t);
    execute format('create trigger audit_row after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- Tahap Baru, Dihubungi, Won, Lost dipakai sistem (n8n dan arsip otomatis): tidak bisa dihapus atau diganti tipenya.
create or replace function public.crm_stage_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.key in ('baru', 'dihubungi', 'won', 'lost') then raise exception 'Tahap % dipakai sistem, tidak bisa dihapus', old.label; end if;
    return old;
  end if;
  if new.key <> old.key then raise exception 'Kode tahap tidak bisa diubah'; end if;
  if old.key in ('baru', 'dihubungi', 'won', 'lost') and new.tipe <> old.tipe then raise exception 'Tipe tahap % tidak bisa diubah', old.label; end if;
  return new;
end $$;
drop trigger if exists crm_stage_guard on public.crm_stages;
create trigger crm_stage_guard before update or delete on public.crm_stages for each row execute function public.crm_stage_guard();
revoke all on function public.crm_stage_guard() from public, anon, authenticated;

-- Status prospek sekarang mengikuti daftar tahap (bukan daftar tetap).
alter table public.crm_prospects drop constraint if exists crm_prospects_status_check;
alter table public.crm_prospects drop constraint if exists crm_prospects_status_fkey;
alter table public.crm_prospects add constraint crm_prospects_status_fkey foreign key (status) references public.crm_stages(key);

-- Jenis aktivitas bebas (dari daftar pilihan); 'status' tetap dipakai sistem untuk catatan perubahan tahap.
alter table public.crm_activities drop constraint if exists crm_activities_tipe_check;
alter table public.crm_activities add constraint crm_activities_tipe_check check (length(trim(tipe)) between 1 and 40);

-- Arsip otomatis memakai tipe tahap (won/lost), jadi tahap baru bertipe Won/Lost juga ikut diarsip.
create or replace function public.crm_prospect_touch() returns trigger
language plpgsql security definer set search_path = public as $$
declare closed boolean := exists (select 1 from public.crm_stages where key = new.status and tipe in ('won', 'lost'));
begin
  new.updated_at := now();
  new.email := nullif(lower(trim(new.email)), '');
  if new.unsubscribed and (tg_op = 'INSERT' or not old.unsubscribed) then new.unsubscribed_at := coalesce(new.unsubscribed_at, now()); end if;
  if not new.unsubscribed then new.unsubscribed_at := null; end if;
  if tg_op = 'INSERT' then
    if closed then
      new.closed_at := coalesce(new.closed_at, now());
      new.archived_at := coalesce(new.archived_at, now());
    end if;
  elsif new.status is distinct from old.status then
    if closed then
      new.closed_at := coalesce(new.closed_at, now());
      new.archived_at := coalesce(new.archived_at, now());
    else
      new.closed_at := null;
      new.archived_at := null;
    end if;
  end if;
  return new;
end $$;

create or replace function public.crm_status_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare a text; b text;
begin
  if new.status is distinct from old.status then
    select label into a from public.crm_stages where key = old.status;
    select label into b from public.crm_stages where key = new.status;
    insert into public.crm_activities (prospect_id, tipe, isi, sumber)
    values (new.id, 'status', coalesce(a, old.status) || ' → ' || coalesce(b, new.status)
            || case when new.alasan_lost is not null and exists (select 1 from public.crm_stages where key = new.status and tipe = 'lost') then ' (' || new.alasan_lost || ')' else '' end,
            case when auth.uid() is null then 'n8n' else 'portal' end);
  end if;
  return new;
end $$;

-- Antrian canvassing n8n: tahap yang dicentang "ikut canvassing".
create or replace function public.crm_api_canvass_queue(p_key text, p_jeda_hari integer default 3, p_limit integer default 50)
returns setof public.crm_prospects
language plpgsql security definer set search_path = public as $$
begin
  perform public.crm_check_key(p_key);
  return query select p.* from public.crm_prospects p join public.crm_stages s on s.key = p.status
   where p.archived_at is null and s.tipe = 'aktif' and s.canvass
     and p.email is not null and not p.unsubscribed and p.email_count < 3
     and p.created_at >= now() - interval '60 days'
     and (p.last_email_at is null or p.last_email_at <= now() - make_interval(days => greatest(p_jeda_hari, 0)))
   order by p.email_count, p.created_at
   limit least(greatest(p_limit, 1), 500);
end $$;

-- n8n bisa membaca daftar tahap (untuk mengisi status yang benar).
create or replace function public.crm_api_stages(p_key text) returns setof public.crm_stages
language plpgsql security definer set search_path = public as $$
begin
  perform public.crm_check_key(p_key);
  return query select * from public.crm_stages order by urutan, label;
end $$;
revoke all on function public.crm_api_stages(text) from public;
grant execute on function public.crm_api_stages(text) to anon, authenticated, service_role;

commit;
