-- Pemeriksaan hanya-baca: inventaris data demo KTDEMO01 sebelum dihapus (2026-12-16).
begin read only;
-- Semua tabel public yang punya kolom client_id: jumlah baris demo.
do $$
declare r record; n bigint;
begin
  for r in select table_name from information_schema.columns
            where table_schema = 'public' and column_name = 'client_id'
              and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE')
            order by table_name
  loop
    execute format('select count(*) from public.%I where client_id ilike %L', r.table_name, 'KTDEMO%') into n;
    raise notice '% : % baris KTDEMO', rpad(r.table_name, 28), n;
  end loop;
end $$;
-- Tabel tanpa client_id yang mengacu ke resi/invoice demo
select 'shipment_costs' t, count(*) from public.shipment_costs where awb in (select awb from public.shipments where client_id = 'KTDEMO01')
union all select 'shipment_events', count(*) from public.shipment_events where awb in (select awb from public.shipments where client_id = 'KTDEMO01')
union all select 'invoice_lines', count(*) from public.invoice_lines where invoice_id in (select id from public.invoices where client_id = 'KTDEMO01')
union all select 'ticket_messages', count(*) from public.ticket_messages where ticket_id in (select id from public.tickets where client_id = 'KTDEMO01')
union all select 'resi DEMO- milik klien lain', count(*) from public.shipments where awb like 'DEMO-%' and client_id <> 'KTDEMO01'
union all select 'resi non-DEMO milik KTDEMO01', count(*) from public.shipments where awb not like 'DEMO-%' and client_id = 'KTDEMO01'
union all select 'storage objects KTDEMO01', count(*) from storage.objects where (storage.foldername(name))[1] = 'KTDEMO01'
union all select 'audit_log menyebut KTDEMO', count(*) from public.audit_log where target ilike '%KTDEMO%' or detail::text ilike '%KTDEMO%';
select id, name, group_id, status from public.clients where id ilike 'KTDEMO%';
select id, role, email, active, created_at from public.profiles where client_id ilike 'KTDEMO%';
-- Foreign key yang mengacu ke clients / shipments / invoices (supaya urutan hapus benar)
select conrelid::regclass as tabel, confrelid::regclass as mengacu, confdeltype as on_delete
  from pg_constraint where contype = 'f' and confrelid in ('public.clients'::regclass, 'public.shipments'::regclass, 'public.invoices'::regclass, 'public.tickets'::regclass, 'public.invoice_lines'::regclass)
 order by 2, 1;
-- Akun admin (peran master) yang ada sekarang
select email, display_name, active, created_at from public.profiles where role = 'master' order by created_at, id;
commit;
