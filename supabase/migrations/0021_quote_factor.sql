-- 0021: Cek Ongkir klien (permintaan user 2026-12-10).
-- Faktor harga per klien per vendor+layanan terhadap tarif publish resmi (Lion / Sicepat), dihitung admin
-- dari aturan harga Master Klien. Klien hanya bisa membaca faktor miliknya sendiri; biaya vendor & markup tidak dibuka.
-- Aman dijalankan ulang.
create table if not exists public.client_quote_factor (
  client_id  text not null references public.clients(id) on delete cascade,
  vendor     text not null,
  service    text not null,
  factor     numeric(8,4) not null check (factor > 0),
  updated_at timestamptz not null default now(),
  primary key (client_id, vendor, service)
);
alter table public.client_quote_factor enable row level security;
drop policy if exists quote_read_own on public.client_quote_factor;
drop policy if exists quote_master_all on public.client_quote_factor;
create policy quote_read_own on public.client_quote_factor for select to authenticated
  using (client_id in (select public.my_client_ids()));
create policy quote_master_all on public.client_quote_factor for all to authenticated
  using (public.is_master()) with check (public.is_master());
grant select, insert, update, delete on public.client_quote_factor to authenticated;
