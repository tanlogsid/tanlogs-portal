-- 0035: CRM tersambung ke Master Klien + Pencapaian Sales (perintah Bos 2026-12-15).
-- Jalankan setelah 0030 dan 0031. Hanya MENAMBAH fungsi dan satu indeks; data yang ada tidak diubah.
--   crm_link_client(prospek, klien)      : hubungkan prospek ke klien yang sudah ada di Master Klien, prospek jadi Won
--   crm_make_client(prospek, ...)        : buat klien baru di Master Klien dari prospek (aturan harga disalin dari klien lain), prospek jadi Won
--   crm_sales_achievement(dari, sampai)  : resi dan omzet per prospek per bulan, hanya kiriman SETELAH tanggal Won
-- Akses: akun admin (is_master). Tidak menampilkan biaya vendor atau keuntungan.
-- Aman dijalankan ulang.
begin;

-- Butuh tabel CRM dari 0030 dan tahap pipeline dari 0031.
do $$
begin
  if to_regclass('public.crm_prospects') is null then raise exception 'Jalankan 0030_crm.sql dulu, lalu 0031_crm_tambah.sql, baru file ini.'; end if;
  if to_regclass('public.crm_stages') is null then raise exception 'Jalankan 0031_crm_tambah.sql dulu, baru file ini.'; end if;
end $$;

-- Satu klien hanya dihitung untuk satu prospek (supaya pencapaian sales tidak dobel).
do $$
begin
  if not exists (select 1 from public.crm_prospects where client_id is not null group by client_id having count(*) > 1) then
    create unique index if not exists crm_prospects_client_uq on public.crm_prospects (client_id) where client_id is not null;
  end if;
end $$;

-- Tahap Won pertama (tahap sistem 'won').
create or replace function public.crm_won_key() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select key from public.crm_stages where key = 'won'), 'won');
$$;

create or replace function public.crm_link_client(p_prospect_id bigint, p_client_id text) returns void
language plpgsql security definer set search_path = public as $$
declare cur text;
begin
  if not public.is_master() then raise exception 'Khusus admin'; end if;
  if p_client_id is null then
    update public.crm_prospects set client_id = null where id = p_prospect_id;
    return;
  end if;
  if not exists (select 1 from public.clients where id = p_client_id) then raise exception 'Kode klien % tidak ada di Master Klien', p_client_id; end if;
  select company into cur from public.crm_prospects where client_id = p_client_id and id <> p_prospect_id limit 1;
  if cur is not null then raise exception 'Klien % sudah terhubung ke prospek %', p_client_id, cur; end if;
  update public.crm_prospects
     set client_id = p_client_id,
         closed_at = case when exists (select 1 from public.crm_stages s where s.key = status and s.tipe = 'won') then closed_at else now() end,
         status = case when exists (select 1 from public.crm_stages s where s.key = status and s.tipe = 'won') then status else public.crm_won_key() end
   where id = p_prospect_id;
  if not found then raise exception 'Prospek tidak ditemukan'; end if;
end $$;

create or replace function public.crm_make_client(
  p_prospect_id bigint, p_id text, p_name text, p_copy_from text,
  p_pic text default null, p_address text default null, p_terms integer default 14,
  p_billing text default 'BULANAN', p_npwp boolean default false, p_aliases text[] default '{}'
) returns text
language plpgsql security definer set search_path = public as $$
declare cid text := upper(trim(p_id)); a text;
begin
  if not public.is_master() then raise exception 'Khusus admin'; end if;
  if cid !~ '^[A-Z0-9]{3,20}$' then raise exception 'Kode klien hanya huruf/angka, 3–20 karakter'; end if;
  if cid like 'KTDEMO%' then raise exception 'Awalan KTDEMO khusus akun demo'; end if;
  if exists (select 1 from public.clients where id = cid) then raise exception 'Kode % sudah dipakai', cid; end if;
  if nullif(trim(p_name), '') is null then raise exception 'Nama klien wajib diisi'; end if;
  if not exists (select 1 from public.client_pricing where client_id = p_copy_from) then raise exception 'Pilih klien untuk disalin aturan harganya'; end if;

  insert into public.clients (id, name, status, billing_cycle, payment_terms_days, has_npwp, pic_name, address)
  values (cid, trim(p_name), 'AKTIF', coalesce(p_billing, 'BULANAN'), coalesce(p_terms, 14), coalesce(p_npwp, false), nullif(trim(p_pic), ''), nullif(trim(p_address), ''));

  -- Salin aturan harga (semua kolom) dari klien contoh.
  execute (
    select format('insert into public.client_pricing (client_id, %1$s) select $1, %1$s from public.client_pricing where client_id = $2',
                  string_agg(quote_ident(column_name), ', ' order by ordinal_position))
      from information_schema.columns
     where table_schema = 'public' and table_name = 'client_pricing' and column_name <> 'client_id'
  ) using cid, p_copy_from;

  foreach a in array coalesce(p_aliases, '{}') loop
    a := upper(trim(a));
    if a <> '' then
      if exists (select 1 from public.client_aliases where alias = a) then raise exception 'Alias % sudah dipakai klien lain', a; end if;
      insert into public.client_aliases (alias, client_id) values (a, cid);
    end if;
  end loop;

  perform public.crm_link_client(p_prospect_id, cid);
  return cid;
end $$;

-- Pencapaian sales: resi dan omzet (harga ke klien) per prospek per bulan,
-- hanya kiriman pada/sesudah tanggal prospek menjadi Won. Klien demo tidak dihitung.
create or replace function public.crm_sales_achievement(p_from date, p_to date)
returns table (prospect_id bigint, client_id text, ym text, resi bigint, omzet bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_master() then raise exception 'Khusus admin'; end if;
  return query
  select p.id, p.client_id, to_char(s.ship_date, 'YYYY-MM'), count(*)::bigint, coalesce(sum(s.client_price), 0)::bigint
    from public.crm_prospects p
    join public.shipments s on s.client_id = p.client_id
   where p.client_id is not null and p.client_id not like 'KTDEMO%'
     and s.ship_date between p_from and p_to
     and s.ship_date >= coalesce((p.closed_at at time zone 'Asia/Jakarta')::date, '1900-01-01'::date)
   group by 1, 2, 3;
end $$;

revoke all on function public.crm_won_key() from public, anon;
revoke all on function public.crm_link_client(bigint, text), public.crm_make_client(bigint, text, text, text, text, text, integer, text, boolean, text[]),
  public.crm_sales_achievement(date, date) from public, anon;
grant execute on function public.crm_won_key(), public.crm_link_client(bigint, text),
  public.crm_make_client(bigint, text, text, text, text, text, integer, text, boolean, text[]),
  public.crm_sales_achievement(date, date) to authenticated;

commit;
