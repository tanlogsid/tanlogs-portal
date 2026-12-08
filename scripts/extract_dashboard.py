"""Pindahkan data dari dashboard lama (index.html) ke seed SQL Supabase.

Pakai:  python3 -I extract_dashboard.py <path index.html> <path output seed.sql>

Harga klien dihitung di sini memakai aturan yang sama dengan fungsi rc()
di dashboard lama (markup dan cashback diambil), lalu dipisah:
  - shipments       : kolom yang boleh dilihat klien
  - shipment_costs  : biaya vendor, titipan, cashback, keuntungan (internal)
Password lama TIDAK dipindahkan. Akun dibuat ulang lewat undangan email.
"""
import json
import math
import re
import sys

INS = 0.003  # tarif asuransi di dashboard lama


def js_round(x):
    return int(math.floor(x + 0.5))


def c100(x):
    return int(math.ceil(js_round(x * 100) / 100 / 100 - 1e-12) * 100)


def grab(src, name, closer):
    m = re.search(r"const " + name + r"=", src)
    if not m:
        raise SystemExit(f"{name} tidak ditemukan")
    start = m.end()
    end = src.index(closer, start) + len(closer) - 1
    return json.loads(src[start:end])


def q(v):
    if v is None or v == "":
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def price(r):
    """Sama dengan rc(d, M=1, K=1) di dashboard lama."""
    cost8, mg = r[8], r[11]
    vc = r[16] or js_round(cost8 * (1 - mg))
    b, mk, kom = r[17] or 0, r[18] or 0, r[19] or 0
    pk, pub, rk, fw, kp = (r[23] or 0), (r[24] or 0), (r[25] or 0), (r[26] or 0), (r[27] or 0)
    if kp:
        m = 1 + mk
        a, bb = c100(rk * m), c100(fw * m)
        ours = a + bb
        tt = c100(kom * a) + c100(kom * bb) if 0 < kom < 1 else 0
    else:
        ours = js_round(vc + (b - vc)) if pub else js_round(b * (1 + mk))
        tt = js_round(ours / (1 - kom)) - ours if 0 < kom < 1 else 0
    ko = pk * max(ours - vc, 0)
    return dict(vc=vc, b=b, mk=mk, kom=kom, pk=pk, pub=bool(pub), rk=rk, fw=fw, kp=bool(kp),
                ours=ours, tt=tt, client_price=ours + tt, ko=round(ko, 2),
                profit=round(ours - vc - ko, 2))


def main(html_path, out_path):
    src = open(html_path, encoding="utf-8").read()
    data = grab(src, "DATA", "]];")
    mk = grab(src, "MK", "]];")
    als = grab(src, "ALS", "};")

    groups = {"GRP01": "Robicom Grup", "GRP02": "HKM Group"}
    out = ["-- Seed dari dashboard lama. Dibuat otomatis oleh scripts/extract_dashboard.py",
           "begin;"]
    for gid, name in groups.items():
        out.append(f"insert into public.client_groups (id, name) values ({q(gid)}, {q(name)});")

    for m in mk:
        cid, name, grp, status, cycle, top, npwp, sc, cbt, cbv, basis, markup = m
        out.append(
            "insert into public.clients (id, name, group_id, status, billing_cycle, "
            "payment_terms_days, has_npwp) values "
            f"({q(cid)}, {q(name)}, {q(grp if grp in groups else None)}, {q(status)}, "
            f"{q(cycle)}, {int(top)}, {q(npwp == 'YA')});")
        out.append(
            "insert into public.client_pricing (client_id, service_charge, cashback_type, "
            "cashback_value, price_basis, markup_note) values "
            f"({q(cid)}, {q(bool(sc))}, {q(cbt)}, {q(cbv)}, {q(basis)}, {q(markup)});")

    known = {m[0] for m in mk}
    for alias, cid in sorted(als.items()):
        if cid in known:
            out.append(f"insert into public.client_aliases (alias, client_id) values "
                       f"({q(alias.upper())}, {q(cid)}) on conflict do nothing;")

    seen = set()
    skipped = 0
    for r in data:
        awb = r[1]
        if awb in seen or r[0] not in known:
            skipped += 1
            continue
        seen.add(awb)
        p = price(r)
        nv = r[9] or 0
        out.append(
            "insert into public.shipments (awb, client_id, external_no, ship_date, vendor, "
            "service, destination, province, weight_kg, client_price, goods_value, insured, "
            "insurance_fee, status, receiver, issue, pod) values "
            f"({q(awb)}, {q(r[0])}, {q(r[2])}, {q(r[3])}, {q(r[14])}, {q(r[4])}, {q(r[5])}, "
            f"{q(r[6])}, {q(r[7])}, {p['client_price']}, {js_round(nv)}, {q(bool(r[10]))}, "
            f"{js_round(nv * INS)}, {int(r[12])}, {q(r[13])}, {q(r[15])}, {q(r[22])});")
        out.append(
            "insert into public.shipment_costs (awb, vendor_cost, base_rate, markup_rate, "
            "cashback_rate, profit_cut_rate, publish_rate, rate_kirim, forward_fee, "
            "special_rule_hkm, our_price, titipan, cashback_cut, profit) values "
            f"({q(awb)}, {js_round(p['vc'])}, {js_round(p['b'])}, {p['mk']}, {p['kom']}, "
            f"{p['pk']}, {q(p['pub'])}, {js_round(p['rk'])}, {js_round(p['fw'])}, {q(p['kp'])}, "
            f"{p['ours']}, {p['tt']}, {p['ko']}, {p['profit']});")

    out.append("commit;")
    open(out_path, "w", encoding="utf-8").write("\n".join(out) + "\n")
    print(f"klien: {len(mk)}, alias: {len(als)}, kiriman: {len(seen)}, dilewati: {skipped}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
