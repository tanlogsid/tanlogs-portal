-- CS WhatsApp bot (perintah Bos 2026-12-15: "CS WhatsApp bot", tanpa VPS).
-- Edge Function wa-bot menerima pesan dari WhatsApp Cloud API (Meta), membalas menu 1-7 / FAQ / cek resi,
-- dan mencatat percakapan di sini. Hanya akun master yang bisa membaca. Idempoten.
create table if not exists public.wa_contacts (
  phone          text primary key,            -- nomor WA pelanggan, format 62xxx
  name           text,                        -- nama profil WhatsApp
  first_seen     timestamptz not null default now(),
  last_seen      timestamptz not null default now(),
  handoff_until  timestamptz                  -- bot diam sampai waktu ini (pelanggan minta bicara dengan admin)
);
create table if not exists public.wa_messages (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  phone      text not null,
  direction  text not null check (direction in ('in', 'out')),
  wa_id      text unique,                     -- id pesan dari Meta (mencegah balasan ganda saat Meta kirim ulang)
  kind       text,                            -- text, interactive, image, ...
  body       text,
  note       text
);
create index if not exists wa_messages_phone_at on public.wa_messages (phone, at desc);

alter table public.wa_contacts enable row level security;
alter table public.wa_messages enable row level security;
drop policy if exists master_read on public.wa_contacts;
create policy master_read on public.wa_contacts for select to authenticated using (public.is_master());
drop policy if exists master_read on public.wa_messages;
create policy master_read on public.wa_messages for select to authenticated using (public.is_master());
grant select on public.wa_contacts, public.wa_messages to authenticated;
grant all on public.wa_contacts, public.wa_messages to service_role;
