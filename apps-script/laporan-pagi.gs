/**
 * TANLOGSID – Laporan pagi untuk Bos (karyawan AI "Data Analis").
 * Tiap pagi mengambil ringkasan dari dashboard (Edge Function laporan-pagi) lalu mengirim email ke akun Gmail ini.
 * Isi: kiriman kemarin, kendala terbuka, Performa SLA bulan berjalan per vendor, invoice jatuh tempo.
 *
 * Kunci TIDAK ditulis di sini: isi di Project Settings → Script Properties dengan nama LAPORAN_PAGI_TOKEN
 * (nilainya sama persis dengan secret LAPORAN_PAGI_TOKEN di Supabase).
 * Opsional: Script Property LAPORAN_PAGI_KE = alamat email penerima lain (pisahkan koma). Kosong = dikirim ke akun ini.
 */
const URL_LAPORAN_PAGI = 'https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/laporan-pagi';

function kirimLaporanPagi() {
  const props = PropertiesService.getScriptProperties();
  const token = (props.getProperty('LAPORAN_PAGI_TOKEN') || '').trim();
  if (!token) throw new Error('Isi dulu LAPORAN_PAGI_TOKEN di Project Settings → Script Properties');
  const ke = (props.getProperty('LAPORAN_PAGI_KE') || '').trim() || Session.getEffectiveUser().getEmail();
  const res = UrlFetchApp.fetch(URL_LAPORAN_PAGI, { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) {
    GmailApp.sendEmail(ke, 'Laporan pagi TANLOGSID GAGAL dibuat', 'Kode ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 500));
    throw new Error('Gagal (' + res.getResponseCode() + '): ' + res.getContentText().slice(0, 300));
  }
  const d = JSON.parse(res.getContentText());
  GmailApp.sendEmail(ke, d.subject, d.text, { htmlBody: d.html, name: 'Karyawan AI TANLOGSID' });
  console.log('Terkirim ke ' + ke + ': ' + d.subject);
}

// Jalankan SEKALI untuk memasang jadwal otomatis tiap pagi jam 07.00–08.00 WIB.
function pasangJadwalLaporanPagi() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'kirimLaporanPagi') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('kirimLaporanPagi').timeBased().everyDays(1).atHour(7).inTimezone('Asia/Jakarta').create();
  console.log('Jadwal terpasang: kirimLaporanPagi tiap hari jam 07.00–08.00 WIB');
}
