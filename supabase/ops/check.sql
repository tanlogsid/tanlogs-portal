-- Cek SQL 0038 (hanya baca): kolom alamat penerima + trigger + jumlah terisi.
select column_name from information_schema.columns where table_schema='public' and table_name='shipments' and column_name='receiver_address';
select tgname from pg_trigger where tgname in ('ship_fill_from_booking','booking_fill_ship') and not tgisinternal;
select vendor, count(*) resi, count(receiver) ada_penerima, count(receiver_address) ada_alamat, count(external_no) ada_noref from public.shipments group by vendor order by vendor;
