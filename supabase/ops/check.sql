begin read only;
select s.awb, s.client_id, s.ship_date, s.status, s.issue, s.updated_at::date upd,
  (select max(at)::date from public.lion_api_log l where l.stt_no=s.awb and kind='track' and applied) ok_terakhir,
  (select count(*) from public.lion_api_log l where l.stt_no=s.awb and kind='track' and not applied) gagal,
  (select left(note,60) from public.shipment_events e where e.awb=s.awb order by at desc limit 1) ev
 from public.shipments s where vendor='Lion Parcel' and status<5 and ship_date < current_date-5 order by ship_date;
select client_id, count(*) from public.shipments where awb in (select stt_no from public.lion_api_log where kind='track' and not applied and at > now()-interval '24 hours') group by 1;
commit;
