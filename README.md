# TANLOGS Portal Klien

Portal untuk klien TANLOGS: setiap klien login dengan akunnya sendiri dan hanya
menerima datanya sendiri dari server. Rencana lengkap ada di dokumen
"Rencana Teknis Launching Portal Klien TANLOGS".

## Isi folder

| Path | Isi |
| --- | --- |
| `supabase/migrations/0001_schema.sql` | Tabel, aturan akses (RLS), fungsi persetujuan invoice dan verifikasi bayar, bucket file privat |
| `supabase/seed.sql` | Data dari dashboard lama: 14 klien, 2 grup, 50 alias, 291 kiriman. Dibuat otomatis, jangan diedit manual |
| `scripts/extract_dashboard.py` | Membuat `seed.sql` dari `dashboard/index.html` |
| `tests/rls_test.sql` | 25 uji hak akses: klien, grup, akun nonaktif, master, pengunjung tanpa login |

## Yang sudah diperiksa

- Harga klien, titipan, dan keuntungan dari 291 kiriman sama persis dengan
  hitungan dashboard lama (0 selisih; total harga klien Rp21.394.898).
- Semua 25 uji hak akses lulus di PostgreSQL 16 dengan tiruan skema auth dan
  storage Supabase. Uji yang sama dijalankan lagi di Supabase sungguhan sebelum
  launching.

## Hal yang sengaja tidak dipindahkan

- Password lama. Semua akun dibuat ulang lewat undangan email.
- Invoice contoh. Dashboard lama tidak menyimpan invoice sungguhan.

## Membuat ulang seed

```
python3 -I scripts/extract_dashboard.py ../dashboard/index.html supabase/seed.sql
```

## Memasang di Supabase (dilakukan bersama, setelah akun dibuat)

1. Supabase Dashboard > SQL Editor: jalankan `0001_schema.sql`, lalu `seed.sql`.
2. Authentication > Providers: matikan "Allow new users to sign up".
3. Authentication > Settings: aktifkan leaked password protection dan MFA (TOTP).
4. Buat akun master pertama lewat Authentication > Users > Invite, lalu tambahkan
   barisnya di tabel `profiles` dengan role `master`.

Jangan pernah menaruh `service_role` key di kode halaman, di GitHub, atau di chat.

## Portal klien (`web/`)

Aplikasi halaman tunggal (Vite + supabase-js). Halaman tidak memuat data apa pun;
semua diambil dari Supabase setelah login dan disaring oleh RLS.

Fitur: login, lupa password, atur password dari email undangan, keluar otomatis
setelah 8 jam tidak aktif, Ringkasan, Pengiriman (filter + unduh Excel), Cek Resi,
Kendala & Tiket, Upload Booking (template Excel), Invoice (setujui, unduh PDF,
upload bukti bayar). Akun grup bisa memilih klien anggotanya.

```
cd web
cp .env.example .env    # isi URL dan anon key proyek Supabase
npm install
npm run dev             # coba di komputer
npm run build           # hasil di web/dist untuk Cloudflare Pages
```

`public/_headers` memasang header keamanan (CSP, anti-iframe, HSTS) di Cloudflare Pages.

Catatan: `npm audit` melaporkan celah tingkat sedang di `minimatch`, dependensi
bagian Node dari `write-excel-file`. Bagian itu tidak ikut ke browser.

## Paket Supabase Free: keep-alive dan backup

Proyek memakai paket Free. Dua workflow GitHub Actions (gratis untuk repository
privat sampai 2.000 menit per bulan) menutup kekurangannya:

| Workflow | Jadwal | Fungsi |
| --- | --- | --- |
| `keep-alive.yml` | Setiap hari 08:17 WIB | Memanggil `ping()` agar proyek tidak dijeda |
| `backup.yml` | Setiap hari 02:43 WIB | `pg_dump` terenkripsi AES-256, disimpan 30 hari sebagai artifact |

Secrets di GitHub > Settings > Secrets and variables > Actions:
`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_DB_URL` (boleh tanpa password), `SUPABASE_DB_PASSWORD`, `BACKUP_PASSPHRASE`.
Simpan `BACKUP_PASSPHRASE` juga di tempat aman lain; tanpa itu backup tidak bisa dibuka.

Memulihkan backup: unduh artifact, lalu
`gpg -d tanlogs-YYYYMMDD.dump.gpg > db.dump` dan `pg_restore -d <DB_URL> db.dump`.

## Dashboard Finance (`web/finance.html`)

Dibuka di `/finance.html` (tombol **Finance** di Dashboard Master). Login sama dengan Dashboard Master,
khusus pemilik (akun master pertama); admin tim dan klien ditolak (SQL 0034). Datanya dari Supabase portal yang sama (satu sumber data):
arus kas, piutang klien per umur, hutang vendor per bulan, laba per bulan/klien (hitungan Keuntungan Bersih
dikurangi biaya operasional), biaya operasional, dan kas masuk di luar portal. Butuh SQL `0029_finance.sql`.

## Area master (`web/admin.html`)

Dibuka di `/admin.html`. Login email + password akun berperan master
(2FA dimatikan atas keputusan pemilik, `0005_master_no_mfa.sql`). Kode master ada
di bundle terpisah, tidak dimuat portal klien. Sesi admin dan portal disimpan
terpisah di browser.

Menu: Ringkasan (omzet, biaya vendor, keuntungan), Klien & Akun (undang akun,
nonaktifkan akun, email PIC, service charge), Kiriman (dengan kolom internal),
Laporan Vendor (upload Lion Parcel: status resi lama diperbarui, resi baru
dengan harga yang dicek master), Booking, Tiket, Invoice & Pembayaran
(terbitkan invoice, verifikasi bukti bayar), Audit Log.

Undangan akun memakai Edge Function `supabase/functions/invite-user`.
Pasang lewat Supabase Dashboard > Edge Functions > Deploy a new function > Via Editor,
nama `invite-user`, tempel isi `index.ts`.

Batasan saat ini: harga resi baru dari laporan vendor dihitung otomatis hanya
untuk aturan "Harga vendor + markup"; aturan publish rate, cashback, dan aturan
khusus HKM perlu diisi manual sampai contoh laporan vendor lengkap tersedia.

## CRM prospek (`web/crm.html`)

Dibuka di `/crm.html` atau tombol "CRM" di header Dashboard Master. Login sama dengan
Dashboard Master; hanya akun admin (role master aktif, termasuk akun tim). Butuh SQL
`0030_crm.sql`. Fitur: pipeline (Baru, Dihubungi, Follow up, Negosiasi, Won, Lost),
jadwal follow up, tanda prospek lewat 60 hari, arsip otomatis Won/Lost, riwayat kontak,
import dan download Excel. SQL `0031_crm_tambah.sql` menambah tahap pipeline dan daftar
pilihan (sumber, industri, jenis aktivitas) yang bisa ditambah sendiri di tab "Tahap & Pilihan",
serta tombol Tambah di setiap tab.
SQL `0035_crm_klien.sql` menyambungkan CRM ke Master Klien (prospek Won dihubungkan ke klien
yang ada atau dibuat jadi klien baru) dan tab "Pencapaian Sales" (resi dan omzet klien sejak Won,
per sales; tanpa biaya vendor atau keuntungan).

n8n memakai fungsi `crm_api_*` lewat `POST /rest/v1/rpc/<nama>` dengan anon key dan
kunci CRM (`p_key`) yang dibuat di tab "Kunci n8n". Kunci disimpan sebagai hash dan
hanya membuka fungsi CRM; n8n tidak perlu service_role key.

## Uji hak akses

```
psql -f tests/supabase_stubs.sql
psql -f supabase/migrations/0001_schema.sql -f supabase/migrations/0002_ping.sql \
     -f supabase/seed.sql -f supabase/migrations/0003_master_mfa.sql \
     -f supabase/migrations/0004_grants.sql -f supabase/migrations/0005_master_no_mfa.sql
psql -f tests/rls_test.sql     # 25 baris harus berakhir "OK"
```
