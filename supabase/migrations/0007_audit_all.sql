-- Audit lengkap (9 Des 2026): semua perubahan data dan semua aktivitas penting
-- (login, unduhan, ekspor) tercatat dengan siapa, kapan, dan nilai sebelum/sesudah.
-- Audit log tidak bisa diubah atau dihapus dari aplikasi, termasuk oleh master.

-- 1) Kolom identitas pelaku disimpan saat kejadian (tetap terbaca walau akun dihapus).
alter table public.audit_log add column if not exists actor_email text;
alter table public.audit_log add column if not exists actor_role  text;
create index if not exists audit_log_at_idx on public.audit_log (at desc);
create index if not exists audit_log_actor_idx on public.audit_log (actor, at desc);

create or replace function public.audit_fill_actor() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.actor := coalesce(new.actor, auth.uid());
  if new.actor is not null then
    select p.email, p.role::text into new.actor_email, new.actor_role
      from public.profiles p where p.id = new.actor;
    if new.actor_email is null then
      select u.email into new.actor_email from auth.users u where u.id = new.actor;
    end if;
  else
    new.actor_role := 'sistem';
  end if;
  return new;
end $$;
drop trigger if exists audit_fill_actor on public.audit_log;
create trigger audit_fill_actor before insert on public.audit_log
  for each row execute function public.audit_fill_actor();

-- 2) Audit log hanya bisa DIBACA master; tulis hanya lewat fungsi/trigger di server.
drop policy if exists master_all on public.audit_log;
drop policy if exists master_read on public.audit_log;
create policy master_read on public.audit_log for select to authenticated using (public.is_master());
revoke insert, update, delete, truncate on public.audit_log from authenticated, anon;

-- 3) Catat setiap insert / update / delete pada tabel data.
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  k text;
  b jsonb := '{}'; a jsonb := '{}';
  tgt text;
begin
  tgt := coalesce(r->>'awb', r->>'invoice_no', r->>'id', r->>'client_id', r->>'alias');
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(n) loop
      if k not in ('updated_at') and (o->k) is distinct from (n->k) then
        b := b || jsonb_build_object(k, o->k);
        a := a || jsonb_build_object(k, n->k);
      end if;
    end loop;
    if a = '{}'::jsonb then return new; end if;   -- tidak ada yang berubah
  elsif tg_op = 'INSERT' then
    a := n;
  else
    b := o;
  end if;
  insert into public.audit_log (actor, action, target, detail)
  values (auth.uid(), tg_table_name || '.' || lower(tg_op), tgt,
          jsonb_strip_nulls(jsonb_build_object('before', nullif(b, '{}'::jsonb), 'after', nullif(a, '{}'::jsonb))));
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['client_groups','clients','client_pricing','client_aliases','profiles',
    'shipments','shipment_costs','invoices','payments','bookings','tickets','ticket_messages','vendor_reports']
  loop
    execute format('drop trigger if exists audit_row on public.%I', t);
    execute format('create trigger audit_row after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- 4) Aktivitas tanpa perubahan data (login, unduh, ekspor, lihat file) dicatat
--    lewat fungsi ini. Bisa dipanggil akun mana pun yang sudah login.
create or replace function public.log_event(p_action text, p_target text default null, p_detail jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Belum login'; end if;
  if p_action !~ '^(auth|export|download|view|import)\.[a-z_]{1,40}$' then raise exception 'Aksi tidak dikenal'; end if;
  if p_detail is not null and length(p_detail::text) > 4000 then p_detail := jsonb_build_object('truncated', true); end if;
  insert into public.audit_log (actor, action, target, detail)
  values (auth.uid(), p_action, left(p_target, 300), p_detail);
end $$;
revoke all on function public.log_event(text, text, jsonb) from public, anon;
grant execute on function public.log_event(text, text, jsonb) to authenticated;

-- 5) Fungsi pencatat yang sudah ada (approve_invoice, verify_payment, dll.)
--    tetap jalan karena berjalan sebagai pemilik tabel (security definer).
