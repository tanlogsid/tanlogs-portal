-- 0036: Link lacak bermerek untuk pembeli klien (perintah Bos 2026-12-15).
-- 1) clients.logo_url: logo klien (data URL PNG/JPG/WEBP, maks ~200 KB) untuk halaman lacak.
-- 2) set_client_logo(): klien boleh mengganti logo akunnya sendiri; master untuk semua klien.
-- 3) lacak_publik(): halaman publik /lacak.html?r=<resi> TANPA login. Hanya data minimal:
--    resi, kurir, layanan, kota tujuan, tanggal kirim, status, tanggal diterima, nama penerima DISAMARKAN
--    (mis. "B**** S******"), nama + logo klien, riwayat status (waktu, status, lokasi).
--    TIDAK ada harga, alamat, telepon, nilai barang, foto POD, catatan, atau data internal.
-- Aman dijalankan ulang.
alter table public.clients add column if not exists logo_url text;
alter table public.clients drop constraint if exists clients_logo_size;
alter table public.clients add constraint clients_logo_size check (logo_url is null or length(logo_url) <= 300000);

create or replace function public.set_client_logo(p_client text, p_logo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_master() or p_client in (select public.my_client_ids())) then
    raise exception 'Tidak berhak mengubah logo klien ini';
  end if;
  if p_logo is not null and p_logo !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' then
    raise exception 'Logo harus gambar PNG, JPG, atau WEBP';
  end if;
  update public.clients set logo_url = nullif(p_logo, '') where id = p_client;
end $$;
revoke all on function public.set_client_logo(text, text) from public, anon;
grant execute on function public.set_client_logo(text, text) to authenticated;

create or replace function public.mask_nama(p text)
returns text language sql immutable as $$
  select nullif(string_agg(left(w, 1) || repeat('*', greatest(length(w) - 1, 2)), ' '), '')
  from regexp_split_to_table(trim(coalesce(p, '')), '\s+') w where w <> ''
$$;

create or replace function public.lacak_publik(p_awb text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'resi', s.awb, 'kurir', s.vendor, 'layanan', s.service, 'tujuan', s.destination,
    'tgl_kirim', s.ship_date, 'status', s.status, 'diterima', s.delivered_at, 'sla', s.sla_days,
    'penerima', public.mask_nama(s.receiver),
    'klien', c.name, 'logo', c.logo_url,
    'riwayat', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'status', e.status, 'lokasi', e.location) order by e.at)
                         from public.shipment_events e where e.awb = s.awb), '[]'::jsonb))
  from public.shipments s join public.clients c on c.id = s.client_id
  where s.awb = trim(p_awb) and length(trim(p_awb)) >= 8
  limit 1
$$;
revoke all on function public.lacak_publik(text) from public;
grant execute on function public.lacak_publik(text) to anon, authenticated;
