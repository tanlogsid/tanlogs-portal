-- Pemeriksaan hanya-baca: baris yang masih menunjuk ke akun login demo (sebelum demo_remove.sql), 2026-12-16.
begin read only;
do $$
declare r record; n bigint; demo uuid;
begin
  select id into demo from public.profiles where client_id = 'KTDEMO01' limit 1;
  raise notice 'akun demo: %', demo;
  for r in select c.conrelid::regclass as tbl, a.attname as col
             from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
            where c.contype = 'f' and c.confrelid = 'auth.users'::regclass
              and c.conrelid::regclass::text not like 'auth.%'
  loop
    execute format('select count(*) from %s where %I = %L', r.tbl, r.col, demo) into n;
    raise notice '% . % : %', r.tbl, r.col, n;
  end loop;
end $$;
select count(*) as booking_demo_oleh_akun_lain from public.bookings where client_id = 'KTDEMO01' and created_by not in (select id from public.profiles where client_id = 'KTDEMO01');
select count(*) as kolom_staff_sudah_ada from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'staff';
commit;
