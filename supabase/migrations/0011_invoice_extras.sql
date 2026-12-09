-- 0011: biaya tambahan di invoice: wrapping dan diskon persen (asuransi & packing kayu sudah ada di 0010).
alter table public.invoices add column if not exists wrapping_qty    int    not null default 0;
alter table public.invoices add column if not exists wrapping_amount bigint not null default 0;
alter table public.invoices add column if not exists discount_amount bigint not null default 0;
alter table public.invoices add column if not exists discount_pct    numeric(5,2) not null default 0;
alter table public.invoices add column if not exists meterai_fee     bigint not null default 0;
-- Packing kayu per resi (otomatis dari data kiriman / laporan vendor), bisa diubah di draft.
alter table public.shipments     add column if not exists packing_fee bigint not null default 0;
alter table public.invoice_lines add column if not exists packing_fee bigint not null default 0;
do $$ begin
  alter table public.invoices add constraint invoices_extras_nonneg
    check (wrapping_qty >= 0 and wrapping_amount >= 0 and discount_amount >= 0 and discount_pct between 0 and 100 and meterai_fee >= 0 and packing_qty >= 0 and packing_amount >= 0);
exception when duplicate_object then null; end $$;
