/**
 * js/satellites.js — Real-Time Artificial Satellite Tracker & Live Sky-Pass Propagator.
 *
 * Verified CORS-enabled (Access-Control-Allow-Origin: *) open data source:
 *  - CelesTrak GP JSON API:
 *    - GROUP=stations (ISS, Tiangong CSS, etc.)
 *    - GROUP=visual   (155 brightest naked-eye visible satellites incl. HST)
 *
 * Propagator:
 *  - Pure zero-dependency J2-perturbed Keplerian propagator (ECI -> ECEF via GMST -> Topocentric Az/Alt)
 *  - Cylindrical Earth-shadow sunlit visibility test
 *  - Live horizon-to-horizon pass arc generator & next high-altitude pass predictor
 */

import { clamp, computeSun, DEG2RAD, gmstDeg, normDeg, RAD2DEG } from "./astro.js";

const MU_EARTH = 398600.4418; // km^3 / s^2
const R_EARTH_EQ = 6378.137;  // km (WGS84 equatorial radius)
const WGS84_E2 = 0.00669437999014;
const J2 = 1.08262668e-3;
const TWO_PI = Math.PI * 2;

const SAT_CACHE_KEY = "localskymap_celestrak_gp_v1";
const SAT_CACHE_TTL_MS = 6 * 3600 * 1000; // 6 hours
const STARLINK_CACHE_NAME = "localskymap-starlink-v1";
const STARLINK_CACHE_URL = "/__localskymap_starlink_compact_v1.json";
const STARLINK_CACHE_TTL_MS = 6 * 3600 * 1000; // 6 hours (honors CelesTrak rate-limit policy)

/** Friendly Traditional Chinese labels & priority tiers for iconic naked-eye satellites */
export const FAMOUS_SATELLITES = {
  25544: { zh: "國際太空站 ISS", en: "ISS (ZARYA)", mag: -2.2, priority: 10 },
  48274: { zh: "中國天宮空間站 CSS", en: "CSS (TIANHE)", mag: -1.4, priority: 10 },
  20580: { zh: "哈勃太空望遠鏡 HST", en: "HST", mag: 1.8, priority: 9 },
  25994: { zh: "Terra 地球觀測衛星", en: "TERRA", mag: 2.6, priority: 6 },
  27424: { zh: "Aqua 地球氣象衛星", en: "AQUA", mag: 2.7, priority: 6 },
  39084: { zh: "Landsat 8 資源衛星", en: "LANDSAT 8", mag: 3.0, priority: 5 },
  49260: { zh: "Landsat 9 資源衛星", en: "LANDSAT 9", mag: 3.0, priority: 5 },
  33591: { zh: "NOAA 19 氣象衛星", en: "NOAA 19", mag: 3.1, priority: 5 },
  28654: { zh: "NOAA 18 氣象衛星", en: "NOAA 18", mag: 3.2, priority: 5 },
  43013: { zh: "NOAA 20 氣象衛星", en: "NOAA 20", mag: 3.2, priority: 5 },
  40697: { zh: "Sentinel-2A 哨兵衛星", en: "SENTINEL-2A", mag: 3.2, priority: 5 },
};

/** Parse CelesTrak GP JSON entry (or compact Starlink tuple) into fast numeric orbital record */
export function parseGpRecord(gp, { isStarlink = false } = {}) {
  let norad, epochMs, meanMotion, ecc, incDeg, raanDeg, argpDeg, m0Deg, rawName, objectId;

  if (Array.isArray(gp)) {
    // Compact Starlink cache tuple: [norad, name, objectId, epochMs, mm, ecc, incDeg, raanDeg, argpDeg, maDeg]
    [norad, rawName, objectId, epochMs, meanMotion, ecc, incDeg, raanDeg, argpDeg, m0Deg] = gp;
    isStarlink = true;
  } else {
    norad = Number(gp.NORAD_CAT_ID);
    const epochStr = String(gp.EPOCH || "");
    epochMs = Date.parse(epochStr.endsWith("Z") ? epochStr : `${epochStr}Z`);
    meanMotion = Number(gp.MEAN_MOTION); // rev / day
    ecc = Number(gp.ECCENTRICITY ?? 0);
    incDeg = Number(gp.INCLINATION ?? 0);
    raanDeg = Number(gp.RA_OF_ASC_NODE ?? 0);
    argpDeg = Number(gp.ARG_OF_PERICENTER ?? 0);
    m0Deg = Number(gp.MEAN_ANOMALY ?? 0);
    rawName = String(gp.OBJECT_NAME || `NORAD ${norad}`).trim();
    objectId = String(gp.OBJECT_ID || "").trim();
  }

  if (!Number.isFinite(norad) || !Number.isFinite(epochMs) || !Number.isFinite(meanMotion) || meanMotion <= 0) {
    return null;
  }

  const eccClamped = clamp(ecc, 0, 0.85);
  const incRad = incDeg * DEG2RAD;
  const raan0Rad = raanDeg * DEG2RAD;
  const argp0Rad = argpDeg * DEG2RAD;
  const m0Rad = m0Deg * DEG2RAD;

  const n0 = (meanMotion * TWO_PI) / 86400; // rad/s
  const a = Math.cbrt(MU_EARTH / (n0 * n0)); // semi-major axis km
  const p = a * (1 - eccClamped * eccClamped);
  const j2Factor = 0.75 * n0 * J2 * Math.pow(R_EARTH_EQ / p, 2);
  const cosI = Math.cos(incRad);

  const raanDot = -2 * j2Factor * cosI;
  const argpDot = j2Factor * (5 * cosI * cosI - 1);
  const nCorr = n0 + j2Factor * Math.sqrt(Math.max(0.01, 1 - eccClamped * eccClamped)) * (3 * cosI * cosI - 1);

  const meta = FAMOUS_SATELLITES[norad];
  const detectedStarlink = isStarlink || rawName.toUpperCase().startsWith("STARLINK");
  const launchBatch = objectId.length >= 8 ? objectId.slice(0, 8) : "";

  return {
    norad,
    id: `sat-${norad}`,
    nameZh: meta ? meta.zh : rawName,
    nameEn: rawName,
    objectId,
    launchBatch,
    isStarlink: detectedStarlink,
    isTrain: false,
    trainBatch: "",
    mag: meta ? meta.mag : (detectedStarlink ? 4.2 : 2.8),
    priority: meta ? meta.priority : (detectedStarlink ? 2 : 1),
    epochMs,
    meanMotion,
    raanDeg,
    maDeg: m0Deg,
    a,
    ecc: eccClamped,
    incRad,
    raan0Rad,
    argp0Rad,
    m0Rad,
    nCorr,
    raanDot,
    argpDot,
    periodMin: TWO_PI / nCorr / 60,
  };
}

/** Circular angular span (deg) of an array of angles in [0, 360) */
function circularSpanDeg(angles) {
  if (!angles || angles.length <= 1) return 0;
  const sorted = angles.map((a) => ((a % 360) + 360) % 360).sort((a, b) => a - b);
  let maxGap = 0;
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i] - sorted[i - 1];
    if (gap > maxGap) maxGap = gap;
  }
  const wrapGap = 360 - sorted[sorted.length - 1] + sorted[0];
  if (wrapGap > maxGap) maxGap = wrapGap;
  return Math.max(0, 360 - maxGap);
}

/**
 * Automatically detect recent Starlink Train launch batches from parsed Starlink records.
 * Marks fresh raising-orbit batches (avg MM >= 15.42, ~<440 km) or tightly clustered trains
 * (RAAN spread < 12° and MA span < 75°) among the latest 10 COSPAR launches.
 */
export function detectStarlinkTrains(sats) {
  const byBatch = new Map();
  for (const s of sats) {
    if (!s.launchBatch) continue;
    let list = byBatch.get(s.launchBatch);
    if (!list) {
      list = [];
      byBatch.set(s.launchBatch, list);
    }
    list.push(s);
  }

  const latestBatches = [...byBatch.entries()]
    .filter(([, list]) => list.length >= 6)
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .slice(0, 10);

  const trainBatches = [];
  for (const [batch, list] of latestBatches) {
    const avgMM = list.reduce((acc, s) => acc + s.meanMotion, 0) / list.length;
    const raanSpan = circularSpanDeg(list.map((s) => s.raanDeg));
    const maSpan = circularSpanDeg(list.map((s) => s.maDeg));
    const isFreshTrain = avgMM >= 15.42 || (raanSpan <= 12 && maSpan <= 75);
    if (isFreshTrain) {
      trainBatches.push(batch);
      for (const s of list) {
        s.isTrain = true;
        s.trainBatch = batch;
        s.priority = 7;
        s.mag = avgMM >= 15.65 ? 1.8 : 2.5;
        s.nameZh = `🚂 ${s.nameEn}`;
      }
    }
  }
  return { trainBatches, trainCount: sats.filter((s) => s.isTrain).length };
}

/**
 * Stage 1 fast spatial pre-filter across full Starlink catalog (~11,000+ satellites).
 * Keeps satellites currently above `minAltDeg` (default -8°, ~250-380 local satellites)
 * so per-second Stage 2 propagation runs in <0.3ms on iPhone.
 */
export function selectLocalStarlinkWindow(allStarlink, date, obsLatDeg, obsLonDeg, obsAltM = 20, minAltDeg = -8) {
  if (!allStarlink || !allStarlink.length) return [];
  const local = [];
  for (let i = 0; i < allStarlink.length; i++) {
    const s = allStarlink[i];
    const pos = propagateSatellite(s, date, obsLatDeg, obsLonDeg, obsAltM, null);
    if (pos.alt >= minAltDeg) {
      local.push(s);
    }
  }
  return local;
}

/**
 * Stage 2 per-second propagation over local Starlink window with priority ranking:
 * Locked/Selected > Starlink Train > Sunlit Visible > Elevation, capped at `maxCount`.
 */
export function computeVisibleStarlink(
  localWindow,
  date,
  obsLatDeg,
  obsLonDeg,
  obsAltM = 20,
  sunVecEci = null,
  { maxCount = 60, lockedId = "", selectedId = "" } = {}
) {
  if (!localWindow || !localWindow.length) return [];
  const above = [];
  for (let i = 0; i < localWindow.length; i++) {
    const s = localWindow[i];
    const isFocused = s.id === lockedId || s.id === selectedId;
    const pos = propagateSatellite(s, date, obsLatDeg, obsLonDeg, obsAltM, sunVecEci);
    if (pos.alt <= 0 && !isFocused) continue;
    above.push({ sat: s, ...pos, isFocused });
  }

  above.sort((a, b) => {
    if (a.isFocused !== b.isFocused) return a.isFocused ? -1 : 1;
    if (a.sat.isTrain !== b.sat.isTrain) return a.sat.isTrain ? -1 : 1;
    if (a.sunlit !== b.sunlit) return a.sunlit ? -1 : 1;
    return b.alt - a.alt;
  });

  return above.slice(0, Math.max(10, maxCount));
}

/**
 * Propagate satellite orbital record to topocentric (az, alt, rangeKm, altitudeKm, sunlit) at `date`.
 */
export function propagateSatellite(sat, date, obsLatDeg, obsLonDeg, obsAltM = 20, sunVecEci = null) {
  const dtSec = (date.getTime() - sat.epochMs) / 1000;
  const M = ((sat.m0Rad + sat.nCorr * dtSec) % TWO_PI + TWO_PI) % TWO_PI;

  // Solve Kepler's equation E - e*sin(E) = M via Newton-Raphson
  let E = M + sat.ecc * Math.sin(M);
  for (let i = 0; i < 6; i++) {
    const f = E - sat.ecc * Math.sin(E) - M;
    const fp = 1 - sat.ecc * Math.cos(E);
    E -= f / fp;
  }

  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const sqrtOneMinusE2 = Math.sqrt(Math.max(0, 1 - sat.ecc * sat.ecc));
  const xOrb = sat.a * (cosE - sat.ecc);
  const yOrb = sat.a * sqrtOneMinusE2 * sinE;
  const rKm = Math.hypot(xOrb, yOrb);

  const raan = sat.raan0Rad + sat.raanDot * dtSec;
  const argp = sat.argp0Rad + sat.argpDot * dtSec;
  const cosO = Math.cos(raan), sinO = Math.sin(raan);
  const cosW = Math.cos(argp), sinW = Math.sin(argp);
  const cosI = Math.cos(sat.incRad), sinI = Math.sin(sat.incRad);

  // Perifocal -> ECI (TEME-like)
  const px = cosO * cosW - sinO * sinW * cosI;
  const py = sinO * cosW + cosO * sinW * cosI;
  const pz = sinW * sinI;
  const qx = -cosO * sinW - sinO * cosW * cosI;
  const qy = -sinO * sinW + cosO * cosW * cosI;
  const qz = cosW * sinI;

  const xEci = px * xOrb + qx * yOrb;
  const yEci = py * xOrb + qy * yOrb;
  const zEci = pz * xOrb + qz * yOrb;

  // ECI -> ECEF via Greenwich Mean Sidereal Time
  const gmstRad = gmstDeg(date) * DEG2RAD;
  const cosG = Math.cos(gmstRad), sinG = Math.sin(gmstRad);
  const xEcef = cosG * xEci + sinG * yEci;
  const yEcef = -sinG * xEci + cosG * yEci;
  const zEcef = zEci;

  // Observer WGS84 ECEF position
  const latRad = obsLatDeg * DEG2RAD;
  const lonRad = obsLonDeg * DEG2RAD;
  const sinLat = Math.sin(latRad), cosLat = Math.cos(latRad);
  const sinLon = Math.sin(lonRad), cosLon = Math.cos(lonRad);
  const N = R_EARTH_EQ / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
  const hKm = (obsAltM || 0) / 1000;
  const ox = (N + hKm) * cosLat * cosLon;
  const oy = (N + hKm) * cosLat * sinLon;
  const oz = (N * (1 - WGS84_E2) + hKm) * sinLat;

  // Range vector ECEF -> Topocentric ENU
  const dx = xEcef - ox;
  const dy = yEcef - oy;
  const dz = zEcef - oz;
  const rangeKm = Math.hypot(dx, dy, dz);

  const east = -sinLon * dx + cosLon * dy;
  const north = -sinLat * cosLon * dx - sinLat * sinLon * dy + cosLat * dz;
  const up = cosLat * cosLon * dx + cosLat * sinLon * dy + sinLat * dz;

  const alt = Math.asin(clamp(up / Math.max(rangeKm, 1e-6), -1, 1)) * RAD2DEG;
  const az = normDeg(Math.atan2(east, north) * RAD2DEG);

  // Cylindrical Earth shadow sunlit check
  let sunlit = true;
  if (sunVecEci) {
    const dot = xEci * sunVecEci.x + yEci * sunVecEci.y + zEci * sunVecEci.z;
    if (dot < 0) {
      const perpSq = rKm * rKm - dot * dot;
      if (perpSq < R_EARTH_EQ * R_EARTH_EQ) {
        sunlit = false;
      }
    }
  }

  return {
    az,
    alt,
    rangeKm: Math.round(rangeKm),
    altitudeKm: Math.round(rKm - R_EARTH_EQ),
    sunlit,
  };
}

/** Unit vector toward Sun in ECI equatorial coordinates */
export function sunUnitVectorEci(date, lat, lon) {
  const sun = computeSun(date, lat, lon);
  const ra = sun.ra * DEG2RAD;
  const dec = sun.dec * DEG2RAD;
  return {
    x: Math.cos(dec) * Math.cos(ra),
    y: Math.cos(dec) * Math.sin(ra),
    z: Math.sin(dec),
    sunAlt: sun.trueAlt,
  };
}

/**
 * Compute live sky-pass trajectory arc around `date` (from rise to set, up to ±12 min).
 */
export function computeSatellitePassArc(sat, date, lat, lon, obsAltM = 20, spanMin = 12) {
  const sunVec = sunUnitVectorEci(date, lat, lon);
  const baseMs = date.getTime();
  const stepSec = 25;
  const halfSteps = Math.round((spanMin * 60) / stepSec);
  const pts = [];

  for (let i = -halfSteps; i <= halfSteps; i++) {
    const dt = new Date(baseMs + i * stepSec * 1000);
    const pos = propagateSatellite(sat, dt, lat, lon, obsAltM, sunVec);
    if (pos.alt < -2) continue;
    pts.push({
      timeMs: dt.getTime(),
      offsetMin: (i * stepSec) / 60,
      az: pos.az,
      alt: pos.alt,
      sunlit: pos.sunlit,
    });
  }
  return pts;
}

/**
 * Predict the next high-altitude pass (> minPeakAlt) within maxHours.
 */
export function findNextSatellitePass(sat, startDate, lat, lon, minPeakAlt = 15, maxHours = 36) {
  const startMs = startDate.getTime();
  const stepMs = 60 * 1000; // 1-minute coarse scan
  const totalSteps = Math.round(maxHours * 60);

  let inPass = false;
  let passStartMs = 0;
  let peakAlt = -90;
  let peakMs = 0;
  let peakSunlit = false;
  let bestFallback = null;

  for (let i = 0; i <= totalSteps; i++) {
    const tMs = startMs + i * stepMs;
    const dt = new Date(tMs);
    const pos = propagateSatellite(sat, dt, lat, lon, 20);
    if (pos.alt >= 2) {
      if (!inPass) {
        inPass = true;
        passStartMs = tMs;
        peakAlt = pos.alt;
        peakMs = tMs;
      } else if (pos.alt > peakAlt) {
        peakAlt = pos.alt;
        peakMs = tMs;
      }
    } else if (inPass) {
      if (peakAlt >= minPeakAlt) {
        const peakDt = new Date(peakMs);
        const sunVec = sunUnitVectorEci(peakDt, lat, lon);
        const peakPos = propagateSatellite(sat, peakDt, lat, lon, 20, sunVec);
        peakSunlit = peakPos.sunlit && sunVec.sunAlt < -3;
        const passObj = {
          startDate: new Date(passStartMs),
          peakDate: peakDt,
          endDate: new Date(tMs),
          peakAlt: Math.round(peakAlt),
          peakAz: Math.round(peakPos.az),
          visibleNight: peakSunlit,
        };
        if (peakSunlit) return passObj; // Prefer sunlit twilight/night visible pass!
        if (!bestFallback) bestFallback = passObj;
      }
      inPass = false;
      peakAlt = -90;
    }
  }
  return bestFallback;
}

export function loadCachedSatellites() {
  try {
    const raw = localStorage.getItem(SAT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.records)) return null;
    return {
      fetchedAt: parsed.fetchedAt,
      sats: parsed.records.map(parseGpRecord).filter(Boolean),
    };
  } catch {
    return null;
  }
}

async function fetchJsonTimeout(url, timeoutMs = 9000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: ctrl.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch live CelesTrak stations + brightest visual satellites with 6h localStorage cache.
 */
export async function fetchTrackedSatellites({ forceRefresh = false } = {}) {
  const cached = loadCachedSatellites();
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < SAT_CACHE_TTL_MS && cached.sats.length > 0) {
    return { ...cached, fromCache: true };
  }

  const [stations, visual] = await Promise.all([
    fetchJsonTimeout("https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json").catch(() => []),
    fetchJsonTimeout("https://celestrak.org/NORAD/elements/gp.php?GROUP=visual&FORMAT=json").catch(() => []),
  ]);

  const byNorad = new Map();
  for (const gp of [...(Array.isArray(stations) ? stations : []), ...(Array.isArray(visual) ? visual : [])]) {
    const id = Number(gp.NORAD_CAT_ID);
    if (!Number.isFinite(id) || byNorad.has(id)) continue;
    byNorad.set(id, gp);
  }

  if (byNorad.size === 0) {
    if (cached && cached.sats.length) return { ...cached, fromCache: true, isStale: true };
    throw new Error("無法連線 CelesTrak 衛星軌道資料");
  }

  // Keep all iconic satellites + up to 42 brightest/lowest-orbit visual satellites for crisp performance
  const allParsed = [...byNorad.values()].map(parseGpRecord).filter(Boolean);
  allParsed.sort((a, b) => b.priority - a.priority || a.a - b.a);
  const selectedIds = new Set(allParsed.slice(0, 48).map((s) => s.norad));
  const selectedRaw = [...byNorad.values()].filter((gp) => selectedIds.has(Number(gp.NORAD_CAT_ID)));

  const fetchedAt = Date.now();
  try {
    localStorage.setItem(SAT_CACHE_KEY, JSON.stringify({ fetchedAt, records: selectedRaw }));
  } catch { /* ignore quota */ }

  return {
    fetchedAt,
    sats: selectedRaw.map(parseGpRecord).filter(Boolean).sort((a, b) => b.priority - a.priority),
    fromCache: false,
  };
}

/** Pack Starlink GP JSON entry into compact numeric tuple for Cache API persistence */
function packStarlinkTuple(gp) {
  const norad = Number(gp.NORAD_CAT_ID);
  const epochStr = String(gp.EPOCH || "");
  const epochMs = Date.parse(epochStr.endsWith("Z") ? epochStr : `${epochStr}Z`);
  const mm = Number(gp.MEAN_MOTION);
  if (!Number.isFinite(norad) || !Number.isFinite(epochMs) || !Number.isFinite(mm) || mm <= 0) return null;
  return [
    norad,
    String(gp.OBJECT_NAME || `STARLINK-${norad}`).trim(),
    String(gp.OBJECT_ID || "").trim(),
    epochMs,
    Math.round(mm * 1e6) / 1e6,
    Math.round(Number(gp.ECCENTRICITY ?? 0) * 1e7) / 1e7,
    Math.round(Number(gp.INCLINATION ?? 0) * 1e4) / 1e4,
    Math.round(Number(gp.RA_OF_ASC_NODE ?? 0) * 1e4) / 1e4,
    Math.round(Number(gp.ARG_OF_PERICENTER ?? 0) * 1e4) / 1e4,
    Math.round(Number(gp.MEAN_ANOMALY ?? 0) * 1e4) / 1e4,
  ];
}

/** Load persisted compact Starlink catalog from browser Cache API (no 5MB localStorage limit) */
export async function loadCachedStarlink() {
  if (typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(STARLINK_CACHE_NAME);
    const resp = await cache.match(STARLINK_CACHE_URL);
    if (!resp) return null;
    const parsed = await resp.json();
    if (!parsed || !Array.isArray(parsed.tuples)) return null;
    const sats = parsed.tuples.map((t) => parseGpRecord(t, { isStarlink: true })).filter(Boolean);
    const trainInfo = detectStarlinkTrains(sats);
    return {
      fetchedAt: parsed.fetchedAt || 0,
      sats,
      ...trainInfo,
    };
  } catch {
    return null;
  }
}

let starlinkInFlight = null;

/**
 * On-demand fetch of CelesTrak Starlink GP JSON (~670KB gzipped, 11,000+ satellites)
 * with Cache API 6-hour persistence and CelesTrak 403 rate-limit resilience.
 */
export async function fetchStarlinkSatellites({ forceRefresh = false } = {}) {
  const cached = await loadCachedStarlink();
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < STARLINK_CACHE_TTL_MS && cached.sats.length > 0) {
    return { ...cached, fromCache: true };
  }

  if (starlinkInFlight) return starlinkInFlight;

  starlinkInFlight = (async () => {
    try {
      const rawArr = await fetchJsonTimeout(
        "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json",
        18000
      );
      if (!Array.isArray(rawArr) || rawArr.length === 0) {
        throw new Error("CelesTrak Starlink 資料為空");
      }

      const tuples = [];
      for (let i = 0; i < rawArr.length; i++) {
        const tup = packStarlinkTuple(rawArr[i]);
        if (tup) tuples.push(tup);
      }
      const fetchedAt = Date.now();
      if (typeof caches !== "undefined") {
        try {
          const cache = await caches.open(STARLINK_CACHE_NAME);
          const payload = JSON.stringify({ fetchedAt, tuples });
          await cache.put(
            STARLINK_CACHE_URL,
            new Response(payload, { headers: { "Content-Type": "application/json" } })
          );
        } catch { /* ignore cache storage error */ }
      }

      const sats = tuples.map((t) => parseGpRecord(t, { isStarlink: true })).filter(Boolean);
      const trainInfo = detectStarlinkTrains(sats);
      return {
        fetchedAt,
        sats,
        ...trainInfo,
        fromCache: false,
      };
    } catch (err) {
      if (cached && cached.sats.length > 0) {
        return { ...cached, fromCache: true, isStale: true, rateLimited: String(err.message).includes("403") };
      }
      throw err;
    } finally {
      starlinkInFlight = null;
    }
  })();

  return starlinkInFlight;
}
