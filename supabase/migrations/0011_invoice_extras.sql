-- 0011: biaya tambahan di invoice: wrapping dan diskon (asuransi & packing kayu sudah ada di 0010).
alter table public.invoices add column if not exists wrapping_qty    int    not null default 0;
alter table public.invoices add column if not exists wrapping_amount bigint not null default 0;
alter table public.invoices add column if not exists discount_amount bigint not null default 0;
alter table public.invoices add column if not exists discount_note   text;
do $$ begin
  alter table public.invoices add constraint invoices_extras_nonneg
    check (wrapping_qty >= 0 and wrapping_amount >= 0 and discount_amount >= 0 and packing_qty >= 0 and packing_amount >= 0);
exception when duplicate_object then null; end $$;
