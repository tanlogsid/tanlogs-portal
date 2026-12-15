// Kotak masuk laporan vendor (perintah Bos 2026-12-14). Dipanggil n8n setelah membaca email harian Lion
// ("Daily operasional report") di Gmail: POST multipart/form-data, field "file" (.xlsx), opsional "subject" dan "from",
// header Authorization: Bearer <REPORT_INBOX_TOKEN>. Token ini hanya bisa menitipkan file laporan; tidak membuka data lain.
// File disimpan di bucket vendor-reports (<tanggal>/inbox-<waktu>-<nama>) dan dicatat di report_inbox untuk diimpor admin.
// Dipasang --no-verify-jwt.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST saja' })
  const want = (Deno.env.get('REPORT_INBOX_TOKEN') ?? '').trim()
  const got = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!want || got !== want) return json(403, { error: 'forbidden' })
  let form: FormData
  try { form = await req.formData() } catch { return json(400, { error: 'Kirim sebagai multipart/form-data dengan field "file"' }) }
  const files = [...form.values()].filter((v): v is File => v instanceof File)
  if (!files.length) return json(400, { error: 'Tidak ada file' })
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const subject = String(form.get('subject') ?? '').slice(0, 300) || null, sender = String(form.get('from') ?? '').slice(0, 300) || null
  const out = []
  for (const f of files) {
    const name = f.name || 'laporan.xlsx'
    if (!/\.xlsx$/i.test(name)) { out.push({ file: name, ok: false, why: 'bukan .xlsx' }); continue }
    if (f.size > 25 * 1024 * 1024) { out.push({ file: name, ok: false, why: 'lebih dari 25 MB' }); continue }
    const day = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
    const path = `${day}/inbox-${Date.now()}-${name.replace(/[^\w.-]/g, '_')}`
    const up = await sb.storage.from('vendor-reports').upload(path, f, { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    if (up.error) { out.push({ file: name, ok: false, why: up.error.message }); continue }
    const ins = await sb.from('report_inbox').insert({ vendor: /lion|stt|trilion/i.test(name + ' ' + (subject ?? '')) ? 'Lion Parcel' : null, file_name: name, file_path: path, subject, sender })
    out.push({ file: name, ok: !ins.error, ...(ins.error ? { why: ins.error.message } : {}) })
  }
  return json(out.some((x) => x.ok) ? 200 : 400, { ok: out.some((x) => x.ok), files: out })
})
