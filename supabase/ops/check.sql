-- Pemeriksaan hanya-baca: bahan uji pembanding rapor (tanpa nama/alamat penerima).
begin read only;
\copy (select client_id, vendor, coalesce(service,''), coalesce(destination,''), coalesce(weight_kg,0), client_price, status, coalesce(sla_days,0), coalesce(delivered_at::text,''), ship_date from public.shipments where ship_date >= '2026-11-01' and client_id not like 'KTDEMO%' order by ship_date) to stdout with csv
\copy (select client_id, vendor, service, factor from public.client_quote_factor) to stdout with csv
commit;
