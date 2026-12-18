-- Pemeriksaan hanya-baca: resi Lion CNX yang tampil Pickup, 2026-12-18.
begin read only;
select awb, client_id, ship_date, status, issue, updated_at from public.shipments where awb = '19LP1796915067842';
select issue, opened_at, resolved_at, resolution from public.shipment_issues where awb = '19LP1796915067842' order by opened_at;
select at, status, note from public.shipment_events where awb = '19LP1796915067842' order by at;
select status, count(*) from public.shipments where vendor = 'Lion Parcel' and issue like 'Dibatalkan%' group by 1;
commit;
