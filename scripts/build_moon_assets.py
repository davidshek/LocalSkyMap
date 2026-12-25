#!/usr/bin/env python3
"""
scripts/build_moon_assets.py — Offline Moon Atlas Asset Builder for LocalSkyMap v14.

Authoritative Public-Domain Data Sources:
  1. NASA SVS #4720 CGI Moon Kit (LRO WAC Global Color Mosaic, Public Domain)
     -> Reprojected via exact orthographic sphere projection (0°N, 0°E center) into
        assets/moon_lro_nearside.jpg (1024x1024).
  2. USGS / IAU Gazetteer of Planetary Nomenclature (MOON_nomenclature_center_pts.zip, Public Domain)
     -> Extracts ALL near-side (lon in [-88.5°, +88.5°]) IAU-adopted primary features
        (excluding satellite letter features 'SF'), assigns authoritative Traditional Chinese
        names for classic lunar features + accurate Chinese terrain types, computes 4-tier
        physical observing difficulty (visTier 1..4), and appends official Apollo 11-17 &
        Chang'e 3/5 landing zones -> data/moon_features.json.
"""

import json
import os
import struct
import subprocess
import tempfile
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_IMG = os.path.join(ROOT, "assets", "moon_lro_nearside.jpg")
OUT_JSON = os.path.join(ROOT, "data", "moon_features.json")
SRC_LRO = "/tmp/lroc_2k_check.jpg"
SRC_USGS = "/tmp/moon_usgs.zip"

# Authoritative Traditional Chinese names + short observing notes for classic lunar features
# (Keyed by exact official USGS/IAU clean_name)
ZH_MAP = {
    # Maria & Oceanus (月海／月洋)
    "Oceanus Procellarum": ("風暴洋", "月球最大月海，橫跨西半球，肉眼極易辨認"),
    "Mare Imbrium": ("雨海", "壯觀大型圓形月海，四周被亞平寧與阿爾卑斯山脈環抱"),
    "Mare Serenitatis": ("澄海", "形狀渾圓均勻，與靜海相連，肉眼與雙筒必睇"),
    "Mare Tranquillitatis": ("靜海", "人類首次登月阿波羅 11 號著陸所在地，呈深藍灰色"),
    "Mare Crisium": ("危海", "月球東北獨立橢圓月海，新月後第 2–3 日率先現身"),
    "Mare Fecunditatis": ("豐富海", "位於靜海東南側，周邊有朗倫努斯等明亮大坑"),
    "Mare Nectaris": ("酒海", "被阿爾泰斷崖半包圍，上弦前夕非常立體"),
    "Mare Nubium": ("雲海", "南部廣闊月海，東緣藏有著名「直壁」斷崖"),
    "Mare Humorum": ("濕海", "西南方圓形小月海，北緣有加桑迪大環形山"),
    "Mare Frigoris": ("冷海", "北極圈附近細長月海，緊鄰柏拉圖環形山北側"),
    "Mare Vaporum": ("汽海", "位於月面中央偏北，阿波羅 15 號區南方"),
    "Mare Insularum": ("島海", "哥白尼與開普勒環形山之間嘅明亮月海區"),
    "Mare Cognitum": ("知海", "遊騎兵 7 號與阿波羅 12 號探索區域"),
    "Mare Undarum": ("浪海", "危海東南側小型月海，需雙筒或小鏡細看"),
    "Mare Spumans": ("泡沫海", "危海東南方小型月海"),
    "Mare Smythii": ("史密斯海", "極東邊緣月海，受天平動影響時隱時現"),
    "Mare Humboldtianum": ("洪堡海", "東北邊緣月海，天平動有利時極為迷人"),
    "Mare Australe": ("南海", "東南邊緣大型分散月海盆地"),
    "Mare Anguis": ("蛇海", "危海東北角狹長暗色月海"),
    # Sinus, Lacus, Palus (月灣／月湖／月沼)
    "Sinus Iridum": ("虹灣", "雨海西北最浪漫嘅半圓海灣，雙筒可見「黃金把手」光影"),
    "Sinus Medii": ("中央灣", "正處月球正面幾何中心（0°N, 0°E）"),
    "Sinus Aestuum": ("暑灣", "哥白尼環形山以東、厄拉托斯特尼以南之暗色海灣"),
    "Sinus Roris": ("露灣", "風暴洋北端與冷海交界之寬闊月灣"),
    "Sinus Asperitatis": ("狂暴灣", "靜海與酒海之間通道，南接西奧菲勒斯大坑"),
    "Sinus Amoris": ("愛灣", "靜海東北延伸海灣"),
    "Sinus Lunicus": ("月球灣", "蘇聯月球 2 號首次撞擊月面所在海灣"),
    "Lacus Somniorum": ("夢湖", "澄海東北方大型平原月湖"),
    "Lacus Mortis": ("死湖", "夢湖北方六邊形月湖，內含布爾格環形山"),
    "Palus Somni": ("夢沼", "危海與靜海之間獨特色調嘅月沼"),
    "Palus Putredinis": ("腐沼", "雨海東緣阿波羅 15 號登陸區所在"),
    "Palus Epidemiarum": ("疫沼", "雲海西南側，周邊佈滿壯觀同心月溪"),
    # Famous Craters (著名環形山)
    "Tycho": ("第谷環形山", "南半球最耀眼年輕撞擊坑，滿月時千公里輻射紋肉眼可見"),
    "Copernicus": ("哥白尼環形山", "「月球之王」，階梯坑壁與壯觀輻射紋於雙筒已極震撼"),
    "Kepler": ("開普勒環形山", "風暴洋中耀眼輻射紋坑，與哥白尼遙相呼應"),
    "Aristarchus": ("阿里斯塔克斯", "全月面反照率最亮嘅環形山，甚至於地球反照暗面亦隱約可見"),
    "Plato": ("柏拉圖環形山", "雨海北緣極易辨認嘅深黑色平坦圓坑，日出時坑壁尖影迷人"),
    "Clavius": ("克拉維斯", "南半球巨型古老環形山，坑內呈弧形排列一連串子坑"),
    "Ptolemaeus": ("托勒密", "月面中央三連巨坑之首，直徑 154 km 寬闊平底"),
    "Alphonsus": ("阿方索斯", "中央三連坑居中者，有明顯中央峰與暗色火山暈"),
    "Arzachel": ("阿爾扎赫爾", "中央三連坑最南者，階梯狀坑壁結構銳利"),
    "Archimedes": ("阿基米德", "雨海內最大平底環形山，周邊平坦極易定位"),
    "Aristillus": ("阿里斯提勒斯", "雨海東側銳利中央峰環形山"),
    "Autolycus": ("奧托里庫斯", "與阿基米德、阿里斯提勒斯組成雨海鐵三角"),
    "Eratosthenes": ("厄拉托斯特尼", "亞平寧山脈西端終點，哥白尼東方深邃標準大坑"),
    "Theophilus": ("西奧菲勒斯", "酒海西北三巨坑之首，多峰中央山於上弦前極立體"),
    "Cyrillus": ("西里爾", "緊鄰西奧菲勒斯，坑壁較古老並被前者覆蓋"),
    "Catharina": ("凱瑟琳娜", "酒海三巨坑最南者"),
    "Fracastorius": ("弗拉卡斯托里烏斯", "酒海南緣被熔岩半淹沒嘅馬蹄形「海灣坑」"),
    "Posidonius": ("波西多尼烏斯", "澄海東北緣寬闊環形山，內部有豐富月溪與小坑"),
    "Langrenus": ("朗倫努斯", "豐富海東緣大型階梯壁撞擊坑，上弦初極清晰"),
    "Petavius": ("佩塔維烏斯", "東南大型環形山，內有一條筆直壯觀大月溪通往坑壁"),
    "Vendelinus": ("文德利努斯", "豐富海東緣古老平底大坑"),
    "Cleomedes": ("克萊奧梅德斯", "危海正北方大型環形山"),
    "Endymion": ("恩底彌翁", "東北方暗底大型橢圓環形山，與柏拉圖遙望"),
    "Atlas": ("阿特拉斯", "東北高地雙星坑之一，內部有精細月溪"),
    "Hercules": ("赫拉克勒斯", "緊鄰阿特拉斯，坑內有一顆顯眼小坑"),
    "Aristoteles": ("亞里士多德", "冷海南緣壯觀大型環形山，與歐多克索斯成對"),
    "Eudoxus": ("歐多克索斯", "亞里士多德南方深邃年輕環形山"),
    "Cassini": ("卡西尼", "雨海東北與阿爾卑斯山脈間平底大坑"),
    "Grimaldi": ("格里馬爾迪", "西緣極深黑橢圓暗坑，好似一隻細小版危海"),
    "Gassendi": ("加桑迪", "濕海北緣「鑽戒環形山」，小望遠鏡賞月名景"),
    "Schickard": ("席卡德", "西南巨型 212 km 平底古老大坑，底色深淺交錯"),
    "Bailly": ("巴伊", "近月面最大環形山（約 300 km），位於極西南邊緣"),
    "Moretus": ("莫雷圖斯", "南極附近深邃大坑，擁有高聳中央峰"),
    "Maginus": ("馬吉努斯", "第谷東北方大型古老環形山，滿月時幾乎隱沒"),
    "Longomontanus": ("隆哥蒙塔努斯", "第谷西方大型古老多坑群"),
    "Bullialdus": ("布利阿爾杜斯", "雲海中孤立完美階梯壁環形山"),
    "Pitatus": ("皮塔圖斯", "雲海南緣古老熔岩淹沒坑"),
    "Walter": ("瓦爾特", "南部高地大型複合環形山"),
    "Albategnius": ("阿爾巴塔尼", "中央高地平底大坑，緊鄰托勒密東側"),
    "Hipparchus": ("喜帕恰斯", "月球中央古老巨大殘缺坑"),
    "Goclenius": ("戈克萊尼烏斯", "豐富海西緣，著名月溪直接切穿坑底"),
    "Messier": ("梅西耶", "豐富海內獨特彗星尾雙輻射紋小坑（雙筒／小鏡必看趣景）"),
    "Proclus": ("普羅克洛斯", "危海西緣極明亮不對稱輻射紋小坑"),
    "Plinius": ("普林尼", "澄海與靜海交界處顯眼圓坑"),
    "Manilius": ("馬尼利烏斯", "汽海東北緣明亮銳利圓坑"),
    "Timocharis": ("提莫查里斯", "雨海中部孤立清晰環形山"),
    "Lambert": ("蘭伯特", "雨海南側平滑月海中之銳利圓坑"),
    "Euler": ("歐拉", "雨海西南部明亮輻射紋圓坑"),
    "Pytheas": ("皮西亞斯", "哥白尼北方明亮小坑"),
    "Reinhold": ("萊因霍爾德", "哥白尼西南方標準階梯坑"),
    "Landsberg": ("蘭斯伯格", "島海南部圓形坑"),
    "Herodotus": ("希羅多德", "緊鄰阿里斯塔克斯，施羅特月谷起點"),
    "Marius": ("馬呂斯", "風暴洋中鄰近著名火山穹丘群"),
    "Reiner": ("賴納", "緊鄰神秘白色漩渦「賴納伽瑪」"),
    "Billy": ("比利", "濕海西側深暗平底小圓坑"),
    "Mersenius": ("梅森納斯", "濕海西緣罕見凸面隆起坑底"),
    "Vitello": ("維泰洛", "濕海南緣雙環坑"),
    "Purbach": ("普爾巴赫", "雲海東南大型高地環形山"),
    "Regiomontanus": ("雷吉奧蒙塔努斯", "普爾巴赫與瓦爾特之間奇特偏心峰坑"),
    "Stofler": ("施特夫勒", "南部高地巨型古老坑，被法拉第坑疊壓"),
    "Maurolycus": ("毛羅利庫斯", "東南部高地深邃巨大環形山"),
    "Piccolomini": ("皮科洛米尼", "阿爾泰斷崖南端壯觀深坑"),
    "Janssen": ("讓桑", "東南高地巨型 200 km 古老複雜環形山"),
    "Furnerius": ("富爾內里烏斯", "東南方大型古老環形山"),
    "Stevinus": ("史蒂文", "富爾內里烏斯西北方明亮輻射紋坑"),
    "Snellius": ("斯涅爾", "斯涅爾月谷穿過之明亮環形山"),
    "Macrobius": ("馬克羅比烏斯", "危海西北側深邃圓形坑"),
    "Taruntius": ("塔倫提烏斯", "豐富海北緣同心雙環坑"),
    "Romer": ("羅默", "陶拉斯山脈中明顯中央峰坑"),
    "Bessel": ("貝塞爾", "澄海中央最顯眼獨立亮小坑"),
    "Linne": ("林奈", "澄海西側極小但有明亮白色噴射暈之坑"),
    "Archytas": ("阿爾希塔斯", "冷海北緣明亮環形山"),
    "Anaxagoras": ("阿納克薩哥拉", "北極區年輕耀眼長輻射紋環形山"),
    "Pythagoras": ("畢達哥拉斯", "西北邊緣壯觀大型雙峰環形山"),
    "Harpalus": ("哈帕盧斯", "露灣中銳利年輕坑"),
    "Bianchini": ("比安基尼", "虹灣北緣侏羅山脈上顯眼圓坑"),
    "Hevelius": ("赫維留", "風暴洋西緣古老大坑，坑內有交錯月溪"),
    "Cavendish": ("卡文迪許", "濕海西南側複合坑"),
    "Byrgius": ("比爾吉烏斯", "西南高地，東緣小坑放出壯觀亮輻射紋"),
    "Kies": ("基斯", "雲海西側幽靈環形山，旁有著名火山穹丘"),
    "Hesiodus": ("赫西俄德", "與皮塔圖斯相鄰，有筆直赫西俄德月溪延伸"),
    "Birt": ("伯特", "緊鄰直壁西側之銳利小圓坑"),
    "Triesnecker": ("特里斯納克", "中央灣旁，東側佈滿蜘蛛網般月溪系統"),
    "Hyginus": ("許癸努斯", "著名許癸努斯月溪正中央火山口"),
    "Agrippa": ("阿格里帕", "汽海東南緣與戈丁組成雙坑"),
    "Godin": ("戈丁", "阿格里帕正南方亮坑"),
    "Julius Caesar": ("凱撒", "靜海西緣暗底殘缺大坑"),
    "Sabine": ("薩賓", "靜海西南雙子坑之一，鄰近阿波羅 11 號"),
    "Ritter": ("里特", "與薩賓組成靜海著名雙子環形山"),
    "Maskelyne": ("馬斯克林", "靜海南部孤立亮坑"),
    "Censorinus": ("森索里努斯", "靜海東南極亮微型輻射紋坑"),
    "Delambre": ("德朗布爾", "靜海西南高地深坑"),
    "Abulfeda": ("阿布爾菲達", "中央高地著名環形山鏈起點"),
    "Ptolemaeus": ("托勒密", "月面中央三連巨坑之首，直徑 154 km 寬闊平底"),
    # Mountains, Peaks, Valleys, Scarps, Rilles, Promontories (山脈／山峰／月谷／斷崖／月溪／月岬)
    "Montes Apenninus": ("亞平寧山脈", "月球最宏偉山脈，長達 600 km、峰高逾 5 km，上弦時壯麗無比"),
    "Montes Alpes": ("阿爾卑斯山脈", "雨海東北緣雄偉山脈，中央被阿爾卑斯月谷斜切貫穿"),
    "Montes Caucasus": ("高加索山脈", "分隔雨海與澄海嘅險峻山脈，上弦前夕長影迷人"),
    "Montes Carpatus": ("喀爾巴阡山脈", "哥白尼環形山北側弧形山脈"),
    "Montes Jura": ("侏羅山脈", "環抱虹灣嘅半圓山脊，上弦後兩日呈「黃金把手」奇觀"),
    "Montes Haemus": ("海摩斯山脈", "澄海南緣山脈"),
    "Montes Taurus": ("陶拉斯山脈", "澄海東側高地山脈，含阿波羅 17 號陶拉斯-利特羅谷"),
    "Montes Pyrenees": ("庇里牛斯山脈", "分隔酒海與豐富海之南北走向山脈"),
    "Montes Riphaeus": ("里菲山脈", "知海西側孤立明亮山脊"),
    "Montes Teneriffe": ("特內里費山脈", "雨海北緣柏拉圖南方之孤立峰群"),
    "Montes Recti": ("直山脈", "雨海北部東西向筆直孤立山脊"),
    "Montes Harbinger": ("先驅山脈", "阿里斯塔克斯東北側孤立山群"),
    "Mons Pico": ("皮科山", "雨海中柏拉圖南方高 2.4 km 孤峰，斜陽下投影極長"),
    "Mons Piton": ("皮頓山", "雨海東部高 2.3 km 孤立山峰"),
    "Mons Rumker": ("呂姆克山", "風暴洋北部巨大火山穹丘群，嫦娥五號採樣地"),
    "Mons Huygens": ("惠更斯山", "亞平寧山脈最高峰之一（約 5.5 km）"),
    "Mons Hadley": ("哈德利山", "亞平寧山脈北端高峰，阿波羅 15 號著陸點背景"),
    "Vallis Alpes": ("阿爾卑斯月谷", "長 166 km 筆直大裂谷斜切阿爾卑斯山脈，望遠鏡經典試金石"),
    "Vallis Schroteri": ("施羅特月谷", "月球最大蛇形熔岩月溪，形如眼鏡蛇頭，位於阿里斯塔克斯旁"),
    "Vallis Rheita": ("賴塔月谷", "東南高地長達 445 km 壯觀撞擊鏈谷"),
    "Vallis Snellius": ("斯涅爾月谷", "東南方長達 590 km 古老大型月谷"),
    "Rupes Recta": ("直壁（月球之劍）", "雲海東緣長 110 km 筆直斷崖，上弦後投出黑線、下弦前呈亮白線"),
    "Rupes Altai": ("阿爾泰斷崖", "酒海西南長達 427 km 巨大弧形斷崖，雙筒可見"),
    "Promontorium Laplace": ("拉普拉斯岬", "虹灣東端突出峻岬，高 2.6 km"),
    "Promontorium Heraclides": ("赫拉克利德斯岬", "虹灣西端海岬，斜光下宛如「月面少女側影」"),
    "Dorsa Smirnov": ("斯米爾諾夫月嶺", "澄海東部著名蛇形皺脊系統"),
    "Rima Ariadaeus": ("阿里亞代烏斯月溪", "靜海西緣長逾 220 km 寬大線性斷裂谷"),
    "Rima Hyginus": ("許癸努斯月溪", "V 字形斷裂谷配中央火山坑，小望遠鏡極易辨認"),
    "Rima Hadley": ("哈德利月溪", "阿波羅 15 號月球車實地探測嘅蜿蜒月溪"),
    "Reiner Gamma": ("賴納伽瑪（月面漩渦）", "風暴洋內著名高反照率磁異常白色漩渦"),
    "Statio Tranquillitatis": ("靜海基地（阿波羅 11 號）", "1969 年人類首次登月著陸點（0.67°N, 23.47°E）"),
    "Statio Tianchuan": ("天船基地（嫦娥五號）", "2020 年中國嫦娥五號月球採樣返回著陸點"),
}

# Explicit official NASA / CNSA historic landing zones (verified NASA NSSDC / IAU coords)
LANDING_SITES = [
    {"id": "land-apollo11", "zh": "阿波羅 11 號（靜海基地）", "en": "Apollo 11 · Tranquility Base", "cat": "landing", "typeZh": "探月登陸點", "lat": 0.674, "lon": 23.473, "diamKm": 0, "visTier": 4, "desc": "1969/07/20 人類首次登月（阿姆斯壯、艾德林），位於靜海西南緣"},
    {"id": "land-apollo12", "zh": "阿波羅 12 號（風暴洋）", "en": "Apollo 12 · Oceanus Procellarum", "cat": "landing", "typeZh": "探月登陸點", "lat": -3.012, "lon": -23.422, "diamKm": 0, "visTier": 4, "desc": "1969/11/19 精準降落於知海／風暴洋測量員 3 號旁"},
    {"id": "land-apollo14", "zh": "阿波羅 14 號（弗拉·毛羅）", "en": "Apollo 14 · Fra Mauro", "cat": "landing", "typeZh": "探月登陸點", "lat": -3.645, "lon": -17.471, "diamKm": 0, "visTier": 4, "desc": "1971/02/05 探索雨海撞擊噴射高地弗拉·毛羅構造"},
    {"id": "land-apollo15", "zh": "阿波羅 15 號（哈德利月溪）", "en": "Apollo 15 · Hadley-Apennine", "cat": "landing", "typeZh": "探月登陸點", "lat": 26.132, "lon": 3.634, "diamKm": 0, "visTier": 4, "desc": "1971/07/30 首次使用月球車，於亞平寧山脈與哈德利月溪之間降落"},
    {"id": "land-apollo16", "zh": "阿波羅 16 號（笛卡爾高地）", "en": "Apollo 16 · Descartes Highlands", "cat": "landing", "typeZh": "探月登陸點", "lat": -8.973, "lon": 15.500, "diamKm": 0, "visTier": 4, "desc": "1972/04/21 唯一深入月球中部古老高地之載人登月任務"},
    {"id": "land-apollo17", "zh": "阿波羅 17 號（陶拉斯-利特羅谷）", "en": "Apollo 17 · Taurus-Littrow", "cat": "landing", "typeZh": "探月登陸點", "lat": 20.191, "lon": 30.772, "diamKm": 0, "visTier": 4, "desc": "1972/12/11 阿波羅計畫收官之作，位於澄海東緣山谷"},
    {"id": "land-change3", "zh": "嫦娥三號（廣寒宮）", "en": "Chang'e 3 · Mare Imbrium", "cat": "landing", "typeZh": "探月登陸點", "lat": 44.121, "lon": -19.512, "diamKm": 0, "visTier": 4, "desc": "2013/12/14 中國首次月球軟著陸與玉兔號月球車，位於雨海北部虹灣東側"},
    {"id": "land-change5", "zh": "嫦娥五號（天船基地）", "en": "Chang'e 5 · Mons Rümker", "cat": "landing", "typeZh": "探月登陸點", "lat": 43.058, "lon": -51.916, "diamKm": 0, "visTier": 4, "desc": "2020/12/01 於風暴洋呂姆克山北側成功採集 1.73 kg 年輕月壤返回"},
]

TYPE_META = {
    "ME": ("mare", "月海"),
    "OC": ("mare", "月洋"),
    "SI": ("mare", "月灣"),
    "LC": ("mare", "月湖"),
    "PA": ("mare", "月沼"),
    "PL": ("mare", "月原"),
    "AA": ("crater", "環形山"),
    "MO": ("mountain", "山脈／山峰"),
    "PR": ("mountain", "月岬"),
    "DO": ("mountain", "月嶺"),
    "VA": ("valley", "月谷"),
    "RI": ("valley", "月溪"),
    "RU": ("valley", "斷崖"),
    "CA": ("valley", "鏈坑"),
    "AL": ("mare", "反照率特徵"),
    "ST": ("landing", "探月基地"),
    "LF": ("landing", "探月地標"),
}

NAKED_EYE_BRIGHT = {"Tycho", "Copernicus", "Oceanus Procellarum", "Mare Imbrium", "Mare Serenitatis", "Mare Tranquillitatis", "Mare Crisium", "Mare Fecunditatis", "Mare Nectaris", "Mare Nubium", "Mare Humorum", "Mare Frigoris"}
BINOC_STANDOUTS = {"Kepler", "Aristarchus", "Plato", "Clavius", "Ptolemaeus", "Archimedes", "Theophilus", "Grimaldi", "Gassendi", "Langrenus", "Petavius", "Posidonius", "Sinus Iridum", "Sinus Medii", "Montes Apenninus", "Montes Alpes", "Montes Caucasus", "Montes Jura", "Rupes Altai", "Schickard", "Aristoteles", "Endymion", "Cleomedes", "Vendelinus", "Lacus Somniorum"}
SMALL_SCOPE_STANDOUTS = {"Rupes Recta", "Vallis Alpes", "Vallis Schroteri", "Vallis Rheita", "Rima Hyginus", "Rima Ariadaeus", "Mons Pico", "Mons Piton", "Mons Rumker", "Reiner Gamma", "Promontorium Laplace", "Promontorium Heraclides", "Messier", "Proclus", "Bessel", "Eratosthenes", "Alphonsus", "Arzachel", "Bullialdus", "Cyrillus", "Catharina", "Fracastorius", "Atlas", "Hercules"}


def compute_vis_tier(clean_name, code, diam_km, abs_lon):
    """
    Physically grounded 4-tier observing difficulty:
      1 = 👁 肉眼可見 (Naked eye)
      2 = 🔭 雙筒可見 (Binoculars 7x50 / 10x50)
      3 = 🔭 小型望遠鏡 (Small telescope 60-100mm)
      4 = 🔬 中大型望遠鏡 (Large telescope >=130mm / high-power detail)
    """
    if clean_name in NAKED_EYE_BRIGHT:
        return 1
    if clean_name in BINOC_STANDOUTS:
        return 2
    if clean_name in SMALL_SCOPE_STANDOUTS:
        return 3

    # Foreshortening factor near lunar limb makes small features harder
    foreshorten = max(0.2, abs(__import__("math").cos(__import__("math").radians(abs_lon))))
    eff_diam = diam_km * (foreshorten ** 0.5)

    if code in ("ME", "OC"):
        if eff_diam >= 240:
            return 1
        if eff_diam >= 90:
            return 2
        return 3
    if code in ("SI", "LC", "PA"):
        if eff_diam >= 95:
            return 2
        if eff_diam >= 35:
            return 3
        return 4
    if code == "AA":  # Crater
        if eff_diam >= 55:
            return 2
        if eff_diam >= 18:
            return 3
        return 4
    if code in ("MO", "PR"):
        if eff_diam >= 120:
            return 2
        if eff_diam >= 25:
            return 3
        return 4
    if code in ("VA", "RU"):
        if eff_diam >= 180:
            return 2
        if eff_diam >= 60:
            return 3
        return 4
    if code in ("RI", "DO", "CA"):
        if eff_diam >= 120:
            return 3
        return 4
    return 4


def build_nomenclature():
    z = zipfile.ZipFile(SRC_USGS)
    data = z.read("MOON_nomenclature_center_pts.dbf")
    num_rec, hdr_len, rec_len = struct.unpack("<IHH", data[4:12])
    fields = []
    pos = 32
    while data[pos] != 0x0D:
        name = data[pos : pos + 11].split(b"\x00", 1)[0].decode("ascii", "ignore")
        fields.append((name, data[pos + 16]))
        pos += 32

    features = []
    seen_en = set()

    for i in range(num_rec):
        rec = data[hdr_len + i * rec_len : hdr_len + (i + 1) * rec_len]
        if rec[0:1] == b"*":
            continue
        row = {}
        p = 1
        for name, flen in fields:
            row[name] = rec[p : p + flen].decode("utf-8", "ignore").strip()
            p += flen

        if row.get("approval") != "Adopted by IAU":
            continue
        code = row.get("code", "")
        # Exclude satellite letter craters (e.g. "Tycho A") & minor astronaut-named micro-boulders/small LF craters (<1 km)
        if code == "SF":
            continue
        if code == "LF":
            continue

        try:
            lon = float(row["center_lon"])
            lat = float(row["center_lat"])
            diam = float(row["diameter"])
        except (ValueError, KeyError):
            continue

        if lon > 180.0:
            lon -= 360.0
        # Keep complete visible near side (-88.5°..+88.5°)
        if lon < -88.5 or lon > 88.5 or lat < -88.5 or lat > 88.5:
            continue

        en = row.get("name") or row.get("clean_name") or ""
        clean = row.get("clean_name") or en
        if not en or clean in seen_en:
            continue
        # Avoid duplicate Statio entries that we cover cleanly in LANDING_SITES
        if clean in ("Statio Tranquillitatis", "Statio Tianchuan"):
            continue
        seen_en.add(clean)

        cat, type_zh = TYPE_META.get(code, ("crater", "環形山"))
        zh_entry = ZH_MAP.get(clean) or ZH_MAP.get(en)
        zh_name = zh_entry[0] if zh_entry else ""
        desc = zh_entry[1] if zh_entry else ""
        vis_tier = compute_vis_tier(clean, code, diam, abs(lon))

        item = {
            "id": f"m_{len(features)}",
            "en": en,
            "zh": zh_name,
            "cat": cat,
            "typeZh": type_zh,
            "lat": round(lat, 2),
            "lon": round(lon, 2),
            "diamKm": round(diam, 1),
            "visTier": vis_tier,
        }
        if desc:
            item["desc"] = desc
        features.append(item)

    # Append official Apollo & Chang'e landing zones
    for ls in LANDING_SITES:
        features.append(ls)

    # Sort by visibility tier (easiest first), then curated zh first, then largest diameter
    features.sort(key=lambda x: (x["visTier"], 0 if x.get("zh") else 1, -x["diamKm"]))

    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(features, f, ensure_ascii=False, separators=(",", ":"))

    tier_counts = {t: sum(1 for x in features if x["visTier"] == t) for t in (1, 2, 3, 4)}
    zh_count = sum(1 for x in features if x.get("zh"))
    sz_kb = os.path.getsize(OUT_JSON) / 1024
    print(f"MOON_FEATURES_OK: total={len(features)}, zh_named={zh_count}, tiers={tier_counts}, size={sz_kb:.1f}KB")


def build_lro_orthographic():
    """Project NASA LRO equirectangular JPEG into exact 1024x1024 orthographic nearside JPEG via sips + pure Python."""
    import math

    src_bmp = "/tmp/lroc_src.bmp"
    dst_bmp = "/tmp/moon_ortho.bmp"
    subprocess.run(["sips", "-s", "format", "bmp", SRC_LRO, "--out", src_bmp], check=True, stdout=subprocess.DEVNULL)

    raw = open(src_bmp, "rb").read()
    px_off = struct.unpack_from("<I", raw, 10)[0]
    sw, sh_signed = struct.unpack_from("<ii", raw, 18)
    bpp = struct.unpack_from("<H", raw, 28)[0]
    sh = abs(sh_signed)
    top_down = sh_signed < 0
    bytes_pp = bpp // 8
    row_stride = ((sw * bytes_pp + 3) // 4) * 4

    # Decode into flat RGB bytearray (top-to-bottom)
    src_rgb = bytearray(sw * sh * 3)
    for y in range(sh):
        src_y = y if top_down else (sh - 1 - y)
        row_start = px_off + src_y * row_stride
        dst_row = y * sw * 3
        for x in range(sw):
            si = row_start + x * bytes_pp
            di = dst_row + x * 3
            # BMP stores BGR(A)
            src_rgb[di] = raw[si + 2]
            src_rgb[di + 1] = raw[si + 1]
            src_rgb[di + 2] = raw[si]

    out_size = 1024
    half = out_size * 0.5
    rad = out_size * 0.494
    inv_rad = 1.0 / rad
    inv_pi = 1.0 / math.pi
    sw1 = sw - 1
    sh1 = sh - 1
    sw2 = sw - 2
    sh2 = sh - 2
    sw3 = sw * 3

    out_stride = out_size * 3  # 1024*3 is multiple of 4
    out_pixels = bytearray(out_size * out_stride)
    # Fill deep space background (#050812 -> BGR 18, 8, 5)
    bg_row = bytes([18, 8, 5]) * out_size
    for py in range(out_size):
        out_pixels[py * out_stride : (py + 1) * out_stride] = bg_row

    asin = math.asin
    atan2 = math.atan2
    sqrt = math.sqrt

    for py in range(out_size):
        ny = (half - (py + 0.5)) * inv_rad
        ny2 = ny * ny
        if ny2 > 1.008:
            continue
        # BMP bottom-up row index
        dst_row = (out_size - 1 - py) * out_stride
        lat = asin(-1.0 if ny < -1.0 else (1.0 if ny > 1.0 else ny))
        v = (0.5 - lat * inv_pi) * sh1
        y0 = int(v)
        if y0 < 0:
            y0 = 0
        elif y0 > sh2:
            y0 = sh2
        fy = v - y0
        fy1 = 1.0 - fy
        row0 = y0 * sw3
        row1 = row0 + sw3

        x_span = int(rad * sqrt(max(0.0, 1.008 - ny2))) + 2
        px_min = max(0, int(half) - x_span)
        px_max = min(out_size, int(half) + x_span)

        for px in range(px_min, px_max):
            nx = ((px + 0.5) - half) * inv_rad
            r2 = nx * nx + ny2
            if r2 > 1.008:
                continue
            nz = sqrt(1.0 - r2) if r2 < 1.0 else 0.0
            lon = atan2(nx, nz)
            u = (lon * inv_pi * 0.5 + 0.5) * sw1
            x0 = int(u)
            if x0 < 0:
                x0 = 0
            elif x0 > sw2:
                x0 = sw2
            fx = u - x0
            fx1 = 1.0 - fx

            w00 = fx1 * fy1
            w10 = fx * fy1
            w01 = fx1 * fy
            w11 = fx * fy

            x03 = x0 * 3
            i00 = row0 + x03
            i10 = i00 + 3
            i01 = row1 + x03
            i11 = i01 + 3

            r_val = src_rgb[i00] * w00 + src_rgb[i10] * w10 + src_rgb[i01] * w01 + src_rgb[i11] * w11
            g_val = src_rgb[i00 + 1] * w00 + src_rgb[i10 + 1] * w10 + src_rgb[i01 + 1] * w01 + src_rgb[i11 + 1] * w11
            b_val = src_rgb[i00 + 2] * w00 + src_rgb[i10 + 2] * w10 + src_rgb[i01 + 2] * w01 + src_rgb[i11 + 2] * w11

            # Subtle OLED clarity curve (boosts maria/highland contrast slightly without clipping Tycho)
            r_val = (r_val - 127.5) * 1.18 + 132.0
            g_val = (g_val - 127.5) * 1.18 + 132.0
            b_val = (b_val - 127.5) * 1.18 + 132.0

            if r2 > 0.988:
                r_dist = sqrt(r2)
                ea = max(0.0, min(1.0, (1.004 - r_dist) / 0.010))
                r_val = r_val * ea + 5.0 * (1.0 - ea)
                g_val = g_val * ea + 8.0 * (1.0 - ea)
                b_val = b_val * ea + 18.0 * (1.0 - ea)

            di = dst_row + px * 3
            out_pixels[di] = 0 if b_val < 0 else (255 if b_val > 255 else int(b_val))
            out_pixels[di + 1] = 0 if g_val < 0 else (255 if g_val > 255 else int(g_val))
            out_pixels[di + 2] = 0 if r_val < 0 else (255 if r_val > 255 else int(r_val))

    file_size = 54 + len(out_pixels)
    bmp_hdr = struct.pack("<2sIHHI", b"BM", file_size, 0, 0, 54)
    dib_hdr = struct.pack("<IIIHHIIIIII", 40, out_size, out_size, 1, 24, 0, len(out_pixels), 2835, 2835, 0, 0)
    with open(dst_bmp, "wb") as f:
        f.write(bmp_hdr)
        f.write(dib_hdr)
        f.write(out_pixels)

    os.makedirs(os.path.dirname(OUT_IMG), exist_ok=True)
    subprocess.run(
        ["sips", "-s", "format", "jpeg", "-s", "formatOptions", "84", dst_bmp, "--out", OUT_IMG],
        check=True,
        stdout=subprocess.DEVNULL,
    )
    print(f"LRO_ORTHO_OK: {OUT_IMG} ({os.path.getsize(OUT_IMG) / 1024:.1f}KB)")


if __name__ == "__main__":
    build_nomenclature()
    build_lro_orthographic()
