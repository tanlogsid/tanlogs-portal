-- 0037: Peran STAF untuk admin tim (perintah Bos 2026-12-16).
-- Staf = akun admin tim (peran master) dengan tanda staff = true. Staf mengerjakan operasional
-- (resi, booking, kendala, tiket, tagihan, invoice, bukti bayar) TANPA bisa membaca angka keuntungan:
-- biaya vendor, margin, titipan/cashback per resi (shipment_costs), aturan harga (client_pricing),
-- tarif PKS vendor, Laporan Vendor, Audit Log, Keuntungan Bersih, Finance, dan CRM.
-- Pembatasan dipasang di database (RLS), bukan hanya disembunyikan di layar.
--
-- Cara kerja: is_master() sekarang PALSU untuk staf, jadi semua policy "master_all" yang sudah ada
-- otomatis menolak staf. Lalu staf diberi policy sendiri hanya untuk tabel operasional.
-- Pemilik dan admin tim penuh yang sudah ada TIDAK berubah (staff = false).
-- Aman dijalankan ulang.

-- 1) Kolom penanda staf
alter table public.profiles add column if not exists staff boolean not null default false;
alter table public.profiles drop constraint if exists profiles_staff_master;
alter table public.profiles add constraint profiles_staff_master check (not staff or role = 'master');

-- 2) Fungsi hak akses
create or replace function public.is_master() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'master' and active and not staff
  );
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'master' and active and staff
  );
$$;

-- Internal = admin penuh ATAU staf (untuk pekerjaan operasional bersama).
create or replace function public.is_internal() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'master' and active
  );
$$;
revoke all on function public.is_staff()    from public, anon;
revoke all on function public.is_internal() from public, anon;
grant execute on function public.is_staff()    to authenticated;
grant execute on function public.is_internal() to authenticated;

-- 3) Penjaga profil: hanya PEMILIK yang boleh mengubah tanda staf; pemilik tidak bisa dijadikan staf.
create or replace function public.guard_master_profiles() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_owner uuid;
begin
  -- auth.uid() kosong = server (Edge Function dengan service role) atau SQL Editor.
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.role = 'master' then raise exception 'Akun master tidak bisa dihapus dari aplikasi'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.role = 'master' then raise exception 'Akun master dibuat lewat fungsi invite-user'; end if;
    if new.staff then raise exception 'Akun staf dibuat lewat fungsi invite-user'; end if;
    return new;
  end if;
  -- UPDATE
  if new.role is distinct from old.role and (old.role = 'master' or new.role = 'master') then
    raise exception 'Peran master tidak bisa diubah dari aplikasi';
  end if;
  if new.staff is distinct from old.staff then
    if not public.is_owner() then raise exception 'Hanya pemilik yang boleh mengubah peran staf'; end if;
    select id into v_owner from public.profiles where role = 'master' order by created_at, id limit 1;
    if new.staff and old.id = v_owner then raise exception 'Akun pemilik tidak bisa dijadikan staf'; end if;
  end if;
  if old.role = 'master' and old.id <> auth.uid() and not public.is_owner() then
    raise exception 'Hanya pemilik yang boleh mengubah akun admin lain';
  end if;
  if old.role = 'master' and old.id = auth.uid() and new.active is distinct from old.active then
    raise exception 'Tidak bisa menonaktifkan akun sendiri';
  end if;
  return new;
end;
$$;

-- 4) Policy khusus staf: hanya tabel operasional.
--    TIDAK diberikan (staf tidak bisa membaca satu baris pun): shipment_costs, client_pricing,
--    client_quote_net, lion_pks_rate, lion_pks_fwd, vendor_pks_ratio, lion_tariff, lion_api_log,
--    vendor_reports, report_inbox, audit_log (baca), profiles akun lain, semua tabel fin_* dan crm_*.
do $$
declare t text;
begin
  -- Baca saja
  foreach t in array array['clients', 'client_groups', 'client_aliases', 'client_quote_factor', 'app_settings'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists staff_read on public.%I', t);
      execute format('create policy staff_read on public.%I for select to authenticated using (public.is_staff())', t);
    end if;
  end loop;
  -- Baca, tambah, ubah (tanpa hapus)
  foreach t in array array['shipments', 'payments'] loop
    execute format('drop policy if exists staff_rw on public.%I', t);
    execute format('drop policy if exists staff_read on public.%I', t);
    execute format('drop policy if exists staff_ins on public.%I', t);
    execute format('drop policy if exists staff_upd on public.%I', t);
    execute format('create policy staff_read on public.%I for select to authenticated using (public.is_staff())', t);
    execute format('create policy staff_ins on public.%I for insert to authenticated with check (public.is_staff())', t);
    execute format('create policy staff_upd on public.%I for update to authenticated using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
  -- Penuh (operasional)
  foreach t in array array['shipment_events', 'shipment_issues', 'bookings', 'tickets', 'ticket_messages',
                           'invoices', 'invoice_lines', 'invoice_line_internal'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists staff_all on public.%I', t);
      execute format('create policy staff_all on public.%I for all to authenticated using (public.is_staff()) with check (public.is_staff())', t);
    end if;
  end loop;
end $$;

-- File invoice, bukti bayar, dan lampiran booking (bukan file laporan vendor).
drop policy if exists storage_staff_ops on storage.objects;
create policy storage_staff_ops on storage.objects for all to authenticated
  using (public.is_staff() and bucket_id in ('invoices', 'payment-proofs', 'bookings'))
  with check (public.is_staff() and bucket_id in ('invoices', 'payment-proofs', 'bookings'));

-- 5) Fungsi operasional yang juga boleh dijalankan staf (isi sama, cek diganti is_internal).
create or replace function public.verify_payment(p_payment uuid, p_accept boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_invoice uuid;
begin
  if not public.is_internal() then raise exception 'Hanya admin'; end if;
  update public.payments
     set status = case when p_accept then 'Diterima' else 'Ditolak' end,
         verified_by = auth.uid(), verified_at = now(), note = p_note
   where id = p_payment and status = 'Menunggu Verifikasi'
  returning invoice_id into v_invoice;
  if v_invoice is null then raise exception 'Pembayaran tidak ditemukan'; end if;
  update public.invoices
     set status = case when p_accept then 'Lunas' else 'Menunggu Pembayaran' end
   where id = v_invoice;
  insert into public.audit_log (actor, action, target, detail)
  values (auth.uid(), 'payment.verify', p_payment::text, jsonb_build_object('accept', p_accept));
end $$;
revoke all on function public.verify_payment(uuid, boolean, text) from public, anon;
grant execute on function public.verify_payment(uuid, boolean, text) to authenticated;

create or replace function public.resolve_issue(p_awb text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_internal() then raise exception 'Khusus akun admin'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Isi catatan penyelesaian'; end if;
  update public.shipment_issues
     set resolved_at = now(), resolved_by_email = coalesce(auth.jwt() ->> 'email', 'master'), resolution = left(trim(p_note), 500), auto_resolved = false
   where awb = p_awb and resolved_at is null;
  update public.shipments set issue = null, updated_at = now() where awb = p_awb;
end $$;
revoke all on function public.resolve_issue(text, text) from public, anon;
grant execute on function public.resolve_issue(text, text) to authenticated;

-- 6) Saklar service charge 1,1% per klien untuk invoice yang dibuat staf (hanya kolom ini dari client_pricing;
--    markup, cashback, dan dasar harga tetap tertutup).
create or replace function public.client_service_charges()
returns table (client_id text, service_charge boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_internal() then raise exception 'Khusus admin'; end if;
  return query select p.client_id, coalesce(p.service_charge, false) from public.client_pricing p;
end $$;
revoke all on function public.client_service_charges() from public, anon;
grant execute on function public.client_service_charges() to authenticated;

-- Selesai. Cek cepat (hasilnya: semua akun admin lama staff = false):
select email, display_name, staff, active from public.profiles where role = 'master' order by created_at, id;
