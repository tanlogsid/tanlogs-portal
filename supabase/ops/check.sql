-- Pemeriksaan hanya-baca.
begin read only;
select key, length(value) as panjang, left(value, 40) as awal from public.app_settings where key like 'invoice_%' order by key;
commit;
