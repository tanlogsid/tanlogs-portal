-- 0040: Finance – upload invoice hutang vendor dan piutang klien dengan jatuh tempo (perintah Bos 2026-12-16).
-- Jalankan setelah 0029, 0032 dan 0034. KHUSUS PEMILIK (is_owner), sama dengan tabel finance lain.
--   fin_bills         : invoice/tagihan DARI vendor (Lion Parcel, ID Express, Sicepat, Indah Cargo, dll.) + jatuh tempo + file
--   fin_client_bills  : invoice ke klien yang dibuat DI LUAR portal (upload manual) + jatuh tempo + file
--   fin_vendor_payments.bill_id    : pembayaran vendor bisa ditautkan ke satu invoice vendor ("Tandai dibayar")
--   fin_cash_in.client_bill_id     : uang masuk bisa ditautkan ke satu invoice manual klien
--   bucket storage 'finance-docs'  : file invoice (PDF/gambar/Excel), privat, hanya pemilik
-- Invoice klien dari portal (INVTAN) tetap otomatis dari tabel invoices; tidak ada yang disalin.
-- Hanya MENAMBAH. Satu aturan lama diubah: storage_master_all tidak lagi mencakup bucket finance-docs,
-- supaya admin tim (akun master lain) tidak bisa membuka file finance. Aman dijalankan ulang.
begin;

create table if not exists public.fin_bills (
  id           bigint generated always as identity primary key,
  vendor       text   not null,
  bill_no      text   not null,
  tgl_invoice  date,
  due_date     date   not null,
  periode      text   check (periode is null or periode ~ '^\d{4}-\d{2}$'),  -- bulan kiriman yang ditagih, YYYY-MM
  jumlah       bigint not null check (jumlah > 0),
  keterangan   text,
  file_path    text,          -- path di bucket finance-docs
  created_by   uuid   default auth.uid() references auth.users(id),
  created_at   timestamptz not null default now(),
  unique (vendor, bill_no)
);
create index if not exists fin_bills_due on public.fin_bills (due_date);

create table if not exists public.fin_client_bills (
  id           bigint generated always as identity primary key,
  client_id    text   references public.clients(id),
  client_name  text,          -- untuk penagihan ke pihak yang belum ada di Master Klien
  invoice_no   text   not null unique,
  tgl_invoice  date,
  due_date     date   not null,
  jumlah       bigint not null check (jumlah > 0),
  keterangan   text,
  file_path    text,
  created_by   uuid   default auth.uid() references auth.users(id),
  created_at   timestamptz not null default now(),
  check (client_id is not null or nullif(trim(client_name), '') is not null)
);
create index if not exists fin_client_bills_due on public.fin_client_bills (due_date);

alter table public.fin_vendor_payments add column if not exists bill_id bigint references public.fin_bills(id) on delete set null;
alter table public.fin_cash_in add column if not exists client_bill_id bigint references public.fin_client_bills(id) on delete set null;

do $$
declare t text;
begin
  foreach t in array array['fin_bills', 'fin_client_bills'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated
                    using (public.is_owner()) with check (public.is_owner())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop trigger if exists audit_row on public.%I', t);
    execute format('create trigger audit_row after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- File invoice finance: bucket privat, hanya pemilik.
insert into storage.buckets (id, name, public) values ('finance-docs', 'finance-docs', false)
on conflict (id) do nothing;

drop policy if exists storage_master_all on storage.objects;
create policy storage_master_all on storage.objects for all to authenticated
  using (public.is_master() and bucket_id <> 'finance-docs')
  with check (public.is_master() and bucket_id <> 'finance-docs');

drop policy if exists storage_finance_owner on storage.objects;
create policy storage_finance_owner on storage.objects for all to authenticated
  using (bucket_id = 'finance-docs' and public.is_owner())
  with check (bucket_id = 'finance-docs' and public.is_owner());

commit;
