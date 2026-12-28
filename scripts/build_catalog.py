#!/usr/bin/env python3
"""
Builds compact offline astronomical catalogs for LocalSkyMap
from open-source celestial datasets (d3-celestial, BSD-3-Clause).

Outputs inside data/:
  - stars.json          : ~9,000+ stars up to mag 6.8 + bilingual bright star names
  - constellations.json : 88 IAU constellations with bilingual names and line segments
  - milkyway.json       : Simplified layered Milky Way contour polygons
  - dsos.json           : Curated naked-eye / binocular deep-sky objects
"""

import json
import math
import os
import urllib.request

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
os.makedirs(DATA_DIR, exist_ok=True)

RAW_BASE = "https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data"

# Traditional Chinese names for major bright stars (keyed by HIP ID)
BRIGHT_STAR_ZH = {
    32349: ("天狼星", "Sirius"),
    30438: ("老人星", "Canopus"),
    71683: ("南門二", "Alpha Centauri"),
    69673: ("大角星", "Arcturus"),
    91262: ("織女星", "Vega"),
    24608: ("五車二", "Capella"),
    24436: ("參宿七", "Rigel"),
    37279: ("南河三", "Procyon"),
    7588: ("水委一", "Achernar"),
    27989: ("參宿四", "Betelgeuse"),
    68702: ("馬腹一", "Hadar"),
    97649: ("牛郎星", "Altair"),
    60718: ("十字架二", "Acrux"),
    21421: ("畢宿五", "Aldebaran"),
    65474: ("角宿一", "Spica"),
    80763: ("心宿二", "Antares"),
    37826: ("北河三", "Pollux"),
    113368: ("北落師門", "Fomalhaut"),
    102098: ("天津四", "Deneb"),
    62434: ("十字架三", "Mimosa"),
    49669: ("軒轅十四", "Regulus"),
    33579: ("弧矢七", "Adhara"),
    36850: ("北河二", "Castor"),
    61084: ("十字架一", "Gacrux"),
    85927: ("尾宿八", "Shaula"),
    25336: ("參宿五", "Bellatrix"),
    25428: ("五車五", "Elnath"),
    45238: ("南船五", "Miaplacidus"),
    26311: ("參宿二", "Alnilam"),
    109268: ("鶴一", "Alnair"),
    62956: ("玉衡", "Alioth"),
    15863: ("天船三", "Mirfak"),
    54061: ("天樞", "Dubhe"),
    57632: ("五帝座一", "Denebola"),
    26727: ("參宿一", "Alnitak"),
    34444: ("弧矢一", "Wezen"),
    86228: ("尾宿五", "Sargas"),
    90185: ("箕宿三", "Kaus Australis"),
    41037: ("天社一", "Avior"),
    67301: ("搖光", "Alkaid"),
    28360: ("五車三", "Menkalinan"),
    82273: ("三角形α", "Atria"),
    31681: ("井宿三", "Alhena"),
    100751: ("孔雀十一", "Peacock"),
    46390: ("星宿一", "Alphard"),
    9884: ("婁宿三", "Hamal"),
    11767: ("北極星", "Polaris"),
    53910: ("天璇", "Merak"),
    58001: ("天璣", "Phecda"),
    59774: ("天權", "Megrez"),
    65378: ("開陽", "Mizar"),
    25930: ("參宿三", "Mintaka"),
    27366: ("參宿六", "Saiph"),
    30324: ("軍市一", "Mirzam"),
    677: ("壁宿二", "Alpheratz"),
    5447: ("奎宿九", "Mirach"),
    9640: ("天大將軍一", "Almach"),
    746: ("王良四", "Caph"),
    3179: ("王良一", "Schedar"),
    4427: ("策", "Tsih"),
    6686: ("閣道三", "Ruchbah"),
    14576: ("大陵五", "Algol"),
    17702: ("昴宿六", "Alcyone"),
    24845: ("廁一", "Arneb"),
    44816: ("天記", "Suhail"),
    42913: ("天社三", "Alsephina"),
    50583: ("軒轅十二", "Algieba"),
    59803: ("軫宿一", "Gienah"),
    63608: ("常陳一", "Cor Caroli"),
    72607: ("北極二", "Kochab"),
    76267: ("貫索四", "Alphecca"),
    78401: ("房宿四", "Dschubba"),
    81266: ("心宿一", "Alniyat"),
    86032: ("候", "Rasalhague"),
    87833: ("天棓四", "Eltanin"),
    92855: ("斗宿四", "Nunki"),
    95947: ("輦道增七", "Albireo"),
    100453: ("天津一", "Sadr"),
    104732: ("天津九", "Gienah Cygni"),
    107315: ("危宿三", "Enif"),
    113881: ("室宿二", "Scheat"),
    113963: ("室宿一", "Markab"),
    1067: ("壁宿一", "Algenib"),
    2081: ("火鳥六", "Ankaa"),
    3419: ("土司空", "Diphda"),
    14135: ("天囷一", "Menkar"),
    48002: ("海石一", "Aspidiske"),
    54872: ("太微右垣五", "Zosma"),
    63125: ("東次相", "Vindemiatrix"),
    72622: ("氐宿一", "Zubenelgenubi"),
    74785: ("氐宿四", "Zubeneschamali"),
    77070: ("蜀", "Unukalhai"),
    84012: ("天市右垣十一", "Sabik"),
    85670: ("天棓三", "Rastaban"),
    91971: ("漸台二", "Sheliak"),
    93747: ("漸台三", "Sulafat"),
    97278: ("河鼓三", "Tarazed"),
    105199: ("天鉤五", "Alderamin"),
    109074: ("虛宿一", "Sadalmelik"),
    106278: ("危宿一", "Sadalsuud"),
    112158: ("離宮四", "Matar"),
}

# Traditional Chinese names for all 88 IAU constellations
CONSTELLATION_ZH = {
    "And": "仙女座", "Ant": "唧筒座", "Aps": "天燕座", "Aql": "天鷹座",
    "Aqr": "寶瓶座", "Ara": "天壇座", "Ari": "白羊座", "Aur": "御夫座",
    "Boo": "牧夫座", "CMa": "大犬座", "CMi": "小犬座", "CVn": "獵犬座",
    "Cae": "雕具座", "Cam": "鹿豹座", "Cap": "摩羯座", "Car": "船底座",
    "Cas": "仙后座", "Cen": "半人馬座", "Cep": "仙王座", "Cet": "鯨魚座",
    "Cha": "蝘蜓座", "Cir": "圓規座", "Cnc": "巨蟹座", "Col": "天鴿座",
    "Com": "后髮座", "CrA": "南冕座", "CrB": "北冕座", "Crt": "巨爵座",
    "Cru": "南十字座", "Crv": "烏鴉座", "Cyg": "天鵝座", "Del": "海豚座",
    "Dor": "劍魚座", "Dra": "天龍座", "Equ": "小馬座", "Eri": "波江座",
    "For": "天爐座", "Gem": "雙子座", "Gru": "天鶴座", "Her": "武仙座",
    "Hor": "時鐘座", "Hya": "長蛇座", "Hyi": "水蛇座", "Ind": "印第安座",
    "LMi": "小獅座", "Lac": "蝎虎座", "Leo": "獅子座", "Lep": "天兔座",
    "Lib": "天秤座", "Lup": "豺狼座", "Lyn": "天貓座", "Lyr": "天琴座",
    "Men": "山案座", "Mic": "顯微鏡座", "Mon": "麒麟座", "Mus": "蒼蠅座",
    "Nor": "矩尺座", "Oct": "南極座", "Oph": "蛇夫座", "Ori": "獵戶座",
    "Pav": "孔雀座", "Peg": "飛馬座", "Per": "英仙座", "Phe": "鳳凰座",
    "Pic": "繪架座", "PsA": "南魚座", "Psc": "雙魚座", "Pup": "船尾座",
    "Pyx": "羅盤座", "Ret": "網罟座", "Scl": "玉夫座", "Sco": "天蠍座",
    "Sct": "盾牌座", "Ser": "巨蛇座", "Sex": "六分儀座", "Sge": "天箭座",
    "Sgr": "人馬座", "Tau": "金牛座", "Tel": "望遠鏡座", "TrA": "南三角座",
    "Tri": "三角座", "Tuc": "杜鵑座", "UMa": "大熊座", "UMi": "小熊座",
    "Vel": "船帆座", "Vir": "室女座", "Vol": "飛魚座", "Vul": "狐狸座",
}

# Curated naked-eye and bright binocular DSOs with visual Bortle visibility ceiling
CURATED_DSOS = [
    {"id": "M45", "nameZh": "昴宿星團（七姊妹）", "nameEn": "Pleiades", "type": "OC", "ra": 56.75, "dec": 24.12, "mag": 1.6, "sizeArcmin": 110, "maxBortle": 8, "const": "Tau", "desc": "冬季最耀眼疏散星團，市區邊緣亦可見數粒亮星，暗空下可見七姊妹星群與淡淡星雲。"},
    {"id": "M31", "nameZh": "仙女座大星系", "nameEn": "Andromeda Galaxy", "type": "GX", "ra": 10.685, "dec": 41.269, "mag": 3.4, "sizeArcmin": 178, "maxBortle": 6, "const": "And", "desc": "距離地球約 250 萬光年，係肉眼可見最遙遠嘅螺旋星系；Bortle 5 以下清晰呈橢圓霧斑。"},
    {"id": "M42", "nameZh": "獵戶座大星雲", "nameEn": "Orion Nebula", "type": "NB", "ra": 83.822, "dec": -5.391, "mag": 4.0, "sizeArcmin": 85, "maxBortle": 7, "const": "Ori", "desc": "位於獵戶座寶劍中央嘅恆星誕生區，肉眼睇似一粒朦朧嘅星點。"},
    {"id": "M44", "nameZh": "鬼宿星團（蜂巢星團）", "nameEn": "Beehive Cluster", "type": "OC", "ra": 130.10, "dec": 19.67, "mag": 3.7, "sizeArcmin": 95, "maxBortle": 6, "const": "Cnc", "desc": "巨蟹座中心嘅大型疏散星團，古稱「積屍氣」，郊區暗空下肉眼似一團銀霧。"},
    {"id": "M7", "nameZh": "托勒密星團", "nameEn": "Ptolemy Cluster", "type": "OC", "ra": 268.46, "dec": -34.79, "mag": 3.3, "sizeArcmin": 80, "maxBortle": 6, "const": "Sco", "desc": "位於天蠍座尾刺附近嘅璀璨疏散星團，夏季南方夜空極易用肉眼辨認。"},
    {"id": "M6", "nameZh": "蝴蝶星團", "nameEn": "Butterfly Cluster", "type": "OC", "ra": 265.08, "dec": -32.25, "mag": 4.2, "sizeArcmin": 25, "maxBortle": 5, "const": "Sco", "desc": "鄰近 M7 嘅疏散星團，雙筒鏡下呈現展翅蝴蝶形狀。"},
    {"id": "M8", "nameZh": "礁湖星雲", "nameEn": "Lagoon Nebula", "type": "NB", "ra": 270.92, "dec": -24.38, "mag": 4.6, "sizeArcmin": 90, "maxBortle": 4, "const": "Sgr", "desc": "人馬座銀河中心方向嘅大型發射星雲，暗空下肉眼可見明顯雲霧亮斑。"},
    {"id": "M24", "nameZh": "人馬座恆星雲", "nameEn": "Sagittarius Star Cloud", "type": "SC", "ra": 274.23, "dec": -18.55, "mag": 4.6, "sizeArcmin": 90, "maxBortle": 4, "const": "Sgr", "desc": "穿過銀河塵埃帶望見嘅遙遠恆星群，係夏季銀河最耀眼嘅亮斑之一。"},
    {"id": "M13", "nameZh": "武仙座大球狀星團", "nameEn": "Hercules Globular Cluster", "type": "GC", "ra": 250.423, "dec": 36.460, "mag": 5.8, "sizeArcmin": 20, "maxBortle": 4, "const": "Her", "desc": "北天最著名球狀星團，聚集數十萬顆古老恆星，Bortle 3–4 以下可用肉眼餘光發現。"},
    {"id": "M22", "nameZh": "人馬座球狀星團", "nameEn": "Sagittarius Cluster", "type": "GC", "ra": 279.100, "dec": -23.905, "mag": 5.1, "sizeArcmin": 32, "maxBortle": 4, "const": "Sgr", "desc": "比 M13 更亮更大嘅球狀星團，位於茶壺頂蓋東北側。"},
    {"id": "M33", "nameZh": "三角座星系", "nameEn": "Triangulum Galaxy", "type": "GX", "ra": 23.462, "dec": 30.660, "mag": 5.7, "sizeArcmin": 70, "maxBortle": 3, "const": "Tri", "desc": "本星系群第三大星系，係測試 Bortle 1–3 極致暗空視力嘅經典指標天體。"},
    {"id": "M35", "nameZh": "雙子座疏散星團", "nameEn": "M35 Cluster", "type": "OC", "ra": 92.22, "dec": 24.33, "mag": 5.1, "sizeArcmin": 28, "maxBortle": 4, "const": "Gem", "desc": "雙子座腳部嘅富集疏散星團，冬季暗空下肉眼隱約可見微光。"},
    {"id": "M41", "nameZh": "大犬座星團", "nameEn": "Little Beehive", "type": "OC", "ra": 101.50, "dec": -20.73, "mag": 4.5, "sizeArcmin": 38, "maxBortle": 5, "const": "CMa", "desc": "位於天狼星正南方約 4 度，係絕佳嘅冬季郊區肉眼目標。"},
    {"id": "M47", "nameZh": "船尾座星團", "nameEn": "M47 Cluster", "type": "OC", "ra": 114.15, "dec": -14.48, "mag": 4.4, "sizeArcmin": 30, "maxBortle": 5, "const": "Pup", "desc": "由多顆亮藍白星組成嘅疏散星團，暗空下呈微弱霧斑。"},
    {"id": "M34", "nameZh": "英仙座星團", "nameEn": "Spiral Cluster", "type": "OC", "ra": 40.53, "dec": 42.76, "mag": 5.2, "sizeArcmin": 35, "maxBortle": 4, "const": "Per", "desc": "位於大陵五與天大將軍一之間嘅疏散星團。"},
    {"id": "M39", "nameZh": "天鵝座星團", "nameEn": "M39 Cluster", "type": "OC", "ra": 322.95, "dec": 48.43, "mag": 4.6, "sizeArcmin": 32, "maxBortle": 5, "const": "Cyg", "desc": "位於天津四東北方嘅大型疏散星團。"},
    {"id": "NGC869", "nameZh": "英仙座雙星團", "nameEn": "Double Cluster", "type": "OC", "ra": 35.10, "dec": 57.13, "mag": 3.7, "sizeArcmin": 60, "maxBortle": 6, "const": "Per", "desc": "英仙座與仙后座之間嘅一對華麗星團（NGC 869 & 884），郊區肉眼清晰可見雙亮斑。"},
    {"id": "Mel25", "nameZh": "畢宿星團", "nameEn": "Hyades", "type": "OC", "ra": 66.75, "dec": 15.87, "mag": 0.5, "sizeArcmin": 330, "maxBortle": 9, "const": "Tau", "desc": "距離最近嘅大型疏散星團，與前景嘅畢宿五組成金牛座 V 字牛頭。"},
    {"id": "Mel111", "nameZh": "后髮座星團", "nameEn": "Coma Star Cluster", "type": "OC", "ra": 186.25, "dec": 26.00, "mag": 1.8, "sizeArcmin": 275, "maxBortle": 6, "const": "Com", "desc": "春季夜空一片鬆散閃耀嘅星群，橫跨約 4.5 度。"},
    {"id": "NGC5139", "nameZh": "半人馬座 ω 星團", "nameEn": "Omega Centauri", "type": "GC", "ra": 201.697, "dec": -47.480, "mag": 3.7, "sizeArcmin": 55, "maxBortle": 6, "const": "Cen", "desc": "銀河系最大最亮嘅球狀星團（逾千萬顆星）；喺香港春季南方低空亦有機會一睹真容！"},
    {"id": "NGC3372", "nameZh": "船底座大星雲", "nameEn": "Carina Nebula", "type": "NB", "ra": 161.265, "dec": -59.868, "mag": 3.0, "sizeArcmin": 120, "maxBortle": 6, "const": "Car", "desc": "南天最壯觀嘅巨型發射星雲之一，比獵戶座大星雲更龐大明亮。"},
    {"id": "NGC4755", "nameZh": "珠寶盒星團", "nameEn": "Jewel Box Cluster", "type": "OC", "ra": 193.41, "dec": -60.36, "mag": 4.2, "sizeArcmin": 10, "maxBortle": 5, "const": "Cru", "desc": "位於南十字座十字架三旁嘅多彩疏散星團。"},
    {"id": "NGC104", "nameZh": "杜鵑座 47", "nameEn": "47 Tucanae", "type": "GC", "ra": 6.024, "dec": -72.081, "mag": 4.0, "sizeArcmin": 44, "maxBortle": 6, "const": "Tuc", "desc": "全天第二亮嘅球狀星團，鄰近小麥哲倫星系。"},
    {"id": "LMC", "nameZh": "大麥哲倫星系", "nameEn": "Large Magellanic Cloud", "type": "GX", "ra": 80.894, "dec": -69.756, "mag": 0.9, "sizeArcmin": 650, "maxBortle": 6, "const": "Dor", "desc": "銀河系最大衛星星系之一，南半球夜空如一片獨立雲朵般清晰可見。"},
    {"id": "SMC", "nameZh": "小麥哲倫星系", "nameEn": "Small Magellanic Cloud", "type": "GX", "ra": 13.187, "dec": -72.829, "mag": 2.7, "sizeArcmin": 320, "maxBortle": 5, "const": "Tuc", "desc": "銀河系另一顆矮衛星星系，南半球暗空下十分顯眼。"},
    {"id": "IC2602", "nameZh": "南昴宿星團", "nameEn": "Southern Pleiades", "type": "OC", "ra": 160.74, "dec": -64.40, "mag": 1.9, "sizeArcmin": 50, "maxBortle": 7, "const": "Car", "desc": "南天船底座嘅明亮疏散星團，由數十顆藍白色恆星組成。"},
    {"id": "M5", "nameZh": "巨蛇座球狀星團", "nameEn": "M5 Cluster", "type": "GC", "ra": 229.638, "dec": 2.081, "mag": 5.6, "sizeArcmin": 23, "maxBortle": 3, "const": "Ser", "desc": "北半球最亮嘅球狀星團之一，極暗夜空下可用肉眼挑戰。"},
    {"id": "M3", "nameZh": "獵犬座球狀星團", "nameEn": "M3 Cluster", "type": "GC", "ra": 205.548, "dec": 28.377, "mag": 6.2, "sizeArcmin": 18, "maxBortle": 3, "const": "CVn", "desc": "位於大角星與常陳一之間嘅大型球狀星團。"},
    {"id": "M81", "nameZh": "波德星系", "nameEn": "Bode's Galaxy", "type": "GX", "ra": 148.888, "dec": 69.065, "mag": 6.9, "sizeArcmin": 27, "maxBortle": 2, "const": "UMa", "desc": "大熊座嘅經典螺旋星系，極致暗空下係進階肉眼極限挑戰目標。"},
    {"id": "Cr399", "nameZh": "衣架星群", "nameEn": "Coat Hanger (Brocchi's Cluster)", "type": "OC", "ra": 291.35, "dec": 20.18, "mag": 3.6, "sizeArcmin": 60, "maxBortle": 5, "const": "Vul", "desc": "夏季大三角內嘅著名星群，暗空下肉眼可見霧斑，雙筒鏡下宛如衣架。"},
]


def fetch_json(filename):
    url = f"{RAW_BASE}/{filename}"
    print(f"Downloading {url} ...")
    req = urllib.request.Request(url, headers={"User-Agent": "LocalSkyMap-Builder/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def lon_to_ra(lon):
    """Convert d3-celestial longitude (-180..180) to Right Ascension (0..360)."""
    ra = lon % 360.0
    if ra < 0:
        ra += 360.0
    return round(ra, 4)


def build_stars(raw_stars_8=None):
    raw_stars = raw_stars_8 if raw_stars_8 is not None else fetch_json("stars.8.json")
    raw_names = fetch_json("starnames.json")

    stars = []
    names = {}

    for feat in raw_stars.get("features", []):
        props = feat.get("properties", {})
        mag = props.get("mag")
        if mag is None or mag > 6.85:
            continue

        coords = feat["geometry"]["coordinates"]
        ra = lon_to_ra(coords[0])
        dec = round(coords[1], 4)
        hip = int(feat.get("id", 0))
        bv_raw = props.get("bv")
        try:
            bv = round(float(bv_raw), 2) if bv_raw not in (None, "") else 0.5
        except (ValueError, TypeError):
            bv = 0.5

        stars.append([hip, ra, dec, round(float(mag), 2), bv])

        # Attach bilingual names for notable stars
        hip_str = str(hip)
        if hip in BRIGHT_STAR_ZH:
            zh, en = BRIGHT_STAR_ZH[hip]
            entry = raw_names.get(hip_str, {})
            bayer = entry.get("bayer", "")
            con = entry.get("c", "")
            names[hip_str] = {"zh": zh, "en": en, "bayer": bayer, "c": con}
        elif hip_str in raw_names:
            entry = raw_names[hip_str]
            en = entry.get("name", "").strip()
            bayer = entry.get("bayer", "").strip()
            con = entry.get("c", "").strip()
            if en or (bayer and mag <= 6.5):
                names[hip_str] = {"zh": "", "en": en, "bayer": bayer, "c": con}

    # Sort brightest first so renderer can prioritize labels and early-exit if needed
    stars.sort(key=lambda s: s[3])

    out = {"epoch": "J2000", "magLimit": 6.85, "count": len(stars), "stars": stars, "names": names}
    out_path = os.path.join(DATA_DIR, "stars.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    size_kb = os.path.getsize(out_path) / 1024
    print(f"Wrote {out_path}: {len(stars)} stars, {len(names)} named entries ({size_kb:.1f} KB)")


def build_constellations():
    raw_meta = fetch_json("constellations.json")
    raw_lines = fetch_json("constellations.lines.json")

    lines_map = {}
    for feat in raw_lines.get("features", []):
        cid = feat.get("id")
        geom = feat.get("geometry", {})
        polylines = []
        if geom.get("type") == "MultiLineString":
            for line in geom.get("coordinates", []):
                pts = [[lon_to_ra(p[0]), round(p[1], 3)] for p in line]
                if len(pts) >= 2:
                    polylines.append(pts)
        elif geom.get("type") == "LineString":
            pts = [[lon_to_ra(p[0]), round(p[1], 3)] for p in geom.get("coordinates", [])]
            if len(pts) >= 2:
                polylines.append(pts)
        lines_map[cid] = polylines

    constellations = []
    for feat in raw_meta.get("features", []):
        cid = feat.get("id")
        props = feat.get("properties", {})
        coords = feat["geometry"]["coordinates"]
        en_name = props.get("en") or props.get("name") or cid
        zh_name = CONSTELLATION_ZH.get(cid, props.get("zh") or en_name)
        constellations.append({
            "id": cid,
            "en": en_name,
            "zh": zh_name,
            "ra": lon_to_ra(coords[0]),
            "dec": round(coords[1], 3),
            "rank": int(props.get("rank", 2)),
            "lines": lines_map.get(cid, []),
        })

    out_path = os.path.join(DATA_DIR, "constellations.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(constellations, f, ensure_ascii=False, separators=(",", ":"))
    size_kb = os.path.getsize(out_path) / 1024
    print(f"Wrote {out_path}: {len(constellations)} constellations ({size_kb:.1f} KB)")


def simplify_ring(ring, min_step_deg=1.6):
    """Thin consecutive polygon vertices that are very close in spherical angle."""
    if len(ring) <= 6:
        return [[lon_to_ra(p[0]), round(p[1], 2)] for p in ring]
    kept = []
    prev = None
    for p in ring:
        ra = lon_to_ra(p[0])
        dec = round(p[1], 2)
        if prev is None:
            kept.append([ra, dec])
            prev = (ra, dec)
        else:
            dra = abs(ra - prev[0])
            if dra > 180:
                dra = 360 - dra
            ddec = abs(dec - prev[1])
            dist = math.hypot(dra * max(0.2, math.cos(math.radians(dec))), ddec)
            if dist >= min_step_deg:
                kept.append([ra, dec])
                prev = (ra, dec)
    if len(kept) < 3:
        return [[lon_to_ra(p[0]), round(p[1], 2)] for p in ring[:3]]
    return kept


def build_milkyway():
    raw_mw = fetch_json("mw.json")
    layers = []
    for idx, feat in enumerate(raw_mw.get("features", [])):
        layer_id = feat.get("id", f"ol{idx + 1}")
        geom = feat.get("geometry", {})
        polygons = []
        if geom.get("type") == "MultiPolygon":
            for poly in geom.get("coordinates", []):
                if poly and poly[0]:
                    ring = simplify_ring(poly[0], min_step_deg=1.8)
                    if len(ring) >= 4:
                        polygons.append(ring)
        elif geom.get("type") == "Polygon":
            coords = geom.get("coordinates", [])
            if coords and coords[0]:
                ring = simplify_ring(coords[0], min_step_deg=1.8)
                if len(ring) >= 4:
                    polygons.append(ring)
        layers.append({"id": layer_id, "level": idx + 1, "polygons": polygons})

    out_path = os.path.join(DATA_DIR, "milkyway.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump({"layers": layers}, f, ensure_ascii=False, separators=(",", ":"))
    size_kb = os.path.getsize(out_path) / 1024
    print(f"Wrote {out_path}: {len(layers)} layers ({size_kb:.1f} KB)")


# Traditional Chinese names for Messier catalog (M1..M110)
MESSIER_ZH = {
    "M1": ("蟹狀星雲", "Crab Nebula"),
    "M2": ("寶瓶座球狀星團", "M2 Globular"),
    "M3": ("獵犬座球狀星團", "M3 Globular"),
    "M4": ("天蠍座球狀星團", "Spider Globular"),
    "M5": ("巨蛇座球狀星團", "Rose Cluster"),
    "M6": ("蝴蝶星團", "Butterfly Cluster"),
    "M7": ("托勒密星團", "Ptolemy Cluster"),
    "M8": ("礁湖星雲", "Lagoon Nebula"),
    "M9": ("蛇夫座球狀星團 M9", "M9 Globular"),
    "M10": ("蛇夫座球狀星團 M10", "M10 Globular"),
    "M11": ("野鴨星團", "Wild Duck Cluster"),
    "M12": ("蛇夫座球狀星團 M12", "Gumball Globular"),
    "M13": ("武仙座大球狀星團", "Hercules Globular"),
    "M14": ("蛇夫座球狀星團 M14", "M14 Globular"),
    "M15": ("飛馬座球狀星團", "Great Pegasus Cluster"),
    "M16": ("鷹狀星雲", "Eagle Nebula"),
    "M17": ("奧米加星雲（天鵝星雲）", "Omega Nebula"),
    "M18": ("黑天鵝星團", "Black Swan Cluster"),
    "M19": ("蛇夫座球狀星團 M19", "M19 Globular"),
    "M20": ("三裂星雲", "Trifid Nebula"),
    "M21": ("人馬座疏散星團 M21", "Webb's Cross"),
    "M22": ("人馬座球狀星團", "Sagittarius Cluster"),
    "M23": ("人馬座疏散星團 M23", "M23 Cluster"),
    "M24": ("人馬座恆星雲", "Sagittarius Star Cloud"),
    "M25": ("人馬座疏散星團 M25", "M25 Cluster"),
    "M26": ("盾牌座疏散星團 M26", "M26 Cluster"),
    "M27": ("啞鈴星雲", "Dumbbell Nebula"),
    "M28": ("人馬座球狀星團 M28", "M28 Globular"),
    "M29": ("天鵝座冷卻塔星團", "Cooling Tower"),
    "M30": ("摩羯座球狀星團", "Jellyfish Cluster"),
    "M31": ("仙女座大星系", "Andromeda Galaxy"),
    "M32": ("仙女座衛星星系 M32", "M32 Galaxy"),
    "M33": ("三角座星系", "Triangulum Galaxy"),
    "M34": ("英仙座星團", "Spiral Cluster"),
    "M35": ("雙子座疏散星團", "Shoe-Buckle Cluster"),
    "M36": ("御夫座風車星團", "Pinwheel Cluster"),
    "M37": ("御夫座鹽椒星團", "Salt & Pepper Cluster"),
    "M38": ("御夫座海星星團", "Starfish Cluster"),
    "M39": ("天鵝座星團", "Pyramid Cluster"),
    "M40": ("溫納克 4 雙星", "Winnecke 4"),
    "M41": ("大犬座星團", "Little Beehive"),
    "M42": ("獵戶座大星雲", "Orion Nebula"),
    "M43": ("迪邁蘭星雲", "De Mairan's Nebula"),
    "M44": ("鬼宿星團（蜂巢星團）", "Beehive Cluster"),
    "M45": ("昴宿星團（七姊妹）", "Pleiades"),
    "M46": ("船尾座疏散星團 M46", "M46 Cluster"),
    "M47": ("船尾座疏散星團 M47", "M47 Cluster"),
    "M48": ("長蛇座疏散星團", "M48 Cluster"),
    "M49": ("室女座橢圓星系 M49", "M49 Galaxy"),
    "M50": ("心形星團", "Heart-Shaped Cluster"),
    "M51": ("渦狀星系", "Whirlpool Galaxy"),
    "M52": ("蝎子星團", "Scorpion Cluster"),
    "M53": ("后髮座球狀星團", "M53 Globular"),
    "M54": ("人馬座矮星系球狀星團", "M54 Globular"),
    "M55": ("幽靈球狀星團", "Specter Cluster"),
    "M56": ("天琴座球狀星團", "M56 Globular"),
    "M57": ("環狀星雲", "Ring Nebula"),
    "M58": ("室女座棒旋星系 M58", "M58 Galaxy"),
    "M59": ("室女座橢圓星系 M59", "M59 Galaxy"),
    "M60": ("室女座橢圓星系 M60", "M60 Galaxy"),
    "M61": ("膨脹螺旋星系", "Swelling Spiral"),
    "M62": ("蛇夫座球狀星團 M62", "Flickering Globular"),
    "M63": ("向日葵星系", "Sunflower Galaxy"),
    "M64": ("黑眼星系", "Black Eye Galaxy"),
    "M65": ("獅子座三星系 M65", "Leo Triplet M65"),
    "M66": ("獅子座三星系 M66", "Leo Triplet M66"),
    "M67": ("眼鏡蛇王星團", "King Cobra Cluster"),
    "M68": ("長蛇座球狀星團", "M68 Globular"),
    "M69": ("人馬座球狀星團 M69", "M69 Globular"),
    "M70": ("人馬座球狀星團 M70", "M70 Globular"),
    "M71": ("天箭座神仙魚星團", "Angelfish Cluster"),
    "M72": ("寶瓶座球狀星團 M72", "M72 Globular"),
    "M73": ("寶瓶座四合星群", "M73 Asterism"),
    "M74": ("幻影星系", "Phantom Galaxy"),
    "M75": ("人馬座球狀星團 M75", "M75 Globular"),
    "M76": ("小啞鈴星雲", "Little Dumbbell Nebula"),
    "M77": ("烏賊星系", "Cetus A / Squid Galaxy"),
    "M78": ("獵戶座反射星雲 M78", "Casper Nebula"),
    "M79": ("天兔座球狀星團", "M79 Globular"),
    "M80": ("天蠍座球狀星團 M80", "M80 Globular"),
    "M81": ("波德星系", "Bode's Galaxy"),
    "M82": ("雪茄星系", "Cigar Galaxy"),
    "M83": ("南風車星系", "Southern Pinwheel"),
    "M84": ("室女座透鏡星系 M84", "M84 Galaxy"),
    "M85": ("后髮座透鏡星系 M85", "M85 Galaxy"),
    "M86": ("室女座透鏡星系 M86", "M86 Galaxy"),
    "M87": ("室女座 A 星系（黑洞星系）", "Virgo A"),
    "M88": ("后髮座螺旋星系 M88", "M88 Galaxy"),
    "M89": ("室女座橢圓星系 M89", "M89 Galaxy"),
    "M90": ("室女座螺旋星系 M90", "M90 Galaxy"),
    "M91": ("后髮座棒旋星系 M91", "M91 Galaxy"),
    "M92": ("武仙座球狀星團 M92", "M92 Globular"),
    "M93": ("蝴蝶疏散星團 M93", "Critter Cluster"),
    "M94": ("貓眼星系", "Cat's Eye Galaxy"),
    "M95": ("獅子座棒旋星系 M95", "M95 Galaxy"),
    "M96": ("獅子座螺旋星系 M96", "M96 Galaxy"),
    "M97": ("貓頭鷹星雲", "Owl Nebula"),
    "M98": ("后髮座螺旋星系 M98", "M98 Galaxy"),
    "M99": ("聖凱瑟琳輪星系", "Coma Pinwheel"),
    "M100": ("鏡子星系", "Mirror Galaxy"),
    "M101": ("風車星系", "Pinwheel Galaxy"),
    "M102": ("紡錘星系", "Spindle Galaxy"),
    "M103": ("仙后座疏散星團 M103", "M103 Cluster"),
    "M104": ("闊邊帽星系", "Sombrero Galaxy"),
    "M105": ("獅子座橢圓星系 M105", "M105 Galaxy"),
    "M106": ("獵犬座螺旋星系 M106", "M106 Galaxy"),
    "M107": ("十字架球狀星團", "Crucifix Cluster"),
    "M108": ("衝浪板星系", "Surfboard Galaxy"),
    "M109": ("吸塵機星系", "Vacuum Cleaner Galaxy"),
    "M110": ("仙女座衛星星系 M110", "Edward Young Star"),
}


def build_deep_stars(raw_stars_8=None):
    """Build 15x15 deg spatial-indexed deep star catalog (6.85 < mag <= 8.5) for Binocular mode."""
    raw = raw_stars_8 if raw_stars_8 is not None else fetch_json("stars.8.json")
    max_mag = max(
        (float(f.get("properties", {}).get("mag", 0)) for f in raw.get("features", []) if f.get("properties", {}).get("mag") is not None),
        default=0.0,
    )
    if max_mag < 8.4:
        print(f"stars.8.json max mag is {max_mag:.2f}, fetching stars.14.json to reach 8.5 mag ...")
        raw = fetch_json("stars.14.json")

    cell_deg = 15
    cells = {}
    count = 0

    for feat in raw.get("features", []):
        props = feat.get("properties", {})
        mag = props.get("mag")
        if mag is None:
            continue
        mag = float(mag)
        if mag <= 6.85 or mag > 8.5:
            continue

        coords = feat["geometry"]["coordinates"]
        ra = lon_to_ra(coords[0])
        dec = coords[1]
        bv_raw = props.get("bv")
        try:
            bv = round(float(bv_raw), 2) if bv_raw not in (None, "") else 0.5
        except (ValueError, TypeError):
            bv = 0.5

        ra_bin = int(ra // cell_deg) % 24
        dec_bin = max(0, min(11, int((dec + 90.0) // cell_deg)))
        key = f"{ra_bin}_{dec_bin}"
        bucket = cells.setdefault(key, [])
        # Flat packed tuple: [ra, dec, mag, bv] with compact 2-decimal precision
        bucket.extend([round(ra, 2), round(dec, 2), round(mag, 2), bv])
        count += 1

    out = {
        "epoch": "J2000",
        "magMin": 6.85,
        "magMax": 8.5,
        "cellDeg": cell_deg,
        "count": count,
        "cells": cells,
    }
    out_path = os.path.join(DATA_DIR, "stars_deep.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    size_kb = os.path.getsize(out_path) / 1024
    print(f"Wrote {out_path}: {count} deep stars in {len(cells)} grid cells ({size_kb:.1f} KB)")


def _map_dso_type(raw_type):
    t = (raw_type or "").lower()
    if t in ("g", "gx", "s", "sd"):
        return "GX"
    if t in ("gc", "gg"):
        return "GC"
    if t in ("oc", "opn", "cl"):
        return "OC"
    if t in ("pn", "pl"):
        return "PN"
    if t in ("bn", "en", "rn", "snr", "dn", "nb"):
        return "NB"
    return "OC"


def build_dsos():
    by_id = {d["id"]: dict(d) for d in CURATED_DSOS}

    raw_messier = fetch_json("messier.json")
    for feat in raw_messier.get("features", []):
        props = feat.get("properties", {})
        raw_id = str(props.get("name") or feat.get("id") or "").replace(" ", "").strip()
        if raw_id.isdigit():
            mid = f"M{int(raw_id)}"
        elif raw_id.upper().startswith("M") and raw_id[1:].isdigit():
            mid = f"M{int(raw_id[1:])}"
        else:
            fid = str(feat.get("id") or "").replace(" ", "").strip()
            mid = f"M{int(fid)}" if fid.isdigit() else fid
        if not mid or mid in by_id:
            continue

        coords = feat["geometry"]["coordinates"]
        ra = lon_to_ra(coords[0])
        dec = round(coords[1], 3)
        try:
            mag = round(float(props.get("mag", 8.5)), 1)
        except (ValueError, TypeError):
            mag = 8.5

        dim_raw = str(props.get("dim") or "10").split("x")[0].split("X")[0].strip()
        try:
            size_arcmin = max(1, round(float(dim_raw)))
        except (ValueError, TypeError):
            size_arcmin = 10

        dtype = _map_dso_type(props.get("type"))
        zh, en = MESSIER_ZH.get(mid, (mid, props.get("name") or mid))
        # Naked-eye Bortle threshold (0 means binocular/telescope target only)
        if mag <= 4.5:
            max_bortle = 5
        elif mag <= 5.8:
            max_bortle = 3
        elif mag <= 6.5:
            max_bortle = 2
        else:
            max_bortle = 0

        type_label = {"GX": "星系", "GC": "球狀星團", "OC": "疏散星團", "PN": "行星狀星雲", "NB": "星雲"}.get(dtype, "深空天體")
        by_id[mid] = {
            "id": mid,
            "nameZh": zh,
            "nameEn": en,
            "type": dtype,
            "ra": ra,
            "dec": dec,
            "mag": mag,
            "sizeArcmin": size_arcmin,
            "maxBortle": max_bortle,
            "const": props.get("con", ""),
            "desc": f"梅西耶天體 {mid}（{type_label}，視星等約 {mag:.1f} 等），適合使用雙筒望遠鏡或小型望遠鏡於暗空搜尋。",
        }

    dsos = sorted(by_id.values(), key=lambda x: x["mag"])
    out_path = os.path.join(DATA_DIR, "dsos.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(dsos, f, ensure_ascii=False, separators=(",", ":"))
    size_kb = os.path.getsize(out_path) / 1024
    print(f"Wrote {out_path}: {len(dsos)} DSOs ({size_kb:.1f} KB)")


def build_constellation_bounds():
    """Build compact official 88 IAU constellation boundary polygons from constellations.bounds.json."""
    raw_bounds = fetch_json("constellations.bounds.json")
    bounds = []
    for feat in raw_bounds.get("features", []):
        cid = str(feat.get("id") or "").strip()
        geom = feat.get("geometry", {})
        gtype = geom.get("type")
        polys = []
        if gtype == "Polygon":
            coords = geom.get("coordinates", [])
            if coords and coords[0]:
                ring = [[lon_to_ra(p[0]), round(float(p[1]), 2)] for p in coords[0]]
                if len(ring) >= 3:
                    polys.append(ring)
        elif gtype == "MultiPolygon":
            for poly in geom.get("coordinates", []):
                if poly and poly[0]:
                    ring = [[lon_to_ra(p[0]), round(float(p[1]), 2)] for p in poly[0]]
                    if len(ring) >= 3:
                        polys.append(ring)
        if cid and polys:
            bounds.append({"id": cid, "polygons": polys})

    out_path = os.path.join(DATA_DIR, "constellation_bounds.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(bounds, f, ensure_ascii=False, separators=(",", ":"))
    size_kb = os.path.getsize(out_path) / 1024
    print(f"Wrote {out_path}: {len(bounds)} constellation boundary entries ({size_kb:.1f} KB)")


def main():
    raw_stars_8 = fetch_json("stars.8.json")
    build_stars(raw_stars_8)
    build_deep_stars(raw_stars_8)
    build_constellations()
    build_constellation_bounds()
    build_milkyway()
    build_dsos()
    print("All catalogs built successfully!")


if __name__ == "__main__":
    main()
