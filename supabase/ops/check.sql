-- Pemeriksaan hanya-baca.
begin read only;
select received_at, file_name, file_path, status, left(note, 200) note, sender from public.report_inbox order by received_at desc limit 5;
commit;
