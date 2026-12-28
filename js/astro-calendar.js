/**
 * js/astro-calendar.js — Full-Year Astronomical Events Calendar, IMO Meteor Showers,
 * NASA GSFC Eclipses (2026–2028) & Urban-Friendly Colorful Double Stars Guide.
 *
 * Verified Sources:
 *  - Dynamic Equinoxes/Solstices, Oppositions, Greatest Elongations, Close Conjunctions & Supermoons:
 *    computed directly from js/astro.js offline ephemeris engine for ANY year.
 *  - 12 Major Annual Meteor Showers & Radiant Drift (peakLam, startLam, finishLam, dRa, dDec, speed):
 *    verified against Stellarium plugins/MeteorShowers/resources/MeteorShowers.json
 *    (compiled from IMO Working List of Visual Meteor Showers / IAU Meteor Data Center).
 *  - 2026–2028 Solar & Lunar Eclipses: NASA Goddard Space Flight Center (GSFC) Eclipse Catalog (Fred Espenak).
 *  - 16 City Colorful Double Stars: verified HIP numbers against data/stars.json.
 */

import {
  angularSeparationDeg,
  clamp,
  computeMoon,
  computePlanets,
  computeSun,
  lstDeg,
  normDeg,
  raDecToAltAz,
} from "./astro.js";

/**
 * 12 Major Annual Meteor Showers (IMO Working List / IAU MDC / Stellarium MeteorShowers.json)
 *  - ra, dec: J2000 equatorial radiant coordinates (°) at peak solar longitude `peakLam`
 *  - dRa, dDec: radiant drift per degree of solar longitude Δλ⊙ (≈ per day)
 *  - startLam, finishLam: active solar longitude window (°, wrap-safe across 360°/0°)
 *  - speed: geocentric meteor velocity (km/s)
 */
export const METEOR_SHOWERS = [
  { code: "QUA", iauNo: 10, zh: "象限儀座流星雨", en: "Quadrantids", peakM: 1, peakD: 4, peakLam: 283.15, startLam: 275, finishLam: 292, startDoy: 362, endDoy: 12, ra: 230, dec: 49, dRa: 0.56, dDec: -0.25, speed: 41, zhr: 110, parent: "2003 EH1", tip: "年度三大流星雨之一，極大期極短（僅約 6 小時），凌晨東北高空輻射點升起後最佳。" },
  { code: "LYR", iauNo: 6, zh: "天琴座流星雨", en: "April Lyrids", peakM: 4, peakD: 22, peakLam: 32.32, startLam: 23, finishLam: 40, startDoy: 104, endDoy: 120, ra: 271, dec: 34, dRa: 0.66, dDec: 0.02, speed: 49, zhr: 18, parent: "C/1861 G1 撒切爾彗星", tip: "春季經典流星雨，偶現明亮火流星，午夜後織女星升起時最佳。" },
  { code: "ETA", iauNo: 31, zh: "寶瓶座 η 流星雨", en: "Eta Aquariids", peakM: 5, peakD: 6, peakLam: 45.5, startLam: 28, finishLam: 66, startDoy: 109, endDoy: 148, ra: 338, dec: -1, dRa: 0.92, dDec: 0.37, speed: 66, zhr: 50, parent: "1P/哈雷彗星", tip: "哈雷彗星遺留塵埃，香港低緯度優勢明顯，黎明前 03:00–05:00 東方低空高速劃過。" },
  { code: "SDA", iauNo: 5, zh: "寶瓶座 δ 南流星雨", en: "Southern Delta Aquariids", peakM: 7, peakD: 30, peakLam: 127.0, startLam: 109, finishLam: 150, startDoy: 193, endDoy: 235, ra: 340, dec: -16, dRa: 0.75, dDec: 0.21, speed: 41, zhr: 25, parent: "96P/馬克霍爾茲彗星", tip: "仲夏熱身流星雨，可與早期英仙座流星雨同夜欣賞。" },
  { code: "PER", iauNo: 7, zh: "英仙座流星雨", en: "Perseids", peakM: 8, peakD: 13, peakLam: 140.0, startLam: 114, finishLam: 151, startDoy: 198, endDoy: 236, ra: 48, dec: 58, dRa: 1.4, dDec: 0.26, speed: 59, zhr: 100, parent: "109P/斯威夫特-塔特爾彗星", tip: "北半球年度人氣第一流星雨！夏季氣候溫暖、火流星頻密，午夜至黎明最佳。" },
  { code: "DRA", iauNo: 9, zh: "天龍座流星雨", en: "October Draconids", peakM: 10, peakD: 8, peakLam: 195.4, startLam: 192, finishLam: 197, startDoy: 279, endDoy: 283, ra: 262, dec: 54, dRa: 0.34, dDec: -0.05, speed: 20, zhr: 10, parent: "21P/賈科比尼-津納彗星", tip: "罕見適合傍晚入黑後即睇嘅流星雨，流星速度緩慢。" },
  { code: "STA", iauNo: 2, zh: "金牛座南流星雨", en: "Southern Taurids", peakM: 11, peakD: 5, peakLam: 223.0, startLam: 166, finishLam: 238, startDoy: 253, endDoy: 324, ra: 52, dec: 15, dRa: 0.82, dDec: 0.29, speed: 27, zhr: 5, parent: "2P/恩克彗星", tip: "活躍期長達逾兩個月，盛產緩慢奪目嘅金牛座火流星（萬聖節火球）。" },
  { code: "ORI", iauNo: 8, zh: "獵戶座流星雨", en: "Orionids", peakM: 10, peakD: 21, peakLam: 208.0, startLam: 188, finishLam: 225, startDoy: 275, endDoy: 311, ra: 95, dec: 16, dRa: 1.03, dDec: -0.05, speed: 66, zhr: 20, parent: "1P/哈雷彗星", tip: "哈雷彗星秋季姊妹雨，速度極快（66 km/s），常留持久餘跡。" },
  { code: "NTA", iauNo: 17, zh: "金牛座北流星雨", en: "Northern Taurids", peakM: 11, peakD: 12, peakLam: 230.0, startLam: 206, finishLam: 258, startDoy: 293, endDoy: 344, ra: 58, dec: 22, dRa: 1.03, dDec: 0.26, speed: 29, zhr: 5, parent: "2P/恩克彗星", tip: "與金牛座南流星雨交疊，午夜高掛金牛座時偶現極亮火球。" },
  { code: "LEO", iauNo: 13, zh: "獅子座流星雨", en: "Leonids", peakM: 11, peakD: 18, peakLam: 235.27, startLam: 223, finishLam: 248, startDoy: 310, endDoy: 334, ra: 152, dec: 22, dRa: 0.99, dDec: -0.36, speed: 71, zhr: 15, parent: "55P/坦普爾-塔特爾彗星", tip: "全天速度最快流星雨（71 km/s），午夜後獅子座東升開始活躍。" },
  { code: "GEM", iauNo: 4, zh: "雙子座流星雨", en: "Geminids", peakM: 12, peakD: 14, peakLam: 262.2, startLam: 251, finishLam: 268, startDoy: 338, endDoy: 355, ra: 112, dec: 33, dRa: 1.15, dDec: -0.16, speed: 35, zhr: 150, parent: "3200 法厄同小行星", tip: "全年最穩定、產量最高流星雨（ZHR 達 120–150）！21:00 起已可見，凌晨 02:00 達頂峰。" },
  { code: "URS", iauNo: 15, zh: "小熊座流星雨", en: "Ursids", peakM: 12, peakD: 22, peakLam: 270.7, startLam: 264, finishLam: 274, startDoy: 351, endDoy: 360, ra: 217, dec: 76, dRa: 0.05, dDec: -0.31, speed: 33, zhr: 10, parent: "8P/塔特爾彗星", tip: "冬至前後壓軸流星雨，輻射點緊鄰北極星終夜不落。" },
];

/** Official NASA GSFC 2026–2028 Solar & Lunar Eclipse Catalog (Fred Espenak) */
export const NASA_ECLIPSES_2026_2028 = [
  { dateUtc: "2026-02-17T12:12:00Z", kind: "solar", zh: "日環食", en: "Annular Solar Eclipse", hkVis: false, region: "南極洲、南美南端與非洲南部（香港不可見）" },
  { dateUtc: "2026-03-03T11:34:00Z", kind: "lunar", zh: "月全食（血月）", en: "Total Lunar Eclipse", hkVis: true, region: "東亞、澳洲、太平洋與美洲（香港帶食月出可見！）" },
  { dateUtc: "2026-08-12T17:36:00Z", kind: "solar", zh: "日全食", en: "Total Solar Eclipse", hkVis: false, region: "冰島、格陵蘭、西班牙與北大西洋（香港不可見）" },
  { dateUtc: "2026-08-28T04:14:00Z", kind: "lunar", zh: "月偏食", en: "Partial Lunar Eclipse", hkVis: false, region: "美洲、歐洲與非洲（香港日間不可見）" },

  { dateUtc: "2027-02-06T16:00:00Z", kind: "solar", zh: "日環食", en: "Annular Solar Eclipse", hkVis: false, region: "南美洲、南大西洋與西非（香港不可見）" },
  { dateUtc: "2027-02-20T23:13:00Z", kind: "lunar", zh: "半影月食", en: "Penumbral Lunar Eclipse", hkVis: true, region: "亞洲、歐洲、非洲與美洲（香港清晨可見微弱變暗）" },
  { dateUtc: "2027-07-18T16:04:00Z", kind: "lunar", zh: "半影月食", en: "Penumbral Lunar Eclipse", hkVis: true, region: "亞洲、澳洲、非洲與歐洲（香港深夜可見半影食）" },
  { dateUtc: "2027-08-02T10:07:00Z", kind: "solar", zh: "世紀大日全食", en: "Total Solar Eclipse", hkVis: false, region: "西班牙南部、北非埃及（全食逾 6 分鐘）、阿拉伯半島" },
  { dateUtc: "2027-08-17T07:14:00Z", kind: "lunar", zh: "半影月食", en: "Penumbral Lunar Eclipse", hkVis: false, region: "美洲、太平洋與澳洲（香港日間不可見）" },

  { dateUtc: "2028-01-12T04:13:00Z", kind: "lunar", zh: "月偏食", en: "Partial Lunar Eclipse", hkVis: false, region: "美洲、歐洲與非洲（香港不可見）" },
  { dateUtc: "2028-01-26T15:08:00Z", kind: "solar", zh: "日環食", en: "Annular Solar Eclipse", hkVis: false, region: "厄瓜多爾、秘魯、巴西與西班牙（香港不可見）" },
  { dateUtc: "2028-07-06T18:19:00Z", kind: "lunar", zh: "月偏食", en: "Partial Lunar Eclipse", hkVis: true, region: "亞洲、澳洲、非洲與歐洲（香港深夜全程可見！）" },
  { dateUtc: "2028-07-22T02:56:00Z", kind: "solar", zh: "日全食（香港見日偏食）", en: "Total Solar Eclipse (Partial in HK)", hkVis: true, region: "澳洲與新西蘭全食；香港上午可見日偏食（需配戴日食眼鏡！）" },
  { dateUtc: "2028-12-31T16:52:00Z", kind: "lunar", zh: "跨年月全食（血月）", en: "Total Lunar Eclipse", hkVis: true, region: "亞洲、澳洲、歐洲與非洲（香港除夕夜全程可見血月！）" },
];

/** 16 Urban-Friendly Colorful Double & Multiple Stars (all HIP IDs verified against data/stars.json) */
export const CITY_DOUBLE_STARS = [
  { id: "dbl-albireo", hip: 95947, zh: "輦道增七（天鵝座 β）", en: "Albireo", constId: "Cyg", sepArcsec: 34.4, mags: "3.1 + 5.1", colors: ["#fbbf24", "#60a5fa"], colorDesc: "琥珀金 ＋ 藍寶石", gear: "🔭 雙筒穩架 / 小型望遠鏡", tip: "全天最著名雙色雙星！即使喺香港市區強烈光害下依然色彩奪目。" },
  { id: "dbl-mizar", hip: 65378, zh: "開陽與輔（大熊座 ζ）", en: "Mizar & Alcor", constId: "UMa", sepArcsec: 709, mags: "2.2 + 4.0", colors: ["#f8fafc", "#e2e8f0"], colorDesc: "純白雙星（小鏡再拆 14\"）", gear: "👁 肉眼測試視力 / 雙筒極易", tip: "古人著名「視力測試雙星」；用小型望遠鏡對準開陽更可再拆出兩顆緊密伴星！" },
  { id: "dbl-epslyr", hip: 91919, zh: "天琴座雙雙星（ε Lyr）", en: "Double Double", constId: "Lyr", sepArcsec: 208, mags: "4.7 + 4.6", colors: ["#f1f5f9", "#dbeafe"], colorDesc: "銀白四合星系統", gear: "🔭 雙筒拆一對 / 望遠鏡拆四顆", tip: "緊鄰織女星旁！雙筒即拆開兩顆主星，高倍望遠鏡下每一顆竟然再分裂為一對！" },
  { id: "dbl-almach", hip: 9640, zh: "天大將軍一（仙女座 γ）", en: "Almach", constId: "And", sepArcsec: 9.6, mags: "2.3 + 4.8", colors: ["#fb923c", "#38bdf8"], colorDesc: "暖金橙 ＋ 冰川藍", gear: "🔭 小型望遠鏡 (60mm+)", tip: "秋季夜空嘅「北天版輦道增七」，色彩對比極度迷人。" },
  { id: "dbl-castor", hip: 36850, zh: "北河二（雙子座 α）", en: "Castor", constId: "Gem", sepArcsec: 5.5, mags: "1.9 + 3.0", colors: ["#f8fafc", "#e0f2fe"], colorDesc: "鑽石雙白星（六合星系統）", gear: "🔭 小型望遠鏡 (80×+)", tip: "冬季市區必試雙星目標，雙星猶如一對閃耀汽車頭燈。" },
  { id: "dbl-algieba", hip: 50583, zh: "軒轅十二（獅子座 γ）", en: "Algieba", constId: "Leo", sepArcsec: 4.7, mags: "2.4 + 3.6", colors: ["#fbbf24", "#fde047"], colorDesc: "金黃 ＋ 檸檬黃", gear: "🔭 小型望遠鏡 (100×+)", tip: "春季獅子座鐮刀上最著名雙金星，市區穩定大氣下極之銳利。" },
  { id: "dbl-corcaroli", hip: 63125, zh: "常陳一（獵犬座 α）", en: "Cor Caroli", constId: "CVn", sepArcsec: 19.3, mags: "2.9 + 5.6", colors: ["#eff6ff", "#fde68a"], colorDesc: "亮藍白 ＋ 淡金黃", gear: "🔭 雙筒穩架 / 小鏡極易", tip: "位於北斗斗柄正下方，角距達 19 角秒，入門小望遠鏡秒拆！" },
  { id: "dbl-trapezium", hip: 26220, zh: "獵戶座四合星（θ¹ Ori）", en: "Trapezium", constId: "Ori", sepArcsec: 13.0, mags: "5.1–8.0 (4星)", colors: ["#93c5fd", "#e0f2fe"], colorDesc: "藍白新生幼星梯形群", gear: "🔭 小型望遠鏡 (40×+)", tip: "藏身於 M42 獵戶座大星雲核心，點亮整片星雲嘅四顆年輕巨星。" },
  { id: "dbl-izar", hip: 72105, zh: "梗河一（牧夫座 ε）", en: "Izar (Pulcherrima)", constId: "Boo", sepArcsec: 2.9, mags: "2.5 + 4.8", colors: ["#f59e0b", "#60a5fa"], colorDesc: "金橙 ＋ 藍綠", gear: "🔬 中型望遠鏡 (120×+)", tip: "天文學家斯特魯維讚譽為「最美雙星（Pulcherrima）」，考驗大氣寧靜度。" },
  { id: "dbl-rigel", hip: 24436, zh: "參宿七（獵戶座 β）", en: "Rigel", constId: "Ori", sepArcsec: 9.5, mags: "0.2 + 6.8", colors: ["#93c5fd", "#cbd5e1"], colorDesc: "耀眼藍超巨星 ＋ 微弱伴星", gear: "🔭 小型望遠鏡 (80mm+)", tip: "星等相差近 7 等，喺強光旁捉出 6.8 等小伴星係極佳鏡片對比度測試。" },
  { id: "dbl-polaris", hip: 11767, zh: "北極星（小熊座 α）", en: "Polaris", constId: "UMi", sepArcsec: 18.4, mags: "2.0 + 9.1", colors: ["#fef08a", "#94a3b8"], colorDesc: "淡黃主星 ＋ 幽暗伴星", gear: "🔭 小型望遠鏡 (60mm+)", tip: "全年終夜不動，隨時適合喺市區練習拆星。" },
  { id: "dbl-acrab", hip: 78820, zh: "房宿四（天蠍座 β）", en: "Acrab (Graffias)", constId: "Sco", sepArcsec: 13.6, mags: "2.6 + 4.9", colors: ["#bae6fd", "#e0f2fe"], colorDesc: "清澈藍白雙星", gear: "🔭 雙筒穩架 / 小鏡極易", tip: "天蠍座頭部北側亮星，夏季極易拆開且乾淨俐落。" },
  { id: "dbl-gammadel", hip: 102531, zh: "瓢瓜一（海豚座 γ）", en: "Gamma Delphini", constId: "Del", sepArcsec: 9.0, mags: "4.3 + 5.1", colors: ["#fbbf24", "#86efac"], colorDesc: "金黃 ＋ 淡翡翠綠", gear: "🔭 小型望遠鏡", tip: "夏秋海豚座菱形頂端，罕見帶有淡淡黃綠色視覺對比。" },
  { id: "dbl-mesarthim", hip: 8832, zh: "婁宿二（白羊座 γ）", en: "Mesarthim", constId: "Ari", sepArcsec: 7.4, mags: "4.5 + 4.6", colors: ["#f8fafc", "#f8fafc"], colorDesc: "雙胞胎等亮純白雙星", gear: "🔭 小型望遠鏡", tip: "1664 年胡克最早發現嘅雙星之一，兩星亮度幾乎完全相等。" },
  { id: "dbl-rasalgethi", hip: 84345, zh: "帝座（武仙座 α）", en: "Rasalgethi", constId: "Her", sepArcsec: 4.7, mags: "3.5 + 5.4", colors: ["#f97316", "#34d399"], colorDesc: "火紅巨星 ＋ 藍綠伴星", gear: "🔭 小型望遠鏡 (80×+)", tip: "夏季武仙座南端極具戲劇色彩對比嘅紅綠雙星。" },
  { id: "dbl-alphacen", hip: 71683, zh: "南門二（半人馬座 α）", en: "Alpha Centauri", constId: "Cen", sepArcsec: 9.5, mags: "0.0 + 1.3", colors: ["#fde047", "#fb923c"], colorDesc: "極亮金黃 ＋ 暖橙雙星", gear: "🔭 小型望遠鏡（春末南低空）", tip: "距離太陽系最近恆星系統（4.37 光年）！香港四至六月南方低空可見。" },
];

/**
 * Famous Ecliptic Star Clusters & First-Magnitude Stars for Annual Moon Conjunctions
 * All J2000 coordinates & HIP/DSO IDs verified against data/dsos.json & data/stars.json.
 */
export const MOON_CONJUNCTION_TARGETS = [
  { id: "dso-M45", dsoId: "M45", kind: "dso", constId: "Tau", zh: "七姊妹星團（M45 昴宿）", shortZh: "七姊妹星團", en: "Pleiades (M45)", ra: 56.75, dec: 24.12, mag: 1.6, maxSepDeg: 5.0, descTip: "著名疏散星團緊鄰明月，雙筒望遠鏡同框極為震撼！" },
  { id: "dso-M44", dsoId: "M44", kind: "dso", constId: "Cnc", zh: "蜂巢星團（M44 鬼宿）", shortZh: "蜂巢星團", en: "Beehive Cluster (M44)", ra: 130.10, dec: 19.67, mag: 3.7, maxSepDeg: 5.0, descTip: "雙筒望遠鏡下星團細星環繞月影，極富層次感。" },
  { id: "dso-Mel25", dsoId: "Mel25", kind: "dso", constId: "Tau", zh: "畢宿星團（Mel 25）", shortZh: "畢宿星團", en: "Hyades Cluster", ra: 66.75, dec: 15.87, mag: 0.5, maxSepDeg: 5.0, descTip: "金牛座 V 字頭大型疏散星團伴月，肉眼與雙筒俱佳。" },
  { id: "star-49669", hip: 49669, kind: "star", constId: "Leo", zh: "軒轅十四（獅子座 α）", shortZh: "軒轅十四", en: "Regulus", ra: 152.09, dec: 11.97, mag: 1.36, maxSepDeg: 5.0, descTip: "最貼近黃道嘅一等亮星與月同框，市區肉眼清晰易見。" },
  { id: "star-65474", hip: 65474, kind: "star", constId: "Vir", zh: "角宿一（室女座 α）", shortZh: "角宿一", en: "Spica", ra: 201.30, dec: -11.16, mag: 0.98, maxSepDeg: 5.0, descTip: "春季藍白一等亮星緊伴明月，高對比度極易辨認。" },
  { id: "star-80763", hip: 80763, kind: "star", constId: "Sco", zh: "心宿二（天蠍座 α）", shortZh: "心宿二", en: "Antares", ra: 247.35, dec: -26.43, mag: 1.06, maxSepDeg: 5.0, descTip: "火紅超巨星「大火」伴月，紅白色彩對比奪目。" },
  { id: "star-21421", hip: 21421, kind: "star", constId: "Tau", zh: "畢宿五（金牛座 α）", shortZh: "畢宿五", en: "Aldebaran", ra: 68.98, dec: 16.51, mag: 0.87, maxSepDeg: 5.0, descTip: "金牛座橙紅巨星「牛眼」伴月，秋冬夜空經典景致。" },
];

const METEOR_SHOWER_BY_CODE = new Map(METEOR_SHOWERS.map((sh) => [sh.code, sh]));

/** Look up a major IMO meteor shower definition by its 3-letter IAU code */
export function getMeteorShowerByCode(code) {
  if (!code) return null;
  return METEOR_SHOWER_BY_CODE.get(String(code).toUpperCase()) || null;
}

/** Wrap-safe check whether solar longitude `solLon` (deg) falls inside [startLam, finishLam] */
export function isSolarLonInRange(solLon, startLam, finishLam) {
  const s = normDeg(solLon);
  const a = normDeg(startLam);
  const b = normDeg(finishLam);
  return a <= b ? (s >= a && s <= b) : (s >= a || s <= b);
}

/**
 * Compute continuous solar-longitude drifted meteor radiant coordinates & live activity state.
 * Matches Stellarium MeteorShower.cpp (IMO Working List / IAU MDC linear drift per deg solar longitude):
 *   dLam = wrap180(lambda_sun - peakLam)
 *   ra(t)  = normDeg(ra_peak  + dRa  * dLam)
 *   dec(t) = clamp(dec_peak + dDec * dLam, -89.9, 89.9)
 */
export function computeMeteorRadiantAtDate(shower, date, latDeg, lonDeg, precomputedSolLon = null, precomputedLst = null) {
  const sh = typeof shower === "string" ? getMeteorShowerByCode(shower) : shower;
  if (!sh) return null;

  const solLon = precomputedSolLon != null
    ? normDeg(precomputedSolLon)
    : computeSun(date, latDeg, lonDeg).lonEcl;
  const lstNow = precomputedLst != null ? normDeg(precomputedLst) : lstDeg(date, lonDeg);

  const dLam = wrap180(solLon - sh.peakLam);
  const ra = normDeg(sh.ra + (sh.dRa || 0) * dLam);
  const dec = clamp(sh.dec + (sh.dDec || 0) * dLam, -89.9, 89.9);
  const hor = raDecToAltAz(ra, dec, latDeg, lstNow, true);

  const isActive = isSolarLonInRange(solLon, sh.startLam, sh.finishLam);
  const isPeak = isActive && Math.abs(dLam) <= 1.05;
  const daysFromPeak = dLam / 0.9856;
  const roundedDays = Math.round(daysFromPeak);
  const daySign = roundedDays > 0 ? `+${roundedDays}` : `${roundedDays}`;

  let statusKey = "outside";
  let statusLabel = "💤 活躍期外（外推輻射點）";
  let shortStatus = "活躍期外";
  if (isPeak) {
    statusKey = "peak";
    statusLabel = "🔥 極大期";
    shortStatus = "🔥 極大期";
  } else if (isActive) {
    statusKey = "active";
    statusLabel = `✨ 活躍期（距極大 ${daySign} 日）`;
    shortStatus = `✨ 距極大 ${daySign}日`;
  }

  return {
    ...sh,
    peakRa: sh.ra,
    peakDec: sh.dec,
    ra,
    dec,
    az: hor.az,
    alt: hor.alt,
    solLon,
    dLam,
    daysFromPeak,
    isActive,
    isPeak,
    statusKey,
    statusLabel,
    shortStatus,
  };
}

/**
 * Sample the full active-window radiant drift track [startLam..finishLam] for a meteor shower,
 * returning J2000 (ra, dec) plus live horizontal (az, alt) and approximate calendar date labels (`M/D`).
 */
export function computeMeteorRadiantTrack(shower, date, latDeg, lonDeg, { lstNow = null, precomputedSolLon = null } = {}) {
  const sh = typeof shower === "string" ? getMeteorShowerByCode(shower) : shower;
  if (!sh) return [];

  const curSolLon = precomputedSolLon != null
    ? normDeg(precomputedSolLon)
    : computeSun(date, latDeg, lonDeg).lonEcl;
  const lst = lstNow != null ? normDeg(lstNow) : lstDeg(date, lonDeg);

  // Span in degrees of solar longitude from startLam forward to finishLam
  let span = normDeg(sh.finishLam - sh.startLam);
  if (span <= 0.1 || span > 180) span = 16;

  // Choose clean step density (1° for short showers up to 5° for 70-day showers)
  const stepDeg = span <= 12 ? 1 : span <= 24 ? 2 : span <= 45 ? 3 : 4;
  const peakOffset = normDeg(sh.peakLam - sh.startLam);

  // Build ordered offsets from startLam -> finishLam, always including 0, peakOffset, and span
  const offsets = new Set([0, span]);
  if (peakOffset >= 0 && peakOffset <= span) offsets.add(peakOffset);
  for (let off = stepDeg; off < span; off += stepDeg) {
    offsets.add(off);
  }
  const sortedOffsets = Array.from(offsets).sort((a, b) => a - b);

  // Estimate date of each sample relative to `date` using solar longitude delta (~0.9856°/day)
  const baseMs = date.getTime();
  const points = [];
  for (const off of sortedOffsets) {
    const lam = normDeg(sh.startLam + off);
    const dLamFromPeak = wrap180(lam - sh.peakLam);
    const ra = normDeg(sh.ra + (sh.dRa || 0) * dLamFromPeak);
    const dec = clamp(sh.dec + (sh.dDec || 0) * dLamFromPeak, -89.9, 89.9);
    const hor = raDecToAltAz(ra, dec, latDeg, lst, true);

    const dLamFromNow = wrap180(lam - curSolLon);
    const approxDate = new Date(baseMs + (dLamFromNow / 0.9856) * 86400000);
    const label = `${approxDate.getMonth() + 1}/${approxDate.getDate()}`;
    const isPeak = Math.abs(dLamFromPeak) < 0.05;
    const isEndpoint = off === 0 || off === span;

    points.push({
      lam,
      dLam: dLamFromPeak,
      ra,
      dec,
      az: hor.az,
      alt: hor.alt,
      date: approxDate,
      label,
      isPeak,
      isEndpoint,
    });
  }
  return points;
}

/** Check which IMO meteor showers are currently active around `date` and return solar-longitude drifted radiants */
export function getActiveMeteorShowers(date, latDeg, lonDeg, { includeLockedCode = null, precomputedSolLon = null, precomputedLst = null } = {}) {
  const solLon = precomputedSolLon != null
    ? normDeg(precomputedSolLon)
    : computeSun(date, latDeg, lonDeg).lonEcl;
  const lstNow = precomputedLst != null ? normDeg(precomputedLst) : lstDeg(date, lonDeg);
  const lockedCode = includeLockedCode ? String(includeLockedCode).toUpperCase() : null;

  const active = [];
  for (const sh of METEOR_SHOWERS) {
    const inRange = isSolarLonInRange(solLon, sh.startLam, sh.finishLam);
    const forceLocked = lockedCode && sh.code === lockedCode;
    if (!inRange && !forceLocked) continue;

    const drifted = computeMeteorRadiantAtDate(sh, date, latDeg, lonDeg, solLon, lstNow);
    if (!drifted) continue;
    drifted.isLockedExtrapolated = !inRange && Boolean(forceLocked);
    active.push(drifted);
  }
  return active;
}

/** Resolve all 16 city colorful double stars against live stars.json + observer sky */
export function resolveCityDoubleStars({ stars, lat, lst }) {
  const starMap = new Map();
  if (stars && stars.stars) {
    for (const s of stars.stars) starMap.set(s[0], s);
  }
  return CITY_DOUBLE_STARS.map((d) => {
    const row = starMap.get(d.hip);
    const ra = row ? row[1] : 0;
    const dec = row ? row[2] : 0;
    const mag = row ? row[3] : 3.0;
    const hor = raDecToAltAz(ra, dec, lat, lst, true);
    return {
      ...d,
      kind: "star",
      nameZh: d.zh,
      nameEn: d.en,
      ra,
      dec,
      mag,
      az: hor.az,
      alt: hor.alt,
      visibleNow: hor.alt > 10,
    };
  }).sort((a, b) => (b.visibleNow ? 1 : 0) - (a.visibleNow ? 1 : 0) || b.alt - a.alt);
}

function wrap180(deg) {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  return d === -180 ? 180 : d;
}

function formatLocalHHMM(dt) {
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

/**
 * Pick the nearest local viewing timestamp (evening / night / dawn) to an exact conjunction `exactMs`,
 * or keep `exactMs` directly if the Moon is already up in dark twilight at the observer's location.
 */
function pickBestConjunctionViewingMs(exactMs, targetRa, sunRa, moonAtExact, sunAtExact) {
  if (sunAtExact && moonAtExact && sunAtExact.trueAlt <= -6 && moonAtExact.alt >= 5) {
    return { jumpMs: exactMs, skyPeriodZh: "當時夜空直接可見" };
  }
  const dRa = wrap180(targetRa - sunRa);
  let targetHour = 22;
  let targetMin = 30;
  let skyPeriodZh = "深夜高空";
  if (dRa > 0 && dRa < 115) {
    targetHour = 19;
    targetMin = 45;
    skyPeriodZh = "傍晚西空";
  } else if (dRa < 0 && dRa > -115) {
    targetHour = 5;
    targetMin = 15;
    skyPeriodZh = "黎明東空";
  }
  const base = new Date(exactMs);
  let bestMs = exactMs;
  let bestDiff = Infinity;
  for (let dOff = -1; dOff <= 1; dOff++) {
    const cand = new Date(base.getFullYear(), base.getMonth(), base.getDate() + dOff, targetHour, targetMin, 0).getTime();
    const diff = Math.abs(cand - exactMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestMs = cand;
    }
  }
  return { jumpMs: bestMs, skyPeriodZh };
}

/**
 * Refine a candidate Moon conjunction around `candMs` to ±1 minute precision using:
 *   1) 1-hour scan over [-28h, +28h]
 *   2) 12-iteration golden-section minimization over [bestH - 1.5h, bestH + 1.5h]
 */
function refineMoonConjunction(candMs, evalTargetAtMs, latDeg, lonDeg) {
  const hourMs = 3600000;
  const evalSep = (ms) => {
    const dt = new Date(ms);
    const sun = computeSun(dt, latDeg, lonDeg);
    const moon = computeMoon(dt, latDeg, lonDeg, sun);
    const tgt = evalTargetAtMs(dt, sun);
    if (!tgt) return { sep: 180, sun, moon, tgt: null };
    const sep = angularSeparationDeg(tgt.ra, tgt.dec, moon.ra, moon.dec);
    return { sep, sun, moon, tgt };
  };

  let bestHMs = candMs;
  let bestHSep = Infinity;
  for (let h = -28; h <= 28; h++) {
    const ms = candMs + h * hourMs;
    const r = evalSep(ms);
    if (r.sep < bestHSep) {
      bestHSep = r.sep;
      bestHMs = ms;
    }
  }

  // Golden-section search on [a, b] = [bestHMs - 1.5h, bestHMs + 1.5h]
  const invPhi = (Math.sqrt(5) - 1) / 2;
  let a = bestHMs - 1.5 * hourMs;
  let b = bestHMs + 1.5 * hourMs;
  let c = b - (b - a) * invPhi;
  let d = a + (b - a) * invPhi;
  let fc = evalSep(c).sep;
  let fd = evalSep(d).sep;

  for (let it = 0; it < 12; it++) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - (b - a) * invPhi;
      fc = evalSep(c).sep;
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + (b - a) * invPhi;
      fd = evalSep(d).sep;
    }
  }

  const exactMs = Math.round(((a + b) * 0.5) / 60000) * 60000;
  const res = evalSep(exactMs);
  if (!res.tgt) return null;
  const sunSep = angularSeparationDeg(res.tgt.ra, res.tgt.dec, res.sun.ra, res.sun.dec);
  return {
    exactMs,
    exactDate: new Date(exactMs),
    minSepDeg: res.sep,
    sunSep,
    sun: res.sun,
    moon: res.moon,
    tgt: res.tgt,
  };
}

/**
 * Compute comprehensive Full-Year Astronomical Events Calendar for ANY year:
 *  - Equinoxes & Solstices (exact solar longitude 0°/90°/180°/270°)
 *  - Outer Planet Oppositions (Mars, Jupiter, Saturn)
 *  - Inner Planet Greatest Eastern / Western Elongations (Mercury, Venus)
 *  - Close Bright Planet-Planet Conjunctions (<2.2°)
 *  - High-Precision All-5-Planet Moon Conjunctions (<=6.0°, ±1 min exact solver)
 *  - High-Precision Famous Star Cluster & Ecliptic 1st-Mag Star Moon Conjunctions (M45, M44, Mel25, Regulus, Spica, Antares, Aldebaran, <=5.0°)
 *  - Supermoons (Full Moon with distKm <= 362,000)
 *  - 12 Major IMO Meteor Showers (with real Moon illumination interference check!)
 *  - NASA GSFC Solar & Lunar Eclipses (2026–2028)
 */
export function computeAnnualAstroCalendar(year, latDeg = 22.3578, lonDeg = 114.3745) {
  const events = [];
  const dayMs = 86400000;
  const startMs = Date.UTC(year, 0, 1, 12, 0, 0);
  const endMs = Date.UTC(year + 1, 0, 1, 12, 0, 0);
  const totalDays = Math.round((endMs - startMs) / dayMs);

  // Pre-sample daily solar, lunar & planetary positions with ±2 day boundary margin so Jan 1 / Dec 31 conjunctions are never clipped
  const padDays = 2;
  const allDays = [];
  for (let i = -padDays; i <= totalDays + padDays; i++) {
    const dt = new Date(startMs + i * dayMs);
    const sun = computeSun(dt, latDeg, lonDeg);
    const moon = computeMoon(dt, latDeg, lonDeg, sun);
    const planets = computePlanets(dt, latDeg, lonDeg, sun);
    allDays.push({ dt, sun, moon, planets });
  }
  // `days` slice aligned strictly to [0..totalDays] for seasonal/opposition/elongation loops
  const days = allDays.slice(padDays, padDays + totalDays + 1);

  // 1. Equinoxes & Solstices (solar ecliptic longitude crossings)
  const seasons = [
    { lon: 0, zh: "春分", en: "Vernal Equinox", desc: "太陽直射赤道，全球晝夜平分，春季星空登場。" },
    { lon: 90, zh: "夏至", en: "Summer Solstice", desc: "北半球白晝最長、正午太陽最高，夏季銀河升空。" },
    { lon: 180, zh: "秋分", en: "Autumnal Equinox", desc: "太陽再次直射赤道，秋高氣爽適合通宵觀星。" },
    { lon: 270, zh: "冬至", en: "Winter Solstice", desc: "北半球黑夜最長，觀賞獵戶座與冬季大六邊形黃金夜！" },
  ];
  for (let i = 1; i <= totalDays; i++) {
    const prevLon = days[i - 1].sun.lonEcl;
    const curLon = days[i].sun.lonEcl;
    for (const s of seasons) {
      const d0 = wrap180(prevLon - s.lon);
      const d1 = wrap180(curLon - s.lon);
      if (d0 <= 0 && d1 > 0 && d1 - d0 < 15) {
        const frac = -d0 / (d1 - d0 || 1);
        const evDt = new Date(days[i - 1].dt.getTime() + frac * dayMs);
        events.push({
          id: `season_${year}_${s.lon}`,
          cat: "season",
          icon: "☀️",
          date: evDt,
          titleZh: s.zh,
          titleEn: s.en,
          badge: "節氣天文",
          desc: s.desc,
          focusTarget: { id: "sun", kind: "sun", nameZh: "太陽", nameEn: "Sun" },
          jumpMs: new Date(evDt.getFullYear(), evDt.getMonth(), evDt.getDate(), 12, 0, 0).getTime(),
        });
      }
    }
  }

  // 2. Supermoons (Full Moon peaks with distKm <= 362,000)
  for (let i = 1; i < totalDays; i++) {
    const e0 = wrap180(days[i - 1].moon.elongation - 180);
    const e1 = wrap180(days[i].moon.elongation - 180);
    if (e0 <= 0 && e1 > 0 && e1 - e0 < 30) {
      const frac = -e0 / (e1 - e0 || 1);
      const evDt = new Date(days[i - 1].dt.getTime() + frac * dayMs);
      const mExact = computeMoon(evDt, latDeg, lonDeg);
      if (mExact.distKm <= 362000) {
        events.push({
          id: `supermoon_${year}_${evDt.getMonth()}_${evDt.getDate()}`,
          cat: "moon",
          icon: "🌕",
          date: evDt,
          titleZh: `超級滿月（距地 ${(mExact.distKm / 1000).toFixed(1)} 萬公里）`,
          titleEn: "Supermoon",
          badge: "超級月亮",
          desc: "滿月適逢月球近地點，視直徑較平時大、亮度更高，適合傍晚拍月出。",
          focusTarget: { id: "moon", kind: "moon", nameZh: "月球（超級滿月）", nameEn: "Supermoon" },
          jumpMs: evDt.getTime(),
        });
      }
    }
  }

  // 3. Outer Planet Oppositions (Mars, Jupiter, Saturn) & Inner Planet Greatest Elongations (Mercury, Venus)
  const planetIds = ["Mercury", "Venus", "Mars", "Jupiter", "Saturn"];
  for (const pid of planetIds) {
    const elongArr = days.map((d) => {
      const p = d.planets.find((x) => x.id === pid);
      if (!p) return 0;
      return angularSeparationDeg(p.ra, p.dec, d.sun.ra, d.sun.dec);
    });
    const isInner = pid === "Mercury" || pid === "Venus";
    const minPeak = pid === "Mercury" ? 17.5 : pid === "Venus" ? 44.0 : 172.0;

    for (let i = 1; i < totalDays; i++) {
      if (elongArr[i] >= minPeak && elongArr[i] > elongArr[i - 1] && elongArr[i] >= elongArr[i + 1]) {
        const p = days[i].planets.find((x) => x.id === pid);
        const evDt = days[i].dt;
        if (isInner) {
          // East of Sun (dRA > 0) = Evening sky; West of Sun (dRA < 0) = Morning sky
          const dRa = wrap180(p.ra - days[i].sun.ra);
          const isEast = dRa > 0;
          const dirLabel = isEast ? "東大距（傍晚西空）" : "西大距（清晨東空）";
          events.push({
            id: `elong_${year}_${pid}_${i}`,
            cat: "planet",
            icon: "🪐",
            date: evDt,
            titleZh: `${p.nameZh}${dirLabel} · 距角 ${elongArr[i].toFixed(1)}°`,
            titleEn: `${p.nameEn} Greatest ${isEast ? "Eastern" : "Western"} Elongation`,
            badge: "最佳觀測",
            desc: `${p.nameZh}與太陽視距達最大（${p.mag.toFixed(1)} 等），為全年最容易搵到${p.nameZh}嘅黃金時期！`,
            focusTarget: { id: `planet-${p.id}`, kind: "planet", planetId: p.id, nameZh: p.nameZh, nameEn: p.nameEn },
            jumpMs: new Date(evDt.getFullYear(), evDt.getMonth(), evDt.getDate(), isEast ? 19 : 5, 30, 0).getTime(),
          });
        } else {
          events.push({
            id: `opp_${year}_${pid}_${i}`,
            cat: "planet",
            icon: "🪐",
            date: evDt,
            titleZh: `${p.nameZh}衝日（全年最亮 ${p.mag.toFixed(1)} 等）`,
            titleEn: `${p.nameEn} at Opposition`,
            badge: "衝日大景",
            desc: `${p.nameZh}與太陽分居地球兩側，整夜高掛、距離最近且視直徑最大，望遠鏡觀測最佳！`,
            focusTarget: { id: `planet-${p.id}`, kind: "planet", planetId: p.id, nameZh: p.nameZh, nameEn: p.nameEn },
            jumpMs: new Date(evDt.getFullYear(), evDt.getMonth(), evDt.getDate(), 23, 0, 0).getTime(),
          });
        }
      }
    }
  }

  // 4. Close Bright Planet-Planet Conjunctions (<2.2° separation, away from Sun >14°)
  const brightPairs = [
    ["Venus", "Jupiter"], ["Venus", "Mars"], ["Venus", "Saturn"],
    ["Mars", "Jupiter"], ["Mars", "Saturn"], ["Jupiter", "Saturn"],
    ["Mercury", "Venus"],
  ];
  for (const [aId, bId] of brightPairs) {
    const seps = days.map((d) => {
      const a = d.planets.find((x) => x.id === aId);
      const b = d.planets.find((x) => x.id === bId);
      return a && b ? angularSeparationDeg(a.ra, a.dec, b.ra, b.dec) : 180;
    });
    for (let i = 1; i < totalDays; i++) {
      if (seps[i] < 2.2 && seps[i] < seps[i - 1] && seps[i] <= seps[i + 1]) {
        const a = days[i].planets.find((x) => x.id === aId);
        const b = days[i].planets.find((x) => x.id === bId);
        const sunSep = angularSeparationDeg(a.ra, a.dec, days[i].sun.ra, days[i].sun.dec);
        if (sunSep < 14) continue;
        const evDt = days[i].dt;
        events.push({
          id: `conj_${year}_${aId}_${bId}_${i}`,
          cat: "planet",
          icon: "✨",
          date: evDt,
          titleZh: `${a.nameZh}合${b.nameZh}（相距 ${seps[i].toFixed(1)}°）`,
          titleEn: `${a.nameEn}–${b.nameEn} Conjunction`,
          badge: "行星相合",
          desc: `兩顆亮行星極近距離同框，肉眼與雙筒望遠鏡極之賞心悅目！`,
          focusTarget: { id: `planet-${a.id}`, kind: "planet", planetId: a.id, nameZh: `${a.nameZh}合${b.nameZh}`, nameEn: `${a.nameEn} & ${b.nameEn}` },
          jumpMs: new Date(evDt.getFullYear(), evDt.getMonth(), evDt.getDate(), 20, 0, 0).getTime(),
        });
      }
    }
  }

  // 5. High-Precision All-5-Planet Moon Conjunctions (<= 7.8° covers full lunar nodal inclination, Sun sep >= 14°, exact minute solver)
  for (const pid of ["Mercury", "Venus", "Mars", "Jupiter", "Saturn"]) {
    const seps = allDays.map((d) => {
      const p = d.planets.find((x) => x.id === pid);
      return p ? angularSeparationDeg(p.ra, p.dec, d.moon.ra, d.moon.dec) : 180;
    });
    let lastAddedMs = -Infinity;
    for (let i = 1; i < allDays.length - 1; i++) {
      if (seps[i] < 13.5 && seps[i] <= seps[i - 1] && seps[i] <= seps[i + 1]) {
        const ref = refineMoonConjunction(
          allDays[i].dt.getTime(),
          (dt, sun) => computePlanets(dt, latDeg, lonDeg, sun).find((x) => x.id === pid),
          latDeg,
          lonDeg
        );
        if (!ref) continue;
        if (ref.exactDate.getFullYear() !== year) continue;
        if (ref.minSepDeg > 7.8 || ref.sunSep < 14.0) continue;
        if (ref.exactMs - lastAddedMs < 15 * dayMs) continue;
        lastAddedMs = ref.exactMs;

        const p = ref.tgt;
        const view = pickBestConjunctionViewingMs(ref.exactMs, p.ra, ref.sun.ra, ref.moon, ref.sun);
        const moonPct = Math.round((ref.moon.illumination ?? 0.5) * 100);
        const isUltraClose = ref.minSepDeg <= 1.3;
        const isFeatured = ref.minSepDeg <= 2.5;
        const badge = isUltraClose
          ? "🔥 超近 · 機會掠過/月掩"
          : isFeatured
            ? "✨ 極近同框"
            : "🌙 行星合月";

        events.push({
          id: `mconj_planet_${year}_${pid}_${ref.exactDate.getMonth() + 1}_${ref.exactDate.getDate()}`,
          cat: "mconj_planet",
          featuredInAll: isFeatured,
          minSepDeg: Math.round(ref.minSepDeg * 100) / 100,
          sunSepDeg: Math.round(ref.sunSep * 10) / 10,
          planetId: pid,
          icon: isUltraClose ? "🔥" : "🌙",
          date: ref.exactDate,
          titleZh: `${p.nameZh}合月（最近 ${ref.minSepDeg.toFixed(1)}°）`,
          titleEn: `Moon–${p.nameEn} Conjunction`,
          badge,
          desc: `最近時刻 ${formatLocalHHMM(ref.exactDate)}（${view.skyPeriodZh}）· ${p.nameZh} ${p.mag.toFixed(1)} 等伴${ref.moon.phaseZh} (${moonPct}%)，距太陽 ${Math.round(ref.sunSep)}°。`,
          focusTarget: { id: `planet-${p.id}`, kind: "planet", planetId: p.id, nameZh: `${p.nameZh}合月`, nameEn: `${p.nameEn} & Moon` },
          jumpMs: view.jumpMs,
        });
      }
    }
  }

  // 5b. High-Precision Famous Star Clusters & Ecliptic 1st-Mag Stars Moon Conjunctions (<= 5.0°, Sun sep >= 14°)
  for (const tgt of MOON_CONJUNCTION_TARGETS) {
    const seps = allDays.map((d) => angularSeparationDeg(tgt.ra, tgt.dec, d.moon.ra, d.moon.dec));
    let lastAddedMs = -Infinity;
    for (let i = 1; i < allDays.length - 1; i++) {
      if (seps[i] < 11.5 && seps[i] <= seps[i - 1] && seps[i] <= seps[i + 1]) {
        const ref = refineMoonConjunction(
          allDays[i].dt.getTime(),
          () => tgt,
          latDeg,
          lonDeg
        );
        if (!ref) continue;
        if (ref.exactDate.getFullYear() !== year) continue;
        if (ref.minSepDeg > tgt.maxSepDeg || ref.sunSep < 14.0) continue;
        if (ref.exactMs - lastAddedMs < 15 * dayMs) continue;
        lastAddedMs = ref.exactMs;

        const view = pickBestConjunctionViewingMs(ref.exactMs, tgt.ra, ref.sun.ra, ref.moon, ref.sun);
        const moonPct = Math.round((ref.moon.illumination ?? 0.5) * 100);
        const isUltraClose = ref.minSepDeg <= 1.3;
        const isFeatured = ref.minSepDeg <= 2.5;
        const badge = isUltraClose
          ? "🔥 超近 · 機會掠過/月掩"
          : isFeatured
            ? "✨ 極近同框"
            : "✨ 星月同框";

        const focusTarget = tgt.kind === "dso"
          ? {
              id: tgt.id,
              kind: "dso",
              constId: tgt.constId,
              nameZh: tgt.zh,
              nameEn: tgt.en,
              ra: tgt.ra,
              dec: tgt.dec,
              mag: tgt.mag,
              dso: { id: tgt.dsoId, type: "OC", mag: tgt.mag, maxBortle: tgt.dsoId === "M44" ? 6 : 8, desc: tgt.descTip },
            }
          : {
              id: tgt.id,
              kind: "star",
              hip: tgt.hip,
              constId: tgt.constId,
              nameZh: tgt.zh,
              nameEn: tgt.en,
              ra: tgt.ra,
              dec: tgt.dec,
              mag: tgt.mag,
            };

        events.push({
          id: `mconj_star_${year}_${tgt.id}_${ref.exactDate.getMonth() + 1}_${ref.exactDate.getDate()}`,
          cat: "mconj_star",
          featuredInAll: isFeatured,
          minSepDeg: Math.round(ref.minSepDeg * 100) / 100,
          sunSepDeg: Math.round(ref.sunSep * 10) / 10,
          targetId: tgt.id,
          icon: isUltraClose ? "🔥" : "✨",
          date: ref.exactDate,
          titleZh: `${tgt.shortZh}合月（最近 ${ref.minSepDeg.toFixed(1)}°）`,
          titleEn: `Moon–${tgt.en} Conjunction`,
          badge,
          desc: `最近時刻 ${formatLocalHHMM(ref.exactDate)}（${view.skyPeriodZh}）· ${ref.moon.phaseZh} (${moonPct}%) 伴${tgt.zh}，${tgt.descTip}`,
          focusTarget,
          jumpMs: view.jumpMs,
        });
      }
    }
  }

  // 6. 12 Major Annual IMO Meteor Showers (with real Moon interference check for that year!)
  for (const sh of METEOR_SHOWERS) {
    const evDt = new Date(year, sh.peakM - 1, sh.peakD, 2, 0, 0);
    const moon = computeMoon(evDt, latDeg, lonDeg);
    const moonPct = Math.round(moon.illumination * 100);
    const moonNote = moonPct <= 25
      ? `✨ 月光極弱 (${moonPct}%) · 觀測條件極佳`
      : moonPct <= 60
        ? `🌗 半月干擾中等 (${moonPct}%)`
        : `🌕 月光較強 (${moonPct}%) · 建議背對月亮觀賞`;
    events.push({
      id: `meteor_${year}_${sh.code}`,
      cat: "meteor",
      icon: "🌠",
      date: evDt,
      titleZh: `${sh.zh}極大期（ZHR ~${sh.zhr}）`,
      titleEn: `${sh.en} Peak`,
      badge: `ZHR ${sh.zhr}`,
      desc: `${moonNote} · ${sh.tip}`,
      radiant: { ra: sh.ra, dec: sh.dec, dRa: sh.dRa, dDec: sh.dDec, peakLam: sh.peakLam, code: sh.code },
      focusTarget: {
        id: `meteor-${sh.code}`,
        kind: "dso",
        isMeteorRadiant: true,
        showerCode: sh.code,
        iauNo: sh.iauNo,
        zhr: sh.zhr,
        dRa: sh.dRa,
        dDec: sh.dDec,
        peakLam: sh.peakLam,
        startLam: sh.startLam,
        finishLam: sh.finishLam,
        speed: sh.speed,
        parent: sh.parent,
        nameZh: `${sh.zh}輻射點`,
        nameEn: `${sh.en} Radiant (ZHR ${sh.zhr})`,
        ra: sh.ra,
        dec: sh.dec,
        mag: 2.0,
        dso: { type: "NB", sizeArcmin: 30, maxBortle: 7, desc: `母天體：${sh.parent} · ${sh.tip}` },
      },
      jumpMs: evDt.getTime(),
    });
  }

  // 7. Verified NASA GSFC Solar & Lunar Eclipses for that year
  for (const ec of NASA_ECLIPSES_2026_2028) {
    const evDt = new Date(ec.dateUtc);
    if (evDt.getFullYear() !== year) continue;
    events.push({
      id: `eclipse_${ec.dateUtc}`,
      cat: "eclipse",
      icon: ec.kind === "lunar" ? "🩸" : "🌑",
      date: evDt,
      titleZh: ec.zh,
      titleEn: ec.en,
      badge: ec.hkVis ? "✨ 香港可見" : "全球天象",
      desc: `${ec.region}（食甚 UTC ${ec.dateUtc.slice(11, 16)} · 出處：NASA GSFC）`,
      focusTarget: ec.kind === "lunar"
        ? { id: "moon", kind: "moon", nameZh: ec.zh, nameEn: ec.en }
        : { id: "sun", kind: "sun", nameZh: ec.zh, nameEn: ec.en },
      jumpMs: evDt.getTime(),
    });
  }

  events.sort((a, b) => a.date.getTime() - b.date.getTime());
  return events;
}
