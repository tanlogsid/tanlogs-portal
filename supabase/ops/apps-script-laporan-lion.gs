/**
 * TANLOGSID – Impor otomatis "Daily Operational Report" Lion Parcel dari Gmail ke dashboard.
 * Cara kerja: tiap jam membaca email Lion dengan judul "Daily Operational Report" (dari datalio@thelionparcel.com, akun B2B maupun B2C) yang punya lampiran .xlsx,
 * lalu mengirim lampirannya ke kotak masuk laporan dashboard (Edge Function report-inbox).
 * Saat admin dashboard dibuka, laporan baru diimpor otomatis.
 *
 * Kunci TIDAK ditulis di sini: isi di Project Settings → Script Properties dengan nama REPORT_INBOX_TOKEN
 * (nilainya sama persis dengan secret REPORT_INBOX_TOKEN di Supabase).
 */
const URL_INBOX = 'https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/report-inbox';
const CARI = 'from:datalio@thelionparcel.com subject:"Daily Operational Report" has:attachment newer_than:3d';
const KUNCI_SUDAH = 'SUDAH_DIKIRIM'; // daftar ID email yang sudah dikirim (disimpan di Script Properties)

function kirimLaporanLion() {
  const props = PropertiesService.getScriptProperties();
  const token = (props.getProperty('REPORT_INBOX_TOKEN') || '').trim();
  if (!token) throw new Error('Isi dulu REPORT_INBOX_TOKEN di Project Settings → Script Properties');
  const sudah = JSON.parse(props.getProperty(KUNCI_SUDAH) || '[]');
  let terkirim = 0;
  GmailApp.search(CARI, 0, 20).forEach(function (thread) {
    thread.getMessages().forEach(function (msg) {
      const id = msg.getId();
      if (sudah.indexOf(id) >= 0) return;
      if (!/daily operational report/i.test(msg.getSubject())) return;
      const files = msg.getAttachments().filter(function (a) { return /\.xlsx$/i.test(a.getName()); });
      if (!files.length) return;
      let ok = true;
      files.forEach(function (a) {
        const res = UrlFetchApp.fetch(URL_INBOX, {
          method: 'post',
          headers: { Authorization: 'Bearer ' + token },
          payload: { file: a.copyBlob().setName(a.getName()), subject: msg.getSubject(), from: msg.getFrom() },
          muteHttpExceptions: true,
        });
        if (res.getResponseCode() === 200) { terkirim++; console.log('Terkirim: ' + a.getName()); }
        else { ok = false; console.log('Gagal (' + res.getResponseCode() + '): ' + a.getName() + ' ' + res.getContentText().slice(0, 200)); }
      });
      if (ok) sudah.push(id);
    });
  });
  props.setProperty(KUNCI_SUDAH, JSON.stringify(sudah.slice(-200)));
  console.log('Selesai. File terkirim: ' + terkirim);
}

// Jalankan SEKALI untuk memasang jadwal otomatis tiap 1 jam.
function pasangJadwal() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'kirimLaporanLion') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('kirimLaporanLion').timeBased().everyHours(1).create();
  console.log('Jadwal terpasang: kirimLaporanLion tiap 1 jam');
}
