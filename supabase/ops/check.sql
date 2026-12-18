-- Pemeriksaan hanya-baca: klien BELUM DIKENALI (KT000000), 2026-12-18.
begin read only;
\echo '== Klien KT000000 =='
select id, name, status, billing_cycle, payment_terms_days from public.clients where id='KT000000';
\echo '== Resi di KT000000 =='
select awb, vendor, ship_date, client_price, created_at from public.shipments where client_id='KT000000' order by created_at desc limit 20;
\echo '== report_inbox terbaru =='
select id, created_at, status, left(coalesce(note,''),200) note from public.report_inbox order by created_at desc limit 5;
rollback;
