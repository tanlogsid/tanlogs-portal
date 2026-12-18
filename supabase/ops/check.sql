-- Pemeriksaan hanya-baca: klien BELUM DIKENALI (KT000000), 2026-12-18.
begin read only;
\echo '== Klien KT000000 =='
select id, name, status, billing_cycle, payment_terms_days from public.clients where id='KT000000';
\echo '== Resi di KT000000 =='
select count(*) from public.shipments where client_id='KT000000';
\echo '== report_inbox semua =='
select id, received_at, file_name, status, storage_path, left(coalesce(note,''),300) note from public.report_inbox order by received_at;
\echo '== kolom report_inbox =='
select column_name from information_schema.columns where table_schema='public' and table_name='report_inbox';
\echo '== file vendor-reports =='
select name, (metadata->>'size')::int size, created_at from storage.objects where bucket_id='vendor-reports' order by created_at;
\echo '== resi belum dikenali yang disebut di catatan, ada di shipments? =='
select awb, client_id, status, ship_date from public.shipments where awb in ('19LP1797503143205','19LP1797331575806','19LP1797331672516','19LP1797331435129','19LP1797331888923');
rollback;
