-- 0023: Rasio harga PKS terhadap tarif publish per vendor+layanan (dari file PKS resmi user 2026-12-11).
-- Dipakai Cek Ongkir untuk menampilkan biaya vendor & selisih HANYA ke akun master/admin tim. Klien tidak bisa membaca (RLS).
-- Aman dijalankan ulang.
create table if not exists public.vendor_pks_ratio (
  vendor  text not null,
  service text not null,
  ratio   numeric(6,4) not null check (ratio > 0),
  note    text,
  primary key (vendor, service)
);
alter table public.vendor_pks_ratio enable row level security;
drop policy if exists vendor_pks_ratio_master on public.vendor_pks_ratio;
create policy vendor_pks_ratio_master on public.vendor_pks_ratio for select to authenticated using (public.is_master());
revoke all on public.vendor_pks_ratio from anon;
grant select on public.vendor_pks_ratio to authenticated;
insert into public.vendor_pks_ratio (vendor, service, ratio, note) values
  ('Sicepat', 'REG', 0.65, 'Special Rate Harga Diskon'),
  ('Sicepat', 'BEST', 0.85, 'Special Rate Harga Diskon'),
  ('Sicepat', 'GOKIL', 0.85, 'Special Rate Harga Diskon'),
  ('ID Express', 'REGULER', 0.70, 'Rate PKS diskon Regular'),
  ('ID Express', 'LITE', 0.85, 'Rate PKS diskon Lite'),
  ('ID Express', 'IDTRUCK', 0.85, 'Rate PKS diskon Kargo'),
  ('Lion Parcel', 'ASURANSI', 0.0027, 'Biaya asuransi vendor (% nilai barang)'),
  ('ID Express', 'ASURANSI', 0.002, 'Biaya asuransi vendor (% nilai barang)'),
  ('Sicepat', 'ASURANSI', 0.0025, 'Biaya asuransi vendor (% nilai barang)')
on conflict (vendor, service) do update set ratio = excluded.ratio, note = excluded.note;
