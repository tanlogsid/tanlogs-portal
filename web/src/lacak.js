// Halaman lacak publik bermerek (perintah Bos 2026-12-15): /lacak.html?r=<resi>
// Untuk dibagikan klien ke pembelinya. Tanpa login; data minimal dari fungsi lacak_publik (SQL 0036):
// tanpa harga, alamat, telepon, atau foto POD; nama penerima disamarkan.
import './style.css'
import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '')
const sb = createClient(SUPABASE_URL, String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim(), { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
const $ = (s) => document.querySelector(s)
const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const ST = ['Pickup', 'Di gudang asal', 'Dalam perjalanan', 'Di hub tujuan', 'Kurir mengantar', 'Diterima']
const tg = (d, jam) => (d ? new Date(d).toLocaleString('id-ID', jam ? { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' } : { dateStyle: 'medium', timeZone: 'Asia/Jakarta' }) : '–')
const logoOk = (u) => /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(u || ''))

const form = (v = '', msg = '') => `<div class="c"><h3 style="margin-top:0">Lacak paket</h3><form id="f" class="tools"><input id="r" placeholder="Nomor resi" value="${e(v)}" style="flex:1;min-width:200px" required><button class="btn">Lacak</button></form>${msg ? `<p style="color:var(--er)">${e(msg)}</p>` : ''}</div>`
const foot = '<p style="text-align:center;color:var(--mu);font-size:12px;margin-top:18px">Pengiriman dikelola oleh <b style="color:var(--pr)">TANLOGSID</b></p>'

async function show(resi) {
  $('#lk').innerHTML = form(resi) + '<p class="mu" style="text-align:center">Mencari…</p>'
  const { data, error } = await sb.rpc('lacak_publik', { p_awb: resi })
  if (error || !data) { $('#lk').innerHTML = form(resi, error ? 'Layanan lacak sedang tidak tersedia, coba lagi nanti.' : 'Resi tidak ditemukan. Periksa kembali nomor resinya.') + foot; return bind() }
  const d = data, st = Number(d.status)
  const first = {}; (d.riwayat || []).forEach((x) => { if (x.status != null && !(x.status in first)) first[x.status] = x })
  document.title = `Lacak ${d.resi}${d.klien ? ' · ' + d.klien : ''}`
  $('#lk').innerHTML = `<div class="c" style="display:flex;align-items:center;gap:14px">${logoOk(d.logo) ? `<img src="${d.logo}" alt="" style="max-height:56px;max-width:140px;object-fit:contain">` : ''}<div><div style="font-weight:800;font-size:18px">${e(d.klien || '')}</div><small class="mu">Lacak paket Anda</small></div></div>
  <div class="c" style="margin-top:12px"><small class="mu">Nomor resi</small><div style="font-size:20px;font-weight:800">${e(d.resi)}</div>
  <p style="margin:8px 0 0">Status: <span class="b ${st === 5 ? 'ok' : 'wa'}">${e(ST[st] || '–')}</span>${st === 5 && d.diterima ? ` · diterima ${e(tg(d.diterima, true))}` : ''}</p>
  <p style="margin:6px 0 0;color:var(--mu)">${e(d.kurir || '')}${d.layanan ? ' · ' + e(d.layanan) : ''} · tujuan <b>${e(d.tujuan || '–')}</b> · dikirim ${e(tg(d.tgl_kirim))}${d.sla ? ` · estimasi ${d.sla} hari` : ''}${d.penerima ? `<br>Penerima: ${e(d.penerima)}` : ''}</p></div>
  <div class="c" style="margin-top:12px"><h3 style="margin-top:0">Perjalanan paket</h3><ul class="tl" id="tl">${ST.map((s, i) => `<li class="${i <= st ? 'd' : ''}"><b>${s}</b><small>${first[i] ? e(tg(first[i].at, true)) + (first[i].lokasi ? ' · ' + e(first[i].lokasi) : '') : i <= st ? 'Selesai' : 'Menunggu'}</small></li>`).join('')}</ul></div>
  ${form('')}${foot}`
  bind()
}
function bind() { const f = $('#f'); if (f) f.onsubmit = (ev) => { ev.preventDefault(); const v = $('#r').value.trim(); if (!v) return; history.replaceState(null, '', '?r=' + encodeURIComponent(v)); show(v) } }

const r0 = new URLSearchParams(location.search).get('r')
if (r0) show(r0.trim()); else { $('#lk').innerHTML = form() + foot; bind() }
