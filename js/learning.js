/**
 * js/learning.js — Tonight's Personalized Study Plan, Interactive Sky Quiz,
 * Personal Observing Log (5 Achievement Checklists + JSON Backup) & Stargazing Field Handbook.
 */

import {
  clamp,
  computeMoon,
  computePlanets,
  computeSun,
  DEG2RAD,
  findTonightDarkTime,
  lstDeg,
  normDeg,
  RAD2DEG,
  raDecToAltAz,
} from "./astro.js";
import { resolveCityDoubleStars } from "./astro-calendar.js";
import { computeMoonPhysical, evaluateLunarFeatureLighting } from "./moon-atlas.js";
import { resolveStarHopGuide, STAR_HOP_GUIDES } from "./star-hopping.js";
import { computeSkyState, dsoVisibility, binocularDsoVisibility } from "./visibility.js";

const OBS_LOG_KEY = "localskymap_obs_log_v1";

/** 6 Offline Stargazing Field Handbook Cards */
export const FIELD_HANDBOOK_CARDS = [
  {
    id: "hb-hand",
    icon: "✋",
    title: "伸直手臂「手掌量角法」（必學基本功）",
    summary: "出門觀星唔需要量角器——將手臂完全伸直對住夜空，你隻手就係隨身天文量角尺：",
    bullets: [
      "尾指指尖寬度 ≈ 1°（約兩個滿月並排）",
      "食指＋中指＋無名指並攏 ≈ 5°（北斗勺口天璇至天樞約 5.4°）",
      "握緊拳頭寬度 ≈ 10°（約 1.5 個 10×50 雙筒視場）",
      "拇指至尾指全力張開 ≈ 20°（獵戶座由參宿四至參宿七約 19°）",
    ],
    tip: "可於「☰ 圖層」開啟「✋ 手掌量角尺」，喺星圖即時顯示 1° / 5° / 10° / 20° 真實比例圈對照！",
  },
  {
    id: "hb-averted",
    icon: "👁",
    title: "斜視法（Averted Vision）睇清暗星雲",
    summary: "人眼視網膜正中央（黃斑）負責色彩與細節，但對微弱光線唔敏感；周圍嘅視桿細胞感光度高出數十倍！",
    bullets: [
      "睇暗弱星團、星雲（如 M31 外圍、M13、M4）時，唔好死盯目標正中心。",
      "將視線稍微移向目標旁邊約 5°–10°（朝向鼻樑外側方向效果最佳），用餘光感受目標。",
      "你會突然見到原本「睇唔到」嘅棉球光暈浮現出嚟！",
    ],
    tip: "配合雙筒望遠鏡輕輕晃動少許（視場掃動），大腦對移動微弱光斑嘅辨識度亦會大幅提升。",
  },
  {
    id: "hb-darkadapt",
    icon: "🔴",
    title: "暗適應保護與紅光夜視原則",
    summary: "雙眼由室內強光行入黑暗山頭，需要 20–30 分鐘分泌視紫質（Rhodopsin）先達到最高夜視極限。",
    bullets: [
      "只要一眼望到白光手機螢幕或電筒，暗適應會於 1 秒內歸零，要重新等 20 分鐘！",
      "務必開啟本 App 右側「👁 夜視」紅光模式，並將 iPhone 螢幕亮度調至最低。",
      "行山電筒請用紅光模式並向下照地，切勿直照同行觀星者眼睛。",
    ],
    tip: "深紅光波長（>640nm）幾乎唔會破壞視桿細胞嘅視紫質，同時仍能清楚閱讀星圖。",
  },
  {
    id: "hb-mag",
    icon: "✨",
    title: "星等（Magnitude）與雙筒視場速懂",
    summary: "星等數值越細代表越光，每差 1 等亮度相差約 2.512 倍，每差 5 等剛好相差 100 倍。",
    bullets: [
      "最亮恆星天狼星 −1.46 等、木星約 −2.5 等、滿月約 −12.7 等。",
      "香港市區（Bortle 8–9）肉眼極限約 3.5–4.0 等；萬宜東壩（Bortle 4）可達 6.0 等。",
      "雙筒「10×50 · 6.5°」代表放大 10 倍、物鏡口徑 50mm、真實可見天空直徑 6.5°（約 13 個滿月排成一線）。",
    ],
    tip: "10×50 雙筒口徑比人眼瞳孔集光力高約 50 倍，可將極限星等推進 2.5–3.5 等！",
  },
  {
    id: "hb-bortle",
    icon: "🌃",
    title: "唔同光害環境（Bortle）應該睇乜？",
    summary: "唔一定要每次入到荒山野嶺先有野睇，識得按光害揀目標一樣樂趣無窮：",
    bullets: [
      "市區 Bortle 7–9：月球環形山（晨昏線）、五大行星、木星四大衛星、ISS 太空站、16 對彩色雙星（如輦道增七、開陽）。",
      "近郊 Bortle 5–6：亮疏散星團（M45 昴宿、M44 鬼宿、C14 英仙雙星團）、M42 獵戶大星雲核心。",
      "暗空 Bortle 3–4（東壩／石澳／大澳）：夏季銀河雲帶、M31 仙女座星系、球狀星團（M13/M4/C80）與面紗星雲。",
    ],
    tip: "出發前用頂部「天氣」睇雲量＋能見度，並於月相觀測室避開滿月夜睇深空！",
  },
  {
    id: "hb-coords",
    icon: "🧭",
    title: "方位仰角（Az/Alt）vs 赤經赤緯（RA/Dec）",
    summary: "學識兩套天文座標，睇咩星圖都唔會迷路：",
    bullets: [
      "地平座標（方位角 Az 0°北→90°東→180°南→270°西；仰角 Alt 0°地平線→90°天頂）：隨時間與地點不斷變化，用嚟即刻指天搵星。",
      "赤道座標（赤經 RA 0h–24h 似地球經度；赤緯 Dec -90°至+90° 似地球緯度）：固定刻喺天球上，IAU 尋星圖即採用此系統。",
      "香港緯度約 22.3°N，代表北極星永遠高掛正北方仰角約 22.3°！",
    ],
    tip: "喺實時指天／AR 模式下，長按畫面任何一點即可即時探測該點嘅方位角與仰角。",
  },
];

/** 20 Classic Brightest Stars & 20 Classic Moon Features for Achievement Checklists */
const BRIGHT_20_HIPS = [
  32349, 30438, 71683, 69673, 91262, 24608, 24436, 37279, 7588, 27989,
  68702, 97649, 60718, 21421, 80763, 65474, 37826, 113368, 102098, 49669,
];

const BINOC_30_IDS = [
  "M45", "M42", "M31", "M44", "M7", "M6", "M4", "M13", "M22", "M8",
  "M24", "M25", "M35", "M36", "M37", "M38", "M41", "M47", "M48", "M50",
  "M3", "M5", "M11", "M15", "M27", "M34", "M39", "C14", "C41", "C80",
];

const MOON_20_EN = [
  "Mare Tranquillitatis", "Mare Imbrium", "Mare Serenitatis", "Mare Crisium", "Oceanus Procellarum",
  "Sinus Iridum", "Tycho", "Copernicus", "Plato", "Clavius",
  "Kepler", "Aristarchus", "Ptolemaeus", "Theophilus", "Archimedes",
  "Grimaldi", "Gassendi", "Montes Apenninus", "Vallis Alpes", "Rupes Recta",
];

/** Load persisted personal observing log { [id]: { id, name, kind, dateMs, location, bortle } } */
export function loadObservingLog() {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(OBS_LOG_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : {};
  } catch {
    return {};
  }
}

function saveObservingLog(logObj) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(OBS_LOG_KEY, JSON.stringify(logObj));
  } catch { /* ignore */ }
}

export function isItemObserved(id, logObj = null) {
  const log = logObj || loadObservingLog();
  return Boolean(log[id]);
}

export function toggleObservedItem(item, { locationName = "", bortle = 4.0 } = {}) {
  const log = loadObservingLog();
  if (log[item.id]) {
    delete log[item.id];
    saveObservingLog(log);
    return { observed: false, log };
  }
  log[item.id] = {
    id: item.id,
    name: item.name || item.nameZh || item.en || item.id,
    kind: item.kind || "object",
    dateMs: Date.now(),
    location: locationName,
    bortle: Math.round(bortle * 10) / 10,
  };
  saveObservingLog(log);
  return { observed: true, log };
}

export function exportObservingLogJson() {
  return JSON.stringify({ app: "LocalSkyMap", version: 1, exportedAt: new Date().toISOString(), entries: loadObservingLog() }, null, 2);
}

export function importObservingLogJson(jsonStr) {
  const parsed = JSON.parse(jsonStr);
  const incoming = parsed && parsed.entries && typeof parsed.entries === "object" ? parsed.entries : parsed;
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
    throw new Error("無效嘅觀星日誌 JSON 格式");
  }
  const merged = { ...loadObservingLog() };
  let added = 0;
  for (const [k, v] of Object.entries(incoming)) {
    if (v && typeof v === "object" && (v.id || k)) {
      if (!merged[k]) added++;
      merged[k] = { ...v, id: v.id || k };
    }
  }
  saveObservingLog(merged);
  return { total: Object.keys(merged).length, added, log: merged };
}

/** Build the 5 Achievement Checklists dynamically against loaded catalogs */
export function buildAchievementChecklists({ stars, dsos, dsosNgc = [], moonFeatures = [] }, logObj = null) {
  const log = logObj || loadObservingLog();
  const starMap = new Map();
  if (stars && stars.stars) {
    const names = stars.names || {};
    for (const s of stars.stars) {
      const nm = names[String(s[0])] || {};
      starMap.set(s[0], { hip: s[0], ra: s[1], dec: s[2], mag: s[3], zh: nm.zh || nm.en || `HIP ${s[0]}`, en: nm.en || `HIP ${s[0]}`, constId: nm.c || "" });
    }
  }
  const allDsosMap = new Map();
  for (const d of [...(dsos || []), ...(dsosNgc || [])]) {
    if (!allDsosMap.has(d.id)) allDsosMap.set(d.id, d);
  }

  const mkDsoItem = (d) => ({
    id: `dso-${d.id}`,
    kind: "dso",
    shortId: d.id,
    name: d.nameZh.startsWith(d.id) ? d.nameZh : `${d.id} ${d.nameZh}`,
    sub: `${d.mag.toFixed(1)} 等 · ${d.const || ""}`,
    ra: d.ra,
    dec: d.dec,
    mag: d.mag,
    constId: d.const || "",
    dso: d,
    observed: Boolean(log[`dso-${d.id}`]),
  });

  // 1. 20 Brightest Stars
  const bright20 = BRIGHT_20_HIPS.map((hip) => {
    const s = starMap.get(hip);
    if (!s) return null;
    return {
      id: `star-${hip}`,
      kind: "star",
      hip,
      name: `${s.zh} · ${s.en}`,
      sub: `${s.mag.toFixed(2)} 等 · ${s.constId}`,
      ra: s.ra,
      dec: s.dec,
      mag: s.mag,
      constId: s.constId,
      observed: Boolean(log[`star-${hip}`]),
    };
  }).filter(Boolean);

  // 2. 30 Binocular Favorites
  const binoc30 = BINOC_30_IDS.map((id) => {
    const d = allDsosMap.get(id);
    return d ? mkDsoItem(d) : null;
  }).filter(Boolean);

  // 3. 110 Messier Marathon
  const messier110 = (dsos || [])
    .filter((d) => /^M\d+$/.test(d.id))
    .sort((a, b) => parseInt(a.id.slice(1), 10) - parseInt(b.id.slice(1), 10))
    .map(mkDsoItem);

  // 4. 109 Caldwell Catalogue (C1..C109)
  const caldwell109 = (dsosNgc || [])
    .filter((d) => d.catalog === "caldwell")
    .sort((a, b) => parseInt(a.id.slice(1), 10) - parseInt(b.id.slice(1), 10))
    .map(mkDsoItem);

  // 5. 20 Classic Moon Features
  const moonByEn = new Map((moonFeatures || []).map((f) => [f.en, f]));
  const moon20 = MOON_20_EN.map((en) => {
    const f = moonByEn.get(en);
    const id = f ? `moon-${f.en}` : `moon-${en}`;
    return {
      id,
      kind: "moon_feature",
      name: f && f.zh ? `${f.zh} · ${f.en}` : en,
      sub: f ? `${f.typeZh} · 直徑 ${Math.round(f.diamKm)} km` : "經典月面地標",
      feature: f || null,
      observed: Boolean(log[id]),
    };
  });

  const lists = [
    { key: "bright20", title: "全天 20 顆最亮恆星", icon: "⭐", items: bright20 },
    { key: "binoc30", title: "雙筒必睇 30 深空", icon: "🔭", items: binoc30 },
    { key: "messier110", title: "110 梅西耶馬拉松", icon: "🌌", items: messier110 },
    { key: "caldwell109", title: "109 科德韋爾深空表", icon: "✨", items: caldwell109 },
    { key: "moon20", title: "月面經典 20 景", icon: "🌕", items: moon20 },
  ];

  for (const l of lists) {
    l.doneCount = l.items.filter((x) => x.observed).length;
    l.totalCount = l.items.length;
    l.pct = l.totalCount ? Math.round((l.doneCount / l.totalCount) * 100) : 0;
  }
  return lists;
}

/**
 * Build Tonight's Personalized 4-Stage Observing Study Plan adapted to location, Bortle, Moon & Weather.
 */
export function buildTonightStudyPlan({
  date,
  lat,
  lon,
  bortle,
  catalogs,
  moonFeatures = [],
  binocConfig = { mag: 10, apertureMm: 50, tfovDeg: 6.5 },
  satellites = [],
}) {
  const sunNow = computeSun(date, lat, lon);
  const evalDate = sunNow.trueAlt > -10 ? findTonightDarkTime(date, lat, lon) : date;
  const lst = lstDeg(evalDate, lon);
  const sun = computeSun(evalDate, lat, lon);
  const moon = computeMoon(evalDate, lat, lon, sun);
  const planets = computePlanets(evalDate, lat, lon, sun);
  const skyState = computeSkyState({ bortle, sun, moon, realisticMode: true });

  // Stage 1: Naked-Eye Warmup (top 3 bright stars + 1 visible naked-eye star-hop guide)
  const stage1 = [];
  const names = (catalogs.stars && catalogs.stars.names) || {};
  const brightCandidates = [];
  if (catalogs.stars && catalogs.stars.stars) {
    for (const s of catalogs.stars.stars) {
      if (s[3] > 1.35) continue;
      const hor = raDecToAltAz(s[1], s[2], lat, lst, true);
      if (hor.alt < 18) continue;
      const nm = names[String(s[0])];
      if (!nm || (!nm.zh && !nm.en)) continue;
      brightCandidates.push({
        id: `star-${s[0]}`,
        kind: "star",
        hip: s[0],
        constId: nm.c || "",
        nameZh: nm.zh || nm.en,
        nameEn: nm.en || nm.zh,
        ra: s[1],
        dec: s[2],
        mag: s[3],
        az: hor.az,
        alt: hor.alt,
        note: `肉眼亮星 ${s[3].toFixed(2)} 等 · 仰角 +${Math.round(hor.alt)}°`,
      });
    }
  }
  brightCandidates.sort((a, b) => a.mag - b.mag);
  stage1.push(...brightCandidates.slice(0, 3));

  const visGuide = STAR_HOP_GUIDES.filter((g) => g.mode === "naked")
    .map((g) => resolveStarHopGuide(g, { stars: catalogs.stars, dsos: catalogs.dsos, lat, lst, tfovDeg: binocConfig.tfovDeg }))
    .find((g) => g.visibleNow);
  if (visGuide) {
    stage1.push({
      id: `guide-${visGuide.id}`,
      kind: "guide",
      guideId: visGuide.id,
      nameZh: `尋星練習：${visGuide.titleZh}`,
      nameEn: visGuide.subtitle,
      note: visGuide.tip,
    });
  }

  // Stage 2: Bortle-Adaptive Binocular / City Double Stars
  const stage2 = [];
  if (bortle >= 6.0) {
    // High light pollution: prioritize colorful double stars + brightest open clusters!
    const doubles = resolveCityDoubleStars({ stars: catalogs.stars, lat, lst }).filter((d) => d.alt >= 20);
    for (const d of doubles.slice(0, 2)) {
      stage2.push({
        id: `star-${d.hip}`,
        kind: "star",
        hip: d.hip,
        constId: d.constId,
        nameZh: d.zh,
        nameEn: d.en,
        ra: d.ra,
        dec: d.dec,
        mag: d.mag,
        az: d.az,
        alt: d.alt,
        note: `城市抗光害雙星 · ${d.colorDesc} (${d.sepArcsec}")`,
      });
    }
  }
  const dsoPool = (catalogs.dsos || [])
    .map((d) => {
      const hor = raDecToAltAz(d.ra, d.dec, lat, lst, true);
      if (hor.alt < 18) return null;
      const bVis = binocularDsoVisibility(d, hor.alt, hor.az, binocConfig, skyState);
      const nVis = dsoVisibility(d, hor.alt, hor.az, skyState);
      if (!bVis.visible && !nVis.visible) return null;
      return {
        id: `dso-${d.id}`,
        kind: "dso",
        dso: d,
        constId: d.const || "",
        nameZh: d.nameZh.startsWith(d.id) ? d.nameZh : `${d.id} ${d.nameZh}`,
        nameEn: d.nameEn,
        ra: d.ra,
        dec: d.dec,
        mag: d.mag,
        az: hor.az,
        alt: hor.alt,
        note: `${nVis.visible ? "肉眼／雙筒皆見" : `${binocConfig.mag}×${binocConfig.apertureMm} 雙筒可見`} · ${d.mag.toFixed(1)} 等 · 仰角 +${Math.round(hor.alt)}°`,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.mag - b.mag);
  stage2.push(...dsoPool.slice(0, bortle >= 6.0 ? 2 : 3));

  // Stage 3: Solar System & Lunar Terminator Highlights
  const stage3 = [];
  for (const p of planets.filter((x) => x.alt >= 12).sort((a, b) => a.mag - b.mag).slice(0, 2)) {
    stage3.push({
      id: `planet-${p.id}`,
      kind: "planet",
      planetId: p.id,
      planet: p,
      nameZh: p.nameZh,
      nameEn: p.nameEn,
      ra: p.ra,
      dec: p.dec,
      mag: p.mag,
      az: p.az,
      alt: p.alt,
      note: p.id === "Jupiter"
        ? `亮行星 ${p.mag.toFixed(1)} 等 · 雙筒可睇伽利略四大衛星！`
        : `亮行星 ${p.mag.toFixed(1)} 等 · 仰角 +${Math.round(p.alt)}°`,
    });
  }
  if (moon.alt >= 8) {
    const phys = computeMoonPhysical(evalDate, lat, lon);
    const termTargets = (moonFeatures || [])
      .filter((f) => f.visTier <= 2 && f.zh)
      .map((f) => ({ f, light: evaluateLunarFeatureLighting(f, phys) }))
      .filter((x) => x.light.nearTerminator)
      .slice(0, 2);
    if (termTargets.length) {
      for (const { f, light } of termTargets) {
        stage3.push({
          id: `moon-${f.en}`,
          kind: "moon_feature",
          feature: f,
          nameZh: `月面：${f.zh} · ${f.en}`,
          nameEn: f.en,
          note: `${light.lightLabel} · 直徑 ${Math.round(f.diamKm)} km`,
        });
      }
    } else {
      stage3.push({
        id: "moon",
        kind: "moon",
        moon,
        nameZh: `月球（${moon.phaseZh}）`,
        nameEn: "Moon",
        ra: moon.ra,
        dec: moon.dec,
        mag: moon.mag,
        az: moon.az,
        alt: moon.alt,
        note: `照明 ${Math.round(moon.illumination * 100)}% · 打開高清月面地圖對照主要月海`,
      });
    }
  }

  return {
    evalDate,
    bortle,
    zenithNelm: skyState.zenithNelm,
    moonPct: Math.round(moon.illumination * 100),
    stages: [
      { id: "s1", title: "① 肉眼認星熱身", subtitle: `極限 ${skyState.zenithNelm.toFixed(1)} 等 · 先認出主幹亮星與大方向`, items: stage1 },
      { id: "s2", title: bortle >= 6 ? "② 城市抗光害雙星與星團" : "② 雙筒深空精選", subtitle: bortle >= 6 ? `Bortle ${bortle.toFixed(1)} 市區環境優先挑戰彩色雙星與亮星團` : `適合 ${binocConfig.mag}×${binocConfig.apertureMm} 雙筒暗空實戰`, items: stage2 },
      { id: "s3", title: "③ 行星與月面晨昏線亮點", subtitle: "太陽系近距離立體奇觀", items: stage3 },
    ].filter((st) => st.items.length > 0),
  };
}

/**
 * Generate a 4-option blind-test Sky Quiz question from real catalogs.
 * Modes: "western" (IAU 88) | "chinese" (Chinese Traditional asterisms) | "bright_stars"
 */
export function generateQuizQuestion({ mode = "western", catalogs, chineseCulture = [], lat = 22.3578, lst = 0, onlyVisible = true }) {
  const pickRandom = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  if (mode === "bright_stars") {
    const names = (catalogs.stars && catalogs.stars.names) || {};
    let pool = [];
    for (const s of (catalogs.stars && catalogs.stars.stars) || []) {
      if (s[3] > 1.85) continue;
      const nm = names[String(s[0])];
      if (!nm || !nm.zh) continue;
      const hor = raDecToAltAz(s[1], s[2], lat, lst, true);
      pool.push({ id: `star-${s[0]}`, hip: s[0], ra: s[1], dec: s[2], mag: s[3], bv: s[4], zh: nm.zh, en: nm.en || "", constId: nm.c || "", alt: hor.alt });
    }
    const visPool = pool.filter((x) => x.alt > 10);
    const activePool = onlyVisible && visPool.length >= 6 ? visPool : pool;
    const answer = pickRandom(activePool);
    const distractors = shuffle(pool.filter((x) => x.id !== answer.id)).slice(0, 3);
    const fmtBilingual = (zh, en) => (en && en !== zh ? `${zh} · ${en}` : zh);
    const options = shuffle([answer, ...distractors]).map((o) => ({
      id: o.id,
      label: fmtBilingual(o.zh, o.en),
      isCorrect: o.id === answer.id,
    }));
    const hostCon = (catalogs.constellations || []).find((c) => c.id === answer.constId);
    const ansLbl = fmtBilingual(answer.zh, answer.en);
    return {
      mode,
      hostConId: answer.constId || null,
      prompt: "圖中黃圈高亮嘅係邊一顆著名亮星？",
      answerId: answer.id,
      answerLabel: ansLbl,
      explain: `${ansLbl}（${answer.mag.toFixed(2)} 等）屬於${hostCon ? `${hostCon.zh} (${hostCon.en})` : answer.constId}。`,
      centerRa: answer.ra,
      centerDec: answer.dec,
      spanDeg: 28,
      highlightStar: answer,
      lines: hostCon ? hostCon.lines : [],
      options,
    };
  }

  // Western constellations or Chinese asterisms
  const rawPool = mode === "chinese" && chineseCulture && chineseCulture.length >= 8
    ? chineseCulture.filter((c) => c.lines && c.lines.length >= 1 && c.zh)
    : (catalogs.constellations || []).filter((c) => c.lines && c.lines.length >= 2 && c.zh);

  // Deduplicate by zh name
  const uniqueMap = new Map();
  for (const c of rawPool) {
    if (!uniqueMap.has(c.zh)) uniqueMap.set(c.zh, c);
  }
  const pool = [...uniqueMap.values()].map((c) => ({
    ...c,
    alt: raDecToAltAz(c.ra, c.dec, lat, lst, true).alt,
  }));
  const visPool = pool.filter((c) => c.alt > 12);
  const activePool = onlyVisible && visPool.length >= 6 ? visPool : pool;
  const answer = pickRandom(activePool);
  const distractors = shuffle(pool.filter((c) => c.zh !== answer.zh)).slice(0, 3);
  const fmtBilingual = (zh, en) => (en && en !== zh ? `${zh} · ${en}` : zh);

  const options = shuffle([answer, ...distractors]).map((o) => ({
    id: o.id + "_" + o.zh,
    label: fmtBilingual(o.zh, o.en),
    isCorrect: o.zh === answer.zh,
  }));
  const ansLbl = fmtBilingual(answer.zh, answer.en);

  return {
    mode,
    hostConId: mode === "western" ? answer.id : null,
    prompt: mode === "chinese"
      ? "隱藏星官線後，你能認出 IAU 星圖中央係邊一個中國傳統星官嗎？"
      : "隱藏星座線與境界後，你能認出 IAU 星圖中央係邊個星座嗎？",
    answerId: answer.id + "_" + answer.zh,
    answerLabel: ansLbl,
    explain: `${ansLbl}：赤經 ${(answer.ra / 15).toFixed(1)}h · 赤緯 ${answer.dec >= 0 ? "+" : ""}${Math.round(answer.dec)}°。`,
    centerRa: answer.ra,
    centerDec: answer.dec,
    spanDeg: mode === "chinese" ? 30 : 44,
    highlightStar: null,
    lines: answer.lines || [],
    options,
  };
}

/** Authentic IAU / Sky & Telescope style blind-test starfield renderer for Sky Quiz */
export class QuizCanvasRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.width = 320;
    this.height = 220;
    this.dpr = 1;
    this.lastStarCount = 0;
    this.lastRevealedHostFill = false;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    this.dpr = Math.min((typeof window !== "undefined" && window.devicePixelRatio) || 1, 2.5);
    this.width = rect.width;
    this.height = rect.height;
    const tw = Math.round(this.width * this.dpr);
    const th = Math.round(this.height * this.dpr);
    if (this.canvas.width !== tw || this.canvas.height !== th) {
      this.canvas.width = tw;
      this.canvas.height = th;
    }
  }

  render({ question, stars, constellationBounds = null, maxMag = 5.5, revealed = false, nightVision = false }) {
    this.resize();
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    this.lastStarCount = 0;
    this.lastRevealedHostFill = false;
    if (!question || W < 20 || H < 20) return;

    const pal = nightVision
      ? {
          paper: "#0b0101",
          plotBg: "#170303",
          hostBg: "#2a0606",
          frame: "#b91c1c",
          grid: "rgba(220, 48, 48, 0.28)",
          boundary: "rgba(239, 68, 68, 0.58)",
          ecliptic: "#dc2626",
          stickWestern: "#ff6666",
          stickChinese: "#fb923c",
          starFill: "#ff6666",
          starRing: "#2a0606",
          textMain: "#ff6b6b",
          textMuted: "#b93838",
          cueRing: "rgba(255, 95, 95, 0.5)",
          highlight: "#ff5555",
          pillBg: "rgba(28, 4, 4, 0.90)",
          pillText: "#ff9999",
        }
      : {
          paper: "#f1f3f6",
          plotBg: "#d6dbe3",
          hostBg: "#ffffff",
          frame: "#1e293b",
          grid: "rgba(71, 85, 105, 0.34)",
          boundary: "rgba(71, 85, 105, 0.58)",
          ecliptic: "#38bdf8",
          stickWestern: "#68b878",
          stickChinese: "#d97706",
          starFill: "#0f172a",
          starRing: "#ffffff",
          textMain: "#0f172a",
          textMuted: "#475569",
          cueRing: "rgba(2, 132, 199, 0.42)",
          highlight: "#d97706",
          pillBg: "rgba(15, 23, 42, 0.88)",
          pillText: "#fde68a",
        };

    const padL = 32;
    const padR = 14;
    const padT = 18;
    const padB = 26;
    const plotW = Math.max(60, W - padL - padR);
    const plotH = Math.max(60, H - padT - padB);
    const plotCx = padL + plotW * 0.5;
    const plotCy = padT + plotH * 0.5;

    const effSpanDec = clamp(question.spanDeg || 38, 18, 60);
    const pxPerDeg = plotH / effSpanDec;
    const cosCenterDec = Math.max(0.24, Math.cos(question.centerDec * DEG2RAD));
    const sinCenterDec = Math.sin(question.centerDec * DEG2RAD);
    const signedDeltaRa = (ra, cRa) => ((ra - cRa + 540) % 360) - 180;

    const project = (raDeg, decDeg) => {
      const dRa = signedDeltaRa(raDeg, question.centerRa);
      if (Math.abs(dRa) > 125) return null;
      const cosD = Math.max(0.18, Math.cos(decDeg * DEG2RAD));
      const scaleCos = cosCenterDec * 0.35 + cosD * 0.65;
      const x = plotCx - dRa * scaleCos * pxPerDeg;
      const arcLift = (dRa * dRa * sinCenterDec * DEG2RAD * 0.5) * pxPerDeg;
      const y = plotCy - (decDeg - question.centerDec) * pxPerDeg - arcLift * 0.45;
      return { x, y };
    };

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. IAU Paper Outer Margin
    ctx.fillStyle = pal.paper;
    ctx.fillRect(0, 0, W, H);

    // Clip to inner chart frame
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.fillStyle = pal.plotBg;
    ctx.fill();
    ctx.clip();

    // 2. Host Constellation White Highlight Polygon (ONLY revealed AFTER answering to prevent spoilers!)
    if (revealed && question.hostConId && Array.isArray(constellationBounds)) {
      const hostEntry = constellationBounds.find((b) => b.id === question.hostConId);
      if (hostEntry && hostEntry.polygons) {
        ctx.fillStyle = pal.hostBg;
        ctx.strokeStyle = pal.boundary;
        ctx.lineWidth = 1.0;
        ctx.setLineDash([4, 3]);
        for (const ring of hostEntry.polygons) {
          if (ring.length < 3) continue;
          ctx.beginPath();
          let started = false;
          for (const [ra, dec] of ring) {
            const p = project(ra, dec);
            if (!p) continue;
            if (!started) { ctx.moveTo(p.x, p.y); started = true; }
            else ctx.lineTo(p.x, p.y);
          }
          if (started) {
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            this.lastRevealedHostFill = true;
          }
        }
        ctx.setLineDash([]);
      }
    }

    // 3. Conic Equatorial RA / Dec Grid
    const decStep = effSpanDec <= 32 ? 10 : 15;
    const raStepDeg = Math.abs(question.centerDec) > 55 ? 30 : 15;
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 0.7;

    const decTicks = [];
    const minDecG = Math.max(-80, Math.floor((question.centerDec - effSpanDec * 0.75) / decStep) * decStep);
    const maxDecG = Math.min(80, Math.ceil((question.centerDec + effSpanDec * 0.75) / decStep) * decStep);
    for (let dec = minDecG; dec <= maxDecG; dec += decStep) {
      ctx.beginPath();
      let started = false;
      for (let dRa = -85; dRa <= 85; dRa += 3) {
        const p = project(normDeg(question.centerRa + dRa), dec);
        if (!p) continue;
        if (!started) { ctx.moveTo(p.x, p.y); started = true; }
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      const pm = project(question.centerRa, dec);
      if (pm && pm.y >= padT + 6 && pm.y <= padT + plotH - 6) decTicks.push({ dec, y: pm.y });
    }

    const raTicks = [];
    const raHalfSpan = Math.min(95, (plotW * 0.65) / (pxPerDeg * cosCenterDec));
    const startRa = Math.floor((question.centerRa - raHalfSpan) / raStepDeg) * raStepDeg;
    const endRa = Math.ceil((question.centerRa + raHalfSpan) / raStepDeg) * raStepDeg;
    for (let raRaw = startRa; raRaw <= endRa; raRaw += raStepDeg) {
      const ra = normDeg(raRaw);
      ctx.beginPath();
      let started = false;
      for (let dec = Math.max(-85, question.centerDec - effSpanDec * 0.75); dec <= Math.min(85, question.centerDec + effSpanDec * 0.75); dec += 2.5) {
        const p = project(ra, dec);
        if (!p) continue;
        if (!started) { ctx.moveTo(p.x, p.y); started = true; }
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      const ptTop = project(ra, clamp(question.centerDec + effSpanDec * 0.5, -82, 82));
      if (ptTop && ptTop.x >= padL + 10 && ptTop.x <= padL + plotW - 10) {
        raTicks.push({ ra, x: ptTop.x });
      }
    }

    // 4. Sky-Blue Ecliptic Curve
    const oblTan = Math.tan(23.4393 * DEG2RAD);
    ctx.strokeStyle = pal.ecliptic;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    let eclStarted = false;
    let eclPrev = null;
    for (let ra = 0; ra <= 360; ra += 2.5) {
      const dec = Math.atan(Math.sin(ra * DEG2RAD) * oblTan) * RAD2DEG;
      const p = project(ra, dec);
      if (!p) { eclPrev = null; continue; }
      if (!eclStarted || !eclPrev || Math.hypot(p.x - eclPrev.x, p.y - eclPrev.y) > 75) {
        ctx.moveTo(p.x, p.y);
        eclStarted = true;
      } else {
        ctx.lineTo(p.x, p.y);
      }
      eclPrev = p;
    }
    ctx.stroke();

    // 5. Blind-Test Center Framing Cue (before reveal)
    if (!revealed && !question.highlightStar) {
      ctx.strokeStyle = pal.cueRing;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(plotCx, plotCy, Math.min(plotW, plotH) * 0.42, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 6. Reveal Constellation / Chinese Asterism Stick Lines ONLY after user answers
    if (revealed && question.lines && question.lines.length) {
      ctx.strokeStyle = question.mode === "chinese" ? pal.stickChinese : pal.stickWestern;
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      for (const poly of question.lines) {
        if (!Array.isArray(poly) || poly.length < 2) continue;
        // Support polyline [[ra, dec], [ra, dec], ...] format
        if (Array.isArray(poly[0])) {
          let prev = null;
          let prevRa = null;
          for (const [ra, dec] of poly) {
            const p = project(ra, dec);
            if (p && prev && prevRa !== null && Math.abs(signedDeltaRa(ra, prevRa)) < 90) {
              ctx.moveTo(prev.x, prev.y);
              ctx.lineTo(p.x, p.y);
            }
            prev = p;
            prevRa = ra;
          }
        } else if (poly.length >= 4) {
          const p1 = project(poly[0], poly[1]);
          const p2 = project(poly[2], poly[3]);
          if (p1 && p2) {
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
          }
        }
      }
      ctx.stroke();
    }

    // 7. Real Starfield in Classic IAU Magnitude-Scaled Dots (filtered by maxMag!)
    const magLimit = clamp(typeof maxMag === "number" ? maxMag : 5.5, 2.5, 6.8);
    if (stars && stars.stars) {
      for (const s of stars.stars) {
        if (s[3] > magLimit) break;
        if (Math.abs(s[2] - question.centerDec) > effSpanDec * 0.9) continue;
        const p = project(s[1], s[2]);
        if (!p || p.x < padL - 5 || p.x > padL + plotW + 5 || p.y < padT - 5 || p.y > padT + plotH + 5) continue;
        this.lastStarCount++;
        const r = clamp(5.5 - s[3] * 0.76, 0.9, 5.8);
        if (s[3] <= 1.5) {
          ctx.fillStyle = pal.starRing;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 1.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = pal.starFill;
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
        ctx.fillStyle = pal.starFill;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 8. Highlight Target Star Ring (bright_stars mode)
    if (question.highlightStar) {
      const hp = project(question.highlightStar.ra, question.highlightStar.dec);
      if (hp) {
        ctx.strokeStyle = pal.highlight;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(hp.x, hp.y, 12, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 9. Revealed Bilingual Answer Pill Banner
    if (revealed) {
      ctx.font = "700 12px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      const tw = ctx.measureText ? ctx.measureText(question.answerLabel).width : question.answerLabel.length * 9;
      const bw = Math.min(plotW - 16, tw + 20);
      const bh = 22;
      const bx = plotCx - bw * 0.5;
      const by = padT + plotH - bh - 7;
      ctx.fillStyle = pal.pillBg;
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = pal.pillText;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(question.answerLabel, plotCx, by + bh * 0.5);
    }

    // Unclip chart plot area
    ctx.restore();

    // 10. Outer Frame Border, Axis Ticks & Bottom Magnitude Legend
    ctx.strokeStyle = pal.frame;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(padL, padT, plotW, plotH);

    ctx.fillStyle = pal.textMain;
    ctx.font = "600 9.5px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    for (const rt of raTicks) {
      const hr = Math.round(rt.ra / 15) % 24;
      ctx.fillText(`${hr}h`, rt.x, padT - 3);
    }
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const dt of decTicks) {
      ctx.fillText(`${dt.dec > 0 ? "+" : ""}${dt.dec}°`, padL - 4, dt.y);
    }

    // Bottom IAU ●1..●6 Legend + Active Mag Cap
    const legY = H - 12;
    let lx = padL + 2;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = "600 9px -apple-system, sans-serif";
    for (let m = 1; m <= 6; m++) {
      const r = clamp(5.3 - m * 0.72, 0.9, 4.6);
      const dimmed = m > magLimit + 0.05;
      ctx.save();
      if (dimmed) ctx.globalAlpha = 0.22;
      ctx.fillStyle = pal.starFill;
      ctx.beginPath();
      ctx.arc(lx + r, legY, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.textMuted;
      ctx.fillText(String(m), lx + r * 2 + 2, legY + 0.5);
      ctx.restore();
      lx += r * 2 + 15;
    }
    ctx.textAlign = "right";
    ctx.fillStyle = pal.textMuted;
    ctx.font = "700 9.5px -apple-system, sans-serif";
    ctx.fillText(`IAU · ≤${magLimit.toFixed(1)}等`, padL + plotW, legY + 0.5);

    ctx.restore();
  }
}
