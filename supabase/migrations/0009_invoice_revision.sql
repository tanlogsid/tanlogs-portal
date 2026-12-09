-- Alur revisi invoice (9 Des 2026).
-- Klien bisa meminta revisi dengan catatan -> status 'Revisi Diminta'.
-- TANLOGS lalu menerbitkan invoice pengganti (nomor -02, -03, ...) sehingga
-- invoice lama berstatus 'Direvisi', atau menolak permintaan dengan balasan.

-- 1) Status baru.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.invoices'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.invoices drop constraint %I', c);
  end loop;
end $$;
alter table public.invoices add constraint invoices_status_check
  check (status in ('Menunggu Persetujuan', 'Menunggu Pembayaran', 'Menunggu Verifikasi',
                    'Lunas', 'Jatuh Tempo', 'Dibatalkan', 'Revisi Diminta', 'Direvisi'));

-- 2) Kolom revisi.
alter table public.invoices add column if not exists revision_note         text;
alter table public.invoices add column if not exists revision_requested_at timestamptz;
alter table public.invoices add column if not exists revision_requested_by uuid references auth.users(id);
alter table public.invoices add column if not exists revision_reply        text;
alter table public.invoices add column if not exists replaces              uuid references public.invoices(id);

-- 3) Klien meminta revisi (hanya invoice miliknya yang belum dibayar).
create or replace function public.request_invoice_revision(p_invoice uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare v_client text;
begin
  if coalesce(length(trim(p_note)), 0) < 5 then
    raise exception 'Tuliskan alasan revisi (minimal 5 karakter)';
  end if;
  select client_id into v_client from public.invoices
   where id = p_invoice and status in ('Menunggu Persetujuan', 'Menunggu Pembayaran', 'Jatuh Tempo');
  if v_client is null or v_client not in (select public.my_client_ids()) then
    raise exception 'Invoice tidak ditemukan atau tidak bisa direvisi';
  end if;
  update public.invoices
     set status = 'Revisi Diminta', revision_note = left(trim(p_note), 2000),
         revision_requested_at = now(), revision_requested_by = auth.uid(), revision_reply = null
   where id = p_invoice;
end $$;
revoke all on function public.request_invoice_revision(uuid, text) from public, anon;
grant execute on function public.request_invoice_revision(uuid, text) to authenticated, service_role;
