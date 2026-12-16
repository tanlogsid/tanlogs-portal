-- Pemeriksaan hanya-baca: SQL 0039 Indah Cargo sudah dijalankan, 2026-12-16.
begin read only;
select vendor, service, ratio from public.vendor_pks_ratio where vendor = 'Indah Cargo' order by service;
commit;
