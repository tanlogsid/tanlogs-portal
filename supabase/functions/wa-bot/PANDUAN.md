# Panduan pasang CS WhatsApp bot TANLOGSID

Tanpa VPS. Pesan pelanggan → WhatsApp Cloud API (Meta, resmi) → Supabase Edge Function `wa-bot` → balasan otomatis.

Biaya: platform Rp0. Balasan ke chat yang dimulai pelanggan masuk kategori "service"; ada kuota gratis per bulan, lewat itu dikenakan per pesan (cek harga terbaru di https://developers.facebook.com/docs/whatsapp/pricing). Bot ini tidak pernah mengirim pesan promosi.

## Yang dibutuhkan
- 1 nomor HP **baru** (SIM baru, ±Rp20rb) yang **belum terdaftar di WhatsApp** dan bisa terima SMS/telepon. Nomor WA TANLOGSID yang sekarang tetap dipakai admin di HP.
- Akun Facebook Bos.
- Kartu debit/kredit untuk metode pembayaran Meta (ditagih hanya kalau lewat kuota gratis).

## Langkah 1: Business Portfolio
1. Buka https://business.facebook.com/ → login Facebook.
2. Buat portfolio bisnis bernama **TANLOGSID** (isi nama Bos dan email usaha).

## Langkah 2: Aplikasi Meta
1. Buka https://developers.facebook.com/apps → **Create App**.
2. Pilih use case **Connect with customers through WhatsApp** → pilih portfolio TANLOGSID → Create.
3. Di menu kiri **WhatsApp → API Setup**: klik **Add phone number**, isi nama tampilan **TANLOGSID**, kategori, lalu nomor baru → verifikasi kode SMS.
4. Catat **Phone number ID** nomor baru itu (angka panjang di halaman API Setup).
5. Menu kiri **App settings → Basic**: klik **Show** di **App secret**, catat. Isi juga **Privacy Policy URL** (boleh link Google Docs yang di-publish), lalu ubah **App Mode** ke **Live** di bagian atas.

## Langkah 3: Metode pembayaran
1. Buka https://business.facebook.com/wa/manage/home/ → **Payment methods / Metode pembayaran** → tambah kartu.

## Langkah 4: Token permanen
1. Buka https://business.facebook.com/settings/system-users → **Add** → nama `tanlogsid-bot`, peran **Admin**.
2. Klik **Assign assets**: centang aplikasi tadi (Full control) dan akun WhatsApp TANLOGSID (Full control).
3. Klik **Generate new token** → pilih aplikasi → masa berlaku **Never** → centang `whatsapp_business_messaging` dan `whatsapp_business_management` → Generate. **Salin token** (hanya muncul sekali).

## Langkah 5: Simpan rahasia di Supabase
Buka https://supabase.com/dashboard/project/wtamitqdxuucvjjsfdqn/functions/secrets lalu tambahkan:

| Name | Value |
|---|---|
| `WA_VERIFY_TOKEN` | teks bebas buatan Bos, misal `tanlogsid-bot-2026` |
| `WA_APP_SECRET` | App secret (Langkah 2.5) |
| `WA_ACCESS_TOKEN` | token permanen (Langkah 4) |
| `WA_PHONE_NUMBER_ID` | Phone number ID (Langkah 2.4) |
| `WA_ADMIN_NUMBER` | nomor WA admin untuk menu 7, format `62812xxxx` |
| `WA_FAQ_CSV_URL` | (opsional, nanti) link CSV Google Sheet FAQ |

## Langkah 6: Pasang bot
1. Buka https://github.com/tanlogsid/tanlogs-portal/actions/workflows/wa-bot-setup.yml → **Run workflow** → Run. Tunggu centang hijau.

## Langkah 7: Sambungkan webhook
1. Kembali ke aplikasi Meta → menu **WhatsApp → Configuration**.
2. **Callback URL**: `https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/wa-bot`
3. **Verify token**: sama persis dengan `WA_VERIFY_TOKEN` → **Verify and save**.
4. Di **Webhook fields** klik **Manage** → **Subscribe** pada `messages`.

## Langkah 8: Coba
Dari WA pribadi, kirim `halo` ke nomor bot. Harus muncul menu 1–7. Kirim nomor resi untuk cek status.

## FAQ dari Google Sheet (opsional)
Sheet 2 kolom dengan baris judul: `kunci`, `jawaban`.
- `kunci` = `menu`, angka `1`–`7`, `notfound`, `fallback`, atau kata kunci dipisah `|` (misal `cod|bayar di tempat`).
- Teks boleh memakai `{nama}` (nama pelanggan) dan `{admin}` (nomor admin).
- File → Share → **Publish to web** → pilih sheet → format **CSV** → Publish → salin link ke secret `WA_FAQ_CSV_URL`. Perubahan sheet terbaca bot dalam ±5 menit.
Kunci yang tidak ada di sheet memakai teks bawaan di `index.ts`.

## Menu bot
1 Cek resi · 2 Cek ongkir (diteruskan ke admin) · 3 Layanan & ekspedisi · 4 Jadwal pickup/booking · 5 Daftar jadi klien · 6 Lapor kendala · 7 Bicara dengan admin (bot diam 2 jam, ketik `menu` untuk kembali).
Cek resi mencari nomor resi atau No Referensi klien; menampilkan status, kota tujuan, 3 riwayat terakhir, dan nama penerima yang disamarkan. Harga dan data klien tidak pernah ditampilkan.
Semua chat tercatat di tabel `wa_messages` (hanya akun master yang bisa membaca).
