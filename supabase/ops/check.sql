begin read only;
\echo '== Payload track terakhir resi CNX (struktur) =='
select l.stt_no, jsonb_array_length(coalesce(l.payload->'stts', l.payload->'data'->'stts')) n_stt,
  (select string_agg(x->>'stt_no' || ' root=' || coalesce(x->>'root_stt_number','-') || ' st=' || coalesce(x->>'status_code','-'), ' | ') from jsonb_array_elements(coalesce(l.payload->'stts', l.payload->'data'->'stts')) x) stts
 from public.lion_api_log l where kind='track' and applied and stt_no in (select awb from public.shipments where vendor='Lion Parcel' and issue like 'Dibatalkan%')
   and at = (select max(at) from public.lion_api_log m where m.stt_no=l.stt_no and kind='track' and applied);
\echo '== Kunci field STT pertama =='
select string_agg(k, ', ') from (select jsonb_object_keys(coalesce(payload->'stts', payload->'data'->'stts')->0) k from public.lion_api_log where kind='track' and applied and stt_no='19LP1796915067842' order by at desc limit 60) t;
\echo '== Riwayat terakhir STT 19LP1796915067842 =='
select left((coalesce(payload->'stts', payload->'data'->'stts')->0->'history')::text, 1500) from public.lion_api_log where kind='track' and applied and stt_no='19LP1796915067842' order by at desc limit 1;
\echo '== Resi lain dengan No Referensi / penerima sama dengan resi batal =='
select c.awb batal, n.awb kandidat, n.ship_date, n.status, n.external_no, n.receiver
 from public.shipments c join public.shipments n on n.vendor='Lion Parcel' and n.awb<>c.awb and n.client_id=c.client_id
  and ((c.external_no<>'' and n.external_no=c.external_no) or (c.receiver<>'' and n.receiver=c.receiver and coalesce(c.receiver_address,'')=coalesce(n.receiver_address,'')))
  and n.ship_date between c.ship_date and c.ship_date+7
 where c.vendor='Lion Parcel' and c.issue like 'Dibatalkan%' order by 1;
\echo '== Kolom external/penerima resi batal =='
select awb, external_no, left(receiver,20) rcv, left(receiver_address,30) addr, destination, weight_kg from public.shipments where vendor='Lion Parcel' and issue like 'Dibatalkan%';
commit;
