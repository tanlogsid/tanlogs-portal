-- 0022: Harga PKS Lion Parcel (rate lock CL32222) per layanan, permintaan user 2026-12-11.
-- Dipakai Kalkulator Internal sebagai biaya vendor Lion. HANYA akun master yang bisa membaca (biaya vendor rahasia).
-- Data diisi oleh workflow GitHub "load-lion-pks" dari supabase/data/lion_pks/*.csv.gz. Aman dijalankan ulang.
create table if not exists public.lion_pks_rate (
  product text not null,          -- REGPACK, JAGOPACK, BOSSPACK, BIGPACK
  o3      text not null,          -- kode kota asal (3LC)
  d3      text not null,          -- kode kota tujuan (3LC)
  w_from  int  not null,
  w_to    int  not null,
  flat    boolean not null,
  rate    numeric(12,2) not null, -- Rp (flat per tier atau per kg), belum termasuk pajak 1,1%
  sla     text,
  primary key (product, o3, d3, w_from)
);
create table if not exists public.lion_pks_fwd (
  product text not null,
  c3      text not null,          -- 3LC kecamatan
  kec     text not null,
  kota    text not null,
  ket     text,
  fwd_origin numeric(12,2) not null default 0,  -- Rp/kg
  sla_origin text,
  fwd_dest   numeric(12,2) not null default 0,  -- Rp/kg
  sla_dest   text,
  primary key (product, c3, kec, kota)
);
alter table public.lion_pks_rate enable row level security;
alter table public.lion_pks_fwd enable row level security;
drop policy if exists lion_pks_rate_master on public.lion_pks_rate;
drop policy if exists lion_pks_fwd_master on public.lion_pks_fwd;
create policy lion_pks_rate_master on public.lion_pks_rate for select to authenticated using (public.is_master());
create policy lion_pks_fwd_master on public.lion_pks_fwd for select to authenticated using (public.is_master());
revoke all on public.lion_pks_rate, public.lion_pks_fwd from anon;
grant select on public.lion_pks_rate, public.lion_pks_fwd to authenticated;
create index if not exists lion_pks_fwd_c3 on public.lion_pks_fwd (c3, kec);
