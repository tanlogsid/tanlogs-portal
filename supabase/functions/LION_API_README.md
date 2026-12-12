# Integrasi API Lion Parcel (disiapkan, belum dipasang)

**Tahap 1 – status otomatis**
- `lion-webhook`: menerima webhook status dari Lion (token di header diperiksa). Status → Pickup … POD, kendala, retur.
- `lion-sync`: cadangan terjadwal lewat Tracking API (`/v3/stt/track`) + menautkan Shipment ID ke STT.
- Aturan sesuai panduan UAT Lion: harga final = `chargeable_total_tariff` dari Tracking API setelah status final;
  `stt_journey_type` dibaca (reroute = tetap terkirim; return / return-reroute / returnhq / cancel = retur);
  STT baru (retur/reroute) ditautkan ke STT awal lewat `root_stt_number`; DEX dan STT ADJUSTED bukan status final.
- Tarif & perjalanan disimpan di `lion_tariff` (khusus master). Harga klien tidak diubah otomatis.

**Tahap 2 – order dari Booking Masuk** (`lion-order`, khusus master)
- Booking STT (langsung terbit STT) atau Create Shipment pickup / drop off (Shipment ID dulu), Minta pickup,
  Batal shipment (sebelum diproses Lion), Cetak label (PDF A6 dari Lion), Sinkron status sekarang.

**Tahap 3 – Cek Ongkir admin**: tarif akun dari Lion (publish rate, forward, asuransi, total, SLA) per produk.

## Langkah pasang (setelah token dari Lion ada)
1. Supabase → Project Settings → Edge Functions → Secrets:
   `LION_BASE_URL` (sandbox `https://api-stg-middleware.thelionparcel.com`, produksi sesuai email Lion),
   `LION_TOKEN_BOOK`, `LION_TOKEN_TRACK`, `LION_TOKEN_TARIFF` (saat UAT boleh satu `LION_TOKEN`),
   `LION_WEBHOOK_TOKEN` (bila Lion memakai token lain untuk webhook), `LION_SYNC_TOKEN` (acak; juga di GitHub Secrets).
2. Jalankan SQL `supabase/migrations/0028_lion_api.sql`.
3. Actions → deploy-lion-api → Run workflow.
4. Minta tim Lion mendaftarkan webhook: https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/lion-webhook
5. Booking Masuk → Data asal: isi kode komoditas; Data asal khusus API Lion: asal "KECAMATAN, KOTA", kode pos, titik pickup.
6. Nyalakan tombol admin: `insert into app_settings(key,value) values ('lion_api_on','true') on conflict (key) do update set value='true';`
7. Setelah uji: nyalakan jadwal di `lion-sync.yml`.
