// Tarif publish resmi (data publik, dipakai admin dan portal klien).
// Logika ada di supabase/functions/_shared/tarif-publik.js supaya sama persis dengan rapor bulanan (email).
import LION_T from '../../supabase/functions/_shared/rates-lion-cgk.json'
import SC_T from '../../supabase/functions/_shared/rates-sicepat-cgk.json'
import { setTariffTables, lionSvc } from '../../supabase/functions/_shared/tarif-publik.js'
setTariffTables(LION_T, SC_T)
export { nDst, kgUp, lionTariff, sicepatTariff, tariffDests, vendorTariff } from '../../supabase/functions/_shared/tarif-publik.js'
export const LION_SVC = lionSvc()
