begin read only;
select distinct on (l.stt_no) l.stt_no, h->>'status_code' st, h->>'ref_stt_number' ref, h->>'remarks' remarks, h->>'reason' reason
 from public.lion_api_log l, jsonb_array_elements(coalesce(l.payload->'stts', l.payload->'data'->'stts')->0->'history') h
 where kind='track' and applied and l.stt_no in (select awb from public.shipments where vendor='Lion Parcel' and issue like 'Dibatalkan%')
   and h->>'status_code' in ('CNX','CSTCNC','ADMCNC') order by l.stt_no, l.at desc;
select count(*) filter (where h->>'ref_stt_number' <> '') ada_ref, count(*) from public.lion_api_log l, jsonb_array_elements(coalesce(l.payload->'stts', l.payload->'data'->'stts')->0->'history') h where kind='track' and applied and at > now()-interval '3 days';
select distinct h->>'status_code', h->>'ref_stt_number' from public.lion_api_log l, jsonb_array_elements(coalesce(l.payload->'stts', l.payload->'data'->'stts')->0->'history') h where kind='track' and applied and h->>'ref_stt_number' <> '' limit 20;
commit;
