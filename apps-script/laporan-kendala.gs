/**
 * TANLOGSID – Laporan resi bermasalah ke tim internal Trilion (BUKAN ke klien).
 * Tempel file ini di project Apps Script yang SAMA dengan laporan pagi (memakai Script Property LAPORAN_PAGI_TOKEN).
 * Isi Script Property TRILION_EMAIL = alamat email tim (boleh beberapa, pisahkan koma).
 *
 * Dua jadwal (pasang yang Bos mau, boleh keduanya):
 *  - pasangJadwalKendalaBaru()    : cek tiap jam, kirim email HANYA bila ada kendala baru sejak cek terakhir.
 *  - pasangJadwalRingkasKendala() : ringkasan tiap pagi 08.00–09.00 WIB (semua kendala terbuka + resi tertahan lewat SLA).
 */
const URL_LAPORAN_KENDALA = 'https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/laporan-kendala';

function ambilKendala_(sejak) {
  const props = PropertiesService.getScriptProperties();
  const token = (props.getProperty('LAPORAN_PAGI_TOKEN') || '').trim();
  const ke = (props.getProperty('TRILION_EMAIL') || '').trim();
  if (!token) throw new Error('Isi dulu LAPORAN_PAGI_TOKEN di Project Settings → Script Properties');
  if (!ke) throw new Error('Isi dulu TRILION_EMAIL (email tim Trilion) di Project Settings → Script Properties');
  const res = UrlFetchApp.fetch(URL_LAPORAN_KENDALA + (sejak ? '?sejak=' + encodeURIComponent(sejak) : ''), { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Gagal (' + res.getResponseCode() + '): ' + res.getContentText().slice(0, 300));
  return { d: JSON.parse(res.getContentText()), ke: ke, props: props };
}

function kirimKendalaBaru() {
  const p = PropertiesService.getScriptProperties();
  const sejak = p.getProperty('KENDALA_TERAKHIR') || new Date(Date.now() - 3600e3).toISOString();
  const r = ambilKendala_(sejak);
  if (r.d.ada) GmailApp.sendEmail(r.ke, r.d.subject, r.d.text, { htmlBody: r.d.html, name: 'Karyawan AI TANLOGSID' });
  p.setProperty('KENDALA_TERAKHIR', r.d.sampai);
  console.log(r.d.ada ? 'Terkirim: ' + r.d.subject : 'Tidak ada kendala baru');
}

function kirimRingkasKendala() {
  const r = ambilKendala_('');
  GmailApp.sendEmail(r.ke, r.d.subject, r.d.text, { htmlBody: r.d.html, name: 'Karyawan AI TANLOGSID' });
  console.log('Terkirim: ' + r.d.subject);
}

function pasangJadwalKendalaBaru() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'kirimKendalaBaru') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('kirimKendalaBaru').timeBased().everyHours(1).create();
  console.log('Jadwal terpasang: kirimKendalaBaru tiap jam');
}

function pasangJadwalRingkasKendala() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'kirimRingkasKendala') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('kirimRingkasKendala').timeBased().everyDays(1).atHour(8).inTimezone('Asia/Jakarta').create();
  console.log('Jadwal terpasang: kirimRingkasKendala tiap hari 08.00–09.00 WIB');
}
