-- 0014: perbaikan trigger kendala dari 0012.
-- Di 0012 versi awal, resi BARU yang langsung punya kendala gagal disimpan (riwayat dicatat sebelum resinya ada).
-- Jalankan ini bila 0012 sudah pernah dijalankan. Aman dijalankan ulang.
begin;
-- BEFORE: paket terkirim (POD) => kendala otomatis dikosongkan.
create or replace function public.clear_issue_on_pod() returns trigger
language plpgsql as $$
begin
  if new.status = 5 and old.status is distinct from 5 and new.issue is not null then
    new.issue := null;
  end if;
  return new;
end $$;
drop trigger if exists clear_issue_pod on public.shipments;
create trigger clear_issue_pod before update on public.shipments
  for each row execute function public.clear_issue_on_pod();

-- AFTER: catat riwayat (baris resi sudah ada, jadi foreign key aman untuk resi baru).
create or replace function public.track_shipment_issue() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := coalesce(auth.jwt() ->> 'email', 'sistem');
begin
  if tg_op = 'UPDATE' and old.issue is not null and new.issue is distinct from old.issue then
    update public.shipment_issues
       set resolved_at = now(), resolved_by_email = who,
           resolution = case when new.issue is null and new.status = 5 then 'Otomatis: paket terkirim (POD)'
                             when new.issue is null then 'Kendala ditutup'
                             else 'Diganti kendala baru: ' || new.issue end,
           auto_resolved = (new.issue is null and new.status = 5)
     where awb = new.awb and resolved_at is null;
  end if;
  if new.issue is not null and (tg_op = 'INSERT' or new.issue is distinct from old.issue) then
    insert into public.shipment_issues (awb, client_id, vendor, issue) values (new.awb, new.client_id, new.vendor, new.issue)
    on conflict do nothing;
  end if;
  if tg_op = 'UPDATE' and new.client_id is distinct from old.client_id then
    update public.shipment_issues set client_id = new.client_id where awb = new.awb;
  end if;
  return null;
end $$;
drop trigger if exists track_issue on public.shipments;
-- Pasang pencatat riwayat hanya bila tabel shipment_issues (dari 0012) sudah ada.
do $$ begin
  if to_regclass('public.shipment_issues') is not null then
    create trigger track_issue after insert or update on public.shipments
      for each row execute function public.track_shipment_issue();
  else
    raise notice 'Tabel shipment_issues belum ada: jalankan 0012 (sudah termasuk perbaikan ini).';
  end if;
end $$;
commit;
