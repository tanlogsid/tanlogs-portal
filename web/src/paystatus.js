// Status Lunas dan uang masuk disambungkan (perintah Bos 2026-12-15, audit fitur ganda no. 1).
// Uang masuk untuk satu invoice = bukti bayar portal yang diterima + catatan Kas Masuk (Finance) untuk invoice itu.
// Dipakai oleh Dashboard Master (menu Invoice) dan Dashboard Finance (Catat bayar / Kas Masuk Lain).
const WAIT = ['Menunggu Pembayaran', 'Menunggu Verifikasi', 'Jatuh Tempo']

// Jumlah yang sudah dibayar. Akun selain pemilik tidak bisa membaca Kas Masuk (dibatasi di server), jadi hanya bukti bayar.
export async function paidOf(sb, id) {
  const [pay, ci] = await Promise.all([
    sb.from('payments').select('amount').eq('invoice_id', id).eq('status', 'Diterima'),
    sb.from('fin_cash_in').select('jumlah').eq('invoice_id', id),
  ])
  if (pay.error) throw pay.error
  return (pay.data || []).reduce((a, r) => a + Number(r.amount || 0), 0) + (ci.data || []).reduce((a, r) => a + Number(r.jumlah || 0), 0)
}

// Samakan status invoice dengan uang yang tercatat: lunas penuh -> Lunas; berkurang di bawah total -> kembali belum lunas.
// Hasil: status baru, atau null bila tidak berubah.
export async function syncInvoicePaid(sb, id) {
  if (!id) return null
  const { data: v, error } = await sb.from('invoices').select('id,total,status,due_date').eq('id', id).maybeSingle()
  if (error || !v) return null
  const paid = await paidOf(sb, id), total = Number(v.total) || 0
  let st = null
  if (paid >= total && WAIT.includes(v.status)) st = 'Lunas'
  else if (paid < total && v.status === 'Lunas') st = v.due_date && v.due_date < new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10) ? 'Jatuh Tempo' : 'Menunggu Pembayaran'
  if (!st) return null
  const { error: e2 } = await sb.from('invoices').update({ status: st }).eq('id', id)
  return e2 ? null : st
}
