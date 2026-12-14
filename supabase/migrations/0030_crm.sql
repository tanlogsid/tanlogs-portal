-- 0030: CRM prospek B2B (perintah Bos 2026-12-14). Jalankan setelah 0025; tidak bergantung pada 0026–0029.
-- Hanya MENAMBAH tabel dan fungsi baru. Tabel portal yang sudah ada tidak diubah.
-- Akses halaman: akun admin (role master yang aktif, termasuk akun tim). Akun klien tidak bisa membaca apa pun.
--   crm_prospects   : daftar prospek (perusahaan, PIC, kontak, status, follow up, canvassing email)
--   crm_activities  : riwayat kontak (email, WA, telepon, kunjungan, catatan, perubahan status)
--   crm_api_keys    : kunci untuk n8n (disimpan sebagai hash; teks kunci hanya terlihat sekali saat dibuat)
-- n8n memakai fungsi crm_api_* dengan kunci tersebut. n8n TIDAK perlu service_role key.
-- Semua perubahan tercatat di Audit Log. Aman dijalankan ulang.
begin;

create table if not exists public.crm_prospects (
  id              bigint generated always as identity primary key,
  company         text not null,
  pic             text,
  jabatan         text,
  email           text,
  wa              text,
  kota            text,
  industri        text,
  sumber          text,                       -- asal prospek: canvassing, referensi, website, pameran, dll.
  status          text not null default 'baru'
                  check (status in ('baru', 'dihubungi', 'follow_up', 'negosiasi', 'won', 'lost')),
  potensi_resi    integer check (potensi_resi is null or potensi_resi >= 0),   -- perkiraan resi per bulan
  next_followup   date,
  catatan         text,
  alasan_lost     text,
  assigned_to     uuid references public.profiles(id) on delete set null,
  client_id       text references public.clients(id) on delete set null,      -- diisi saat prospek jadi klien
  external_id     text unique,                -- id dari CRM lama / n8n, supaya impor ulang tidak dobel
  email_count     integer not null default 0, -- jumlah email canvassing terkirim (maks 3)
  last_email_at   timestamptz,
  unsubscribed    boolean not null default false,
  unsubscribed_at timestamptz,
  closed_at       timestamptz,                -- saat jadi Won/Lost
  archived_at     timestamptz,                -- Won/Lost otomatis diarsip
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists crm_prospects_email_uq on public.crm_prospects (lower(email)) where email is not null and email <> '';
create index if not exists crm_prospects_status_idx on public.crm_prospects (status, archived_at);

create table if not exists public.crm_activities (
  id          bigint generated always as identity primary key,
  prospect_id bigint not null references public.crm_prospects(id) on delete cascade,
  tgl         timestamptz not null default now(),
  tipe        text not null check (tipe in ('email', 'wa', 'telepon', 'kunjungan', 'meeting', 'catatan', 'status')),
  isi         text,
  sumber      text not null default 'portal' check (sumber in ('portal', 'n8n')),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists crm_activities_prospect_idx on public.crm_activities (prospect_id, tgl desc);

create table if not exists public.crm_api_keys (
  id           bigint generated always as identity primary key,
  label        text not null,
  key_hash     text not null unique,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);

-- Akses: admin (is_master) boleh semua di crm_prospects dan crm_activities.
-- crm_api_keys hanya boleh DILIHAT admin (tanpa hash); membuat/mencabut lewat fungsi.
do $$
declare t text;
begin
  foreach t in array array['crm_prospects', 'crm_activities', 'crm_api_keys'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('drop trigger if exists audit_row on public.%I', t);
    execute format('create trigger audit_row after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t);
  end loop;
end $$;
create policy admin_all on public.crm_prospects  for all to authenticated using (public.is_master()) with check (public.is_master());
create policy admin_all on public.crm_activities for all to authenticated using (public.is_master()) with check (public.is_master());
create policy admin_all on public.crm_api_keys   for select to authenticated using (public.is_master());
grant select, insert, update, delete on public.crm_prospects, public.crm_activities to authenticated;
revoke all on public.crm_api_keys from authenticated;
grant select (id, label, created_at, last_used_at, revoked_at) on public.crm_api_keys to authenticated;

-- Status berubah: catat di riwayat; Won/Lost otomatis diarsip, dibuka lagi kalau status kembali aktif.
create or replace function public.crm_prospect_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.email := nullif(lower(trim(new.email)), '');
  if new.unsubscribed and (tg_op = 'INSERT' or not old.unsubscribed) then new.unsubscribed_at := coalesce(new.unsubscribed_at, now()); end if;
  if not new.unsubscribed then new.unsubscribed_at := null; end if;
  if tg_op = 'INSERT' then
    if new.status in ('won', 'lost') then
      new.closed_at := coalesce(new.closed_at, now());
      new.archived_at := coalesce(new.archived_at, now());
    end if;
  elsif new.status is distinct from old.status then
    if new.status in ('won', 'lost') then
      new.closed_at := coalesce(new.closed_at, now());
      new.archived_at := coalesce(new.archived_at, now());
    else
      new.closed_at := null;
      new.archived_at := null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists crm_prospect_touch on public.crm_prospects;
create trigger crm_prospect_touch before insert or update on public.crm_prospects
  for each row execute function public.crm_prospect_touch();

create or replace function public.crm_status_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    insert into public.crm_activities (prospect_id, tipe, isi, sumber)
    values (new.id, 'status', old.status || ' → ' || new.status
            || case when new.status = 'lost' and new.alasan_lost is not null then ' (' || new.alasan_lost || ')' else '' end,
            case when auth.uid() is null then 'n8n' else 'portal' end);
  end if;
  return new;
end $$;
drop trigger if exists crm_status_log on public.crm_prospects;
create trigger crm_status_log after update on public.crm_prospects
  for each row execute function public.crm_status_log();

-- ---------- Kunci n8n -----------------------------------------------------------
-- Dipanggil dari halaman CRM. Teks kunci dikembalikan SEKALI; yang disimpan hanya hash-nya.
create or replace function public.crm_new_api_key(p_label text) returns text
language plpgsql security definer set search_path = public as $$
declare k text := 'tcrm_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if not public.is_master() then raise exception 'Khusus admin'; end if;
  insert into public.crm_api_keys (label, key_hash) values (coalesce(nullif(trim(p_label), ''), 'n8n'), encode(sha256(convert_to(k, 'UTF8')), 'hex'));
  return k;
end $$;

create or replace function public.crm_revoke_api_key(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_master() then raise exception 'Khusus admin'; end if;
  update public.crm_api_keys set revoked_at = now() where id = p_id and revoked_at is null;
end $$;

create or replace function public.crm_check_key(p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare kid bigint;
begin
  select id into kid from public.crm_api_keys
   where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex') and revoked_at is null;
  if kid is null then raise exception 'Kunci CRM tidak valid' using errcode = '28000'; end if;
  update public.crm_api_keys set last_used_at = now() where id = kid and (last_used_at is null or last_used_at < now() - interval '1 minute');
end $$;

-- ---------- Fungsi untuk n8n (dipanggil dengan anon key + kunci CRM) -------------------
-- 1) Tambah/perbarui prospek. Dicocokkan lewat external_id, lalu email. Field yang tidak dikirim tidak diubah.
create or replace function public.crm_api_upsert_prospect(p_key text, p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare pid bigint; em text := nullif(lower(trim(p->>'email')), '');
begin
  perform public.crm_check_key(p_key);
  if p ? 'id' then select id into pid from public.crm_prospects where id = (p->>'id')::bigint; end if;
  if pid is null and nullif(p->>'external_id', '') is not null then select id into pid from public.crm_prospects where external_id = p->>'external_id'; end if;
  if pid is null and em is not null then select id into pid from public.crm_prospects where email = em; end if;
  if pid is null then
    if nullif(trim(p->>'company'), '') is null then raise exception 'company wajib diisi untuk prospek baru'; end if;
    insert into public.crm_prospects (company, pic, jabatan, email, wa, kota, industri, sumber, status, potensi_resi, next_followup, catatan, external_id)
    values (trim(p->>'company'), p->>'pic', p->>'jabatan', em, p->>'wa', p->>'kota', p->>'industri', coalesce(p->>'sumber', 'n8n'),
            coalesce(nullif(p->>'status', ''), 'baru'), (p->>'potensi_resi')::integer, (p->>'next_followup')::date, p->>'catatan', nullif(p->>'external_id', ''))
    returning id into pid;
  else
    update public.crm_prospects set
      company       = coalesce(nullif(trim(p->>'company'), ''), company),
      pic           = case when p ? 'pic' then p->>'pic' else pic end,
      jabatan       = case when p ? 'jabatan' then p->>'jabatan' else jabatan end,
      email         = case when p ? 'email' then em else email end,
      wa            = case when p ? 'wa' then p->>'wa' else wa end,
      kota          = case when p ? 'kota' then p->>'kota' else kota end,
      industri      = case when p ? 'industri' then p->>'industri' else industri end,
      sumber        = case when p ? 'sumber' then p->>'sumber' else sumber end,
      status        = coalesce(nullif(p->>'status', ''), status),
      potensi_resi  = case when p ? 'potensi_resi' then (p->>'potensi_resi')::integer else potensi_resi end,
      next_followup = case when p ? 'next_followup' then (p->>'next_followup')::date else next_followup end,
      catatan       = case when p ? 'catatan' then p->>'catatan' else catatan end,
      alasan_lost   = case when p ? 'alasan_lost' then p->>'alasan_lost' else alasan_lost end,
      external_id   = coalesce(nullif(p->>'external_id', ''), external_id)
    where id = pid;
  end if;
  return pid;
end $$;

-- 2) Catat aktivitas. Prospek dicari lewat id atau email. Tipe 'email' dengan p_canvass = true
--    menaikkan hitungan email canvassing (maks 3).
create or replace function public.crm_api_log_activity(p_key text, p_tipe text, p_isi text default null,
  p_prospect_id bigint default null, p_email text default null, p_canvass boolean default false) returns bigint
language plpgsql security definer set search_path = public as $$
declare pid bigint := p_prospect_id; aid bigint;
begin
  perform public.crm_check_key(p_key);
  if pid is null then select id into pid from public.crm_prospects where email = nullif(lower(trim(p_email)), ''); end if;
  if pid is null then raise exception 'Prospek tidak ditemukan'; end if;
  insert into public.crm_activities (prospect_id, tipe, isi, sumber) values (pid, p_tipe, p_isi, 'n8n') returning id into aid;
  if p_tipe = 'email' and p_canvass then
    update public.crm_prospects set email_count = email_count + 1, last_email_at = now(),
           status = case when status = 'baru' then 'dihubungi' else status end
     where id = pid;
  end if;
  return aid;
end $$;

-- 3) Antrian canvassing: prospek aktif, punya email, belum unsubscribe, email < 3,
--    umur prospek <= 60 hari, dan email terakhir sudah lewat p_jeda_hari.
create or replace function public.crm_api_canvass_queue(p_key text, p_jeda_hari integer default 3, p_limit integer default 50)
returns setof public.crm_prospects
language plpgsql security definer set search_path = public as $$
begin
  perform public.crm_check_key(p_key);
  return query select * from public.crm_prospects
   where archived_at is null and status in ('baru', 'dihubungi', 'follow_up')
     and email is not null and not unsubscribed and email_count < 3
     and created_at >= now() - interval '60 days'
     and (last_email_at is null or last_email_at <= now() - make_interval(days => greatest(p_jeda_hari, 0)))
   order by email_count, created_at
   limit least(greatest(p_limit, 1), 500);
end $$;

-- 4) Unsubscribe dari tautan email.
create or replace function public.crm_api_unsubscribe(p_key text, p_email text) returns boolean
language plpgsql security definer set search_path = public as $$
declare pid bigint;
begin
  perform public.crm_check_key(p_key);
  update public.crm_prospects set unsubscribed = true where email = nullif(lower(trim(p_email)), '') and not unsubscribed returning id into pid;
  if pid is not null then insert into public.crm_activities (prospect_id, tipe, isi, sumber) values (pid, 'catatan', 'Berhenti berlangganan email', 'n8n'); end if;
  return pid is not null;
end $$;

-- 5) Baca prospek yang berubah sejak waktu tertentu (mis. untuk salin arsip Won/Lost ke Google Sheets).
create or replace function public.crm_api_list(p_key text, p_since timestamptz default null, p_archived boolean default null)
returns setof public.crm_prospects
language plpgsql security definer set search_path = public as $$
begin
  perform public.crm_check_key(p_key);
  return query select * from public.crm_prospects
   where (p_since is null or updated_at >= p_since)
     and (p_archived is null or (archived_at is not null) = p_archived)
   order by updated_at
   limit 1000;
end $$;

-- Hak eksekusi
revoke all on function public.crm_check_key(text) from public, anon, authenticated;
revoke all on function public.crm_new_api_key(text), public.crm_revoke_api_key(bigint) from public, anon;
grant execute on function public.crm_new_api_key(text), public.crm_revoke_api_key(bigint) to authenticated;
revoke all on function public.crm_api_upsert_prospect(text, jsonb), public.crm_api_log_activity(text, text, text, bigint, text, boolean),
  public.crm_api_canvass_queue(text, integer, integer), public.crm_api_unsubscribe(text, text),
  public.crm_api_list(text, timestamptz, boolean) from public;
grant execute on function public.crm_api_upsert_prospect(text, jsonb), public.crm_api_log_activity(text, text, text, bigint, text, boolean),
  public.crm_api_canvass_queue(text, integer, integer), public.crm_api_unsubscribe(text, text),
  public.crm_api_list(text, timestamptz, boolean) to anon, authenticated, service_role;
revoke all on function public.crm_prospect_touch(), public.crm_status_log() from public, anon, authenticated;

commit;
