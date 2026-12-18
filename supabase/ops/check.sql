begin read only;
\echo '== KT000000 =='
select awb, vendor, ship_date, status, issue, client_price, receiver, created_at from public.shipments where client_id='KT000000';
\echo '== resi 19LP1797503143205 =='
select awb, client_id, status, created_at from public.shipments where awb='19LP1797503143205';
\echo '== dobel (awb beda huruf/spasi) =='
select upper(trim(awb)) k, count(*) from public.shipments group by 1 having count(*)>1;
\echo '== resi dibuat hari ini =='
select client_id, count(*) from public.shipments where created_at >= current_date group by 1;
\echo '== report_inbox =='
select received_at, status, note from public.report_inbox order by received_at;
rollback;
