-- 0012: riwayat kendala pengiriman (tidak dihapus saat selesai) + koreksi asuransi ID Express Jannah.

-- 1) Koreksi (keputusan user 2026-12-09): asuransi ID Express Jannah sudah termasuk di harga klien
--    (rumus lama: standar + asuransi 0,2%), jadi baris asuransi terpisah dinolkan agar tidak tertagih dua kali.
update public.shipments set insurance_fee = 0
 where vendor = 'ID Express' and client_id = 'KT100102' and insurance_fee > 0;

-- 2) Riwayat kendala: satu baris per kejadian kendala, ditutup (bukan dihapus) saat selesai.
create table if not exists public.shipment_issues (
  id                 bigint generated always as identity primary key,
  awb                text not null references public.shipments(awb) on delete cascade,
  client_id          text not null,
  vendor             text,
  issue              text not null,
  opened_at          timestamptz not null default now(),
  resolved_at        timestamptz,
  resolved_by_email  text,
  resolution         text,
  auto_resolved      boolean not null default false
);
create index if not exists shipment_issues_awb on public.shipment_issues (awb);
create index if not exists shipment_issues_opened on public.shipment_issues (opened_at desc);
create unique index if not exists shipment_issues_one_open on public.shipment_issues (awb) where resolved_at is null;

alter table public.shipment_issues enable row level security;
drop policy if exists master_all on public.shipment_issues;
drop policy if exists own_issues_read on public.shipment_issues;
create policy master_all on public.shipment_issues for all to authenticated using (public.is_master()) with check (public.is_master());
create policy own_issues_read on public.shipment_issues for select to authenticated using (client_id in (select public.my_client_ids()));
grant select, insert, update on public.shipment_issues to authenticated;
grant all on public.shipment_issues to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Pencatat otomatis pada shipments:
--  - status menjadi Delivered (5) => kendala otomatis selesai (issue dikosongkan)
--  - kendala baru / berubah => buka baris baru; kendala hilang => tutup baris yang terbuka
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
create trigger track_issue after insert or update on public.shipments
  for each row execute function public.track_shipment_issue();

-- Tandai selesai manual (master) dengan catatan; data kendala tetap tersimpan.
create or replace function public.resolve_issue(p_awb text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_master() then raise exception 'Khusus akun master'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Isi catatan penyelesaian'; end if;
  update public.shipment_issues
     set resolved_at = now(), resolved_by_email = coalesce(auth.jwt() ->> 'email', 'master'), resolution = left(trim(p_note), 500), auto_resolved = false
   where awb = p_awb and resolved_at is null;
  update public.shipments set issue = null, updated_at = now() where awb = p_awb;
end $$;
revoke all on function public.resolve_issue(text, text) from public, anon;
grant execute on function public.resolve_issue(text, text) to authenticated;

-- Isi awal: kendala yang sedang terbuka sekarang.
insert into public.shipment_issues (awb, client_id, vendor, issue, opened_at)
select s.awb, s.client_id, s.vendor, s.issue, coalesce(s.updated_at, s.created_at)
  from public.shipments s
 where s.issue is not null
   and not exists (select 1 from public.shipment_issues i where i.awb = s.awb and i.resolved_at is null);

-- Audit log untuk tabel baru (fungsi audit_row dari 0007).
drop trigger if exists audit_row on public.shipment_issues;
create trigger audit_row after insert or update or delete on public.shipment_issues
  for each row execute function public.audit_row();
