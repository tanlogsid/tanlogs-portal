// API Lion Parcel Tahap 2/3 di admin (disiapkan 2026-12-12). Hanya tampil untuk master bila app_settings lion_api_on = 'true'
// (dinyalakan setelah token Lion dipasang), jadi aman digabung sebelum API aktif. Semua panggilan lewat Edge Function lion-order.
import { $, e, rp, S, V, I, tst, logEv } from './ui.js'
import { M } from './master.js'

const on = () => S.me?.role === 'master' && String(M.settings.lion_api_on) === 'true'
const AN = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
// Tujuan format Lion "KECAMATAN, KOTA" (sama dengan file Upload Lion Parcel).
export const lionDest = (b) => {
  const kec = b.district || (String(b.address || '').match(/kec(?:amatan)?\.?\s+([^,]+)/i) || [])[1] || ''
  return kec ? [kec, b.city].map(AN).filter(Boolean).join(', ') : ''
}
async function fn(body) {
  const { data, error } = await S.sb.functions.invoke('lion-order', { body })
  if (error || !data?.ok) {
    let msg = data?.error
    if (!msg && error?.context?.json) { try { msg = (await error.context.json()).error } catch { /* abaikan */ } }
    throw new Error(msg || 'Fungsi lion-order belum dipasang')
  }
  return data
}
const ref = (b) => 'BK-' + String(b.id).slice(0, 8).toUpperCase()

{
  const vBk = V.bk, iBk = I.bk, vOk = V.ok, iOk = I.ok
  V.bk = () => vBk() + (on() ? `<div class="c" style="margin-top:14px" id="lion-card"><h3>API Lion Parcel</h3><p class="mu">Centang booking Lion Parcel berstatus Menunggu, pilih akun (B2B atau B2C), lalu kirim: nomor STT langsung terbit (STT Booking for Client). Pickup dan pembatalan STT tetap lewat tim operasional Lion / Genesis (tidak tersedia lewat API). Tujuan memakai format "KECAMATAN, KOTA" dari booking. Cetak resi ada di menu Cek Resi.</p>
  <div class="tools"><select id="ln-ac"><option value="b2b">Akun Lion B2B</option><option value="b2c">Akun Lion B2C</option></select><button class="btn s" id="ln-go">🚀 Buat STT terpilih</button><button class="btn" id="ln-tr">🔄 Sinkron status terpilih</button><label class="mu"><input type="checkbox" id="ln-all"> Pilih semua di tabel</label></div>
  <details style="margin-top:8px"><summary style="cursor:pointer">Data asal khusus API Lion</summary><div class="tools"><input id="ln-or" placeholder="Asal Lion: KECAMATAN, KOTA (mis. KEBON JERUK, JAKARTA BARAT)" style="min-width:320px" value="${e(M.settings.lion_origin || '')}"><button class="btn s" id="ln-sv">Simpan</button></div><p class="mu">Telepon, alamat pengirim, dan kode komoditas diambil dari Data asal (pickup) di atas.</p></details>
  <div id="ln-out" style="margin-top:8px"></div></div>` : '')
  I.bk = () => {
    iBk()
    if (!on()) return
    const byId = (id) => S.BK.find((x) => x.id === id)
    const deco = () => document.querySelectorAll('#btb tr').forEach((tr) => {
      const b = [...tr.querySelectorAll('small')].map((s) => S.BK.find((x) => ref(x) === s.textContent)).find(Boolean)
      if (!b || b.vendor !== 'Lion Parcel' || tr.querySelector('.ln-c')) return
      const d = document.createElement('div'); d.className = 'ln-c'; d.style.marginTop = '4px'
      d.innerHTML = b.lion_state === 'terkirim' && b.awb ? `<small class="mu">Lion API · akun ${e(String(b.lion_account || 'b2b').toUpperCase())}</small><br><label><input type="checkbox" data-lnsel="${e(b.id)}"> pilih</label>`
        : b.status === 'Menunggu' ? `<label><input type="checkbox" data-lnsel="${e(b.id)}"> kirim via API Lion</label>${b.lion_error ? `<br><small class="err">${e(b.lion_error)}</small>` : ''}` : ''
      tr.lastElementChild.appendChild(d)
    })
    new MutationObserver(deco).observe($('#btb'), { childList: true }); deco()
    const sel = () => [...document.querySelectorAll('[data-lnsel]:checked')].map((x) => byId(x.dataset.lnsel)).filter(Boolean)
    const out = (h) => ($('#ln-out').innerHTML = h)
    const refresh = async (ids) => { const { data } = await S.sb.from('bookings').select('*').in('id', ids); (data || []).forEach((r) => Object.assign(byId(r.id) || {}, r)); $('#bf').onchange() }
    $('#ln-all').onchange = () => document.querySelectorAll('[data-lnsel]').forEach((x) => (x.checked = $('#ln-all').checked))
    $('#ln-sv').onclick = async () => {
      const v = { lion_origin: $('#ln-or').value.split(',').map(AN).filter(Boolean).join(', ') }
      const { error } = await S.sb.from('app_settings').upsert(Object.entries(v).map(([key, value]) => ({ key, value })))
      if (error) return out(`<p class="err">${e(error.message)}</p>`)
      Object.assign(M.settings, v); tst('Data asal Lion tersimpan')
    }
    $('#ln-go').onclick = async () => {
      const L = sel().filter((b) => b.status === 'Menunggu'); if (!L.length) return tst('Centang booking Lion Parcel berstatus Menunggu')
      const items = [], bad = []
      for (const b of L) { const d = lionDest(b); if (d) items.push({ id: b.id, dest: d }); else bad.push(`${b.receiver_name}: kecamatan kosong`) }
      if (!items.length) return out(`<p class="err">${e(bad.join(' · '))}</p>`)
      $('#ln-go').disabled = true; out('<p class="mu">Mengirim ke Lion Parcel…</p>')
      try {
        const r = await fn({ action: 'send', account: $('#ln-ac').value, items })
        const ok = r.results.filter((x) => x.ok), no = r.results.filter((x) => !x.ok)
        out(`<p><b>${ok.length}</b> STT dibuat${no.length + bad.length ? `, <b class="err">${no.length + bad.length} gagal</b>` : ''}.${ok.length ? ' Atur pickup lewat tim operasional Lion / Genesis.' : ''}</p>${no.length + bad.length ? `<ul>${[...no.map((x) => `${byId(x.id)?.receiver_name || x.id}: ${x.error}`), ...bad].map((t) => `<li>${e(t)}</li>`).join('')}</ul>` : ''}`)
        await refresh(r.results.map((x) => x.id))
      } catch (err) { out(`<p class="err">${e(err.message)}</p>`) } finally { $('#ln-go').disabled = false }
    }
    $('#ln-tr').onclick = async () => { const L = sel().filter((b) => b.awb); if (!L.length) return tst('Centang booking yang sudah punya STT'); try { const r = await fn({ action: 'track', awbs: L.map((b) => b.awb) }); out(`<ul>${r.results.map((x) => `<li>${e(x.awb)}: ${x.ok ? `${x.events} riwayat${x.final ? ', final' : ''}${x.stts?.length > 1 ? ' · STT ' + e(x.stts.join(' → ')) : ''}` : e(x.why)}</li>`).join('')}</ul>`) } catch (err) { out(`<p class="err">${e(err.message)}</p>`) } }
  }
  // Cek Resi admin: cetak resi (label STT, PDF A6) untuk resi Lion Parcel, perintah Bos 2026-12-14 (dipindah dari Booking Masuk).
  const iCr = I.cr
  I.cr = () => {
    iCr()
    if (!on() || !$('#cx')) return
    const add = () => {
      const q = $('#cq').value.trim().toUpperCase(), d = S.D.find((x) => x.awb.toUpperCase() === q || (x.ext && x.ext.toUpperCase() === q))
      if (!d || d.vendor !== 'Lion Parcel' || $('#ln-cr')) return
      const w = document.createElement('div'); w.id = 'ln-cr'; w.className = 'tools'; w.style.margin = '10px 0'
      w.innerHTML = `<button class="btn s" id="ln-crb">🖨 Cetak resi Lion (PDF)</button><span class="mu" id="ln-crm"></span>`
      $('#cx').prepend(w)
      $('#ln-crb').onclick = async () => {
        $('#ln-crb').disabled = true; $('#ln-crm').textContent = 'Menghubungi Lion Parcel…'
        const tab = window.open('', '_blank')
        try {
          const r = await fn({ action: 'label', awbs: [d.awb] })
          logEv('download.lion_label', d.awb, { akun: r.account })
          if (tab) tab.location.href = r.pdf_url; else window.open(r.pdf_url, '_blank', 'noopener')
          $('#ln-crm').textContent = `Resi dibuka di tab baru (akun ${String(r.account || '').toUpperCase()})`
        } catch (err) { tab?.close(); $('#ln-crm').innerHTML = `<span class="err">${e(err.message)}</span>` } finally { $('#ln-crb').disabled = false }
      }
    }
    new MutationObserver(add).observe($('#cx'), { childList: true })
  }
  // Cek Ongkir admin: tarif langsung dari API Lion (khusus master).
  V.ok = () => vOk() + (on() ? `<div class="c" style="margin-top:14px"><h3>🔒 Pembanding tarif API Lion Parcel</h3><p class="mu">Tarif akun dari Lion (publish rate, forward rate, asuransi, total, estimasi SLA) per produk untuk tujuan + berat di atas. Asal = Data asal khusus API Lion. Tujuan bisa dikoreksi bila nama kota Lion berbeda. Hanya master.</p><div class="tools"><input id="ln-dst" placeholder="KECAMATAN, KOTA" style="min-width:280px"><select id="ln-fac"><option value="b2b">Akun B2B</option><option value="b2c">Akun B2C</option></select><button class="btn" id="ln-fee">Cek tarif Lion</button></div><div id="ln-fr" style="margin-top:8px"></div></div>` : '')
  I.ok = () => {
    iOk()
    if (!on() || !$('#ln-fee')) return
    const fill = () => { if (!$('#ln-dst').dataset.edit) $('#ln-dst').value = [$('#af-dkc').value, $('#af-dk').value].map(AN).filter(Boolean).join(', ') }
    $('#ln-dst').oninput = () => ($('#ln-dst').dataset.edit = '1'); fill()
    for (const id of ['af-dk', 'af-dkc']) $('#' + id)?.addEventListener('change', fill)
    $('#ln-fee').onclick = async () => {
      fill()
      const kg = Number($('#af-kg').value) || 0, n = (id) => Number($('#' + id).value) || undefined
      if (!$('#ln-dst').value || !(kg > 0)) return ($('#ln-fr').innerHTML = '<p class="err">Isi kota, kecamatan tujuan, dan berat</p>')
      $('#ln-fr').innerHTML = '<p class="mu">Menghubungi Lion Parcel…</p>'
      try {
        const r = await fn({ action: 'tariff', account: $('#ln-fac').value, destination: $('#ln-dst').value, weight: kg, length: n('af-p'), width: n('af-l'), height: n('af-t'), price: n('af-nv') })
        $('#ln-fr').innerHTML = `<p class="mu">${e(r.origin || '')} → ${e(r.destination || '')}${r.forward_area ? ' · area forward' : ''}</p><div class="tw"><table><tr><th>Produk</th><th>Berat kena biaya</th><th>Publish rate</th><th>Forward</th><th>Asuransi</th><th>Total</th><th>Estimasi SLA</th><th>Status</th></tr>${r.result.map((x) => `<tr><td><b>${e(x.product)}</b></td><td>${x.chargeable_weight ?? '–'}</td><td>${rp(x.publish_rate || 0)}</td><td>${rp(x.forward_rate || 0)}</td><td>${rp(x.insurance_rate || 0)}</td><td><b>${rp(x.total_tariff || 0)}</b></td><td>${e(x.estimasi_sla || '')}</td><td>${x.is_embargo ? '<span class="b er">Embargo</span>' : e(x.status || '')}</td></tr>`).join('')}</table></div>`
      } catch (err) { $('#ln-fr').innerHTML = `<p class="err">${e(err.message)}</p>` }
    }
  }
}
