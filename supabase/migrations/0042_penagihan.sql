-- 0042_penagihan.sql : penagihan piutang otomatis lewat n8n (perintah Bos 2026-12-17).
--   fin_tagih_setting : satu baris pengaturan (mode tes/live, email tes, jadwal, BCC), khusus pemilik
--   fin_tagih_log     : riwayat email pengingat yang sudah dikirim (satu tahap per invoice per mode hanya sekali)
--   fin_api_keys      : kunci n8n untuk Finance (disimpan sebagai hash; teks kunci hanya terlihat sekali)
--   clients.tagih_off : jeda penagihan otomatis untuk satu klien
-- n8n memanggil fin_api_tagih_hari_ini() dan fin_api_tagih_catat() dengan anon key + header x-tagih-key.
-- Tidak ada service_role untuk n8n. Fungsi n8n hanya bisa membaca daftar tagihan dan mencatat email terkirim.
-- Invoice yang diikutkan: INVTAN portal berstatus Menunggu Pembayaran / Jatuh Tempo + invoice manual (fin_client_bills),
-- yang masih ada sisa. "Menunggu Verifikasi" (klien sudah unggah bukti bayar) TIDAK diingatkan. Aman dijalankan ulang.
begin;

create table if not exists public.fin_tagih_setting (
  id          int primary key default 1 check (id = 1),
  mode        text not null default 'tes' check (mode in ('tes', 'live')),
  email_tes   text not null default 'admfintan@gmail.com',
  jadwal      int[] not null default '{-3,1,7}',   -- hari relatif ke jatuh tempo (minus = sebelum)
  ulang_hari  int  not null default 7 check (ulang_hari >= 0),  -- setelah tahap terakhir, ulang tiap N hari (0 = berhenti)
  bcc         text default 'finance@tanlogsid.com',
  updated_at  timestamptz not null default now()
);
insert into public.fin_tagih_setting (id) values (1) on conflict do nothing;

create table if not exists public.fin_tagih_log (
  id          bigint generated always as identity primary key,
  invoice_no  text not null,
  sumber      text not null,            -- 'portal' | 'manual'
  client_id   text,
  tahap       int  not null,            -- hari relatif ke jatuh tempo
  mode        text not null,            -- 'tes' | 'live'
  kirim_ke    text,
  sisa        bigint,
  sent_at     timestamptz not null default now(),
  unique (invoice_no, tahap, mode)
);
create index if not exists fin_tagih_log_sent on public.fin_tagih_log (sent_at desc);

create table if not exists public.fin_api_keys (
  id           bigint generated always as identity primary key,
  label        text not null,
  key_hash     text not null unique,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);

alter table public.clients add column if not exists tagih_off boolean not null default false;

do $$
declare t text;
begin
  foreach t in array array['fin_tagih_setting', 'fin_tagih_log', 'fin_api_keys'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated
                    using (public.is_owner()) with check (public.is_owner())', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant select, update on public.fin_tagih_setting to authenticated;
grant select on public.fin_tagih_log to authenticated;
revoke all on public.fin_api_keys from authenticated;
grant select (id, label, created_at, last_used_at, revoked_at) on public.fin_api_keys to authenticated;

drop trigger if exists audit_row on public.fin_tagih_setting;
create trigger audit_row after insert or update or delete on public.fin_tagih_setting
  for each row execute function public.audit_row();

-- ---------- Kunci n8n (dibuat dari Finance > Penagihan) ----------------------------
create or replace function public.fin_new_api_key(p_label text) returns text
language plpgsql security definer set search_path = public as $$
declare k text := 'tfin_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if not public.is_owner() then raise exception 'Khusus pemilik'; end if;
  insert into public.fin_api_keys (label, key_hash) values (coalesce(nullif(trim(p_label), ''), 'n8n'), encode(sha256(convert_to(k, 'UTF8')), 'hex'));
  return k;
end $$;

create or replace function public.fin_revoke_api_key(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Khusus pemilik'; end if;
  update public.fin_api_keys set revoked_at = now() where id = p_id and revoked_at is null;
end $$;

-- Kunci dibaca dari parameter atau dari header HTTP x-tagih-key (supaya di n8n cukup satu kredensial).
create or replace function public.fin_check_key(p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare kid bigint; k text := p_key;
begin
  if nullif(k, '') is null then
    begin k := current_setting('request.headers', true)::json->>'x-tagih-key'; exception when others then k := null; end;
  end if;
  select id into kid from public.fin_api_keys
   where key_hash = encode(sha256(convert_to(coalesce(k, ''), 'UTF8')), 'hex') and revoked_at is null;
  if kid is null then raise exception 'Kunci Finance tidak valid' using errcode = '28000'; end if;
  update public.fin_api_keys set last_used_at = now() where id = kid and (last_used_at is null or last_used_at < now() - interval '1 minute');
end $$;

-- ---------- Format bantu --------------------------------------------------------
create or replace function public.fin_rp(n bigint) returns text language sql immutable as $$
  select 'Rp ' || replace(to_char(coalesce(n, 0), 'FM999,999,999,990'), ',', '.');
$$;
create or replace function public.fin_tgl(d date) returns text language sql immutable as $$
  select case when d is null then '-' else extract(day from d)::int || ' ' ||
    (array['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'])[extract(month from d)::int]
    || ' ' || extract(year from d)::int end;
$$;

-- ---------- Inti: daftar pengingat untuk satu tanggal ------------------------------------
-- Tahap = jadwal terbesar yang sudah tercapai (hari ini - jatuh tempo). Setelah tahap terakhir, ulang tiap ulang_hari.
-- Kalau beberapa tahap terlewat (mis. invoice baru dimasukkan), hanya tahap terakhir yang dikirim (satu email).
create or replace function public.fin_tagih_daftar(p_today date)
returns table (invoice_no text, sumber text, client_id text, client_name text, pic_name text, email_klien text,
               periode text, tgl_invoice date, due_date date, total bigint, dibayar bigint, sisa bigint, hari int, tahap int,
               status text, mode text, kirim_ke text, bcc text, subjek text, isi text)
language plpgsql stable security definer set search_path = public as $$
declare st public.fin_tagih_setting; bank text; comp text; mx int;
begin
  select * into st from public.fin_tagih_setting where id = 1;
  if st is null then st := row(1, 'tes', 'admfintan@gmail.com', '{-3,1,7}', 7, 'finance@tanlogsid.com', now()); end if;
  select value into bank from public.app_settings where key = 'invoice_bank';
  select value into comp from public.app_settings where key = 'company_name';
  select max(x) into mx from unnest(st.jadwal) x;
  return query
  with inv as (
    select i.invoice_no as no, 'portal'::text as src, i.client_id as cid, c.name as cname, c.pic_name as pic, c.pic_email as pe, c.tagih_off as off,
           public.fin_tgl(i.period_start) || ' - ' || public.fin_tgl(i.period_end) as per, i.created_at::date as tgl, i.due_date as due, i.total as tot,
           (coalesce(pp.s, 0) + coalesce(cc.s, 0))::bigint as bayar
      from public.invoices i
      join public.clients c on c.id = i.client_id
      left join (select p.invoice_id, sum(p.amount) s from public.payments p where p.status = 'Diterima' group by 1) pp on pp.invoice_id = i.id
      left join (select x.invoice_id, sum(x.jumlah) s from public.fin_cash_in x where x.invoice_id is not null group by 1) cc on cc.invoice_id = i.id
     where i.status in ('Menunggu Pembayaran', 'Jatuh Tempo') and i.due_date is not null and i.client_id !~* '^KTDEMO'
    union all
    select b.invoice_no, 'manual', b.client_id, coalesce(c.name, b.client_name), c.pic_name, c.pic_email, coalesce(c.tagih_off, false),
           coalesce(b.keterangan, '-'), b.tgl_invoice, b.due_date, b.jumlah,
           coalesce((select sum(x.jumlah) from public.fin_cash_in x where x.client_bill_id = b.id), 0)::bigint
      from public.fin_client_bills b left join public.clients c on c.id = b.client_id
  ), r as (
    select inv.*, (inv.tot - inv.bayar)::bigint as sisa_, (p_today - inv.due)::int as d
      from inv where inv.tot - inv.bayar > 0
  ), t as (
    select r.*,
      case
        when mx is not null and st.ulang_hari > 0 and r.d > mx then mx + ((r.d - mx) / st.ulang_hari) * st.ulang_hari
        else (select max(x) from unnest(st.jadwal) x where x <= r.d)
      end as thp
      from r
  )
  select t.no, t.src, t.cid, t.cname, t.pic, t.pe, t.per, t.tgl, t.due, t.tot, t.bayar, t.sisa_, t.d, t.thp,
    case when t.off then 'dijeda'
         when exists (select 1 from public.fin_tagih_log l where l.invoice_no = t.no and l.tahap = t.thp and l.mode = st.mode) then 'sudah'
         when st.mode = 'live' and nullif(trim(t.pe), '') is null then 'tanpa_email'
         else 'kirim' end,
    st.mode,
    case when st.mode = 'tes' then st.email_tes else nullif(trim(t.pe), '') end,
    nullif(trim(st.bcc), ''),
    case when st.mode = 'tes' then '[TES] ' else '' end ||
    case when t.d < 0 then 'Pengingat: Invoice ' || t.no || ' jatuh tempo ' || public.fin_tgl(t.due)
         when t.d = 0 then 'Invoice ' || t.no || ' jatuh tempo hari ini'
         else 'Invoice ' || t.no || ' sudah lewat jatuh tempo ' || t.d || ' hari' end,
    (case when st.mode = 'tes' then '(EMAIL TES - aslinya untuk: ' || coalesce(nullif(trim(t.pe), ''), 'BELUM ADA EMAIL PIC') || ')' || E'\n\n' else '' end) ||
    'Yth. ' || coalesce(nullif(trim(t.pic), ''), 'Tim Keuangan') || E'\n' || t.cname || E'\n\n' ||
    case when t.d < 0 then 'Kami ingin mengingatkan bahwa invoice berikut akan jatuh tempo dalam ' || (-t.d) || ' hari:'
         when t.d = 0 then 'Kami ingin mengingatkan bahwa invoice berikut jatuh tempo hari ini:'
         else 'Menurut catatan kami, invoice berikut sudah melewati jatuh tempo ' || t.d || ' hari dan belum kami terima pembayarannya:' end
    || E'\n\n' ||
    'No. Invoice   : ' || t.no || E'\n' ||
    case when t.src = 'portal' then 'Periode       : ' || t.per || E'\n' else '' end ||
    'Jatuh tempo   : ' || public.fin_tgl(t.due) || E'\n' ||
    'Total tagihan : ' || public.fin_rp(t.tot) || E'\n' ||
    case when t.bayar > 0 then 'Sudah dibayar : ' || public.fin_rp(t.bayar) || E'\n' else '' end ||
    'Sisa tagihan  : ' || public.fin_rp(t.sisa_) || E'\n\n' ||
    'Pembayaran dapat ditransfer ke:' || E'\n' || coalesce(bank, '-') || E'\n\n' ||
    'Mohon kirimkan bukti transfer dengan membalas email ini' ||
    case when t.src = 'portal' then ' atau mengunggahnya di portal klien TANLOGSID' else '' end || '. ' ||
    'Apabila pembayaran sudah dilakukan, mohon abaikan email ini dan terima kasih.' || E'\n\n' ||
    'Hormat kami,' || E'\n' || 'Finance TANLOGSID' || E'\n' || coalesce(comp, 'PT. TRILION AMANAH NUSANTARA') || E'\n' || 'finance@tanlogsid.com'
  from t
  where t.thp is not null
  order by t.d desc, t.no;
end $$;
revoke all on function public.fin_tagih_daftar(date) from public, anon, authenticated;

-- ---------- Untuk halaman Finance (pemilik) ------------------------------------------
drop function if exists public.fin_tagih_preview(date);
create function public.fin_tagih_preview(p_today date default null)
returns table (invoice_no text, sumber text, client_id text, client_name text, email_klien text, due_date date,
               sisa bigint, hari int, tahap int, status text, kirim_ke text, subjek text, isi text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_owner() then raise exception 'Khusus pemilik'; end if;
  return query select d.invoice_no, d.sumber, d.client_id, d.client_name, d.email_klien, d.due_date, d.sisa, d.hari, d.tahap,
                      d.status, d.kirim_ke, d.subjek, d.isi
    from public.fin_tagih_daftar(coalesce(p_today, (now() at time zone 'Asia/Jakarta')::date)) d;
end $$;
revoke all on function public.fin_tagih_preview(date) from public, anon;
grant execute on function public.fin_tagih_preview(date) to authenticated;

-- Hapus riwayat mode TES supaya tes bisa diulang.
create or replace function public.fin_tagih_reset_tes() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_owner() then raise exception 'Khusus pemilik'; end if;
  delete from public.fin_tagih_log where mode = 'tes';
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- Untuk n8n (anon key + header x-tagih-key) ---------------------------------
-- Hanya baris yang harus dikirim hari ini (status 'kirim'). Baris 'tanpa_email' ikut supaya masuk ringkasan ke Bos.
create or replace function public.fin_api_tagih_hari_ini(p_key text default null)
returns table (invoice_no text, sumber text, client_id text, client_name text, due_date date, sisa bigint, hari int, tahap int,
               status text, mode text, kirim_ke text, bcc text, subjek text, isi text)
language plpgsql security definer set search_path = public as $$
begin
  perform public.fin_check_key(p_key);
  return query select d.invoice_no, d.sumber, d.client_id, d.client_name, d.due_date, d.sisa, d.hari, d.tahap,
                      d.status, d.mode, d.kirim_ke, d.bcc, d.subjek, d.isi
    from public.fin_tagih_daftar((now() at time zone 'Asia/Jakarta')::date) d
   where d.status in ('kirim', 'tanpa_email');
end $$;

create or replace function public.fin_api_tagih_catat(p_invoice_no text, p_tahap int, p_mode text, p_kirim_ke text default null,
  p_sumber text default null, p_client_id text default null, p_sisa bigint default null, p_key text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.fin_check_key(p_key);
  insert into public.fin_tagih_log (invoice_no, sumber, client_id, tahap, mode, kirim_ke, sisa)
  values (p_invoice_no, coalesce(p_sumber, '-'), p_client_id, p_tahap, coalesce(nullif(p_mode, ''), 'tes'), p_kirim_ke, p_sisa)
  on conflict (invoice_no, tahap, mode) do nothing;
end $$;

revoke all on function public.fin_new_api_key(text), public.fin_revoke_api_key(bigint), public.fin_tagih_reset_tes() from public, anon;
grant execute on function public.fin_new_api_key(text), public.fin_revoke_api_key(bigint), public.fin_tagih_reset_tes() to authenticated;
revoke all on function public.fin_check_key(text) from public, anon, authenticated;
revoke all on function public.fin_api_tagih_hari_ini(text), public.fin_api_tagih_catat(text, int, text, text, text, text, bigint, text) from public;
grant execute on function public.fin_api_tagih_hari_ini(text), public.fin_api_tagih_catat(text, int, text, text, text, text, bigint, text) to anon, authenticated;

commit;
