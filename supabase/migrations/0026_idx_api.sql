-- 0026: Integrasi API ID Express Tahap 1 (disiapkan 2026-12-12, BELUM dijalankan; tunggu kunci sandbox).
-- Semua data mentah dari ID Express disimpan di log (khusus master) supaya bisa diaudit dan diproses ulang.
-- Aman dijalankan ulang.
create table if not exists public.idx_api_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  kind        text not null,                 -- 'status' | 'fee' | 'sync'
  waybill_no  text,
  payload     jsonb not null,
  applied     boolean not null default false,
  note        text
);
create index if not exists idx_api_log_waybill on public.idx_api_log (waybill_no, at desc);
alter table public.idx_api_log enable row level security;
drop policy if exists master_all on public.idx_api_log;
create policy master_all on public.idx_api_log for all to authenticated using (public.is_master()) with check (public.is_master());
grant select on public.idx_api_log to authenticated;
grant all on public.idx_api_log to service_role;

-- Berat & ongkir final dari ID Express (webhook 4.2), khusus master. Belum mengubah harga klien otomatis.
create table if not exists public.idx_fee (
  waybill_no         text primary key,
  express_type       text,
  actual_weight_g    integer,
  volumetric_weight_g integer,
  calculated_weight_g integer,
  city_name          text,
  actual_city_name   text,
  actual_district    text,
  total_shipping_fee bigint,
  received_at        timestamptz not null default now()
);
alter table public.idx_fee enable row level security;
drop policy if exists master_all on public.idx_fee;
create policy master_all on public.idx_fee for all to authenticated using (public.is_master()) with check (public.is_master());
grant select on public.idx_fee to authenticated;
grant all on public.idx_fee to service_role;
