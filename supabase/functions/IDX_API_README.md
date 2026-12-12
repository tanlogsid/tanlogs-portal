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
