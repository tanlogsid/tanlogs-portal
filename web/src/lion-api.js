// API Lion Parcel Tahap 2/3 di admin (disiapkan 2026-12-12). Hanya tampil untuk master bila app_settings lion_api_on = 'true'
// (dinyalakan setelah token Lion dipasang), jadi aman digabung sebelum API aktif. Semua panggilan lewat Edge Function lion-order.
import { $, e, rp, S, V, I, tst, logEv, today } from './ui.js'
import { M, priceFor, costRow, insSell } from './master.js'

const on = () => S.me?.role === 'master' && String(M.settings.lion_api_on) === 'true'
// Akun staf (SQL 0037): boleh membuat STT, lacak, dan cetak resi; tanpa tarif vendor dan tanpa mengubah pengaturan.
const staff = () => !!S.me?.staff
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

// STT yang dibuat lewat API langsung masuk Pengiriman (keputusan Bos 2026-12-14), harga dari aturan Master Klien:
// rate + forward dari Cek Tarif Lion akun pembuat STT (sama seperti kolom publish/forward rate di laporan Lion).
// Impor laporan Lion berikutnya tetap memperbarui status/asuransi seperti resi lain. Resi yang sudah ada tidak ditimpa.
async function toShipments(list, account) {
  // Harga butuh aturan Master Klien dan tarif vendor yang ditolak database untuk staf: resi masuk lewat impor laporan Lion.
  if (staff()) return list.map((b) => ({ b, ok: false, why: 'akan masuk Pengiriman lewat impor laporan Lion' }))
  const out = []
  const { data: have } = await S.sb.from('shipments').select('awb').in('awb', list.map((b) => b.awb))
  const ada = new Set((have || []).map((x) => x.awb))
  for (const b of list) {
    if (ada.has(b.awb)) { out.push({ b, ok: true, why: 'sudah ada di Pengiriman' }); continue }
    try {
      const svc = String(b.service || '').toUpperCase().replace(/[^A-Z]/g, ''), n = (v) => Number(v) || undefined
      const t = await fn({ action: 'tariff', account, destination: lionDest(b), weight: Number(b.weight_kg) || 0, length: n(b.length_cm), width: n(b.width_cm), height: n(b.height_cm), price: n(b.goods_value) })
      const x = (t.result || []).find((r) => String(r.product).toUpperCase() === svc)
      const rk = Math.round(Number(x?.publish_rate) || 0), fw = Math.round(Number(x?.forward_rate) || 0), w = Number(x?.chargeable_weight) || Math.max(1, Math.ceil(Number(b.weight_kg) || 0))
      const nv = Number(b.goods_value) || 0, insf = nv > 0 ? Math.round(Number(x?.insurance_rate) || 0) : 0
      const a = { awb: b.awb, client_id: b.client_id, vendor: 'Lion Parcel', svc, destination: String(b.city || '').toUpperCase().trim(), w, rk, fw, vc: rk + fw, nv, insf }
      const q = x ? priceFor(b.client_id, { ...a, dst: a.destination }) : { price: null }
      const price = q.price > 0 ? q.price : Number(b.est_price) > 0 ? Number(b.est_price) : null
      if (!price) { out.push({ b, ok: false, why: 'harga belum bisa dihitung, akan masuk lewat impor laporan Lion' }); continue }
      const r = await S.sb.from('shipments').insert({ awb: b.awb, client_id: b.client_id, ship_date: today(), vendor: 'Lion Parcel', destination: a.destination, weight_kg: w, client_price: price, service: svc, status: 0, external_no: b.client_ref || null, insured: insf > 0, goods_value: nv, insurance_fee: insSell(b.client_id, 'Lion Parcel', insf, nv), packing_fee: 0 })
      if (r.error) throw r.error
      const c = await S.sb.from('shipment_costs').insert({ awb: b.awb, ...costRow(b.client_id, { ...a, dst: a.destination }, price), insurance_cost: insf })
      if (c.error) throw c.error
      logEv('import.lion_api', b.awb, { klien: b.client_id, harga: price, dasar: q.price > 0 ? q.how : 'estimasi booking', rate: rk, forward: fw })
      out.push({ b, ok: true, why: `masuk Pengiriman ${rp(price)}${q.price > 0 ? '' : ' (estimasi booking)'}` })
    } catch (err) { out.push({ b, ok: false, why: err.message || String(err) }) }
  }
  return out
}

{
  const vBk = V.bk, iBk = I.bk, vOk = V.ok, iOk = I.ok
  V.bk = () => vBk() + (on() ? `<div class="c" style="margin-top:14px" id="lion-card"><h3>API Lion Parcel</h3><p class="mu">Centang booking Lion Parcel berstatus Menunggu, pilih akun (B2B atau B2C), lalu kirim: nomor STT langsung terbit (STT Booking for Client). STT baru langsung masuk Pengiriman dengan harga aturan Master Klien. Pickup dan pembatalan STT tetap lewat tim operasional Lion / Genesis (tidak tersedia lewat API). Tujuan memakai format "KECAMATAN, KOTA" dari booking. Cetak resi ada di menu Cek Resi.</p>
  <div class="tools"><select id="ln-ac"><option value="b2b">Akun Lion B2B</option><option value="b2c">Akun Lion B2C</option></select><button class="btn s" id="ln-go">🚀 Buat STT terpilih</button><button class="btn" id="ln-tr">🔄 Sinkron status terpilih</button><label class="mu"><input type="checkbox" id="ln-all"> Pilih semua di tabel</label></div>
  ${staff() ? '' : `<details style="margin-top:8px"><summary style="cursor:pointer">Data asal khusus API Lion</summary><div class="tools"><input id="ln-or" placeholder="Asal Lion: KECAMATAN, KOTA (mis. KEBON JERUK, JAKARTA BARAT)" style="min-width:320px" value="${e(M.settings.lion_origin || '')}"><button class="btn s" id="ln-sv">Simpan</button></div><p class="mu">Telepon, alamat pengirim, dan kode komoditas diambil dari Data asal (pickup) di atas.</p></details>`}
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
    if ($('#ln-sv')) $('#ln-sv').onclick = async () => {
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
        const made = r.results.filter((x) => x.ok).map((x) => byId(x.id)).filter((b) => b?.awb)
        if (made.length) {
          $('#ln-out').insertAdjacentHTML('beforeend', '<p class="mu" id="ln-shp">Memasukkan STT baru ke Pengiriman…</p>')
          const sh = await toShipments(made, $('#ln-ac').value)
          $('#ln-shp').outerHTML = `<p>Pengiriman: <b>${sh.filter((x) => x.ok).length}</b> dari ${sh.length} STT masuk otomatis.</p>${sh.some((x) => !x.ok) ? `<ul>${sh.filter((x) => !x.ok).map((x) => `<li class="err">${e(x.b.awb)}: ${e(x.why)}</li>`).join('')}</ul>` : ''}`
          if (sh.some((x) => x.ok)) M.reload?.()
        }
      } catch (err) { out(`<p class="err">${e(err.message)}</p>`) } finally { $('#ln-go').disabled = false }
    }
    // Tanpa tombol (perintah Bos 2026-12-14): STT dari API yang belum ada di Pengiriman dimasukkan otomatis saat halaman ini dibuka.
    ;(async () => {
      if (staff()) return
      const L = S.BK.filter((b) => b.awb && b.lion_state === 'terkirim' && !S.ALL.concat(S.CNX).some((d) => d.awb === b.awb)); if (!L.length) return
      const sh = []
      for (const a of [...new Set(L.map((b) => b.lion_account || 'b2b'))]) sh.push(...(await toShipments(L.filter((b) => (b.lion_account || 'b2b') === a), a)))
      const ok = sh.filter((x) => x.ok && !/sudah ada/.test(x.why)), no = sh.filter((x) => !x.ok)
      if (ok.length || no.length) out(`<p>${ok.length ? `<b>${ok.length}</b> STT API dimasukkan otomatis ke Pengiriman.` : ''}${no.length ? ` <span class="err">${no.map((x) => e(x.b.awb + ': ' + x.why)).join(' · ')}</span>` : ''}</p>`)
      if (ok.length) M.reload?.()
    })()
    $('#ln-tr').onclick = async () => { const L = sel().filter((b) => b.awb); if (!L.length) return tst('Centang booking yang sudah punya STT'); try { const r = await fn({ action: 'track', awbs: L.map((b) => b.awb) }); out(`<ul>${r.results.map((x) => `<li>${e(x.awb)}: ${x.ok ? `${x.events} riwayat${x.final ? ', final' : ''}${x.stts?.length > 1 ? ' · STT ' + e(x.stts.join(' → ')) : ''}` : e(x.why)}</li>`).join('')}</ul>`) } catch (err) { out(`<p class="err">${e(err.message)}</p>`) } }
  }
  // Cek Resi admin: cetak resi (label STT, PDF A6) untuk resi Lion Parcel, perintah Bos 2026-12-14 (dipindah dari Booking Masuk).
  const vCr = V.cr, iCr = I.cr
  V.cr = () => vCr() + (on() ? `<div class="c" style="margin-top:14px"><h3>🖨 Cetak banyak resi Lion sekaligus</h3><p class="mu">Tempel nomor STT Lion (pisahkan dengan baris baru, spasi, atau koma), atau isi otomatis dari periode tanggal kirim (mengikuti filter klien di pojok kanan atas). Semua resi jadi PDF per akun (B2B/B2C dipilih otomatis), maksimal 150 resi per PDF.</p><div class="tools" style="margin-bottom:6px"><select id="ln-pp"><option value="d">Hari ini</option><option value="y">Kemarin</option><option value="w">Minggu ini (Senin–hari ini)</option><option value="m">Bulan ini</option><option value="lm">Bulan lalu</option><option value="c">Pilih tanggal…</option></select><label class="mu">Dari <input type="date" id="ln-p1"></label><label class="mu">Sampai <input type="date" id="ln-p2"></label><button class="btn" id="ln-pf">Isi resi Lion periode ini</button></div><textarea id="ln-bl" rows="4" style="width:100%;max-width:560px" placeholder="19LP...&#10;19LP..."></textarea><div class="tools" style="margin-top:6px"><button class="btn s" id="ln-blb">🖨 Cetak semua (PDF)</button><span class="mu" id="ln-blc"></span></div><div id="ln-blm" style="margin-top:6px"></div></div>` : '')
  I.cr = () => {
    iCr()
    if (!on() || !$('#cx')) return
    const parse = () => [...new Set($('#ln-bl').value.toUpperCase().split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))]
    $('#ln-bl').oninput = () => { const n = parse().length; $('#ln-blc').textContent = n ? `${n} resi${n > 150 ? ` (dicetak bertahap, maksimal 150 resi per PDF)` : ''}` : '' }
    const ymd = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10)
    const setP = () => {
      const t = new Date(), v = $('#ln-pp').value, d0 = new Date(t), d1 = new Date(t)
      if (v === 'c') return
      if (v === 'y') { d0.setDate(t.getDate() - 1); d1.setDate(t.getDate() - 1) }
      if (v === 'w') d0.setDate(t.getDate() - ((t.getDay() + 6) % 7))
      if (v === 'm') d0.setDate(1)
      if (v === 'lm') { d0.setMonth(t.getMonth() - 1, 1); d1.setDate(0) }
      $('#ln-p1').value = ymd(d0); $('#ln-p2').value = ymd(d1)
    }
    $('#ln-pp').onchange = setP; setP()
    for (const id of ['ln-p1', 'ln-p2']) $('#' + id).onchange = () => ($('#ln-pp').value = 'c')
    $('#ln-pf').onclick = () => {
      const a = $('#ln-p1').value, z = $('#ln-p2').value; if (!a || !z) return tst('Isi tanggal dari dan sampai')
      const L = S.D.filter((d) => d.vendor === 'Lion Parcel' && d.ymd >= a && d.ymd <= z).map((d) => d.awb)
      $('#ln-bl').value = L.join('\n'); $('#ln-bl').oninput()
      if (!L.length) { const last = S.D.filter((d) => d.vendor === 'Lion Parcel').reduce((m, d) => (d.ymd > m ? d.ymd : m), ''); $('#ln-blm').innerHTML = `<p class="err">Belum ada resi Lion di dashboard untuk periode ini.${last ? ` Resi Lion terakhir yang masuk bertanggal ${e(last)}.` : ''} Resi baru masuk lewat impor Laporan Vendor (file Lion); setelah diimpor, isi otomatis per periode langsung bisa.</p>` } else $('#ln-blm').innerHTML = ''
    }
    $('#ln-blb').onclick = async () => {
      const L = parse(); if (!L.length) return tst('Tempel nomor STT Lion dulu')
      $('#ln-blb').disabled = true; $('#ln-blm').innerHTML = `<p class="mu">Menyiapkan ${L.length} resi di Lion Parcel…</p>`
      const tab = window.open('', '_blank')
      try {
        // Lion menerima maksimal 150 STT per cetak: dibagi per 150, hasilnya beberapa PDF.
        const P = [], G = []
        for (let i = 0; i < L.length; i += 150) {
          if (L.length > 150) $('#ln-blm').innerHTML = `<p class="mu">Menyiapkan resi ${i + 1}–${Math.min(i + 150, L.length)} dari ${L.length}…</p>`
          try { const r = await fn({ action: 'label', awbs: L.slice(i, i + 150) }); P.push(...(r.pdfs || [{ account: r.account, pdf_url: r.pdf_url, stts: L.slice(i, i + 150) }])); G.push(...(r.gagal || [])) } catch (err) { if (L.length <= 150) throw err; L.slice(i, i + 150).forEach((x) => G.push({ stt: x, why: err.message })) }
        }
        if (!P.length) throw new Error('Resi tidak bisa dicetak: ' + G.slice(0, 10).map((x) => x.stt + ' (' + x.why + ')').join(', '))
        const r = { gagal: G }
        logEv('download.lion_label', L.length + ' STT', { pdf: P.map((x) => ({ akun: x.account, jumlah: x.stts.length })), gagal: G.length })
        if (tab) tab.location.href = P[0].pdf_url; else window.open(P[0].pdf_url, '_blank', 'noopener')
        $('#ln-blm').innerHTML = `<p><b>${P.reduce((a, x) => a + x.stts.length, 0)}</b> resi siap dicetak.</p><ul>${P.map((x, i) => `<li><a href="${e(x.pdf_url)}" target="_blank" rel="noopener">PDF akun ${e(String(x.account).toUpperCase())} (${x.stts.length} resi)</a>${i === 0 ? ' · sudah dibuka di tab baru' : ' · klik untuk membuka'}</li>`).join('')}</ul>${(r.gagal || []).length ? `<p class="err">${r.gagal.length} resi gagal: ${r.gagal.map((x) => e(x.stt + ' (' + x.why + ')')).join(', ')}</p>` : ''}`
      } catch (err) { tab?.close(); $('#ln-blm').innerHTML = `<p class="err">${e(err.message)}</p>` } finally { $('#ln-blb').disabled = false }
    }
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
  V.ok = () => vOk() + (on() && !staff() && !M.demo?.() ? `<div class="c" style="margin-top:14px"><h3>🔒 Pembanding tarif API Lion Parcel</h3><p class="mu">Tarif akun B2C dari Lion (publish rate, forward rate, asuransi, total, estimasi SLA) per produk untuk tujuan + berat di atas. Asal = Data asal khusus API Lion. Tujuan bisa dikoreksi bila nama kota Lion berbeda. Hanya master.</p><div class="tools"><input id="ln-dst" placeholder="KECAMATAN, KOTA" style="min-width:280px"><span class="mu">Akun B2C</span><button class="btn" id="ln-fee">Cek tarif Lion</button></div><div id="ln-fr" style="margin-top:8px"></div></div>` : '')
  I.ok = () => {
    iOk()
    if (!on() || staff() || M.demo?.() || !$('#ln-fee')) return
    const fill = () => { if (!$('#ln-dst').dataset.edit) $('#ln-dst').value = [$('#af-dkc').value, $('#af-dk').value].map(AN).filter(Boolean).join(', ') }
    $('#ln-dst').oninput = () => ($('#ln-dst').dataset.edit = '1'); fill()
    for (const id of ['af-dk', 'af-dkc']) $('#' + id)?.addEventListener('change', fill)
    $('#ln-fee').onclick = async () => {
      fill()
      const kg = Number($('#af-kg').value) || 0, n = (id) => Number($('#' + id).value) || undefined
      if (!$('#ln-dst').value || !(kg > 0)) return ($('#ln-fr').innerHTML = '<p class="err">Isi kota, kecamatan tujuan, dan berat</p>')
      $('#ln-fr').innerHTML = '<p class="mu">Menghubungi Lion Parcel…</p>'
      try {
        const r = await fn({ action: 'tariff', account: 'b2c', destination: $('#ln-dst').value, weight: kg, length: n('af-p'), width: n('af-l'), height: n('af-t'), price: n('af-nv') })
        $('#ln-fr').innerHTML = `<p class="mu">${e(r.origin || '')} → ${e(r.destination || '')}${r.forward_area ? ' · area forward' : ''}</p><div class="tw"><table><tr><th>Produk</th><th>Berat kena biaya</th><th>Publish rate</th><th>Forward</th><th>Asuransi</th><th>Total</th><th>Estimasi SLA</th><th>Status</th></tr>${r.result.map((x) => `<tr><td><b>${e(x.product)}</b></td><td>${x.chargeable_weight ?? '–'}</td><td>${rp(x.publish_rate || 0)}</td><td>${rp(x.forward_rate || 0)}</td><td>${rp(x.insurance_rate || 0)}</td><td><b>${rp(x.total_tariff || 0)}</b></td><td>${e(x.estimasi_sla || '')}</td><td>${x.is_embargo ? '<span class="b er">Embargo</span>' : e(x.status || '')}</td></tr>`).join('')}</table></div>`
      } catch (err) { $('#ln-fr').innerHTML = `<p class="err">${e(err.message)}</p>` }
    }
  }
}
