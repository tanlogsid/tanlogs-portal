-- Pemeriksaan hanya-baca: kerapian data resi Lion Parcel di Pengiriman, 2026-12-18.
begin read only;
\echo '== Ejaan vendor yang mirip Lion =='
select vendor, count(*) from public.shipments where vendor ilike '%lion%' group by 1 order by 2 desc;
\set L '(select s.*, c.vendor_cost, c.rate_kirim, c.forward_fee, c.our_price, c.profit, (c.awb is not null) as ada_biaya from public.shipments s left join public.shipment_costs c using (awb) where s.vendor ilike ''%lion%'') l'
\echo '== Ringkasan per bulan =='
select to_char(ship_date,'YYYY-MM') bulan, count(*) resi, count(*) filter (where status=5) delivered, sum(client_price) harga_klien from :L group by 1 order by 1;
\echo '== Per status =='
select status, count(*) from :L group by 1 order by 1;
\echo '== Per layanan (ejaan) =='
select coalesce(service,'(kosong)') layanan, count(*) from :L group by 1 order by 2 desc;
\echo '== Per klien =='
select client_id, count(*) from :L group by 1 order by 2 desc;
\echo '== Masalah kerapian =='
select 'harga klien 0' masalah, count(*) from :L where coalesce(client_price,0)=0
union all select 'tanpa baris biaya (shipment_costs)', count(*) from :L where not ada_biaya
union all select 'biaya vendor kosong/0', count(*) from :L where coalesce(vendor_cost,0)=0
union all select 'harga klien < biaya vendor', count(*) from :L where client_price < vendor_cost
union all select 'layanan kosong', count(*) from :L where coalesce(trim(service),'')=''
union all select 'tujuan kosong', count(*) from :L where coalesce(trim(destination),'')=''
union all select 'berat kosong/0', count(*) from :L where coalesce(weight_kg,0)=0
union all select 'nama penerima kosong', count(*) from :L where coalesce(trim(receiver),'')=''
union all select 'alamat penerima kosong', count(*) from :L where coalesce(trim(receiver_address),'')=''
union all select 'No Referensi kosong', count(*) from :L where coalesce(trim(external_no),'')=''
union all select 'delivered tanpa foto POD', count(*) from :L where status=5 and coalesce(pod,'')=''
union all select 'ada POD tapi belum delivered', count(*) from :L where status<5 and coalesce(pod,'')<>''
union all select 'delivered tanpa tanggal terkirim', count(*) from :L where status=5 and delivered_at is null
union all select 'belum delivered > 14 hari', count(*) from :L where status<5 and ship_date < current_date-14 and coalesce(issue,'') not ilike '%batal%'
union all select 'ada catatan kendala/batal', count(*) from :L where coalesce(issue,'')<>''
union all select 'no STT ada spasi/huruf kecil', count(*) from :L where awb<>upper(trim(awb))
union all select 'tanggal kirim di masa depan', count(*) from :L where ship_date > current_date;
\echo '== Resi dobel (No STT sama setelah dirapikan) =='
select upper(trim(awb)) stt, count(*) from :L group by 1 having count(*)>1 limit 20;
\echo '== No Referensi dipakai lebih dari 1 resi =='
select external_no, count(*), string_agg(awb, ' ') from :L where coalesce(trim(external_no),'')<>'' group by 1 having count(*)>1 order by 2 desc limit 20;
\echo '== Contoh resi bermasalah (maks 15 per jenis) =='
select 'harga0' j, awb, client_id, ship_date, status from :L where coalesce(client_price,0)=0 limit 15;
select 'rugi' j, awb, client_id, ship_date, client_price, vendor_cost from :L where client_price < vendor_cost limit 15;
select 'macet' j, awb, client_id, ship_date, status, issue from :L where status<5 and ship_date < current_date-14 order by ship_date limit 15;
select 'podbelum' j, awb, client_id, ship_date, status from :L where status<5 and coalesce(pod,'')<>'' limit 15;
\echo '== Tujuan: ejaan berbeda untuk kota yang sama (contoh) =='
select upper(regexp_replace(destination,'[^A-Za-z]','','g')) kunci, string_agg(distinct destination, ' | ') ejaan, count(*) from :L group by 1 having count(distinct destination)>1 order by 3 desc limit 20;
\echo '== Kendala per isi =='
select issue, status, count(*) from :L where coalesce(issue,'')<>'' group by 1,2 order by 3 desc;
\echo '== Layanan kosong =='
select client_id, to_char(ship_date,'YYYY-MM') bln, count(*) from :L where coalesce(trim(service),'')='' group by 1,2;
\echo '== Alamat kosong per klien =='
select client_id, count(*) from :L where coalesce(trim(receiver_address),'')='' group by 1;
\echo '== Riwayat kendala (shipment_issues) kolom =='
select column_name from information_schema.columns where table_name='shipment_issues' order by ordinal_position;
\echo '== report_inbox terakhir =='
select received_at, file_name, status, left(note,160) note from public.report_inbox order by received_at desc limit 8;
commit;
