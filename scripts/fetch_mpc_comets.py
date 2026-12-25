#!/usr/bin/env python3
"""
scripts/fetch_mpc_comets.py — Download & parse official IAU Minor Planet Center (MPC)
CometEls.txt observable comets orbital elements into offline data/comets.json.

Source: https://minorplanetcenter.net/iau/MPCORB/CometEls.txt
"""

import argparse
import json
import math
import os
import re
import urllib.request
from datetime import datetime, timezone

MPC_URL = "https://minorplanetcenter.net/iau/MPCORB/CometEls.txt"

# Curated Traditional Chinese names for famous periodic & recent bright comets
EXACT_ZH_NAMES = {
    "1P": "哈雷彗星",
    "2P": "恩克彗星",
    "6P": "達雷斯特彗星",
    "9P": "坦普爾一號彗星",
    "10P": "坦普爾二號彗星",
    "12P": "龐士-布魯克斯彗星",
    "13P": "奧伯斯彗星",
    "19P": "包瑞利彗星",
    "21P": "賈科比尼-津納彗星",
    "22P": "科普夫彗星",
    "24P": "紹馬斯彗星",
    "29P": "施瓦斯曼-瓦赫曼一號彗星",
    "45P": "本田-姆爾科斯-帕伊杜莎科娃彗星",
    "46P": "維爾塔寧彗星",
    "55P": "坦普爾-塔特爾彗星",
    "62P": "紫金山一號彗星",
    "67P": "丘留莫夫-格拉西緬科彗星",
    "73P": "施瓦斯曼-瓦赫曼三號彗星",
    "81P": "懷爾德二號彗星",
    "103P": "哈特雷二號彗星",
    "109P": "斯威夫特-塔特爾彗星",
    "122P": "德維科彗星",
    "144P": "串田彗星",
    "C/1995 O1": "海爾-波普彗星",
    "C/2020 F3": "尼歐懷茲彗星",
    "C/2022 E3": "ZTF 綠色彗星",
    "C/2023 A3": "紫金山-阿特拉斯彗星",
    "C/2024 G3": "阿特拉斯大彗星",
    "C/2024 S1": "阿特拉斯掠日彗星",
}

SURVEY_ZH_MAP = [
    ("Tsuchinshan-ATLAS", "紫金山-阿特拉斯"),
    ("Tsuchinshan", "紫金山"),
    ("PANSTARRS", "泛星"),
    ("ATLAS", "阿特拉斯"),
    ("Lemmon", "萊蒙"),
    ("LINEAR", "林尼爾"),
    ("Catalina", "卡特琳娜"),
    ("NEOWISE", "尼歐懷茲"),
    ("Spacewatch", "太空監視"),
    ("SWAN", "天鵝"),
    ("ZTF", "ZTF"),
    ("Borisov", "鮑里索夫"),
    ("Leonard", "倫納德"),
    ("Nishimura", "西村"),
    ("Iwamoto", "岩本"),
    ("Lovejoy", "洛夫喬伊"),
    ("McNaught", "麥克諾特"),
    ("Machholz", "馬克霍爾茲"),
    ("Halley", "哈雷"),
    ("Encke", "恩克"),
    ("Hale-Bopp", "海爾-波普"),
    ("Pons-Brooks", "龐士-布魯克斯"),
    ("Olbers", "奧伯斯"),
    ("Wirtanen", "維爾塔寧"),
    ("Hartley", "哈特雷"),
    ("Shoemaker-Levy", "舒梅克-李維"),
]


def ymd_to_jd(year: int, month: int, day_float: float) -> float:
    y, m = year, month
    if m <= 2:
        y -= 1
        m += 12
    a = y // 100
    b = 2 - a + a // 4
    return (
        math.floor(365.25 * (y + 4716))
        + math.floor(30.6001 * (m + 1))
        + day_float
        + b
        - 1524.5
    )


def translate_comet_zh(desig: str, full_name: str) -> str:
    # Exact designation match first (e.g. 1P, 12P, C/2023 A3)
    base_desig = desig.split("-")[0].strip()
    if base_desig in EXACT_ZH_NAMES:
        return f"{desig} {EXACT_ZH_NAMES[base_desig]}"
    if desig in EXACT_ZH_NAMES:
        return f"{desig} {EXACT_ZH_NAMES[desig]}"

    m = re.search(r"\(([^)]+)\)", full_name)
    if m:
        paren = m.group(1)
        for en_key, zh_val in SURVEY_ZH_MAP:
            if en_key.lower() in paren.lower():
                return f"{desig} ({zh_val})"
    return full_name


def parse_mpc_comet_lines(lines):
    comets = []
    seen = set()
    for raw in lines:
        if len(raw) < 105:
            continue
        yr_str = raw[14:18].strip()
        if not yr_str.isdigit():
            continue
        try:
            year = int(yr_str)
            month = int(raw[19:21].strip())
            day = float(raw[22:29].strip())
            q = float(raw[30:39].strip())
            e = float(raw[41:49].strip())
            omega = float(raw[51:59].strip())
            node = float(raw[61:69].strip())
            inc = float(raw[71:79].strip())
            h_str = raw[91:95].strip()
            g_str = raw[96:100].strip()
            h_mag = float(h_str) if h_str else 12.0
            g_slope = float(g_str) if g_str else 4.0
        except ValueError:
            continue

        if q <= 0 or e < 0:
            continue

        full_name = raw[102:158].strip()
        if not full_name:
            continue

        # Extract short designation (e.g. "1P", "C/2023 A3", "P/2024 O2")
        desig_match = re.match(r"^([0-9]+[PD]/[A-Za-z0-9-]+|[CPDAXI]/[0-9]{4}\s+[A-Z0-9-]+|[0-9]+[PD])", full_name)
        if desig_match:
            desig = desig_match.group(1).strip()
            if "/" in desig and re.match(r"^[0-9]+[PD]/", desig):
                desig = desig.split("/")[0]
        else:
            desig = full_name.split("(")[0].strip() or raw[0:12].strip()

        uid = re.sub(r"[^A-Za-z0-9/_-]+", "_", desig)
        if uid in seen:
            uid = f"{uid}_{len(comets)}"
        seen.add(uid)

        t_peri_jd = round(ymd_to_jd(year, month, day), 5)
        peri_iso = f"{year:04d}-{month:02d}-{int(day):02d}"
        name_zh = translate_comet_zh(desig, full_name)

        comets.append(
            {
                "id": uid,
                "desig": desig,
                "nameEn": full_name,
                "nameZh": name_zh,
                "tPeriJD": t_peri_jd,
                "periDate": peri_iso,
                "q": round(q, 6),
                "e": round(e, 6),
                "omega": round(omega, 4),
                "node": round(node, 4),
                "inc": round(inc, 4),
                "H": round(h_mag, 2),
                "G": round(g_slope, 2),
            }
        )

    # Sort by perihelion year descending near current era, then brighter H
    comets.sort(key=lambda c: (abs(c["tPeriJD"] - 2461400.0), c["H"]))
    return comets


def main():
    parser = argparse.ArgumentParser(description="Fetch & parse IAU MPC CometEls.txt into data/comets.json")
    parser.add_argument("--input", help="Optional local CometEls.txt path instead of live download")
    parser.add_argument("--output", default=os.path.join(os.path.dirname(__file__), "..", "data", "comets.json"))
    args = parser.parse_args()

    if args.input:
        with open(args.input, "r", encoding="utf-8", errors="replace") as f:
            lines = f.readlines()
    else:
        req = urllib.request.Request(MPC_URL, headers={"User-Agent": "LocalSkyMap-CometSync/1.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            lines = resp.read().decode("utf-8", errors="replace").splitlines()

    comets = parse_mpc_comet_lines(lines)
    if len(comets) < 50:
        raise SystemExit(f"Parsed too few comets ({len(comets)}); aborting write.")

    payload = {
        "source": "IAU Minor Planet Center (CometEls.txt)",
        "sourceUrl": MPC_URL,
        "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "count": len(comets),
        "comets": comets,
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    with open(args.output, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    size_kb = os.path.getsize(args.output) / 1024.0
    print(f"Wrote {len(comets)} MPC comets to {args.output} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
