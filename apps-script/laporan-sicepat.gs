/**
 * TANLOGSID – Impor otomatis laporan Excel Sicepat dari Gmail ke dashboard (perintah Bos 2026-12-16).
 * Tambahkan file ini ke project Apps Script "Otomasi Email LP" (Gmail trilionaman), di samping Code.gs (Lion).
 * Memakai Script Property REPORT_INBOX_TOKEN yang sudah ada (sama dengan impor Lion).
 *
 * Tiap jam membaca email dari sicepat.com yang punya lampiran .xlsx (mis. "Report Shipment PT Trilion Amanah Nusantara.xlsx"),
 * lalu mengirim lampiran Excel ke kotak masuk laporan dashboard. Lampiran PDF (LPH harian) dilewati.
 * Saat admin dashboard dibuka, laporan baru diimpor otomatis lewat Laporan Vendor.
 * Nama konstanta sengaja beda dari Code.gs supaya tidak bentrok.
 */
const SC_URL_INBOX = 'https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/report-inbox';
const SC_CARI = 'from:sicepat.com has:attachment filename:xlsx newer_than:3d';
const SC_KUNCI_SUDAH = 'SUDAH_DIKIRIM_SICEPAT';

function kirimLaporanSicepat() {
  const props = PropertiesService.getScriptProperties();
  const token = (props.getProperty('REPORT_INBOX_TOKEN') || '').trim();
  if (!token) throw new Error('Isi dulu REPORT_INBOX_TOKEN di Project Settings → Script Properties');
  const sudah = JSON.parse(props.getProperty(SC_KUNCI_SUDAH) || '[]');
  let terkirim = 0;
  GmailApp.search(SC_CARI, 0, 20).forEach(function (thread) {
    thread.getMessages().forEach(function (msg) {
      const id = msg.getId();
      if (sudah.indexOf(id) >= 0) return;
      if (!/sicepat/i.test(msg.getFrom())) return;
      const files = msg.getAttachments().filter(function (a) { return /\.xlsx$/i.test(a.getName()); });
      if (!files.length) return;
      let ok = true;
      files.forEach(function (a) {
        const nama = /sicepat/i.test(a.getName()) ? a.getName() : 'Sicepat - ' + a.getName();
        const res = UrlFetchApp.fetch(SC_URL_INBOX, {
          method: 'post',
          headers: { Authorization: 'Bearer ' + token },
          payload: { file: a.copyBlob().setName(nama), subject: msg.getSubject(), from: msg.getFrom() },
          muteHttpExceptions: true,
        });
        if (res.getResponseCode() === 200) { terkirim++; console.log('Terkirim: ' + nama); }
        else { ok = false; console.log('Gagal (' + res.getResponseCode() + '): ' + nama + ' ' + res.getContentText().slice(0, 200)); }
      });
      if (ok) sudah.push(id);
    });
  });
  props.setProperty(SC_KUNCI_SUDAH, JSON.stringify(sudah.slice(-200)));
  console.log('Selesai. File Sicepat terkirim: ' + terkirim);
}

// Jalankan SEKALI untuk memasang jadwal otomatis tiap 1 jam.
function pasangJadwalSicepat() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'kirimLaporanSicepat') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('kirimLaporanSicepat').timeBased().everyHours(1).create();
  console.log('Jadwal terpasang: kirimLaporanSicepat tiap 1 jam');
}
