-- 0028: Integrasi API Lion Parcel (disiapkan 2026-12-12, BELUM dijalankan; tunggu token dari Lion).
-- Log mentah, tarif final per STT (sumber kebenaran = Tracking API, chargeable_total_tariff), kolom order Lion di booking.
-- Semua tabel khusus master. Aman dijalankan ulang.
create table if not exists public.lion_api_log (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  kind     text not null,            -- 'webhook' | 'track' | 'order.*' | 'tariff'
  stt_no   text,
  payload  jsonb not null,
  applied  boolean not null default false,
  note     text
);
create index if not exists lion_api_log_stt on public.lion_api_log (stt_no, at desc);
alter table public.lion_api_log enable row level security;
drop policy if exists master_all on public.lion_api_log;
create policy master_all on public.lion_api_log for all to authenticated using (public.is_master()) with check (public.is_master());
grant select on public.lion_api_log to authenticated;
grant all on public.lion_api_log to service_role;

-- Ringkasan tarif & perjalanan per resi (awb = STT awal di dashboard). Harga klien TIDAK diubah otomatis.
create table if not exists public.lion_tariff (
  awb                      text primary key,
  account                  text,          -- 'b2b' | 'b2c' (token Lion yang menemukan STT ini)
  last_stt                 text,          -- STT terakhir dalam rantai (retur / reroute membuat STT baru)
  journey_type             text,          -- '' | reroute | return | return-reroute | returnhq | cancel
  status_code              text,
  is_final                 boolean not null default false,
  chargeable_weight        numeric(10,2),
  chargeable_total_tariff  bigint,        -- total final termasuk perjalanan lanjutan (retur, reroute, ...)
  total_tariff             bigint,        -- tarif perjalanan awal saja
  summary_shipping_fee     bigint,
  reason_code              text,
  updated_at               timestamptz not null default now()
);
alter table public.lion_tariff enable row level security;
drop policy if exists master_all on public.lion_tariff;
create policy master_all on public.lion_tariff for all to authenticated using (public.is_master()) with check (public.is_master());
grant select on public.lion_tariff to authenticated;
grant all on public.lion_tariff to service_role;

alter table public.lion_tariff add column if not exists account text;
alter table public.bookings add column if not exists lion_account     text;   -- 'b2b' | 'b2c' (token yang dipakai membuat STT)
alter table public.bookings add column if not exists lion_state       text;   -- 'terkirim' | 'gagal'
alter table public.bookings add column if not exists lion_error       text;
alter table public.bookings add column if not exists lion_sent_at     timestamptz;
alter table public.bookings add column if not exists lion_label_url   text;
grant select, update on public.bookings to service_role;
