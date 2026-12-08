-- =====================================================================
-- TANLOGS Portal Klien: skema database + Row Level Security
-- Prinsip: yang tidak boleh dilihat klien tidak pernah bisa dibaca klien.
-- Kolom internal (biaya vendor, margin, cashback) ada di tabel terpisah
-- yang hanya bisa dibaca master.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Peran ----------------------------------------------------
create type public.app_role as enum ('master', 'client', 'group');

-- ---------- Klien & grup ---------------------------------------------
create table public.client_groups (
  id          text primary key,                 -- GRP01, GRP02
  name        text not null,
  created_at  timestamptz not null default now()
);

create table public.clients (
  id                  text primary key,         -- KODE KLIEN, mis. KT100109
  name                text not null,
  group_id            text references public.client_groups(id),
  status              text not null default 'AKTIF'
                      check (status in ('AKTIF', 'SLEEP', 'NONAKTIF')),
  billing_cycle       text not null default 'BULANAN'
                      check (billing_cycle in ('BULANAN', 'PROJECT')),
  payment_terms_days  int  not null default 14,
  has_npwp            boolean not null default false,
  pic_email           text,
  created_at          timestamptz not null default now()
);

-- Internal: aturan harga per klien (HANYA MASTER)
create table public.client_pricing (
  client_id       text primary key references public.clients(id) on delete cascade,
  service_charge  boolean not null default false,  -- saklar service charge 1,1%
  cashback_type   text,                           -- TITIPAN / POTONG / TIDAK ADA
  cashback_value  text,
  price_basis     text,                           -- Publish rate / Harga vendor + markup
  markup_note     text,
  take_markup     boolean not null default true,
  take_cashback   boolean not null default true
);

-- Internal: alias shipper di laporan vendor -> kode klien (HANYA MASTER)
create table public.client_aliases (
  alias      text primary key,                    -- disimpan UPPERCASE
  client_id  text not null references public.clients(id) on delete cascade
);

-- ---------- Akun --------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  role          public.app_role not null,
  client_id     text references public.clients(id),
  group_id      text references public.client_groups(id),
  display_name  text,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  check (
    (role = 'master' and client_id is null and group_id is null) or
    (role = 'client' and client_id is not null and group_id is null) or
    (role = 'group'  and group_id  is not null and client_id is null)
  )
);

-- ---------- Kiriman -----------------------------------------------------
-- Hanya kolom yang boleh dilihat klien.
create table public.shipments (
  awb            text primary key,
  client_id      text not null references public.clients(id),
  external_no    text,
  ship_date      date not null,
  vendor         text not null,
  service        text,
  destination    text,
  province       text,
  weight_kg      numeric(10,2),
  client_price   bigint not null,              -- harga yang ditagihkan ke klien
  goods_value    bigint not null default 0,
  insured        boolean not null default false,
  insurance_fee  bigint not null default 0,
  status         smallint not null default 0 check (status between 0 and 5),
  receiver       text,
  issue          text,
  pod            text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index shipments_client_date on public.shipments (client_id, ship_date desc);

-- Internal: biaya & keuntungan per resi (HANYA MASTER)
create table public.shipment_costs (
  awb               text primary key references public.shipments(awb) on delete cascade,
  vendor_cost       bigint,
  base_rate         bigint,
  markup_rate       numeric,
  cashback_rate     numeric,
  profit_cut_rate   numeric,
  publish_rate      boolean not null default false,
  rate_kirim        bigint,
  forward_fee       bigint,
  special_rule_hkm  boolean not null default false,
  our_price         bigint,     -- harga TANLOGS sebelum titipan
  titipan           bigint,     -- titipan cashback (diteruskan, bukan keuntungan)
  cashback_cut      numeric(14,2),     -- cashback yang dipotong dari keuntungan
  profit            numeric(14,2),     -- keuntungan sebenarnya
  updated_at        timestamptz not null default now()
);

create table public.shipment_events (
  id        bigint generated always as identity primary key,
  awb       text not null references public.shipments(awb) on delete cascade,
  at        timestamptz not null default now(),
  status    smallint check (status between 0 and 5),
  location  text,
  note      text
);
create index shipment_events_awb on public.shipment_events (awb, at desc);

-- ---------- Tagihan & pembayaran ---------------------------------------
create table public.invoices (
  id              uuid primary key default gen_random_uuid(),
  invoice_no      text not null unique,
  client_id       text not null references public.clients(id),
  period_start    date not null,
  period_end      date not null,
  total           bigint not null,
  service_charge  boolean not null default false,
  status          text not null default 'Menunggu Persetujuan'
                  check (status in ('Menunggu Persetujuan', 'Menunggu Pembayaran',
                                    'Menunggu Verifikasi', 'Lunas', 'Jatuh Tempo', 'Dibatalkan')),
  due_date        date,
  pdf_path        text,          -- path di bucket 'invoices': <client_id>/<file>.pdf
  approved_by     uuid references auth.users(id),
  approved_at     timestamptz,
  created_by      uuid references auth.users(id),
  created_at      timestamptz not null default now()
);
create index invoices_client on public.invoices (client_id, period_start desc);

create table public.payments (
  id            uuid primary key default gen_random_uuid(),
  invoice_id    uuid not null references public.invoices(id) on delete cascade,
  client_id     text not null references public.clients(id),
  amount        bigint not null check (amount > 0),
  proof_path    text not null,   -- path di bucket 'payment-proofs': <client_id>/<file>
  status        text not null default 'Menunggu Verifikasi'
                check (status in ('Menunggu Verifikasi', 'Diterima', 'Ditolak')),
  submitted_by  uuid not null default auth.uid() references auth.users(id),
  submitted_at  timestamptz not null default now(),
  verified_by   uuid references auth.users(id),
  verified_at   timestamptz,
  note          text
);

-- ---------- Booking & tiket --------------------------------------------
create table public.bookings (
  id             uuid primary key default gen_random_uuid(),
  client_id      text not null references public.clients(id),
  receiver_name  text not null,
  address        text not null,
  city           text not null,
  phone          text not null,
  weight_kg      numeric(10,2) not null check (weight_kg > 0),
  service        text,
  contents       text,
  status         text not null default 'Menunggu'
                 check (status in ('Menunggu', 'Diproses', 'Dibatalkan')),
  awb            text,
  created_by     uuid not null default auth.uid() references auth.users(id),
  created_at     timestamptz not null default now()
);

create table public.tickets (
  id          uuid primary key default gen_random_uuid(),
  client_id   text not null references public.clients(id),
  awb         text references public.shipments(awb),
  subject     text not null,
  status      text not null default 'Baru' check (status in ('Baru', 'Diproses', 'Selesai')),
  created_by  uuid not null default auth.uid() references auth.users(id),
  created_at  timestamptz not null default now()
);

create table public.ticket_messages (
  id          bigint generated always as identity primary key,
  ticket_id   uuid not null references public.tickets(id) on delete cascade,
  author      uuid not null default auth.uid() references auth.users(id),
  body        text not null,
  created_at  timestamptz not null default now()
);

-- ---------- Internal: laporan vendor & audit ---------------------------
create table public.vendor_reports (
  id            uuid primary key default gen_random_uuid(),
  vendor        text not null,
  file_path     text not null,   -- bucket 'vendor-reports'
  uploaded_by   uuid references auth.users(id),
  uploaded_at   timestamptz not null default now(),
  rows_new      int,
  rows_updated  int,
  rows_failed   int
);

create table public.audit_log (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  actor   uuid,
  action  text not null,
  target  text,
  detail  jsonb
);

-- =====================================================================
-- Fungsi bantu hak akses (security definer: membaca profiles tanpa
-- terkena RLS, tetapi hanya mengembalikan data milik pemanggil)
-- =====================================================================
create function public.is_master() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'master' and active
  );
$$;

create function public.my_client_ids() returns setof text
language sql stable security definer set search_path = public as $$
  select p.client_id from public.profiles p
   where p.id = auth.uid() and p.active and p.role = 'client'
  union
  select c.id from public.profiles p
    join public.clients c on c.group_id = p.group_id
   where p.id = auth.uid() and p.active and p.role = 'group';
$$;

create function public.my_group_id() returns text
language sql stable security definer set search_path = public as $$
  select group_id from public.profiles
   where id = auth.uid() and active and role = 'group';
$$;

revoke all on function public.is_master()      from public, anon;
revoke all on function public.my_client_ids()  from public, anon;
revoke all on function public.my_group_id()    from public, anon;
grant execute on function public.is_master()     to authenticated;
grant execute on function public.my_client_ids() to authenticated;
grant execute on function public.my_group_id()   to authenticated;

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.client_groups    enable row level security;
alter table public.clients          enable row level security;
alter table public.client_pricing   enable row level security;
alter table public.client_aliases   enable row level security;
alter table public.profiles         enable row level security;
alter table public.shipments        enable row level security;
alter table public.shipment_costs   enable row level security;
alter table public.shipment_events  enable row level security;
alter table public.invoices         enable row level security;
alter table public.payments         enable row level security;
alter table public.bookings         enable row level security;
alter table public.tickets          enable row level security;
alter table public.ticket_messages  enable row level security;
alter table public.vendor_reports   enable row level security;
alter table public.audit_log        enable row level security;

-- Pengunjung yang belum login tidak boleh menyentuh apa pun.
revoke all on all tables in schema public from anon;

-- Master: akses penuh ke semua tabel
do $$
declare t text;
begin
  foreach t in array array['client_groups','clients','client_pricing','client_aliases',
    'profiles','shipments','shipment_costs','shipment_events','invoices','payments',
    'bookings','tickets','ticket_messages','vendor_reports','audit_log']
  loop
    execute format(
      'create policy master_all on public.%I for all to authenticated
         using (public.is_master()) with check (public.is_master())', t);
  end loop;
end $$;

-- Tabel internal (client_pricing, client_aliases, shipment_costs,
-- vendor_reports, audit_log) SENGAJA tidak punya policy lain: klien dan
-- grup tidak bisa membaca satu baris pun.

-- Grup & klien: lihat datanya sendiri
create policy own_group_read on public.client_groups for select to authenticated
  using (id = public.my_group_id()
         or id in (select group_id from public.clients
                    where id in (select public.my_client_ids())));

create policy own_clients_read on public.clients for select to authenticated
  using (id in (select public.my_client_ids()));

-- Profil: hanya profil sendiri; tidak bisa mengubah peran sendiri
create policy own_profile_read on public.profiles for select to authenticated
  using (id = auth.uid());

-- Kiriman & riwayat
create policy own_shipments_read on public.shipments for select to authenticated
  using (client_id in (select public.my_client_ids()));

create policy own_events_read on public.shipment_events for select to authenticated
  using (awb in (select awb from public.shipments
                  where client_id in (select public.my_client_ids())));

-- Invoice: baca milik sendiri; persetujuan lewat fungsi approve_invoice()
create policy own_invoices_read on public.invoices for select to authenticated
  using (client_id in (select public.my_client_ids()));

-- Pembayaran: baca & kirim bukti untuk invoice milik sendiri
create policy own_payments_read on public.payments for select to authenticated
  using (client_id in (select public.my_client_ids()));

create policy own_payments_insert on public.payments for insert to authenticated
  with check (
    client_id in (select public.my_client_ids())
    and submitted_by = auth.uid()
    and status = 'Menunggu Verifikasi'
    and verified_by is null
    and exists (select 1 from public.invoices i
                 where i.id = invoice_id and i.client_id = payments.client_id
                   and i.status in ('Menunggu Pembayaran', 'Jatuh Tempo'))
  );

-- Booking: baca & buat untuk klien sendiri (grup: untuk anggota grup)
create policy own_bookings_read on public.bookings for select to authenticated
  using (client_id in (select public.my_client_ids()));

create policy own_bookings_insert on public.bookings for insert to authenticated
  with check (client_id in (select public.my_client_ids())
              and created_by = auth.uid()
              and status = 'Menunggu' and awb is null);

-- Tiket
create policy own_tickets_read on public.tickets for select to authenticated
  using (client_id in (select public.my_client_ids()));

create policy own_tickets_insert on public.tickets for insert to authenticated
  with check (client_id in (select public.my_client_ids())
              and created_by = auth.uid() and status = 'Baru'
              and (awb is null or exists (select 1 from public.shipments s
                    where s.awb = tickets.awb and s.client_id = tickets.client_id)));

create policy own_ticket_msgs_read on public.ticket_messages for select to authenticated
  using (ticket_id in (select id from public.tickets
                        where client_id in (select public.my_client_ids())));

create policy own_ticket_msgs_insert on public.ticket_messages for insert to authenticated
  with check (author = auth.uid()
              and ticket_id in (select id from public.tickets
                                 where client_id in (select public.my_client_ids())
                                   and status <> 'Selesai'));

-- =====================================================================
-- Aksi klien yang mengubah status (dijalankan di server, dengan cek)
-- =====================================================================
create function public.approve_invoice(p_invoice uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_client text;
begin
  select client_id into v_client from public.invoices
   where id = p_invoice and status = 'Menunggu Persetujuan';
  if v_client is null or v_client not in (select public.my_client_ids()) then
    raise exception 'Invoice tidak ditemukan atau tidak bisa disetujui';
  end if;
  update public.invoices
     set status = 'Menunggu Pembayaran', approved_by = auth.uid(), approved_at = now()
   where id = p_invoice;
  insert into public.audit_log (actor, action, target)
  values (auth.uid(), 'invoice.approve', p_invoice::text);
end $$;
revoke all on function public.approve_invoice(uuid) from public, anon;
grant execute on function public.approve_invoice(uuid) to authenticated;

-- Saat klien mengirim bukti bayar, invoice berpindah ke 'Menunggu Verifikasi'
create function public.on_payment_submitted() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.invoices set status = 'Menunggu Verifikasi'
   where id = new.invoice_id and status in ('Menunggu Pembayaran', 'Jatuh Tempo');
  insert into public.audit_log (actor, action, target, detail)
  values (auth.uid(), 'payment.submit', new.invoice_id::text,
          jsonb_build_object('amount', new.amount));
  return new;
end $$;
create trigger payment_submitted after insert on public.payments
  for each row execute function public.on_payment_submitted();

-- Master memverifikasi pembayaran -> invoice Lunas
create function public.verify_payment(p_payment uuid, p_accept boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_invoice uuid;
begin
  if not public.is_master() then raise exception 'Hanya master'; end if;
  update public.payments
     set status = case when p_accept then 'Diterima' else 'Ditolak' end,
         verified_by = auth.uid(), verified_at = now(), note = p_note
   where id = p_payment and status = 'Menunggu Verifikasi'
  returning invoice_id into v_invoice;
  if v_invoice is null then raise exception 'Pembayaran tidak ditemukan'; end if;
  update public.invoices
     set status = case when p_accept then 'Lunas' else 'Menunggu Pembayaran' end
   where id = v_invoice;
  insert into public.audit_log (actor, action, target, detail)
  values (auth.uid(), 'payment.verify', p_payment::text, jsonb_build_object('accept', p_accept));
end $$;
revoke all on function public.verify_payment(uuid, boolean, text) from public, anon;
grant execute on function public.verify_payment(uuid, boolean, text) to authenticated;

-- =====================================================================
-- Storage: bucket privat, path diawali kode klien
-- =====================================================================
insert into storage.buckets (id, name, public) values
  ('invoices', 'invoices', false),
  ('payment-proofs', 'payment-proofs', false),
  ('bookings', 'bookings', false),
  ('vendor-reports', 'vendor-reports', false)
on conflict (id) do nothing;

create policy storage_master_all on storage.objects for all to authenticated
  using (public.is_master()) with check (public.is_master());

create policy storage_client_read on storage.objects for select to authenticated
  using (bucket_id in ('invoices', 'payment-proofs', 'bookings')
         and (storage.foldername(name))[1] in (select public.my_client_ids()));

create policy storage_client_upload on storage.objects for insert to authenticated
  with check (bucket_id in ('payment-proofs', 'bookings')
              and (storage.foldername(name))[1] in (select public.my_client_ids()));
