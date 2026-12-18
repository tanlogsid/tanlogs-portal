-- Pemeriksaan hanya-baca: hasil sinkron tracking Lion, 2026-12-18.
begin read only;
\echo '== Track 24 jam: berhasil vs gagal =='
select applied, count(*), count(distinct stt_no) from public.lion_api_log where kind = 'track' and at > now() - interval '24 hours' group by 1;
\echo '== Contoh pesan gagal =='
select left(payload::text, 200) p, count(*) from public.lion_api_log where kind = 'track' and not applied and at > now() - interval '24 hours' group by 1 order by 2 desc limit 5;
\echo '== Resi gagal: tanggal dan status kita =='
select s.ship_date, s.status, coalesce(s.issue,'') issue, count(*) from public.shipments s
 where s.awb in (select stt_no from public.lion_api_log where kind='track' and not applied and at > now() - interval '24 hours')
   and s.awb not in (select stt_no from public.lion_api_log where kind='track' and applied and at > now() - interval '24 hours')
 group by 1,2,3 order by 1 limit 40;
\echo '== Resi Lion belum POD, umur > 5 hari =='
select s.status, coalesce(s.issue,'') issue, count(*), min(ship_date), max(ship_date) from public.shipments s where vendor='Lion Parcel' and status<5 and ship_date < current_date-5 and client_id<>'KTDEMO01' group by 1,2 order by 1;
\echo '== Webhook masuk 7 hari =='
select count(*) from public.lion_api_log where kind='webhook' and at > now() - interval '7 days';
commit;
