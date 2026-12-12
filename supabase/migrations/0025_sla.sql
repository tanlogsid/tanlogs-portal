-- 0025: Performa SLA per resi (permintaan user 2026-12-12).
-- sla_days     : SLA resi dalam hari (Lion: kolom "sla" Daily Report; ID Express: SLA ratecard resmi per kecamatan tujuan).
-- delivered_at : waktu paket diterima (Lion "pod date", ID Express "Tanggal Tiba Di Tujuan").
--                Bila tidak ada di file, diisi otomatis saat status resi berubah menjadi POD.
-- Aman dijalankan ulang.
alter table public.shipments add column if not exists sla_days     smallint;
alter table public.shipments add column if not exists delivered_at timestamptz;

create or replace function public.set_delivered_at() returns trigger
language plpgsql as $$
begin
  if new.status = 5 and new.delivered_at is null and (tg_op = 'UPDATE' and old.status is distinct from 5) then
    new.delivered_at := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_set_delivered_at on public.shipments;
create trigger trg_set_delivered_at before update on public.shipments
  for each row execute function public.set_delivered_at();
