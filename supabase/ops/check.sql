-- Pemeriksaan hanya-baca.
begin read only;
\set L '''19LP1797331575806'',''19LP1797331672516'',''19LP1797331435129'',''19LP1797331888923'''
select awb, client_id, ship_date from public.shipments where awb in (:L);
select id, client_id, awb, status, lion_state, receiver_name, city from public.bookings where awb in (:L);
select stt_no, kind, at, left(payload::text, 600) from public.lion_api_log where stt_no in (:L) order by at desc limit 4;
commit;
