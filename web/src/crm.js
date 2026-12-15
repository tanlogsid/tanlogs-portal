// TANLOGSID CRM prospek B2B (perintah Bos 2026-12-14).
// Satu sumber data: Supabase portal. Login sama dengan Dashboard Master; khusus akun admin (dijaga RLS is_master).
// n8n di VPS membaca/menulis lewat fungsi crm_api_* dengan kunci CRM (tab "Kunci n8n").
if (location.hostname === 'tanlogs-portal.pages.dev') location.replace('https://tanlogsid.pages.dev' + location.pathname + location.search + location.hash)
import './style.css'
import { createClient } from '@supabase/supabase-js'
import writeExcelFile from 'write-excel-file/browser'
import { readSheet } from 'read-excel-file/universal-single-thread'

const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '')
const ANON = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()
// Kunci sesi sama dengan Dashboard Master: sudah masuk di admin berarti langsung masuk di sini.
const sb = createClient(SUPABASE_URL, ANON, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'tanlogs-admin-auth' },
})

// ---------- util -------------------------------------------------------------
const $ = (s) => document.querySelector(s)
const show = (el, on) => el.classList.toggle('hidden', !on)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const today = () => ymd(new Date())
const ymEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(new Date(y, m, 0).getDate())}` }
const tglId = (s) => (s ? new Date(s).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-')
const jamId = (s) => (s ? new Date(s).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-')
const umur = (p) => Math.floor((Date.now() - new Date(p.created_at)) / 864e5)
const logEv = (action, target, detail) => sb.rpc('log_event', { p_action: action, p_target: target ?? null, p_detail: detail ?? null }).then(() => {}, () => {})
let toastT
const tst = (msg) => { let t = $('#tst'); if (!t) { t = document.createElement('div'); t.id = 'tst'; t.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#1f1a1c;color:#fff;padding:10px 16px;border-radius:10px;z-index:60;font-size:13px'; document.body.append(t) } t.textContent = msg; show(t, true); clearTimeout(toastT); toastT = setTimeout(() => show(t, false), 3500) }
const table = (head, rows, opt = {}) => `<div class="tw"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map((r, i) => `<tr${opt.ids ? ` data-p="${opt.ids[i]}" style="cursor:pointer"` : ''}>${r.map((v) => `<td>${v}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${head.length}" class="muted">${opt.empty || 'Belum ada data.'}</td></tr>`}</tbody></table></div>`
const kpi = (label, val, color) => `<div class="c kpi"><small>${label}</small><div style="font-size:22px${color ? ';color:var(--' + color + ')' : ''}">${val}</div></div>`

// Tahap pipeline dan daftar pilihan diambil dari database (bisa ditambah di tab "Tahap & Pilihan").
const DEF_STAGES = [['baru', 'Baru', 'aktif', 'in'], ['dihubungi', 'Dihubungi', 'aktif', 'in'], ['follow_up', 'Follow up', 'aktif', 'wa'], ['negosiasi', 'Negosiasi', 'aktif', 'wa'], ['won', 'Won', 'won', 'ok'], ['lost', 'Lost', 'lost', 'er']]
  .map(([key, label, tipe, warna], i) => ({ key, label, tipe, warna, urutan: i * 10, canvass: false }))
const SYS_STAGES = ['baru', 'dihubungi', 'won', 'lost']
let STAGES = DEF_STAGES
let ST = {}
const setStages = (list) => { STAGES = [...list].sort((a, b) => a.urutan - b.urutan || a.label.localeCompare(b.label)); ST = Object.fromEntries(STAGES.map((x) => [x.key, { l: x.label, c: x.warna, t: x.tipe }])) }
setStages(DEF_STAGES)
const tipeOf = (s) => ST[s]?.t || (s === 'won' ? 'won' : s === 'lost' ? 'lost' : 'aktif')
const badge = (s) => `<span class="b ${ST[s]?.c || 'in'}">${esc(ST[s]?.l || s)}</span>`
const WARNA = [['in', 'Merah muda'], ['wa', 'Kuning'], ['ok', 'Hijau'], ['er', 'Merah']]
const OPT_KIND = [['sumber', 'Sumber prospek'], ['industri', 'Industri'], ['aktivitas', 'Jenis aktivitas']]
const TIPE_L = { wa: 'WhatsApp', telepon: 'Telepon', email: 'Email', kunjungan: 'Kunjungan', meeting: 'Meeting', catatan: 'Catatan', status: 'Status' }
const opts = (kind) => S.O.filter((o) => o.kind === kind).map((o) => o.value)
const aktTypes = () => { const a = opts('aktivitas'); return a.length ? a : ['WhatsApp', 'Telepon', 'Email', 'Kunjungan', 'Meeting', 'Catatan'] }
const slug = (t) => String(t).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'tahap'
const BATAS_UMUR = 60 // hari; aturan CRM Bos: prospek aktif lebih dari 60 hari ditandai
const waLink = (n) => { let d = String(n || '').replace(/\D/g, ''); if (!d) return ''; if (d.startsWith('0')) d = '62' + d.slice(1); else if (d.startsWith('8')) d = '62' + d; return 'https://wa.me/' + d }

// ---------- state ------------------------------------------------------------
const thisYm = today().slice(0, 7)
const S = { me: null, tab: 'pl', from: `${thisYm.slice(0, 4)}-01`, to: thisYm, q: '', st: '', P: null, A: [], O: [], admins: [], keys: [], err: '', newKey: '', noStages: false }
const TABS = [['pl', 'Pipeline'], ['fu', 'Follow up'], ['ex', `Lewat ${BATAS_UMUR} hari`], ['ar', 'Arsip Won/Lost'], ['ak', 'Aktivitas'], ['tp', 'Tahap & Pilihan'], ['n8', 'Kunci n8n']]

async function load() {
  S.P = null; S.err = ''; render()
  const [p, a, ad, k] = await Promise.all([
    sb.from('crm_prospects').select('*').order('created_at', { ascending: false }).limit(5000),
    sb.from('crm_activities').select('*, crm_prospects(company)').order('tgl', { ascending: false }).limit(300),
    sb.from('profiles').select('id, display_name, email').eq('role', 'master').eq('active', true).order('created_at'),
    sb.from('crm_api_keys').select('id, label, created_at, last_used_at, revoked_at').order('created_at', { ascending: false }),
  ])
  const [sg, op] = await Promise.all([sb.from('crm_stages').select('*'), sb.from('crm_options').select('*').order('urutan').order('value')])
  S.noStages = !!sg.error
  setStages(sg.error || !(sg.data || []).length ? DEF_STAGES : sg.data)
  S.O = op.error ? [] : op.data || []
  const e = [p, a, ad, k].find((r) => r.error)?.error
  if (e) { S.err = /crm_|does not exist|schema cache/i.test(e.message) ? 'Tabel CRM belum ada. Jalankan SQL 0030_crm.sql di Supabase dulu.' : e.message; S.P = []; return render() }
  S.P = p.data || []; S.A = a.data || []; S.admins = ad.data || []; S.keys = k.data || []
  render()
}
const admName = (id) => { const a = S.admins.find((x) => x.id === id); return a ? a.display_name || a.email : '' }

// ---------- tampilan -----------------------------------------------------------
const inPeriod = (p) => { const d = p.created_at.slice(0, 10); return d >= `${S.from}-01` && d <= ymEnd(S.to) }
const match = (p) => {
  if (S.st && p.status !== S.st) return false
  if (!S.q) return true
  const q = S.q.toLowerCase()
  return [p.company, p.pic, p.email, p.wa, p.kota, p.industri, p.sumber, p.catatan].some((v) => String(v || '').toLowerCase().includes(q))
}
const aktif = () => S.P.filter((p) => !p.archived_at)

function render() {
  $('#nav').innerHTML = TABS.map(([k, t]) => `<button data-t="${k}" class="${S.tab === k ? 'on' : ''}">${t}</button>`).join('')
  if (!S.P) return ($('#m').innerHTML = '<p class="muted">Memuat data...</p>')
  if (S.err) return ($('#m').innerHTML = `<div class="note" style="background:var(--erb);color:var(--er)">${esc(S.err)}</div>`)
  $('#m').innerHTML = V[S.tab]()
}

const tools = (x = '') => `<div class="tools" style="align-items:center">
  <input id="q" placeholder="Cari perusahaan, PIC, kota..." value="${esc(S.q)}" style="flex:1;min-width:180px">
  <select id="st"><option value="">Semua tahap</option>${STAGES.map((x) => `<option value="${x.key}"${S.st === x.key ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>${x}</div>`
// Tombol Tambah di setiap tab (perintah Bos 2026-12-14).
const ADD = { pros: '+ Prospek baru', fu: '+ Jadwal follow up', akt: '+ Aktivitas', stg: '+ Tahap baru' }
const addBar = (...ks) => ks.map((k, i) => `<button class="btn${i ? ' s' : ''}" data-add="${k}">${ADD[k]}</button>`).join('')
const per = () => `<span class="muted">Dibuat</span><input type="month" id="p1" value="${S.from}"><span class="muted">s.d.</span><input type="month" id="p2" value="${S.to}"><button class="btn s" id="pg">Tampilkan</button>`

function rowsOf(list) {
  return table(['Perusahaan', 'PIC', 'Kontak', 'Kota', 'Status', 'Follow up', 'Email', 'Umur', 'Sales'], list.map((p) => {
    const fu = p.next_followup ? `<span class="b ${p.next_followup < today() ? 'er' : p.next_followup === today() ? 'wa' : 'in'}">${tglId(p.next_followup)}</span>` : '-'
    const u = umur(p)
    return [`<b>${esc(p.company)}</b>${p.industri ? `<br><small class="muted">${esc(p.industri)}</small>` : ''}`, esc(p.pic || '-'),
      [p.wa ? `<a href="${waLink(p.wa)}" target="_blank" rel="noopener">${esc(p.wa)}</a>` : '', p.email ? `<small>${esc(p.email)}</small>` : ''].filter(Boolean).join('<br>') || '-',
      esc(p.kota || '-'), badge(p.status), fu,
      p.unsubscribed ? '<span class="b er">Unsubscribe</span>' : `${p.email_count}/3`,
      p.archived_at ? '-' : `<span${u > BATAS_UMUR ? ' style="color:var(--er);font-weight:700"' : ''}>${u} hr</span>`, esc(admName(p.assigned_to) || '-')]
  }), { ids: list.map((p) => p.id), empty: 'Tidak ada prospek.' })
}

const V = {
  pl() {
    const all = aktif(), list = all.filter((p) => inPeriod(p) && match(p))
    const cnt = (s) => all.filter((p) => p.status === s).length
    const due = all.filter((p) => p.next_followup && p.next_followup <= today()).length
    const won = S.P.filter((p) => tipeOf(p.status) === 'won' && p.closed_at && p.closed_at.slice(0, 7) >= S.from && p.closed_at.slice(0, 7) <= S.to).length
    const lost = S.P.filter((p) => tipeOf(p.status) === 'lost' && p.closed_at && p.closed_at.slice(0, 7) >= S.from && p.closed_at.slice(0, 7) <= S.to).length
    return `<div class="g k4">${kpi('Prospek aktif', all.length)}${kpi('Follow up hari ini / telat', due, due ? 'er' : '')}${kpi('Won di periode', won, 'ok')}${kpi('Rasio menang', won + lost ? Math.round((won / (won + lost)) * 100) + '%' : '-')}</div>
      <div class="c" style="margin-top:14px"><div style="display:flex;gap:6px;flex-wrap:wrap">${STAGES.filter((x) => x.tipe === 'aktif').map((x) => `<span class="b ${x.warna}" style="cursor:pointer${S.st === x.key ? ';outline:2px solid currentColor' : ''}" data-fs="${x.key}">${esc(x.label)}: ${cnt(x.key)}</span>`).join('')}<button class="btn s" data-add="stg" style="padding:2px 10px">+ Tahap</button></div></div>
      <div class="c" style="margin-top:14px">${tools(per())}
      <div class="tools">${addBar('pros', 'fu', 'akt')}<label class="btn s" style="cursor:pointer">Import Excel<input type="file" id="imp" accept=".xlsx" hidden></label><button class="btn s" data-x="pl">Download Excel</button><span class="muted" style="align-self:center">${list.length} prospek</span></div>
      ${rowsOf(list)}
      <p class="muted" style="font-size:12px">Klik baris untuk melihat detail, mengubah status, dan mencatat kontak. Prospek yang jadi Won atau Lost otomatis pindah ke tab Arsip. Umur merah = lebih dari ${BATAS_UMUR} hari.</p></div>`
  },
  fu() {
    const list = aktif().filter((p) => p.next_followup && match(p)).sort((a, b) => a.next_followup.localeCompare(b.next_followup))
    const none = aktif().filter((p) => !p.next_followup && match(p))
    return `<div class="c">${tools()}<div class="tools">${addBar('fu', 'pros')}</div><h3>Jadwal follow up</h3>${rowsOf(list)}</div>
      <div class="c" style="margin-top:14px"><h3>Belum ada jadwal follow up (${none.length})</h3>${rowsOf(none)}</div>`
  },
  ex() {
    const list = aktif().filter((p) => umur(p) > BATAS_UMUR && match(p))
    return `<div class="c">${tools()}<h3>Prospek aktif lebih dari ${BATAS_UMUR} hari (${list.length})</h3>
      <p class="muted" style="margin-top:0">Sesuai aturan CRM: prospek yang sudah lewat ${BATAS_UMUR} hari tidak dikirimi email canvassing lagi oleh n8n. Putuskan: lanjut (ubah status/follow up) atau tandai Lost supaya masuk arsip.</p>
      <div class="tools">${addBar('fu', 'akt')}<button class="btn s" id="lostall"${list.length ? '' : ' disabled'}>Tandai semua di daftar ini Lost</button></div>${rowsOf(list)}</div>`
  },
  ar() {
    const list = S.P.filter((p) => p.archived_at && p.closed_at.slice(0, 7) >= S.from && p.closed_at.slice(0, 7) <= S.to && match(p))
    return `<div class="c">${tools(per().replace('Dibuat', 'Ditutup'))}
      <div class="tools">${addBar('pros')}<button class="btn s" data-x="ar">Download Excel</button><span class="muted" style="align-self:center">${list.length} prospek</span></div>
      ${table(['Perusahaan', 'PIC', 'Kota', 'Status', 'Ditutup', 'Alasan lost', 'Kode klien'], list.map((p) => [`<b>${esc(p.company)}</b>`, esc(p.pic || '-'), esc(p.kota || '-'), badge(p.status), tglId(p.closed_at), esc(p.alasan_lost || '-'), esc(p.client_id || '-')]), { ids: list.map((p) => p.id), empty: 'Belum ada arsip di periode ini.' })}
      <p class="muted" style="font-size:12px">Prospek di arsip bisa dibuka lagi dengan mengubah statusnya kembali ke status aktif.</p></div>`
  },
  ak() {
    return `<div class="c"><div class="tools">${addBar('akt', 'fu')}</div><h3>300 aktivitas terakhir</h3>${table(['Waktu', 'Perusahaan', 'Jenis', 'Isi', 'Oleh'], S.A.map((a) => [jamId(a.tgl), esc(a.crm_prospects?.company || '-'), esc(TIPE_L[a.tipe] || a.tipe), esc(a.isi || ''), a.sumber === 'n8n' ? '<span class="b in">n8n</span>' : esc(admName(a.created_by) || '-')]), { ids: S.A.map((a) => a.prospect_id) })}</div>`
  },
  tp() {
    const used = (k) => S.P.filter((p) => p.status === k).length
    const sel = (id, list, v, dis) => `<select data-sf="${id}"${dis ? ' disabled' : ''}>${list.map(([k, l]) => `<option value="${k}"${v === k ? ' selected' : ''}>${l}</option>`).join('')}</select>`
    const warn = S.noStages ? '<div class="note" style="background:var(--erb);color:var(--er)">Tabel tahap belum ada. Jalankan SQL 0031_crm_tambah.sql di Supabase dulu supaya tahap dan pilihan bisa ditambah.</div>' : ''
    return `${warn}<div class="c"><div class="tools"><h3 style="margin:0;flex:1">Tahap pipeline</h3>${addBar('stg')}</div>
      ${table(['Urutan', 'Nama tahap', 'Tipe', 'Warna', 'Ikut canvassing n8n', 'Prospek', ''], STAGES.map((x) => {
        const sys = SYS_STAGES.includes(x.key)
        return [`<input data-sf="urutan:${x.key}" type="number" value="${x.urutan}" style="width:70px">`, `<input data-sf="label:${x.key}" value="${esc(x.label)}" style="min-width:140px">`,
          sel(`tipe:${x.key}`, [['aktif', 'Aktif'], ['won', 'Won (menang)'], ['lost', 'Lost (kalah)']], x.tipe, sys), sel(`warna:${x.key}`, WARNA, x.warna),
          x.tipe === 'aktif' ? `<input type="checkbox" data-sf="canvass:${x.key}"${x.canvass ? ' checked' : ''}>` : '-', used(x.key),
          sys ? '<small class="muted">tahap sistem</small>' : `<button class="btn s" data-dstg="${x.key}" style="padding:3px 10px"${used(x.key) ? ' disabled title="Masih dipakai prospek"' : ''}>Hapus</button>`]
      }))}
      <p class="muted" style="font-size:12px">Perubahan langsung tersimpan. Tahap bertipe Won atau Lost otomatis masuk Arsip. Tahap Baru, Dihubungi, Won, dan Lost dipakai sistem dan n8n, jadi tidak bisa dihapus (namanya tetap bisa diganti). Tahap yang masih dipakai prospek tidak bisa dihapus.</p></div>
      <div class="g k2" style="margin-top:14px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">${OPT_KIND.map(([k, l]) => `<div class="c"><h3>${l}</h3>
        <div class="tools"><input id="op-${k}" placeholder="Tambah ${l.toLowerCase()}" style="flex:1"><button class="btn s" data-aop="${k}">+ Tambah</button></div>
        ${S.O.filter((o) => o.kind === k).map((o) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--bd)"><span>${esc(o.value)}</span><button class="x" data-dop="${o.id}" title="Hapus" style="float:none;font-size:18px">×</button></div>`).join('') || '<p class="muted">Belum ada.</p>'}</div>`).join('')}</div>`
  },
  n8() {
    const fn = (n, args, ket) => `<tr><td><code>POST ${esc(SUPABASE_URL)}/rest/v1/rpc/${n}</code><br><small class="muted">${ket}</small></td><td><code style="white-space:pre-wrap">${esc(args)}</code></td></tr>`
    return `<div class="c"><h3>Kunci untuk n8n</h3>
      <p class="muted" style="margin-top:0">n8n membaca dan menulis CRM lewat kunci ini. Kunci hanya bisa membuka fungsi CRM, tidak bisa membaca data kiriman, invoice, atau klien. Teks kunci hanya muncul sekali saat dibuat; simpan di Credentials n8n.</p>
      ${S.newKey ? `<div class="note" style="background:var(--okb);color:var(--ok)"><b>Kunci baru (salin sekarang, tidak akan ditampilkan lagi):</b><br><code style="word-break:break-all;user-select:all">${esc(S.newKey)}</code><br><button class="btn s" id="cpk" style="margin-top:6px">Salin</button></div>` : ''}
      <div class="tools"><input id="kl" placeholder="Nama kunci, mis. n8n VPS" value="n8n VPS"><button class="btn" id="mkk">Buat kunci baru</button></div>
      ${table(['Nama', 'Dibuat', 'Terakhir dipakai', 'Status', ''], S.keys.map((k) => [esc(k.label), tglId(k.created_at), jamId(k.last_used_at), k.revoked_at ? '<span class="b er">Dicabut</span>' : '<span class="b ok">Aktif</span>', k.revoked_at ? '' : `<button class="btn s" data-rv="${k.id}" style="padding:3px 10px">Cabut</button>`]), { empty: 'Belum ada kunci.' })}</div>
      <div class="c" style="margin-top:14px"><h3>Cara memanggil dari n8n (node HTTP Request)</h3>
      <p class="muted" style="margin-top:0">Header untuk semua panggilan: <code>apikey: ${esc(ANON.slice(0, 12))}…</code> (anon key yang sama dengan portal) dan <code>Content-Type: application/json</code>. Body JSON selalu berisi <code>p_key</code> = kunci di atas.</p>
      <div class="tw"><table><thead><tr><th>Alamat</th><th>Body JSON</th></tr></thead><tbody>
      ${fn('crm_api_upsert_prospect', '{"p_key":"…","p":{"company":"PT Contoh","pic":"Budi","email":"budi@contoh.co.id","wa":"0812…","kota":"Bogor","sumber":"canvassing"}}', 'Tambah prospek baru, atau perbarui yang sudah ada (dicocokkan lewat external_id lalu email). Kolom yang tidak dikirim tidak diubah.')}
      ${fn('crm_api_canvass_queue', '{"p_key":"…","p_jeda_hari":3,"p_limit":50}', 'Daftar prospek yang boleh dikirimi email canvassing berikutnya: aktif, belum unsubscribe, email kurang dari 3, umur ≤ 60 hari, email terakhir lewat p_jeda_hari.')}
      ${fn('crm_api_log_activity', '{"p_key":"…","p_tipe":"email","p_isi":"Email canvassing ke-1","p_email":"budi@contoh.co.id","p_canvass":true}', 'Catat aktivitas. p_canvass true menaikkan hitungan email (status Baru otomatis jadi Dihubungi). p_tipe: email, wa, telepon, kunjungan, meeting, catatan.')}
      ${fn('crm_api_unsubscribe', '{"p_key":"…","p_email":"budi@contoh.co.id"}', 'Dipanggil dari tautan unsubscribe di email; prospek tidak masuk antrian lagi.')}
      ${fn('crm_api_stages', '{"p_key":"…"}', 'Daftar tahap pipeline (kode, nama, tipe). Kode tahap dipakai di kolom status saat menambah/memperbarui prospek.')}
      ${fn('crm_api_list', '{"p_key":"…","p_since":"2026-12-01T00:00:00Z","p_archived":true}', 'Baca prospek yang berubah sejak waktu tertentu. p_archived true = hanya Won/Lost (mis. untuk disalin ke Google Sheets).')}
      </tbody></table></div></div>`
  },
}

// ---------- detail prospek (laci kanan) ---------------------------------------------
const field = (id, label, val, type = 'text') => `<label class="muted" style="font-size:12px">${label}</label><input id="${id}" type="${type}" value="${esc(val ?? '')}" style="width:100%;margin-bottom:8px">`
async function openP(id) {
  const p = id ? S.P.find((x) => x.id === +id) : { status: 'baru', created_at: new Date().toISOString(), email_count: 0 }
  if (!p) return
  const dr = $('#dr')
  dr.innerHTML = `<button class="x">×</button><h3>${p.id ? esc(p.company) : 'Prospek baru'}</h3>
    ${p.id ? `<p class="muted" style="margin-top:0;font-size:12px">Dibuat ${tglId(p.created_at)} · umur ${umur(p)} hari · email canvassing ${p.email_count}/3${p.unsubscribed ? ' · <b style="color:var(--er)">unsubscribe</b>' : ''}${p.external_id ? ' · id lama ' + esc(p.external_id) : ''}</p>
      <div class="tools">${p.wa ? `<a class="btn s" href="${waLink(p.wa)}" target="_blank" rel="noopener">Chat WA</a>` : ''}${p.email ? `<a class="btn s" href="mailto:${esc(p.email)}">Kirim email</a>` : ''}</div>` : ''}
    ${field('f-co', 'Perusahaan *', p.company)}${field('f-pic', 'PIC', p.pic)}${field('f-jb', 'Jabatan', p.jabatan)}
    ${field('f-em', 'Email', p.email, 'email')}${field('f-wa', 'WhatsApp', p.wa)}${field('f-kt', 'Kota', p.kota)}
    ${field('f-in', 'Industri', p.industri).replace('<input ', '<input list="dl-in" ')}<datalist id="dl-in">${opts('industri').map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
    ${field('f-sb', 'Sumber', p.sumber).replace('<input ', '<input list="dl-sb" ')}<datalist id="dl-sb">${opts('sumber').map((x) => `<option value="${esc(x)}">`).join('')}</datalist>${field('f-pr', 'Potensi resi per bulan', p.potensi_resi, 'number')}
    <label class="muted" style="font-size:12px">Status</label><select id="f-st" style="width:100%;margin-bottom:8px">${STAGES.map((x) => `<option value="${x.key}"${p.status === x.key ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>
    <div id="f-lw" class="${tipeOf(p.status) === 'lost' ? '' : 'hidden'}">${field('f-al', 'Alasan lost', p.alasan_lost)}</div>
    ${field('f-fu', 'Follow up berikutnya', p.next_followup, 'date')}
    <label class="muted" style="font-size:12px">Sales</label><select id="f-as" style="width:100%;margin-bottom:8px"><option value="">-</option>${S.admins.map((a) => `<option value="${a.id}"${p.assigned_to === a.id ? ' selected' : ''}>${esc(a.display_name || a.email)}</option>`).join('')}</select>
    ${field('f-cl', 'Kode klien (isi saat sudah jadi klien, mis. KT100120)', p.client_id)}
    <label class="muted" style="font-size:12px">Catatan</label><textarea id="f-ct" rows="3" style="width:100%;margin-bottom:8px">${esc(p.catatan || '')}</textarea>
    <label style="font-size:13px;display:block;margin-bottom:10px"><input type="checkbox" id="f-un"${p.unsubscribed ? ' checked' : ''}> Jangan kirim email canvassing (unsubscribe)</label>
    <button class="btn" id="f-sv" data-id="${p.id || ''}">Simpan</button>${p.id ? ` <button class="btn s" id="f-del" data-id="${p.id}">Hapus</button>` : ''}<p class="err" id="f-err"></p>
    ${p.id ? `<hr style="border:0;border-top:1px solid var(--bd);margin:16px 0"><h3>Catat kontak</h3>
      <div class="tools"><select id="a-t">${aktTypes().map((x) => `<option>${esc(x)}</option>`).join('')}</select><input id="a-i" placeholder="Hasil / isi pembicaraan" style="flex:1"><button class="btn s" id="a-go" data-id="${p.id}">Catat</button></div>
      <div id="a-list" class="muted">Memuat riwayat...</div>` : ''}`
  dr.classList.add('o')
  if (!p.id) return
  const { data } = await sb.from('crm_activities').select('*').eq('prospect_id', p.id).order('tgl', { ascending: false }).limit(200)
  const el = $('#a-list'); if (!el) return
  el.innerHTML = (data || []).length ? (data || []).map((a) => `<div style="padding:8px 0;border-bottom:1px solid var(--bd);font-size:13px"><b>${esc(TIPE_L[a.tipe] || a.tipe)}</b> <span class="muted">· ${jamId(a.tgl)} · ${a.sumber === 'n8n' ? 'n8n' : esc(admName(a.created_by) || '-')}</span><br>${esc(a.isi || '')}</div>`).join('') : 'Belum ada riwayat kontak.'
}

// Laci "Tambah": tahap baru, jadwal follow up, aktivitas.
const pOpts = (list) => `<option value="">Pilih prospek...</option>${list.map((p) => `<option value="${p.id}">${esc(p.company)}${p.pic ? ' · ' + esc(p.pic) : ''}</option>`).join('')}`
function openAdd(k) {
  if (k === 'pros') return openP(null)
  const dr = $('#dr'), now = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16)
  let h = ''
  if (k === 'stg') {
    if (S.noStages) return tst('Jalankan SQL 0031_crm_tambah.sql dulu supaya tahap bisa ditambah.')
    h = `<h3>Tahap pipeline baru</h3>${field('n-lb', 'Nama tahap *', '')}
      <label class="muted" style="font-size:12px">Tipe</label><select id="n-tp" style="width:100%;margin-bottom:8px"><option value="aktif">Aktif (masih berjalan)</option><option value="won">Won (jadi klien, masuk arsip)</option><option value="lost">Lost (gagal, masuk arsip)</option></select>
      <label class="muted" style="font-size:12px">Warna</label><select id="n-wr" style="width:100%;margin-bottom:8px">${WARNA.map(([w, l]) => `<option value="${w}">${l}</option>`).join('')}</select>
      <label class="muted" style="font-size:12px">Letak setelah tahap</label><select id="n-af" style="width:100%;margin-bottom:8px">${STAGES.map((x) => `<option value="${x.urutan}"${x.key === 'negosiasi' ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>
      <label style="font-size:13px;display:block;margin-bottom:10px"><input type="checkbox" id="n-cv"> Ikut email canvassing n8n</label>
      <button class="btn" id="n-go" data-k="stg">Simpan tahap</button>`
  } else if (k === 'fu') {
    h = `<h3>Jadwal follow up</h3><label class="muted" style="font-size:12px">Prospek *</label><select id="n-p" style="width:100%;margin-bottom:8px">${pOpts(aktif())}</select>
      ${field('n-d', 'Tanggal follow up *', today(), 'date')}${field('n-i', 'Rencana / catatan', '')}
      <button class="btn" id="n-go" data-k="fu">Simpan jadwal</button>`
  } else if (k === 'akt') {
    h = `<h3>Catat aktivitas</h3><label class="muted" style="font-size:12px">Prospek *</label><select id="n-p" style="width:100%;margin-bottom:8px">${pOpts(S.P)}</select>
      <label class="muted" style="font-size:12px">Jenis</label><select id="n-t" style="width:100%;margin-bottom:8px">${aktTypes().map((x) => `<option>${esc(x)}</option>`).join('')}</select>
      ${field('n-w', 'Waktu', now, 'datetime-local')}${field('n-i', 'Hasil / isi pembicaraan *', '')}
      ${field('n-d', 'Follow up berikutnya (opsional)', '', 'date')}
      <button class="btn" id="n-go" data-k="akt">Simpan aktivitas</button>`
  }
  dr.innerHTML = `<button class="x">×</button>${h}<p class="err" id="n-err"></p>`
  dr.classList.add('o')
}
async function saveAdd(k, btn) {
  const err = (m) => ($('#n-err').textContent = m)
  btn.disabled = true
  try {
    if (k === 'stg') {
      const label = v('#n-lb'); if (!label) return err('Isi nama tahap.')
      let key = slug(label), n = 2; while (ST[key]) key = slug(label) + '_' + n++
      const { error } = await sb.from('crm_stages').insert({ key, label, tipe: $('#n-tp').value, warna: $('#n-wr').value, urutan: +$('#n-af').value + 5, canvass: $('#n-cv').checked && $('#n-tp').value === 'aktif' })
      if (error) return err('Gagal menyimpan: ' + error.message)
    } else {
      const pid = +$('#n-p').value; if (!pid) return err('Pilih prospek.')
      if (k === 'fu') {
        const d = v('#n-d'); if (!d) return err('Isi tanggal.')
        const { error } = await sb.from('crm_prospects').update({ next_followup: d }).eq('id', pid)
        if (error) return err('Gagal menyimpan: ' + error.message)
        await sb.from('crm_activities').insert({ prospect_id: pid, tipe: 'Catatan', isi: `Jadwal follow up ${tglId(d)}${v('#n-i') ? ': ' + v('#n-i') : ''}` })
      } else {
        const isi = v('#n-i'); if (!isi) return err('Isi hasil aktivitasnya.')
        const w = v('#n-w'), row = { prospect_id: pid, tipe: $('#n-t').value, isi }
        if (w) row.tgl = new Date(w).toISOString()
        const { error } = await sb.from('crm_activities').insert(row)
        if (error) return err('Gagal menyimpan: ' + error.message)
        const p = S.P.find((x) => x.id === pid), up = {}
        if (p?.status === 'baru') up.status = 'dihubungi'
        if (v('#n-d')) up.next_followup = v('#n-d')
        if (Object.keys(up).length) await sb.from('crm_prospects').update(up).eq('id', pid)
      }
    }
    tst('Tersimpan'); $('#dr').classList.remove('o'); load()
  } finally { btn.disabled = false }
}

const v = (id) => { const x = $(id).value.trim(); return x === '' ? null : x }
async function saveP(id) {
  $('#f-err').textContent = ''
  const row = {
    company: v('#f-co'), pic: v('#f-pic'), jabatan: v('#f-jb'), email: v('#f-em'), wa: v('#f-wa'), kota: v('#f-kt'), industri: v('#f-in'), sumber: v('#f-sb'),
    potensi_resi: v('#f-pr') == null ? null : Math.max(0, Math.round(+v('#f-pr'))), status: $('#f-st').value, alasan_lost: tipeOf($('#f-st').value) === 'lost' ? v('#f-al') : null,
    next_followup: v('#f-fu'), assigned_to: v('#f-as'), client_id: v('#f-cl')?.toUpperCase() ?? null, catatan: v('#f-ct'), unsubscribed: $('#f-un').checked,
  }
  if (!row.company) return ($('#f-err').textContent = 'Nama perusahaan wajib diisi.')
  $('#f-sv').disabled = true
  const r = id ? await sb.from('crm_prospects').update(row).eq('id', id) : await sb.from('crm_prospects').insert(row)
  $('#f-sv').disabled = false
  if (r.error) return ($('#f-err').textContent = /crm_prospects_email_uq/.test(r.error.message) ? 'Email ini sudah dipakai prospek lain.' : /client_id_fkey/.test(r.error.message) ? 'Kode klien tidak ditemukan di Master Klien.' : 'Gagal menyimpan: ' + r.error.message)
  tst('Tersimpan'); $('#dr').classList.remove('o'); load()
}

// ---------- import Excel -----------------------------------------------------------
// Judul kolom dikenali otomatis (bahasa Indonesia/Inggris, besar kecil huruf bebas).
const COLS = {
  company: ['perusahaan', 'nama perusahaan', 'company', 'nama usaha', 'brand', 'toko', 'nama toko', 'prospek', 'nama prospek', 'nama'],
  pic: ['pic', 'nama pic', 'contact person', 'kontak', 'cp', 'contact'],
  jabatan: ['jabatan', 'posisi', 'title', 'position'],
  email: ['email', 'e-mail', 'alamat email'],
  wa: ['wa', 'whatsapp', 'no wa', 'nomor wa', 'no. wa', 'telepon', 'no hp', 'hp', 'phone', 'no telp', 'telp'],
  kota: ['kota', 'city', 'lokasi', 'alamat', 'domisili'],
  industri: ['industri', 'industry', 'bidang', 'kategori', 'jenis usaha', 'segmen'],
  sumber: ['sumber', 'source', 'asal'],
  status: ['status', 'tahap', 'stage'],
  potensi_resi: ['potensi', 'potensi resi', 'volume', 'resi per bulan', 'estimasi resi'],
  next_followup: ['follow up', 'next follow up', 'tanggal follow up', 'followup'],
  catatan: ['catatan', 'notes', 'note', 'keterangan'],
  external_id: ['id', 'id prospek', 'prospect id', 'kode prospek'],
  created_at: ['tanggal', 'tanggal masuk', 'created', 'created at', 'tgl', 'dibuat'],
}
const hnorm = (h) => String(h ?? '').toLowerCase().replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim()
const stNorm = (s) => { const x = hnorm(s); if (!x) return null; const hit = STAGES.find((st) => hnorm(st.label) === x || st.key === x.replace(/ /g, '_')); if (hit) return hit.key; if (/won|menang|deal|closing|klien/.test(x)) return 'won'; if (/lost|kalah|batal|tolak|gagal/.test(x)) return 'lost'; if (/nego/.test(x)) return 'negosiasi'; if (/follow/.test(x)) return 'follow_up'; if (/hubung|contact|kirim|email|wa/.test(x)) return 'dihubungi'; return 'baru' }
const asDate = (x) => { if (!x) return null; if (x instanceof Date) return isNaN(x) ? null : ymd(x); const s = String(x).trim(); let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`; m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/); return m ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : null }

async function importFile(f) {
  if (f.size > 5 * 1024 * 1024) return tst('File terlalu besar (maks 5 MB).')
  let raw
  try { raw = await readSheet(f) } catch { return tst('File tidak bisa dibaca. Simpan sebagai .xlsx.') }
  let hi = raw.findIndex((r) => r.some((c) => COLS.company.includes(hnorm(c))))
  if (hi < 0) return tst('Kolom nama perusahaan tidak ditemukan. Beri judul kolom "Perusahaan".')
  const head = raw[hi].map(hnorm), idx = {}
  for (const [k, names] of Object.entries(COLS)) { for (const n of names) { const i = head.indexOf(n); if (i >= 0 && !Object.values(idx).includes(i)) { idx[k] = i; break } } }
  const byEmail = new Map(S.P.filter((p) => p.email).map((p) => [p.email, p])), byExt = new Map(S.P.filter((p) => p.external_id).map((p) => [p.external_id, p]))
  const byCo = new Map(S.P.map((p) => [hnorm(p.company), p]))
  const ins = [], upd = [], seen = new Set()
  for (const r of raw.slice(hi + 1)) {
    const g = (k) => (idx[k] == null || r[idx[k]] == null ? null : r[idx[k]])
    const co = String(g('company') ?? '').trim(); if (!co) continue
    const em = String(g('email') ?? '').trim().toLowerCase() || null, ext = g('external_id') == null ? null : String(g('external_id')).trim() || null
    const key = em || ext || hnorm(co); if (seen.has(key)) continue; seen.add(key)
    const row = { company: co, pic: g('pic') && String(g('pic')), jabatan: g('jabatan') && String(g('jabatan')), email: em, wa: g('wa') && String(g('wa')), kota: g('kota') && String(g('kota')),
      industri: g('industri') && String(g('industri')), sumber: g('sumber') ? String(g('sumber')) : 'import', status: stNorm(g('status')) || 'baru',
      potensi_resi: Number.isFinite(+g('potensi_resi')) && g('potensi_resi') != null ? Math.round(+g('potensi_resi')) : null, next_followup: asDate(g('next_followup')), catatan: g('catatan') && String(g('catatan')), external_id: ext }
    const cr = asDate(g('created_at')); if (cr) row.created_at = cr + 'T00:00:00+07:00'
    Object.keys(row).forEach((k) => row[k] == null && delete row[k])
    const old = (ext && byExt.get(ext)) || (em && byEmail.get(em)) || (!em && !ext && byCo.get(hnorm(co)))
    if (old) upd.push([old.id, row]); else ins.push(row)
  }
  if (!ins.length && !upd.length) return tst('Tidak ada baris prospek di file.')
  if (!confirm(`Import ${f.name}:\n• ${ins.length} prospek baru\n• ${upd.length} prospek yang sudah ada akan diperbarui\n\nLanjutkan?`)) return
  tst('Mengimpor...')
  let ok = 0; const errs = []
  for (let i = 0; i < ins.length; i += 200) { const { error } = await sb.from('crm_prospects').insert(ins.slice(i, i + 200)); if (error) errs.push(error.message); else ok += Math.min(200, ins.length - i) }
  for (const [id, row] of upd) { delete row.created_at; const { error } = await sb.from('crm_prospects').update(row).eq('id', id); if (error) errs.push(error.message); else ok++ }
  logEv('import.crm', f.name, { baru: ins.length, diperbarui: upd.length, gagal: errs.length })
  tst(errs.length ? `Sebagian gagal: ${errs[0]}` : `Import selesai: ${ok} prospek.`)
  load()
}

// ---------- Excel ------------------------------------------------------------------
async function xlsx(name, list) {
  const nm = `${name}-${today()}.xlsx`
  const head = ['ID', 'Perusahaan', 'PIC', 'Jabatan', 'Email', 'WhatsApp', 'Kota', 'Industri', 'Sumber', 'Status', 'Potensi resi/bulan', 'Follow up', 'Sales', 'Kode klien', 'Email canvassing', 'Unsubscribe', 'Dibuat', 'Ditutup', 'Alasan lost', 'Catatan']
  const rows = list.map((p) => [p.id, p.company, p.pic, p.jabatan, p.email, p.wa, p.kota, p.industri, p.sumber, ST[p.status]?.l || p.status, p.potensi_resi, p.next_followup, admName(p.assigned_to), p.client_id, p.email_count, p.unsubscribed ? 'Ya' : '', p.created_at?.slice(0, 10), p.closed_at?.slice(0, 10), p.alasan_lost, p.catatan])
  try {
    await writeExcelFile([head.map((x) => ({ value: x, fontWeight: 'bold' })), ...rows.map((r) => r.map((x) => ({ value: x === '' || x == null ? null : x })))]).toFile(nm)
    logEv('export.crm', nm, { baris: rows.length }); tst('Excel disimpan: ' + nm)
  } catch (err) { tst('Unduhan gagal: ' + (err?.message || err)) }
}

// ---------- event ------------------------------------------------------------------
$('#m').addEventListener('click', async (ev) => {
  const t = ev.target
  const tr = t.closest('tr[data-p]'); if (tr && !t.closest('a')) return openP(tr.dataset.p)
  if (t.dataset.fs) { S.st = S.st === t.dataset.fs ? '' : t.dataset.fs; return render() }
  if (t.id === 'pg') { S.from = $('#p1').value || S.from; S.to = $('#p2').value || S.to; if (S.from > S.to) [S.from, S.to] = [S.to, S.from]; return render() }
  if (t.dataset.add) return openAdd(t.dataset.add)
  if (t.dataset.dstg) {
    if (!confirm('Hapus tahap ini?')) return
    const { error } = await sb.from('crm_stages').delete().eq('key', t.dataset.dstg)
    if (error) return tst('Gagal menghapus: ' + error.message)
    tst('Tahap dihapus'); return load()
  }
  if (t.dataset.aop) {
    const k = t.dataset.aop, val = $('#op-' + k).value.trim(); if (!val) return tst('Isi dulu teksnya.')
    const { error } = await sb.from('crm_options').insert({ kind: k, value: val, urutan: 50 })
    if (error) return tst(/crm_options_uq|duplicate/.test(error.message) ? 'Sudah ada di daftar.' : 'Gagal: ' + error.message)
    tst('Ditambahkan'); return load()
  }
  if (t.dataset.dop) {
    const { error } = await sb.from('crm_options').delete().eq('id', t.dataset.dop)
    if (error) return tst('Gagal: ' + error.message)
    return load()
  }
  if (t.dataset.x === 'pl') return xlsx('crm-prospek', aktif().filter((p) => inPeriod(p) && match(p)))
  if (t.dataset.x === 'ar') return xlsx('crm-arsip', S.P.filter((p) => p.archived_at && p.closed_at.slice(0, 7) >= S.from && p.closed_at.slice(0, 7) <= S.to && match(p)))
  if (t.id === 'lostall') {
    const ids = aktif().filter((p) => umur(p) > BATAS_UMUR && match(p)).map((p) => p.id)
    if (!ids.length || !confirm(`Tandai ${ids.length} prospek sebagai Lost (alasan: lewat ${BATAS_UMUR} hari)? Bisa dibuka lagi dari Arsip.`)) return
    const { error } = await sb.from('crm_prospects').update({ status: 'lost', alasan_lost: `Lewat ${BATAS_UMUR} hari` }).in('id', ids)
    if (error) return tst('Gagal: ' + error.message)
    tst(`${ids.length} prospek dipindah ke arsip`); return load()
  }
  if (t.id === 'mkk') {
    t.disabled = true
    const { data, error } = await sb.rpc('crm_new_api_key', { p_label: $('#kl').value })
    t.disabled = false
    if (error) return tst('Gagal membuat kunci: ' + error.message)
    S.newKey = data; return load()
  }
  if (t.id === 'cpk') { navigator.clipboard?.writeText(S.newKey).then(() => tst('Kunci disalin'), () => tst('Salin manual teks kuncinya')); return }
  if (t.dataset.rv) {
    if (!confirm('Cabut kunci ini? n8n yang memakainya langsung tidak bisa mengakses CRM.')) return
    const { error } = await sb.rpc('crm_revoke_api_key', { p_id: +t.dataset.rv })
    if (error) return tst('Gagal: ' + error.message)
    tst('Kunci dicabut'); return load()
  }
})
$('#m').addEventListener('input', (ev) => { if (ev.target.id === 'q') { S.q = ev.target.value; const pos = ev.target.selectionStart; render(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos) } })
$('#m').addEventListener('change', async (ev) => {
  const sf = ev.target.dataset?.sf
  if (sf) {
    const [col, key] = sf.split(':'), el = ev.target
    let val = el.type === 'checkbox' ? el.checked : el.value
    if (col === 'urutan') val = Math.round(+val) || 0
    if (col === 'label' && !String(val).trim()) return tst('Nama tahap tidak boleh kosong.')
    const { error } = await sb.from('crm_stages').update({ [col]: val }).eq('key', key)
    if (error) { tst('Gagal menyimpan: ' + error.message); return load() }
    tst('Tersimpan'); return load()
  }
  if (ev.target.id === 'st') { S.st = ev.target.value; render() }
  if (ev.target.id === 'imp' && ev.target.files[0]) { importFile(ev.target.files[0]); ev.target.value = '' }
})
$('#dr').addEventListener('change', (ev) => { if (ev.target.id === 'f-st') show($('#f-lw'), tipeOf(ev.target.value) === 'lost') })
$('#dr').addEventListener('click', async (ev) => {
  const t = ev.target
  if (t.closest('.x')) return $('#dr').classList.remove('o')
  if (t.id === 'n-go') return saveAdd(t.dataset.k, t)
  if (t.id === 'f-sv') return saveP(t.dataset.id ? +t.dataset.id : null)
  if (t.id === 'f-del') {
    if (!confirm('Hapus prospek ini beserta riwayatnya? Lebih baik tandai Lost supaya tetap ada di arsip. Penghapusan tercatat di Audit Log.')) return
    const { error } = await sb.from('crm_prospects').delete().eq('id', t.dataset.id)
    if (error) return tst('Gagal menghapus: ' + error.message)
    tst('Dihapus'); $('#dr').classList.remove('o'); return load()
  }
  if (t.id === 'a-go') {
    const isi = $('#a-i').value.trim(); if (!isi) return tst('Isi hasil kontaknya dulu.')
    t.disabled = true
    const pid = +t.dataset.id, p = S.P.find((x) => x.id === pid)
    const { error } = await sb.from('crm_activities').insert({ prospect_id: pid, tipe: $('#a-t').value, isi })
    if (!error && p?.status === 'baru') await sb.from('crm_prospects').update({ status: 'dihubungi' }).eq('id', pid)
    t.disabled = false
    if (error) return tst('Gagal mencatat: ' + error.message)
    tst('Tercatat'); await load(); openP(pid)
  }
})
$('#nav').onclick = (ev) => { const b = ev.target.closest('[data-t]'); if (!b) return; S.tab = b.dataset.t; if (S.tab !== 'n8') S.newKey = ''; render() }

// ---------- login ------------------------------------------------------------------
$('#f-login').onsubmit = async (e) => {
  e.preventDefault()
  $('#lg-err').textContent = ''
  const b = $('#f-login button'); b.disabled = true; b.textContent = 'Memproses...'
  const { error } = await sb.auth.signInWithPassword({ email: $('#lg-email').value.trim(), password: $('#lg-pass').value })
  b.disabled = false; b.textContent = 'Masuk'; $('#lg-pass').value = ''
  if (error) $('#lg-err').textContent = error.code === 'invalid_credentials' ? 'Email atau password salah.' : 'Gagal masuk: ' + error.message
}
$('#lo').onclick = async () => { await logEv('auth.logout', 'crm'); sb.auth.signOut() }

function stop() { S.me = null; S.P = null; $('#m').innerHTML = ''; $('#nav').innerHTML = ''; $('#dr').classList.remove('o'); show($('#lg'), true); show($('#f-login'), true) }
let gating = false
async function gate() {
  if (gating || S.me) return
  gating = true
  try {
    const { data: { session } } = await sb.auth.getSession()
    if (!session) return stop()
    const { data: prof } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle()
    if (!prof || prof.role !== 'master' || !prof.active) {
      stop()
      show($('#f-login'), false)
      $('#lg-err').innerHTML = 'CRM khusus akun admin. <a href="/">Kembali ke portal</a>'
      return
    }
    S.me = prof
    $('#un').textContent = prof.display_name || session.user.email
    show($('#lg'), false)
    logEv('view.crm', 'crm')
    load()
  } finally { gating = false }
}
sb.auth.onAuthStateChange((event, session) => { if (!session) return stop(); if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') setTimeout(gate, 0) })

// Keluar otomatis setelah 2 jam tidak aktif (sama dengan Dashboard Master).
// Aktivitas dibagi antar tab/halaman (admin, Keuangan, CRM memakai login yang sama): tab yang lama tidak disentuh tidak lagi
// mengeluarkan tab lain yang sedang dipakai. Keluar hanya di browser ini (scope local), bukan di semua perangkat. Perbaikan 2026-12-14.
const ACT = 'tanlogs-admin-active'
let lastActive = Date.now()
const touch = () => { const n = Date.now(); if (n - lastActive < 30_000) return; lastActive = n; try { localStorage.setItem(ACT, String(n)) } catch { /* abaikan */ } }
;['click', 'keydown', 'scroll', 'mousemove', 'touchstart'].forEach((ev) => addEventListener(ev, touch, { passive: true }))
try { localStorage.setItem(ACT, String(lastActive)) } catch { /* abaikan */ }
setInterval(() => { const last = Math.max(lastActive, Number(localStorage.getItem(ACT)) || 0); if (S.me && Date.now() - last > 2 * 60 * 60 * 1000) sb.auth.signOut({ scope: 'local' }) }, 60_000)
