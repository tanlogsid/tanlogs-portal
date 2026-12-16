"""Bangun tabel tarif publish Indah Cargo (Cargo Darat & Cargo Laut) untuk Cek Ongkir.

Pakai:  python3 -I scripts/build_indah_rates.py <quotation.xlsx> web/public/rates

Sumber: "QUOTATION PT TRILION AMANAH NUSANTARA (INDAH CARGO).xlsx" (sheet DARAT, LAUT, T&C), asal TANGERANG.
HANYA kolom "Harga" (publish) yang ditulis. Kolom "After Discount" (biaya vendor) TIDAK pernah masuk file publik;
rasionya tetap (Darat 0,85, Laut 0,95) dan disimpan di tabel vendor_pks_ratio (SQL 0039, khusus master).

Tujuan Indah ditulis campur: nama kota/cabang (huruf besar, mis. "BANDUNG", "BADUNG (DPS)") dan nama kecamatan
(mis. "Jagakarsa", "Sukadana (Ciamis)"). Semua dipetakan ke kota + kecamatan data area Lion (dipakai form Cek Ongkir).

Hasil web/public/rates/indah/rates.json:
  { "o": "TANGERANG", "u": [[min_kg, sla_min, sla_max, harga_per_kg], ...],
    "k": { KOTA_LION: { "D": { "_": i, KEC: i, ... }, "L": {...} } } }
  "_" = tarif tingkat kota (baris huruf besar), KEC = tarif kecamatan; i = indeks ke "u".
"""
import difflib
import json
import os
import re
import sys

import openpyxl


def U(v):
    return re.sub(r"\s+", " ", re.sub(r"[^A-Z0-9 ]", " ", str(v or "").upper())).strip()


def N(v):
    """Kunci pencocokan tanpa spasi (Indah "Kramat Jati" = Lion "KRAMATJATI")."""
    return U(v).replace(" ", "")


def base(v):
    return re.sub(r"^(KOTA ADMINISTRASI|KOTA ADM|KABUPATEN|KAB|KOTA) ", "", U(v))


# Nama cabang Indah yang berbeda dengan nama kota/kabupaten di data area Lion.
ALIAS = {
    "TANGERANG": ["TANGERANG", "TANGERANG SELATAN"],
    "JAKARTA": ["JAKARTA PUSAT", "JAKARTA BARAT", "JAKARTA SELATAN", "JAKARTA TIMUR", "JAKARTA UTARA"],
    "SOLO": ["SURAKARTA"], "LAMPUNG": ["BANDAR LAMPUNG"], "DENPASAR": ["DENPASAR"], "BADUNG": ["BADUNG"],
    "PURWOKERTO": ["BANYUMAS"], "JOGJA": ["YOGYAKARTA"], "YOGYAKARTA": ["YOGYAKARTA"],
}
# Kota kecil/ibu kota kabupaten yang ditulis Indah sebagai cabang -> nama kabupaten/kota (dicari dengan base()).
TOWN = {
    "ARGA MAKMUR": "BENGKULU UTARA", "AROSUKA": "SOLOK", "BATU SANGKAR": "TANAH DATAR", "CALANG": "ACEH JAYA",
    "KISARAN": "ASAHAN", "KOTA AGUNG PUSAT": "TANGGAMUS", "TENGGAMUS": "TANGGAMUS", "KRUI": "PESISIR BARAT",
    "KUALA TUNGKAL": "TANJUNG JABUNG BARAT", "TANJUNG JABUNG": "TANJUNG JABUNG BARAT", "KUTACANE": "ACEH TENGGARA",
    "LIWA": "LAMPUNG BARAT", "MEULABOH": "ACEH BARAT", "MUARA SABAK": "TANJUNG JABUNG TIMUR", "MUARO BUNGO": "BUNGO",
    "MUARO TEBO": "TEBO", "PADANG SIDEMPUAN": "PADANGSIDIMPUAN", "PASIR PANGARAIAN": "ROKAN HULU",
    "SELAT PANJANG": "KEPULAUAN MERANTI", "SIAK SRI INDRAPURA": "SIAK", "SIBUHUAN": "PADANG LAWAS", "SIGLI": "PIDIE",
    "SIMPANG TIGA REDELONG": "BENER MERIAH", "SUMBAWA BESAR": "SUMBAWA", "TAIS": "SELUMA", "TAKENGON": "ACEH TENGAH",
    "TANJUNG BALAI ASAHAN": "TANJUNGBALAI", "TELUK KUANTAN": "KUANTAN SINGINGI", "AMUNTAI": "HULU SUNGAI UTARA",
    "ATAMBUA": "BELU", "BUNTOK": "BARITO SELATAN", "PULAU SAMOSIR": "SAMOSIR", "PAKPAK": "PAKPAK BHARAT",
}


def main(xlsx, out_dir):
    lion = json.load(open(os.path.join(out_dir, "lion", "idx.json")))
    kotas = list(lion["k"].keys())
    kec_of = {}  # kunci kecamatan -> {(kota, KEC)}
    kel_of = {}  # kunci kelurahan/desa -> {(kota, KEC)} (nama kota kecil, mis. ibu kota kabupaten)
    for c3 in sorted({c for v in lion["k"].values() for c in v}):
        p = os.path.join(out_dir, "lion", "a", c3 + ".json")
        if not os.path.exists(p):
            continue
        for r in json.load(open(p)):
            kec, kota = U(r[1]), U(r[2])
            if kota not in lion["k"]:
                continue
            kec_of.setdefault(N(kec), set()).add((kota, kec))
            if r[0]:
                kel_of.setdefault(N(r[0]), set()).add((kota, kec))
    KEC_KEYS = list(kec_of.keys())
    by_base = {}
    for k in kotas:
        by_base.setdefault(N(base(k)), []).append(k)

    wb = openpyxl.load_workbook(xlsx, data_only=True)
    U_list, U_idx, K = [], {}, {}
    miss, stat, pending = [], {"kota": 0, "kec": 0, "lewat": 0}, []

    def put(kota, via, key, tup):
        i = U_idx.get(tup)
        if i is None:
            i = U_idx[tup] = len(U_list)
            U_list.append(list(tup))
        slot = K.setdefault(kota, {}).setdefault(via, {})
        old = slot.get(key)
        # Nama tujuan ganda di file (mis. Kobalima Timur dua harga): ambil yang lebih mahal (aman).
        if old is None or U_list[old][3] < tup[3]:
            slot[key] = i

    for sheet, via in (("DARAT", "D"), ("LAUT", "L")):
        ws = wb[sheet]
        hdr = None
        for row in ws.iter_rows(values_only=True):
            cells = [str(c).strip() if c is not None else "" for c in row]
            if hdr is None:
                if "Cab Tujuan" in cells:
                    hdr = {h: i for i, h in enumerate(cells)}
                continue
            name, harga = row[hdr["Cab Tujuan"]], row[hdr["Harga"]]
            if not name or not isinstance(harga, (int, float)) or harga <= 0:
                stat["lewat"] += 1
                continue
            mn = int(re.sub(r"\D", "", str(row[hdr["Varian"]])) or 10)
            m = re.match(r"(\d+)\D+(\d+)", str(row[hdr["Lead Time"]] or ""))
            s1, s2 = (int(m.group(1)), int(m.group(2))) if m else (0, 0)
            tup = (mn, s1, s2, int(round(harga)))
            raw = str(name).strip()
            hint = re.search(r"\(([^)]*)\)", raw)
            hint = U(hint.group(1)) if hint else ""
            nm = U(re.sub(r"\([^)]*\)", " ", raw))
            upper = raw == raw.upper()
            done = False
            if upper:
                # Baris kota/cabang
                targets = ALIAS.get(nm) or by_base.get(N(base(nm))) or by_base.get(N(TOWN.get(nm, "-"))) or []
                if hint and len(targets) > 1:
                    targets = [t for t in targets if hint in t] or targets
                for t in targets:
                    put(t, via, "_", tup)
                    done = True
                if done:
                    stat["kota"] += 1
                    continue
            # Baris kecamatan (atau nama kota yang ternyata kecamatan, mis. "AEK KANOPAN")
            names = [nm] + ([U(x) for x in raw.split("/")[1:]] if "/" in raw else [])
            if "/" in raw:  # "Sei/Sungai Kanan": coba kedua ejaan
                names = [U(re.sub(r"\([^)]*\)", " ", raw.split("/")[0] + " " + raw.split("/")[1].split(" ", 1)[1])) if " " in raw.split("/")[1] else nm, U(re.sub(r"\([^)]*\)", " ", raw.split("/")[1]))]
            cand, how = set(), "kec"
            for x in names:
                cand |= kec_of.get(N(x), set())
            if not cand:
                for x in names:
                    cand |= kel_of.get(N(x), set())
                how = "kel"
            if not cand:
                # Ejaan berbeda (mis. "Padang Sidempuan Utara" = "PADANGSIDIMPUAN UTARA"): kemiripan tinggi saja.
                for x in names:
                    for k in difflib.get_close_matches(N(x), KEC_KEYS, n=3, cutoff=0.9):
                        cand |= kec_of[k]
                how = "mirip"
            cand = sorted(cand)
            if hint and len(cand) > 1:
                h = [c for c in cand if N(base(hint)) in N(c[0]) or N(c[0]) in N(hint)]
                cand = h or cand
            # Nama kecamatan ada di beberapa kabupaten tanpa petunjuk: diputuskan setelah semua baris terbaca (lihat bawah).
            # Cocok lewat kelurahan/kemiripan juga diputuskan di sana (lebih rawan salah wilayah).
            if len({c[0] for c in cand}) > 1 or (cand and how != "kec"):
                pending.append((via, cand, tup))
                done = True
            else:
                for kota, kec in cand:
                    put(kota, via, kec, tup)
                    done = True
            if done and how != "kec":
                stat[how] = stat.get(how, 0) + 1
            if not done and not upper:
                # Nama kabupaten/kota ditulis seperti kecamatan (mis. "Lebong", "Pasaman Barat")
                for t in by_base.get(N(base(nm)), []):
                    put(t, via, "_", tup)
                    done = True
                if done:
                    stat["kota"] += 1
            if done:
                stat["kec"] += 1
            else:
                miss.append(f"{sheet}: {raw}")

    # Nama ganda: Cargo Darat melayani Sumatra/Jawa/Bali/NTB, Cargo Laut wilayah timur. Darat dipasang ke kabupaten yang
    # sudah punya tarif Darat pasti, Laut ke kabupaten yang TIDAK punya tarif Darat (bila tidak ada, semua kandidat).
    darat = {k for k, v in K.items() if "D" in v}
    for via, cand, tup in pending:
        keep = [c for c in cand if (c[0] in darat) == (via == "D")] or cand
        for kota, kec in keep:
            if kec not in K.get(kota, {}).get(via, {}):
                put(kota, via, kec, tup)
    stat["ganda"] = len(pending)

    os.makedirs(os.path.join(out_dir, "indah"), exist_ok=True)
    out = {"o": "TANGERANG", "src": "Quotation Indah Cargo untuk PT Trilion Amanah Nusantara (Desember 2026)", "u": U_list, "k": K}
    with open(os.path.join(out_dir, "indah", "rates.json"), "w") as f:
        json.dump(out, f, separators=(",", ":"), ensure_ascii=False)
    print(json.dumps(stat), "kota:", len(K), "tuple:", len(U_list), "tidak cocok:", len(miss))
    for x in miss:
        print("  -", x)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
