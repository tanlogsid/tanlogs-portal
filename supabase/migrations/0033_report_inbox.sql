-- Kotak masuk laporan vendor otomatis (perintah Bos 2026-12-14): n8n membaca email harian Lion "Daily operasional report"
-- dari Gmail dan mengirim lampirannya ke Edge Function report-inbox; file disimpan di bucket vendor-reports dan dicatat di sini.
-- Admin (master) mengimpornya otomatis saat dashboard dibuka, memakai aturan impor Laporan Vendor yang sama. Idempoten.
create table if not exists public.report_inbox (
  id           uuid primary key default gen_random_uuid(),
  received_at  timestamptz not null default now(),
  vendor       text,
  file_name    text not null,
  file_path    text not null unique,
  subject      text,
  sender       text,
  status       text not null default 'baru' check (status in ('baru', 'diimpor', 'gagal', 'dilewati')),
  note         text,
  processed_at timestamptz
);
alter table public.report_inbox enable row level security;
drop policy if exists master_all on public.report_inbox;
create policy master_all on public.report_inbox for all to authenticated using (public.is_master()) with check (public.is_master());
grant select, insert, update, delete on public.report_inbox to authenticated;
grant all on public.report_inbox to service_role;
