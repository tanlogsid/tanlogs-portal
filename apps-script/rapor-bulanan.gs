/**
 * TANLOGSID – Rapor pengiriman bulanan untuk klien (Performa SLA + hemat dibanding tarif publish).
 * Tiap tanggal 1 jam 08.00–09.00 WIB mengambil rapor bulan lalu dari Edge Function rapor-bulanan lalu mengirim email.
 * Tempel file ini di project Apps Script yang SAMA dengan laporan pagi (memakai Script Property LAPORAN_PAGI_TOKEN yang sudah ada).
 *
 * Mode aman (bawaan): semua rapor dikirim ke akun Gmail ini saja dengan judul [UJI], supaya Bos bisa cek dulu.
 * Setelah yakin, isi Script Property RAPOR_KIRIM_KLIEN = YA  → rapor dikirim ke email PIC/akun portal tiap klien,
 * dengan salinan (BCC) ke akun ini.
 * Klien tanpa email penerima dilewati dan disebut di ringkasan yang dikirim ke akun ini.
 */
const URL_RAPOR_BULANAN = 'https://wtamitqdxuucvjjsfdqn.supabase.co/functions/v1/rapor-bulanan';

function kirimRaporBulanan() { kirimRapor_(''); }

// Untuk uji coba bulan tertentu, mis. ubah '2026-12' lalu jalankan fungsi ini (mengikuti mode di atas).
function kirimRaporBulanTertentu() { kirimRapor_('2026-12'); }

function kirimRapor_(bulan) {
  const props = PropertiesService.getScriptProperties();
  const token = (props.getProperty('LAPORAN_PAGI_TOKEN') || '').trim();
  if (!token) throw new Error('Isi dulu LAPORAN_PAGI_TOKEN di Project Settings → Script Properties');
  const bos = Session.getEffectiveUser().getEmail();
  const keKlien = (props.getProperty('RAPOR_KIRIM_KLIEN') || '').trim().toUpperCase() === 'YA';
  const res = UrlFetchApp.fetch(URL_RAPOR_BULANAN + (bulan ? '?bulan=' + encodeURIComponent(bulan) : ''), { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) {
    GmailApp.sendEmail(bos, 'Rapor bulanan TANLOGSID GAGAL dibuat', 'Kode ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 500));
    throw new Error('Gagal (' + res.getResponseCode() + '): ' + res.getContentText().slice(0, 300));
  }
  const d = JSON.parse(res.getContentText());
  const terkirim = [], lewat = [];
  d.reports.forEach(function (r) {
    if (keKlien) {
      if (!r.to.length) { lewat.push(r.name + ' (' + r.client_id + '): belum ada email PIC/akun portal'); return; }
      GmailApp.sendEmail(r.to.join(','), r.subject, r.text, { htmlBody: r.html, name: 'TANLOGSID', bcc: bos, replyTo: bos });
      terkirim.push(r.name + ' → ' + r.to.join(', '));
    } else {
      const info = '<p style="background:#fff3cd;padding:8px;font-family:Arial;font-size:13px">MODE UJI: rapor ini belum dikirim ke klien. Penerima nanti: <b>' + (r.to.join(', ') || 'BELUM ADA EMAIL (isi email PIC di Master Klien)') + '</b></p>';
      GmailApp.sendEmail(bos, '[UJI] ' + r.subject, r.text, { htmlBody: info + r.html, name: 'TANLOGSID' });
      terkirim.push(r.name + ' (uji, ke Bos)');
    }
  });
  const ringkas = 'Rapor bulanan ' + d.bulan + (keKlien ? '' : ' (MODE UJI)') + '\n\nTerkirim (' + terkirim.length + '):\n' + terkirim.join('\n') + (lewat.length ? '\n\nDilewati (' + lewat.length + '):\n' + lewat.join('\n') : '');
  GmailApp.sendEmail(bos, 'Ringkasan rapor bulanan TANLOGSID ' + d.bulan, ringkas, { name: 'Karyawan AI TANLOGSID' });
  console.log(ringkas);
}

// Jalankan SEKALI untuk memasang jadwal otomatis tiap tanggal 1 jam 08.00–09.00 WIB.
function pasangJadwalRaporBulanan() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'kirimRaporBulanan') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('kirimRaporBulanan').timeBased().onMonthDay(1).atHour(8).inTimezone('Asia/Jakarta').create();
  console.log('Jadwal terpasang: kirimRaporBulanan tiap tanggal 1 jam 08.00–09.00 WIB');
}
