-- 0038: Data penerima + No Referensi di tab Pengiriman (perintah Bos 2026-12-16).
-- - Kolom baru shipments.receiver_address (alamat penerima). Nama penerima = shipments.receiver,
--   No Referensi = shipments.external_no (dulu tampil sebagai "No Eksternal").
-- - Admin dan staf mengisi lewat detail resi atau upload Excel (policy update yang sudah ada di 0001/0037).
-- - Otomatis terisi dari Booking: bila resi dari booking (bookings.awb sama), nama, alamat + kota dan
--   No Referensi klien disalin ke resi, hanya ke kolom yang masih kosong (isian manual tidak ditimpa).
-- - Halaman lacak publik (0036) TIDAK diubah: alamat tidak pernah ditampilkan, nama tetap disamarkan.
-- Aman dijalankan ulang.

alter table public.shipments add column if not exists receiver_address text;

-- Alamat lengkap dari booking: alamat (sudah berisi kecamatan/kode pos) + kota.
create or replace function public.booking_full_address(b public.bookings) returns text
language sql immutable set search_path = public as $$
  select nullif(concat_ws(', ', nullif(trim(b.address), ''), nullif(trim(b.city), '')), '');
$$;

-- a) Resi baru masuk (import vendor, Lion API, input manual): ambil data dari booking dengan resi sama.
create or replace function public.ship_fill_from_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  if new.receiver is not null and new.receiver_address is not null and new.external_no is not null then
    return new;
  end if;
  select * into b from public.bookings
   where awb = new.awb and client_id = new.client_id and status <> 'Dibatalkan'
   order by created_at desc limit 1;
  if found then
    new.receiver         := coalesce(new.receiver, nullif(trim(b.receiver_name), ''));
    new.receiver_address := coalesce(new.receiver_address, public.booking_full_address(b));
    new.external_no      := coalesce(new.external_no, nullif(trim(b.client_ref), ''));
  end if;
  return new;
end $$;
drop trigger if exists ship_fill_from_booking on public.shipments;
create trigger ship_fill_from_booking before insert on public.shipments
  for each row execute function public.ship_fill_from_booking();

-- b) Booking diberi nomor resi setelah resinya sudah ada: isi kolom yang masih kosong.
create or replace function public.booking_fill_ship() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.awb is null or new.status = 'Dibatalkan' then return new; end if;
  if tg_op = 'UPDATE' and new.awb is not distinct from old.awb and new.status = old.status then return new; end if;
  update public.shipments s set
    receiver         = coalesce(s.receiver, nullif(trim(new.receiver_name), '')),
    receiver_address = coalesce(s.receiver_address, public.booking_full_address(new)),
    external_no      = coalesce(s.external_no, nullif(trim(new.client_ref), '')),
    updated_at       = now()
  where s.awb = new.awb and s.client_id = new.client_id
    and (s.receiver is null or s.receiver_address is null or (s.external_no is null and nullif(trim(new.client_ref), '') is not null));
  return new;
end $$;
drop trigger if exists booking_fill_ship on public.bookings;
create trigger booking_fill_ship after insert or update of awb, status on public.bookings
  for each row execute function public.booking_fill_ship();

revoke all on function public.ship_fill_from_booking() from public, anon, authenticated;
revoke all on function public.booking_fill_ship()      from public, anon, authenticated;

-- c) Isi sekali untuk resi lama yang berasal dari booking.
update public.shipments s set
  receiver         = coalesce(s.receiver, nullif(trim(b.receiver_name), '')),
  receiver_address = coalesce(s.receiver_address, public.booking_full_address(b)),
  external_no      = coalesce(s.external_no, nullif(trim(b.client_ref), '')),
  updated_at       = now()
from public.bookings b
where b.awb = s.awb and b.client_id = s.client_id and b.status <> 'Dibatalkan'
  and (s.receiver is null or s.receiver_address is null or (s.external_no is null and nullif(trim(b.client_ref), '') is not null));

notify pgrst, 'reload schema';
