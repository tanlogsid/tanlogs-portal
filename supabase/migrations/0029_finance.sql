-- 0029: Dashboard Finance (perintah Bos 2026-12-14). Jalankan setelah 0025; tidak bergantung pada 0026–0028 (API vendor).
-- Hanya MENAMBAH tabel dan fungsi baru. Tabel portal yang sudah ada tidak diubah, hanya dibaca.
-- Akses: hanya admin (semua akun master aktif). Klien tidak bisa membuka. Laba tetap khusus pemilik
-- (memakai owner_profit_summary yang sudah ada).
--   fin_expenses        : biaya operasional (gaji, sewa, bensin, dll.)
--   fin_vendor_payments : pembayaran ke vendor (Lion Parcel, ID Express, Sicepat, dll.)
--   fin_cash_in         : uang masuk di luar bukti bayar portal (transfer langsung, lain-lain)
-- Semua perubahan tercatat di Audit Log. Aman dijalankan ulang.
begin;

create table if not exists public.fin_expenses (
  id          bigint generated always as identity primary key,
  tgl         date   not null,
  kategori    text   not null,
  keterangan  text,
  jumlah      bigint not null check (jumlah > 0),
  created_by  uuid   default auth.uid() references auth.users(id),
  created_at  timestamptz not null default now()
);

create table if not exists public.fin_vendor_payments (
  id          bigint generated always as identity primary key,
  tgl         date   not null,
  vendor      text   not null,
  periode     text   not null check (periode ~ '^\d{4}-\d{2}$'),  -- bulan kiriman yang dibayar, YYYY-MM
  jumlah      bigint not null check (jumlah > 0),
  keterangan  text,
  created_by  uuid   default auth.uid() references auth.users(id),
  created_at  timestamptz not null default now()
);

create table if not exists public.fin_cash_in (
  id          bigint generated always as identity primary key,
  tgl         date   not null,
  client_id   text   references public.clients(id),
  invoice_id  uuid   references public.invoices(id) on delete set null,
  jumlah      bigint not null check (jumlah > 0),
  keterangan  text,
  created_by  uuid   default auth.uid() references auth.users(id),
  created_at  timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['fin_expenses', 'fin_vendor_payments', 'fin_cash_in'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists master_all on public.%I', t);
    execute format('create policy master_all on public.%I for all to authenticated
                    using (public.is_master()) with check (public.is_master())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop trigger if exists audit_row on public.%I', t);
    execute format('create trigger audit_row after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- Arus kas per bulan: uang masuk (bukti bayar diterima + kas masuk manual) dan uang keluar.
drop function if exists public.fin_cashflow(date, date);
create function public.fin_cashflow(p_from date, p_to date)
returns table (ym text, masuk_portal bigint, masuk_lain bigint, bayar_vendor bigint, biaya bigint, bersih bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_master() then raise exception 'Khusus admin'; end if;
  return query
  with ev as (
    select to_char((p.verified_at at time zone 'Asia/Jakarta')::date, 'YYYY-MM') as m, p.amount as a, 0::bigint as b, 0::bigint as c, 0::bigint as d
      from public.payments p
     where p.status = 'Diterima' and (p.verified_at at time zone 'Asia/Jakarta')::date between p_from and p_to
    union all select to_char(tgl, 'YYYY-MM'), 0, jumlah, 0, 0 from public.fin_cash_in where tgl between p_from and p_to
    union all select to_char(tgl, 'YYYY-MM'), 0, 0, jumlah, 0 from public.fin_vendor_payments where tgl between p_from and p_to
    union all select to_char(tgl, 'YYYY-MM'), 0, 0, 0, jumlah from public.fin_expenses where tgl between p_from and p_to
  )
  select m, sum(a)::bigint, sum(b)::bigint, sum(c)::bigint, sum(d)::bigint, (sum(a) + sum(b) - sum(c) - sum(d))::bigint
    from ev group by m order by m;
end $$;

-- Piutang: invoice terbit yang belum lunas, dikurangi pembayaran yang sudah diterima.
drop function if exists public.fin_receivables();
create function public.fin_receivables()
returns table (invoice_id uuid, invoice_no text, client_id text, client_name text, status text,
               period_start date, period_end date, due_date date, total bigint, dibayar bigint, sisa bigint, telat_hari int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_master() then raise exception 'Khusus admin'; end if;
  return query
  select i.id, i.invoice_no, i.client_id, c.name, i.status, i.period_start, i.period_end, i.due_date, i.total,
         (coalesce(pp.s, 0) + coalesce(cc.s, 0))::bigint,
         (i.total - coalesce(pp.s, 0) - coalesce(cc.s, 0))::bigint,
         case when i.due_date is null then 0 else greatest(0, current_date - i.due_date) end
    from public.invoices i
    join public.clients c on c.id = i.client_id
    left join (select p.invoice_id, sum(p.amount) s from public.payments p where p.status = 'Diterima' group by 1) pp on pp.invoice_id = i.id
    left join (select x.invoice_id, sum(x.jumlah) s from public.fin_cash_in x where x.invoice_id is not null group by 1) cc on cc.invoice_id = i.id
   where i.status in ('Menunggu Pembayaran', 'Menunggu Verifikasi', 'Jatuh Tempo')
     and i.total - coalesce(pp.s, 0) - coalesce(cc.s, 0) > 0
   order by i.due_date nulls last, i.invoice_no;
end $$;

-- Hutang vendor per bulan kiriman: biaya kirim + biaya asuransi + pajak 1,1% (sama dengan hitungan Keuntungan Bersih),
-- dikurangi pembayaran vendor yang dicatat untuk periode itu.
drop function if exists public.fin_vendor_payable(date, date);
create function public.fin_vendor_payable(p_from date, p_to date)
returns table (ym text, vendor text, resi bigint, biaya_kirim bigint, biaya_asuransi bigint, pajak bigint,
               tagihan bigint, dibayar bigint, sisa bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_master() then raise exception 'Khusus admin'; end if;
  return query
  with s as (
    select to_char(sh.ship_date, 'YYYY-MM') as m, sh.vendor as v, count(*) as n,
           sum(coalesce(c.vendor_cost, 0)) as vc, sum(coalesce(c.insurance_cost, sh.insurance_fee)) as ic
      from public.shipments sh left join public.shipment_costs c on c.awb = sh.awb
     where sh.ship_date between p_from and p_to and sh.client_id !~* '^KTDEMO'
     group by 1, 2
  ), p as (
    select periode as m, fp.vendor as v, sum(jumlah) as s from public.fin_vendor_payments fp group by 1, 2
  )
  select s.m, s.v, s.n::bigint, s.vc::bigint, s.ic::bigint, round(s.vc * 0.011)::bigint,
         (s.vc + s.ic + round(s.vc * 0.011))::bigint, coalesce(p.s, 0)::bigint,
         (s.vc + s.ic + round(s.vc * 0.011) - coalesce(p.s, 0))::bigint
    from s left join p on p.m = s.m and p.v = s.v
   order by s.m desc, s.v;
end $$;

revoke all on function public.fin_cashflow(date, date), public.fin_receivables(), public.fin_vendor_payable(date, date) from public, anon;
grant execute on function public.fin_cashflow(date, date), public.fin_receivables(), public.fin_vendor_payable(date, date) to authenticated, service_role;

commit;
