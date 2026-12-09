-- 0015: kendala pada resi yang SUDAH POD otomatis selesai (data lama), dan seterusnya
-- resi berstatus POD tidak pernah lagi menyimpan kendala terbuka. Butuh 0012. Aman dijalankan ulang.
begin;

-- Mulai sekarang: setiap kali resi berstatus POD, kendalanya dikosongkan (bukan hanya saat status baru berubah).
create or replace function public.clear_issue_on_pod() returns trigger
language plpgsql as $$
begin
  if new.status = 5 and new.issue is not null then
    new.issue := null;
  end if;
  return new;
end $$;
drop trigger if exists clear_issue_pod on public.shipments;
create trigger clear_issue_pod before insert or update on public.shipments
  for each row execute function public.clear_issue_on_pod();

-- Data lama: resi POD yang masih punya kendala -> kendala ditutup otomatis (riwayat tetap tersimpan).
update public.shipments set issue = null, updated_at = now() where status = 5 and issue is not null;

-- Riwayat yang masih terbuka padahal resinya sudah POD.
update public.shipment_issues i
   set resolved_at = now(), resolved_by_email = 'sistem', resolution = 'Otomatis: paket terkirim (POD)', auto_resolved = true
  from public.shipments s
 where s.awb = i.awb and s.status = 5 and i.resolved_at is null;

commit;

select count(*) as kendala_masih_terbuka from public.shipment_issues where resolved_at is null;
