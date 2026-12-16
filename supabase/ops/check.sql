-- Pemeriksaan hanya-baca: peran staf (SQL 0037) sudah terpasang, 2026-12-16.
begin read only;
select count(*) as kolom_staff from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'staff';
select proname from pg_proc where proname in ('is_staff', 'is_internal', 'client_service_charges') order by 1;
select count(*) as policy_staf from pg_policies where policyname like 'staff%' or policyname = 'storage_staff_ops';
select email, staff, active from public.profiles where role = 'master' order by created_at, id;
select count(*) as resi_demo from public.shipments where client_id = 'KTDEMO01';
commit;
