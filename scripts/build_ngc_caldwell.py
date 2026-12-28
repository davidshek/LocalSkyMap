#!/usr/bin/env python3
"""
scripts/build_ngc_caldwell.py — Build Offline Caldwell (C1–C109) & Bright OpenNGC Deep-Sky Catalog.

Authoritative Open-Source Data Source:
  - OpenNGC (https://github.com/mattiaverga/OpenNGC, License: CC BY-SA 4.0)
    Files: database_files/NGC.csv + database_files/addendum.csv
  - Cross-referenced with Sir Patrick Moore's complete 109-object Caldwell Catalogue (C1–C109).

Output:
  - data/dsos_ngc.json (109 Caldwell + observable bright NGC objects V-Mag <= 11.5, deduped against Messier)
"""

import csv
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DSOS_MAIN = os.path.join(ROOT, "data", "dsos.json")
OUT_JSON = os.path.join(ROOT, "data", "dsos_ngc.json")
SRC_NGC = "/tmp/openngc_NGC.csv"
SRC_ADD = "/tmp/openngc_addendum.csv"

# Complete Official Patrick Moore Caldwell Catalogue C1..C109 -> (OpenNGC key, Traditional Chinese Name)
CALDWELL_LIST = [
    ("C1", "NGC0188", "NGC 188 古老疏散星團"),
    ("C2", "NGC0040", "領結星雲"),
    ("C3", "NGC4236", "天龍座棒旋星系"),
    ("C4", "NGC7023", "鳶尾花星雲"),
    ("C5", "IC0342", "隱藏星系 IC 342"),
    ("C6", "NGC6543", "貓眼星雲"),
    ("C7", "NGC2403", "鹿豹座螺旋星系"),
    ("C8", "NGC0559", "仙后座疏散星團 C8"),
    ("C9", "Sh2-155", "洞穴星雲"),
    ("C10", "NGC0663", "仙后座疏散星團 C10"),
    ("C11", "NGC7635", "氣泡星雲"),
    ("C12", "NGC6946", "煙火星系"),
    ("C13", "NGC0457", "貓頭鷹星團（ET 星團）"),
    ("C14", "NGC0869", "英仙座雙星團（h & χ Per）"),
    ("C15", "NGC6826", "眨眼星雲"),
    ("C16", "NGC7243", "蝎虎座疏散星團"),
    ("C17", "NGC0147", "仙后座矮星系 C17"),
    ("C18", "NGC0185", "仙后座矮星系 C18"),
    ("C19", "IC5146", "繭星雲"),
    ("C20", "NGC7000", "北美洲星雲"),
    ("C21", "NGC4449", "獵犬座不規則星系"),
    ("C22", "NGC7662", "藍雪球星雲"),
    ("C23", "NGC0891", "銀針側向星系"),
    ("C24", "NGC1275", "英仙座 A 星系"),
    ("C25", "NGC2419", "星系際流浪者球狀星團"),
    ("C26", "NGC4244", "銀針星系 C26"),
    ("C27", "NGC6888", "新月星雲"),
    ("C28", "NGC0752", "仙女座大型疏散星團"),
    ("C29", "NGC5005", "獵犬座螺旋星系 C29"),
    ("C30", "NGC7331", "飛馬座鹿舔星系"),
    ("C31", "IC0405", "火焰星雲"),
    ("C32", "NGC4631", "鯨魚星系"),
    ("C33", "NGC6992", "東面紗星雲"),
    ("C34", "NGC6960", "西面紗星雲（女巫掃帚）"),
    ("C35", "NGC4889", "后髮座星系團巨星系"),
    ("C36", "NGC4559", "后髮座螺旋星系 C36"),
    ("C37", "NGC6885", "狐狸座疏散星團"),
    ("C38", "NGC4565", "針狀星系"),
    ("C39", "NGC2392", "愛斯基摩星雲（小丑臉）"),
    ("C40", "NGC3626", "獅子座透鏡星系"),
    ("C41", "Mel025", "畢宿星團（金牛座）"),
    ("C42", "NGC7006", "海豚座遙遠球狀星團"),
    ("C43", "NGC7814", "小草帽星系"),
    ("C44", "NGC7479", "超人星系（螺旋槳星系）"),
    ("C45", "NGC5248", "牧夫座螺旋星系"),
    ("C46", "NGC2261", "哈勃變光星雲"),
    ("C47", "NGC6934", "海豚座球狀星團"),
    ("C48", "NGC2775", "巨蟹座螺旋星系"),
    ("C49", "NGC2237", "玫瑰星雲"),
    ("C50", "NGC2244", "玫瑰星雲中心星團"),
    ("C51", "IC1613", "鯨魚座矮不規則星系"),
    ("C52", "NGC4697", "室女座橢圓星系"),
    ("C53", "NGC3115", "紡錘星系"),
    ("C54", "NGC2506", "麒麟座疏散星團"),
    ("C55", "NGC7009", "土星星雲"),
    ("C56", "NGC0246", "骷髏頭星雲"),
    ("C57", "NGC6822", "巴納德星系"),
    ("C58", "NGC2360", "卡羅琳星團"),
    ("C59", "NGC3242", "木星鬼魂星雲"),
    ("C60", "NGC4038", "觸鬚星系（北）"),
    ("C61", "NGC4039", "觸鬚星系（南）"),
    ("C62", "NGC0247", "針眼星系"),
    ("C63", "NGC7293", "螺旋星雲（上帝之眼）"),
    ("C64", "NGC2362", "大犬座 τ 星團"),
    ("C65", "NGC0253", "玉夫座大星系（銀元星系）"),
    ("C66", "NGC5694", "長蛇座球狀星團"),
    ("C67", "NGC1097", "天爐座棒旋星系"),
    ("C68", "NGC6729", "南冕座變光星雲"),
    ("C69", "NGC6302", "蝴蝶星雲（臭蟲星雲）"),
    ("C70", "NGC0300", "玉夫座螺旋星系 C70"),
    ("C71", "NGC2477", "船尾座緻密疏散星團"),
    ("C72", "NGC0055", "珍珠鏈星系"),
    ("C73", "NGC1851", "天鴿座球狀星團"),
    ("C74", "NGC3132", "八裂星雲（南環狀星雲）"),
    ("C75", "NGC6124", "天蠍座疏散星團 C75"),
    ("C76", "NGC6231", "北珠寶盒星團（假彗星）"),
    ("C77", "NGC5128", "半人馬座 A 星系"),
    ("C78", "NGC6541", "南冕座球狀星團"),
    ("C79", "NGC3201", "船帆座球狀星團"),
    ("C80", "NGC5139", "半人馬座 ω 球狀星團"),
    ("C81", "NGC6352", "天壇座球狀星團"),
    ("C82", "NGC6193", "天壇座疏散星團"),
    ("C83", "NGC4945", "半人馬座側向大星系"),
    ("C84", "NGC5286", "半人馬座球狀星團 C84"),
    ("C85", "IC2391", "船帆座 o 星團"),
    ("C86", "NGC6397", "天壇座超近球狀星團"),
    ("C87", "NGC1261", "時鐘座球狀星團"),
    ("C88", "NGC5823", "圓規座疏散星團"),
    ("C89", "NGC6087", "矩尺座 S 星團"),
    ("C90", "NGC2867", "船底座行星狀星雲"),
    ("C91", "NGC3532", "許願井星團"),
    ("C92", "NGC3372", "船底座 η 大星雲"),
    ("C93", "NGC6752", "孔雀座大球狀星團"),
    ("C94", "NGC4755", "珠寶盒星團"),
    ("C95", "NGC6025", "南三角座疏散星團"),
    ("C96", "NGC2516", "南方昴宿星團"),
    ("C97", "NGC3766", "珍珠星團"),
    ("C98", "NGC4609", "煤袋星雲旁星團"),
    ("C99", "Coal Sack", "煤袋暗星雲"),
    ("C100", "IC2944", "奔跑雞星雲（λ Cen）"),
    ("C101", "NGC6744", "孔雀座銀河系雙胞胎星系"),
    ("C102", "IC2602", "南方七姊妹星團（θ Car）"),
    ("C103", "NGC2070", "蜘蛛星雲（大麥哲倫星系）"),
    ("C104", "NGC0362", "杜鵑座球狀星團 C104"),
    ("C105", "NGC4833", "蒼蠅座球狀星團"),
    ("C106", "NGC0104", "杜鵑座 47 球狀星團"),
    ("C107", "NGC6101", "天燕座球狀星團"),
    ("C108", "NGC4372", "蒼蠅座球狀星團 C108"),
    ("C109", "NGC3195", "蝘蜓座行星狀星雲"),
]

# Fallback official SIMBAD/IAU coords for the 3 non-NGC/IC Caldwell objects not inside OpenNGC NGC.csv
CALDWELL_FALLBACK = {
    "C9":  {"ngc": "Sh2-155", "ra": 344.20, "dec": 62.62, "mag": 7.7, "size": 50, "const": "Cep", "type": "NB", "en": "Cave Nebula"},
    "C41": {"ngc": "Mel 25",  "ra": 66.75,  "dec": 15.87, "mag": 0.5, "size": 330, "const": "Tau", "type": "OC", "en": "Hyades"},
    "C99": {"ngc": "Coalsack","ra": 193.25, "dec": -63.0, "mag": 3.0, "size": 400, "const": "Cru", "type": "NB", "en": "Coalsack Dark Nebula"},
}

TYPE_MAP = {
    "G": "GX", "GGroup": "GX", "GPair": "GX", "GTrpl": "GX",
    "OCl": "OC", "Cl+N": "OC", "*Ass": "OC",
    "GCl": "GC",
    "PN": "PN",
    "HII": "NB", "EmN": "NB", "RfN": "NB", "Neb": "NB", "SNR": "NB", "DrkN": "NB",
}


def parse_ra(s):
    if not s or ":" not in s:
        return None
    h, m, sec = s.split(":")
    return (float(h) + float(m) / 60.0 + float(sec) / 3600.0) * 15.0


def parse_dec(s):
    if not s or ":" not in s:
        return None
    sign = -1.0 if s.startswith("-") else 1.0
    parts = s.lstrip("+-").split(":")
    return sign * (float(parts[0]) + float(parts[1]) / 60.0 + float(parts[2]) / 3600.0)


def fmt_ngc_id(raw):
    import re
    m = re.match(r"^(NGC|IC)0*(\d+)(.*)$", raw)
    if m:
        return f"{m.group(1)}{m.group(2)}{m.group(3)}"
    return raw


def est_max_bortle(mag, size_arcmin, dso_type):
    if mag <= 4.5 and dso_type in ("OC", "GC"):
        return 8
    if mag <= 6.2 and dso_type in ("OC", "GC"):
        return 6
    if mag <= 7.5 and dso_type in ("OC", "GC", "PN"):
        return 5
    if mag <= 8.8:
        return 4
    if mag <= 10.2:
        return 3
    return 2


def main():
    existing_dsos = json.load(open(DSOS_MAIN, encoding="utf-8"))
    existing_ids = {d["id"] for d in existing_dsos}

    by_name = {}
    for path in (SRC_NGC, SRC_ADD):
        with open(path, encoding="utf-8") as f:
            reader = csv.DictReader(f, delimiter=";")
            for row in reader:
                by_name[row["Name"].strip()] = row

    out = []
    used_openngc_keys = set()

    # 1. Build ALL 109 Caldwell objects (C1..C109)
    caldwell_found = 0
    for cid, key, zh_name in CALDWELL_LIST:
        row = by_name.get(key)
        if row:
            used_openngc_keys.add(key)
            ra = parse_ra(row["RA"])
            dec = parse_dec(row["Dec"])
            dso_type = TYPE_MAP.get(row["Type"], "NB")
            v_str = row.get("V-Mag") or row.get("B-Mag") or ""
            mag = float(v_str) if v_str else (6.5 if dso_type in ("OC", "NB") else 10.0)
            maj_str = row.get("MajAx") or ""
            size = round(float(maj_str), 1) if maj_str else 10.0
            common = (row.get("Common names") or "").split(",")[0].strip()
            ngc_clean = fmt_ngc_id(key)
            en_name = f"{common} ({ngc_clean})" if common else ngc_clean
            const = row.get("Const") or ""
        else:
            fb = CALDWELL_FALLBACK[cid]
            ra, dec, mag, size, const, dso_type = fb["ra"], fb["dec"], fb["mag"], fb["size"], fb["const"], fb["type"]
            ngc_clean = fb["ngc"]
            en_name = f"{fb['en']} ({ngc_clean})"

        caldwell_found += 1
        out.append({
            "id": cid,
            "caldwell": cid,
            "ngc": ngc_clean,
            "catalog": "caldwell",
            "nameZh": zh_name,
            "nameEn": en_name,
            "type": dso_type,
            "ra": round(ra, 4),
            "dec": round(dec, 4),
            "mag": round(mag, 2),
            "sizeArcmin": size,
            "const": const,
            "maxBortle": est_max_bortle(mag, size, dso_type),
        })

    # 2. Build observable bright NGC objects (V-Mag <= 11.5, excluding Messier & Caldwell duplicates)
    ngc_added = 0
    for key, row in by_name.items():
        if not key.startswith("NGC") or " " in key:
            continue
        if key in used_openngc_keys:
            continue
        if row.get("M"):  # Already covered by Messier in dsos.json
            continue
        dso_type = TYPE_MAP.get(row["Type"])
        if not dso_type:
            continue
        v_str = row.get("V-Mag") or ""
        if not v_str:
            continue
        try:
            mag = float(v_str)
        except ValueError:
            continue
        if mag > 11.5:
            continue
        ra = parse_ra(row["RA"])
        dec = parse_dec(row["Dec"])
        if ra is None or dec is None:
            continue

        ngc_clean = fmt_ngc_id(key)
        if ngc_clean in existing_ids:
            continue
        maj_str = row.get("MajAx") or ""
        size = round(float(maj_str), 1) if maj_str else 3.0
        common = (row.get("Common names") or "").split(",")[0].strip()
        type_zh = {"GX": "星系", "OC": "疏散星團", "GC": "球狀星團", "PN": "行星狀星雲", "NB": "星雲"}.get(dso_type, "深空天體")

        out.append({
            "id": ngc_clean,
            "ngc": ngc_clean,
            "catalog": "ngc",
            "nameZh": f"{ngc_clean} {type_zh}",
            "nameEn": common or ngc_clean,
            "type": dso_type,
            "ra": round(ra, 4),
            "dec": round(dec, 4),
            "mag": round(mag, 2),
            "sizeArcmin": size,
            "const": row.get("Const") or "",
            "maxBortle": est_max_bortle(mag, size, dso_type),
        })
        ngc_added += 1

    # Sort: Caldwell C1..C109 first, then NGC brightest first
    out.sort(key=lambda x: (0 if x["catalog"] == "caldwell" else 1, int(x["id"][1:]) if x["catalog"] == "caldwell" else x["mag"]))

    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))

    sz_kb = os.path.getsize(OUT_JSON) / 1024
    print(f"OPENNGC_BUILD_OK: caldwell={caldwell_found}, ngc_bright={ngc_added}, total={len(out)}, size={sz_kb:.1f}KB")


if __name__ == "__main__":
    main()
