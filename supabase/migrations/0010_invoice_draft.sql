-- Invoice otomatis dengan draft (9 Des 2026).
-- 1. Admin membuat DRAFT invoice dari data kiriman (tidak terlihat klien).
-- 2. Harga tagih per resi bisa diedit (di layar atau lewat Excel), misalnya untuk titipan cashback.
--    Harga jual asli tetap tersimpan di tabel internal.
-- 3. Setelah diterbitkan, invoice dan harga tagihnya baru terlihat di portal klien.
-- Nomor invoice mengikuti contoh: INVTAN.bulan/tahun/nomor urut, mis. INVTAN.12/2026/000015.
-- Format cetak mengikuti contoh invoice PT Trilion Amanah Nusantara (dengan / tanpa QTY untuk HKM Group).
-- 4. Termin pembayaran 7 / 14 / 30 hari. Total >= Rp5.000.000 ditandai wajib e-meterai.

-- Status Draft
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.invoices'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.invoices drop constraint %I', c);
  end loop;
end $$;
alter table public.invoices add constraint invoices_status_check
  check (status in ('Draft', 'Menunggu Persetujuan', 'Menunggu Pembayaran', 'Menunggu Verifikasi',
                    'Lunas', 'Jatuh Tempo', 'Dibatalkan', 'Revisi Diminta', 'Direvisi'));

alter table public.invoices add column if not exists term_days       int check (term_days in (7, 14, 30));
alter table public.invoices add column if not exists meterai         boolean not null default false;
alter table public.invoices add column if not exists subtotal        bigint;
alter table public.invoices add column if not exists insurance_total bigint;
alter table public.invoices add column if not exists service_total   bigint;
alter table public.invoices add column if not exists published_at    timestamptz;
alter table public.invoices add column if not exists packing_qty     int not null default 0;
alter table public.invoices add column if not exists packing_amount  bigint not null default 0;
alter table public.invoices add column if not exists attach_detail   boolean not null default false;

-- Data BILL TO per klien
alter table public.clients add column if not exists pic_name  text;
alter table public.clients add column if not exists address   text;

-- Termin default per klien: 7 / 14 / 30 hari
update public.clients set payment_terms_days = 14 where payment_terms_days not in (7, 14, 30);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clients_terms_check') then
    alter table public.clients add constraint clients_terms_check check (payment_terms_days in (7, 14, 30));
  end if;
end $$;

-- Klien tidak pernah melihat draft
drop policy if exists own_invoices_read on public.invoices;
create policy own_invoices_read on public.invoices for select to authenticated
  using (client_id in (select public.my_client_ids()) and status <> 'Draft');

-- Baris invoice: yang terlihat klien (harga tagih) ...
create table if not exists public.invoice_lines (
  id             bigint generated always as identity primary key,
  invoice_id     uuid not null references public.invoices(id) on delete cascade,
  awb            text not null,
  external_no    text,
  vendor         text,
  ship_date      date,
  destination    text,
  service        text,
  weight_kg      numeric(10,2),
  qty            int not null default 1,   -- jumlah koli (tidak dicetak untuk HKM Group)
  amount         bigint not null,          -- harga tagih (yang muncul di klien)
  insurance_fee  bigint not null default 0,
  unique (invoice_id, awb)
);
-- ... dan bagian internal (harga jual asli, titipan) yang hanya dibaca master.
create table if not exists public.invoice_line_internal (
  line_id         bigint primary key references public.invoice_lines(id) on delete cascade,
  original_price  bigint,                  -- harga jual asli dari data kiriman
  titipan         bigint,                  -- titipan cashback (referensi)
  note            text
);
alter table public.invoice_lines enable row level security;
alter table public.invoice_line_internal enable row level security;
drop policy if exists master_all on public.invoice_lines;
drop policy if exists master_all on public.invoice_line_internal;
create policy master_all on public.invoice_lines for all to authenticated using (public.is_master()) with check (public.is_master());
create policy master_all on public.invoice_line_internal for all to authenticated using (public.is_master()) with check (public.is_master());
drop policy if exists own_lines_read on public.invoice_lines;
create policy own_lines_read on public.invoice_lines for select to authenticated
  using (invoice_id in (select id from public.invoices
                         where client_id in (select public.my_client_ids()) and status <> 'Draft'));

-- Data perusahaan untuk kop invoice (bisa diubah master di admin)
create table if not exists public.app_settings (
  key    text primary key,
  value  text
);
alter table public.app_settings enable row level security;
drop policy if exists master_all on public.app_settings;
drop policy if exists settings_read on public.app_settings;
create policy master_all on public.app_settings for all to authenticated using (public.is_master()) with check (public.is_master());
create policy settings_read on public.app_settings for select to authenticated using (key like 'company_%' or key like 'invoice_%');
insert into public.app_settings (key, value) values
  ('company_name', 'PT. TRILION AMANAH NUSANTARA'),
  ('company_address', E'Skynindo Building Group lt 3.\nJalan DR. Susilo No 23. Grogol Petamburan Jakarta Barat.'),
  ('company_email', 'trilionaman@gmail.com'),
  ('company_npwp', '0123 6435 1203 6000'),
  ('invoice_bank', E'BCA No. 3091665555\nAn. Trilion Amanah Nusantara, PT'),
  ('invoice_signer', 'S.N KHOLIS'),
  ('invoice_tax_note', E'Dikenai PPh Final 0,5% (PP 55/2022, Suket terlampir) - mohon tidak dipotong PPh Pasal 23.\nNon-PKP - harga tidak termasuk PPN.'),
  ('invoice_last_number', '14'),
  ('invoice_signature_img', null)
on conflict (key) do nothing;

grant select, insert, update, delete on public.invoice_lines, public.invoice_line_internal, public.app_settings to authenticated;
grant all on public.invoice_lines, public.invoice_line_internal, public.app_settings to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Catat ke audit log
do $$
declare t text;
begin
  foreach t in array array['invoice_lines','invoice_line_internal','app_settings'] loop
    execute format('drop trigger if exists audit_row on public.%I', t);
    execute format('create trigger audit_row after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t);
  end loop;
end $$;
