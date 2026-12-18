-- 0045_sla_terlambat.sql : pengingat resi lewat SLA lewat n8n (perintah Bos 2026-12-18, "kerjakan no 5").
-- Tiap pagi n8n memanggil sla_api_terlambat() lalu mengirim email daftar resi yang masih dalam perjalanan
-- tapi sudah melewati SLA vendor ke admin@tanlogsid.com.
--   Lewat SLA = status belum Delivered/retur (0-3), sla_days terisi, dan (hari ini - tgl kirim) > sla_days.
--   Sama dengan label "Proses kirim (lewat SLA)" di kartu Performa SLA dashboard.
--   Hanya resi 60 hari terakhir (resi lebih lama hanya dihitung, karena biasanya data yang tidak diperbarui vendor).
--   Akun demo (KTDEMO*) tidak dihitung.
-- Kunci: memakai kunci n8n yang sama dengan Penagihan (Finance > Penagihan, header x-tagih-key), jadi di n8n cukup
-- kredensial "Supabase Penagihan" yang sudah ada. Fungsi ini hanya membaca; tidak mengubah data apa pun.
-- Aman dijalankan ulang.
begin;

create or replace function public.sla_esc(s text) returns text language sql immutable as $$
  select replace(replace(replace(replace(coalesce(s, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;');
$$;

create or replace function public.sla_terlambat_daftar(p_today date)
returns table (awb text, external_no text, client_id text, client_name text, vendor text, service text, destination text,
               ship_date date, sla_days int, lama int, telat int, status int, posisi text, issue text)
language sql stable security definer set search_path = public as $$
  select s.awb, s.external_no, s.client_id, coalesce(c.name, s.client_id), s.vendor, s.service, s.destination,
         s.ship_date, s.sla_days::int, (p_today - s.ship_date)::int, (p_today - s.ship_date - s.sla_days)::int, s.status::int,
         nullif(trim(concat_ws(' · ', ev.location, ev.note)), ''), s.issue
    from public.shipments s
    left join public.clients c on c.id = s.client_id
    left join lateral (select e.location, e.note from public.shipment_events e where e.awb = s.awb order by e.at desc limit 1) ev on true
   where s.status between 0 and 3
     and s.sla_days is not null and s.sla_days > 0
     and p_today - s.ship_date > s.sla_days
     and s.client_id !~* '^KTDEMO'
   order by (p_today - s.ship_date - s.sla_days) desc, s.vendor, s.awb;
$$;

-- Satu baris: jumlah resi, isi email (HTML + teks) siap kirim.
create or replace function public.sla_api_terlambat(p_key text default null)
returns table (jumlah int, baru int, lama_60 int, subjek text, html text, teks text)
language plpgsql security definer set search_path = public as $$
declare
  d date := (now() at time zone 'Asia/Jakarta')::date;
  st text[] := array['Pickup', 'Di gudang asal', 'Dalam perjalanan', 'Di hub tujuan'];
  n int; nb int; nl int; h text; t text; sj text; r record; i int := 0;
  th text := 'style="text-align:left;padding:4px 8px;border-bottom:1px solid #ddd;background:#f6f0f0"';
  td text := 'style="padding:4px 8px;border-bottom:1px solid #eee;vertical-align:top"';
begin
  perform public.fin_check_key(p_key);

  select count(*) filter (where x.ship_date >= d - 60), count(*) filter (where x.ship_date >= d - 60 and x.telat = 1),
         count(*) filter (where x.ship_date < d - 60)
    into n, nb, nl from public.sla_terlambat_daftar(d) x;

  sj := 'Resi lewat SLA ' || public.fin_tgl(d) || ': ' || n || ' resi' || case when nb > 0 then ' (' || nb || ' baru hari ini)' else '' end;

  h := '<div style="font-family:Arial,sans-serif;color:#222;max-width:900px">'
    || '<h2 style="color:#7a1f2b;margin-bottom:2px">Resi lewat SLA</h2>'
    || '<div style="color:#777">' || public.fin_tgl(d) || ' · resi yang masih dalam perjalanan tapi sudah melewati SLA vendor</div>';
  t := sj || E'\n\n';

  if n = 0 then
    h := h || '<p>Tidak ada resi yang lewat SLA. 👍</p>';
    t := t || E'Tidak ada resi yang lewat SLA.\n';
  else
    -- Ringkasan per vendor
    h := h || '<h3 style="color:#7a1f2b;margin:16px 0 4px">Per vendor</h3><table style="border-collapse:collapse;font-size:13px">'
      || '<tr><th ' || th || '>Vendor</th><th ' || th || '>Resi lewat SLA</th><th ' || th || '>Baru hari ini</th><th ' || th || '>Telat terlama</th></tr>';
    for r in select x.vendor, count(*) c, count(*) filter (where x.telat = 1) b, max(x.telat) m
               from public.sla_terlambat_daftar(d) x where x.ship_date >= d - 60 group by x.vendor order by count(*) desc loop
      h := h || '<tr><td ' || td || '><b>' || public.sla_esc(r.vendor) || '</b></td><td ' || td || '>' || r.c || '</td><td ' || td || '>' || r.b
        || '</td><td ' || td || '>' || r.m || ' hari</td></tr>';
      t := t || r.vendor || ': ' || r.c || E' resi\n';
    end loop;
    h := h || '</table>';

    -- Daftar resi (paling telat di atas, maks 200)
    h := h || '<h3 style="color:#7a1f2b;margin:16px 0 4px">Daftar resi</h3><table style="border-collapse:collapse;font-size:12px">'
      || '<tr><th ' || th || '>Resi</th><th ' || th || '>Klien</th><th ' || th || '>Vendor</th><th ' || th || '>Layanan</th><th ' || th || '>Tujuan</th>'
      || '<th ' || th || '>Tgl kirim</th><th ' || th || '>SLA</th><th ' || th || '>Telat</th><th ' || th || '>Status</th><th ' || th || '>Posisi terakhir / kendala</th></tr>';
    t := t || E'\nResi | Klien | Vendor | Tgl kirim | SLA | Telat | Status\n';
    for r in select * from public.sla_terlambat_daftar(d) x where x.ship_date >= d - 60 order by x.telat desc, x.vendor, x.awb limit 200 loop
      i := i + 1;
      h := h || '<tr><td ' || td || '><b>' || public.sla_esc(r.awb) || '</b>' || case when r.telat = 1 then ' <span style="background:#b00020;color:#fff;border-radius:3px;padding:0 4px;font-size:11px">Baru</span>' else '' end
        || case when coalesce(r.external_no, '') <> '' and r.external_no <> r.awb then '<br><span style="color:#777">' || public.sla_esc(r.external_no) || '</span>' else '' end || '</td>'
        || '<td ' || td || '>' || public.sla_esc(r.client_name) || '</td><td ' || td || '>' || public.sla_esc(r.vendor) || '</td>'
        || '<td ' || td || '>' || public.sla_esc(coalesce(r.service, '-')) || '</td><td ' || td || '>' || public.sla_esc(coalesce(r.destination, '-')) || '</td>'
        || '<td ' || td || '>' || public.fin_tgl(r.ship_date) || '</td><td ' || td || '>' || r.sla_days || ' hari</td>'
        || '<td ' || td || ' ><b style="color:#b00020">' || r.telat || ' hari</b></td><td ' || td || '>' || st[r.status + 1] || '</td>'
        || '<td ' || td || '>' || public.sla_esc(coalesce(r.posisi, '-'))
        || case when coalesce(r.issue, '') <> '' then '<br><span style="color:#b00020">Kendala: ' || public.sla_esc(r.issue) || '</span>' else '' end || '</td></tr>';
      t := t || r.awb || ' | ' || r.client_name || ' | ' || r.vendor || ' | ' || public.fin_tgl(r.ship_date) || ' | ' || r.sla_days || ' hari | telat '
        || r.telat || ' hari | ' || st[r.status + 1] || E'\n';
    end loop;
    h := h || '</table>';
    if n > 200 then
      h := h || '<p style="color:#777">+' || (n - 200) || ' resi lain. Lihat semua di dashboard: Ringkasan &gt; Performa SLA &gt; Proses kirim.</p>';
      t := t || '+' || (n - 200) || E' resi lain, lihat dashboard.\n';
    end if;
  end if;

  if nl > 0 then
    h := h || '<p style="color:#777">' || nl || ' resi lain berumur lebih dari 60 hari masih tercatat belum terkirim. Biasanya statusnya tidak diperbarui vendor; cek dan rapikan di dashboard.</p>';
    t := t || E'\n' || nl || E' resi berumur lebih dari 60 hari masih tercatat belum terkirim.\n';
  end if;

  h := h || '<p style="margin-top:20px;color:#777;font-size:12px">Detail lengkap: <a href="https://tanlogsid.pages.dev/admin.html">tanlogsid.pages.dev/admin.html</a> (Ringkasan &gt; Performa SLA). Email otomatis dari Soekarno TanLogsId.</p></div>';

  return query select n, nb, nl, sj, h, t;
end $$;

revoke all on function public.sla_terlambat_daftar(date) from public, anon, authenticated;
revoke all on function public.sla_api_terlambat(text) from public;
grant execute on function public.sla_api_terlambat(text) to anon, authenticated;

commit;

-- Cek: berapa resi lewat SLA hari ini (tanpa kunci, dari SQL Editor)
select count(*) as resi_lewat_sla from public.sla_terlambat_daftar((now() at time zone 'Asia/Jakarta')::date)
 where ship_date >= (now() at time zone 'Asia/Jakarta')::date - 60;
