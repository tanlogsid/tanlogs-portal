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
  V.bk = () => vBk() + (on() ? `<div class="c" style="margin-top:14px" id="lion-card"><h3>API Lion Parcel</h3><p class="mu">Centang booking Lion Parcel berstatus Menunggu, pilih cara kirim, lalu kirim. <b>Booking STT</b>: nomor STT langsung terbit. <b>Shipment pickup / drop off</b>: dapat Shipment ID dulu, STT terbit saat paket diterima Lion (tertaut otomatis lewat webhook/sinkron). Tujuan memakai format "KECAMATAN, KOTA" dari booking.</p>
  <div class="tools"><select id="ln-md"><option value="stt">Booking STT (langsung STT)</option><option value="pickup">Shipment pickup (dijemput)</option><option value="dropoff">Shipment drop off (antar ke agen)</option></select><button class="btn s" id="ln-go">🚀 Kirim terpilih ke Lion</button><button class="btn" id="ln-pk">🛵 Minta pickup terpilih</button><button class="btn" id="ln-lb">🏷 Cetak label terpilih (PDF)</button><button class="btn" id="ln-tr">🔄 Sinkron status terpilih</button><label class="mu"><input type="checkbox" id="ln-all"> Pilih semua di tabel</label></div>
  <details style="margin-top:8px"><summary style="cursor:pointer">Data asal khusus API Lion</summary><div class="tools"><input id="ln-or" placeholder="Asal Lion: KECAMATAN, KOTA (mis. KEBON JERUK, JAKARTA BARAT)" style="min-width:320px" value="${e(M.settings.lion_origin || '')}"><input id="ln-zp" placeholder="Kode pos pengirim" style="width:140px" value="${e(M.settings.lion_sender_zip || '')}"><input id="ln-gl" placeholder="Titik pickup lat,long (mis. -6.19,106.77)" style="width:240px" value="${e(M.settings.lion_geoloc || '')}"><button class="btn s" id="ln-sv">Simpan</button></div><p class="mu">Telepon, alamat pengirim, dan kode komoditas diambil dari Data asal (pickup) di atas.</p></details>
  <div id="ln-out" style="margin-top:8px"></div></div>` : '')
  I.bk = () => {
    iBk()
    if (!on()) return
    const byId = (id) => S.BK.find((x) => x.id === id)
    const deco = () => document.querySelectorAll('#btb tr').forEach((tr) => {
      const b = [...tr.querySelectorAll('small')].map((s) => S.BK.find((x) => ref(x) === s.textContent)).find(Boolean)
      if (!b || b.vendor !== 'Lion Parcel' || tr.querySelector('.ln-c')) return
      const d = document.createElement('div'); d.className = 'ln-c'; d.style.marginTop = '4px'
      const sent = b.lion_state === 'terkirim' || b.lion_state === 'pickup'
      d.innerHTML = sent ? `<small class="mu">Lion API · ${b.lion_mode === 'stt' ? 'STT' : b.lion_mode === 'pickup' ? 'pickup' : 'drop off'}${b.lion_shipment_id ? ' · ' + e(b.lion_shipment_id) : ''}${b.awb ? '' : ' · menunggu STT'}</small><br><label><input type="checkbox" data-lnsel="${e(b.id)}"> pilih</label>${b.awb ? ` <button class="btn s" data-lnlbl="${e(b.id)}">🏷 Label</button>` : ''}${b.lion_shipment_id && !b.awb ? ` <button class="btn s" data-lncan="${e(b.id)}">Batal shipment</button>` : ''}`
        : b.status === 'Menunggu' ? `<label><input type="checkbox" data-lnsel="${e(b.id)}"> kirim via API Lion</label>${b.lion_error ? `<br><small class="err">${e(b.lion_error)}</small>` : ''}` : ''
      tr.lastElementChild.appendChild(d)
    })
    new MutationObserver(deco).observe($('#btb'), { childList: true }); deco()
    const sel = () => [...document.querySelectorAll('[data-lnsel]:checked')].map((x) => byId(x.dataset.lnsel)).filter(Boolean)
    const out = (h) => ($('#ln-out').innerHTML = h)
    const refresh = async (ids) => { const { data } = await S.sb.from('bookings').select('*').in('id', ids); (data || []).forEach((r) => Object.assign(byId(r.id) || {}, r)); $('#bf').onchange() }
    const label = async (ids) => { try { const r = await fn({ action: 'label', ids }); logEv('download.lion_label', ids.length + ' booking', { ids }); window.open(r.pdf_url, '_blank', 'noopener'); const bad = (r.items || []).filter((x) => x.status !== 'ok'); if (bad.length) out(`<p class="err">${bad.map((x) => e(x.stt_no + ': ' + x.status)).join(' · ')}</p>`) } catch (err) { out(`<p class="err">${e(err.message)}</p>`) } }
    $('#ln-all').onchange = () => document.querySelectorAll('[data-lnsel]').forEach((x) => (x.checked = $('#ln-all').checked))
    $('#ln-sv').onclick = async () => {
      const v = { lion_origin: $('#ln-or').value.split(',').map(AN).filter(Boolean).join(', '), lion_sender_zip: $('#ln-zp').value.trim(), lion_geoloc: $('#ln-gl').value.replace(/\s/g, '') }
      if (v.lion_geoloc && !/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(v.lion_geoloc)) return out('<p class="err">Titik pickup harus "lat,long", mis. -6.19,106.77</p>')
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
        const r = await fn({ action: 'send', mode: $('#ln-md').value, items })
        const ok = r.results.filter((x) => x.ok), no = r.results.filter((x) => !x.ok)
        out(`<p><b>${ok.length}</b> booking terkirim${no.length + bad.length ? `, <b class="err">${no.length + bad.length} gagal</b>` : ''}.${$('#ln-md').value === 'pickup' && ok.length ? ' Lanjutkan dengan "Minta pickup terpilih".' : ''}</p>${no.length + bad.length ? `<ul>${[...no.map((x) => `${byId(x.id)?.receiver_name || x.id}: ${x.error}`), ...bad].map((t) => `<li>${e(t)}</li>`).join('')}</ul>` : ''}`)
        await refresh(r.results.map((x) => x.id))
      } catch (err) { out(`<p class="err">${e(err.message)}</p>`) } finally { $('#ln-go').disabled = false }
    }
    $('#ln-pk').onclick = async () => { const L = sel().filter((b) => b.lion_mode === 'pickup' && b.lion_shipment_id); if (!L.length) return tst('Centang shipment pickup Lion'); try { const r = await fn({ action: 'pickup', ids: L.map((b) => b.id) }); const f = r.statuses.filter((x) => !x.is_success); out(`<p>Pickup diminta untuk <b>${r.statuses.length - f.length}</b> shipment${f.length ? `, gagal: ${e(f.map((x) => x.shipment_id).join(', '))}` : ''}.</p>`) } catch (err) { out(`<p class="err">${e(err.message)}</p>`) } }
    $('#ln-lb').onclick = () => { const L = sel().filter((b) => b.awb); if (!L.length) return tst('Centang booking yang sudah punya STT'); label(L.map((b) => b.id)) }
    $('#ln-tr').onclick = async () => { const L = sel().filter((b) => b.awb); if (!L.length) return tst('Centang booking yang sudah punya STT'); try { const r = await fn({ action: 'track', awbs: L.map((b) => b.awb) }); out(`<ul>${r.results.map((x) => `<li>${e(x.awb)}: ${x.ok ? `${x.events} riwayat${x.final ? ', final' : ''}${x.stts?.length > 1 ? ' · STT ' + e(x.stts.join(' → ')) : ''}` : e(x.why)}</li>`).join('')}</ul>`) } catch (err) { out(`<p class="err">${e(err.message)}</p>`) } }
    const orig = $('#m').onclick
    $('#m').onclick = async (ev) => {
      const t = ev.target.closest('[data-lnlbl],[data-lncan]')
      if (!t) return orig?.(ev)
      const b = byId(t.dataset.lnlbl || t.dataset.lncan)
      if (t.dataset.lnlbl) return label([b.id])
      if (!confirm(`Batalkan shipment Lion ${b.lion_shipment_id}? Booking kembali ke Menunggu.`)) return
      t.disabled = true
      try { await fn({ action: 'cancel', id: b.id }); tst('Shipment dibatalkan'); await refresh([b.id]) } catch (err) { tst(err.message); t.disabled = false }
    }
  }
  // Cek Ongkir admin: tarif langsung dari API Lion (khusus master).
  V.ok = () => vOk() + (on() ? `<div class="c" style="margin-top:14px"><h3>🔒 Pembanding tarif API Lion Parcel</h3><p class="mu">Tarif akun dari Lion (publish rate, forward rate, asuransi, total, estimasi SLA) per produk untuk tujuan + berat di atas. Asal = Data asal khusus API Lion. Tujuan bisa dikoreksi bila nama kota Lion berbeda. Hanya master.</p><div class="tools"><input id="ln-dst" placeholder="KECAMATAN, KOTA" style="min-width:280px"><button class="btn" id="ln-fee">Cek tarif Lion</button></div><div id="ln-fr" style="margin-top:8px"></div></div>` : '')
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
        const r = await fn({ action: 'tariff', destination: $('#ln-dst').value, weight: kg, length: n('af-p'), width: n('af-l'), height: n('af-t'), price: n('af-nv') })
        $('#ln-fr').innerHTML = `<p class="mu">${e(r.origin || '')} → ${e(r.destination || '')}${r.forward_area ? ' · area forward' : ''}</p><div class="tw"><table><tr><th>Produk</th><th>Berat kena biaya</th><th>Publish rate</th><th>Forward</th><th>Asuransi</th><th>Total</th><th>Estimasi SLA</th><th>Status</th></tr>${r.result.map((x) => `<tr><td><b>${e(x.product)}</b></td><td>${x.chargeable_weight ?? '–'}</td><td>${rp(x.publish_rate || 0)}</td><td>${rp(x.forward_rate || 0)}</td><td>${rp(x.insurance_rate || 0)}</td><td><b>${rp(x.total_tariff || 0)}</b></td><td>${e(x.estimasi_sla || '')}</td><td>${x.is_embargo ? '<span class="b er">Embargo</span>' : e(x.status || '')}</td></tr>`).join('')}</table></div>`
      } catch (err) { $('#ln-fr').innerHTML = `<p class="err">${e(err.message)}</p>` }
    }
  }
}
