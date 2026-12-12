-- 0027: Integrasi API ID Express Tahap 2 (disiapkan 2026-12-12, BELUM dijalankan; jalankan setelah 0026).
-- Kolom order ID Express di booking + stok nomor resi cadangan (book/rebook). Aman dijalankan ulang.
alter table public.bookings add column if not exists idx_order_no     text;
alter table public.bookings add column if not exists idx_sorting_code text;
alter table public.bookings add column if not exists idx_min_sla      integer;
alter table public.bookings add column if not exists idx_max_sla      integer;
alter table public.bookings add column if not exists idx_express_type text;
alter table public.bookings add column if not exists idx_service_type text;   -- '00' pickup | '01' drop off
alter table public.bookings add column if not exists idx_state        text;   -- 'terkirim' | 'gagal' | 'dibatalkan'
alter table public.bookings add column if not exists idx_error        text;
alter table public.bookings add column if not exists idx_sent_at      timestamptz;
create unique index if not exists bookings_idx_order_no on public.bookings (idx_order_no) where idx_order_no is not null;

-- Nomor resi cadangan dari ID Express (5.1 book / 5.2 rebook), khusus master.
create table if not exists public.idx_waybill_pool (
  waybill_no  text primary key,
  expire_at   timestamptz not null,
  booking_id  uuid references public.bookings(id) on delete set null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
alter table public.idx_waybill_pool enable row level security;
drop policy if exists master_all on public.idx_waybill_pool;
create policy master_all on public.idx_waybill_pool for all to authenticated using (public.is_master()) with check (public.is_master());
grant select on public.idx_waybill_pool to authenticated;
grant all on public.idx_waybill_pool to service_role;
grant select, update on public.bookings to service_role;
