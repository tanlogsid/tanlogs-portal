/**
 * TANLOGSID – Canvassing email Sales (karyawan AI "Sales", perintah Bos 2026-12-15).
 * Dipasang di Gmail KHUSUS sales (bukan Gmail laporan). Tiap hari kerja jam 09.00–10.00 WIB mengambil antrian
 * prospek dari CRM portal, mengirim email 1/2/3 (jeda 3 hari, maks 3 per prospek), lalu mencatatnya di CRM.
 * Tidak mengubah database/portal: hanya memakai fungsi CRM yang sudah ada (crm_api_*).
 *
 * Script Properties (Project Settings → Script Properties):
 *   SUPABASE_ANON_KEY  anon/public key Supabase (sama dengan yang dipakai portal)
 *   CRM_KEY            kunci CRM dari tab "Kunci n8n" di halaman CRM
 *   SALES_NAMA         nama di tanda tangan email
 *   CANVASS_PER_HARI   (opsional) jumlah email per hari, bawaan 10
 * Link berhenti berlangganan memakai Web App script ini (Deploy → New deployment → Web app).
 */
const SB_URL = 'https://wtamitqdxuucvjjsfdqn.supabase.co';
const JEDA_HARI = 3;

function prop_(k) { return (PropertiesService.getScriptProperties().getProperty(k) || '').trim(); }

function rpc_(fn, body) {
  const anon = prop_('SUPABASE_ANON_KEY');
  if (!anon || !prop_('CRM_KEY')) throw new Error('Isi dulu SUPABASE_ANON_KEY dan CRM_KEY di Script Properties');
  const res = UrlFetchApp.fetch(SB_URL + '/rest/v1/rpc/' + fn, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: anon, Authorization: 'Bearer ' + anon },
    payload: JSON.stringify(Object.assign({ p_key: prop_('CRM_KEY') }, body)),
  });
  if (res.getResponseCode() >= 300) throw new Error(fn + ' gagal (' + res.getResponseCode() + '): ' + res.getContentText().slice(0, 300));
  return JSON.parse(res.getContentText() || 'null');
}

// ---------- Isi email (disetujui Bos 2026-12-15) ----------
function isi_(n, p) {
  const pic = (p.pic || '').trim() || 'Bapak/Ibu';
  const pt = (p.company || '').trim() || 'perusahaan Anda';
  const nama = prop_('SALES_NAMA') || 'Tim TANLOGSID';
  const ttd = '\n\nSalam,\n' + nama + '\nTANLOGSID';
  if (n === 1) return {
    judul: 'Kirim paket ' + pt + ' lebih hemat & terpantau dalam satu portal',
    teks: 'Yth. ' + pic + ',\n\n' +
      'Perkenalkan, saya ' + nama + ' dari TANLOGSID. Kami membantu bisnis seperti ' + pt + ' mengirim paket ke seluruh Indonesia lewat Lion Parcel, ID Express, dan SiCepat, cukup dengan satu akun.\n\n' +
      'Yang Bapak/Ibu dapatkan:\n' +
      '• Harga khusus korporat\n' +
      '• Portal online: cek ongkir, booking massal via Excel, lacak semua resi di satu tempat\n' +
      '• Satu invoice bulanan dengan termin pembayaran\n' +
      '• Laporan SLA dan penanganan kendala oleh tim kami\n\n' +
      'Boleh kami kirimkan simulasi ongkir untuk rute pengiriman ' + pt + '? Cukup balas email ini dengan kota tujuan dan perkiraan jumlah kiriman per bulan.' + ttd,
  };
  if (n === 2) return {
    judul: 'Re: Kirim paket ' + pt + ' lebih hemat',
    teks: 'Yth. ' + pic + ',\n\n' +
      'Menyambung email saya sebelumnya. Banyak klien kami awalnya memakai beberapa ekspedisi sekaligus, sehingga tagihan dan pelacakannya terpisah-pisah. Dengan TANLOGSID, semuanya jadi satu portal dan satu invoice.\n\n' +
      'Kami punya akun demo berisi data contoh, supaya tim ' + pt + ' bisa langsung mencoba cek ongkir, booking, dan lacak resi. Balas email ini, nanti kami kirimkan akses demonya.' + ttd,
  };
  return {
    judul: 'Terakhir dari saya, ' + pic,
    teks: 'Yth. ' + pic + ',\n\n' +
      'Saya tidak ingin mengganggu, jadi ini email terakhir dari saya. Kalau suatu saat ' + pt + ' butuh pengiriman yang lebih hemat dan mudah dipantau, cukup balas email ini. Kami siap membantu.\n\n' +
      'Terima kasih atas waktunya.' + ttd,
  };
}

function tokenUnsub_(email) {
  const sig = Utilities.computeHmacSha256Signature(String(email).toLowerCase(), prop_('CRM_KEY'));
  return Utilities.base64EncodeWebSafe(sig).slice(0, 22);
}
function linkUnsub_(email) {
  const url = ScriptApp.getService().getUrl();
  return url ? url + '?e=' + encodeURIComponent(email) + '&t=' + tokenUnsub_(email) : '';
}
function html_(teks, unsub) {
  const esc = function (s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  return '<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;max-width:620px">' + esc(teks).replace(/\n/g, '<br>') +
    (unsub ? '<p style="margin-top:28px;font-size:11px;color:#888">Tidak ingin menerima email dari kami? <a href="' + unsub + '" style="color:#888">Klik di sini</a>.</p>' : '') + '</div>';
}

// ---------- Kirim harian ----------
function kirimCanvassing() {
  const hari = Number(Utilities.formatDate(new Date(), 'Asia/Jakarta', 'u')); // 1=Senin … 7=Minggu
  if (hari >= 6) { console.log('Akhir pekan, tidak mengirim'); return; }
  const batas = Math.min(Number(prop_('CANVASS_PER_HARI')) || 10, 80);
  const limit = Math.min(batas, MailApp.getRemainingDailyQuota() - 5);
  if (limit <= 0) { console.log('Kuota email Gmail hari ini habis'); return; }
  const antrian = rpc_('crm_api_canvass_queue', { p_jeda_hari: JEDA_HARI, p_limit: limit }) || [];
  let ok = 0;
  antrian.forEach(function (p) {
    try {
      const n = Number(p.email_count || 0) + 1;
      const e = isi_(n, p), unsub = linkUnsub_(p.email);
      GmailApp.sendEmail(p.email, e.judul, e.teks + (unsub ? '\n\nBerhenti menerima email: ' + unsub : ''), { htmlBody: html_(e.teks, unsub), name: (prop_('SALES_NAMA') || 'TANLOGSID') + ' · TANLOGSID' });
      rpc_('crm_api_log_activity', { p_tipe: 'email', p_isi: 'Canvassing email ' + n + '/3: ' + e.judul, p_prospect_id: p.id, p_canvass: true });
      ok++;
      Utilities.sleep(4000); // jeda antar email
    } catch (err) { console.log('Gagal ke ' + p.email + ': ' + err); }
  });
  console.log('Selesai. Terkirim ' + ok + ' dari ' + antrian.length + ' prospek di antrian.');
}

// Kirim ke diri sendiri contoh email 1, 2, 3 (untuk dicek Bos). Tidak menyentuh CRM.
function kirimTesKeSaya() {
  const saya = Session.getEffectiveUser().getEmail();
  const contoh = { pic: 'Bapak Budi', company: 'PT Contoh Jaya', email: saya };
  [1, 2, 3].forEach(function (n) {
    const e = isi_(n, contoh);
    GmailApp.sendEmail(saya, '[TES ' + n + '/3] ' + e.judul, e.teks, { htmlBody: html_(e.teks, linkUnsub_(saya)), name: 'TES TANLOGSID' });
  });
  console.log('3 email tes dikirim ke ' + saya);
}

// Halaman berhenti berlangganan (Web App).
function doGet(e) {
  const email = String((e && e.parameter && e.parameter.e) || '').trim().toLowerCase();
  const t = String((e && e.parameter && e.parameter.t) || '');
  let pesan = 'Link tidak valid.';
  if (email && t === tokenUnsub_(email)) {
    try { rpc_('crm_api_unsubscribe', { p_email: email }); pesan = 'Email ' + email + ' sudah kami hapus dari daftar. Anda tidak akan menerima email penawaran lagi dari TANLOGSID. Terima kasih.'; }
    catch (err) { pesan = 'Maaf, terjadi kendala. Silakan balas email kami dengan kata "berhenti".'; }
  }
  return HtmlService.createHtmlOutput('<div style="font-family:Arial,sans-serif;max-width:520px;margin:60px auto;font-size:16px">' + pesan.replace(/</g, '&lt;') + '</div>').setTitle('TANLOGSID');
}

// Jalankan SEKALI: jadwal kirim tiap hari jam 09.00–10.00 WIB (Sabtu/Minggu dilewati otomatis).
function pasangJadwalCanvassing() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'kirimCanvassing') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('kirimCanvassing').timeBased().everyDays(1).atHour(9).inTimezone('Asia/Jakarta').create();
  console.log('Jadwal terpasang: kirimCanvassing tiap hari kerja jam 09.00–10.00 WIB');
}
