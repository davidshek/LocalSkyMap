/**
 * js/app.js — LocalSkyMap Main Application Controller & Touch/UI Orchestrator.
 */

import {
  altAzToRaDec,
  angularSeparationDeg,
  clamp,
  computeDiurnalArc,
  computeMoon,
  computeObject24hProfile,
  computePlanets,
  computePlanetZodiacPath,
  computeSun,
  findTonightDarkTime,
  formatCompass,
  formatDec,
  formatRA,
  lstDeg,
  normDeg,
  parallacticAngleDeg,
  raDecToAltAz,
} from "./astro.js";
import {
  computeAnnualAstroCalendar,
  computeMeteorRadiantAtDate,
  computeMeteorRadiantTrack,
  getActiveMeteorShowers,
  getMeteorShowerByCode,
  resolveCityDoubleStars,
} from "./astro-calendar.js";
import { ARCameraController } from "./camera.js";
import { computeCometPath, computeCometPosition, computeVisibleComets } from "./comets.js";
import { findHostConstellation, IAUChartRenderer } from "./iau-chart.js";
import { JupiterMoonsRenderer } from "./jupiter-moons.js";
import {
  applyCalibrationToHorizontal,
  computeLockCalibration,
  fetchNearbyOSMLandmarks,
  getCelestialRefPoints,
  getNearbyGroundLandmarks,
  loadCachedOSMLandmarks,
  scoreRefCandidateForMultiPoint,
  solveMultiPointAlignment,
} from "./landmarks.js";
import { estimateBortleOffline, PRESET_LOCATIONS } from "./light-pollution.js";
import {
  collectDistinctNoteLocations,
  DEFAULT_UNLOCK_HASH,
  deleteNoteById,
  exportNotesPayload,
  filterNotes,
  getNoteDisplayTitle,
  mergeImportedNotes,
  normalizeNotesStore,
  processNoteSubmission,
  upsertNote,
  VAULT_STORAGE_KEYS,
} from "./vault.js";
import {
  buildAchievementChecklists,
  buildTonightStudyPlan,
  exportObservingLogJson,
  FIELD_HANDBOOK_CARDS,
  generateQuizQuestion,
  importObservingLogJson,
  isItemObserved,
  QuizCanvasRenderer,
  toggleObservedItem,
} from "./learning.js";
import { LocationMapPicker } from "./map-picker.js";
import {
  computeMonthMoonCalendar,
  computeMoonPhysical,
  evaluateLunarFeatureLighting,
  formatLunarFeatureName,
  MOON_VIS_TIERS,
  MoonAtlasRenderer,
  moonPhaseEmoji,
} from "./moon-atlas.js";
import { SkyRenderer } from "./renderer.js";
import {
  computeSatellitePassArc,
  computeVisibleStarlink,
  fetchStarlinkSatellites,
  fetchTrackedSatellites,
  findNextSatellitePass,
  loadCachedSatellites,
  loadCachedStarlink,
  propagateSatellite,
  selectLocalStarlinkWindow,
  sunUnitVectorEci,
} from "./satellites.js";
import { buildCultureSearchEntries, buildSearchIndex, querySearchIndex } from "./search.js";
import {
  computeRouteLegMetrics,
  deleteHopRoute,
  findLandmarksInCircle,
  loadSavedHopRoutes,
  resolveStarHopGuide,
  saveHopRoute,
  STAR_HOP_GUIDES,
} from "./star-hopping.js";
import { OrientationController, requestGPSLocation } from "./sensors.js";
import { VisibilityChartRenderer } from "./visibility-chart.js";
import {
  fetchStargazingWeather,
  getWeatherSnapshotForDate,
  loadCachedWeather,
} from "./weather.js";
import {
  BINOCULAR_PRESETS,
  binocularLimitingMag,
  computeBinocularMetrics,
  computeSkyState,
  effectiveLimitingMag,
  evaluateObjectVisibility,
  getBortleParams,
} from "./visibility.js";

// Default startup location: High Island Reservoir East Dam (Hong Kong)
const DEFAULT_LOC = PRESET_LOCATIONS[0];

const state = {
  catalogs: { stars: null, starsDeep: null, constellations: null, constellationBounds: null, milkyway: null, dsos: null, comets: [] },
  constellationById: new Map(),
  searchIndex: null,
  deepStarsLoading: false,

  location: {
    name: DEFAULT_LOC.name,
    lat: DEFAULT_LOC.lat,
    lon: DEFAULT_LOC.lon,
    altitudeM: 20,
    isGPS: false,
  },

  bortle: 4.1,
  autoBortle: 4.1,
  bortleManualOverride: false,
  bortleSourceNote: "",

  // Minimalist Locked Mode & Multi-Location Take Notes state (v23)
  proUnlocked: (() => {
    try { return localStorage.getItem(VAULT_STORAGE_KEYS.unlocked) === "1"; } catch { return false; }
  })(),
  notes: {
    list: [],
    tab: "all", // "all" | "location" | "general"
    locFilter: "all",
    query: "",
    view: "list", // "list" | "editor"
    editingId: null,
    editorKind: "general", // "general" | "location"
  },

  // Time Travel
  timeAnchorMs: Date.now(),
  timeOffsetMin: 0,
  timeMode: "hours", // "hours" (±12h single night) | "days" (±15d fixed local clock hour)
  timeDayPlayAccum: 0,
  useLiveClock: true,
  isPlayingTime: false,
  lastFrameMs: performance.now(),
  meteorTrackCache: new Map(),

  // Physics toggles
  realisticMode: true,
  includeAtmosphere: true,
  includeMoonSun: true,
  includeHazeEffect: (() => {
    try { return localStorage.getItem("localskymap_haze_fx") === "1"; } catch { return false; }
  })(),
  includeCloudEffect: (() => {
    try { return localStorage.getItem("localskymap_cloud_fx") === "1"; } catch { return false; }
  })(),

  // Real-time Stargazing Weather & 3-Night Forecast state
  weather: {
    loading: false,
    data: null,
    error: null,
    modalOpen: false,
    reqSeq: 0,
  },

  // View state
  view: {
    mode: "planisphere", // "planisphere" | "live"
    zoom: 1.0,
    panX: 0,
    panY: 0,
    rotationDeg: 0,
    liveAz: 180,
    liveAlt: 32,
    liveRoll: 0,
    liveFov: 68,
  },

  // Render options
  options: {
    nightVision: false,
    arCameraActive: false,
    arSkyOpacity: 0.2,
    showArLandmarks: true,
    labelLang: "both", // "both" | "zh" | "en"
    showConstellations: true,
    showLabels: true,
    showMilkyWay: true,
    showDsos: true,
    showSatellites: true,
    showDynTracks: true,
    showStarlink: false,
    starlinkMaxCount: 60,
    showSunMoonPath: false,
    showPlanetPath: false,
    planetPathMode: "diurnal", // "diurnal" | "zodiac"
    showMeteorRadiants: true,
    showComets: true,
    showHandRuler: false,
    showGrid: false,
  },

  // AR alignment calibration (session-scoped: supports progressive 1 -> 2 -> 3 point 3D SO(3) + overlay fine-tune)
  ar: {
    azOffsetDeg: 0,
    altOffsetDeg: 0,
    points: [],
    rotMatrix: null,
    mode: "none", // "none" | "1pt" | "2pt" | "3pt"
    rmsDeg: 0,
    pointResiduals: [],
    worstIndex: -1,
    minSepDeg: 0,
    quality: "none",
    warnings: [],
    reaimIndex: null,
  },

  // Nearby ground landmarks (offline HK + optional OSM) & active guided reference lock
  osmLandmarks: [],
  nearbyLandmarks: [],
  refLockTarget: null,

  // Binocular View Simulation state
  binocular: {
    active: false,
    eyepieceMode: false,
    presetId: "10x50",
    mag: 10,
    apertureMm: 50,
    tfovDeg: 6.5,
    targetAz: 180,
    targetAlt: 45,
  },

  // Long-press Azimuth / Altitude coordinate probe (Live & AR modes)
  probe: {
    active: false,
    isDragging: false,
    az: 0,
    alt: 0,
  },

  selectedObject: null,
  lockedTarget: null,
  centerTrackLocked: false,
  activeCalendarEvent: null,
  searchCategory: "tonight",
  satSubFilter: "all", // "all" | "core" | "starlink" | "train"
  dsoSubFilter: "all", // "all" | "messier" | "caldwell" | "ngc"
  iau: {
    open: false,
    target: null,
    theme: "light", // "light" | "dark" | "night-vision"
    showBinoc: false,
    filterMode: "mag", // "mag" | "bortle"
    maxMagFilter: 6.8,
    bortleFilter: 4.0,
    syncEnv: false,
    fullscreen: false,
    chromeHidden: false,
    compareCultureId: "none",
    showWesternLines: true,
    hopPlanMode: false,
    hopWaypoints: [],
    activeSavedRouteId: "",
    dragHopIdx: -1,
    inspectedObj: null,
    dynEnabled: true,
    dynSolar: true,
    dynTracks: true,
    dynMeteors: true,
    dynSatellites: false,
    dynComets: false,
    showEcliptic: (() => {
      try { return localStorage.getItem("localskymap_iau_ecliptic") === "1"; } catch { return false; }
    })(),
    satAutoJumpRestore: null,
    lastLiveDrawMs: 0,
    zodiacCacheKey: "",
    zodiacCache: null,
    cometCacheKey: "",
    cometCache: null,
  },
  guides: {
    hubTab: "guides", // "tonight" | "guides" | "quiz" | "log" | "cultures" | "calendar" | "doubles" | "handbook"
    mode: "naked", // "naked" | "binoc"
    activeGuideId: null,
    stepIdx: 0,
    atlasCultureId: "chinese",
    atlasKind: "asterisms", // "asterisms" | "stars"
    calYear: new Date().getFullYear() >= 2026 && new Date().getFullYear() <= 2028 ? new Date().getFullYear() : 2026,
    calCat: "all",
    calCache: new Map(),
    obsListKey: "bright20",
    quiz: {
      mode: "western", // "western" | "chinese" | "bright_stars"
      maxMag: 5.5,
      question: null,
      answered: false,
      correctCount: 0,
      totalCount: 0,
      streak: 0,
    },
  },
  // Multi-culture Sky Maps & Dual Comparison state (persisted in localStorage)
  cultures: {
    manifest: [],
    cache: new Map(),
    starNames: null,
    enabledIds: (() => {
      try {
        const raw = localStorage.getItem("localskymap_enabled_cultures_v1");
        const arr = raw ? JSON.parse(raw) : null;
        if (Array.isArray(arr) && arr.length > 0) return arr;
      } catch { /* ignore */ }
      return ["western", "chinese"];
    })(),
    primaryId: (() => {
      try { return localStorage.getItem("localskymap_pri_culture") || "western"; } catch { return "western"; }
    })(),
    compareId: (() => {
      try { return localStorage.getItem("localskymap_cmp_culture") || "none"; } catch { return "none"; }
    })(),
  },
  satellites: {
    list: [],
    loading: false,
    fetchedAt: 0,
    liveKey: "",
    liveItems: [],
    arcCache: new Map(),
  },
  comets: {
    liveKey: "",
    liveItems: [],
    pathKey: "",
    pathData: null,
  },
  starlink: {
    all: [],
    localWindow: [],
    windowKey: "",
    loading: false,
    fetchedAt: 0,
    trainCount: 0,
    trainBatches: [],
    lastVisibleCount: 0,
  },
  jupiter: {
    open: false,
    baseMs: Date.now(),
    offsetHours: 0,
    playing: false,
    inverted: false,
  },
  moonAtlas: {
    open: false,
    baseMs: Date.now(),
    offsetDays: 0,
    playing: false,
    orientMode: "upright", // "upright" | "mirror" | "inverted"
    categoryFilter: "all",
    tierFilter: 0, // 0 = all, 1..4
    selectedFeature: null,
    features: [],
    loading: false,
    textureImg: null,
    calYear: new Date().getFullYear(),
    calMonth0: new Date().getMonth(),
  },
  trajCacheKey: "",
  trajCache: null,
  mapPicked: null,
  bannerDismissed: false,
  lastEphemerisKey: "",
  cachedSun: null,
  cachedMoon: null,
  cachedPlanets: null,
};

// DOM References
const $ = (id) => document.getElementById(id);
const canvas = $("sky-canvas");
const renderer = new SkyRenderer(canvas);
const iauCanvas = $("iau-canvas");
const iauRenderer = new IAUChartRenderer(iauCanvas);
const jupiterRenderer = new JupiterMoonsRenderer($("jupiter-canvas"));
const moonAtlasRenderer = new MoonAtlasRenderer($("moon-canvas"));
const quizRenderer = new QuizCanvasRenderer($("quiz-canvas"));
const pointerResetHooks = [];
let locationMapPicker = null;
let visProfileCurrent = null;
let visJumpMs = null;

function clearAllStalePointers() {
  for (const fn of pointerResetHooks) {
    try { fn(); } catch { /* ignore */ }
  }
}

/** Force iOS Safari / WebKit compositor & viewport hit-test recovery after fullscreen or modal transitions */
function recoverIOSViewportAfterModal() {
  clearAllStalePointers();
  try {
    if (document.activeElement && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    window.scrollTo(0, 0);
  } catch { /* ignore */ }
  requestAnimationFrame(() => {
    clearAllStalePointers();
    try { window.scrollTo(0, 0); } catch { /* ignore */ }
    if (state.iau.open) {
      requestAnimationFrame(drawIAUChart);
    }
  });
}

function compassDirOnly(azDeg) {
  const dirs = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"];
  return dirs[Math.round(normDeg(azDeg) / 45) % 8];
}

function fmtHHMM(date) {
  if (!date) return "--:--";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

const visChartRenderer = new VisibilityChartRenderer($("vis-chart-canvas"), (sample) => {
  if (!sample || !visProfileCurrent) return;
  visJumpMs = sample.tMs;
  $("vis-alt-big").textContent = `${Math.round(sample.alt)}°`;
  $("vis-alt-sub").textContent = `${fmtHHMM(sample.date)} 高度`;
  $("vis-az-big").textContent = `${Math.round(normDeg(sample.az))}°`;
  $("vis-az-dir").textContent = compassDirOnly(sample.az);
  const jumpBtn = $("btn-vis-jump");
  jumpBtn.textContent = `⏭ 跳至 ${fmtHHMM(sample.date)}`;
  jumpBtn.classList.remove("hidden");
  visChartRenderer.render({
    profile: visProfileCurrent,
    activeDateMs: getCurrentSkyDate().getTime(),
    nightVision: state.options.nightVision,
  });
});

let toastTimer = null;
function showToast(msg, durationMs = 2800) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), durationMs);
}

/** Current simulated Date object */
function getCurrentSkyDate() {
  if (state.useLiveClock && !state.isPlayingTime) {
    return new Date();
  }
  return new Date(state.timeAnchorMs + state.timeOffsetMin * 60000);
}

function formatDateTimeLocal(date) {
  const y = date.getFullYear();
  const mo = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const h = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  return `${y}-${mo}-${d}T${h}:${mi}`;
}

function formatReadableTime(date) {
  const mo = date.getMonth() + 1;
  const d = date.getDate();
  const h = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  return `${mo}月${d}日 ${h}:${mi}`;
}

const LOC_STORAGE_KEY = "localskymap_last_location_v1";

function loadSavedLocation() {
  try {
    const raw = localStorage.getItem(LOC_STORAGE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (obj && typeof obj.lat === "number" && typeof obj.lon === "number" && obj.name) {
      return obj;
    }
  } catch { /* ignore */ }
  return null;
}

function saveLocationPref(loc) {
  try {
    localStorage.setItem(
      LOC_STORAGE_KEY,
      JSON.stringify({
        lat: loc.lat,
        lon: loc.lon,
        name: loc.name,
        isGPS: Boolean(loc.isGPS),
        altitudeM: loc.altitudeM ?? 20,
      })
    );
  } catch { /* ignore */ }
}

/** Update location and run offline Bortle estimator + nearby landmarks refresh */
function applyLocation(lat, lon, name, isGPS = false, altitudeM = null, { persist = true } = {}) {
  const prevLat = state.location ? state.location.lat : lat;
  const prevLon = state.location ? state.location.lon : lon;
  const prevAlt = state.location ? state.location.altitudeM : 20;
  const altM = typeof altitudeM === "number" && !Number.isNaN(altitudeM) ? Math.round(altitudeM) : (isGPS ? prevAlt : 20);
  state.location = { lat, lon, name, altitudeM: altM, isGPS };
  if (persist) saveLocationPref(state.location);
  if (state.ar.points.length > 0 && (Math.abs(lat - prevLat) > 0.01 || Math.abs(lon - prevLon) > 0.01)) {
    resetARCalibration({ silent: true });
  }
  const est = estimateBortleOffline(lat, lon);
  state.autoBortle = est.bortle;
  state.bortleSourceNote = est.nearestName ? `鄰近 ${est.nearestName}` : "";

  if (!state.bortleManualOverride) {
    state.bortle = est.bortle;
  }

  $("hud-location-name").textContent = name;
  $("input-lat").value = lat.toFixed(4);
  $("input-lon").value = lon.toFixed(4);
  state.lastEphemerisKey = "";

  // Refresh nearby ground landmarks (offline HK + any cached OSM landmarks near these coords)
  state.osmLandmarks = loadCachedOSMLandmarks(lat, lon);
  refreshNearbyLandmarks();
  syncBortleUI();
  refreshWeather(false);
}

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function syncWeatherPill() {
  const pill = $("hud-weather-pill");
  const iconEl = $("hud-weather-icon");
  const textEl = $("hud-weather-text");
  if (!pill || !iconEl || !textEl) return;

  const wd = state.weather.data;
  if (wd && wd.current && wd.current.eval) {
    const ev = wd.current.eval;
    iconEl.textContent = ev.icon;
    textEl.textContent = `${ev.score} ${ev.grade}`;
    pill.style.borderColor = state.options.nightVision ? "" : `${ev.color}88`;
  } else if (state.weather.loading) {
    iconEl.textContent = "☁";
    textEl.textContent = "天氣中…";
    pill.style.borderColor = "";
  } else {
    iconEl.textContent = "☁";
    textEl.textContent = "天氣離線";
    pill.style.borderColor = "";
  }
}

function jumpSkyToMs(targetMs, toastPrefix = "時間軸已跳至") {
  const dt = new Date(targetMs);
  state.useLiveClock = false;
  state.isPlayingTime = false;
  state.timeAnchorMs = targetMs;
  state.timeOffsetMin = 0;
  $("slider-time").value = "0";
  state.lastEphemerisKey = "";
  syncTimeUI(dt);
  showToast(`${toastPrefix} ${formatReadableTime(dt)}`);
}

async function refreshWeather(forceRefresh = false) {
  const seq = ++state.weather.reqSeq;
  const { lat, lon } = state.location;

  // Hydrate instant offline cache first if available
  const cached = loadCachedWeather(lat, lon);
  if (cached && !forceRefresh) {
    state.weather.data = cached;
    state.weather.error = null;
    syncWeatherPill();
    if (state.weather.modalOpen) renderWeatherModal();
  }

  state.weather.loading = true;
  if (!state.weather.data) syncWeatherPill();
  if (state.weather.modalOpen && forceRefresh) renderWeatherModal();

  try {
    const data = await fetchStargazingWeather(lat, lon, { forceRefresh });
    if (seq !== state.weather.reqSeq) return;
    state.weather.data = data;
    state.weather.error = data.isStale ? "目前離線，顯示本機快取資料" : null;
  } catch (err) {
    if (seq !== state.weather.reqSeq) return;
    if (!state.weather.data) {
      state.weather.error = `無法取得天氣數據（離線或連線逾時）：${err.message}`;
    }
  } finally {
    if (seq !== state.weather.reqSeq) return;
    state.weather.loading = false;
    syncWeatherPill();
    if (state.weather.modalOpen) renderWeatherModal();
  }
}

function renderWeatherModal() {
  const body = $("weather-modal-body");
  if (!body) return;
  $("weather-loc-badge").textContent = `${state.location.name} · 觀星天氣`;

  const wd = state.weather.data;
  if (!wd || !wd.current) {
    if (state.weather.loading) {
      body.innerHTML = `<p class="status-msg">正在連線 Open-Meteo 與香港天文台開放數據…</p>`;
    } else {
      body.innerHTML = `
        <div class="weather-alert-box">
          <strong>目前無法載入即時天氣</strong>
          <span>${escHtml(state.weather.error || "請檢查網絡連線，星圖本體仍可 100% 離線使用。")}</span>
        </div>
        <button id="btn-weather-retry" class="primary-btn" type="button">↻ 重新嘗試載入</button>
      `;
      const retry = $("btn-weather-retry");
      if (retry) retry.addEventListener("click", () => refreshWeather(true));
    }
    return;
  }

  const cur = wd.current;
  const ev = cur.eval;
  const hko = wd.hko;
  const parts = [];

  // 1. Active HKO Warnings, Special Weather Tips (swt) & Past-Hour Lightning (LHL)
  const alertLines = [];
  if (hko && hko.warnings && hko.warnings.length) {
    for (const w of hko.warnings) alertLines.push(`⚠️ 天文台警告：${escHtml(w)}`);
  }
  if (hko && hko.swt && hko.swt.length) {
    for (const tip of hko.swt) alertLines.push(`📢 特別天氣提示：${escHtml(tip)}`);
  }
  if (hko && hko.lightning && (hko.lightning.regionTotal > 0 || hko.lightning.totalAll > 0)) {
    const l = hko.lightning;
    alertLines.push(
      `⚡ 過去一小時閃電（HKO LHL）：${escHtml(l.regionName)} ${l.regionTotal} 次 · 全港共 ${l.totalAll} 次`
    );
  }
  if (alertLines.length) {
    parts.push(`<div class="weather-alert-box">${alertLines.map((l) => `<div>${l}</div>`).join("")}</div>`);
  }

  // 2. Hero Score Card
  const badges = [];
  if (ev.dewRisk) badges.push(`<span class="weather-tag warn">💧 結露／起霧風險</span>`);
  if (ev.windWarn) badges.push(`<span class="weather-tag warn">💨 強風 ${cur.windKmh} km/h</span>`);
  if (ev.precipWarn) badges.push(`<span class="weather-tag warn">🌧 降雨風險 ${Math.round(cur.precipProb)}%</span>`);
  if (wd.elevationM != null) badges.push(`<span class="weather-tag">⛰ 模型海拔 ${Math.round(wd.elevationM)}m</span>`);
  if (wd.isStale) badges.push(`<span class="weather-tag warn">離線快取</span>`);

  const hkoStationLine = hko && hko.nearestStation
    ? `鄰近 HKO「${escHtml(hko.nearestStation.place)}」站實測 ${hko.nearestStation.tempC.toFixed(1)}°C（距 ${hko.nearestStation.distKm.toFixed(1)}km）`
    : `此座標即時模式估計氣溫 ${cur.tempC.toFixed(1)}°C`;

  parts.push(`
    <div class="weather-hero">
      <div class="weather-score-ring" style="--score-color:${ev.color}">
        <span class="weather-score-num">${ev.score}</span>
        <span class="weather-score-lbl">${escHtml(ev.grade)}</span>
      </div>
      <div class="weather-hero-info">
        <div class="weather-hero-title">${ev.icon} 現時觀星指數：${escHtml(ev.summary)}</div>
        <div class="weather-hero-sub">${hkoStationLine}</div>
        <div class="weather-badges-row">${badges.join("")}</div>
      </div>
    </div>
  `);

  // 3. Layered Cloud Cover Bars (Low / Mid / High)
  parts.push(`
    <div class="weather-cloud-bars">
      <div class="cloud-layer-item">
        <div class="cloud-layer-head"><span>低雲（影響最大）</span><b>${Math.round(cur.cloudLow)}%</b></div>
        <div class="cloud-bar-track"><div class="cloud-bar-fill" style="width:${Math.round(cur.cloudLow)}%"></div></div>
      </div>
      <div class="cloud-layer-item">
        <div class="cloud-layer-head"><span>中雲</span><b>${Math.round(cur.cloudMid)}%</b></div>
        <div class="cloud-bar-track"><div class="cloud-bar-fill" style="width:${Math.round(cur.cloudMid)}%"></div></div>
      </div>
      <div class="cloud-layer-item">
        <div class="cloud-layer-head"><span>高雲薄卷雲</span><b>${Math.round(cur.cloudHigh)}%</b></div>
        <div class="cloud-bar-track"><div class="cloud-bar-fill" style="width:${Math.round(cur.cloudHigh)}%"></div></div>
      </div>
    </div>
  `);

  // 4. Key Atmospheric Metrics Grid
  const visSourceTag = hko && hko.nearestVis ? `（HKO ${escHtml(hko.nearestVis.place)}）` : "（Open-Meteo）";
  const dispTemp = hko && hko.nearestStation ? hko.nearestStation.tempC : cur.tempC;
  const dispRh = hko && hko.humidityPct != null ? hko.humidityPct : Math.round(cur.rh);

  parts.push(`
    <div class="weather-metrics-grid">
      <div class="weather-metric-card">
        <span>能見度／通透度${visSourceTag}</span>
        <strong>${ev.visibilityKm.toFixed(1)} 公里</strong>
      </div>
      <div class="weather-metric-card">
        <span>氣溫 ／ 露點差 (T − Td)</span>
        <strong>${dispTemp.toFixed(1)}°C · Δ${ev.dewSpreadC.toFixed(1)}°C</strong>
      </div>
      <div class="weather-metric-card">
        <span>相對濕度 ／ 降雨機率</span>
        <strong>${dispRh}% · 🌧 ${Math.round(cur.precipProb)}%</strong>
      </div>
      <div class="weather-metric-card">
        <span>地面風速 ／ 有效雲量</span>
        <strong>${cur.windKmh} km/h · ☁ ${ev.effectiveCloudPct}%</strong>
      </div>
    </div>
  `);

  // 5. Tonight Golden Window + Jump Button
  const tonight = wd.nights && wd.nights[0];
  if (tonight && tonight.golden) {
    const g = tonight.golden;
    parts.push(`
      <div class="weather-golden-card ${g.isGood ? "" : "poor"}">
        <div>
          <strong style="display:block;font-size:13px;color:var(--text-primary);">
            ${g.isGood ? "🌟 今晚最佳觀星黃金時段" : "⛅ 今晚條件一般 · 相對較佳時段"}
          </strong>
          <span style="font-size:12px;color:var(--text-secondary);">
            ${escHtml(g.label)} · 平均 ${g.avgScore} 分 · 有效雲量 ${g.avgCloud}%
          </span>
        </div>
        <button id="btn-weather-jump-best" class="chip-btn accent" type="button">⏭ 跳至此時段</button>
      </div>
    `);
  }

  // 6. Tonight Hourly Timeline Strip (Sunset -> Sunrise)
  if (tonight && tonight.hours && tonight.hours.length) {
    const hourCards = tonight.hours.map((h) => {
      const he = h.eval;
      return `
        <button type="button" class="weather-hour-card" data-ms="${h.timeMs}">
          <span class="weather-hour-time">${escHtml(h.hourLabel)}</span>
          <span class="weather-hour-score" style="color:${state.options.nightVision ? "var(--accent)" : he.color}">${he.score}</span>
          <span class="weather-hour-meta">☁${he.effectiveCloudPct}%</span>
          <span class="weather-hour-meta">${Math.round(h.tempC)}° · ${he.dewRisk ? "💧" : `${Math.round(h.rh)}%`}</span>
        </button>
      `;
    }).join("");
    parts.push(`
      <div class="weather-section-title">今晚逐小時觀星指數（點擊跳轉星空預覽）</div>
      <div class="weather-hourly-strip">${hourCards}</div>
    `);
  }

  // 7. 3-Night Outlook (Tonight / Tomorrow / Day After + HKO fnd)
  if (wd.nights && wd.nights.length) {
    const nightCards = wd.nights.map((n) => {
      const gText = n.golden ? `最佳 ${n.golden.label}` : "待定";
      const hkoText = n.hkoForecast
        ? `<div class="weather-night-sub">HKO 預報：${escHtml(n.hkoForecast)}${n.hkoPsr ? `（降雨機率：${escHtml(n.hkoPsr)}）` : ""}</div>`
        : "";
      return `
        <div class="weather-night-card">
          <div class="weather-night-top">
            <span class="weather-night-title">${n.icon} ${escHtml(n.title)} (${escHtml(n.dateLabel)})</span>
            <span class="weather-tag" style="color:${state.options.nightVision ? "var(--accent)" : n.color}">
              最高 ${n.peakScore} 分 · ${escHtml(n.grade)}
            </span>
          </div>
          <div class="weather-night-sub">
            ${escHtml(gText)} · 平均雲量 ${n.avgCloud}% · 最低能見度 ${n.minVisKm}km${n.hasDewRisk ? " · 💧 注意結露" : ""}
          </div>
          ${hkoText}
        </div>
      `;
    }).join("");
    parts.push(`
      <div class="weather-section-title">未來 3 晚觀星快覽</div>
      <div class="weather-nights-list">${nightCards}</div>
    `);
  }

  // 8. HKO Human-Edited Tonight Local Forecast (flw)
  if (hko && hko.flw && (hko.flw.desc || hko.flw.outlook)) {
    parts.push(`
      <div class="weather-hko-box">
        <strong>🇭🇰 香港天文台本港天氣預報（${escHtml(hko.flw.period || "今晚")}）</strong>
        <div>${escHtml(hko.flw.desc)}</div>
        ${hko.flw.outlook ? `<div style="margin-top:4px;">展望：${escHtml(hko.flw.outlook)}</div>` : ""}
      </div>
    `);
  }

  // 9. Opt-in Independent Physical Weather Toggles (Koschmieder Haze vs Cloud Cover)
  const simPreview = computeSkyState({
    bortle: state.bortle,
    sun: { trueAlt: -30 },
    moon: { alt: -30, az: 0, phaseAngle: 180, illumination: 0 },
    realisticMode: true,
    includeHazeEffect: true,
    includeCloudEffect: true,
    weatherSnapshot: cur,
  });
  const hazeInfo = simPreview.hazeDeltaKv > 0.01
    ? `k_v=${simPreview.effectiveKv.toFixed(2)} (−${simPreview.hazeMagLoss.toFixed(1)}等)`
    : `清朗 (Δk_v=0)`;
  const cloudInfo = simPreview.cloudMagLoss > 0.05
    ? `−${simPreview.cloudMagLoss.toFixed(1)}等${simPreview.cloudGlowLoss >= 0.1 ? ` 含光害反射` : ""}`
    : `無遮蔽`;

  parts.push(`
    <div class="weather-sim-row">
      <span>星圖物理模擬開關（兩個項目可獨立開啟，預設關閉）</span>
      <div class="weather-sim-toggles">
        <button id="btn-weather-modal-haze" class="toggle-chip ${state.includeHazeEffect ? "active" : ""}" type="button">
          煙霞消光 · ${hazeInfo}
        </button>
        <button id="btn-weather-modal-cloud" class="toggle-chip ${state.includeCloudEffect ? "active" : ""}" type="button">
          雲層遮蔽 · ${cloudInfo}
        </button>
      </div>
    </div>
  `);

  // 10. Verified Data Sources & Update Timestamp
  const updatedStr = formatReadableTime(new Date(wd.fetchedAt));
  parts.push(`
    <div class="weather-sources-foot">
      資料出處：${wd.sources.map(escHtml).join(" ＋ ")}<br/>
      更新時間：${updatedStr}${wd.fromCache ? "（已快取）" : ""}
    </div>
  `);

  body.innerHTML = parts.join("");

  // Bind interactive controls inside weather modal
  const bestBtn = $("btn-weather-jump-best");
  if (bestBtn && tonight && tonight.golden) {
    bestBtn.addEventListener("click", () => {
      state.weather.modalOpen = false;
      $("weather-modal").classList.add("hidden");
      jumpSkyToMs(tonight.golden.startMs, "已跳至今晚最佳觀星時段");
    });
  }

  body.querySelectorAll(".weather-hour-card").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ms = Number(btn.dataset.ms);
      if (!Number.isFinite(ms)) return;
      state.weather.modalOpen = false;
      $("weather-modal").classList.add("hidden");
      jumpSkyToMs(ms, "星圖已預覽");
    });
  });

  const hazeBtn = $("btn-weather-modal-haze");
  if (hazeBtn) {
    hazeBtn.addEventListener("click", () => {
      toggleHazeSkyEffect();
      renderWeatherModal();
    });
  }
  const cloudBtn = $("btn-weather-modal-cloud");
  if (cloudBtn) {
    cloudBtn.addEventListener("click", () => {
      toggleCloudSkyEffect();
      renderWeatherModal();
    });
  }
}

function toggleHazeSkyEffect() {
  state.includeHazeEffect = !state.includeHazeEffect;
  try {
    localStorage.setItem("localskymap_haze_fx", state.includeHazeEffect ? "1" : "0");
  } catch { /* ignore */ }
  syncBortleUI();
  showToast(
    state.includeHazeEffect
      ? "已開啟煙霞消光（按 Koschmieder 定律依實時能見度計算 k_v）"
      : "已關閉煙霞消光（還原 Bortle 基準消光係數）"
  );
}

function toggleCloudSkyEffect() {
  state.includeCloudEffect = !state.includeCloudEffect;
  try {
    localStorage.setItem("localskymap_cloud_fx", state.includeCloudEffect ? "1" : "0");
  } catch { /* ignore */ }
  syncBortleUI();
  showToast(
    state.includeCloudEffect
      ? "已開啟雲層遮蔽模擬（含市區光害×低雲反射效應）"
      : "已關閉雲層遮蔽模擬"
  );
}

function refreshNearbyLandmarks() {
  state.nearbyLandmarks = getNearbyGroundLandmarks(
    state.location.lat,
    state.location.lon,
    state.location.altitudeM,
    state.osmLandmarks,
    35
  );
}

function syncBortleUI() {
  const bp = getBortleParams(state.bortle);
  const roundedDisp = Math.round(state.bortle * 10) / 10;
  $("slider-bortle").value = String(Math.round(state.bortle * 2) / 2);
  $("bortle-class-title").textContent = `Bortle ${roundedDisp} · ${bp.zh}`;
  $("bortle-sqm-label").textContent = `SQM ${bp.sqm.toFixed(1)}`;
  $("bortle-desc").textContent = bp.desc;
  $("hud-bortle-badge").textContent = `B${bp.level}`;

  const autoBtn = $("btn-bortle-auto");
  if (state.bortleManualOverride) {
    autoBtn.textContent = `還原自動 (B${state.autoBortle.toFixed(1)})`;
    autoBtn.classList.add("accent");
  } else {
    autoBtn.textContent = `已自動估算`;
    autoBtn.classList.remove("accent");
  }

  $("toggle-realistic").classList.toggle("active", state.realisticMode);
  $("toggle-atm").classList.toggle("active", state.includeAtmosphere);
  $("toggle-moonsun").classList.toggle("active", state.includeMoonSun);
  const hazeFxBtn = $("toggle-haze-effect");
  if (hazeFxBtn) {
    hazeFxBtn.classList.toggle("active", state.includeHazeEffect);
    hazeFxBtn.disabled = !state.realisticMode;
  }
  const cloudFxBtn = $("toggle-cloud-effect");
  if (cloudFxBtn) {
    cloudFxBtn.classList.toggle("active", state.includeCloudEffect);
    cloudFxBtn.disabled = !state.realisticMode;
  }
  $("toggle-atm").disabled = !state.realisticMode;
  $("toggle-moonsun").disabled = !state.realisticMode;
}

function syncTimeUI(date) {
  const readable = formatReadableTime(date);
  $("time-display-main").textContent = readable;
  $("dock-time-mini").textContent = state.useLiveClock && !state.isPlayingTime ? "即時" : readable;

  const badge = $("time-offset-badge");
  if (state.useLiveClock && !state.isPlayingTime) {
    badge.textContent = "即時";
  } else {
    const mins = Math.round((date.getTime() - Date.now()) / 60000);
    if (Math.abs(mins) < 2) {
      badge.textContent = "現在";
    } else {
      const sign = mins >= 0 ? "+" : "−";
      const absM = Math.abs(mins);
      const totalH = Math.floor(absM / 60);
      const m = absM % 60;
      if (totalH >= 24) {
        const d = Math.floor(totalH / 24);
        const remH = totalH % 24;
        badge.textContent = remH > 0 ? `${sign}${d}日${remH}時` : `${sign}${d}日`;
      } else {
        badge.textContent = totalH > 0 ? `${sign}${totalH}時${m}分` : `${sign}${m}分`;
      }
    }
  }

  const isDays = state.timeMode === "days";
  const btnHours = $("btn-time-mode-hours");
  const btnDays = $("btn-time-mode-days");
  if (btnHours) btnHours.classList.toggle("active", !isDays);
  if (btnDays) btnDays.classList.toggle("active", isDays);
  const minLbl = $("slider-time-min-lbl");
  const maxLbl = $("slider-time-max-lbl");
  if (minLbl) minLbl.textContent = isDays ? "-15日" : "-12h";
  if (maxLbl) maxLbl.textContent = isDays ? "+15日" : "+12h";

  const dtInput = $("input-datetime");
  if (document.activeElement !== dtInput) {
    dtInput.value = formatDateTimeLocal(date);
  }
  $("btn-time-play").textContent = state.isPlayingTime ? "⏸ 暫停" : "▶ 播放";
}

function setTimeMode(mode) {
  const next = mode === "days" ? "days" : "hours";
  const curMs = getCurrentSkyDate().getTime();
  state.timeMode = next;
  state.timeDayPlayAccum = 0;
  if (!state.useLiveClock) {
    state.timeAnchorMs = curMs;
    state.timeOffsetMin = 0;
  } else {
    state.timeOffsetMin = 0;
  }
  const slider = $("slider-time");
  if (next === "days") {
    slider.min = "-15";
    slider.max = "15";
    slider.step = "1";
    slider.value = "0";
  } else {
    slider.min = "-720";
    slider.max = "720";
    slider.step = "5";
    slider.value = "0";
  }
  syncTimeUI(new Date(curMs));
}

function stepTimeByDays(deltaDays) {
  const curMs = getCurrentSkyDate().getTime();
  const nextMs = curMs + deltaDays * 86400000;
  state.useLiveClock = false;
  state.isPlayingTime = false;
  state.timeDayPlayAccum = 0;
  state.timeAnchorMs = nextMs;
  state.timeOffsetMin = 0;
  $("slider-time").value = "0";
  state.lastEphemerisKey = "";
  const dt = new Date(nextMs);
  syncTimeUI(dt);
  showToast(`已切換日期至 ${formatReadableTime(dt)}`, 1800);
}

/** Build or retrieve cached equatorial drift track for a shower on `date`, then project live (az, alt) */
function ensureMeteorDriftTrack(sh, date, latDeg, lonDeg, lstNow, solLon) {
  const dayKey = `${sh.code}_${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  let basePts = state.meteorTrackCache.get(dayKey);
  if (!basePts) {
    if (state.meteorTrackCache.size > 48) state.meteorTrackCache.clear();
    basePts = computeMeteorRadiantTrack(sh, date, latDeg, lonDeg, { lstNow, precomputedSolLon: solLon });
    state.meteorTrackCache.set(dayKey, basePts);
  }
  return basePts.map((pt) => {
    const hor = raDecToAltAz(pt.ra, pt.dec, latDeg, lstNow, true);
    return { ...pt, az: hor.az, alt: hor.alt };
  });
}

/** Populate Hong Kong & Global Preset Locations modal */
function renderPresetList() {
  const container = $("preset-list");
  container.innerHTML = "";
  const groups = new Map();
  for (const loc of PRESET_LOCATIONS) {
    if (!groups.has(loc.group)) groups.set(loc.group, []);
    groups.get(loc.group).push(loc);
  }

  for (const [groupName, items] of groups.entries()) {
    const title = document.createElement("div");
    title.className = "preset-group-title";
    title.textContent = groupName;
    container.appendChild(title);

    for (const loc of items) {
      const est = estimateBortleOffline(loc.lat, loc.lon);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-item";
      btn.innerHTML = `
        <div>
          <span class="preset-item-name">${loc.name}</span>
          <span class="preset-item-note">${loc.note}</span>
        </div>
        <span class="bortle-dot">B${est.bortle.toFixed(1)}</span>
      `;
      btn.addEventListener("click", () => {
        state.bortleManualOverride = false;
        applyLocation(loc.lat, loc.lon, loc.name, false);
        $("location-modal").classList.add("hidden");
        showToast(`已切換至 ${loc.name}（估算 Bortle ${est.bortle.toFixed(1)}）`);
      });
      container.appendChild(btn);
    }
  }
}

/** Open and update the Object Detail Sheet */
function renderDetailSheet(obj, skyState) {
  const sheet = $("detail-sheet");
  if (!obj) {
    sheet.classList.add("hidden");
    return;
  }

  const kindNames = {
    star: "恆星",
    planet: "行星",
    moon: "衛星",
    sun: "恆星（太陽）",
    dso: "深空天體",
    comet: "彗星（IAU MPC）",
    satellite: "人造衛星",
  };
  const isMeteor = Boolean(obj.isMeteorRadiant || (obj.id && obj.id.startsWith("meteor-")));
  $("detail-kind").textContent = isMeteor ? "流星雨輻射點" : (kindNames[obj.kind] || "天體");

  const title = obj.nameZh && obj.nameEn && obj.nameZh !== obj.nameEn
    ? `${obj.nameZh} · ${obj.nameEn}`
    : (obj.nameZh || obj.nameEn);
  $("detail-title").textContent = title;

  const dsoMaxBortle = obj.kind === "dso" ? obj.dso.maxBortle : null;
  const vis = evaluateObjectVisibility(obj.mag, obj.alt, obj.az, skyState, dsoMaxBortle);
  $("detail-vis-text").textContent = vis.label;
  const dot = sheet.querySelector(".vis-dot");
  dot.style.background = state.options.nightVision ? "var(--accent)" : vis.color;

  $("detail-mag").textContent = obj.mag != null ? `${obj.mag.toFixed(2)} 等` : "--";
  $("detail-limit").textContent = vis.limitMag != null ? `${vis.limitMag.toFixed(1)} 等` : "--";
  $("detail-az").textContent = formatCompass(obj.az);
  $("detail-alt").textContent = `${obj.alt >= 0 ? "+" : ""}${obj.alt.toFixed(1)}°`;

  const lines = [];
  if (obj.ra != null && obj.dec != null) {
    lines.push(`赤經／赤緯：${formatRA(obj.ra)} / ${formatDec(obj.dec)}`);
  }

  if (obj.kind === "satellite" && obj.sat) {
    lines.push(`NORAD 編號：${obj.sat.norad} · 軌道週期約 ${Math.round(obj.sat.periodMin)} 分鐘`);
    if (obj.sat.isStarlink) {
      const batchTxt = obj.sat.isTrain
        ? `🚂 星鏈火車批次 ${obj.sat.trainBatch}（近期發射低軌列車）`
        : (obj.sat.launchBatch ? `Starlink 星鏈 · 發射批次 ${obj.sat.launchBatch}` : "Starlink 星鏈衛星");
      lines.push(batchTxt);
    }
    if (obj.altitudeKm != null) lines.push(`軌道高度：約 ${obj.altitudeKm} km · 斜距 ${obj.rangeKm} km`);
    lines.push(obj.sunlit ? "光照狀態：✨ 正受太陽光照射（暗夜過境肉眼可見）" : "光照狀態：🌑 目前位於地球本影內");
  } else if (obj.kind === "star") {
    const con = state.constellationById.get(obj.constId);
    if (con) lines.push(`所屬星座：${con.zh} (${con.en})`);
    if (obj.bayer) lines.push(`拜耳編號：${obj.bayer} · HIP ${obj.hip}`);
    else lines.push(`星表編號：HIP ${obj.hip}`);
    if (obj.bv != null) {
      const hue = obj.bv < 0 ? "藍白色高溫星" : obj.bv < 0.4 ? "白色星" : obj.bv < 0.9 ? "黃白色星" : "橙紅色低溫星";
      lines.push(`色指數 B-V：${obj.bv.toFixed(2)}（${hue}）`);
    }
  } else if (obj.kind === "moon" && obj.moon) {
    const m = obj.moon;
    lines.push(`月相：${m.phaseZh}（照明度 ${Math.round(m.illumination * 100)}%，月齡 ${m.ageDays.toFixed(1)} 天）`);
    lines.push(`地月距離：約 ${m.distKm.toLocaleString()} 公里`);
    if (m.alt > 0 && m.illumination > 0.35) {
      lines.push(`月光提示：目前月光會降低周圍夜空對比度，建議遠離月球方向觀星。`);
    }
  } else if (obj.kind === "planet" && obj.planet) {
    lines.push(`距離地球：${obj.planet.distAU.toFixed(2)} 天文單位 (AU)`);
  } else if (obj.kind === "comet" && obj.comet) {
    const c = obj.comet;
    const orbType = c.e > 1.0001 ? "雙曲線軌道" : Math.abs(1 - c.e) <= 1e-4 ? "拋物線軌道" : "橢圓週期軌道";
    if (obj.rAU != null && obj.deltaAU != null) {
      lines.push(`日心距：${obj.rAU.toFixed(3)} AU · 地心距：${obj.deltaAU.toFixed(3)} AU · 距日角 ${obj.elongDeg}°`);
    }
    lines.push(`${orbType}（e=${c.e.toFixed(4)}，近日距 q=${c.q.toFixed(3)} AU）· 過近日點 ${c.periDate}`);
    lines.push(`MPC 光度參數：H=${c.H} / G=${c.G}（出處：IAU Minor Planet Center CometEls.txt）`);
  } else if (isMeteor) {
    if (obj.statusLabel) {
      lines.push(`活躍狀態：${obj.statusLabel}`);
    }
    if (obj.dRa != null && obj.dDec != null) {
      const sRa = `${obj.dRa >= 0 ? "+" : ""}${Number(obj.dRa).toFixed(2)}°/日`;
      const sDec = `${obj.dDec >= 0 ? "+" : ""}${Number(obj.dDec).toFixed(2)}°/日`;
      lines.push(`每日漂移率：Δα ${sRa} · Δδ ${sDec}（IMO / IAU MDC #${obj.iauNo || "--"}）`);
    }
    if (obj.peakRa != null && obj.peakDec != null) {
      lines.push(`極大期基準：${formatRA(obj.peakRa)} / ${formatDec(obj.peakDec)}${obj.speed ? ` · 流星速度 ${obj.speed} km/s` : ""}`);
    }
    if (obj.dso && obj.dso.desc) lines.push(obj.dso.desc);
    lines.push("EarthSky 觀測貼士：流星從輻射點向四面八方劃出，毋須直望輻射點，望向距輻射點約 30°–60° 暗空區域可見更長軌跡；深夜輻射點愈高流星愈多。");
  } else if (obj.kind === "dso" && obj.dso) {
    const typeMap = { GX: "星系", NB: "星雲", OC: "疏散星團", GC: "球狀星團", SC: "恆星雲" };
    lines.push(`類型：${typeMap[obj.dso.type] || obj.dso.type} · 視直徑約 ${obj.dso.sizeArcmin}' · 建議 Bortle ≤ ${obj.dso.maxBortle}`);
    lines.push(obj.dso.desc);
  } else if (obj.kind === "sun") {
    lines.push("警告：切勿直視太陽，以免對眼睛造成永久傷害。");
  }

  $("detail-extra").innerHTML = lines.map((l) => `<div>${l}</div>`).join("");
  const isLocked = state.lockedTarget && state.lockedTarget.id === obj.id;
  const isJupiter = obj.kind === "planet" && (obj.planetId === "Jupiter" || obj.id === "planet-Jupiter");
  const isMoon = obj.kind === "moon";
  $("btn-detail-lock").textContent = isLocked ? "✕ 取消鎖定" : "🎯 鎖定引導";
  const trackBtn = $("btn-detail-track");
  if (trackBtn) {
    const isTrackingThis = state.centerTrackLocked && isLocked;
    trackBtn.textContent = isTrackingThis ? "📌 取消置中追蹤" : "📌 置中追蹤";
    trackBtn.classList.toggle("active", isTrackingThis);
  }
  const hideMeteorBtn = $("btn-detail-hide-meteor");
  if (hideMeteorBtn) hideMeteorBtn.classList.toggle("hidden", !isMeteor);
  const obsBtn = $("btn-detail-observe");
  if (obsBtn) {
    const canLog = obj.kind !== "satellite" && obj.kind !== "sun" && !isMeteor;
    obsBtn.classList.toggle("hidden", !canLog);
    const done = isItemObserved(obj.id);
    obsBtn.textContent = done ? "✓ 已觀測" : "○ 標記已觀測";
    obsBtn.classList.toggle("active", done);
  }
  $("btn-detail-moon").classList.toggle("hidden", !isMoon);
  $("btn-detail-jupiter").classList.toggle("hidden", !isJupiter);
  $("btn-detail-iau").classList.remove("hidden");
  $("vis-section").classList.toggle("hidden", !state.proUnlocked || obj.kind === "satellite");
  sheet.classList.remove("hidden");

  if (!state.proUnlocked || obj.kind === "satellite") return;

  // Compute & render 24-hour Visibility Altitude Chart inside the detail sheet
  const nowDate = getCurrentSkyDate();
  const prof = computeObject24hProfile(obj, nowDate, state.location.lat, state.location.lon);
  visProfileCurrent = prof;
  visChartRenderer.resetScrub();

  $("vis-alt-big").textContent = `${Math.round(obj.alt)}°`;
  $("vis-alt-sub").textContent = "當前高度";
  $("vis-az-big").textContent = `${Math.round(normDeg(obj.az))}°`;
  $("vis-az-dir").textContent = compassDirOnly(obj.az);

  const jumpBtn = $("btn-vis-jump");
  if (prof.bestWindow) {
    const bwTxt = `${fmtHHMM(prof.bestWindow.startDate)} – ${fmtHHMM(prof.bestWindow.endDate)}`;
    $("vis-best-window").textContent = bwTxt;
    $("vis-best-window").classList.add("good-window");
    visJumpMs = prof.bestWindow.startMs;
    jumpBtn.textContent = `⏭ 跳至 ${fmtHHMM(prof.bestWindow.startDate)}`;
    jumpBtn.classList.remove("hidden");
  } else {
    $("vis-best-window").textContent = prof.status === "never" ? "此緯度不可見" : "今晚無暗空觀測時段";
    $("vis-best-window").classList.remove("good-window");
    visJumpMs = null;
    jumpBtn.classList.add("hidden");
  }

  if (prof.status === "circumpolar") {
    $("vis-rise-time").textContent = "終日不落（拱極）";
    $("vis-set-time").textContent = "終日不落（拱極）";
  } else if (prof.status === "never") {
    $("vis-rise-time").textContent = "永不升起";
    $("vis-set-time").textContent = "永不升起";
  } else {
    $("vis-rise-time").textContent = prof.riseTime ? fmtHHMM(prof.riseTime) : "--:--";
    $("vis-set-time").textContent = prof.setTime ? fmtHHMM(prof.setTime) : "--:--";
  }
  $("vis-transit-time").textContent = prof.transitAlt > 0
    ? `${fmtHHMM(prof.transitTime)} (+${Math.round(prof.transitAlt)}°)`
    : `${fmtHHMM(prof.transitTime)} (${Math.round(prof.transitAlt)}°)`;

  requestAnimationFrame(() => {
    visChartRenderer.render({
      profile: prof,
      activeDateMs: nowDate.getTime(),
      nightVision: state.options.nightVision,
    });
  });
}

/** Resolve live (ra, dec, az, alt) of a locked or searched target for current frame */
function resolveTargetLive(target, lst) {
  if (!target) return null;
  if (target.kind === "moon" && state.cachedMoon) {
    return { ...target, ra: state.cachedMoon.ra, dec: state.cachedMoon.dec, az: state.cachedMoon.az, alt: state.cachedMoon.alt, mag: state.cachedMoon.mag, moon: state.cachedMoon };
  }
  if (target.kind === "sun" && state.cachedSun) {
    return { ...target, ra: state.cachedSun.ra, dec: state.cachedSun.dec, az: state.cachedSun.az, alt: state.cachedSun.alt, mag: state.cachedSun.mag, sun: state.cachedSun };
  }
  if (target.kind === "planet" && state.cachedPlanets) {
    const pid = target.planetId || target.id.replace(/^planet-/, "");
    const pl = state.cachedPlanets.find((x) => x.id === pid);
    if (pl) {
      return { ...target, ra: pl.ra, dec: pl.dec, az: pl.az, alt: pl.alt, mag: pl.mag, planet: pl };
    }
  }
  if (target.kind === "comet" && target.comet) {
    const dt = getCurrentSkyDate();
    const pos = computeCometPosition(target.comet, dt, state.location.lat, state.location.lon, null, lst);
    if (pos) return { ...target, ...pos };
  }
  if (target.kind === "satellite" && target.sat) {
    const dt = getCurrentSkyDate();
    const sunVec = sunUnitVectorEci(dt, state.location.lat, state.location.lon);
    const pos = propagateSatellite(target.sat, dt, state.location.lat, state.location.lon, state.location.altitudeM, sunVec);
    const eq = altAzToRaDec(pos.az, pos.alt, state.location.lat, lst);
    return { ...target, ra: eq.ra, dec: eq.dec, az: pos.az, alt: pos.alt, rangeKm: pos.rangeKm, altitudeKm: pos.altitudeKm, sunlit: pos.sunlit };
  }
  if (target.isMeteorRadiant || (target.id && target.id.startsWith("meteor-"))) {
    const code = target.showerCode || (target.id ? target.id.replace(/^meteor-/, "") : "");
    const sh = getMeteorShowerByCode(code);
    if (sh) {
      const dt = getCurrentSkyDate();
      const solLon = state.cachedSun ? state.cachedSun.lonEcl : null;
      const live = computeMeteorRadiantAtDate(sh, dt, state.location.lat, state.location.lon, solLon, lst);
      if (live) {
        return {
          ...target,
          isMeteorRadiant: true,
          showerCode: sh.code,
          iauNo: sh.iauNo,
          zhr: sh.zhr,
          dRa: sh.dRa,
          dDec: sh.dDec,
          speed: sh.speed,
          parent: sh.parent,
          peakRa: live.peakRa,
          peakDec: live.peakDec,
          peakLam: sh.peakLam,
          startLam: sh.startLam,
          finishLam: sh.finishLam,
          ra: live.ra,
          dec: live.dec,
          az: live.az,
          alt: live.alt,
          dLam: live.dLam,
          daysFromPeak: live.daysFromPeak,
          isActive: live.isActive,
          isPeak: live.isPeak,
          statusKey: live.statusKey,
          statusLabel: live.statusLabel,
          shortStatus: live.shortStatus,
        };
      }
    }
  }
  const hor = raDecToAltAz(target.ra, target.dec, state.location.lat, lst, true);
  return { ...target, az: hor.az, alt: hor.alt };
}

function lockTarget(target, { jumpToRiseDate = null } = {}) {
  if (jumpToRiseDate) {
    state.useLiveClock = false;
    state.isPlayingTime = false;
    state.timeAnchorMs = jumpToRiseDate.getTime();
    state.timeOffsetMin = 0;
    $("slider-time").value = "0";
    state.lastEphemerisKey = "";
  }

  state.lockedTarget = { ...target };
  const date = getCurrentSkyDate();
  ensureEphemeris(date);
  const lst = lstDeg(date, state.location.lon);
  const resolved = resolveTargetLive(state.lockedTarget, lst);

  // If binocular circle is active on 2D Planisphere and target is above horizon, aim binoculars straight at it!
  if (state.view.mode === "planisphere" && state.binocular.active && resolved && resolved.alt > 0) {
    state.binocular.targetAz = resolved.az;
    state.binocular.targetAlt = clamp(resolved.alt, 2, 89.5);
  }

  // If in Live Mode without active hardware gyro (desktop / manual), smoothly look directly at target
  if (state.view.mode === "live" && (!orientationCtrl.active || !orientationCtrl.hasReading) && resolved) {
    state.view.liveAz = resolved.az;
    state.view.liveAlt = clamp(resolved.alt, -20, 89);
  }

  updateLockedBarUI(resolved, computeCurrentSkyState());
  const msg = jumpToRiseDate
    ? `已跳至 ${formatReadableTime(jumpToRiseDate)} 並鎖定「${target.nameZh || target.nameEn}」`
    : `已鎖定目標「${target.nameZh || target.nameEn}」${state.view.mode === "live" ? "：跟隨畫面箭頭對準即可" : ""}`;
  showToast(msg, 3400);
}

function clearLockedTarget() {
  state.lockedTarget = null;
  state.centerTrackLocked = false;
  $("locked-target-bar").classList.add("hidden");
}

function disableCenterTrack({ silent = false } = {}) {
  if (!state.centerTrackLocked) return;
  state.centerTrackLocked = false;
  if (state.view.mode === "live" && !orientationCtrl.active) {
    $("live-sensor-badge").textContent = "手動拖曳環視模式";
  }
  const btn = $("btn-locked-track");
  if (btn) {
    btn.classList.remove("accent");
    btn.textContent = "📌 置中";
  }
  if (!silent) showToast("已解除置中追蹤（切換為自由環視）", 2000);
}

function toggleCenterTrack(targetObj = null) {
  const effectiveTarget = targetObj || state.lockedTarget;
  if (!effectiveTarget) return;
  const sameAsLocked = state.lockedTarget && state.lockedTarget.id === effectiveTarget.id;

  if (state.centerTrackLocked && sameAsLocked) {
    disableCenterTrack({ silent: false });
    return;
  }

  if (!sameAsLocked) {
    lockTarget(effectiveTarget);
  }

  // Stop AR camera & gyro so camera remains 100% dead-center on target while scrubbing time
  if (state.options.arCameraActive) cameraCtrl.stop();
  if (orientationCtrl.active) orientationCtrl.stop();
  if (state.binocular.eyepieceMode) {
    state.binocular.eyepieceMode = false;
    syncBinocUI();
  }

  state.view.mode = "live";
  state.centerTrackLocked = true;
  $("btn-mode").classList.add("active");
  $("fab-mode-icon").textContent = "🌌";
  $("fab-mode-label").textContent = "星盤";
  $("live-readout").classList.remove("hidden");
  $("live-sensor-badge").textContent = "📌 置中追蹤中 · 拖時間軸觀察環境";

  const date = getCurrentSkyDate();
  ensureEphemeris(date);
  const lst = lstDeg(date, state.location.lon);
  const resolved = resolveTargetLive(state.lockedTarget, lst);
  if (resolved) {
    state.view.liveAz = resolved.az;
    state.view.liveAlt = clamp(resolved.alt, -85, 89.5);
    state.view.liveRoll = 0;
    updateLockedBarUI(resolved, computeCurrentSkyState());
  }

  selectDockTab("time");
  showToast(`已置中追蹤「${effectiveTarget.nameZh || effectiveTarget.nameEn}」：推動下方時間軸睇背景星空與地平線流轉！`, 3400);
}

function updateLockedBarUI(resolved, skyState) {
  const bar = $("locked-target-bar");
  if (!resolved) {
    bar.classList.add("hidden");
    return;
  }
  const title = resolved.nameZh && resolved.nameEn && resolved.nameZh !== resolved.nameEn
    ? `${resolved.nameZh} ${resolved.nameEn}`
    : (resolved.nameZh || resolved.nameEn);
  const isMeteor = Boolean(resolved.isMeteorRadiant || (resolved.id && resolved.id.startsWith("meteor-")));
  $("locked-title").textContent = isMeteor ? `🌠 ${title}` : `🎯 ${title}`;

  const altStr = `${resolved.alt >= 0 ? "+" : ""}${resolved.alt.toFixed(1)}°`;
  let visTag = resolved.alt <= 0 ? "地平線下" : "可見";
  if (isMeteor) {
    const stTag = resolved.shortStatus ? `${resolved.shortStatus} · ` : "";
    visTag = resolved.alt <= 0
      ? `${stTag}地平線下`
      : `${stTag}${resolved.zhr ? `ZHR ~${resolved.zhr}` : "在空"}`;
  } else if (resolved.kind === "satellite") {
    visTag = resolved.alt <= 0 ? "等待過境" : (resolved.sunlit ? `✨ 可見 · ${resolved.rangeKm}km` : `🌑 地影 · ${resolved.rangeKm}km`);
  } else if (resolved.alt > 0 && resolved.mag != null) {
    const dsoMax = resolved.kind === "dso" && resolved.dso ? resolved.dso.maxBortle : null;
    const vis = evaluateObjectVisibility(resolved.mag, resolved.alt, resolved.az, skyState, dsoMax);
    visTag = vis.status === "clear" ? "肉眼可見" : vis.status === "marginal" ? "肉眼邊緣" : "建議雙筒";
  }
  const isJupiterLocked = resolved.kind === "planet" && (resolved.planetId === "Jupiter" || resolved.id === "planet-Jupiter");
  const trackBtn = $("btn-locked-track");
  if (trackBtn) {
    trackBtn.classList.toggle("accent", state.centerTrackLocked);
    trackBtn.textContent = state.centerTrackLocked ? "📌 追蹤中" : "📌 置中";
  }
  $("btn-locked-moon").classList.toggle("hidden", resolved.kind !== "moon");
  $("btn-locked-jupiter").classList.toggle("hidden", !isJupiterLocked);
  $("btn-locked-iau").classList.remove("hidden");
  $("locked-sub").textContent = `${formatCompass(resolved.az)} · 仰角 ${altStr} · ${visTag}`;
  bar.classList.remove("hidden");
}

/** Render live search results inside #search-modal */
function renderSearchResults() {
  if (!state.searchIndex) return;
  const query = $("input-search").value || "";
  $("btn-search-clear").classList.toggle("hidden", query.length === 0);

  const date = getCurrentSkyDate();
  ensureEphemeris(date);
  const lst = lstDeg(date, state.location.lon);
  const skyState = computeCurrentSkyState();

  const cultureEntries = buildCultureSearchEntries({
    enabledCultureIds: state.cultures.enabledIds,
    cultureManifest: state.cultures.manifest,
    cultureCache: state.cultures.cache,
    cultureStarNames: state.cultures.starNames,
    hipMap: state.searchIndex.hipMap,
  });

  const showSatSub = state.searchCategory === "satellites" && !query;
  $("sat-subfilter-row").classList.toggle("hidden", !showSatSub);
  const showDsoSub = state.searchCategory === "dsos" && !query;
  $("dso-subfilter-row").classList.toggle("hidden", !showDsoSub);

  const localStarlinkPool = ensureStarlinkWindow(date);
  const items = querySearchIndex(state.searchIndex, {
    query,
    category: state.searchCategory,
    date,
    lat: state.location.lat,
    lon: state.location.lon,
    lst,
    sun: state.cachedSun,
    moon: state.cachedMoon,
    planets: state.cachedPlanets,
    skyState,
    binocConfig: state.binocular,
    cultureEntries,
    satellites: state.satellites.list,
    starlinkLocal: localStarlinkPool,
    satSubFilter: state.satSubFilter,
    dsoSubFilter: state.dsoSubFilter,
    comets: state.catalogs.comets || [],
  });

  const container = $("search-results");
  container.innerHTML = "";
  if (!items.length) {
    if (state.searchCategory === "satellites" && !query) {
      if (state.satSubFilter === "starlink" || state.satSubFilter === "train") {
        if (state.starlink.loading) {
          container.innerHTML = `<p class="status-msg">正在從 CelesTrak 載入 Starlink 星鏈軌道（約 670 KB）並偵測最新星鏈火車…</p>`;
        } else if (!state.starlink.all.length) {
          container.innerHTML = `<p class="status-msg">尚未載入 Starlink 星鏈資料，請點擊上方「Starlink 星鏈」或於「☰ 圖層」開啟 Starlink 按需下載。</p>`;
        } else {
          container.innerHTML = `<p class="status-msg">${state.satSubFilter === "train" ? "目前本區地平線上暫無星鏈火車過境，可拖動時間軸預覽稍後過境。" : "目前本區地平線上暫無 Starlink 衛星，可切換時間或刷新軌道。"}</p>`;
        }
        return;
      }
      container.innerHTML = state.satellites.loading
        ? `<p class="status-msg">正在從 CelesTrak 載入 ISS、天宮空間站與最亮衛星即時軌道…</p>`
        : `<p class="status-msg">目前未能載入人造衛星軌道（離線或連線逾時），請連網後重試。</p>`;
      return;
    }
    container.innerHTML = `<p class="status-msg">搵唔到「${escHtml(query)}」相關天體，試下輸入中文星官（如北斗、參宿、玉衡）、英文名（Antares、M31、ISS、Starlink）或 HIP 編號。</p>`;
    return;
  }

  for (const item of items) {
    const card = document.createElement("div");
    card.className = "search-card";
    const title = item.nameZh && item.nameEn && item.nameZh !== item.nameEn
      ? `${item.nameZh} · ${item.nameEn}`
      : (item.nameZh || item.nameEn);
    const cultureBadge = item.cultureLabel
      ? `<span class="culture-search-tag">${escHtml(item.cultureLabel)}</span>`
      : "";
    const magTxt = item.mag != null ? `${item.mag.toFixed(1)} 等 · ` : "";
    const posTxt = item.alt > 0
      ? `${formatCompass(item.az)} · 仰角 +${item.alt.toFixed(1)}°`
      : `方位 ${formatCompass(item.az)} · 仰角 ${item.alt.toFixed(1)}°`;

    let riseBtnHtml = "";
    if (item.alt <= 0.5 && item.nextRise && item.nextRise.status === "rises" && item.nextRise.date) {
      const hh = String(item.nextRise.date.getHours()).padStart(2, "0");
      const mm = String(item.nextRise.date.getMinutes()).padStart(2, "0");
      const verb = item.kind === "satellite" ? "過境" : "升起";
      riseBtnHtml = `<button type="button" class="chip-btn accent" data-act="rise">⏭ 跳至 ${hh}:${mm} ${verb}</button>`;
    }

    const isJupiter = item.kind === "planet" && (item.planetId === "Jupiter" || item.id === "planet-Jupiter");
    const isMoonItem = item.kind === "moon";
    const moonBtnHtml = isMoonItem ? `<button type="button" class="chip-btn accent" data-act="moon">🌕 月相月面</button>` : "";
    const jupBtnHtml = isJupiter ? `<button type="button" class="chip-btn accent" data-act="jup">🪐 木星衛星</button>` : "";
    const visBtnHtml = item.kind === "satellite" ? "" : `<button type="button" class="chip-btn" data-act="vis">📈 觀測時段</button>`;
    const iauBtnHtml = `<button type="button" class="chip-btn" data-act="iau">🗺 IAU圖</button>`;

    const obsHtml = item.observingSummary
      ? `<div class="search-obs-window ${item.hasGoodWindow ? "" : "muted"}">⏱ ${escHtml(item.observingSummary)}</div>`
      : "";

    card.innerHTML = `
      <div class="search-card-top">
        <div>
          <div class="search-card-title">${escHtml(title)}${cultureBadge}</div>
          <div class="search-card-sub">${magTxt}${posTxt}</div>
          ${obsHtml}
        </div>
        <span class="vis-pill ${item.visStatus}">${escHtml(item.visLabel)}</span>
      </div>
      <div class="search-card-actions">
        <button type="button" class="chip-btn accent" data-act="lock">🎯 鎖定引導</button>
        ${moonBtnHtml}
        ${jupBtnHtml}
        ${visBtnHtml}
        ${iauBtnHtml}
        ${riseBtnHtml}
      </div>
    `;

    card.querySelector('[data-act="lock"]').addEventListener("click", () => {
      $("search-modal").classList.add("hidden");
      lockTarget(item);
    });
    const moonBtn = card.querySelector('[data-act="moon"]');
    if (moonBtn) {
      moonBtn.addEventListener("click", () => {
        $("search-modal").classList.add("hidden");
        openMoonModal();
      });
    }
    const jupBtn = card.querySelector('[data-act="jup"]');
    if (jupBtn) {
      jupBtn.addEventListener("click", () => {
        $("search-modal").classList.add("hidden");
        lockTarget(item);
        openJupiterModal();
      });
    }
    const visBtn = card.querySelector('[data-act="vis"]');
    if (visBtn) {
      visBtn.addEventListener("click", () => {
        $("search-modal").classList.add("hidden");
        state.selectedObject = item;
        renderDetailSheet(item, computeCurrentSkyState());
        setTimeout(() => {
          $("vis-section").scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 60);
      });
    }
    const iauBtn = card.querySelector('[data-act="iau"]');
    if (iauBtn) {
      iauBtn.addEventListener("click", () => {
        $("search-modal").classList.add("hidden");
        if (item.cultureId && item.cultureId !== "western") {
          state.iau.compareCultureId = item.cultureId;
        }
        openIAUChart(item);
      });
    }
    const riseBtn = card.querySelector('[data-act="rise"]');
    if (riseBtn) {
      riseBtn.addEventListener("click", () => {
        $("search-modal").classList.add("hidden");
        lockTarget(item, { jumpToRiseDate: item.nextRise.date });
      });
    }
    container.appendChild(card);
  }
}

/** Restore sky clock if a previous below-horizon satellite IAU chart auto-jumped to a future pass */
function restoreSatAutoJumpIfNeeded() {
  const saved = state.iau.satAutoJumpRestore;
  if (!saved) return;
  state.iau.satAutoJumpRestore = null;
  state.useLiveClock = saved.useLiveClock;
  state.timeAnchorMs = saved.timeAnchorMs;
  state.timeOffsetMin = saved.timeOffsetMin;
  syncTimeUI(getCurrentSkyDate());
  if (state.activeCalendarEvent && state.activeCalendarEvent.cat === "satellite") {
    clearActiveCalendarEvent();
  }
}

/** Open Classic IAU / Sky & Telescope Finder Chart for any target */
function openIAUChart(target, { forceDynSolar = false, forceDynMeteors = false } = {}) {
  if (!target || target.kind !== "satellite") {
    restoreSatAutoJumpIfNeeded();
  }
  let date = getCurrentSkyDate();
  ensureEphemeris(date);
  let lst = lstDeg(date, state.location.lon);
  let resolved = resolveTargetLive(target, lst) || target;

  // Smart pass-peak jump for below-horizon satellites so the IAU chart frames their next visible pass across stars
  let satPassNote = "";
  if (resolved && resolved.kind === "satellite" && resolved.sat && resolved.alt <= 0.5) {
    let passPeakDate = target && target.nextRise && target.nextRise.date ? target.nextRise.date : null;
    if (!passPeakDate) {
      const np = findNextSatellitePass(resolved.sat, date, state.location.lat, state.location.lon, 12, 36);
      if (np && np.peakDate) passPeakDate = np.peakDate;
    }
    if (passPeakDate) {
      if (!state.iau.satAutoJumpRestore) {
        state.iau.satAutoJumpRestore = {
          useLiveClock: state.useLiveClock,
          timeAnchorMs: state.timeAnchorMs,
          timeOffsetMin: state.timeOffsetMin,
        };
      }
      const hh = String(passPeakDate.getHours()).padStart(2, "0");
      const mm = String(passPeakDate.getMinutes()).padStart(2, "0");
      const sName = resolved.nameZh || resolved.nameEn || "人造衛星";
      jumpSkyToMs(passPeakDate.getTime(), `已跳至 ${sName} 下次過境高峰 ${hh}:${mm}`);
      setActiveCalendarEvent({
        cat: "satellite",
        icon: "🛰",
        titleZh: `${sName} 過境高峰 (${hh}:${mm})`,
        jumpMs: passPeakDate.getTime(),
      });
      date = getCurrentSkyDate();
      ensureEphemeris(date);
      lst = lstDeg(date, state.location.lon);
      resolved = resolveTargetLive(target, lst) || resolved;
      satPassNote = ` · 下次過境 ${hh}:${mm} (+${Math.round(resolved.alt)}°)`;
    }
  }
  if (resolved && typeof resolved.ra !== "number" && typeof resolved.az === "number" && typeof resolved.alt === "number") {
    const eq = altAzToRaDec(resolved.az, resolved.alt, state.location.lat, lst);
    resolved = { ...resolved, ra: eq.ra, dec: eq.dec };
  }

  state.iau.open = true;
  state.iau.target = resolved;
  const isMeteorChart = Boolean(resolved.isMeteorRadiant || (resolved.id && resolved.id.startsWith("meteor-")));
  if (isMeteorChart) {
    const shCode = resolved.showerCode || (resolved.id ? resolved.id.replace(/^meteor-/, "") : "");
    const sh = getMeteorShowerByCode(shCode);
    const solLon = state.cachedSun ? state.cachedSun.lonEcl : null;
    state.iau.meteorDriftTrack = sh
      ? computeMeteorRadiantTrack(sh, date, state.location.lat, state.location.lon, { lstNow: lst, precomputedSolLon: solLon })
      : null;
  } else {
    state.iau.meteorDriftTrack = null;
  }

  // Sync dynamic overlay switches smoothly with main map & target type
  if (forceDynSolar || resolved.kind === "planet" || resolved.kind === "moon" || resolved.kind === "sun") {
    state.iau.dynEnabled = true;
    state.iau.dynSolar = true;
  }
  if (forceDynMeteors || isMeteorChart) {
    state.iau.dynEnabled = true;
    state.iau.dynMeteors = true;
  }
  // Only auto-enable satellites inside IAU chart when opening a satellite itself (prevents stale/overhead satellites cluttering star/comet charts)
  state.iau.dynSatellites = Boolean(resolved.kind === "satellite");
  state.iau.dynComets = Boolean(state.options.showComets || resolved.kind === "comet");
  if (resolved.kind === "satellite" || resolved.kind === "comet") {
    state.iau.dynEnabled = true;
  }
  if (state.iau.dynSatellites && !state.satellites.list.length) {
    refreshSatellites(false).then(() => {
      if (state.iau.open) drawIAUChart();
    });
  }
  state.iau.lastLiveDrawMs = performance.now();
  state.iau.theme = state.options.nightVision ? "night-vision" : "light";
  state.iau.showBinoc = state.binocular.active;
  if (state.iau.showBinoc) {
    ensureDeepStarsLoaded();
  }
  if (state.iau.syncEnv) {
    const sky = computeCurrentSkyState();
    state.iau.maxMagFilter = clamp(Math.round(sky.zenithNelm * 2) / 2, 1.0, 6.8);
  }

  // Auto-sync IAU culture comparison with main sky map's active non-western culture
  if (state.cultures.compareId !== "none" && state.cultures.compareId !== "western") {
    state.iau.compareCultureId = state.cultures.compareId;
  } else if (state.cultures.primaryId !== "western") {
    state.iau.compareCultureId = state.cultures.primaryId;
  } else if (
    state.iau.compareCultureId !== "none" &&
    !state.cultures.enabledIds.includes(state.iau.compareCultureId)
  ) {
    state.iau.compareCultureId = "none";
  }

  const info = iauRenderer.focusTarget(resolved, state.catalogs.constellationBounds);
  const hostCon = state.constellationById.get(info.hostId);
  const conTitle = hostCon ? `${hostCon.zh} ${hostCon.en.toUpperCase()}` : info.hostId;
  const targetShort = resolved.nameZh || resolved.nameEn;

  $("iau-con-badge").textContent = `IAU 星座尋星圖 · ${info.hostId}`;
  $("iau-title").textContent = resolved.kind === "constellation" ? conTitle : `${conTitle} · ${targetShort}`;
  const meteorNote = isMeteorChart
    ? ` · ${date.getMonth() + 1}/${date.getDate()} ${resolved.shortStatus || "輻射點漂移"}`
    : satPassNote
      ? satPassNote
      : resolved.kind === "satellite"
        ? ` · 實時過境 (${resolved.alt >= 0 ? "+" : ""}${Math.round(resolved.alt)}°)`
        : " · 單點星體查詳情";
  $("iau-coord-note").textContent = `${formatRA(resolved.ra)} / ${formatDec(resolved.dec)}${meteorNote}`;
  state.iau.inspectedObj = null;
  $("iau-inspect-card").classList.add("hidden");
  syncIAUToolbar();
  syncIAUHopBar();

  $("iau-modal").classList.remove("hidden");
  if (state.iau.compareCultureId !== "none") {
    ensureCultureLoaded(state.iau.compareCultureId).then(() => {
      if (state.iau.open) drawIAUChart();
    });
  }
  requestAnimationFrame(drawIAUChart);
}

/** Render floating star/DSO inspector card inside the IAU Finder Chart */
function renderIAUInspectCard(obj) {
  const card = $("iau-inspect-card");
  if (!obj) {
    card.classList.add("hidden");
    return;
  }
  const date = getCurrentSkyDate();
  const lst = lstDeg(date, state.location.lon);
  const hor = raDecToAltAz(obj.ra, obj.dec, state.location.lat, lst, true);
  const title = obj.nameZh && obj.nameEn && obj.nameZh !== obj.nameEn
    ? `${obj.nameZh} · ${obj.nameEn}`
    : (obj.nameZh || obj.nameEn || obj.id);

  $("iau-ic-title").textContent = title;
  const typeMap = { GX: "星系", NB: "星雲", OC: "疏散星團", GC: "球狀星團", SC: "恆星雲", PN: "行星狀星雲" };
  let kindBadge = `${obj.mag != null ? `${obj.mag.toFixed(2)} 等` : "恆星"}`;
  if (obj.isMeteorRadiant) {
    kindBadge = `🌠 流星雨 · ZHR ~${obj.zhr || "--"}`;
  } else if (obj.kind === "planet") {
    kindBadge = `🪐 行星 · ${obj.mag != null ? `${obj.mag.toFixed(1)}等` : "--"}`;
  } else if (obj.kind === "moon") {
    const pct = obj.moon ? Math.round((obj.moon.illumination ?? 0.5) * 100) : "--";
    kindBadge = `🌙 月球 · ${pct}%`;
  } else if (obj.kind === "sun") {
    kindBadge = "☀️ 太陽";
  } else if (obj.kind === "satellite") {
    kindBadge = `🛰 ${obj.sunlit ? "受光照可見" : "地影中"} · ${obj.altitudeKm || "--"}km`;
  } else if (obj.kind === "comet") {
    kindBadge = `☄️ 彗星 · ${obj.mag != null ? `${obj.mag.toFixed(1)}等` : "--"}`;
  } else if (obj.kind === "dso" && obj.dso) {
    kindBadge = `${typeMap[obj.dso.type] || obj.dso.type} · ${obj.mag != null ? `${obj.mag.toFixed(1)}等` : "--"}`;
  }
  $("iau-ic-badge").textContent = kindBadge;

  const altStr = `${hor.alt >= 0 ? "+" : ""}${hor.alt.toFixed(1)}°`;
  $("iau-ic-meta").textContent =
    `${formatRA(obj.ra)} / ${formatDec(obj.dec)} · 現時 ${formatCompass(hor.az)} ${altStr}`;

  const descParts = [];
  if (obj.isMeteorRadiant) {
    if (obj.statusLabel) descParts.push(obj.statusLabel);
    if (obj.speed) descParts.push(`速度 ${obj.speed} km/s`);
    if (obj.parent) descParts.push(`母天體 ${obj.parent}`);
  } else if (obj.kind === "planet" && obj.planet) {
    if (obj.planet.distAU) descParts.push(`距地球 ${obj.planet.distAU.toFixed(2)} AU`);
    if (state.cachedSun) {
      const el = angularSeparationDeg(obj.ra, obj.dec, state.cachedSun.ra, state.cachedSun.dec);
      descParts.push(`距太陽 ${el.toFixed(1)}°`);
    }
  } else if (obj.kind === "moon" && obj.moon) {
    descParts.push(`${obj.moon.phaseZh || "月相"} · 距地 ${(obj.moon.distKm / 1000).toFixed(1)} 萬公里`);
  } else if (obj.kind === "sun") {
    descParts.push("警告：切勿用肉眼或雙筒直接觀看太陽！");
  } else if (obj.kind === "satellite" && obj.sat) {
    descParts.push(`NORAD #${obj.sat.norad}`);
    if (obj.rangeKm) descParts.push(`斜距 ${obj.rangeKm} km`);
    descParts.push(obj.sunlit ? "正受陽光照射" : "已進入地球陰影");
  } else if (obj.kind === "comet") {
    if (obj.rAU) descParts.push(`日距 ${obj.rAU} AU`);
    if (obj.deltaAU) descParts.push(`地距 ${obj.deltaAU} AU`);
    if (obj.elongDeg != null) descParts.push(`距日 ${obj.elongDeg}°`);
  } else if (obj.kind === "dso" && obj.dso) {
    if (obj.dso.sizeArcmin) descParts.push(`視直徑 ${obj.dso.sizeArcmin}'`);
    if (obj.dso.desc) descParts.push(obj.dso.desc);
  } else {
    const con = state.constellationById.get(obj.constId);
    if (con) descParts.push(`所屬 ${con.zh} (${con.id})`);
    if (obj.bayer) descParts.push(`拜耳 ${obj.bayer}`);
    if (obj.hip) descParts.push(`HIP ${obj.hip}`);
    if (obj.bv != null) {
      const hue = obj.bv < 0 ? "藍白高溫星" : obj.bv < 0.4 ? "白色星" : obj.bv < 0.9 ? "黃白色星" : "橙紅低溫星";
      descParts.push(`B-V ${obj.bv.toFixed(2)} (${hue})`);
    }
  }
  $("iau-ic-desc").textContent = descParts.join(" · ");

  const obsBtn = $("btn-iau-ic-observe");
  if (obsBtn) {
    const hideObs = Boolean(obj.isDeepStar || obj.kind === "sun" || obj.kind === "satellite" || obj.isMeteorRadiant);
    obsBtn.classList.toggle("hidden", hideObs);
    if (!hideObs) {
      const done = isItemObserved(obj.id);
      obsBtn.textContent = done ? "✓ 已觀測" : "○ 標記已觀測";
      obsBtn.classList.toggle("accent", done);
    }
  }
  const detailBtn = $("btn-iau-ic-detail");
  if (detailBtn) {
    detailBtn.textContent = obj.kind === "satellite" ? "📋 詳情" : "📈 24h 曲線";
  }
  card.classList.remove("hidden");
}

function syncIAUToolbar() {
  const themeNames = { light: "經典白底", dark: "深空暗底", "night-vision": "紅光夜視" };
  $("btn-iau-theme").textContent = themeNames[state.iau.theme] || "經典白底";
  $("iau-modal").setAttribute("data-iau-theme", state.iau.theme || "light");
  $("btn-iau-binoc").classList.toggle("accent", state.iau.showBinoc);

  const modeBtn = $("btn-iau-filter-mode");
  const slider = $("slider-iau-mag");
  const magLbl = $("iau-mag-val");
  const isBortle = state.iau.filterMode === "bortle";
  if (modeBtn) {
    modeBtn.textContent = isBortle ? "Bortle" : "星等";
    modeBtn.classList.toggle("accent", isBortle);
  }

  if (isBortle) {
    const bVal = clamp(Math.round(state.iau.bortleFilter * 2) / 2, 1.0, 9.0);
    state.iau.bortleFilter = bVal;
    const bp = getBortleParams(bVal);
    if (slider) {
      slider.min = "1.0";
      slider.max = "9.0";
      slider.step = "0.5";
      slider.value = String(bVal);
    }
    if (magLbl) {
      const shortZh = bp.zh.replace(/夜空$/, "");
      magLbl.textContent = `B${bVal.toFixed(1)} ${shortZh} (≤${bp.nelm.toFixed(1)}等)`;
    }
  } else {
    const sliderMax = state.iau.showBinoc ? 8.5 : 6.8;
    if (!state.iau.showBinoc && state.iau.maxMagFilter > 6.8) {
      state.iau.maxMagFilter = 6.8;
    }
    const magVal = clamp(state.iau.maxMagFilter, 1.0, sliderMax);
    if (slider) {
      slider.min = "1.0";
      slider.max = String(sliderMax);
      slider.step = "0.5";
      slider.value = String(magVal);
    }
    if (magLbl) {
      if (state.iau.showBinoc) {
        magLbl.textContent = magVal >= 8.45 ? "全圖 ≤8.5等" : `圈外 ≤${magVal.toFixed(1)}等`;
      } else {
        magLbl.textContent = magVal >= 6.75 ? "全部 (≤6.8等)" : `≤ ${magVal.toFixed(1)} 等`;
      }
    }
  }
  const syncBtn = $("btn-iau-sync-env");
  if (syncBtn) {
    syncBtn.classList.toggle("accent", state.iau.syncEnv);
    syncBtn.textContent = state.iau.syncEnv ? "✓ 已同步環境" : "同步環境";
  }

  // Sync IAU multi-culture comparison selector (only user-enabled non-western cultures)
  const cmpSel = $("select-iau-culture");
  if (cmpSel) {
    const enabledOthers = state.cultures.manifest.filter(
      (m) => m.id !== "western" && state.cultures.enabledIds.includes(m.id)
    );
    if (
      state.iau.compareCultureId !== "none" &&
      !enabledOthers.some((m) => m.id === state.iau.compareCultureId)
    ) {
      state.iau.compareCultureId = "none";
    }
    cmpSel.innerHTML =
      `<option value="none">關閉對比（僅西方 IAU）</option>` +
      enabledOthers.map((m) => `<option value="${m.id}">${escHtml(m.zh)} (${m.count})</option>`).join("");
    cmpSel.value = state.iau.compareCultureId;
  }
  const westBtn = $("btn-iau-western-toggle");
  if (westBtn) {
    const hasCmp = state.iau.compareCultureId !== "none";
    westBtn.classList.toggle("hidden", !hasCmp);
    westBtn.classList.toggle("accent", hasCmp && !state.iau.showWesternLines);
    westBtn.textContent = state.iau.showWesternLines ? "疊加對比" : "僅該文化";
  }

  // Sync IAU dynamic celestial overlays toolbar
  const dynBar = $("iau-dyn-bar");
  if (dynBar) dynBar.classList.toggle("dyn-off", !state.iau.dynEnabled);
  const dynMaster = $("btn-iau-dyn-master");
  if (dynMaster) {
    dynMaster.classList.toggle("accent", state.iau.dynEnabled);
    dynMaster.textContent = state.iau.dynEnabled ? "✨ 動態開" : "✨ 動態關";
  }
  const dynSolar = $("btn-iau-dyn-solar");
  if (dynSolar) dynSolar.classList.toggle("accent", state.iau.dynEnabled && state.iau.dynSolar);
  const dynTrack = $("btn-iau-dyn-track");
  if (dynTrack) {
    dynTrack.classList.toggle("accent", state.iau.dynEnabled && state.iau.dynTracks);
    dynTrack.textContent = state.iau.dynTracks ? "〰 軌跡" : "〰 隱藏軌跡";
  }
  const dynMeteor = $("btn-iau-dyn-meteor");
  if (dynMeteor) dynMeteor.classList.toggle("accent", state.iau.dynEnabled && state.iau.dynMeteors);
  const dynSat = $("btn-iau-dyn-sat");
  if (dynSat) dynSat.classList.toggle("accent", state.iau.dynEnabled && state.iau.dynSatellites);
  const dynComet = $("btn-iau-dyn-comet");
  if (dynComet) dynComet.classList.toggle("accent", state.iau.dynEnabled && state.iau.dynComets);
  const eclBtn = $("btn-iau-ecliptic");
  if (eclBtn) eclBtn.classList.toggle("accent", Boolean(state.iau.showEcliptic));

  // Sync IAU chart rotation controls
  const rotDeg = iauRenderer ? iauRenderer.rotationDeg : 0;
  const isRot = Math.abs(rotDeg) >= 0.5;
  const isInv = Math.abs(Math.abs(rotDeg) - 180) <= 1.5;
  const rotResetBtn = $("btn-iau-rot-reset");
  if (rotResetBtn) {
    const rInt = Math.round(rotDeg);
    rotResetBtn.textContent = isRot ? `🧭 ${rInt > 0 ? "+" : ""}${rInt}°` : "🧭 0°";
    rotResetBtn.classList.toggle("accent", isRot);
  }
  const rot180Btn = $("btn-iau-rot-180");
  if (rot180Btn) rot180Btn.classList.toggle("accent", isInv);
}

/** Build live equatorial dynamic overlays for the IAU Finder Chart */
function buildIAUDynamicOverlays(date, lst) {
  if (!state.iau.dynEnabled) return null;
  ensureEphemeris(date);
  const lat = state.location.lat;
  const lon = state.location.lon;
  const overlays = {
    solarSystem: null,
    meteorShowers: [],
    satellites: [],
    comets: [],
    cometPath: null,
  };

  // 1. Sun, Moon & 5 Naked-Eye Planets (+ optional cached 120-day zodiac tracks)
  if (state.iau.dynSolar) {
    let zodiacPaths = null;
    if (state.iau.dynTracks && state.cachedPlanets) {
      const zKey = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      if (state.iau.zodiacCacheKey === zKey && state.iau.zodiacCache) {
        zodiacPaths = state.iau.zodiacCache;
      } else {
        zodiacPaths = state.cachedPlanets.map((pl) => ({
          ...computePlanetZodiacPath(pl.id, date, 15, 120, 4),
          color: pl.color,
          nameZh: pl.nameZh,
        }));
        state.iau.zodiacCacheKey = zKey;
        state.iau.zodiacCache = zodiacPaths;
      }
    }
    overlays.solarSystem = {
      sun: state.cachedSun,
      moon: state.cachedMoon,
      planets: state.cachedPlanets || [],
      zodiacPaths,
    };
  }

  // 2. All active IMO meteor shower radiants & drift tracks (plus focused/locked shower)
  if (state.iau.dynMeteors) {
    const t = state.iau.target;
    const focusMeteorCode = (t && (t.isMeteorRadiant || (t.id && t.id.startsWith("meteor-"))))
      ? (t.showerCode || t.id.replace(/^meteor-/, ""))
      : null;
    const solLon = state.cachedSun ? state.cachedSun.lonEcl : null;
    const activeShowers = getActiveMeteorShowers(date, lat, lon, {
      includeLockedCode: focusMeteorCode,
      precomputedSolLon: solLon,
      precomputedLst: lst,
    });
    overlays.meteorShowers = activeShowers.map((sh) => ({
      ...sh,
      track: state.iau.dynTracks ? ensureMeteorDriftTrack(sh, date, lat, lon, lst, solLon) : null,
    }));
  }

  // 3. Live Satellites & Pass Arcs projected into Topocentric Equatorial (RA/Dec) — isolated from stale main-map satellites
  if (state.iau.dynSatellites) {
    const focusSat = (state.iau.target && state.iau.target.kind === "satellite" && state.iau.target.sat)
      ? state.iau.target.sat
      : null;
    const liveSats = ensureLiveSatellites(date, { forceCore: true, forceSat: focusSat, ignoreMainTargets: true });
    if (Array.isArray(liveSats) && liveSats.length) {
      overlays.satellites = liveSats.map((item) => {
        const eq = altAzToRaDec(item.az, item.alt, lat, lst);
        let arcRaDec = null;
        if (state.iau.dynTracks && Array.isArray(item.arc) && item.arc.length >= 2) {
          arcRaDec = item.arc.map((pt) => {
            const ptLst = lstDeg(new Date(pt.timeMs), lon);
            const ptEq = altAzToRaDec(pt.az, pt.alt, lat, ptLst);
            return { ra: ptEq.ra, dec: ptEq.dec, sunlit: pt.sunlit, offsetMin: pt.offsetMin };
          });
        }
        return {
          sat: item.sat,
          ra: eq.ra,
          dec: eq.dec,
          az: item.az,
          alt: item.alt,
          rangeKm: item.rangeKm,
          altitudeKm: item.altitudeKm,
          sunlit: item.sunlit,
          arcRaDec,
        };
      });
    }
  }

  // 4. Observable Comets (all-sky equatorial up to mag 12.2, including focused comet & 60d path)
  if (state.iau.dynComets && state.catalogs.comets && state.catalogs.comets.length) {
    const focusCometId = state.iau.target && state.iau.target.kind === "comet" ? state.iau.target.id : "";
    const inspCometId = state.iau.inspectedObj && state.iau.inspectedObj.kind === "comet" ? state.iau.inspectedObj.id : "";
    const minBucket = Math.floor(date.getTime() / 60000);
    const cKey = `${minBucket}_${focusCometId}_${inspCometId}`;
    if (state.iau.cometCacheKey === cKey && state.iau.cometCache) {
      overlays.comets = state.iau.cometCache;
    } else {
      overlays.comets = computeVisibleComets(state.catalogs.comets, date, lat, lon, {
        maxMag: 12.2,
        maxCount: 24,
        includeIds: [focusCometId, inspCometId],
        allowBelowHorizon: true,
      });
      state.iau.cometCacheKey = cKey;
      state.iau.cometCache = overlays.comets;
    }
    const pathComet = (state.iau.inspectedObj && state.iau.inspectedObj.kind === "comet" && state.iau.inspectedObj.comet)
      || (state.iau.target && state.iau.target.kind === "comet" && state.iau.target.comet)
      || null;
    if (state.iau.dynTracks && pathComet) {
      overlays.cometPath = computeCometPath(pathComet, date, 30, 30, 3);
    }
  }

  return overlays;
}

function drawIAUChart() {
  if (!state.iau.open) return;
  const date = getCurrentSkyDate();
  const lst = lstDeg(date, state.location.lon);
  // Keep focused satellite crosshair & coordinate readout synchronized at 1Hz
  if (state.iau.target && state.iau.target.kind === "satellite" && state.iau.target.sat) {
    const liveSatTgt = resolveTargetLive(state.iau.target, lst);
    if (liveSatTgt && typeof liveSatTgt.ra === "number") {
      state.iau.target = liveSatTgt;
      const altTxt = `${liveSatTgt.alt >= 0 ? "+" : ""}${Math.round(liveSatTgt.alt)}°`;
      $("iau-coord-note").textContent = `${formatRA(liveSatTgt.ra)} / ${formatDec(liveSatTgt.dec)} · ${formatCompass(liveSatTgt.az)} ${altTxt}`;
    }
  }
  const isBortle = state.iau.filterMode === "bortle";
  let magFilter = null;
  let bortleFilter = null;
  if (isBortle) {
    bortleFilter = state.iau.bortleFilter;
    const bp = getBortleParams(bortleFilter);
    magFilter = clamp(bp.nelm, 1.0, 6.8);
  } else {
    const sliderMax = state.iau.showBinoc ? 8.45 : 6.75;
    magFilter = state.iau.maxMagFilter >= sliderMax ? null : state.iau.maxMagFilter;
  }
  let binocLimitMag = null;
  if (state.iau.showBinoc) {
    const sky = computeCurrentSkyState();
    const baseLim = isBortle
      ? getBortleParams(state.iau.bortleFilter).nelm
      : state.iau.syncEnv
        ? sky.zenithNelm
        : (magFilter != null && magFilter < 6.75 ? magFilter : sky.zenithNelm);
    binocLimitMag = binocularLimitingMag(baseLim, state.binocular, sky);
  }
  const cmpId = state.iau.compareCultureId;
  const cmpData = cmpId !== "none" ? getCultureDataSync(cmpId) : null;
  const cmpMeta = cmpId !== "none" ? getCultureMeta(cmpId) : null;
  const dynamicOverlays = buildIAUDynamicOverlays(date, lst);

  iauRenderer.render({
    catalogs: state.catalogs,
    target: state.iau.target,
    theme: state.iau.theme,
    showBinocCircle: state.iau.showBinoc,
    binocConfig: state.binocular,
    labelLang: state.options.labelLang,
    maxMagFilter: magFilter,
    bortleFilter,
    binocLimitMag,
    compareCultureData: cmpData,
    compareCultureLabel: cmpMeta ? cmpMeta.zh : "",
    showWesternLines: state.iau.showWesternLines,
    hopRoute: state.iau.hopWaypoints.length > 0
      ? { waypoints: state.iau.hopWaypoints, tfovDeg: state.binocular.tfovDeg }
      : null,
    hopPlanMode: state.iau.hopPlanMode,
    activeDragHopIdx: state.iau.dragHopIdx,
    inspectedId: state.iau.inspectedObj ? state.iau.inspectedObj.id : null,
    meteorDriftTrack: state.iau.dynTracks ? (state.iau.meteorDriftTrack || null) : null,
    dynamicOverlays,
    showTracks: state.iau.dynTracks,
    showEcliptic: Boolean(state.iau.showEcliptic),
  });
}

/** Sync IAU Multi-FOV Binocular Star-Hop Route Planner bar & saved routes dropdown */
function syncIAUHopBar() {
  const bar = $("iau-hop-bar");
  const wps = state.iau.hopWaypoints;
  const active = state.iau.hopPlanMode || wps.length > 0;
  bar.classList.toggle("hidden", !active);
  $("iau-canvas-wrap").classList.toggle("hop-planning", state.iau.hopPlanMode);
  $("btn-iau-plan-hop").classList.toggle("accent", state.iau.hopPlanMode);
  $("btn-iau-plan-hop").textContent = state.iau.hopPlanMode ? "📍 點圖放圈中" : "📍 規劃跳星";
  if (state.iau.hopPlanMode && state.iau.inspectedObj) {
    state.iau.inspectedObj = null;
    $("iau-inspect-card").classList.add("hidden");
  }

  if (!active) return;

  const tfov = state.binocular.tfovDeg;
  const spec = `${state.binocular.mag}×${state.binocular.apertureMm} (${tfov.toFixed(1)}°)`;
  if (wps.length === 0) {
    $("iau-hop-summary").textContent = `輕點星圖依序放置 ${spec} 雙筒視野圈（① → ② → ③ …），放好後可按住圓心／標號拖曳微調`;
  } else {
    let totalDeg = 0;
    let lastLegTxt = "";
    for (let i = 0; i < wps.length - 1; i++) {
      const leg = computeRouteLegMetrics(wps[i], wps[i + 1], tfov);
      totalDeg += leg.sepDeg;
      if (i === wps.length - 2) {
        lastLegTxt = ` · 上步向${leg.dirZh} ${leg.sepDeg}° (${leg.fovRatio}視場)`;
      }
    }
    const lastWp = wps[wps.length - 1];
    const lm = findLandmarksInCircle(lastWp.ra, lastWp.dec, tfov * 0.5, state.catalogs);
    const lmNames = [
      ...lm.dsos.map((d) => `${d.id}`),
      ...lm.stars.filter((s) => s.label).map((s) => s.label),
    ].slice(0, 3);
    const lmTxt = lmNames.length ? ` · 圈#${wps.length} 路標：${lmNames.join("、")}` : "";
    $("iau-hop-summary").textContent = `已放 ${wps.length} 圈 (${spec}) · 總距 ${totalDeg.toFixed(1)}°${lastLegTxt}${lmTxt}`;
  }

  // Refresh saved custom routes selector
  const saved = loadSavedHopRoutes();
  const sel = $("select-iau-saved-routes");
  sel.innerHTML =
    `<option value="">已存路線 (${saved.length})…</option>` +
    saved.map((r) => `<option value="${escHtml(r.id)}">${escHtml(r.name)} (${r.waypoints.length}圈)</option>`).join("");
  sel.value = state.iau.activeSavedRouteId || "";
  $("btn-iau-hop-del").classList.toggle("hidden", !state.iau.activeSavedRouteId);
}

/** Star-Hopping Guides (Naked-Eye & Binocular) helpers */
function getResolvedActiveStarHop() {
  if (!state.guides.activeGuideId || !state.catalogs.stars) return null;
  const g = STAR_HOP_GUIDES.find((x) => x.id === state.guides.activeGuideId);
  if (!g) return null;
  const date = getCurrentSkyDate();
  const lst = lstDeg(date, state.location.lon);
  return resolveStarHopGuide(g, {
    stars: state.catalogs.stars,
    dsos: state.catalogs.dsos,
    lat: state.location.lat,
    lst,
    tfovDeg: state.binocular.tfovDeg,
  });
}

function updateStarHopBarUI() {
  const bar = $("starhop-bar");
  const resolved = getResolvedActiveStarHop();
  if (!resolved) {
    bar.classList.add("hidden");
    return;
  }
  const steps = resolved.steps || [resolved.tip];
  const idx = clamp(state.guides.stepIdx, 0, steps.length - 1);
  state.guides.stepIdx = idx;

  const badge = resolved.mode === "naked" ? "👁" : "🔭";
  $("starhop-title").textContent = `${badge} ${resolved.titleZh}（步驟 ${idx + 1}/${steps.length}）`;
  $("starhop-step-text").textContent = steps[idx];
  $("btn-starhop-prev").disabled = idx === 0;
  $("btn-starhop-next").disabled = idx >= steps.length - 1;
  bar.classList.remove("hidden");
}

function startStarHopGuide(guideId) {
  state.guides.activeGuideId = guideId;
  state.guides.stepIdx = 0;
  $("guides-modal").classList.add("hidden");
  const resolved = getResolvedActiveStarHop();
  updateStarHopBarUI();
  if (resolved) {
    if (resolved.mode === "binoc" && !state.binocular.active) {
      showToast(`已啟動雙筒跳星「${resolved.titleZh}」· 可開右側「🔭 雙筒」同步對照視野`, 3400);
    } else {
      showToast(`已啟動尋星引導「${resolved.titleZh}」${resolved.visibleNow ? "" : "（此路線目前部分低於地平線，可拖動時間軸預覽）"}`, 3400);
    }
  }
}

function stopStarHopGuide() {
  state.guides.activeGuideId = null;
  state.guides.stepIdx = 0;
  $("starhop-bar").classList.add("hidden");
}

function renderGuidesModal() {
  const listEl = $("guides-list");
  listEl.innerHTML = "";
  const date = getCurrentSkyDate();
  const lst = lstDeg(date, state.location.lon);

  const filtered = STAR_HOP_GUIDES.filter((g) => g.mode === state.guides.mode).map((g) =>
    resolveStarHopGuide(g, {
      stars: state.catalogs.stars,
      dsos: state.catalogs.dsos,
      lat: state.location.lat,
      lst,
      tfovDeg: state.binocular.tfovDeg,
    })
  );
  // Sort tonight-visible guides first, then highest target altitude
  filtered.sort((a, b) => (b.visibleNow ? 1 : 0) - (a.visibleNow ? 1 : 0) || b.targetAlt - a.targetAlt);

  for (const g of filtered) {
    const card = document.createElement("div");
    card.className = "search-card";
    const visCls = g.visibleNow ? "naked" : "below";
    const visTxt = g.visibleNow ? `✨ 現正可見 (+${Math.round(g.targetAlt)}°)` : `目前偏低 (${Math.round(g.targetAlt)}°)`;
    const fovInfo = g.mode === "binoc"
      ? ` · ${state.binocular.mag}×${state.binocular.apertureMm} 約 ${g.totalFovSteps} 視場`
      : ` · 總跨度 ${g.totalSepDeg}°`;

    card.innerHTML = `
      <div class="search-card-top">
        <div>
          <div class="search-card-title">${escHtml(g.titleZh)} <span class="culture-search-tag">${escHtml(g.season)}</span></div>
          <div class="search-card-sub">${escHtml(g.subtitle)}${fovInfo}</div>
          <div class="search-obs-window muted">${escHtml(g.tip)}</div>
        </div>
        <span class="vis-pill ${visCls}">${escHtml(visTxt)}</span>
      </div>
      <div class="search-card-actions">
        <button type="button" class="chip-btn accent" data-act="start">🧭 喺星圖顯示引導線</button>
        ${g.mode === "binoc" ? `<button type="button" class="chip-btn" data-act="iau-hop">🗺 載入 IAU 跳星圖</button>` : ""}
      </div>
    `;
    card.querySelector('[data-act="start"]').addEventListener("click", () => startStarHopGuide(g.id));
    const iauHopBtn = card.querySelector('[data-act="iau-hop"]');
    if (iauHopBtn) {
      iauHopBtn.addEventListener("click", () => {
        $("guides-modal").classList.add("hidden");
        const tgt = g.targetNode;
        state.iau.hopWaypoints = g.nodes.filter((n) => n.ra != null).map((n) => ({ ra: n.ra, dec: n.dec, label: n.labelZh }));
        state.iau.hopPlanMode = true;
        state.iau.activeSavedRouteId = "";
        openIAUChart({
          kind: tgt.dsoId ? "dso" : "star",
          id: tgt.dsoId ? `dso-${tgt.dsoId}` : `star-${tgt.hip}`,
          constId: g.targetConstId,
          nameZh: tgt.labelZh,
          nameEn: tgt.dsoId || tgt.labelZh,
          ra: tgt.ra,
          dec: tgt.dec,
          mag: tgt.mag ?? 4,
        });
        syncIAUHopBar();
      });
    }
    listEl.appendChild(card);
  }
}

/** Unified Learning & Reference Hub tab switcher */
function openLearningHub(tabName = null) {
  if (tabName) state.guides.hubTab = tabName;
  const activeTab = state.guides.hubTab || "guides";
  $("hub-tabs").querySelectorAll("[data-hub]").forEach((b) => {
    b.classList.toggle("active", b.dataset.hub === activeTab);
  });
  ["tonight", "guides", "quiz", "log", "cultures", "calendar", "doubles", "handbook"].forEach((t) => {
    const panel = $(`hub-panel-${t}`);
    if (panel) panel.classList.toggle("active", t === activeTab);
  });
  $("guides-modal").classList.remove("hidden");
  if (activeTab === "tonight") renderTonightStudyTab();
  else if (activeTab === "guides") renderGuidesModal();
  else if (activeTab === "quiz") renderQuizTab();
  else if (activeTab === "log") renderObservingLogTab();
  else if (activeTab === "cultures") renderCultureAtlasTab();
  else if (activeTab === "calendar") renderAstroCalendarTab();
  else if (activeTab === "doubles") renderDoubleStarsTab();
  else if (activeTab === "handbook") renderFieldHandbookTab();
}

/** Render Tonight's Personalized 4-Stage Observing Study Plan */
function renderTonightStudyTab() {
  const plan = buildTonightStudyPlan({
    date: getCurrentSkyDate(),
    lat: state.location.lat,
    lon: state.location.lon,
    bortle: state.bortle,
    catalogs: state.catalogs,
    moonFeatures: state.moonAtlas.features,
    binocConfig: state.binocular,
    satellites: state.satellites.list,
  });

  $("tonight-plan-meta").textContent =
    `按「${state.location.name}」Bortle ${plan.bortle.toFixed(1)}（極限 ${plan.zenithNelm.toFixed(1)} 等）· 月面照明 ${plan.moonPct}% · 規劃時段 ${formatReadableTime(plan.evalDate)}`;

  const listEl = $("tonight-plan-list");
  listEl.innerHTML = "";
  if (!plan.stages.length) {
    listEl.innerHTML = `<p class="status-msg">正在載入星表以生成今晚學習清單…</p>`;
    return;
  }

  for (const st of plan.stages) {
    const head = document.createElement("div");
    head.className = "study-stage-head";
    head.innerHTML = `<strong>${escHtml(st.title)}</strong><span>${escHtml(st.subtitle)}</span>`;
    listEl.appendChild(head);

    for (const item of st.items) {
      const observed = isItemObserved(item.id);
      const card = document.createElement("div");
      card.className = "search-card";
      const titleTxt = item.nameEn && item.nameEn !== item.nameZh && !item.nameZh.includes(item.nameEn)
        ? `${item.nameZh} · ${item.nameEn}`
        : item.nameZh;
      card.innerHTML = `
        <div class="search-card-top">
          <div>
            <div class="search-card-title">${observed ? "✓ " : ""}${escHtml(titleTxt)}</div>
            <div class="search-obs-window muted">${escHtml(item.note)}</div>
          </div>
          ${observed ? `<span class="vis-pill naked">已觀測</span>` : ""}
        </div>
        <div class="search-card-actions">
          ${item.kind === "guide"
            ? `<button type="button" class="chip-btn accent" data-act="guide">🧭 啟動尋星引導</button>`
            : item.kind === "moon_feature" || item.kind === "moon"
              ? `<button type="button" class="chip-btn accent" data-act="moon">🌕 開啟高清月面</button>`
              : `<button type="button" class="chip-btn accent" data-act="lock">🎯 鎖定引導</button>
                 <button type="button" class="chip-btn" data-act="iau">🗺 IAU 尋星圖</button>`}
          ${item.kind !== "guide" ? `<button type="button" class="chip-btn" data-act="obs">${observed ? "✓ 已記日誌" : "○ 標記已看"}</button>` : ""}
        </div>
      `;
      const guideBtn = card.querySelector('[data-act="guide"]');
      if (guideBtn) guideBtn.addEventListener("click", () => startStarHopGuide(item.guideId));
      const moonBtn = card.querySelector('[data-act="moon"]');
      if (moonBtn) {
        moonBtn.addEventListener("click", () => {
          $("guides-modal").classList.add("hidden");
          openMoonModal();
          if (item.feature) {
            state.moonAtlas.selectedFeature = item.feature;
            moonAtlasRenderer.focusFeature(item.feature, state.moonAtlas.orientMode);
            requestAnimationFrame(drawMoonModal);
          }
        });
      }
      const lockBtn = card.querySelector('[data-act="lock"]');
      if (lockBtn) {
        lockBtn.addEventListener("click", () => {
          $("guides-modal").classList.add("hidden");
          lockTarget(item);
        });
      }
      const iauBtn = card.querySelector('[data-act="iau"]');
      if (iauBtn) {
        iauBtn.addEventListener("click", () => {
          $("guides-modal").classList.add("hidden");
          openIAUChart(item);
        });
      }
      const obsBtn = card.querySelector('[data-act="obs"]');
      if (obsBtn) {
        obsBtn.addEventListener("click", () => {
          toggleObservedItem({ id: item.id, name: titleTxt, kind: item.kind }, { locationName: state.location.name, bortle: state.bortle });
          renderTonightStudyTab();
        });
      }
      listEl.appendChild(card);
    }
  }
}

/** Render Interactive Blind-Test Sky Quiz */
async function startNextQuizQuestion() {
  const qState = state.guides.quiz;
  let chineseCulture = [];
  if (qState.mode === "chinese") {
    chineseCulture = (await ensureCultureLoaded("chinese")) || [];
  }
  const lst = lstDeg(getCurrentSkyDate(), state.location.lon);
  qState.question = generateQuizQuestion({
    mode: qState.mode,
    catalogs: state.catalogs,
    chineseCulture,
    lat: state.location.lat,
    lst,
    onlyVisible: true,
  });
  qState.answered = false;
  renderQuizTab();
}

function renderQuizTab() {
  const qState = state.guides.quiz;
  $("quiz-mode-tabs").querySelectorAll("[data-qmode]").forEach((b) => {
    b.classList.toggle("active", b.dataset.qmode === qState.mode);
  });
  $("quiz-score-badge").textContent = `${qState.correctCount}/${qState.totalCount} · 連勝 ${qState.streak}`;

  if (!qState.question) {
    startNextQuizQuestion();
    return;
  }

  const q = qState.question;
  $("quiz-prompt").textContent = q.prompt;
  const fb = $("quiz-feedback");
  if (!qState.answered) {
    fb.classList.add("hidden");
    fb.textContent = "";
  }

  const optsEl = $("quiz-options");
  optsEl.innerHTML = "";
  for (const opt of q.options) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "quiz-opt-btn";
    btn.textContent = opt.label;
    btn.disabled = qState.answered;
    if (qState.answered) {
      if (opt.isCorrect) btn.classList.add("correct");
      else if (qState.pickedId === opt.id) btn.classList.add("wrong");
    }
    btn.addEventListener("click", () => {
      if (qState.answered) return;
      qState.answered = true;
      qState.pickedId = opt.id;
      qState.totalCount++;
      if (opt.isCorrect) {
        qState.correctCount++;
        qState.streak++;
        fb.textContent = `🎉 答啱咗！${q.explain}`;
      } else {
        qState.streak = 0;
        fb.textContent = `❌ 正確答案係「${q.answerLabel}」。${q.explain}`;
      }
      fb.classList.remove("hidden");
      renderQuizTab();
    });
    optsEl.appendChild(btn);
  }

  const qMagSlider = $("slider-quiz-mag");
  if (qMagSlider) qMagSlider.value = String(qState.maxMag);
  const qMagVal = $("quiz-mag-val");
  if (qMagVal) qMagVal.textContent = `≤ ${qState.maxMag.toFixed(1)} 等`;

  requestAnimationFrame(() => {
    quizRenderer.render({
      question: q,
      stars: state.catalogs.stars,
      constellationBounds: state.catalogs.constellationBounds,
      maxMag: qState.maxMag,
      revealed: qState.answered,
      nightVision: state.options.nightVision,
    });
  });
}

/** Render Personal Observing Log & 5 Achievement Checklists */
async function renderObservingLogTab() {
  if (!state.moonAtlas.features.length && !state.moonAtlas.loading) {
    await ensureMoonAssetsLoaded();
  }
  const lists = buildAchievementChecklists({
    stars: state.catalogs.stars,
    dsos: state.catalogs.dsos,
    dsosNgc: state.catalogs.dsosNgc || [],
    moonFeatures: state.moonAtlas.features,
  });

  const tabsEl = $("log-checklist-tabs");
  tabsEl.innerHTML = "";
  for (const l of lists) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `toggle-chip${l.key === state.guides.obsListKey ? " active" : ""}`;
    btn.textContent = `${l.icon} ${l.title} (${l.doneCount}/${l.totalCount})`;
    btn.addEventListener("click", () => {
      state.guides.obsListKey = l.key;
      renderObservingLogTab();
    });
    tabsEl.appendChild(btn);
  }

  const activeList = lists.find((l) => l.key === state.guides.obsListKey) || lists[0];
  $("log-progress-title").textContent = `${activeList.icon} ${activeList.title}`;
  $("log-progress-text").textContent = `${activeList.doneCount} / ${activeList.totalCount} (${activeList.pct}%)`;
  $("log-progress-fill").style.width = `${activeList.pct}%`;

  const listEl = $("log-items-list");
  listEl.innerHTML = "";
  for (const item of activeList.items) {
    const row = document.createElement("div");
    row.className = `obs-item-row${item.observed ? " done" : ""}`;
    row.innerHTML = `
      <button type="button" class="obs-check-btn" data-act="toggle" aria-label="切換已觀測狀態">${item.observed ? "✓" : ""}</button>
      <div class="obs-item-info">
        <strong>${escHtml(item.name)}</strong>
        <span>${escHtml(item.sub)}</span>
      </div>
      <button type="button" class="chip-btn" data-act="goto">${item.kind === "moon_feature" ? "🌕 月面" : "🎯 導航"}</button>
    `;
    row.querySelector('[data-act="toggle"]').addEventListener("click", () => {
      const res = toggleObservedItem(
        { id: item.id, name: item.name, kind: item.kind },
        { locationName: state.location.name, bortle: state.bortle }
      );
      renderObservingLogTab();
      showToast(res.observed ? `已記錄觀測：${item.name}` : `已取消觀測標記：${item.name}`, 1800);
    });
    row.querySelector('[data-act="goto"]').addEventListener("click", () => {
      $("guides-modal").classList.add("hidden");
      if (item.kind === "moon_feature") {
        openMoonModal();
        if (item.feature) {
          state.moonAtlas.selectedFeature = item.feature;
          moonAtlasRenderer.focusFeature(item.feature, state.moonAtlas.orientMode);
          requestAnimationFrame(drawMoonModal);
        }
      } else {
        lockTarget({
          id: item.id,
          kind: item.kind,
          hip: item.hip,
          dso: item.dso,
          constId: item.constId,
          nameZh: item.name,
          nameEn: item.shortId || item.name,
          ra: item.ra,
          dec: item.dec,
          mag: item.mag,
        });
      }
    });
    listEl.appendChild(row);
  }
}

/** Render Stargazing Field Handbook (6 Offline Cards + Hand Ruler Toggle) */
function renderFieldHandbookTab() {
  const rulerBtn = $("btn-handbook-toggle-ruler");
  if (rulerBtn) {
    rulerBtn.textContent = state.options.showHandRuler ? "✓ 已開啟手掌量角尺（點擊關閉）" : "✋ 開啟星圖手掌量角尺";
    rulerBtn.classList.toggle("active", state.options.showHandRuler);
  }
  const listEl = $("handbook-list");
  listEl.innerHTML = "";
  for (const c of FIELD_HANDBOOK_CARDS) {
    const card = document.createElement("div");
    card.className = "handbook-card";
    card.innerHTML = `
      <h3>${c.icon} ${escHtml(c.title)}</h3>
      <p>${escHtml(c.summary)}</p>
      <ul>${c.bullets.map((b) => `<li>${escHtml(b)}</li>`).join("")}</ul>
      <div class="handbook-tip">💡 ${escHtml(c.tip)}</div>
    `;
    listEl.appendChild(card);
  }
}

/** Render 13-Culture Sky Atlas Encyclopedia Browser (Asterisms & 5,330 Native Star Names) */
async function renderCultureAtlasTab() {
  const manifest = state.cultures.manifest || [];
  const sel = $("select-atlas-culture");
  if (manifest.length && sel.options.length !== manifest.length) {
    sel.innerHTML = manifest.map((m) => `<option value="${m.id}">${escHtml(m.zh)} (${m.count})</option>`).join("");
  }
  if (manifest.some((m) => m.id === state.guides.atlasCultureId)) {
    sel.value = state.guides.atlasCultureId;
  } else if (manifest.length) {
    state.guides.atlasCultureId = manifest[0].id;
    sel.value = manifest[0].id;
  }

  const cid = state.guides.atlasCultureId;
  const meta = getCultureMeta(cid);
  $("atlas-culture-desc").textContent = meta ? `${meta.zh}（${meta.en}）· ${meta.desc}` : "";

  const listEl = $("culture-atlas-list");
  listEl.innerHTML = `<p class="status-msg">正在載入星圖資料…</p>`;

  const date = getCurrentSkyDate();
  const lst = lstDeg(date, state.location.lon);
  const q = $("input-atlas-filter").value.trim().toLowerCase();

  if (state.guides.atlasKind === "stars") {
    const rawStars = (state.cultures.starNames && state.cultures.starNames[cid]) || [];
    const hipMap = state.searchIndex ? state.searchIndex.hipMap : new Map();
    if (!rawStars.length) {
      listEl.innerHTML = `<p class="status-msg">此文化於 Stellarium 未另設獨立母語星名表，請切換上方「星官／星座」查閱全部星官。</p>`;
      return;
    }
    const items = [];
    for (const [hip, nativeName, enName] of rawStars) {
      const s = hipMap.get(hip);
      if (!s) continue;
      if (q && !`${nativeName} ${enName || ""} hip${hip}`.toLowerCase().includes(q)) continue;
      const hor = raDecToAltAz(s.ra, s.dec, state.location.lat, lst, true);
      items.push({ hip, zh: nativeName, en: enName || s.nameObj?.en || `HIP ${hip}`, ra: s.ra, dec: s.dec, mag: s.mag, az: hor.az, alt: hor.alt, constId: s.nameObj?.c || "" });
    }
    items.sort((a, b) => (b.alt > 5 ? 1 : 0) - (a.alt > 5 ? 1 : 0) || a.mag - b.mag);
    listEl.innerHTML = "";
    if (!items.length) {
      listEl.innerHTML = `<p class="status-msg">搵唔到「${escHtml(q)}」相關傳統星名。</p>`;
      return;
    }
    for (const it of items.slice(0, 60)) {
      const card = document.createElement("div");
      card.className = "search-card";
      const up = it.alt > 5;
      const hostCon = state.constellationById.get(it.constId);
      const hostTxt = hostCon ? ` · 西方 ${hostCon.zh}` : "";
      card.innerHTML = `
        <div class="search-card-top">
          <div>
            <div class="search-card-title">${escHtml(it.zh)} · ${escHtml(it.en)}</div>
            <div class="search-card-sub">${it.mag.toFixed(2)} 等 · HIP ${it.hip}${hostTxt} · ${formatCompass(it.az)} ${it.alt >= 0 ? "+" : ""}${Math.round(it.alt)}°</div>
          </div>
          <span class="vis-pill ${up ? "naked" : "below"}">${up ? `仰角 +${Math.round(it.alt)}°` : "地平線下"}</span>
        </div>
        <div class="search-card-actions">
          <button type="button" class="chip-btn accent" data-act="lock">🎯 鎖定引導</button>
          <button type="button" class="chip-btn" data-act="iau">🗺 IAU 對比圖</button>
        </div>
      `;
      const targetObj = { id: `star-${it.hip}`, kind: "star", hip: it.hip, constId: it.constId, nameZh: it.zh, nameEn: it.en, ra: it.ra, dec: it.dec, mag: it.mag };
      card.querySelector('[data-act="lock"]').addEventListener("click", () => {
        $("guides-modal").classList.add("hidden");
        lockTarget(targetObj);
      });
      card.querySelector('[data-act="iau"]').addEventListener("click", () => {
        $("guides-modal").classList.add("hidden");
        if (cid !== "western") state.iau.compareCultureId = cid;
        openIAUChart(targetObj);
      });
      listEl.appendChild(card);
    }
    return;
  }

  // Asterisms / Constellations list
  const data = await ensureCultureLoaded(cid);
  if (!Array.isArray(data) || !data.length) {
    listEl.innerHTML = `<p class="status-msg">未能載入此文化星官資料。</p>`;
    return;
  }

  const enriched = [];
  for (const c of data) {
    if (q && !`${c.zh || ""} ${c.en || ""} ${c.id || ""}`.toLowerCase().includes(q)) continue;
    const hor = raDecToAltAz(c.ra, c.dec, state.location.lat, lst, true);
    const hostId = cid === "western" ? c.id : findHostConstellation(c.ra, c.dec, state.catalogs.constellationBounds, "");
    enriched.push({ ...c, az: hor.az, alt: hor.alt, hostId });
  }
  enriched.sort((a, b) => (b.alt > 8 ? 1 : 0) - (a.alt > 8 ? 1 : 0) || b.alt - a.alt);

  listEl.innerHTML = "";
  if (!enriched.length) {
    listEl.innerHTML = `<p class="status-msg">搵唔到「${escHtml(q)}」相關星官或星座。</p>`;
    return;
  }

  for (const c of enriched.slice(0, 80)) {
    const up = c.alt > 5;
    const hostCon = state.constellationById.get(c.hostId);
    const hostTxt = cid !== "western" && hostCon ? ` · 對應現代 ${hostCon.zh} (${hostCon.id})` : "";
    const title = c.zh && c.en && c.zh !== c.en ? `${c.zh} · ${c.en}` : (c.zh || c.en);
    const card = document.createElement("div");
    card.className = "search-card";
    card.innerHTML = `
      <div class="search-card-top">
        <div>
          <div class="search-card-title">${escHtml(title)}</div>
          <div class="search-card-sub">方位 ${formatCompass(c.az)} · 仰角 ${c.alt >= 0 ? "+" : ""}${Math.round(c.alt)}°${hostTxt}</div>
        </div>
        <span class="vis-pill ${up ? "naked" : "below"}">${up ? `✨ 在空 +${Math.round(c.alt)}°` : "地平線下"}</span>
      </div>
      <div class="search-card-actions">
        <button type="button" class="chip-btn accent" data-act="lock">🎯 鎖定引導</button>
        <button type="button" class="chip-btn" data-act="iau">🗺 IAU 對比圖</button>
      </div>
    `;
    const targetObj = { id: `c_${cid}_${c.id}`, kind: "constellation", constId: c.hostId || c.id, nameZh: c.zh || c.en, nameEn: c.en || c.zh, ra: c.ra, dec: c.dec, mag: null };
    card.querySelector('[data-act="lock"]').addEventListener("click", () => {
      $("guides-modal").classList.add("hidden");
      lockTarget(targetObj);
    });
    card.querySelector('[data-act="iau"]').addEventListener("click", () => {
      $("guides-modal").classList.add("hidden");
      if (cid !== "western") state.iau.compareCultureId = cid;
      openIAUChart(targetObj);
    });
    listEl.appendChild(card);
  }
}

/** Calendar event time-jump floating bar & meteor radiant quick dismiss helpers */
function setActiveCalendarEvent(ev) {
  state.activeCalendarEvent = ev;
  const bar = $("calendar-event-bar");
  if (!ev) {
    bar.classList.add("hidden");
    return;
  }
  const dt = new Date(ev.jumpMs || ev.date.getTime());
  $("calev-title").textContent = `${ev.icon || "📆"} ${ev.titleZh}`;
  $("calev-sub").textContent = `已跳至 ${formatReadableTime(dt)} · 按「返回現在」即可恢復即時星空`;
  const hideBtn = $("btn-calev-hide-meteor");
  if (hideBtn) {
    hideBtn.classList.toggle("hidden", !(ev.cat === "meteor" && state.options.showMeteorRadiants));
  }
  bar.classList.remove("hidden");
}

function clearActiveCalendarEvent() {
  state.activeCalendarEvent = null;
  $("calendar-event-bar").classList.add("hidden");
}

function hideMeteorRadiantsLayer() {
  state.options.showMeteorRadiants = false;
  const opt = $("opt-meteor-radiants");
  if (opt) opt.checked = false;
  const hideBtn = $("btn-calev-hide-meteor");
  if (hideBtn) hideBtn.classList.add("hidden");
  if (state.selectedObject && (state.selectedObject.isMeteorRadiant || (state.selectedObject.id && state.selectedObject.id.startsWith("meteor-")))) {
    state.selectedObject = null;
    renderDetailSheet(null);
  }
  showToast("已隱藏流星雨輻射點標記（可隨時於「☰ 圖層」重新開啟）", 2600);
}

/** Render Full-Year Astronomical Events Calendar */
function renderAstroCalendarTab() {
  const year = state.guides.calYear;
  const cat = state.guides.calCat;
  const key = `${year}_${state.location.lat.toFixed(1)}_${state.location.lon.toFixed(1)}`;
  let events = state.guides.calCache.get(key);
  if (!events) {
    events = computeAnnualAstroCalendar(year, state.location.lat, state.location.lon);
    state.guides.calCache.set(key, events);
  }

  const filtered = cat === "all"
    ? events.filter((e) => (e.cat !== "mconj_planet" && e.cat !== "mconj_star") || e.featuredInAll)
    : events.filter((e) => e.cat === cat);
  const nowMs = Date.now();
  const listEl = $("astro-calendar-list");
  listEl.innerHTML = "";

  if (!filtered.length) {
    listEl.innerHTML = `<p class="status-msg">${year} 年此類別暫無天象紀錄。</p>`;
    return;
  }

  if (cat === "all") {
    const pCnt = events.filter((e) => e.cat === "mconj_planet").length;
    const sCnt = events.filter((e) => e.cat === "mconj_star").length;
    const hint = document.createElement("p");
    hint.className = "status-msg";
    hint.style.margin = "0 0 6px";
    hint.textContent = `全部天象收錄重大天象與精選超近合月（≤2.5°）；切換上方分類可睇齊全年 ${pCnt} 場五大行星合月與 ${sCnt} 場七姊妹／亮星合月。`;
    listEl.appendChild(hint);
  }

  let firstUpcomingEl = null;
  for (const ev of filtered) {
    const isUpcoming = ev.date.getTime() >= nowMs - 86400000;
    const card = document.createElement("div");
    card.className = `cal-event-card${isUpcoming ? " upcoming" : ""}`;
    if (isUpcoming && !firstUpcomingEl) firstUpcomingEl = card;
    const mStr = `${ev.date.getMonth() + 1}月`;
    const dStr = String(ev.date.getDate()).padStart(2, "0");

    card.innerHTML = `
      <div class="cal-date-box">
        <span class="cm">${mStr}</span>
        <span class="cd">${dStr}</span>
      </div>
      <div class="cal-event-body">
        <div class="search-card-top" style="margin-bottom:0;">
          <div class="search-card-title">${ev.icon} ${escHtml(ev.titleZh)}</div>
          <span class="vis-pill ${isUpcoming ? "naked" : "below"}">${escHtml(ev.badge)}</span>
        </div>
        <div class="search-obs-window muted">${escHtml(ev.desc)}</div>
        <div class="search-card-actions" style="margin-top:3px;">
          <button type="button" class="chip-btn accent" data-act="jump">⏭ 跳至並聚焦天象</button>
          ${ev.focusTarget ? `<button type="button" class="chip-btn" data-act="iau">🗺 IAU圖</button>` : ""}
          ${ev.cat === "meteor" && ev.focusTarget ? `<button type="button" class="chip-btn" data-act="lock-radiant">🎯 鎖定輻射點</button>` : ""}
        </div>
      </div>
    `;
    card.querySelector('[data-act="jump"]').addEventListener("click", () => {
      $("guides-modal").classList.add("hidden");
      if (ev.cat === "meteor" && !state.options.showMeteorRadiants) {
        state.options.showMeteorRadiants = true;
        const opt = $("opt-meteor-radiants");
        if (opt) opt.checked = true;
      }
      // Clear previous star center-tracking & pause gyro so camera focuses cleanly on the chosen event!
      state.centerTrackLocked = false;
      if (orientationCtrl.active) orientationCtrl.stop();
      jumpSkyToMs(ev.jumpMs, `已跳至 ${ev.titleZh}`);
      setActiveCalendarEvent(ev);

      if (ev.focusTarget) {
        lockTarget(ev.focusTarget);
        const dt = getCurrentSkyDate();
        ensureEphemeris(dt);
        const lstNow = lstDeg(dt, state.location.lon);
        const res = resolveTargetLive(ev.focusTarget, lstNow);
        if (res) {
          if (state.view.mode === "live") {
            state.view.liveAz = res.az;
            state.view.liveAlt = clamp(res.alt, -85, 89.5);
            state.view.liveRoll = 0;
            $("live-sensor-badge").textContent = "已對準天象位置（可拖曳環視）";
          } else {
            // In 2D planisphere, reset zoom/pan so the full sky & pulsing target ring are immediately visible
            state.view.zoom = 1.0;
            state.view.panX = 0;
            state.view.panY = 0;
            state.view.rotationDeg = 0;
          }
          const altNote = res.alt >= 2
            ? `方位 ${formatCompass(res.az)} · 仰角 +${Math.round(res.alt)}°`
            : `目前處於地平線下 (${Math.round(res.alt)}°) · 可拖動時間軸睇升起`;
          showToast(`已跳至並聚焦「${ev.titleZh}」· ${altNote}`, 3600);
        }
      }
    });
    const iauBtn = card.querySelector('[data-act="iau"]');
    if (iauBtn && ev.focusTarget) {
      iauBtn.addEventListener("click", () => {
        $("guides-modal").classList.add("hidden");
        state.centerTrackLocked = false;
        if (orientationCtrl.active) orientationCtrl.stop();
        jumpSkyToMs(ev.jumpMs, `已同步時刻至 ${ev.titleZh}`);
        setActiveCalendarEvent(ev);
        const isSolarEv = ev.cat === "mconj_planet" || ev.cat === "mconj_star" || ev.cat === "planet" || ev.cat === "moon" || ev.cat === "eclipse" || ev.cat === "season";
        const isMeteorEv = ev.cat === "meteor";
        openIAUChart(ev.focusTarget, { forceDynSolar: isSolarEv, forceDynMeteors: isMeteorEv });
      });
    }
    const lockRadBtn = card.querySelector('[data-act="lock-radiant"]');
    if (lockRadBtn && ev.focusTarget) {
      lockRadBtn.addEventListener("click", () => {
        $("guides-modal").classList.add("hidden");
        if (!state.options.showMeteorRadiants) {
          state.options.showMeteorRadiants = true;
          const opt = $("opt-meteor-radiants");
          if (opt) opt.checked = true;
        }
        lockTarget(ev.focusTarget);
      });
    }
    listEl.appendChild(card);
  }
  if (firstUpcomingEl) {
    setTimeout(() => firstUpcomingEl.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }
}

/** Render 16 City-Friendly Colorful Double Stars */
function renderDoubleStarsTab() {
  const listEl = $("doubles-list");
  listEl.innerHTML = "";
  const date = getCurrentSkyDate();
  const lst = lstDeg(date, state.location.lon);
  const doubles = resolveCityDoubleStars({ stars: state.catalogs.stars, lat: state.location.lat, lst });

  for (const d of doubles) {
    const card = document.createElement("div");
    card.className = "search-card";
    const dots = `<span class="double-color-dots"><i style="background:${d.colors[0]}"></i><i style="background:${d.colors[1]}"></i></span>`;
    card.innerHTML = `
      <div class="search-card-top">
        <div>
          <div class="search-card-title">${dots}${escHtml(d.zh)} · ${escHtml(d.en)}</div>
          <div class="search-card-sub">星等 ${d.mags} · 角距 ${d.sepArcsec}" · ${escHtml(d.colorDesc)} · ${escHtml(d.gear)}</div>
          <div class="search-obs-window muted">${escHtml(d.tip)}</div>
        </div>
        <span class="vis-pill ${d.visibleNow ? "naked" : "below"}">${d.visibleNow ? `仰角 +${Math.round(d.alt)}°` : "偏低／地平下"}</span>
      </div>
      <div class="search-card-actions">
        <button type="button" class="chip-btn accent" data-act="lock">🎯 鎖定引導</button>
        <button type="button" class="chip-btn" data-act="iau">🗺 IAU 尋星圖</button>
      </div>
    `;
    const targetObj = { id: `star-${d.hip}`, kind: "star", hip: d.hip, constId: d.constId, nameZh: d.zh, nameEn: d.en, ra: d.ra, dec: d.dec, mag: d.mag };
    card.querySelector('[data-act="lock"]').addEventListener("click", () => {
      $("guides-modal").classList.add("hidden");
      lockTarget(targetObj);
    });
    card.querySelector('[data-act="iau"]').addEventListener("click", () => {
      $("guides-modal").classList.add("hidden");
      openIAUChart(targetObj);
    });
    listEl.appendChild(card);
  }
}

function setIAUFullscreen(flag, { silent = false } = {}) {
  clearAllStalePointers();
  state.iau.fullscreen = Boolean(flag);
  // Entering fullscreen hides ALL tools & buttons immediately; double-tap chart brings them back!
  state.iau.chromeHidden = state.iau.fullscreen;
  const modal = $("iau-modal");
  modal.classList.toggle("iau-fullscreen", state.iau.fullscreen);
  modal.classList.toggle("iau-chrome-hidden", state.iau.fullscreen && state.iau.chromeHidden);
  $("btn-iau-fullscreen").textContent = state.iau.fullscreen ? "⤢ 退出全屏" : "⛶ 全屏";
  $("btn-iau-fullscreen").classList.toggle("accent", state.iau.fullscreen);
  if (state.iau.fullscreen && !silent) {
    showToast("已全屏隱藏全部工具 · 雙擊畫面可顯示／隱藏工具", 2400);
  }
  recoverIOSViewportAfterModal();
}

/** Unified IAU Finder Chart modal close helper — guarantees fullscreen, iOS touch & temp sat pass jump never leak */
function closeIAUModal({ keepSatJump = false } = {}) {
  state.iau.fullscreen = false;
  state.iau.chromeHidden = false;
  state.iau.open = false;
  state.iau.inspectedObj = null;
  if (!keepSatJump) {
    restoreSatAutoJumpIfNeeded();
  } else {
    state.iau.satAutoJumpRestore = null;
  }
  $("iau-inspect-card").classList.add("hidden");
  $("iau-canvas-wrap").classList.remove("hop-planning");
  const modal = $("iau-modal");
  modal.classList.remove("iau-fullscreen", "iau-chrome-hidden");
  modal.classList.add("hidden");
  $("btn-iau-fullscreen").textContent = "⛶ 全屏";
  $("btn-iau-fullscreen").classList.remove("accent");
  recoverIOSViewportAfterModal();
}

/** Moon Phase Observatory & Bilingual Lunar Atlas helpers */
async function ensureMoonAssetsLoaded() {
  if (!state.moonAtlas.textureImg) {
    const img = new Image();
    img.onload = () => {
      if (state.moonAtlas.open) drawMoonModal();
    };
    img.src = "./assets/moon_lro_nearside.jpg";
    state.moonAtlas.textureImg = img;
  }
  if (state.moonAtlas.features.length || state.moonAtlas.loading) return;
  state.moonAtlas.loading = true;
  try {
    const data = await fetch("./data/moon_features.json").then((r) => r.json());
    if (Array.isArray(data)) state.moonAtlas.features = data;
  } catch (err) {
    console.warn("Moon features load failed:", err);
  } finally {
    state.moonAtlas.loading = false;
    if (state.moonAtlas.open) drawMoonModal();
  }
}

function getMoonModalDate() {
  return new Date(state.moonAtlas.baseMs + state.moonAtlas.offsetDays * 86400000);
}

function openMoonModal() {
  clearAllStalePointers();
  ensureMoonAssetsLoaded();
  const curDate = getCurrentSkyDate();
  state.moonAtlas.open = true;
  state.moonAtlas.baseMs = curDate.getTime();
  state.moonAtlas.offsetDays = 0;
  state.moonAtlas.playing = false;
  state.moonAtlas.calYear = curDate.getFullYear();
  state.moonAtlas.calMonth0 = curDate.getMonth();
  $("slider-moon-days").value = "0";
  $("btn-moon-play").textContent = "▶ 播放月相";
  $("input-moon-search").value = "";
  $("moon-search-dropdown").classList.add("hidden");
  $("moon-modal").classList.remove("hidden");
  renderMoonCalendar();
  requestAnimationFrame(drawMoonModal);
}

function closeMoonModal() {
  state.moonAtlas.open = false;
  state.moonAtlas.playing = false;
  $("moon-modal").classList.add("hidden");
  recoverIOSViewportAfterModal();
}

function renderMoonFeatureCard(feature, phys) {
  const card = $("moon-feature-card");
  if (!feature) {
    card.classList.add("hidden");
    return;
  }
  const light = evaluateLunarFeatureLighting(feature, phys);
  const tier = MOON_VIS_TIERS[feature.visTier] || MOON_VIS_TIERS[4];
  $("moon-fc-title").textContent = formatLunarFeatureName(feature, state.options.labelLang);
  const tierEl = $("moon-fc-tier");
  tierEl.textContent = `${tier.icon} ${tier.shortZh}`;
  tierEl.style.borderColor = state.options.nightVision ? "var(--accent-border)" : tier.color;

  const latStr = `${Math.abs(feature.lat).toFixed(1)}°${feature.lat >= 0 ? "N" : "S"}`;
  const lonStr = `${Math.abs(feature.lon).toFixed(1)}°${feature.lon >= 0 ? "E" : "W"}`;
  const diamStr = feature.diamKm > 0 ? `直徑 ${feature.diamKm.toFixed(0)} km · ` : "";
  $("moon-fc-meta").textContent = `${feature.typeZh} · ${diamStr}月面 ${latStr}, ${lonStr} · ${tier.fullZh}`;
  $("moon-fc-light").textContent = light.lightLabel;
  $("moon-fc-desc").textContent = feature.desc || "";
  const moonObsBtn = $("btn-moon-observe");
  if (moonObsBtn) {
    const done = isItemObserved(`moon-${feature.en}`);
    moonObsBtn.textContent = done ? "✓ 已觀測此月面地標" : "○ 標記已觀測";
    moonObsBtn.classList.toggle("accent", done);
  }
  card.classList.remove("hidden");
}

function drawMoonModal() {
  if (!state.moonAtlas.open) return;
  const dt = getMoonModalDate();
  const phys = computeMoonPhysical(dt, state.location.lat, state.location.lon);
  const pct = Math.round(phys.illumination * 100);
  const sizeTag = phys.isSupermoon ? " · 超級月亮" : phys.isMicromoon ? " · 微滿月" : "";

  $("moon-phase-badge").textContent = `${phys.emoji} ${phys.phaseZh} · 照明 ${pct}% · 月齡 ${phys.ageDays.toFixed(1)} 天`;
  $("moon-title").textContent = `${phys.emoji} 月相與高清月面地圖`;
  $("moon-meta-sub").textContent =
    `距地 ${phys.distKm.toLocaleString()} km · 視直徑 ${phys.apparentDiamArcmin.toFixed(1)}' · 晨昏線 ${Math.round(phys.colongitudeDeg)}°${sizeTag}`;
  $("moon-time-label").textContent = formatReadableTime(dt);
  $("btn-moon-zoom-reset").textContent = `${moonAtlasRenderer.zoom.toFixed(1)}×`;

  const orientNames = { upright: "正像（雙筒）", mirror: "鏡像（折射）", inverted: "倒像（牛頓）" };
  $("btn-moon-orient").textContent = orientNames[state.moonAtlas.orientMode] || "正像";

  moonAtlasRenderer.render({
    phys,
    features: state.moonAtlas.features,
    textureImg: state.moonAtlas.textureImg,
    orientMode: state.moonAtlas.orientMode,
    categoryFilter: state.moonAtlas.categoryFilter,
    tierFilter: state.moonAtlas.tierFilter,
    labelLang: state.options.labelLang,
    showLabels: true,
    selectedId: state.moonAtlas.selectedFeature ? state.moonAtlas.selectedFeature.id : null,
    nightVision: state.options.nightVision,
  });

  if (state.moonAtlas.selectedFeature) {
    renderMoonFeatureCard(state.moonAtlas.selectedFeature, phys);
  }
}

function renderMoonCalendar() {
  const cal = computeMonthMoonCalendar(state.moonAtlas.calYear, state.moonAtlas.calMonth0, state.location.lat, state.location.lon);
  $("moon-cal-month-label").textContent = `${cal.year} 年 ${cal.month0 + 1} 月`;

  const priEl = $("moon-primary-phases");
  priEl.innerHTML = "";
  for (const ev of cal.primaryEvents) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip-btn accent";
    const hh = String(ev.date.getHours()).padStart(2, "0");
    const mm = String(ev.date.getMinutes()).padStart(2, "0");
    btn.textContent = `${ev.emoji} ${ev.zh.replace(/（.*）/, "")} ${ev.day}日 ${hh}:${mm}`;
    btn.addEventListener("click", () => {
      state.moonAtlas.playing = false;
      $("btn-moon-play").textContent = "▶ 播放月相";
      state.moonAtlas.baseMs = ev.date.getTime();
      state.moonAtlas.offsetDays = 0;
      $("slider-moon-days").value = "0";
      drawMoonModal();
      renderMoonCalendar();
    });
    priEl.appendChild(btn);
  }

  const curDt = getMoonModalDate();
  const isSameMonth = curDt.getFullYear() === cal.year && curDt.getMonth() === cal.month0;
  const activeDay = isSameMonth ? curDt.getDate() : -1;

  const grid = $("moon-calendar-grid");
  grid.innerHTML = "";
  for (let b = 0; b < cal.firstWeekday; b++) {
    const spacer = document.createElement("div");
    grid.appendChild(spacer);
  }
  for (const d of cal.days) {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = `moon-cal-cell${d.day === activeDay ? " active" : ""}${d.primaryKey ? " primary" : ""}`;
    cell.innerHTML = `<span class="mc-day">${d.day}</span><span class="mc-ico">${d.emoji}</span><span class="mc-pct">${d.illuminationPct}%</span>`;
    cell.addEventListener("click", () => {
      state.moonAtlas.playing = false;
      $("btn-moon-play").textContent = "▶ 播放月相";
      state.moonAtlas.baseMs = d.date.getTime();
      state.moonAtlas.offsetDays = 0;
      $("slider-moon-days").value = "0";
      drawMoonModal();
      renderMoonCalendar();
    });
    grid.appendChild(cell);
  }
}

function renderMoonFeatureSearch() {
  const q = $("input-moon-search").value.trim().toLowerCase();
  const dd = $("moon-search-dropdown");
  if (!q || !state.moonAtlas.features.length) {
    dd.classList.add("hidden");
    dd.innerHTML = "";
    return;
  }

  const hits = state.moonAtlas.features
    .filter((f) => `${f.zh || ""} ${f.en} ${f.typeZh}`.toLowerCase().includes(q))
    .slice(0, 14);

  if (!hits.length) {
    dd.innerHTML = `<div class="moon-search-hit" style="color:var(--text-secondary)">搵唔到相關月面地標</div>`;
    dd.classList.remove("hidden");
    return;
  }

  dd.innerHTML = "";
  for (const f of hits) {
    const tier = MOON_VIS_TIERS[f.visTier] || MOON_VIS_TIERS[4];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "moon-search-hit";
    const diamTxt = f.diamKm > 0 ? `${Math.round(f.diamKm)}km` : "登陸點";
    btn.innerHTML = `
      <span>${escHtml(formatLunarFeatureName(f, state.options.labelLang))}</span>
      <span class="muted-tag">${tier.icon} ${tier.shortZh} · ${diamTxt}</span>
    `;
    btn.addEventListener("click", () => {
      state.moonAtlas.selectedFeature = f;
      moonAtlasRenderer.focusFeature(f, state.moonAtlas.orientMode);
      dd.classList.add("hidden");
      $("input-moon-search").blur();
      drawMoonModal();
    });
    dd.appendChild(btn);
  }
  dd.classList.remove("hidden");
}

function setupMoonInteractions() {
  const mc = $("moon-canvas");
  const pointers = new Map();
  let lastX = 0, lastY = 0, downX = 0, downY = 0;
  let moved = false;
  let pinchStartDist = 0, pinchStartZoom = 1.0;

  mc.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") {
      try { mc.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      moved = false;
      downX = lastX = e.clientX;
      downY = lastY = e.clientY;
    } else if (pointers.size === 2) {
      moved = true;
      const pts = [...pointers.values()];
      pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartZoom = moonAtlasRenderer.zoom;
    }
  });

  mc.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinchStartDist > 12) {
      moved = true;
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      moonAtlasRenderer.zoom = clamp(pinchStartZoom * (dist / pinchStartDist), 1.0, 5.0);
      drawMoonModal();
      return;
    }
    if (pointers.size === 1) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 7) moved = true;
      lastX = e.clientX;
      lastY = e.clientY;
      if (!moved) return;
      moonAtlasRenderer.panX += dx;
      moonAtlasRenderer.panY += dy;
      drawMoonModal();
    }
  });

  const resetMoonPointers = () => {
    pointers.clear();
    moved = false;
    pinchStartDist = 0;
  };
  pointerResetHooks.push(resetMoonPointers);

  const endMoonPtr = (e) => {
    const wasSingle = pointers.size === 1;
    pointers.delete(e.pointerId);
    try {
      if (mc.hasPointerCapture && mc.hasPointerCapture(e.pointerId)) {
        mc.releasePointerCapture(e.pointerId);
      }
    } catch { /* ignore */ }
    if (wasSingle && !moved && e.type === "pointerup") {
      const rect = mc.getBoundingClientRect();
      const hit = moonAtlasRenderer.pickFeature(e.clientX - rect.left, e.clientY - rect.top, 26);
      state.moonAtlas.selectedFeature = hit ? hit.feature : null;
      if (!hit) $("moon-feature-card").classList.add("hidden");
      drawMoonModal();
    }
  };
  mc.addEventListener("pointerup", endMoonPtr);
  mc.addEventListener("pointercancel", endMoonPtr);
  window.addEventListener("pointerup", (e) => {
    if (pointers.has(e.pointerId)) {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) pinchStartDist = 0;
    }
  });
  mc.addEventListener("wheel", (e) => {
    e.preventDefault();
    const f = e.deltaY < 0 ? 1.16 : 0.86;
    moonAtlasRenderer.zoom = clamp(moonAtlasRenderer.zoom * f, 1.0, 5.0);
    drawMoonModal();
  }, { passive: false });
}

/** Jupiter Galilean Moons Observatory helpers */
function openJupiterModal() {
  clearAllStalePointers();
  state.jupiter.open = true;
  state.jupiter.baseMs = getCurrentSkyDate().getTime();
  state.jupiter.offsetHours = 0;
  state.jupiter.playing = false;
  $("slider-jup-hours").value = "0";
  $("btn-jup-play").textContent = "▶ 播放運行";
  $("btn-jup-invert").textContent = state.jupiter.inverted ? "倒像（望遠鏡）" : "正像";
  $("jupiter-modal").classList.remove("hidden");
  requestAnimationFrame(drawJupiterModal);
}

function drawJupiterModal() {
  if (!state.jupiter.open) return;
  const dt = new Date(state.jupiter.baseMs + state.jupiter.offsetHours * 3600000);
  const res = jupiterRenderer.render({
    date: dt,
    inverted: state.jupiter.inverted,
    nightVision: state.options.nightVision,
  });
  $("jup-time-label").textContent = formatReadableTime(dt);
  const sign = state.jupiter.offsetHours >= 0 ? "+" : "−";
  $("jup-offset-label").textContent = `${sign}${Math.abs(state.jupiter.offsetHours).toFixed(1)} 小時`;
  if (res && res.moons) {
    $("jup-moons-status").innerHTML = res.moons
      .map(
        (m) => `
          <div class="jup-moon-card">
            <strong style="color:${state.options.nightVision ? "var(--accent)" : m.color}">
              <span>${m.num} ${m.zh} (${m.en})</span>
              <span>${m.x >= 0 ? `W ${Math.abs(m.x).toFixed(1)}` : `E ${Math.abs(m.x).toFixed(1)}`} Rⱼ</span>
            </strong>
            <span>${escHtml(m.statusZh)}</span>
          </div>
        `
      )
      .join("");
  }
}

/** Load CelesTrak GP JSON satellite catalog (stations + visual) with offline cache */
async function refreshSatellites(forceRefresh = false) {
  if (state.satellites.loading) return;
  const cached = loadCachedSatellites();
  if (cached && cached.sats.length && !state.satellites.list.length) {
    state.satellites.list = cached.sats;
    state.satellites.fetchedAt = cached.fetchedAt;
  }
  state.satellites.loading = true;
  try {
    const res = await fetchTrackedSatellites({ forceRefresh });
    state.satellites.list = res.sats;
    state.satellites.fetchedAt = res.fetchedAt;
    state.satellites.arcCache.clear();
  } catch (err) {
    console.warn("Satellite fetch failed:", err);
  } finally {
    state.satellites.loading = false;
    if (!$("search-modal").classList.contains("hidden") && state.searchCategory === "satellites") {
      renderSearchResults();
    }
  }
}

function updateStarlinkStatusHint() {
  const el = $("starlink-status-hint");
  if (!el) return;
  if (state.starlink.loading) {
    el.textContent = "載入中 (~670KB)…";
  } else if (state.starlink.all.length > 0) {
    const trainTxt = state.starlink.trainBatches.length ? ` · 列車 ${state.starlink.trainBatches.length} 批` : "";
    el.textContent = `已載入 ${state.starlink.all.length.toLocaleString()} 顆${trainTxt} · 在空 ${state.starlink.lastVisibleCount}`;
  } else {
    el.textContent = "未載入（開啟後按需下載）";
  }
}

/** On-demand loader for CelesTrak Starlink GP JSON (~670KB gzipped, 6h Cache API persistence) */
async function refreshStarlink(forceRefresh = false) {
  if (state.starlink.loading) return;
  if (!state.starlink.all.length) {
    const cached = await loadCachedStarlink();
    if (cached && cached.sats.length) {
      state.starlink.all = cached.sats;
      state.starlink.fetchedAt = cached.fetchedAt;
      state.starlink.trainCount = cached.trainCount || 0;
      state.starlink.trainBatches = cached.trainBatches || [];
      state.starlink.windowKey = "";
      state.satellites.liveKey = "";
      updateStarlinkStatusHint();
    }
  }
  state.starlink.loading = true;
  updateStarlinkStatusHint();
  try {
    const res = await fetchStarlinkSatellites({ forceRefresh });
    state.starlink.all = res.sats;
    state.starlink.fetchedAt = res.fetchedAt;
    state.starlink.trainCount = res.trainCount || 0;
    state.starlink.trainBatches = res.trainBatches || [];
    state.starlink.windowKey = "";
    state.satellites.liveKey = "";
    if (res.rateLimited) {
      showToast("CelesTrak 短暫限流，已沿用本地快取 Starlink 軌道");
    } else if (!res.fromCache) {
      showToast(`已載入 ${res.sats.length.toLocaleString()} 顆 Starlink（偵測到 ${res.trainBatches.length} 批星鏈火車）`);
    }
  } catch (err) {
    console.warn("Starlink fetch failed:", err);
    showToast("未能下載 Starlink 軌道（離線或 CelesTrak 短暫限流），請稍後重試", 3200);
  } finally {
    state.starlink.loading = false;
    updateStarlinkStatusHint();
    if (!$("search-modal").classList.contains("hidden") && state.searchCategory === "satellites") {
      renderSearchResults();
    }
  }
}

/** Preload all user-enabled non-western cultures so search covers them immediately */
function preloadEnabledCultures() {
  for (const cid of state.cultures.enabledIds) {
    if (cid !== "western") ensureCultureLoaded(cid);
  }
}

function toggleIAUChromeInFullscreen() {
  if (!state.iau.fullscreen) {
    setIAUFullscreen(true);
    return;
  }
  state.iau.chromeHidden = !state.iau.chromeHidden;
  $("iau-modal").classList.toggle("iau-chrome-hidden", state.iau.chromeHidden);
  requestAnimationFrame(drawIAUChart);
}

/** Multi-culture sky map loader, manager & dual-comparison helpers */
function saveCulturePrefs() {
  try {
    localStorage.setItem("localskymap_enabled_cultures_v1", JSON.stringify(state.cultures.enabledIds));
    localStorage.setItem("localskymap_pri_culture", state.cultures.primaryId);
    localStorage.setItem("localskymap_cmp_culture", state.cultures.compareId);
  } catch { /* ignore */ }
}

function getCultureMeta(id) {
  return state.cultures.manifest.find((m) => m.id === id) || null;
}

async function ensureCultureLoaded(id) {
  if (!id || id === "none") return null;
  if (id === "western") return state.catalogs.constellations;
  if (state.cultures.cache.has(id)) return state.cultures.cache.get(id);
  const meta = getCultureMeta(id);
  const url = meta && meta.file ? meta.file : `./data/skycultures/${id}.json`;
  try {
    const data = await fetch(url).then((r) => r.json());
    state.cultures.cache.set(id, data);
    return data;
  } catch (err) {
    console.warn("Failed to load sky culture:", id, err);
    showToast(`無法載入星圖文化（${meta ? meta.zh : id}）`);
    return null;
  }
}

function getCultureDataSync(id) {
  if (!id || id === "none") return null;
  if (id === "western") return state.catalogs.constellations;
  return state.cultures.cache.get(id) || null;
}

function syncCultureUI() {
  const manifest = state.cultures.manifest;
  if (!manifest.length) return;

  // Ensure enabledIds only contains valid manifest IDs and at least 1 culture
  const validSet = new Set(manifest.map((m) => m.id));
  state.cultures.enabledIds = state.cultures.enabledIds.filter((id) => validSet.has(id));
  if (!state.cultures.enabledIds.length) state.cultures.enabledIds = ["western"];

  if (!state.cultures.enabledIds.includes(state.cultures.primaryId)) {
    state.cultures.primaryId = state.cultures.enabledIds[0];
  }
  if (
    state.cultures.compareId !== "none" &&
    (!state.cultures.enabledIds.includes(state.cultures.compareId) ||
      state.cultures.compareId === state.cultures.primaryId)
  ) {
    state.cultures.compareId = "none";
  }

  const enabledList = manifest.filter((m) => state.cultures.enabledIds.includes(m.id));
  $("btn-manage-cultures").textContent = `⚙ 揀選星圖 (${enabledList.length}/${manifest.length})`;

  const priSel = $("select-primary-culture");
  priSel.innerHTML = enabledList
    .map((m) => `<option value="${m.id}">${escHtml(m.zh)} (${m.count})</option>`)
    .join("");
  priSel.value = state.cultures.primaryId;

  const cmpSel = $("select-compare-culture");
  cmpSel.innerHTML =
    `<option value="none">關閉對比</option>` +
    enabledList
      .filter((m) => m.id !== state.cultures.primaryId)
      .map((m) => `<option value="${m.id}">${escHtml(m.zh)} (${m.count})</option>`)
      .join("");
  cmpSel.value = state.cultures.compareId;

  // Floating dual-comparison legend pill
  const bar = $("compare-bar");
  const isComparing = state.cultures.compareId !== "none" && state.cultures.compareId !== state.cultures.primaryId;
  bar.classList.toggle("hidden", !isComparing);
  if (isComparing) {
    const pm = getCultureMeta(state.cultures.primaryId);
    const cm = getCultureMeta(state.cultures.compareId);
    $("compare-pri-name").textContent = pm ? pm.zh : state.cultures.primaryId;
    $("compare-sec-name").textContent = cm ? cm.zh : state.cultures.compareId;
  }

  saveCulturePrefs();
}

function renderCulturesManagerModal() {
  const container = $("cultures-checklist");
  if (!container) return;
  container.innerHTML = "";
  const groups = new Map();
  for (const m of state.cultures.manifest) {
    const g = m.group || "世界星圖";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(m);
  }

  for (const [groupName, items] of groups.entries()) {
    const hdr = document.createElement("div");
    hdr.className = "preset-group-title";
    hdr.textContent = groupName;
    container.appendChild(hdr);

    for (const m of items) {
      const checked = state.cultures.enabledIds.includes(m.id);
      const row = document.createElement("label");
      row.className = "culture-check-item";
      row.innerHTML = `
        <input type="checkbox" data-culture-id="${m.id}" ${checked ? "checked" : ""} />
        <div class="culture-check-body">
          <div class="culture-check-title">
            <span>${escHtml(m.zh)} · ${escHtml(m.en)}</span>
            <span class="muted-tag">${m.count} 星官</span>
          </div>
          <div class="culture-check-desc">${escHtml(m.desc)}</div>
        </div>
      `;
      const cb = row.querySelector("input");
      cb.addEventListener("change", () => {
        if (cb.checked) {
          if (!state.cultures.enabledIds.includes(m.id)) {
            state.cultures.enabledIds.push(m.id);
          }
        } else {
          if (state.cultures.enabledIds.length <= 1) {
            cb.checked = true;
            showToast("最少需要保留 1 套星圖文化");
            return;
          }
          state.cultures.enabledIds = state.cultures.enabledIds.filter((x) => x !== m.id);
        }
        syncCultureUI();
      });
      container.appendChild(row);
    }
  }
}

function updateMapPickedCard(sel) {
  state.mapPicked = sel;
  $("map-picked-name").textContent = sel.name;
  $("map-picked-meta").textContent =
    `${sel.lat.toFixed(4)}°N, ${sel.lon.toFixed(4)}°E` +
    (sel.nearestName ? ` · 鄰近 ${sel.nearestName}` : "");
  $("map-picked-bortle").textContent = `B${sel.bortle.toFixed(1)}`;
}

function setupIAUInteractions() {
  const pointers = new Map();
  let lastX = 0, lastY = 0;
  let downX = 0, downY = 0;
  let moved = false;
  let pinchStartDist = 0;
  let pinchStartZoom = 1.0;
  let pinchStartAngle = 0;
  let pinchStartRot = 0;
  let twistUnlocked = false;
  let lastTapMs = 0, lastTapX = 0, lastTapY = 0;

  iauCanvas.addEventListener("pointerdown", (e) => {
    // CRITICAL iOS Safari fix: NEVER call setPointerCapture on touch (causes WebKit fullscreen touch freeze!)
    if (e.pointerType === "mouse") {
      try { iauCanvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      moved = false;
      downX = lastX = e.clientX;
      downY = lastY = e.clientY;
      state.iau.dragHopIdx = -1;
      if (state.iau.hopPlanMode && state.iau.hopWaypoints.length > 0) {
        const rect = iauCanvas.getBoundingClientRect();
        const hitIdx = iauRenderer.pickHopHandle(e.clientX - rect.left, e.clientY - rect.top, 24);
        if (hitIdx >= 0) {
          state.iau.dragHopIdx = hitIdx;
          drawIAUChart();
        }
      }
    } else if (pointers.size === 2) {
      state.iau.dragHopIdx = -1;
      moved = true;
      const pts = [...pointers.values()];
      pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartZoom = iauRenderer.zoom;
      pinchStartAngle = (Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180) / Math.PI;
      pinchStartRot = iauRenderer.rotationDeg;
      twistUnlocked = false;
    }
  });

  iauCanvas.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2 && pinchStartDist > 12) {
      state.iau.dragHopIdx = -1;
      moved = true;
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      iauRenderer.zoom = clamp(pinchStartZoom * (dist / pinchStartDist), 0.65, 5.0);

      // Two-finger twist rotation with 8° zoom-safe deadzone & subtle snap near 0° / 180°
      const curAngle = (Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180) / Math.PI;
      let dAng = ((curAngle - pinchStartAngle + 540) % 360) - 180;
      if (!twistUnlocked && Math.abs(dAng) >= 8) {
        twistUnlocked = true;
        pinchStartAngle = curAngle - (dAng > 0 ? 8 : -8);
        dAng = ((curAngle - pinchStartAngle + 540) % 360) - 180;
      }
      if (twistUnlocked) {
        let nextRot = pinchStartRot + dAng;
        const normRot = ((nextRot + 180) % 360 + 360) % 360 - 180;
        if (Math.abs(normRot) <= 2.2) nextRot = 0;
        else if (Math.abs(Math.abs(normRot) - 180) <= 2.2) nextRot = 180;
        iauRenderer.setRotation(nextRot);
        syncIAUToolbar();
      }
      drawIAUChart();
      return;
    }

    if (pointers.size === 1) {
      // Dragging an existing binocular star-hop FOV circle handle updates its (RA, Dec) live!
      if (state.iau.dragHopIdx >= 0 && state.iau.hopWaypoints[state.iau.dragHopIdx]) {
        moved = true;
        const rect = iauCanvas.getBoundingClientRect();
        const coords = iauRenderer.screenToRaDec(e.clientX - rect.left, e.clientY - rect.top);
        if (coords) {
          state.iau.hopWaypoints[state.iau.dragHopIdx] = {
            ...state.iau.hopWaypoints[state.iau.dragHopIdx],
            ra: coords.ra,
            dec: coords.dec,
          };
          state.iau.activeSavedRouteId = "";
          syncIAUHopBar();
          drawIAUChart();
        }
        return;
      }

      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      // 14px tap-vs-drag tolerance for reliable iPhone finger taps (avoids accidental drag cancel)
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 14) moved = true;
      lastX = e.clientX;
      lastY = e.clientY;
      if (!moved) return;
      const degPerPx = (iauRenderer.spanDec / iauRenderer.zoom) / Math.max(200, iauRenderer.height - 78);
      const cosD = Math.max(0.25, Math.cos((iauRenderer.centerDec * Math.PI) / 180));
      const rotRad = (iauRenderer.rotationDeg * Math.PI) / 180;
      const cosR = Math.cos(rotRad);
      const sinR = Math.sin(rotRad);
      // Transform screen drag delta into unrotated equatorial chart axes
      const ux = dx * cosR + dy * sinR;
      const uy = -dx * sinR + dy * cosR;
      iauRenderer.centerRa = normDeg(iauRenderer.centerRa + (ux * degPerPx) / cosD);
      iauRenderer.centerDec = clamp(iauRenderer.centerDec + uy * degPerPx, -84, 84);
      drawIAUChart();
    }
  });

  let pendingHopTimer = null;
  const clearPendingHop = () => {
    if (pendingHopTimer) {
      clearTimeout(pendingHopTimer);
      pendingHopTimer = null;
    }
  };

  const resetIauPointers = () => {
    pointers.clear();
    moved = false;
    pinchStartDist = 0;
    twistUnlocked = false;
    state.iau.dragHopIdx = -1;
    clearPendingHop();
  };
  pointerResetHooks.push(resetIauPointers);

  const placeHopAt = (localX, localY) => {
    const coords = iauRenderer.screenToRaDec(localX, localY);
    if (!coords) {
      showToast("請輕點星圖座標框內放置雙筒視野圈", 1800);
      return;
    }
    state.iau.hopWaypoints.push({ ra: coords.ra, dec: coords.dec });
    state.iau.activeSavedRouteId = "";
    syncIAUHopBar();
    drawIAUChart();
    requestAnimationFrame(drawIAUChart);
  };

  const endPointer = (e) => {
    const wasSingle = pointers.size === 1;
    pointers.delete(e.pointerId);
    try {
      if (iauCanvas.hasPointerCapture && iauCanvas.hasPointerCapture(e.pointerId)) {
        iauCanvas.releasePointerCapture(e.pointerId);
      }
    } catch { /* ignore */ }

    if (state.iau.dragHopIdx >= 0) {
      state.iau.dragHopIdx = -1;
      syncIAUHopBar();
      drawIAUChart();
      return;
    }

    if (wasSingle && !moved && e.type === "pointerup") {
      const rect = iauCanvas.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const now = performance.now();
      const isDoubleTap = now - lastTapMs < 330 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 38;

      if (state.iau.hopPlanMode) {
        // Both normal & fullscreen modes allow dropping numbered binocular FOV circles!
        if (state.iau.fullscreen && state.iau.chromeHidden) {
          // When chrome is hidden in fullscreen, double-tap still reveals tools so user is never stuck
          if (isDoubleTap) {
            clearPendingHop();
            lastTapMs = 0;
            setTimeout(() => {
              if (state.iau.open) toggleIAUChromeInFullscreen();
            }, 45);
            return;
          }
          lastTapMs = now;
          lastTapX = e.clientX;
          lastTapY = e.clientY;
          clearPendingHop();
          pendingHopTimer = setTimeout(() => {
            pendingHopTimer = null;
            if (state.iau.open && state.iau.hopPlanMode) placeHopAt(localX, localY);
          }, 240);
          return;
        }
        placeHopAt(localX, localY);
        return;
      }

      // Non-planning mode: double-tap toggles fullscreen chrome; single-tap inspects stars/DSOs!
      if (isDoubleTap) {
        lastTapMs = 0;
        if (state.iau.inspectedObj) {
          state.iau.inspectedObj = null;
          renderIAUInspectCard(null);
          drawIAUChart();
        }
        setTimeout(() => {
          if (state.iau.open) toggleIAUChromeInFullscreen();
        }, 45);
      } else {
        lastTapMs = now;
        lastTapX = e.clientX;
        lastTapY = e.clientY;
        const hit = iauRenderer.pickObject(localX, localY, 24);
        if (hit) {
          state.iau.inspectedObj = hit;
          renderIAUInspectCard(hit);
          drawIAUChart();
        } else if (state.iau.inspectedObj) {
          state.iau.inspectedObj = null;
          renderIAUInspectCard(null);
          drawIAUChart();
        }
      }
    }
  };
  iauCanvas.addEventListener("pointerup", endPointer);
  iauCanvas.addEventListener("pointercancel", endPointer);
  window.addEventListener("pointerup", (e) => {
    if (pointers.has(e.pointerId)) {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) pinchStartDist = 0;
    }
  });
  window.addEventListener("pointercancel", (e) => {
    if (pointers.has(e.pointerId)) {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) pinchStartDist = 0;
    }
  });
  iauCanvas.addEventListener("lostpointercapture", (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) pinchStartDist = 0;
  });

  iauCanvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    iauRenderer.zoom = clamp(iauRenderer.zoom * factor, 0.65, 5.0);
    drawIAUChart();
  }, { passive: false });
}

// Orientation & AR Camera controllers
const orientationCtrl = new OrientationController(({ az, alt, rollRad, compassCalibrated }) => {
  if (state.view.mode !== "live") return;
  state.view.liveAz = az;
  state.view.liveAlt = alt;
  state.view.liveRoll = rollRad;
  if (!compassCalibrated) {
    $("live-sensor-badge").textContent = "請暫放水平校準磁北";
  } else {
    $("live-sensor-badge").textContent = state.options.arCameraActive
      ? "AR 相機＋陀螺儀即時追蹤中"
      : "指南針＋陀螺儀即時追蹤中";
  }
});

const cameraCtrl = new ARCameraController($("ar-camera-video"), (isActive) => {
  state.options.arCameraActive = isActive;
  $("btn-ar").classList.toggle("active", isActive);
  syncARUI();
});

function resetARCalibration({ silent = false } = {}) {
  state.ar.points = [];
  state.ar.rotMatrix = null;
  state.ar.mode = "none";
  state.ar.rmsDeg = 0;
  state.ar.pointResiduals = [];
  state.ar.worstIndex = -1;
  state.ar.minSepDeg = 0;
  state.ar.quality = "none";
  state.ar.warnings = [];
  state.ar.reaimIndex = null;
  state.ar.azOffsetDeg = 0;
  state.ar.altOffsetDeg = 0;
  syncARUI();
  if (!silent) showToast("已清除所有參考點並歸零 AR 校正");
}

function recomputeARAlignment() {
  const sol = solveMultiPointAlignment(state.ar.points);
  state.ar.mode = sol.mode;
  state.ar.rotMatrix = sol.rotMatrix;
  state.ar.rmsDeg = sol.rmsDeg;
  state.ar.pointResiduals = sol.pointResiduals;
  state.ar.worstIndex = sol.worstIndex;
  state.ar.minSepDeg = sol.minSepDeg;
  state.ar.quality = sol.quality;
  state.ar.warnings = sol.warnings;

  if (sol.mode === "1pt") {
    state.ar.azOffsetDeg = sol.azOffsetDeg;
    state.ar.altOffsetDeg = sol.altOffsetDeg;
  } else if (sol.mode === "2pt" || sol.mode === "3pt") {
    // Reset overlay fine-tune sliders so old 1-pt scalar offset isn't double-counted on top of 3D rotation
    state.ar.azOffsetDeg = 0;
    state.ar.altOffsetDeg = 0;
  } else {
    state.ar.azOffsetDeg = 0;
    state.ar.altOffsetDeg = 0;
  }
  syncARUI();
  return sol;
}

function getEffectiveView() {
  if (state.view.mode !== "live") return state.view;
  if (state.ar.rotMatrix) {
    const cal = applyCalibrationToHorizontal(
      state.view.liveAz,
      state.view.liveAlt,
      state.ar.rotMatrix,
      state.ar.azOffsetDeg,
      state.ar.altOffsetDeg
    );
    return {
      ...state.view,
      liveAz: cal.az,
      liveAlt: cal.alt,
    };
  }
  return {
    ...state.view,
    liveAz: normDeg(state.view.liveAz + state.ar.azOffsetDeg),
    liveAlt: clamp(state.view.liveAlt + state.ar.altOffsetDeg, -85, 89.5),
  };
}

function selectDockTab(tabName) {
  document.querySelectorAll(".dock-tab").forEach((b) => {
    const isMatch = b.dataset.tab === tabName;
    b.classList.toggle("active", isMatch);
    b.setAttribute("aria-selected", String(isMatch));
  });
  document.querySelectorAll(".dock-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `panel-${tabName}`);
  });
  $("bottom-dock").classList.remove("collapsed");
}

function syncARUI() {
  const isAr = state.options.arCameraActive;
  $("ar-status-title").textContent = isAr ? "AR 相機實景運作中" : "AR 相機實景未開啟";
  const azStr = `${state.ar.azOffsetDeg >= 0 ? "+" : ""}${state.ar.azOffsetDeg.toFixed(1)}°`;
  const altStr = `${state.ar.altOffsetDeg >= 0 ? "+" : ""}${state.ar.altOffsetDeg.toFixed(1)}°`;

  if (state.ar.mode === "3pt" || state.ar.mode === "2pt") {
    const nPts = state.ar.points.length;
    const fineMoved = Math.abs(state.ar.azOffsetDeg) >= 0.1 || Math.abs(state.ar.altOffsetDeg) >= 0.1;
    $("ar-calib-badge").textContent =
      `${nPts}點 3D (±${state.ar.rmsDeg.toFixed(1)}°)` + (fineMoved ? ` · 微調 ${azStr}/${altStr}` : "");
  } else if (state.ar.mode === "1pt") {
    $("ar-calib-badge").textContent = `1點校正 ${azStr} / ${altStr}`;
  } else {
    $("ar-calib-badge").textContent = `偏移 ${azStr} / ${altStr}`;
  }

  const refBtn = $("btn-ref-calib");
  if (refBtn) {
    const n = state.ar.points.length;
    refBtn.textContent =
      n === 0 ? "📍 參考點校正" : n === 1 ? "＋ 追加第2點" : n === 2 ? "＋ 追加第3點" : "⚙ 校正點 (3/3)";
  }

  const opPct = Math.round(state.options.arSkyOpacity * 100);
  $("slider-ar-opacity").value = String(opPct);
  $("val-ar-opacity").textContent = `${opPct}%`;

  $("slider-ar-az").value = String(state.ar.azOffsetDeg);
  $("val-ar-az").textContent = azStr;

  $("slider-ar-alt").value = String(state.ar.altOffsetDeg);
  $("val-ar-alt").textContent = altStr;

  const fovVal = Math.round(state.view.liveFov);
  $("slider-ar-fov").value = String(clamp(fovVal, 40, 90));
  $("val-ar-fov").textContent = `${fovVal}°`;
}

function clearProbe() {
  state.probe.active = false;
  state.probe.isDragging = false;
  $("probe-callout").classList.add("hidden");
}

function formatCompassPrecise(azDeg) {
  const dirs = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"];
  const n = normDeg(azDeg);
  const idx = Math.round(n / 45) % 8;
  return `${dirs[idx]} ${n.toFixed(1)}°`;
}

function updateProbeCallout(skyState) {
  const el = $("probe-callout");
  if (!state.probe.active || state.view.mode !== "live") {
    el.classList.add("hidden");
    return;
  }

  const pt = renderer.projectHorizontal(state.probe.az, state.probe.alt);
  if (!pt || pt.x < -30 || pt.x > renderer.width + 30 || pt.y < -30 || pt.y > renderer.height + 30) {
    el.classList.add("hidden");
    return;
  }

  el.classList.remove("hidden");
  $("probe-mode-tag").textContent = state.probe.isDragging ? "即時探測中（滑動掃描）" : "已釘選座標";
  $("probe-az-val").textContent = formatCompassPrecise(state.probe.az);
  $("probe-alt-val").textContent = state.probe.alt >= 0
    ? `+${state.probe.alt.toFixed(1)}°`
    : `${state.probe.alt.toFixed(1)}°（地平線下）`;

  if (state.probe.alt <= 0) {
    $("probe-nelm-val").textContent = "地平線以下";
  } else {
    const lim = effectiveLimitingMag(state.probe.alt, state.probe.az, skyState);
    $("probe-nelm-val").textContent = lim > -2 ? `${lim.toFixed(1)} 等` : "強光不可見";
  }

  // Position cleanly above the crosshair (or below if near top HUD) and clamp inside viewport
  const padX = 92;
  const clampedX = clamp(pt.x, padX, Math.max(padX, renderer.width - padX));
  const preferAboveY = pt.y - 34;
  if (preferAboveY < 130) {
    el.style.transform = "translate(-50%, 0%)";
    el.style.left = `${clampedX}px`;
    el.style.top = `${clamp(pt.y + 30, 80, renderer.height - 140)}px`;
  } else {
    el.style.transform = "translate(-50%, -100%)";
    el.style.left = `${clampedX}px`;
    el.style.top = `${clamp(preferAboveY, 120, renderer.height - 80)}px`;
  }
}

async function enterLiveMode({ withCamera = false } = {}) {
  const alreadyLive = state.view.mode === "live";
  state.view.mode = "live";
  $("btn-mode").classList.add("active");
  $("fab-mode-icon").textContent = "🌌";
  $("fab-mode-label").textContent = "星盤";
  $("live-readout").classList.remove("hidden");

  // Trigger iOS permission prompts synchronously inside user gesture
  const orientPromise = orientationCtrl.active ? Promise.resolve({ ok: true }) : orientationCtrl.start();
  let camPromise = Promise.resolve({ ok: false });
  if (withCamera) {
    if (!alreadyLive && state.view.liveFov === 68) {
      state.view.liveFov = 64; // Match iPhone 1x wide portrait camera FOV
    }
    camPromise = cameraCtrl.start();
  }

  const [orientRes, camRes] = await Promise.all([orientPromise, camPromise]);

  if (withCamera) {
    if (camRes.ok) {
      selectDockTab("ar");
      syncARUI();
      showToast("已開啟 AR 實景對比：拖曳可微調對齊，長按任意點探測方位／仰角", 3800);
    } else {
      showToast(camRes.message || "無法開啟相機，已保留純夜空指天模式。", 3800);
    }
  } else if (!alreadyLive) {
    if (orientRes.ok) {
      $("live-sensor-badge").textContent = "等待感應器訊號…（亦可拖曳）";
      showToast("已開啟實時指天模式：舉起 iPhone 對準天空即可觀星");
    } else {
      $("live-sensor-badge").textContent = "手動拖曳環視模式";
      showToast(orientRes.message, 3800);
    }
  }

  if (!orientRes.ok && !orientationCtrl.active) {
    $("live-sensor-badge").textContent = state.options.arCameraActive
      ? "AR 實景（手動環視）"
      : "手動拖曳環視模式";
  }
}

/** Switch between 2D Planisphere and Live Sky Mode */
async function toggleViewMode() {
  if (state.view.mode === "planisphere") {
    await enterLiveMode({ withCamera: false });
  } else {
    state.centerTrackLocked = false;
    orientationCtrl.stop();
    cameraCtrl.stop();
    clearProbe();
    cancelRefLock();
    state.view.mode = "planisphere";
    $("btn-mode").classList.remove("active");
    $("fab-mode-icon").textContent = "🧭";
    $("fab-mode-label").textContent = "指天";
    $("live-readout").classList.add("hidden");
    if ($("panel-ar").classList.contains("active")) {
      selectDockTab("bortle");
    }
  }
}

/** Dedicated right-side AR Camera toggle */
async function toggleARCamera() {
  if (state.options.arCameraActive) {
    cameraCtrl.stop();
    showToast("已關閉 AR 相機，返回純夜空指天模式");
  } else {
    state.centerTrackLocked = false;
    if (state.binocular.eyepieceMode) {
      state.binocular.eyepieceMode = false;
      syncBinocUI();
    }
    await enterLiveMode({ withCamera: true });
  }
}

/** Lazy-load spatial ~8.5-mag deep star catalog on first Binocular activation */
async function ensureDeepStarsLoaded() {
  if (state.catalogs.starsDeep || state.deepStarsLoading) return;
  state.deepStarsLoading = true;
  $("binoc-summary-text").textContent = "正在按需載入 48,500+ 顆 8.5 等暗星星表（首次載入後即永久離線快取）…";
  try {
    const deep = await fetch("./data/stars_deep.json").then((r) => r.json());
    state.catalogs.starsDeep = deep;
    showToast(`已載入 ${deep.count.toLocaleString()} 顆雙筒暗星（可離線使用）`);
  } catch (err) {
    console.warn("Deep star catalog load failed:", err);
    showToast("無法載入額外暗星星表，暫以主星表模擬雙筒視野");
  } finally {
    state.deepStarsLoading = false;
    syncBinocUI();
    if (state.iau.open) drawIAUChart();
  }
}

function syncBinocUI() {
  const b = state.binocular;
  const metrics = computeBinocularMetrics({
    mag: b.mag,
    apertureMm: b.apertureMm,
    tfovDeg: b.tfovDeg,
    bortle: state.bortle,
  });

  $("btn-binoc").classList.toggle("active", b.active);
  $("binoc-spec-title").textContent = `${b.mag}×${b.apertureMm} · 視場 ${b.tfovDeg.toFixed(1)}°`;
  $("btn-binoc-eyepiece").textContent = b.eyepieceMode ? "退出目鏡" : "湊近目鏡";

  const rep = renderer.lastBinocReport;
  if (b.active && rep) {
    const gainTxt = `+${metrics.magGain.toFixed(1)}`;
    $("binoc-limit-badge").textContent = `極限 ${rep.binocLimitMag.toFixed(1)} 等（${gainTxt}）`;
    $("btn-binoc-targets").textContent = `圈內天體 (${rep.planets.length + rep.dsos.length + rep.stars.length})`;
    if (!state.deepStarsLoading) {
      const tripodNote = metrics.needsTripod ? " · 建議腳架" : "";
      $("binoc-summary-text").textContent =
        `出瞳 ${metrics.exitPupilMm.toFixed(1)}mm · 圈內可見 ${rep.starCount} 顆星（較肉眼多 +${rep.extraStarCount} 顆）· ${rep.dsoCount} 個深空${tripodNote}`;
    }
  } else {
    $("binoc-limit-badge").textContent = `出瞳 ${metrics.exitPupilMm.toFixed(1)}mm · +${metrics.magGain.toFixed(1)}等`;
    $("btn-binoc-targets").textContent = "圈內天體";
    if (!b.active) {
      $("binoc-summary-text").textContent = "點右側「🔭 雙筒」開啟視場對比圈；2D 星盤可拖動圓圈，或點「湊近目鏡」全螢幕放大。";
    }
  }

  $("binoc-presets-row").querySelectorAll("[data-preset]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.preset === b.presetId);
  });
  $("input-binoc-mag").value = String(b.mag);
  $("input-binoc-ap").value = String(b.apertureMm);
  $("input-binoc-tfov").value = String(b.tfovDeg);
}

function toggleBinocularMode() {
  state.binocular.active = !state.binocular.active;
  if (!state.binocular.active) {
    state.binocular.eyepieceMode = false;
    syncBinocUI();
    showToast("已關閉雙筒望遠鏡模擬");
    return;
  }
  ensureDeepStarsLoaded();
  selectDockTab("binoc");
  syncBinocUI();
  showToast(
    state.view.mode === "planisphere"
      ? "已開啟雙筒對比圈：可拖動圓圈或點「湊近目鏡」放大細睇"
      : "已開啟雙筒視場對比圈：圈內顯示雙筒增光暗星，點「湊近目鏡」放大",
    3600
  );
}

function toggleBinocularEyepiece() {
  if (!state.binocular.active) {
    state.binocular.active = true;
    ensureDeepStarsLoaded();
  }
  state.binocular.eyepieceMode = !state.binocular.eyepieceMode;
  syncBinocUI();
  if (state.binocular.eyepieceMode) {
    showToast(`已進入 ${state.binocular.mag}×${state.binocular.apertureMm} 目鏡特寫視角（可拖曳瞄準或點星體查詳情）`);
  }
}

/** Populate & open the Binocular In-FOV Targets Inspector Modal */
function openBinocTargetsModal() {
  if (!state.binocular.active) {
    toggleBinocularMode();
  }
  const rep = renderer.lastBinocReport;
  const listEl = $("binoc-targets-list");
  const b = state.binocular;
  $("binoc-modal-badge").textContent = `${b.mag}×${b.apertureMm} · 視場 ${b.tfovDeg.toFixed(1)}°`;

  if (!rep) {
    $("binoc-modal-summary").textContent = "正在計算雙筒視野範圍內嘅星體…";
    listEl.innerHTML = "";
    $("binoc-targets-modal").classList.remove("hidden");
    return;
  }

  $("binoc-modal-summary").textContent =
    `中心 ${formatCompassPrecise(rep.az)} / 仰角 +${rep.alt.toFixed(1)}° · 共見 ${rep.starCount} 顆星（較肉眼多 +${rep.extraStarCount} 顆，雙筒極限 ${rep.binocLimitMag.toFixed(1)} 等）`;

  listEl.innerHTML = "";
  const appendSection = (title, items, badgeFn, subFn) => {
    if (!items.length) return;
    const hdr = document.createElement("div");
    hdr.className = "preset-group-title";
    hdr.textContent = `${title} (${items.length})`;
    listEl.appendChild(hdr);

    for (const item of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-item";
      const display = item.nameZh && item.nameEn && item.nameZh !== item.nameEn
        ? `${item.nameZh} · ${item.nameEn}`
        : (item.nameZh || item.nameEn);
      btn.innerHTML = `
        <div>
          <span class="preset-item-name">${display}</span>
          <span class="preset-item-note">${subFn(item)}</span>
        </div>
        <span class="bortle-dot">${badgeFn(item)}</span>
      `;
      btn.addEventListener("click", () => {
        $("binoc-targets-modal").classList.add("hidden");
        state.selectedObject = item;
        renderDetailSheet(item, computeCurrentSkyState());
      });
      listEl.appendChild(btn);
    }
  };

  appendSection(
    "太陽系天體",
    rep.planets,
    (x) => `${x.mag.toFixed(1)} 等`,
    (x) => `方位 ${formatCompass(x.az)} · 仰角 +${x.alt.toFixed(1)}°`
  );
  appendSection(
    "梅西耶與深空天體 (DSO)",
    rep.dsos,
    (x) => `${x.mag.toFixed(1)} 等`,
    (x) => `距視野中心 ${x.sepDeg}° · ${x.dso.type} · 視直徑 ${x.dso.sizeArcmin}'`
  );
  appendSection(
    "視野內主要亮星（前 40 顆）",
    rep.stars,
    (x) => `${x.mag.toFixed(2)} 等`,
    (x) => `距視野中心 ${x.sepDeg}° · ${x.nakedVisible ? "肉眼亦見" : "雙筒新增可見"}`
  );

  if (!rep.planets.length && !rep.dsos.length && !rep.stars.length) {
    listEl.innerHTML = `<p class="status-msg">此範圍目前未見較亮有名天體或位於地平線以下，試下移動瞄準圈去獵戶座、銀河或天蠍座附近！</p>`;
  }

  $("binoc-targets-modal").classList.remove("hidden");
}

/** Populate & open Progressive 1 -> 2 -> 3 Point AR Reference-Point Calibration Modal */
function openRefCalibModal() {
  refreshNearbyLandmarks();
  const date = getCurrentSkyDate();
  ensureEphemeris(date);
  const lst = lstDeg(date, state.location.lon);

  const celestialRefs = getCelestialRefPoints({
    sun: state.cachedSun,
    moon: state.cachedMoon,
    planets: state.cachedPlanets,
    lat: state.location.lat,
    lst,
  });

  const startGuidedLock = async (target, reaimIdx = null) => {
    $("ref-calib-modal").classList.add("hidden");
    if (state.view.mode !== "live") {
      await enterLiveMode({ withCamera: true });
    }
    if (state.binocular.eyepieceMode) {
      state.binocular.eyepieceMode = false;
      syncBinocUI();
    }
    state.ar.reaimIndex = reaimIdx;
    state.refLockTarget = target;

    const existingIdx = state.ar.points.findIndex((p) => p.id === target.id);
    const slotNum =
      reaimIdx !== null
        ? reaimIdx + 1
        : existingIdx >= 0
          ? existingIdx + 1
          : Math.min(3, state.ar.points.length + 1);
    const modePrefix = slotNum === 1 ? "第 1 點校正" : slotNum === 2 ? "第 2 點 3D 校正" : "第 3 點精準校正";

    // Smart default: celestial targets calibrate Az+Alt; ground landmarks calibrate Az-only (protecting iPhone gravity tilt!)
    $("chk-ref-alt").checked = target.category === "celestial";
    $("ref-lock-title").textContent = `${modePrefix}：將十字對準「${target.nameZh}」再按鎖定`;
    $("ref-lock-sub").textContent =
      `真實方位 ${formatCompassPrecise(target.az)} · 仰角 ${target.alt >= 0 ? "+" : ""}${target.alt.toFixed(1)}°` +
      (target.distKm ? ` · 距離 ${target.distKm.toFixed(1)} km` : "");
    $("ref-lock-banner").classList.remove("hidden");
  };

  // Render Top Multi-Point Status & Captured Points Card
  const pts = state.ar.points;
  const ptsEl = $("ref-points-list");
  const warnEl = $("ref-quality-warn");
  $("btn-ref-clear-all").classList.toggle("hidden", pts.length === 0);

  if (pts.length === 0) {
    $("ref-status-mode").textContent = "尚未校正（支援 1 → 2 → 3 點漸進升級）";
    $("ref-status-sub").textContent = "鎖定第 1 點即時生效；加至 2–3 點自動升級全天 3D 球面旋轉校正";
    ptsEl.classList.add("hidden");
    ptsEl.innerHTML = "";
    warnEl.classList.add("hidden");
  } else {
    const modeTitle =
      state.ar.mode === "1pt"
        ? "1 點平面校正生效中（可追加第 2 點升級 3D 校正）"
        : state.ar.mode === "2pt"
          ? `2 點 3D 球面校正生效中 · 殘差 ±${state.ar.rmsDeg.toFixed(2)}°（角距 ${state.ar.minSepDeg.toFixed(0)}°）`
          : `3 點 3D 最小二乘精準校正 · RMS 誤差 ±${state.ar.rmsDeg.toFixed(2)}°`;
    const qualMap = {
      single: "建議揀選下方「✨ 推薦配對（30°–120°）」追加第 2 點，修正全天傾斜誤差",
      excellent: "✨ 幾何張角與擬合精度極佳（可疊加微調滑桿細修）",
      good: "校正精度良好；亦可隨時重瞄任一點或追加第 3 點",
      fair: "幾何分佈普通，可重瞄殘差較大嘅點或改選較開闊配對",
      poor: "精度偏低，建議重瞄下方標示較高誤差嘅點或重新選點",
    };
    $("ref-status-mode").textContent = modeTitle;
    $("ref-status-sub").textContent = qualMap[state.ar.quality] || "";

    ptsEl.classList.remove("hidden");
    ptsEl.innerHTML = "";
    pts.forEach((p, idx) => {
      const res = state.ar.pointResiduals[idx];
      const resTxt = pts.length >= 2 && typeof res === "number" ? ` · 殘差 ${res.toFixed(2)}°` : "";
      const worstTag = pts.length >= 2 && state.ar.rmsDeg > 2.5 && idx === state.ar.worstIndex ? ` <span class="warn-pill">誤差最大</span>` : "";
      const row = document.createElement("div");
      row.className = "ref-point-chip";
      row.innerHTML = `
        <div class="ref-point-meta">
          <strong>#${idx + 1} ${escHtml(p.nameZh)}${worstTag}</strong>
          <span>方位 ${formatCompassPrecise(p.targetAz)} · 仰角 ${p.targetAlt >= 0 ? "+" : ""}${p.targetAlt.toFixed(1)}°${resTxt}</span>
        </div>
        <div class="ref-point-actions">
          <button type="button" class="chip-btn" data-act="reaim">重瞄</button>
          <button type="button" class="chip-btn" data-act="del">✕</button>
        </div>
      `;
      row.querySelector('[data-act="reaim"]').addEventListener("click", () => {
        // Refresh latest coordinates if celestial target is still visible
        const latestCel = celestialRefs.find((c) => c.id === p.id);
        const latestLm = state.nearbyLandmarks.find((l) => l.id === p.id);
        const freshTarget = latestCel || latestLm || {
          id: p.id,
          nameZh: p.nameZh,
          category: p.category,
          az: p.targetAz,
          alt: p.targetAlt,
          distKm: p.distKm,
          tooClose: p.tooClose,
        };
        startGuidedLock(freshTarget, idx);
      });
      row.querySelector('[data-act="del"]').addEventListener("click", () => {
        state.ar.points.splice(idx, 1);
        recomputeARAlignment();
        openRefCalibModal();
        showToast(`已移除第 ${idx + 1} 校正點（目前 ${state.ar.points.length} 點）`);
      });
      ptsEl.appendChild(row);
    });

    if (state.ar.warnings.length > 0) {
      warnEl.textContent = `⚠️ ${state.ar.warnings.join("；")}`;
      warnEl.classList.remove("hidden");
    } else {
      warnEl.classList.add("hidden");
    }
  }

  const listEl = $("ref-list");
  listEl.innerHTML = "";

  const pairPillHtml = (sc) => {
    if (!sc || !sc.badgeText) return "";
    if (sc.alreadyCaptured) return `<span class="ref-done-pill">${escHtml(sc.badgeText)}</span>`;
    if (sc.recommended) return `<span class="ref-rec-pill">${escHtml(sc.badgeText)}</span>`;
    if (sc.tooClosePair) return `<span class="warn-pill">${escHtml(sc.badgeText)}</span>`;
    return `<span class="muted-tag" style="margin-left:5px;">${escHtml(sc.badgeText)}</span>`;
  };

  // Group 1: Celestial reference points (auto-sorted by 30°-120° pairing score when >=1 point exists)
  const celScored = celestialRefs.slice(0, 14).map((c) => ({
    item: c,
    sc: scoreRefCandidateForMultiPoint(c, pts),
  }));
  if (pts.length > 0) {
    celScored.sort((a, b) => b.sc.score - a.sc.score);
  }

  const hdrC = document.createElement("div");
  hdrC.className = "preset-group-title";
  hdrC.textContent =
    pts.length > 0
      ? `天上亮體參考點（已依最佳 30°–120° 配對排序）`
      : `天上亮體參考點（最準確・100% 離線）`;
  listEl.appendChild(hdrC);

  for (const { item: c, sc } of celScored.slice(0, 12)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-item";
    btn.innerHTML = `
      <div>
        <span class="preset-item-name">★ ${escHtml(c.nameZh)} ${escHtml(c.nameEn)}${pairPillHtml(sc)}</span>
        <span class="preset-item-note">方位 ${formatCompassPrecise(c.az)} · 仰角 +${c.alt.toFixed(1)}°</span>
      </div>
      <span class="bortle-dot">${c.mag.toFixed(1)} 等</span>
    `;
    btn.addEventListener("click", () => startGuidedLock(c, null));
    listEl.appendChild(btn);
  }

  // Group 2: Nearby ground landmarks (HK offline + OSM), also smart-paired with existing points
  const lmScored = state.nearbyLandmarks.slice(0, 24).map((lm) => ({
    item: lm,
    sc: scoreRefCandidateForMultiPoint(lm, pts),
  }));
  if (pts.length > 0) {
    lmScored.sort((a, b) => b.sc.score - a.sc.score);
  }

  const hdrG = document.createElement("div");
  hdrG.className = "preset-group-title";
  hdrG.textContent = `附近山峰與地標（${state.nearbyLandmarks.length} 個 · 觀測海拔 ~${state.location.altitudeM}m · 可與天體混搭）`;
  listEl.appendChild(hdrG);

  if (state.nearbyLandmarks.length === 0) {
    const empty = document.createElement("p");
    empty.className = "status-msg";
    empty.textContent = "此座標附近未有內置香港地標，請點上方「查詢全球附近 OpenStreetMap 山峰／燈塔」或改用上方天體參考點。";
    listEl.appendChild(empty);
  } else {
    for (const { item: lm, sc } of lmScored) {
      const icon = lm.kind === "peak" ? "⛰" : lm.kind === "lighthouse" ? "💡" : "🗼";
      const closeWarn = lm.tooClose ? `<span class="warn-pill">過近 ±${lm.estAzErrorDeg.toFixed(1)}°</span>` : "";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-item";
      btn.innerHTML = `
        <div>
          <span class="preset-item-name">${icon} ${escHtml(lm.nameZh)}${closeWarn}${pairPillHtml(sc)}</span>
          <span class="preset-item-note">方位 ${formatCompassPrecise(lm.az)} · 視仰角 ${lm.alt >= 0 ? "+" : ""}${lm.alt.toFixed(1)}° · 海拔 ${lm.eleM}m</span>
        </div>
        <span class="bortle-dot">${lm.distKm.toFixed(1)}km</span>
      `;
      btn.addEventListener("click", () => startGuidedLock(lm, null));
      listEl.appendChild(btn);
    }
  }

  $("ref-calib-modal").classList.remove("hidden");
}

function cancelRefLock() {
  state.refLockTarget = null;
  state.ar.reaimIndex = null;
  $("ref-lock-banner").classList.add("hidden");
}

function confirmRefLock() {
  const target = state.refLockTarget;
  if (!target) return;
  const calAlt = $("chk-ref-alt").checked;

  const newPt = {
    id: target.id,
    nameZh: target.nameZh,
    category: target.category || "celestial",
    rawAz: state.view.liveAz,
    rawAlt: state.view.liveAlt,
    targetAz: target.az,
    targetAlt: target.alt,
    calibrateAltitude: calAlt,
    weight: target.category === "celestial" ? 1.0 : (target.tooClose ? 0.5 : 0.85),
    distKm: target.distKm,
    tooClose: target.tooClose,
    capturedAt: Date.now(),
  };

  if (state.ar.reaimIndex !== null && state.ar.reaimIndex >= 0 && state.ar.reaimIndex < state.ar.points.length) {
    state.ar.points[state.ar.reaimIndex] = newPt;
  } else {
    const existingIdx = state.ar.points.findIndex((p) => p.id === target.id);
    if (existingIdx >= 0) {
      state.ar.points[existingIdx] = newPt;
    } else if (state.ar.points.length < 3) {
      state.ar.points.push(newPt);
    } else {
      // Already at 3 points: replace the point with largest residual
      const replaceIdx = state.ar.worstIndex >= 0 ? state.ar.worstIndex : 2;
      state.ar.points[replaceIdx] = newPt;
    }
  }

  const sol = recomputeARAlignment();
  cancelRefLock();

  if (sol.mode === "1pt") {
    showToast(
      `已鎖定第 1 點「${target.nameZh}」（方位 ${sol.azOffsetDeg >= 0 ? "+" : ""}${sol.azOffsetDeg.toFixed(1)}°）· 可按「＋ 追加第2點」升級 3D 校正`,
      4000
    );
  } else if (sol.mode === "2pt") {
    const warnNote = sol.warnings.length ? ` · ⚠️ ${sol.warnings[0]}` : " · 可再按「＋ 追加第3點」提升全天精度";
    showToast(`✨ 已升級 2 點 3D 校正（殘差 ±${sol.rmsDeg.toFixed(1)}°）${warnNote}`, 4200);
  } else {
    const warnNote = sol.warnings.length ? ` · ⚠️ ${sol.warnings[0]}` : " · 全天 3D 精準對齊完成";
    showToast(`🎯 已完成 3 點 3D 精準校正（RMS ±${sol.rmsDeg.toFixed(1)}°）${warnNote}`, 4200);
  }
}

/** Setup unified pointer, pinch-zoom & long-press coordinate probe gestures on Canvas */
function setupCanvasInteractions() {
  const pointers = new Map();
  let dragStart = null;
  let moved = false;
  let pinchStartDist = 0;
  let pinchStartZoom = 1;
  let pinchStartFov = 68;
  let longPressTimer = null;
  let longPressTriggered = false;

  const cancelLongPress = () => {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };

  const probeAtClientPoint = (clientX, clientY) => {
    if (!state.proUnlocked) return false;
    const rect = canvas.getBoundingClientRect();
    const res = renderer.unprojectScreen(clientX - rect.left, clientY - rect.top);
    if (!res) return false;
    state.probe.active = true;
    state.probe.az = res.az;
    state.probe.alt = res.alt;
    return true;
  };

  canvas.addEventListener("pointerdown", (e) => {
    // CRITICAL iOS Safari fix: only use setPointerCapture for mouse, never touch
    if (e.pointerType === "mouse") {
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = false;
    longPressTriggered = false;
    cancelLongPress();

    if (pointers.size === 1) {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const lens = renderer.lastBinocLens;
      const grabbingBinoc =
        state.view.mode === "planisphere" &&
        state.binocular.active &&
        !state.binocular.eyepieceMode &&
        lens &&
        Math.hypot(px - lens.x, py - lens.y) <= lens.drawR + 28;

      dragStart = {
        x: e.clientX,
        y: e.clientY,
        panX: state.view.panX,
        panY: state.view.panY,
        rot: state.view.rotationDeg,
        liveAz: state.view.liveAz,
        liveAlt: state.view.liveAlt,
        targetAz: state.binocular.targetAz,
        targetAlt: state.binocular.targetAlt,
        azOffset: state.ar.azOffsetDeg,
        altOffset: state.ar.altOffsetDeg,
        grabbingBinoc,
      };

      // In Live / AR mode (outside eyepiece), holding still for 380ms activates live Az/Alt probe
      if (state.view.mode === "live" && !state.binocular.eyepieceMode) {
        const downX = e.clientX;
        const downY = e.clientY;
        longPressTimer = setTimeout(() => {
          longPressTimer = null;
          if (pointers.size !== 1 || moved) return;
          if (probeAtClientPoint(downX, downY)) {
            longPressTriggered = true;
            state.probe.isDragging = true;
            if (navigator.vibrate) navigator.vibrate(12);
          }
        }, 380);
      }
    } else if (pointers.size === 2) {
      cancelLongPress();
      state.probe.isDragging = false;
      const pts = [...pointers.values()];
      pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartZoom = state.view.zoom;
      pinchStartFov = state.view.liveFov;
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2 && pinchStartDist > 10) {
      moved = true;
      cancelLongPress();
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const ratio = dist / pinchStartDist;
      if (state.view.mode === "planisphere") {
        state.view.zoom = clamp(pinchStartZoom * ratio, 0.75, 4.0);
      } else {
        state.view.liveFov = clamp(pinchStartFov / ratio, 28, 105);
        syncARUI();
      }
      return;
    }

    if (pointers.size === 1 && dragStart) {
      // If long-press probe is active, sliding finger continuously scans Az/Alt across screen
      if (state.probe.isDragging) {
        probeAtClientPoint(e.clientX, e.clientY);
        return;
      }

      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      if (Math.hypot(dx, dy) > 10) {
        moved = true;
        cancelLongPress();
      }
      if (!moved) return;

      if (state.view.mode === "planisphere" && !state.binocular.eyepieceMode) {
        if (dragStart.grabbingBinoc) {
          const rect = canvas.getBoundingClientRect();
          const eq = renderer.unprojectScreen(e.clientX - rect.left, e.clientY - rect.top);
          if (eq) {
            state.binocular.targetAz = eq.az;
            state.binocular.targetAlt = clamp(eq.alt, 2, 89.5);
          }
          return;
        }
        if (state.view.zoom > 1.15) {
          state.view.panX = clamp(dragStart.panX + dx, -renderer.width * 0.7, renderer.width * 0.7);
          state.view.panY = clamp(dragStart.panY + dy, -renderer.height * 0.7, renderer.height * 0.7);
        } else {
          const cx = renderer.width * 0.5;
          const cy = renderer.height * 0.46;
          const a0 = Math.atan2(dragStart.y - cy, dragStart.x - cx);
          const a1 = Math.atan2(e.clientY - cy, e.clientX - cx);
          state.view.rotationDeg = normDeg(dragStart.rot + ((a1 - a0) * 180) / Math.PI);
        }
      } else if (state.binocular.eyepieceMode && state.view.mode === "planisphere") {
        // Panning magnified eyepiece in planisphere mode moves binocular target smoothly
        const degPerPx = (state.binocular.tfovDeg * 1.16) / Math.min(renderer.width, renderer.height);
        state.binocular.targetAz = normDeg(dragStart.targetAz - dx * degPerPx * 0.9);
        state.binocular.targetAlt = clamp(dragStart.targetAlt + dy * degPerPx * 0.9, 1, 89.5);
      } else {
        const activeFov = state.binocular.eyepieceMode ? state.binocular.tfovDeg * 1.16 : state.view.liveFov;
        const degPerPx = activeFov / Math.min(renderer.width, renderer.height);
        // When AR camera + live gyroscope are active, dragging calibrates offset without stopping gyro!
        if (state.options.arCameraActive && !state.binocular.eyepieceMode && orientationCtrl.active && orientationCtrl.hasReading) {
          state.ar.azOffsetDeg = Math.round(clamp(dragStart.azOffset - dx * degPerPx * 0.75, -180, 180) * 2) / 2;
          state.ar.altOffsetDeg = Math.round(clamp(dragStart.altOffset + dy * degPerPx * 0.75, -30, 30) * 2) / 2;
          syncARUI();
        } else {
          if (state.centerTrackLocked) {
            disableCenterTrack({ silent: false });
          }
          if (orientationCtrl.active && orientationCtrl.hasReading) {
            orientationCtrl.stop();
            $("live-sensor-badge").textContent = "已切換手動環視";
          }
          state.view.liveAz = normDeg(dragStart.liveAz - dx * degPerPx * 0.9);
          state.view.liveAlt = clamp(dragStart.liveAlt + dy * degPerPx * 0.9, -85, 89.5);
          state.view.liveRoll = 0;
        }
      }
    }
  });

  const resetMainPointers = () => {
    pointers.clear();
    dragStart = null;
    moved = false;
    pinchStartDist = 0;
    cancelLongPress();
    state.probe.isDragging = false;
  };
  pointerResetHooks.push(resetMainPointers);

  const endPointer = (e) => {
    const wasSingle = pointers.size === 1;
    pointers.delete(e.pointerId);
    cancelLongPress();
    try {
      if (canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch { /* ignore */ }

    if (state.probe.isDragging) {
      // Pin probe on sky upon finger release
      state.probe.isDragging = false;
      if (pointers.size === 0) dragStart = null;
      return;
    }

    if (wasSingle && !moved && !longPressTriggered && dragStart) {
      const rect = canvas.getBoundingClientRect();
      const hit = renderer.pickObject(e.clientX - rect.left, e.clientY - rect.top, 28);
      if (hit) {
        state.selectedObject = hit;
        const skyState = computeCurrentSkyState();
        renderDetailSheet(hit, skyState);
      } else {
        if (state.selectedObject) {
          state.selectedObject = null;
          renderDetailSheet(null);
        }
        if (state.probe.active) {
          clearProbe();
        }
      }
    }
    if (pointers.size === 0) dragStart = null;
  };

  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  window.addEventListener("pointerup", (e) => {
    if (pointers.has(e.pointerId)) {
      pointers.delete(e.pointerId);
      cancelLongPress();
      if (pointers.size === 0) {
        dragStart = null;
        pinchStartDist = 0;
        state.probe.isDragging = false;
      }
    }
  });
  window.addEventListener("pointercancel", (e) => {
    if (pointers.has(e.pointerId)) {
      pointers.delete(e.pointerId);
      cancelLongPress();
      if (pointers.size === 0) {
        dragStart = null;
        pinchStartDist = 0;
        state.probe.isDragging = false;
      }
    }
  });
  canvas.addEventListener("lostpointercapture", (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      dragStart = null;
      pinchStartDist = 0;
    }
  });
  window.addEventListener("blur", clearAllStalePointers);
  document.addEventListener("visibilitychange", clearAllStalePointers);

  // Prevent iOS Safari long-press context menu on canvas
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  // Desktop mouse wheel zoom
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      if (state.view.mode === "planisphere") {
        state.view.zoom = clamp(state.view.zoom * factor, 0.75, 4.0);
        if (state.view.zoom <= 1.05) {
          state.view.panX *= 0.85;
          state.view.panY *= 0.85;
        }
      } else {
        state.view.liveFov = clamp(state.view.liveFov / factor, 28, 105);
        syncARUI();
      }
    },
    { passive: false }
  );
}

/** Bind all UI event listeners */
function setupUIEvents() {
  // Double-click / double-tap in 2D Planisphere moves binocular aiming circle immediately
  canvas.addEventListener("dblclick", (e) => {
    if (state.view.mode === "planisphere" && state.binocular.active && !state.binocular.eyepieceMode) {
      const rect = canvas.getBoundingClientRect();
      const res = renderer.unprojectScreen(e.clientX - rect.left, e.clientY - rect.top);
      if (res) {
        state.binocular.targetAz = res.az;
        state.binocular.targetAlt = clamp(res.alt, 2, 89.5);
        showToast(`雙筒瞄準圈已移至 ${formatCompass(res.az)} · 仰角 ${Math.round(res.alt)}°`);
      }
    }
  });

  // Mode, AR, Search & Binocular toggles
  $("btn-mode").addEventListener("click", toggleViewMode);
  $("btn-ar").addEventListener("click", toggleARCamera);
  $("btn-binoc").addEventListener("click", toggleBinocularMode);
  $("btn-probe-close").addEventListener("click", clearProbe);

  // Unified Learning & Reference Hub + Star-Hopping events
  $("btn-guides").addEventListener("click", () => openLearningHub());
  $("btn-guides-close").addEventListener("click", () => $("guides-modal").classList.add("hidden"));
  $("guides-modal").addEventListener("click", (e) => {
    if (e.target === $("guides-modal")) $("guides-modal").classList.add("hidden");
  });
  $("hub-tabs").querySelectorAll("[data-hub]").forEach((btn) => {
    btn.addEventListener("click", () => openLearningHub(btn.dataset.hub));
  });
  $("quiz-mode-tabs").querySelectorAll("[data-qmode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.guides.quiz.mode = btn.dataset.qmode;
      startNextQuizQuestion();
    });
  });
  $("btn-quiz-next").addEventListener("click", startNextQuizQuestion);
  $("slider-quiz-mag").addEventListener("input", (e) => {
    state.guides.quiz.maxMag = parseFloat(e.target.value) || 5.5;
    renderQuizTab();
  });
  $("btn-log-export").addEventListener("click", () => {
    const json = exportObservingLogJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `localskymap-observing-log-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("已匯出個人觀星日誌 JSON 備份");
  });
  $("btn-log-import").addEventListener("click", () => $("input-log-import").click());
  $("input-log-import").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const res = importObservingLogJson(String(reader.result || ""));
        renderObservingLogTab();
        showToast(`匯入成功：新增 ${res.added} 筆，共 ${res.total} 筆觀測紀錄`);
      } catch (err) {
        showToast(`匯入失敗：${err.message}`);
      }
      e.target.value = "";
    };
    reader.readAsText(file);
  });
  $("btn-handbook-toggle-ruler").addEventListener("click", () => {
    state.options.showHandRuler = !state.options.showHandRuler;
    $("opt-hand-ruler").checked = state.options.showHandRuler;
    renderFieldHandbookTab();
    if (state.options.showHandRuler) {
      $("guides-modal").classList.add("hidden");
      showToast("已於星圖開啟手掌量角尺比例圈（1° / 5° / 10° / 20°）");
    } else {
      showToast("已關閉星圖手掌量角尺比例圈");
    }
  });
  $("btn-open-culture-atlas").addEventListener("click", () => {
    $("cultures-modal").classList.add("hidden");
    openLearningHub("cultures");
  });
  $("select-atlas-culture").addEventListener("change", (e) => {
    state.guides.atlasCultureId = e.target.value;
    renderCultureAtlasTab();
  });
  $("atlas-kind-tabs").querySelectorAll("[data-akind]").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("atlas-kind-tabs").querySelectorAll("[data-akind]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.guides.atlasKind = btn.dataset.akind;
      renderCultureAtlasTab();
    });
  });
  $("input-atlas-filter").addEventListener("input", renderCultureAtlasTab);
  $("cal-year-tabs").querySelectorAll("[data-cyear]").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("cal-year-tabs").querySelectorAll("[data-cyear]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.guides.calYear = parseInt(btn.dataset.cyear, 10) || 2026;
      renderAstroCalendarTab();
    });
  });
  $("select-cal-cat").addEventListener("change", (e) => {
    state.guides.calCat = e.target.value;
    renderAstroCalendarTab();
  });
  $("guides-mode-tabs").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("guides-mode-tabs").querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.guides.mode = btn.dataset.gmode;
      renderGuidesModal();
    });
  });
  $("btn-starhop-close").addEventListener("click", stopStarHopGuide);
  $("btn-starhop-prev").addEventListener("click", () => {
    state.guides.stepIdx = Math.max(0, state.guides.stepIdx - 1);
    updateStarHopBarUI();
  });
  $("btn-starhop-next").addEventListener("click", () => {
    state.guides.stepIdx++;
    updateStarHopBarUI();
  });
  $("btn-starhop-lock").addEventListener("click", () => {
    const resolved = getResolvedActiveStarHop();
    if (!resolved || !resolved.targetNode || resolved.targetNode.ra == null) return;
    const t = resolved.targetNode;
    lockTarget({
      id: t.dsoId ? `dso-${t.dsoId}` : `star-${t.hip}`,
      kind: t.dsoId ? "dso" : "star",
      constId: resolved.targetConstId,
      nameZh: t.labelZh,
      nameEn: t.dsoId || t.labelZh,
      ra: t.ra,
      dec: t.dec,
      mag: t.mag ?? 4,
    });
  });
  $("btn-starhop-iau").addEventListener("click", () => {
    const resolved = getResolvedActiveStarHop();
    if (!resolved || !resolved.targetNode || resolved.targetNode.ra == null) return;
    const t = resolved.targetNode;
    if (resolved.mode === "binoc") {
      state.iau.hopWaypoints = resolved.nodes.filter((n) => n.ra != null).map((n) => ({ ra: n.ra, dec: n.dec, label: n.labelZh }));
      state.iau.hopPlanMode = true;
      state.iau.activeSavedRouteId = "";
    }
    openIAUChart({
      id: t.dsoId ? `dso-${t.dsoId}` : `star-${t.hip}`,
      kind: t.dsoId ? "dso" : "star",
      constId: resolved.targetConstId,
      nameZh: t.labelZh,
      nameEn: t.dsoId || t.labelZh,
      ra: t.ra,
      dec: t.dec,
      mag: t.mag ?? 4,
    });
    syncIAUHopBar();
  });

  // Search Modal events
  $("btn-search").addEventListener("click", () => {
    $("search-modal").classList.remove("hidden");
    renderSearchResults();
    setTimeout(() => $("input-search").focus(), 120);
  });
  $("btn-search-close").addEventListener("click", () => $("search-modal").classList.add("hidden"));
  $("search-modal").addEventListener("click", (e) => {
    if (e.target === $("search-modal")) $("search-modal").classList.add("hidden");
  });
  $("input-search").addEventListener("input", renderSearchResults);
  $("btn-search-clear").addEventListener("click", () => {
    $("input-search").value = "";
    renderSearchResults();
    $("input-search").focus();
  });
  $("search-cat-tabs").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("search-cat-tabs").querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.searchCategory = btn.dataset.cat;
      $("input-search").value = "";
      renderSearchResults();
    });
  });
  $("dso-subfilter-row").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("dso-subfilter-row").querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.dsoSubFilter = btn.dataset.dsofilter;
      renderSearchResults();
    });
  });
  $("sat-subfilter-row").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("sat-subfilter-row").querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.satSubFilter = btn.dataset.satfilter;
      if ((state.satSubFilter === "starlink" || state.satSubFilter === "train") && !state.starlink.all.length) {
        state.options.showStarlink = true;
        $("opt-starlink").checked = true;
        $("starlink-limit-row").classList.remove("hidden");
        refreshStarlink(false);
      }
      renderSearchResults();
    });
  });

  // Locked Target Bar & Detail Sheet Lock / Moon / Jupiter Moons / IAU actions
  $("hud-moon-pill").addEventListener("click", openMoonModal);
  $("btn-locked-track").addEventListener("click", () => toggleCenterTrack());
  $("btn-locked-clear").addEventListener("click", clearLockedTarget);
  $("btn-locked-moon").addEventListener("click", openMoonModal);
  $("btn-locked-jupiter").addEventListener("click", openJupiterModal);
  $("btn-locked-iau").addEventListener("click", () => {
    if (state.lockedTarget) openIAUChart(state.lockedTarget);
  });
  $("btn-locked-detail").addEventListener("click", () => {
    if (!state.lockedTarget) return;
    const lst = lstDeg(getCurrentSkyDate(), state.location.lon);
    const resolved = resolveTargetLive(state.lockedTarget, lst);
    state.selectedObject = resolved;
    renderDetailSheet(resolved, computeCurrentSkyState());
  });
  $("btn-detail-lock").addEventListener("click", () => {
    if (!state.selectedObject) return;
    if (state.lockedTarget && state.lockedTarget.id === state.selectedObject.id) {
      clearLockedTarget();
      $("btn-detail-lock").textContent = "🎯 鎖定引導";
      showToast("已取消目標鎖定");
    } else {
      lockTarget(state.selectedObject);
      $("detail-sheet").classList.add("hidden");
    }
  });
  $("btn-detail-track").addEventListener("click", () => {
    if (!state.selectedObject) return;
    const obj = state.selectedObject;
    $("detail-sheet").classList.add("hidden");
    if (state.iau.open) closeIAUModal();
    toggleCenterTrack(obj);
  });
  $("btn-detail-observe").addEventListener("click", () => {
    const obj = state.selectedObject;
    if (!obj) return;
    const title = obj.nameZh || obj.nameEn || obj.id;
    const res = toggleObservedItem({ id: obj.id, name: title, kind: obj.kind }, { locationName: state.location.name, bortle: state.bortle });
    $("btn-detail-observe").textContent = res.observed ? "✓ 已觀測" : "○ 標記已觀測";
    $("btn-detail-observe").classList.toggle("active", res.observed);
    showToast(res.observed ? `已記錄至觀星日誌：${title}` : `已移除觀測標記：${title}`);
  });
  $("btn-detail-hide-meteor").addEventListener("click", hideMeteorRadiantsLayer);
  $("btn-calev-hide-meteor").addEventListener("click", hideMeteorRadiantsLayer);
  $("btn-calev-close").addEventListener("click", clearActiveCalendarEvent);
  $("btn-calev-now").addEventListener("click", () => {
    clearActiveCalendarEvent();
    $("btn-time-now").click();
  });

  // IAU Floating Star/DSO Inspect Card actions
  $("btn-iau-ic-close").addEventListener("click", () => {
    state.iau.inspectedObj = null;
    renderIAUInspectCard(null);
    drawIAUChart();
  });
  $("btn-iau-ic-lock").addEventListener("click", () => {
    const obj = state.iau.inspectedObj;
    if (!obj) return;
    closeIAUModal();
    lockTarget(obj);
  });
  $("btn-iau-ic-observe").addEventListener("click", () => {
    const obj = state.iau.inspectedObj;
    if (!obj) return;
    const title = obj.nameZh || obj.nameEn || obj.id;
    const res = toggleObservedItem({ id: obj.id, name: title, kind: obj.kind }, { locationName: state.location.name, bortle: state.bortle });
    renderIAUInspectCard(obj);
    showToast(res.observed ? `已記錄至觀星日誌：${title}` : `已移除觀測標記：${title}`);
  });
  $("btn-iau-ic-detail").addEventListener("click", () => {
    const obj = state.iau.inspectedObj;
    if (!obj) return;
    const lst = lstDeg(getCurrentSkyDate(), state.location.lon);
    const hor = raDecToAltAz(obj.ra, obj.dec, state.location.lat, lst, true);
    const enriched = { ...obj, az: hor.az, alt: hor.alt };
    state.selectedObject = enriched;
    renderDetailSheet(enriched, computeCurrentSkyState());
  });
  $("btn-detail-moon").addEventListener("click", () => {
    $("detail-sheet").classList.add("hidden");
    openMoonModal();
  });
  $("btn-detail-jupiter").addEventListener("click", () => {
    $("detail-sheet").classList.add("hidden");
    if (state.selectedObject) lockTarget(state.selectedObject);
    openJupiterModal();
  });
  $("btn-detail-iau").addEventListener("click", () => {
    if (!state.selectedObject) return;
    $("detail-sheet").classList.add("hidden");
    openIAUChart(state.selectedObject);
  });

  // Jupiter Galilean Moons Observatory Modal events
  const closeJupiterModal = () => {
    state.jupiter.open = false;
    state.jupiter.playing = false;
    $("jupiter-modal").classList.add("hidden");
    clearAllStalePointers();
  };
  $("btn-jup-close").addEventListener("click", closeJupiterModal);
  $("jupiter-modal").addEventListener("click", (e) => {
    if (e.target === $("jupiter-modal")) closeJupiterModal();
  });
  $("slider-jup-hours").addEventListener("input", (e) => {
    state.jupiter.playing = false;
    $("btn-jup-play").textContent = "▶ 播放運行";
    state.jupiter.offsetHours = parseFloat(e.target.value);
    drawJupiterModal();
  });
  $("btn-jup-now").addEventListener("click", () => {
    state.jupiter.playing = false;
    $("btn-jup-play").textContent = "▶ 播放運行";
    state.jupiter.baseMs = Date.now();
    state.jupiter.offsetHours = 0;
    $("slider-jup-hours").value = "0";
    drawJupiterModal();
  });
  $("btn-jup-play").addEventListener("click", () => {
    state.jupiter.playing = !state.jupiter.playing;
    $("btn-jup-play").textContent = state.jupiter.playing ? "⏸ 暫停" : "▶ 播放運行";
  });
  $("btn-jup-invert").addEventListener("click", () => {
    state.jupiter.inverted = !state.jupiter.inverted;
    $("btn-jup-invert").textContent = state.jupiter.inverted ? "倒像（望遠鏡）" : "正像";
    drawJupiterModal();
  });
  $("btn-jup-sync-sky").addEventListener("click", () => {
    const targetMs = state.jupiter.baseMs + state.jupiter.offsetHours * 3600000;
    closeJupiterModal();
    jumpSkyToMs(targetMs, "主星圖已同步至木星衛星時刻");
  });

  // Moon Phase Observatory & Bilingual Lunar Atlas Modal events
  $("btn-moon-close").addEventListener("click", closeMoonModal);
  $("moon-modal").addEventListener("click", (e) => {
    if (e.target === $("moon-modal")) closeMoonModal();
  });
  $("input-moon-search").addEventListener("input", renderMoonFeatureSearch);
  $("select-moon-cat").addEventListener("change", (e) => {
    state.moonAtlas.categoryFilter = e.target.value;
    drawMoonModal();
  });
  $("moon-tier-filters").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("moon-tier-filters").querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.moonAtlas.tierFilter = parseInt(btn.dataset.tier, 10) || 0;
      drawMoonModal();
    });
  });
  $("btn-moon-orient").addEventListener("click", () => {
    const order = ["upright", "mirror", "inverted"];
    state.moonAtlas.orientMode = order[(order.indexOf(state.moonAtlas.orientMode) + 1) % order.length];
    if (state.moonAtlas.selectedFeature) {
      moonAtlasRenderer.focusFeature(state.moonAtlas.selectedFeature, state.moonAtlas.orientMode);
    }
    drawMoonModal();
  });
  $("btn-moon-zoom-in").addEventListener("click", () => {
    moonAtlasRenderer.zoom = clamp(moonAtlasRenderer.zoom * 1.35, 1.0, 5.0);
    drawMoonModal();
  });
  $("btn-moon-zoom-out").addEventListener("click", () => {
    moonAtlasRenderer.zoom = clamp(moonAtlasRenderer.zoom / 1.35, 1.0, 5.0);
    drawMoonModal();
  });
  $("btn-moon-zoom-reset").addEventListener("click", () => {
    moonAtlasRenderer.resetView();
    drawMoonModal();
  });
  $("btn-moon-fc-close").addEventListener("click", () => {
    state.moonAtlas.selectedFeature = null;
    $("moon-feature-card").classList.add("hidden");
    drawMoonModal();
  });
  $("btn-moon-observe").addEventListener("click", () => {
    const f = state.moonAtlas.selectedFeature;
    if (!f) return;
    const title = formatLunarFeatureName(f, state.options.labelLang);
    const res = toggleObservedItem({ id: `moon-${f.en}`, name: title, kind: "moon_feature" }, { locationName: state.location.name, bortle: state.bortle });
    $("btn-moon-observe").textContent = res.observed ? "✓ 已觀測此月面地標" : "○ 標記已觀測";
    $("btn-moon-observe").classList.toggle("accent", res.observed);
    showToast(res.observed ? `已記錄月面觀測：${title}` : `已移除月面觀測標記：${title}`);
  });
  $("moon-bottom-tabs").querySelectorAll("[data-mtab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("moon-bottom-tabs").querySelectorAll("[data-mtab]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const tab = btn.dataset.mtab;
      $("moon-tab-time").classList.toggle("active", tab === "time");
      $("moon-tab-cal").classList.toggle("active", tab === "cal");
      if (tab === "cal") renderMoonCalendar();
      requestAnimationFrame(drawMoonModal);
    });
  });
  $("slider-moon-days").addEventListener("input", (e) => {
    state.moonAtlas.playing = false;
    $("btn-moon-play").textContent = "▶ 播放月相";
    state.moonAtlas.offsetDays = parseFloat(e.target.value);
    drawMoonModal();
  });
  $("btn-moon-today").addEventListener("click", () => {
    state.moonAtlas.playing = false;
    $("btn-moon-play").textContent = "▶ 播放月相";
    const now = new Date();
    state.moonAtlas.baseMs = now.getTime();
    state.moonAtlas.offsetDays = 0;
    state.moonAtlas.calYear = now.getFullYear();
    state.moonAtlas.calMonth0 = now.getMonth();
    $("slider-moon-days").value = "0";
    drawMoonModal();
    renderMoonCalendar();
  });
  $("btn-moon-play").addEventListener("click", () => {
    state.moonAtlas.playing = !state.moonAtlas.playing;
    $("btn-moon-play").textContent = state.moonAtlas.playing ? "⏸ 暫停" : "▶ 播放月相";
  });
  $("btn-moon-sync-sky").addEventListener("click", () => {
    const targetMs = getMoonModalDate().getTime();
    closeMoonModal();
    jumpSkyToMs(targetMs, "主星圖已同步至所選月相日期");
  });
  $("btn-moon-cal-prev").addEventListener("click", () => {
    state.moonAtlas.calMonth0--;
    if (state.moonAtlas.calMonth0 < 0) {
      state.moonAtlas.calMonth0 = 11;
      state.moonAtlas.calYear--;
    }
    renderMoonCalendar();
  });
  $("btn-moon-cal-next").addEventListener("click", () => {
    state.moonAtlas.calMonth0++;
    if (state.moonAtlas.calMonth0 > 11) {
      state.moonAtlas.calMonth0 = 0;
      state.moonAtlas.calYear++;
    }
    renderMoonCalendar();
  });
  $("btn-vis-jump").addEventListener("click", () => {
    if (visJumpMs == null) return;
    const targetDt = new Date(visJumpMs);
    state.useLiveClock = false;
    state.isPlayingTime = false;
    state.timeAnchorMs = visJumpMs;
    state.timeOffsetMin = 0;
    $("slider-time").value = "0";
    state.lastEphemerisKey = "";
    syncTimeUI(targetDt);
    if (state.selectedObject) {
      const lst = lstDeg(targetDt, state.location.lon);
      const updated = resolveTargetLive(state.selectedObject, lst);
      state.selectedObject = updated;
      renderDetailSheet(updated, computeCurrentSkyState());
    }
    showToast(`時間軸已跳至 ${formatReadableTime(targetDt)}`);
  });

  // IAU Finder Chart Modal events (all exit paths use unified closeIAUModal for iOS safety)
  $("btn-iau-close").addEventListener("click", closeIAUModal);
  $("iau-modal").addEventListener("click", (e) => {
    if (e.target === $("iau-modal")) closeIAUModal();
  });
  $("btn-iau-fullscreen").addEventListener("click", () => {
    setIAUFullscreen(!state.iau.fullscreen);
  });
  $("select-iau-culture").addEventListener("change", async (e) => {
    const id = e.target.value;
    state.iau.compareCultureId = id;
    if (id === "none") state.iau.showWesternLines = true;
    syncIAUToolbar();
    if (id !== "none") {
      await ensureCultureLoaded(id);
    }
    drawIAUChart();
  });
  $("btn-iau-western-toggle").addEventListener("click", () => {
    state.iau.showWesternLines = !state.iau.showWesternLines;
    syncIAUToolbar();
    drawIAUChart();
  });
  $("btn-iau-dyn-master").addEventListener("click", () => {
    state.iau.dynEnabled = !state.iau.dynEnabled;
    syncIAUToolbar();
    drawIAUChart();
  });
  $("btn-iau-dyn-solar").addEventListener("click", () => {
    if (!state.iau.dynEnabled) state.iau.dynEnabled = true;
    state.iau.dynSolar = !state.iau.dynSolar;
    syncIAUToolbar();
    drawIAUChart();
  });
  $("btn-iau-dyn-track").addEventListener("click", () => {
    if (!state.iau.dynEnabled) state.iau.dynEnabled = true;
    state.iau.dynTracks = !state.iau.dynTracks;
    syncIAUToolbar();
    drawIAUChart();
  });
  $("btn-iau-dyn-meteor").addEventListener("click", () => {
    if (!state.iau.dynEnabled) state.iau.dynEnabled = true;
    state.iau.dynMeteors = !state.iau.dynMeteors;
    syncIAUToolbar();
    drawIAUChart();
  });
  $("btn-iau-dyn-sat").addEventListener("click", () => {
    if (!state.iau.dynEnabled) state.iau.dynEnabled = true;
    state.iau.dynSatellites = !state.iau.dynSatellites;
    syncIAUToolbar();
    if (state.iau.dynSatellites && !state.satellites.list.length) {
      showToast("正在同步 CelesTrak 人造衛星即時軌道…", 2200);
      refreshSatellites(false).then(() => {
        if (state.iau.open) drawIAUChart();
      });
    }
    drawIAUChart();
  });
  $("btn-iau-dyn-comet").addEventListener("click", () => {
    if (!state.iau.dynEnabled) state.iau.dynEnabled = true;
    state.iau.dynComets = !state.iau.dynComets;
    syncIAUToolbar();
    drawIAUChart();
  });
  $("btn-iau-ecliptic").addEventListener("click", () => {
    state.iau.showEcliptic = !state.iau.showEcliptic;
    try { localStorage.setItem("localskymap_iau_ecliptic", state.iau.showEcliptic ? "1" : "0"); } catch { /* ignore */ }
    syncIAUToolbar();
    drawIAUChart();
  });
  window.addEventListener("resize", () => {
    if (state.iau.open) requestAnimationFrame(drawIAUChart);
    if (locationMapPicker && !$("location-modal").classList.contains("hidden")) {
      locationMapPicker.scheduleRender();
    }
  });
  $("btn-iau-theme").addEventListener("click", () => {
    const order = ["light", "dark", "night-vision"];
    const next = order[(order.indexOf(state.iau.theme) + 1) % order.length];
    state.iau.theme = next;
    syncIAUToolbar();
    drawIAUChart();
  });
  $("btn-iau-binoc").addEventListener("click", () => {
    state.iau.showBinoc = !state.iau.showBinoc;
    if (state.iau.showBinoc) {
      ensureDeepStarsLoaded();
    }
    syncIAUToolbar();
    drawIAUChart();
  });
  $("btn-iau-plan-hop").addEventListener("click", () => {
    state.iau.hopPlanMode = !state.iau.hopPlanMode;
    if (state.iau.hopPlanMode) {
      ensureDeepStarsLoaded();
      showToast("已開啟跳星規劃：輕點星圖依序放下雙筒視野圈（① → ② → ③）", 2800);
    }
    syncIAUHopBar();
    drawIAUChart();
    requestAnimationFrame(drawIAUChart);
  });
  $("btn-iau-hop-undo").addEventListener("click", () => {
    if (!state.iau.hopWaypoints.length) return;
    state.iau.hopWaypoints.pop();
    state.iau.activeSavedRouteId = "";
    syncIAUHopBar();
    drawIAUChart();
  });
  $("btn-iau-hop-clear").addEventListener("click", () => {
    state.iau.hopWaypoints = [];
    state.iau.activeSavedRouteId = "";
    syncIAUHopBar();
    drawIAUChart();
  });
  $("btn-iau-hop-save").addEventListener("click", () => {
    if (state.iau.hopWaypoints.length < 2) {
      showToast("請最少放置 2 個雙筒視野圈先可儲存路線");
      return;
    }
    const defaultName = `${state.iau.target ? state.iau.target.nameZh : "自訂"} 跳星 (${state.binocular.mag}×${state.binocular.apertureMm})`;
    const route = {
      id: `route_${Date.now()}`,
      name: defaultName,
      hostConId: iauRenderer.hostConId || "",
      centerRa: iauRenderer.centerRa,
      centerDec: iauRenderer.centerDec,
      tfovDeg: state.binocular.tfovDeg,
      waypoints: state.iau.hopWaypoints.map((w) => ({ ra: w.ra, dec: w.dec })),
    };
    saveHopRoute(route);
    state.iau.activeSavedRouteId = route.id;
    syncIAUHopBar();
    showToast(`已儲存跳星路線「${route.name}」`);
  });
  $("select-iau-saved-routes").addEventListener("change", (e) => {
    const id = e.target.value;
    state.iau.activeSavedRouteId = id;
    if (!id) {
      syncIAUHopBar();
      return;
    }
    const found = loadSavedHopRoutes().find((r) => r.id === id);
    if (found && Array.isArray(found.waypoints)) {
      state.iau.hopWaypoints = found.waypoints.map((w) => ({ ra: w.ra, dec: w.dec }));
      if (typeof found.centerRa === "number" && typeof found.centerDec === "number") {
        iauRenderer.centerRa = found.centerRa;
        iauRenderer.centerDec = found.centerDec;
      }
      syncIAUHopBar();
      drawIAUChart();
      showToast(`已載入路線「${found.name}」`);
    }
  });
  $("btn-iau-hop-del").addEventListener("click", () => {
    if (!state.iau.activeSavedRouteId) return;
    deleteHopRoute(state.iau.activeSavedRouteId);
    state.iau.activeSavedRouteId = "";
    syncIAUHopBar();
    showToast("已刪除此已存路線");
  });
  $("btn-iau-align-sky").addEventListener("click", () => {
    const dt = getCurrentSkyDate();
    const lst = lstDeg(dt, state.location.lon);
    const q = parallacticAngleDeg(iauRenderer.centerRa, iauRenderer.centerDec, state.location.lat, lst);
    iauRenderer.setRotation(q);
    syncIAUToolbar();
    drawIAUChart();
    const qInt = Math.round(iauRenderer.rotationDeg);
    showToast(`已依目前地點與時間對齊夜空傾角（視差角 ${qInt > 0 ? "+" : ""}${qInt}°）`, 2400);
  });
  $("btn-iau-rot-180").addEventListener("click", () => {
    iauRenderer.setRotation(iauRenderer.rotationDeg + 180);
    syncIAUToolbar();
    drawIAUChart();
  });
  $("btn-iau-rot-reset").addEventListener("click", () => {
    iauRenderer.setRotation(0);
    syncIAUToolbar();
    drawIAUChart();
  });
  $("btn-iau-zoom-in").addEventListener("click", () => {
    iauRenderer.zoom = clamp(iauRenderer.zoom * 1.35, 0.65, 5.0);
    drawIAUChart();
  });
  $("btn-iau-zoom-out").addEventListener("click", () => {
    iauRenderer.zoom = clamp(iauRenderer.zoom / 1.35, 0.65, 5.0);
    drawIAUChart();
  });
  $("btn-iau-zoom-reset").addEventListener("click", () => {
    if (state.iau.target) iauRenderer.focusTarget(state.iau.target, state.catalogs.constellationBounds);
    state.iau.filterMode = "mag";
    state.iau.maxMagFilter = 6.8;
    state.iau.syncEnv = false;
    syncIAUToolbar();
    drawIAUChart();
  });
  $("btn-iau-filter-mode").addEventListener("click", () => {
    state.iau.filterMode = state.iau.filterMode === "mag" ? "bortle" : "mag";
    state.iau.syncEnv = false;
    if (state.iau.filterMode === "bortle") {
      state.iau.bortleFilter = clamp(Math.round(state.bortle * 2) / 2, 1.0, 9.0);
    }
    syncIAUToolbar();
    drawIAUChart();
  });
  $("slider-iau-mag").addEventListener("input", (e) => {
    const val = parseFloat(e.target.value);
    if (state.iau.filterMode === "bortle") {
      state.iau.bortleFilter = val;
    } else {
      state.iau.maxMagFilter = val;
    }
    state.iau.syncEnv = false;
    syncIAUToolbar();
    drawIAUChart();
  });
  $("btn-iau-sync-env").addEventListener("click", () => {
    if (state.iau.syncEnv) {
      state.iau.syncEnv = false;
      if (state.iau.filterMode === "bortle") {
        state.iau.bortleFilter = 1.0;
      } else {
        state.iau.maxMagFilter = state.iau.showBinoc ? 8.5 : 6.8;
      }
      syncIAUToolbar();
      drawIAUChart();
      showToast("IAU 尋星圖已還原暗空全部星等");
      return;
    }
    const sky = computeCurrentSkyState();
    state.iau.syncEnv = true;
    if (state.iau.filterMode === "bortle") {
      state.iau.bortleFilter = clamp(Math.round(state.bortle * 2) / 2, 1.0, 9.0);
      syncIAUToolbar();
      drawIAUChart();
      showToast(`IAU 尋星圖已同步目前位置：Bortle ${state.iau.bortleFilter.toFixed(1)}`);
      return;
    }
    const envLim = clamp(Math.round(sky.zenithNelm * 2) / 2, 1.0, 6.8);
    state.iau.maxMagFilter = envLim;
    syncIAUToolbar();
    drawIAUChart();
    const tags = [`Bortle ${state.bortle.toFixed(1)}`];
    if (sky.useHaze) tags.push(`煙霞k=${sky.effectiveKv.toFixed(2)}`);
    if (sky.useCloud) tags.push("雲層");
    showToast(`IAU 尋星圖已模擬目前環境：≤ ${envLim.toFixed(1)} 等（${tags.join("＋")}）`);
  });

  // Real-Time Weather Modal events
  $("hud-weather-pill").addEventListener("click", () => {
    state.weather.modalOpen = true;
    $("weather-modal").classList.remove("hidden");
    renderWeatherModal();
    if (!state.weather.data && !state.weather.loading) {
      refreshWeather(false);
    }
  });
  $("btn-weather-close").addEventListener("click", () => {
    state.weather.modalOpen = false;
    $("weather-modal").classList.add("hidden");
  });
  $("weather-modal").addEventListener("click", (e) => {
    if (e.target === $("weather-modal")) {
      state.weather.modalOpen = false;
      $("weather-modal").classList.add("hidden");
    }
  });
  $("btn-weather-refresh").addEventListener("click", () => {
    refreshWeather(true);
    showToast("正在重新整理實時天氣與預報…");
  });
  $("btn-iau-lock").addEventListener("click", () => {
    const tgt = state.iau.target;
    closeIAUModal({ keepSatJump: Boolean(tgt && tgt.kind === "satellite") });
    if (tgt) lockTarget(tgt);
  });

  // Binocular UI controls
  $("btn-binoc-eyepiece").addEventListener("click", toggleBinocularEyepiece);
  $("btn-binoc-targets").addEventListener("click", openBinocTargetsModal);
  $("btn-binoc-targets-close").addEventListener("click", () => $("binoc-targets-modal").classList.add("hidden"));
  $("binoc-targets-modal").addEventListener("click", (e) => {
    if (e.target === $("binoc-targets-modal")) $("binoc-targets-modal").classList.add("hidden");
  });

  $("binoc-presets-row").querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = BINOCULAR_PRESETS.find((p) => p.id === btn.dataset.preset);
      if (!preset) return;
      state.binocular.presetId = preset.id;
      state.binocular.mag = preset.mag;
      state.binocular.apertureMm = preset.apertureMm;
      state.binocular.tfovDeg = preset.tfovDeg;
      $("binoc-custom-box").classList.add("hidden");
      $("btn-binoc-custom-toggle").classList.remove("active");
      if (!state.binocular.active) {
        state.binocular.active = true;
        ensureDeepStarsLoaded();
      }
      syncBinocUI();
    });
  });

  $("btn-binoc-custom-toggle").addEventListener("click", () => {
    const box = $("binoc-custom-box");
    const isHidden = box.classList.toggle("hidden");
    $("btn-binoc-custom-toggle").classList.toggle("active", !isHidden);
  });

  const applyCustomBinoc = () => {
    state.binocular.presetId = "custom";
    state.binocular.mag = clamp(parseFloat($("input-binoc-mag").value) || 10, 2, 40);
    state.binocular.apertureMm = clamp(parseFloat($("input-binoc-ap").value) || 50, 20, 150);
    state.binocular.tfovDeg = clamp(parseFloat($("input-binoc-tfov").value) || 6.5, 1.5, 12);
    if (!state.binocular.active) {
      state.binocular.active = true;
      ensureDeepStarsLoaded();
    }
    syncBinocUI();
  };
  $("input-binoc-mag").addEventListener("change", applyCustomBinoc);
  $("input-binoc-ap").addEventListener("change", applyCustomBinoc);
  $("input-binoc-tfov").addEventListener("change", applyCustomBinoc);

  // AR Reference-Point Calibration controls
  $("btn-ref-calib").addEventListener("click", openRefCalibModal);
  $("btn-ref-clear-all").addEventListener("click", () => {
    resetARCalibration({ silent: false });
    openRefCalibModal();
  });
  $("btn-ref-modal-close").addEventListener("click", () => $("ref-calib-modal").classList.add("hidden"));
  $("ref-calib-modal").addEventListener("click", (e) => {
    if (e.target === $("ref-calib-modal")) $("ref-calib-modal").classList.add("hidden");
  });
  $("btn-ref-confirm").addEventListener("click", confirmRefLock);
  $("btn-ref-cancel").addEventListener("click", cancelRefLock);

  $("toggle-ar-landmarks").addEventListener("click", () => {
    state.options.showArLandmarks = !state.options.showArLandmarks;
    $("toggle-ar-landmarks").classList.toggle("active", state.options.showArLandmarks);
  });

  $("btn-fetch-osm").addEventListener("click", async () => {
    const msg = $("osm-status-msg");
    msg.textContent = "正在連線 OpenStreetMap 查詢方圓 20 km 內山峰、燈塔與高塔…";
    try {
      const items = await fetchNearbyOSMLandmarks(state.location.lat, state.location.lon, 20);
      state.osmLandmarks = items;
      refreshNearbyLandmarks();
      msg.textContent = `查詢成功：已載入 ${items.length} 個 OpenStreetMap 附近地標（已本機快取）。`;
      openRefCalibModal();
    } catch (err) {
      msg.textContent = err.message;
    }
  });

  // AR calibration & blending sliders
  $("slider-ar-opacity").addEventListener("input", (e) => {
    state.options.arSkyOpacity = parseFloat(e.target.value) / 100;
    syncARUI();
  });
  $("slider-ar-az").addEventListener("input", (e) => {
    state.ar.azOffsetDeg = parseFloat(e.target.value);
    syncARUI();
  });
  $("slider-ar-alt").addEventListener("input", (e) => {
    state.ar.altOffsetDeg = parseFloat(e.target.value);
    syncARUI();
  });
  $("slider-ar-fov").addEventListener("input", (e) => {
    state.view.liveFov = parseFloat(e.target.value);
    syncARUI();
  });
  $("btn-ar-reset").addEventListener("click", () => {
    resetARCalibration({ silent: true });
    state.view.liveFov = state.options.arCameraActive ? 64 : 68;
    state.options.arSkyOpacity = 0.2;
    syncARUI();
    showToast("已重置 AR 多點 3D 校正、微調偏移與鏡頭視角");
  });

  // Night Vision toggle
  $("btn-night-vision").addEventListener("click", () => {
    state.options.nightVision = !state.options.nightVision;
    document.body.dataset.nightVision = String(state.options.nightVision);
    $("btn-night-vision").classList.toggle("active", state.options.nightVision);
    $("meta-theme-color").setAttribute("content", state.options.nightVision ? "#080101" : "#040711");
    syncWeatherPill();
    if (locationMapPicker) locationMapPicker.setNightVision(state.options.nightVision);
    if (state.weather.modalOpen) renderWeatherModal();
    showToast(state.options.nightVision ? "已開啟紅光夜視模式（保護暗視力）" : "已關閉紅光夜視模式");
  });

  // Recenter / North-Up
  $("btn-recenter").addEventListener("click", () => {
    if (state.view.mode === "planisphere") {
      state.view.zoom = 1.0;
      state.view.panX = 0;
      state.view.panY = 0;
      state.view.rotationDeg = 0;
      showToast("星盤已重置為正北朝上");
    } else {
      state.view.liveFov = state.options.arCameraActive ? 64 : 68;
      state.view.liveRoll = 0;
      if (!orientationCtrl.active) {
        orientationCtrl.start().then((res) => {
          if (res.ok) {
            $("live-sensor-badge").textContent = state.options.arCameraActive
              ? "AR 相機＋陀螺儀即時追蹤中"
              : "指南針＋陀螺儀即時追蹤中";
          }
        });
      } else {
        orientationCtrl.recalibrateHeading();
        $("live-sensor-badge").textContent = "請暫放水平校準磁北";
        showToast("已重設磁北校準：請暫放水平完成對北");
      }
    }
  });

  // Dock tab switch & collapse
  document.querySelectorAll(".dock-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".dock-tab").forEach((b) => {
        b.classList.remove("active");
        b.setAttribute("aria-selected", "false");
      });
      document.querySelectorAll(".dock-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
      $(`panel-${btn.dataset.tab}`).classList.add("active");
      $("bottom-dock").classList.remove("collapsed");
    });
  });

  $("btn-dock-collapse").addEventListener("click", () => {
    $("bottom-dock").classList.toggle("collapsed");
  });

  // Bortle Slider & Auto Reset
  $("slider-bortle").addEventListener("input", (e) => {
    state.bortle = parseFloat(e.target.value);
    state.bortleManualOverride = true;
    syncBortleUI();
  });

  $("btn-bortle-auto").addEventListener("click", () => {
    state.bortleManualOverride = false;
    state.bortle = state.autoBortle;
    syncBortleUI();
    showToast(`已套用此位置離線估算：Bortle ${state.autoBortle.toFixed(1)}`);
  });

  // Physics toggles
  $("toggle-realistic").addEventListener("click", () => {
    state.realisticMode = !state.realisticMode;
    syncBortleUI();
  });
  $("toggle-atm").addEventListener("click", () => {
    state.includeAtmosphere = !state.includeAtmosphere;
    syncBortleUI();
  });
  $("toggle-moonsun").addEventListener("click", () => {
    state.includeMoonSun = !state.includeMoonSun;
    syncBortleUI();
  });
  $("toggle-haze-effect").addEventListener("click", toggleHazeSkyEffect);
  $("toggle-cloud-effect").addEventListener("click", toggleCloudSkyEffect);

  // Time Travel controls
  $("btn-time-mode-hours").addEventListener("click", () => setTimeMode("hours"));
  $("btn-time-mode-days").addEventListener("click", () => setTimeMode("days"));
  $("btn-time-prev-day").addEventListener("click", () => stepTimeByDays(-1));
  $("btn-time-next-day").addEventListener("click", () => stepTimeByDays(1));

  $("slider-time").addEventListener("input", (e) => {
    if (state.useLiveClock) {
      state.timeAnchorMs = Date.now();
      state.useLiveClock = false;
    }
    state.isPlayingTime = false;
    state.timeDayPlayAccum = 0;
    const rawVal = parseFloat(e.target.value);
    state.timeOffsetMin = state.timeMode === "days" ? Math.round(rawVal) * 1440 : rawVal;
    syncTimeUI(getCurrentSkyDate());
  });

  $("btn-time-now").addEventListener("click", () => {
    clearActiveCalendarEvent();
    state.useLiveClock = true;
    state.isPlayingTime = false;
    state.timeOffsetMin = 0;
    state.timeAnchorMs = Date.now();
    $("slider-time").value = "0";
    syncTimeUI(getCurrentSkyDate());
    showToast("已回到目前即時時間");
  });

  const jumpToTonightDark = () => {
    const darkDate = findTonightDarkTime(new Date(), state.location.lat, state.location.lon);
    state.useLiveClock = false;
    state.isPlayingTime = false;
    state.timeAnchorMs = darkDate.getTime();
    state.timeOffsetMin = 0;
    $("slider-time").value = "0";
    $("sky-banner").classList.add("hidden");
    syncTimeUI(darkDate);
    showToast(`已跳至天文全黑時段（${formatReadableTime(darkDate)}）`);
  };

  $("btn-time-dark").addEventListener("click", jumpToTonightDark);
  $("sky-banner-action").addEventListener("click", jumpToTonightDark);
  $("sky-banner-close").addEventListener("click", () => {
    state.bannerDismissed = true;
    $("sky-banner").classList.add("hidden");
  });

  $("btn-time-play").addEventListener("click", () => {
    if (!state.isPlayingTime && state.useLiveClock) {
      state.timeAnchorMs = Date.now();
      state.timeOffsetMin = 0;
      state.useLiveClock = false;
    }
    state.isPlayingTime = !state.isPlayingTime;
    syncTimeUI(getCurrentSkyDate());
  });

  $("input-datetime").addEventListener("change", (e) => {
    if (!e.target.value) return;
    const picked = new Date(e.target.value);
    if (Number.isNaN(picked.getTime())) return;
    state.useLiveClock = false;
    state.isPlayingTime = false;
    state.timeAnchorMs = picked.getTime();
    state.timeOffsetMin = 0;
    $("slider-time").value = "0";
    syncTimeUI(picked);
  });

  // Detail Sheet close
  $("btn-detail-close").addEventListener("click", () => {
    state.selectedObject = null;
    renderDetailSheet(null);
  });

  // Location Modal & Interactive Map Picker
  locationMapPicker = new LocationMapPicker($("location-map-canvas"), {
    onSelect: (sel) => updateMapPickedCard(sel),
  });

  $("loc-mode-tabs").querySelectorAll("[data-loc-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("loc-mode-tabs").querySelectorAll("[data-loc-tab]").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".loc-tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $(`loc-tab-${btn.dataset.locTab}`).classList.add("active");
      if (btn.dataset.locTab === "map") {
        locationMapPicker.scheduleRender();
      }
    });
  });

  $("btn-location").addEventListener("click", () => {
    if (!state.proUnlocked) return;
    $("location-modal").classList.remove("hidden");
    const est = estimateBortleOffline(state.location.lat, state.location.lon);
    locationMapPicker.setLocation(state.location.lat, state.location.lon, state.location.name, 10.6);
    updateMapPickedCard({
      lat: state.location.lat,
      lon: state.location.lon,
      name: state.location.name,
      bortle: est.bortle,
      nearestName: est.nearestName,
    });
    requestAnimationFrame(() => locationMapPicker.render());
  });
  $("btn-loc-close").addEventListener("click", () => {
    $("location-modal").classList.add("hidden");
  });
  $("location-modal").addEventListener("click", (e) => {
    if (e.target === $("location-modal")) $("location-modal").classList.add("hidden");
  });

  $("btn-map-zoom-in").addEventListener("click", () => locationMapPicker.zoomBy(1.0));
  $("btn-map-zoom-out").addEventListener("click", () => locationMapPicker.zoomBy(-1.0));
  $("btn-map-gps").addEventListener("click", async () => {
    showToast("正在取得 GPS 座標…");
    try {
      const pos = await requestGPSLocation();
      const est = estimateBortleOffline(pos.lat, pos.lon);
      const label = est.nearestName ? `目前位置（${est.nearestName}附近）` : "目前 GPS 位置";
      locationMapPicker.setLocation(pos.lat, pos.lon, label, 12.2);
      updateMapPickedCard({ lat: pos.lat, lon: pos.lon, name: label, bortle: est.bortle, nearestName: est.nearestName });
      showToast(`地圖已移動至 GPS 位置（估算 B${est.bortle.toFixed(1)}）`);
    } catch (err) {
      showToast(err.message);
    }
  });
  $("btn-map-apply").addEventListener("click", () => {
    const sel = state.mapPicked;
    if (!sel) return;
    state.bortleManualOverride = false;
    applyLocation(sel.lat, sel.lon, sel.name, false);
    $("location-modal").classList.add("hidden");
    showToast(`已切換至 ${sel.name}（估算 Bortle ${sel.bortle.toFixed(1)}）`);
  });

  $("btn-use-gps").addEventListener("click", async () => {
    const msg = $("gps-status-msg");
    msg.textContent = "正在取得 GPS 定位…";
    try {
      const pos = await requestGPSLocation();
      state.bortleManualOverride = false;
      const est = estimateBortleOffline(pos.lat, pos.lon);
      const label = est.nearestName ? `目前位置（${est.nearestName}附近）` : "目前 GPS 位置";
      applyLocation(pos.lat, pos.lon, label, true, pos.altitude);
      msg.textContent = `定位成功：${pos.lat.toFixed(4)}°N, ${pos.lon.toFixed(4)}°E（估算 Bortle ${est.bortle.toFixed(1)}）`;
      setTimeout(() => $("location-modal").classList.add("hidden"), 700);
      showToast(`已定位並自動套用 Bortle ${est.bortle.toFixed(1)}`);
    } catch (err) {
      msg.textContent = err.message;
    }
  });

  $("custom-coord-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const lat = parseFloat($("input-lat").value);
    const lon = parseFloat($("input-lon").value);
    if (Number.isNaN(lat) || Number.isNaN(lon)) return;
    state.bortleManualOverride = false;
    applyLocation(clamp(lat, -90, 90), clamp(lon, -180, 180), `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`, false);
    $("location-modal").classList.add("hidden");
    showToast(`已套用自訂座標（估算 Bortle ${state.autoBortle.toFixed(1)}）`);
  });

  // Layers Modal & Sky Culture Selection / Dual Comparison
  $("btn-layers").addEventListener("click", () => {
    syncCultureUI();
    updateStarlinkStatusHint();
    $("layers-modal").classList.remove("hidden");
  });
  $("btn-layers-close").addEventListener("click", () => $("layers-modal").classList.add("hidden"));
  $("layers-modal").addEventListener("click", (e) => {
    if (e.target === $("layers-modal")) $("layers-modal").classList.add("hidden");
  });

  $("select-primary-culture").addEventListener("change", async (e) => {
    const id = e.target.value;
    state.cultures.primaryId = id;
    if (state.cultures.compareId === id) state.cultures.compareId = "none";
    syncCultureUI();
    await ensureCultureLoaded(id);
    const meta = getCultureMeta(id);
    showToast(`主星圖已切換為：${meta ? meta.zh : id}`);
  });

  $("select-compare-culture").addEventListener("change", async (e) => {
    const id = e.target.value;
    state.cultures.compareId = id;
    syncCultureUI();
    if (id !== "none") {
      await ensureCultureLoaded(id);
      const pm = getCultureMeta(state.cultures.primaryId);
      const cm = getCultureMeta(id);
      showToast(`已開啟雙星圖對比：${pm?.zh || ""}（藍）× ${cm?.zh || ""}（金）`);
    } else {
      showToast("已關閉雙星圖對比");
    }
  });

  $("btn-compare-swap").addEventListener("click", async () => {
    if (state.cultures.compareId === "none") return;
    const prevPri = state.cultures.primaryId;
    state.cultures.primaryId = state.cultures.compareId;
    state.cultures.compareId = prevPri;
    syncCultureUI();
    await Promise.all([
      ensureCultureLoaded(state.cultures.primaryId),
      ensureCultureLoaded(state.cultures.compareId),
    ]);
    showToast("已互換主星圖與對比星圖");
  });

  $("btn-compare-close").addEventListener("click", () => {
    state.cultures.compareId = "none";
    syncCultureUI();
    showToast("已關閉雙星圖對比");
  });

  // Dedicated Sky Culture Selection Manager Modal
  $("btn-manage-cultures").addEventListener("click", () => {
    renderCulturesManagerModal();
    $("cultures-modal").classList.remove("hidden");
  });
  const closeCulturesModal = () => {
    $("cultures-modal").classList.add("hidden");
    syncCultureUI();
    preloadEnabledCultures();
    ensureCultureLoaded(state.cultures.primaryId);
    if (state.cultures.compareId !== "none") ensureCultureLoaded(state.cultures.compareId);
  };
  $("btn-cultures-close").addEventListener("click", closeCulturesModal);
  $("btn-cultures-done").addEventListener("click", closeCulturesModal);
  $("cultures-modal").addEventListener("click", (e) => {
    if (e.target === $("cultures-modal")) closeCulturesModal();
  });
  $("btn-cultures-default").addEventListener("click", () => {
    state.cultures.enabledIds = ["western", "chinese"];
    syncCultureUI();
    renderCulturesManagerModal();
    showToast("已還原預設：西方現代 IAU ＋ 中國傳統星官");
  });
  $("btn-cultures-all").addEventListener("click", () => {
    state.cultures.enabledIds = state.cultures.manifest.map((m) => m.id);
    syncCultureUI();
    renderCulturesManagerModal();
    showToast(`已啟用全部 ${state.cultures.enabledIds.length} 套世界星圖文化`);
  });

  $("lang-segmented").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("lang-segmented").querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.options.labelLang = btn.dataset.lang;
    });
  });

  $("opt-constellations").addEventListener("change", (e) => (state.options.showConstellations = e.target.checked));
  $("opt-labels").addEventListener("change", (e) => (state.options.showLabels = e.target.checked));
  $("opt-milkyway").addEventListener("change", (e) => (state.options.showMilkyWay = e.target.checked));
  $("opt-dsos").addEventListener("change", (e) => (state.options.showDsos = e.target.checked));
  $("opt-satellites").addEventListener("change", (e) => {
    state.options.showSatellites = e.target.checked;
    state.satellites.liveKey = "";
    if (e.target.checked && !state.satellites.list.length) refreshSatellites(false);
  });
  $("opt-dyn-tracks").addEventListener("change", (e) => {
    state.options.showDynTracks = e.target.checked;
  });
  $("opt-starlink").addEventListener("change", (e) => {
    state.options.showStarlink = e.target.checked;
    $("starlink-limit-row").classList.toggle("hidden", !e.target.checked);
    state.satellites.liveKey = "";
    if (e.target.checked) {
      if (!state.starlink.all.length) refreshStarlink(false);
      else showToast(`已顯示 Starlink 星鏈（同屏上限 ${state.options.starlinkMaxCount} 顆）`);
    }
    updateStarlinkStatusHint();
  });
  $("starlink-limit-segmented").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("starlink-limit-segmented").querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.options.starlinkMaxCount = parseInt(btn.dataset.slimit, 10) || 60;
      state.satellites.liveKey = "";
    });
  });
  $("opt-sunmoon-path").addEventListener("change", (e) => {
    state.options.showSunMoonPath = e.target.checked;
    state.trajCacheKey = "";
  });
  $("opt-planet-path").addEventListener("change", (e) => {
    state.options.showPlanetPath = e.target.checked;
    $("planet-path-mode-row").classList.toggle("hidden", !e.target.checked);
    state.trajCacheKey = "";
  });
  $("planet-path-segmented").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("planet-path-segmented").querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.options.planetPathMode = btn.dataset.pmode;
      state.trajCacheKey = "";
    });
  });
  $("opt-meteor-radiants").addEventListener("change", (e) => (state.options.showMeteorRadiants = e.target.checked));
  $("opt-comets").addEventListener("change", (e) => {
    state.options.showComets = e.target.checked;
    state.comets.liveKey = "";
  });
  $("opt-hand-ruler").addEventListener("change", (e) => {
    state.options.showHandRuler = e.target.checked;
    showToast(e.target.checked ? "已開啟星圖手掌量角尺比例圈（1°/5°/10°/20°）" : "已關閉手掌量角尺比例圈");
  });
  $("opt-grid").addEventListener("change", (e) => (state.options.showGrid = e.target.checked));

  // Minimalist Lock / Stargazing Notes Vault Modal (v23)
  $("btn-notes").addEventListener("click", () => openNotesModal());
  $("btn-notes-close").addEventListener("click", () => $("notes-modal").classList.add("hidden"));
  $("notes-modal").addEventListener("click", (e) => {
    if (e.target === $("notes-modal")) $("notes-modal").classList.add("hidden");
  });
  $("input-notes-search").addEventListener("input", (e) => {
    state.notes.query = e.target.value || "";
    renderNotesListView();
  });
  $("notes-cat-tabs").querySelectorAll("button[data-notetab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.notes.tab = btn.dataset.notetab || "all";
      if (state.notes.tab === "general") state.notes.locFilter = "all";
      renderNotesListView();
    });
  });
  $("select-notes-loc-filter").addEventListener("change", (e) => {
    state.notes.locFilter = e.target.value || "all";
    renderNotesListView();
  });
  $("btn-notes-new-loc").addEventListener("click", () => openNoteEditor(null, "location"));
  $("btn-notes-new-gen").addEventListener("click", () => openNoteEditor(null, "general"));
  $("btn-notes-relock").addEventListener("click", () => {
    applyProLockState(false);
    $("notes-modal").classList.add("hidden");
  });
  $("btn-notes-back").addEventListener("click", () => {
    showNotesView("list");
    renderNotesListView();
  });
  $("btn-note-kind-loc").addEventListener("click", () => setNoteEditorKind("location"));
  $("btn-note-kind-gen").addEventListener("click", () => setNoteEditorKind("general"));
  $("select-note-editor-loc").addEventListener("change", (e) => {
    $("input-note-custom-loc").classList.toggle("hidden", e.target.value !== "__custom__");
    if (e.target.value === "__custom__") $("input-note-custom-loc").focus();
  });
  $("btn-notes-save").addEventListener("click", saveCurrentNote);
  $("input-notes").addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      saveCurrentNote();
    }
  });
  $("btn-notes-delete").addEventListener("click", deleteCurrentNote);
  $("btn-notes-export").addEventListener("click", exportNotesJson);
  $("btn-notes-import").addEventListener("click", () => $("input-notes-import").click());
  $("input-notes-import").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) importNotesJsonFile(file);
    e.target.value = "";
  });
}

// =========================================================================
// Minimalist Locked Planisphere Mode & Multi-Location Take Notes (v23)
// =========================================================================
function loadNotesFromStorage() {
  try {
    const rawV2 = localStorage.getItem(VAULT_STORAGE_KEYS.notesV2);
    const legacyV1 = localStorage.getItem(VAULT_STORAGE_KEYS.notes) || "";
    const parsed = rawV2 ? JSON.parse(rawV2) : [];
    state.notes.list = normalizeNotesStore(parsed, legacyV1);
    if (!rawV2 && legacyV1.trim()) {
      localStorage.setItem(VAULT_STORAGE_KEYS.notesV2, JSON.stringify(state.notes.list));
    }
  } catch {
    state.notes.list = [];
  }
}

function saveNotesToStorage() {
  try {
    localStorage.setItem(VAULT_STORAGE_KEYS.notesV2, JSON.stringify(state.notes.list));
  } catch {}
}

function getActivePassHash() {
  try {
    const h = localStorage.getItem(VAULT_STORAGE_KEYS.passHash);
    if (h && /^[0-9a-f]{64}$/i.test(h)) return h.toLowerCase();
  } catch {}
  return DEFAULT_UNLOCK_HASH;
}

function applyProLockState(unlocked, { silent = false } = {}) {
  const next = Boolean(unlocked);
  state.proUnlocked = next;
  document.body.classList.toggle("pro-locked", !next);
  try {
    localStorage.setItem(VAULT_STORAGE_KEYS.unlocked, next ? "1" : "0");
  } catch {}

  const newGenBtn = $("btn-notes-new-gen");
  if (newGenBtn) newGenBtn.textContent = next ? "＋ 一般筆記" : "＋ 新增筆記";

  if (!next) {
    // Cleanly reset all advanced modes, overlays & locks when returning to Minimalist Planisphere
    state.view.mode = "planisphere";
    state.view.zoom = 1.0;
    state.view.panX = 0;
    state.view.panY = 0;
    state.view.rotationDeg = 0;
    state.useLiveClock = true;
    state.isPlayingTime = false;
    state.timeOffsetMin = 0;
    state.centerTrackLocked = false;
    state.lockedTarget = null;
    state.refLockTarget = null;
    state.probe.active = false;
    state.binocular.active = false;
    state.binocular.eyepieceMode = false;
    state.options.nightVision = false;
    document.body.setAttribute("data-night-vision", "false");
    if (orientationCtrl.active) orientationCtrl.stop();
    if (state.options.arCameraActive) cameraCtrl.stop();
    state.options.arCameraActive = false;
    if (typeof clearActiveCalendarEvent === "function") clearActiveCalendarEvent();
    if (state.guides) state.guides.activeGuideId = null;

    const proModals = [
      "search-modal",
      "guides-modal",
      "location-modal",
      "layers-modal",
      "weather-modal",
      "iau-modal",
      "jupiter-modal",
      "moon-modal",
      "probe-callout",
      "detail-sheet",
    ];
    for (const mid of proModals) {
      const el = $(mid);
      if (el) el.classList.add("hidden");
    }
    state.selectedObject = null;
    state.notes.tab = "all";
    state.notes.locFilter = "all";
    if (!silent) showToast("已切換為極簡星盤模式", 2200);
  } else {
    if (!silent) showToast("已解鎖全部進階功能", 2400);
  }
}

function showNotesView(viewName) {
  state.notes.view = viewName === "editor" ? "editor" : "list";
  $("notes-list-view").classList.toggle("hidden", state.notes.view !== "list");
  $("notes-editor-view").classList.toggle("hidden", state.notes.view !== "editor");
}

function formatNoteShortTime(ts) {
  const d = new Date(ts || Date.now());
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const nowY = new Date().getFullYear();
  return y === nowY ? `${mo}/${day} ${hh}:${mm}` : `${y}/${mo}/${day}`;
}

function openNotesModal() {
  showNotesView("list");
  $("input-notes-search").value = state.notes.query || "";
  renderNotesListView();
  $("notes-modal").classList.remove("hidden");
}

function renderNotesListView() {
  const isPro = state.proUnlocked;
  $("notes-cat-tabs").querySelectorAll("button[data-notetab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.notetab === state.notes.tab);
  });

  // Populate location filter dropdown when unlocked and location notes exist
  const locSel = $("select-notes-loc-filter");
  const locs = isPro ? collectDistinctNoteLocations(state.notes.list) : [];
  if (isPro && locs.length > 0 && state.notes.tab !== "general") {
    const prev = state.notes.locFilter;
    locSel.innerHTML = `<option value="all">全部地點 (${locs.length})</option>` +
      locs.map((l) => `<option value="${escHtml(l.name)}">📍 ${escHtml(l.name)} (${l.count})</option>`).join("");
    if (prev !== "all" && locs.some((l) => l.name === prev)) {
      locSel.value = prev;
    } else {
      state.notes.locFilter = "all";
      locSel.value = "all";
    }
    locSel.classList.remove("hidden");
  } else {
    state.notes.locFilter = "all";
    locSel.classList.add("hidden");
  }

  const items = filterNotes(state.notes.list, {
    isUnlocked: isPro,
    tab: state.notes.tab,
    locFilter: state.notes.locFilter,
    query: state.notes.query,
  });

  const container = $("notes-cards-list");
  container.innerHTML = "";
  if (items.length === 0) {
    const emptyMsg = state.notes.query.trim()
      ? "搵唔到符合關鍵字嘅筆記。"
      : (isPro ? "暫時未有筆記，按上方「＋ 地點筆記」或「＋ 一般筆記」開始記錄。" : "暫時未有筆記，按上方「＋ 新增筆記」開始記錄。");
    container.innerHTML = `<div class="notes-empty">${emptyMsg}</div>`;
    return;
  }

  for (const n of items) {
    const card = document.createElement("div");
    card.className = "note-card";
    const title = getNoteDisplayTitle(n);
    const preview = String(n.body || "").trim() || "（無內文）";
    const timeTxt = formatNoteShortTime(n.updatedAt);
    const hasCoords = n.kind === "location" && Number.isFinite(n.lat) && Number.isFinite(n.lon);

    card.innerHTML = `
      <div class="note-card-head">
        <span class="note-card-title">${escHtml(title)}</span>
        <span class="note-card-time">${escHtml(timeTxt)}</span>
      </div>
      <div class="note-card-preview">${escHtml(preview)}</div>
      ${isPro && n.kind === "location" && n.locName ? `
        <div class="note-card-meta">
          <button type="button" class="note-loc-badge ${hasCoords ? "clickable" : ""}" data-act="jump-loc">
            📍 ${escHtml(n.locName)}${hasCoords ? " ↗" : ""}
          </button>
        </div>
      ` : ""}
    `;

    card.addEventListener("click", (e) => {
      const jumpBtn = e.target.closest('[data-act="jump-loc"]');
      if (jumpBtn && isPro && hasCoords) {
        e.stopPropagation();
        applyLocation(n.lat, n.lon, n.locName, false);
        $("notes-modal").classList.add("hidden");
        showToast(`已切換星圖地點至「${n.locName}」`, 2200);
        return;
      }
      openNoteEditor(n.id);
    });
    container.appendChild(card);
  }
}

function populateNoteEditorLocations(selectedName = "", selectedLat = null, selectedLon = null) {
  const sel = $("select-note-editor-loc");
  const seen = new Map();
  const addOpt = (name, lat, lon, labelPrefix = "") => {
    const clean = String(name || "").trim();
    if (!clean || seen.has(clean)) return;
    seen.set(clean, { name: clean, lat, lon, label: `${labelPrefix}${clean}` });
  };

  // 1. Current active observing location first
  addOpt(state.location.name, state.location.lat, state.location.lon, "◎ 當前：");
  // 2. Previously noted locations
  for (const l of collectDistinctNoteLocations(state.notes.list)) {
    addOpt(l.name, l.lat, l.lon, "📝 ");
  }
  // 3. Built-in preset stargazing spots
  for (const p of PRESET_LOCATIONS) {
    addOpt(p.name, p.lat, p.lon, "");
  }

  let html = "";
  for (const item of seen.values()) {
    const latAttr = item.lat != null ? String(item.lat) : "";
    const lonAttr = item.lon != null ? String(item.lon) : "";
    html += `<option value="${escHtml(item.name)}" data-lat="${latAttr}" data-lon="${lonAttr}">${escHtml(item.label)}</option>`;
  }
  html += `<option value="__custom__">✏️ 自訂地點名稱…</option>`;
  sel.innerHTML = html;

  const customInp = $("input-note-custom-loc");
  if (selectedName && seen.has(selectedName)) {
    sel.value = selectedName;
    customInp.classList.add("hidden");
    customInp.value = "";
  } else if (selectedName) {
    sel.value = "__custom__";
    customInp.value = selectedName;
    customInp.classList.remove("hidden");
  } else {
    sel.value = state.location.name;
    customInp.classList.add("hidden");
    customInp.value = "";
  }
  // Remember custom coords if editing an existing custom location note
  sel.dataset.fallbackLat = selectedLat != null ? String(selectedLat) : "";
  sel.dataset.fallbackLon = selectedLon != null ? String(selectedLon) : "";
}

function setNoteEditorKind(kind) {
  const next = state.proUnlocked && kind === "location" ? "location" : "general";
  state.notes.editorKind = next;
  $("btn-note-kind-loc").classList.toggle("active", next === "location");
  $("btn-note-kind-gen").classList.toggle("active", next === "general");
  $("notes-loc-picker-wrap").classList.toggle("hidden", next !== "location");
}

function openNoteEditor(noteId = null, defaultKind = "general") {
  const existing = noteId ? state.notes.list.find((n) => n.id === noteId) : null;
  state.notes.editingId = existing ? existing.id : null;
  const effKind = state.proUnlocked
    ? (existing ? existing.kind : (defaultKind === "location" ? "location" : "general"))
    : "general";

  $("input-note-title").value = existing ? (existing.title || "") : "";
  $("input-notes").value = existing ? (existing.body || "") : "";
  $("btn-notes-delete").classList.toggle("hidden", !existing);
  $("notes-status-text").textContent = existing
    ? `上次更新：${formatNoteShortTime(existing.updatedAt)}`
    : "離線儲存在本機";

  populateNoteEditorLocations(
    existing && existing.kind === "location" ? existing.locName : state.location.name,
    existing ? existing.lat : state.location.lat,
    existing ? existing.lon : state.location.lon
  );
  setNoteEditorKind(effKind);
  showNotesView("editor");
  setTimeout(() => $("input-notes").focus(), 40);
}

function saveCurrentNote() {
  const rawTitle = $("input-note-title").value || "";
  const rawBody = $("input-notes").value || "";

  // Run command vault parser on body text (strips secret commands cleanly)
  const parsed = processNoteSubmission(rawBody, {
    isUnlocked: state.proUnlocked,
    activeHash: getActivePassHash(),
  });
  const cleanedBody = parsed.cleanedText;
  const trimmedTitle = rawTitle.trim();

  // Save/update note ONLY if it has real text (don't create empty ghost note after stripping a command!)
  const hasRealContent = Boolean(trimmedTitle || cleanedBody.trim());
  if (hasRealContent) {
    let locName = "";
    let lat = null;
    let lon = null;
    const kind = state.proUnlocked && state.notes.editorKind === "location" ? "location" : "general";
    if (kind === "location") {
      const sel = $("select-note-editor-loc");
      if (sel.value === "__custom__") {
        locName = ($("input-note-custom-loc").value || "").trim() || state.location.name;
        const fbLat = parseFloat(sel.dataset.fallbackLat);
        const fbLon = parseFloat(sel.dataset.fallbackLon);
        lat = Number.isFinite(fbLat) ? fbLat : null;
        lon = Number.isFinite(fbLon) ? fbLon : null;
      } else {
        locName = sel.value || state.location.name;
        const opt = sel.options[sel.selectedIndex];
        const oLat = opt ? parseFloat(opt.dataset.lat) : NaN;
        const oLon = opt ? parseFloat(opt.dataset.lon) : NaN;
        lat = Number.isFinite(oLat) ? oLat : null;
        lon = Number.isFinite(oLon) ? oLon : null;
      }
    }
    state.notes.list = upsertNote(state.notes.list, {
      id: state.notes.editingId,
      kind,
      title: trimmedTitle,
      body: cleanedBody,
      locName,
      lat,
      lon,
    });
    saveNotesToStorage();
  } else if (state.notes.editingId && parsed.action !== "none") {
    // Existing note had only a command line; keep cleaned empty content cleared
    $("input-notes").value = "";
  }

  // Handle vault action cleanly
  if (parsed.action === "unlock") {
    applyProLockState(true);
    $("notes-modal").classList.add("hidden");
    return;
  }
  if (parsed.action === "lock") {
    applyProLockState(false);
    $("notes-modal").classList.add("hidden");
    return;
  }
  if (parsed.action === "setpass" && parsed.newHash) {
    try {
      localStorage.setItem(VAULT_STORAGE_KEYS.passHash, parsed.newHash);
    } catch {}
    showToast("已更新個人解鎖密語", 2200);
    showNotesView("list");
    renderNotesListView();
    return;
  }
  if (parsed.action === "resetpass") {
    try {
      localStorage.removeItem(VAULT_STORAGE_KEYS.passHash);
    } catch {}
    showToast("已重設為預設密語", 2200);
    showNotesView("list");
    renderNotesListView();
    return;
  }

  if (!hasRealContent && parsed.action === "none") {
    showToast("請輸入筆記內容", 1600);
    return;
  }

  showToast("已儲存筆記", 1800);
  showNotesView("list");
  renderNotesListView();
}

function deleteCurrentNote() {
  if (!state.notes.editingId) return;
  state.notes.list = deleteNoteById(state.notes.list, state.notes.editingId);
  state.notes.editingId = null;
  saveNotesToStorage();
  showToast("已刪除筆記", 1800);
  showNotesView("list");
  renderNotesListView();
}

function exportNotesJson() {
  const payload = exportNotesPayload(state.notes.list, new Date());
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `localskymap-notes-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`已匯出 ${payload.notes.length} 篇筆記備份`, 2200);
}

function importNotesJsonFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || "{}"));
      const res = mergeImportedNotes(state.notes.list, parsed);
      state.notes.list = res.notes;
      saveNotesToStorage();
      renderNotesListView();
      showToast(`已匯入筆記（新增 ${res.added} 篇、更新 ${res.updated} 篇）`, 2600);
    } catch {
      showToast("匯入失敗：JSON 檔案格式不正確", 2600);
    }
  };
  reader.readAsText(file, "utf-8");
}

/** Compute & cache Sun/Moon/Planets (recomputed only when time changes by >10s or location moves) */
function ensureEphemeris(date) {
  const bucket = Math.floor(date.getTime() / 10000);
  const key = `${bucket}_${state.location.lat.toFixed(3)}_${state.location.lon.toFixed(3)}`;
  if (key !== state.lastEphemerisKey) {
    state.cachedSun = computeSun(date, state.location.lat, state.location.lon);
    state.cachedMoon = computeMoon(date, state.location.lat, state.location.lon, state.cachedSun);
    state.cachedPlanets = computePlanets(date, state.location.lat, state.location.lon, state.cachedSun);
    state.lastEphemerisKey = key;
  }
}

function computeCurrentSkyState() {
  const date = getCurrentSkyDate();
  ensureEphemeris(date);
  const weatherSnap = (state.includeHazeEffect || state.includeCloudEffect)
    ? getWeatherSnapshotForDate(state.weather.data, date)
    : null;
  return computeSkyState({
    bortle: state.bortle,
    sun: state.cachedSun,
    moon: state.cachedMoon,
    realisticMode: state.realisticMode,
    includeAtmosphere: state.includeAtmosphere,
    includeMoonSun: state.includeMoonSun,
    includeHazeEffect: state.includeHazeEffect,
    includeCloudEffect: state.includeCloudEffect,
    weatherSnapshot: weatherSnap,
  });
}

function ensureTrajectories(date) {
  if (!state.options.showSunMoonPath && !state.options.showPlanetPath) return null;
  const dayKey = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  const key = `${dayKey}_${state.location.lat.toFixed(2)}_${state.location.lon.toFixed(2)}_${state.options.showSunMoonPath}_${state.options.showPlanetPath}_${state.options.planetPathMode}`;
  if (key === state.trajCacheKey && state.trajCache) return state.trajCache;

  const lat = state.location.lat;
  const lon = state.location.lon;
  const res = { sunArc: null, moonArc: null, planetDiurnalArcs: [], planetZodiacPaths: [] };

  if (state.options.showSunMoonPath) {
    res.sunArc = computeDiurnalArc("sun", "Sun", date, lat, lon);
    res.moonArc = computeDiurnalArc("moon", "Moon", date, lat, lon);
  }
  if (state.options.showPlanetPath && state.cachedPlanets) {
    if (state.options.planetPathMode === "zodiac") {
      res.planetZodiacPaths = state.cachedPlanets.map((pl) => ({
        ...computePlanetZodiacPath(pl.id, date, 15, 120, 4),
        color: pl.color,
        nameZh: pl.nameZh,
      }));
    } else {
      res.planetDiurnalArcs = state.cachedPlanets.map((pl) => ({
        ...computeDiurnalArc("planet", pl.id, date, lat, lon),
        color: pl.color,
        nameZh: pl.nameZh,
      }));
    }
  }

  state.trajCacheKey = key;
  state.trajCache = res;
  return res;
}

/** Stage 1 Starlink spatial pre-filter (runs once every 15s over full 11,000+ catalog, ~3-5ms) */
function ensureStarlinkWindow(date) {
  if (!state.starlink.all.length) return [];
  const winBucket = Math.floor(date.getTime() / 15000);
  const wKey = `${winBucket}_${state.location.lat.toFixed(2)}_${state.location.lon.toFixed(2)}_${state.starlink.all.length}`;
  if (wKey !== state.starlink.windowKey) {
    state.starlink.localWindow = selectLocalStarlinkWindow(
      state.starlink.all,
      date,
      state.location.lat,
      state.location.lon,
      state.location.altitudeM,
      -8
    );
    state.starlink.windowKey = wKey;
  }
  return state.starlink.localWindow;
}

function ensureLiveSatellites(date, { forceCore = false, forceSat = null, ignoreMainTargets = false } = {}) {
  const showCore = (forceCore || state.options.showSatellites) && state.satellites.list.length > 0;
  const showSL = !ignoreMainTargets && state.options.showStarlink && state.starlink.all.length > 0;
  if (!showCore && !showSL && !forceSat) return null;

  const secBucket = Math.floor(date.getTime() / 1000);
  const lockedId = !ignoreMainTargets && state.lockedTarget && state.lockedTarget.kind === "satellite" ? state.lockedTarget.id : "";
  const selectedId = !ignoreMainTargets && state.selectedObject && state.selectedObject.kind === "satellite" ? state.selectedObject.id : "";
  const forceSatId = forceSat ? forceSat.id : "";
  const key = `${secBucket}_${state.location.lat.toFixed(2)}_${state.location.lon.toFixed(2)}_${lockedId}_${selectedId}_${forceSatId}_${ignoreMainTargets}_${showCore}_${showSL}_${state.options.starlinkMaxCount}`;
  if (key === state.satellites.liveKey) return state.satellites.liveItems;

  const sunVec = sunUnitVectorEci(date, state.location.lat, state.location.lon);
  const arcBucket = Math.floor(date.getTime() / 30000);
  const live = [];
  const seenNorad = new Set();

  const getCachedArc = (sat) => {
    const ak = `${sat.norad}_${arcBucket}`;
    let arc = state.satellites.arcCache.get(ak);
    if (!arc) {
      arc = computeSatellitePassArc(sat, date, state.location.lat, state.location.lon, state.location.altitudeM, 12);
      if (state.satellites.arcCache.size > 60) state.satellites.arcCache.clear();
      state.satellites.arcCache.set(ak, arc);
    }
    return arc;
  };

  if (showCore) {
    for (const s of state.satellites.list) {
      const pos = propagateSatellite(s, date, state.location.lat, state.location.lon, state.location.altitudeM, sunVec);
      const isFocused = s.id === lockedId || s.id === forceSatId;
      if (pos.alt <= 0 && !isFocused) continue;
      const arc = (isFocused || pos.alt > 2) ? getCachedArc(s) : null;
      live.push({ sat: s, ...pos, arc });
      seenNorad.add(s.norad);
    }
  }

  if (showSL) {
    const localWin = ensureStarlinkWindow(date);
    const visSL = computeVisibleStarlink(
      localWin,
      date,
      state.location.lat,
      state.location.lon,
      state.location.altitudeM,
      sunVec,
      { maxCount: state.options.starlinkMaxCount, lockedId, selectedId: selectedId || forceSatId }
    );
    state.starlink.lastVisibleCount = visSL.length;
    for (const item of visSL) {
      if (seenNorad.has(item.sat.norad)) continue;
      // Compute pass trajectory arc ONLY when user taps, locks, or focuses a specific Starlink
      const needsArc = item.sat.id === lockedId || item.sat.id === selectedId || item.sat.id === forceSatId;
      const arc = needsArc ? getCachedArc(item.sat) : null;
      live.push({ sat: item.sat, az: item.az, alt: item.alt, rangeKm: item.rangeKm, altitudeKm: item.altitudeKm, sunlit: item.sunlit, arc });
      seenNorad.add(item.sat.norad);
    }
  }

  // Always include an explicitly focused satellite (e.g., opened in IAU chart) with full pass arc
  if (forceSat && !seenNorad.has(forceSat.norad)) {
    const pos = propagateSatellite(forceSat, date, state.location.lat, state.location.lon, state.location.altitudeM, sunVec);
    const arc = getCachedArc(forceSat);
    live.push({ sat: forceSat, ...pos, arc });
  }

  state.satellites.liveKey = key;
  state.satellites.liveItems = live;
  return live;
}

function ensureLiveComets(date) {
  if (!state.options.showComets || !state.catalogs.comets || !state.catalogs.comets.length) return null;
  const minBucket = Math.floor(date.getTime() / 60000);
  const lockedId = state.lockedTarget && state.lockedTarget.kind === "comet" ? state.lockedTarget.id : "";
  const selectedId = state.selectedObject && state.selectedObject.kind === "comet" ? state.selectedObject.id : "";
  const key = `${minBucket}_${state.location.lat.toFixed(2)}_${state.location.lon.toFixed(2)}_${lockedId}_${selectedId}`;
  if (key === state.comets.liveKey) return state.comets.liveItems;
  state.comets.liveItems = computeVisibleComets(state.catalogs.comets, date, state.location.lat, state.location.lon, {
    maxMag: 12.2,
    maxCount: 20,
    includeIds: [lockedId, selectedId],
  });
  state.comets.liveKey = key;
  return state.comets.liveItems;
}

function ensureLockedCometPath(date) {
  if (!state.options.showComets || !state.lockedTarget || state.lockedTarget.kind !== "comet" || !state.lockedTarget.comet) {
    return null;
  }
  const dayKey = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}_${state.lockedTarget.id}`;
  if (dayKey === state.comets.pathKey && state.comets.pathData) return state.comets.pathData;
  state.comets.pathData = computeCometPath(state.lockedTarget.comet, date, 30, 30, 3);
  state.comets.pathKey = dayKey;
  return state.comets.pathData;
}

let lastHudSyncMs = 0;

function tick(nowMs) {
  const dtSec = Math.min(0.1, (nowMs - state.lastFrameMs) / 1000);
  state.lastFrameMs = nowMs;

  if (state.jupiter.open && state.jupiter.playing) {
    state.jupiter.offsetHours += dtSec * 1.6;
    if (state.jupiter.offsetHours > 48) state.jupiter.offsetHours = -24;
    $("slider-jup-hours").value = String(Math.round(state.jupiter.offsetHours * 4) / 4);
    drawJupiterModal();
  }

  if (state.moonAtlas.open && state.moonAtlas.playing) {
    state.moonAtlas.offsetDays += dtSec * 1.8;
    if (state.moonAtlas.offsetDays > 15) state.moonAtlas.offsetDays = -15;
    $("slider-moon-days").value = String(Math.round(state.moonAtlas.offsetDays * 4) / 4);
    drawMoonModal();
  }

  if (state.isPlayingTime) {
    if (state.timeMode === "days") {
      // Advance 1 integer day every 0.45s while preserving exact local clock hour (no daylight flicker!)
      state.timeDayPlayAccum += dtSec;
      if (state.timeDayPlayAccum >= 0.45) {
        const steps = Math.floor(state.timeDayPlayAccum / 0.45);
        state.timeDayPlayAccum -= steps * 0.45;
        state.timeOffsetMin += steps * 1440;
        if (state.timeOffsetMin > 15 * 1440) {
          state.timeAnchorMs += 15 * 1440 * 60000;
          state.timeOffsetMin -= 15 * 1440;
        }
        $("slider-time").value = String(clamp(Math.round(state.timeOffsetMin / 1440), -15, 15));
        syncTimeUI(getCurrentSkyDate());
      }
    } else {
      // Advance 45 simulated minutes per real second
      state.timeOffsetMin += dtSec * 45;
      if (state.timeOffsetMin > 720) {
        state.timeAnchorMs += 720 * 60000;
        state.timeOffsetMin -= 720;
      }
      $("slider-time").value = String(clamp(Math.round(state.timeOffsetMin), -720, 720));
    }
  }

  const date = getCurrentSkyDate();
  ensureEphemeris(date);
  const lst = lstDeg(date, state.location.lon);
  const weatherSnap = (state.includeHazeEffect || state.includeCloudEffect)
    ? getWeatherSnapshotForDate(state.weather.data, date)
    : null;
  const skyState = state.proUnlocked
    ? computeSkyState({
        bortle: state.bortle,
        sun: state.cachedSun,
        moon: state.cachedMoon,
        realisticMode: state.realisticMode,
        includeAtmosphere: state.includeAtmosphere,
        includeMoonSun: state.includeMoonSun,
        includeHazeEffect: state.includeHazeEffect,
        includeCloudEffect: state.includeCloudEffect,
        weatherSnapshot: weatherSnap,
      })
    : computeSkyState({
        bortle: 4.0,
        sun: state.cachedSun,
        moon: state.cachedMoon,
        realisticMode: false,
        includeAtmosphere: false,
        includeMoonSun: false,
        includeHazeEffect: false,
        includeCloudEffect: false,
        weatherSnapshot: null,
      });

  const resolvedLocked = state.proUnlocked && state.lockedTarget ? resolveTargetLive(state.lockedTarget, lst) : null;
  if (state.proUnlocked && state.centerTrackLocked && resolvedLocked && state.view.mode === "live") {
    state.view.liveAz = resolvedLocked.az;
    state.view.liveAlt = clamp(resolvedLocked.alt, -85, 89.5);
    state.view.liveRoll = 0;
  }
  const effectiveView = !state.proUnlocked
    ? { ...state.view, mode: "planisphere" }
    : (state.centerTrackLocked && resolvedLocked && state.view.mode === "live"
      ? { ...state.view, liveAz: resolvedLocked.az, liveAlt: clamp(resolvedLocked.alt, -85, 89.5), liveRoll: 0 }
      : getEffectiveView());

  const effectiveOptions = state.proUnlocked
    ? { ...state.options, proUnlocked: true }
    : {
        ...state.options,
        proUnlocked: false,
        nightVision: false,
        arCameraActive: false,
        showConstellations: true,
        showLabels: true,
        showMilkyWay: true,
        showDsos: false,
        showGrid: false,
        showComets: false,
        showMeteorRadiants: false,
        showHandRuler: false,
      };

  renderer.render({
    catalogs: state.catalogs,
    lat: state.location.lat,
    lst,
    skyState,
    sun: state.cachedSun,
    moon: state.cachedMoon,
    planets: state.cachedPlanets,
    view: effectiveView,
    options: effectiveOptions,
    selectedId: state.selectedObject ? state.selectedObject.id : null,
    probe: state.proUnlocked ? state.probe : { active: false },
    binocular: state.proUnlocked ? state.binocular : { ...state.binocular, active: false, eyepieceMode: false },
    landmarks: state.proUnlocked ? state.nearbyLandmarks : [],
    refLockTarget: state.proUnlocked ? state.refLockTarget : null,
    lockedTarget: resolvedLocked,
    primaryCultureData: state.proUnlocked ? getCultureDataSync(state.cultures.primaryId) : null,
    compareCultureData: state.proUnlocked && state.cultures.compareId !== "none" ? getCultureDataSync(state.cultures.compareId) : null,
    trajectories: state.proUnlocked ? ensureTrajectories(date) : null,
    satellitesLive: state.proUnlocked ? ensureLiveSatellites(date) : null,
    cometsLive: state.proUnlocked ? ensureLiveComets(date) : null,
    lockedCometPath: state.proUnlocked ? ensureLockedCometPath(date) : null,
    activeStarHop: state.proUnlocked ? getResolvedActiveStarHop() : null,
    meteorRadiants: state.proUnlocked && state.options.showMeteorRadiants
      ? (() => {
        const lockedMeteorCode = (state.lockedTarget && (state.lockedTarget.isMeteorRadiant || (state.lockedTarget.id && state.lockedTarget.id.startsWith("meteor-"))))
          ? (state.lockedTarget.showerCode || state.lockedTarget.id.replace(/^meteor-/, ""))
          : null;
        const solLon = state.cachedSun ? state.cachedSun.lonEcl : null;
        const list = getActiveMeteorShowers(date, state.location.lat, state.location.lon, {
          includeLockedCode: lockedMeteorCode,
          precomputedSolLon: solLon,
          precomputedLst: lst,
        });
        for (const sh of list) {
          sh.driftTrack = ensureMeteorDriftTrack(sh, date, state.location.lat, state.location.lon, lst, solLon);
        }
        return list;
      })()
      : null,
    nowMs,
  });

  // Throttled 1Hz live refresh for IAU Finder Chart when live satellites or time playback are active
  if (
    state.iau.open &&
    ((state.iau.dynEnabled && state.iau.dynSatellites) || state.isPlayingTime) &&
    nowMs - state.iau.lastLiveDrawMs >= 1000
  ) {
    state.iau.lastLiveDrawMs = nowMs;
    drawIAUChart();
  }

  // Keep pinned long-press coordinate callout locked smoothly to projected sky point
  if (state.proUnlocked && state.probe.active) {
    updateProbeCallout(skyState);
  }

  // Update HUD text at ~4Hz to keep DOM super lightweight
  if (nowMs - lastHudSyncMs > 240) {
    lastHudSyncMs = nowMs;
    if (resolvedLocked) {
      updateLockedBarUI(resolvedLocked, skyState);
    }
    const nelmText = skyState.zenithNelm > -1
      ? `極限 ${skyState.zenithNelm.toFixed(1)} 等`
      : "日間強光";
    $("hud-nelm-text").textContent = nelmText;
    $("hud-star-count").textContent = `${renderer.lastVisibleStarCount.toLocaleString()} 星`;

    let phaseTxt = skyState.skyPhase.zh;
    if (skyState.useMoonSun && state.cachedMoon.alt > 5 && state.cachedMoon.illumination > 0.45 && skyState.skyPhase.key === "night") {
      phaseTxt += ` · ${state.cachedMoon.phaseZh}`;
    } else if (!state.realisticMode) {
      phaseTxt = "純 Bortle 模擬";
    }
    if (skyState.useHaze && skyState.hazeDeltaKv >= 0.02) {
      phaseTxt += ` · 煙霞k=${skyState.effectiveKv.toFixed(2)}`;
    }
    if (skyState.useCloud && skyState.cloudMagLoss >= 0.2) {
      phaseTxt += ` · 雲−${skyState.cloudMagLoss.toFixed(1)}等`;
    }
    $("hud-phase-pill").textContent = phaseTxt;
    if (state.cachedMoon) {
      $("hud-moon-emoji").textContent = moonPhaseEmoji(state.cachedMoon.cycle);
      $("hud-moon-pct").textContent = `${Math.round(state.cachedMoon.illumination * 100)}%`;
    }

    const sqmEl = $("bortle-sqm-label");
    if (sqmEl) {
      sqmEl.textContent = skyState.useHaze
        ? `SQM ${skyState.bortleParams.sqm.toFixed(1)} · k_v ${skyState.effectiveKv.toFixed(2)}`
        : `SQM ${skyState.bortleParams.sqm.toFixed(1)}`;
    }

    if (state.view.mode === "live") {
      $("live-pointing-text").textContent = `${formatCompass(effectiveView.liveAz)} · 仰角 ${Math.round(effectiveView.liveAlt)}°`;
    }

    if (state.binocular.active) {
      syncBinocUI();
    }

    // Show gentle banner if daytime in realistic mode (only when Pro unlocked)
    const showDayBanner = state.proUnlocked && !state.bannerDismissed && skyState.isDaylightEffect;
    $("sky-banner").classList.toggle("hidden", !showDayBanner);

    syncTimeUI(date);
  }

  requestAnimationFrame(tick);
}

async function init() {
  loadNotesFromStorage();
  applyProLockState(state.proUnlocked, { silent: true });
  setupUIEvents();
  setupCanvasInteractions();
  setupIAUInteractions();
  setupMoonInteractions();
  renderPresetList();
  syncARUI();
  syncBinocUI();
  const savedLoc = loadSavedLocation();
  if (savedLoc) {
    applyLocation(savedLoc.lat, savedLoc.lon, savedLoc.name, Boolean(savedLoc.isGPS), savedLoc.altitudeM, { persist: false });
  } else {
    applyLocation(DEFAULT_LOC.lat, DEFAULT_LOC.lon, DEFAULT_LOC.name, false, 20, { persist: false });
  }

  try {
    const [stars, constellations, constellationBounds, milkyway, dsos, dsosNgc, cometsRes, cultureManifest, cultureStarNames] = await Promise.all([
      fetch("./data/stars.json").then((r) => r.json()),
      fetch("./data/constellations.json").then((r) => r.json()),
      fetch("./data/constellation_bounds.json").then((r) => r.json()),
      fetch("./data/milkyway.json").then((r) => r.json()),
      fetch("./data/dsos.json").then((r) => r.json()),
      fetch("./data/dsos_ngc.json").then((r) => r.json()).catch(() => []),
      fetch("./data/comets.json").then((r) => r.json()).catch(() => null),
      fetch("./data/skycultures/manifest.json").then((r) => r.json()).catch(() => []),
      fetch("./data/skycultures/star_names.json").then((r) => r.json()).catch(() => null),
    ]);
    // Merge Caldwell (109) + bright NGC (<=9.0 mag) into live dsos for sky/binoc/IAU display while indexing ALL 1,013 dsosNgc for search!
    const existingDsoIds = new Set(dsos.map((d) => d.id));
    const displayExtraDsos = Array.isArray(dsosNgc)
      ? dsosNgc.filter((d) => !existingDsoIds.has(d.id) && (d.catalog === "caldwell" || d.mag <= 9.0))
      : [];
    const cometsList = cometsRes && Array.isArray(cometsRes.comets) ? cometsRes.comets : [];
    state.catalogs = { stars, starsDeep: null, constellations, constellationBounds, milkyway, dsos: [...dsos, ...displayExtraDsos], dsosNgc: Array.isArray(dsosNgc) ? dsosNgc : [], comets: cometsList };
    for (const c of constellations) {
      state.constellationById.set(c.id, c);
    }
    state.searchIndex = buildSearchIndex({ stars, constellations, dsos, dsosNgc: state.catalogs.dsosNgc });
    state.cultures.starNames = cultureStarNames;
    if (Array.isArray(cultureManifest) && cultureManifest.length) {
      state.cultures.manifest = cultureManifest;
      syncCultureUI();
      preloadEnabledCultures();
      ensureCultureLoaded(state.cultures.primaryId);
      if (state.cultures.compareId !== "none") ensureCultureLoaded(state.cultures.compareId);
    }
    // Kick off non-blocking background CelesTrak satellite orbital fetch
    refreshSatellites(false);
  } catch (err) {
    console.error("Failed to load astronomy catalogs:", err);
    $("loading-overlay").querySelector(".loading-text").textContent = "載入星表失敗，請確認以 HTTP/HTTPS 伺服器開啟。";
    return;
  }

  // Register Service Worker for offline PWA capability + automatic fresh reload on updates
  if ("serviceWorker" in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloadedForUpdate = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController && !reloadedForUpdate) {
        reloadedForUpdate = true;
        window.location.reload();
      }
    });
    navigator.serviceWorker
      .register("./sw.js")
      .then((reg) => {
        reg.update().catch(() => {});
      })
      .catch(() => {});
  }

  // Attempt silent GPS update ONLY if user has no manually saved location (or last location was GPS)
  if ((!savedLoc || savedLoc.isGPS) && navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: "geolocation" }).then((perm) => {
      if (perm.state === "granted") {
        requestGPSLocation()
          .then((pos) => {
            const est = estimateBortleOffline(pos.lat, pos.lon);
            const label = est.nearestName ? `目前位置（${est.nearestName}）` : "目前 GPS 位置";
            applyLocation(pos.lat, pos.lon, label, true, pos.altitude);
          })
          .catch(() => {});
      }
    }).catch(() => {});
  }

  // Hide loading screen & start 60fps loop
  const overlay = $("loading-overlay");
  overlay.style.opacity = "0";
  setTimeout(() => overlay.classList.add("hidden"), 360);

  requestAnimationFrame(tick);
}

init();
