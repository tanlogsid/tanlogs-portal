# Integrasi API Lion Parcel (disiapkan, belum dipasang)

Disesuaikan dengan konfirmasi Lion 2026-12-14: UAT 7 skenario sudah divalidasi Lion (tidak perlu ulang), token
production existing dipakai, **token B2B dan B2C dipakai terpisah**, API yang dipakai = STT Booking for Client,
Cek Tarif Client, Tracking, Print STT. Request pickup tidak tersedia lewat API (lewat tim operasional / Genesis).

**Status otomatis**
- `lion-webhook`: menerima webhook status. Lion menyertakan `LION_WEBHOOK_TOKEN` (token buatan kita) di header
  `Authorization`. Webhook hanya dikirim untuk STT yang dibuat lewat API.
- `lion-sync`: sinkron terjadwal lewat Tracking API untuk semua resi Lion yang belum final, termasuk STT manual
  (dicoba dengan token B2B lalu B2C).
- Aturan UAT: harga final = `chargeable_total_tariff` setelah status final; `stt_journey_type` dibaca
  (reroute = tetap terkirim; return / return-reroute / returnhq / cancel = retur); STT baru tertaut ke STT awal;
  DEX dan STT ADJUSTED bukan status final. Tarif & perjalanan disimpan di `lion_tariff` (khusus master).

**Order dari Booking Masuk** (`lion-order`, khusus master): buat STT (pilih akun B2B/B2C), cetak label PDF
(per akun pembuat STT), sinkron status sekarang.

**Cek Ongkir admin**: tarif akun (publish rate, forward, asuransi, total, SLA) per produk, pilih akun B2B/B2C.

## Langkah pasang
1. Supabase → Edge Functions → Secrets: `LION_BASE_URL` = `https://api-middleware.lionparcel.com`,
   `LION_TOKEN_B2B`, `LION_TOKEN_B2C`, `LION_WEBHOOK_TOKEN` (acak, buatan sendiri, dikirim ke Lion lewat email),
   `LION_SYNC_TOKEN` (acak; juga di GitHub Secrets).
2. Jalankan SQL `supabase/migrations/0028_lion_api.sql`.
3. Actions → deploy-lion-api → Run workflow.
4. Konfirmasi ke Lion: URL webhook https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/lion-webhook untuk kedua token, beserta webhook token.
5. Booking Masuk → Data asal: isi kode komoditas; Data asal khusus API Lion: asal "KECAMATAN, KOTA".
6. Nyalakan tombol admin: `insert into app_settings(key,value) values ('lion_api_on','true') on conflict (key) do update set value='true';`
7. Nyalakan jadwal di `lion-sync.yml`.
