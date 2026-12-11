-- 0024: Komponen keuntungan per klien per vendor+layanan untuk Cek Ongkir (permintaan user 2026-12-11).
-- ours_factor = harga kita (tanpa titipan) ÷ tarif publish; ko_factor = cashback dipotong ÷ tarif publish.
-- Dihitung admin dari aturan Master Klien (sama dengan Kalkulator Internal). HANYA master yang bisa membaca. Aman dijalankan ulang.
create table if not exists public.client_quote_net (
  client_id   text not null references public.clients(id) on delete cascade,
  vendor      text not null,
  service     text not null,
  ours_factor numeric(8,4) not null,
  ko_factor   numeric(8,4) not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (client_id, vendor, service)
);
alter table public.client_quote_net enable row level security;
drop policy if exists client_quote_net_master on public.client_quote_net;
create policy client_quote_net_master on public.client_quote_net for all to authenticated
  using (public.is_master()) with check (public.is_master());
revoke all on public.client_quote_net from anon;
grant select, insert, update, delete on public.client_quote_net to authenticated;
