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
Area master belum dibuat; akun master ditolak di portal klien.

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
