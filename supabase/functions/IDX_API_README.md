# Integrasi API ID Express – Tahap 1 (disiapkan, belum dipasang)

Isi: penerima webhook status (4.1), webhook berat & ongkir (4.2), dan sinkron get-tracking terjadwal.
Status ID Express → status dashboard (Pickup … POD), tanggal diterima, penerima, foto POD, kendala, retur.
Berat/ongkir final disimpan di `idx_fee` (khusus master); harga klien tidak diubah otomatis.

## Langkah pasang (setelah kunci sandbox ada)
1. Supabase → Project Settings → Edge Functions → Secrets: `IDX_APP_ID`, `IDX_SECURITY_KEY`,
   `IDX_BASE_URL` (sandbox `https://api-stg.idexpress.tech`), `IDX_SYNC_TOKEN` (acak, juga disimpan di GitHub Secrets).
2. GitHub Secrets: `SUPABASE_ACCESS_TOKEN` (Supabase → Account → Access Tokens), `IDX_SYNC_TOKEN`.
3. Jalankan SQL `supabase/migrations/0026_idx_api.sql`.
4. Actions → deploy-idx-api → Run workflow.
5. Uji di sandbox, lalu ganti `IDX_BASE_URL` + kunci ke produksi dan nyalakan jadwal di `idx-sync.yml`.

URL webhook:
- https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/idx-webhook-status
- https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/idx-webhook-fee

# Tahap 2 & 3 (disiapkan, belum dipasang)

Fungsi `idx-order` (khusus akun master, dipanggil dari admin):
- **Booking Masuk → kartu "API ID Express"**: centang booking ID Express berstatus Menunggu → "Kirim terpilih ke ID Express"
  (pickup atau drop off, jam pickup opsional; default ≥ 95 menit dari sekarang, jendela 4 jam). Resi, kode sortir, SLA
  langsung tersimpan di booking dan booking menjadi Diproses. Per resi: 🏷 Label (100×150 mm, barcode Code128),
  Ubah (kirim ulang data sebelum pickup), Batal resi (sebelum pickup; booking kembali Menunggu, kirim ulang memakai nomor order baru …R1).
- **Nomor resi cadangan** (book/rebook): ambil N nomor berlaku 30 hari, otomatis dipakai saat kirim order; tombol perpanjang.
- **Cek Ongkir admin → "🔒 Pembanding tarif API ID Express"**: tarif publish, tarif akun (clientRate), dan SLA untuk STD, iDlite, iDtruck.
- Area dicocokkan dari kota + kecamatan booking ke ID area resmi (`_shared/idx-area-ids.json`, dari "List Area Updated.xlsx").
- Semua panggilan dicatat di `idx_api_log`; aksi master di `audit_log`. Harga klien tidak diubah.
- Resi API masuk ke daftar kiriman lewat impor file order ID Express seperti biasa (harga klien tetap dihitung aturan Master Klien).

Langkah pasang tambahan:
1. Jalankan SQL `0027_idx_order.sql` (setelah 0026).
2. Workflow deploy-idx-api sudah ikut memasang `idx-order`.
3. Tombol baru baru tampil setelah `app_settings` `idx_api_on` = `true` (diisi setelah uji sandbox berhasil):
   `insert into app_settings(key,value) values ('idx_api_on','true') on conflict (key) do update set value='true';`
