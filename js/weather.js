/**
 * js/weather.js — Real-Time Stargazing Weather Suitability & Tonight / 3-Night Forecast Engine.
 *
 * Verified CORS-enabled (Access-Control-Allow-Origin: *) direct browser APIs:
 *  1. Open-Meteo Forecast API (https://api.open-meteo.com/v1/forecast):
 *     Global 96h hourly cloud_cover (total/low/mid/high), visibility, humidity, dew point,
 *     precipitation probability, temperature, wind speed (with 90m DEM elevation model).
 *  2. Hong Kong Observatory Open Data JSON APIs (when observer is within Hong Kong):
 *     - rhrread : 27 real-time stations temp/humidity/18-district rainfall & active warnings
 *     - LTMV    : 10-minute mean optical visibility (Central, Chek Lap Kok, Sai Wan Ho, Waglan Island)
 *     - flw     : Human-edited local tonight weather forecast & outlook
 *     - fnd     : 9-day weather forecast (matched to Tonight / Tomorrow / Day-after cards)
 *     - swt     : Special Weather Tips (pre-warning gusts, rainbands, mountain fog)
 *     - LHL     : Past-hour regional lightning count (NT East/West, HK & Kowloon, Lantau)
 */

import { clamp, computeSun } from "./astro.js";

const CACHE_PREFIX = "localskymap_weather_v1_";
const CACHE_FRESH_MS = 20 * 60 * 1000; // 20 minutes

/** Standard WGS84 coordinates for all 27 HKO rhrread temperature stations */
export const HKO_TEMP_STATIONS = {
  "京士柏": { lat: 22.3119, lon: 114.1728 },
  "香港天文台": { lat: 22.3019, lon: 114.1742 },
  "黃竹坑": { lat: 22.2478, lon: 114.1736 },
  "打鼓嶺": { lat: 22.5286, lon: 114.1567 },
  "流浮山": { lat: 22.4689, lon: 113.9836 },
  "大埔": { lat: 22.4461, lon: 114.1789 },
  "沙田": { lat: 22.4025, lon: 114.2100 },
  "屯門": { lat: 22.3906, lon: 113.9642 },
  "將軍澳": { lat: 22.3158, lon: 114.2556 },
  "西貢": { lat: 22.3756, lon: 114.2744 },
  "長洲": { lat: 22.2011, lon: 114.0267 },
  "赤鱲角": { lat: 22.3094, lon: 113.9219 },
  "青衣": { lat: 22.3442, lon: 114.1100 },
  "石崗": { lat: 22.4361, lon: 114.0847 },
  "荃灣可觀": { lat: 22.3836, lon: 114.1078 },
  "荃灣城門谷": { lat: 22.3756, lon: 114.1267 },
  "香港公園": { lat: 22.2783, lon: 114.1622 },
  "筲箕灣": { lat: 22.2817, lon: 114.2361 },
  "九龍城": { lat: 22.3350, lon: 114.1847 },
  "跑馬地": { lat: 22.2706, lon: 114.1836 },
  "黃大仙": { lat: 22.3394, lon: 114.2053 },
  "赤柱": { lat: 22.2142, lon: 114.2186 },
  "觀塘": { lat: 22.3186, lon: 114.2247 },
  "深水埗": { lat: 22.3358, lon: 114.1369 },
  "啟德跑道公園": { lat: 22.3097, lon: 114.2133 },
  "元朗公園": { lat: 22.4408, lon: 114.0183 },
  "大美督": { lat: 22.4753, lon: 114.2375 },
};

/** Standard WGS84 coordinates for the 4 HKO LTMV visibility stations */
export const HKO_VIS_STATIONS = {
  "中環": { lat: 22.2889, lon: 114.1558 },
  "赤鱲角": { lat: 22.3094, lon: 113.9219 },
  "西灣河": { lat: 22.2856, lon: 114.2225 },
  "橫瀾島": { lat: 22.1822, lon: 114.3033 },
};

/** Haversine distance in kilometers */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Determine whether coordinates fall inside Hong Kong SAR */
export function isInHongKong(lat, lon) {
  return lat >= 22.12 && lat <= 22.58 && lon >= 113.82 && lon <= 114.46;
}

/** Determine which HKO LHL lightning region covers a Hong Kong coordinate */
export function getHkLightningRegion(lat, lon) {
  if (lon < 114.05 && lat < 22.35) return "大嶼山";
  if (lat < 22.345) return "港島及九龍";
  if (lon >= 114.145) return "新界東";
  return "新界西";
}

/** Match nearest HKO rhrread temperature station to observer coordinates */
export function findNearestHkoStation(lat, lon, tempData = []) {
  let best = null;
  for (const row of tempData) {
    const coord = HKO_TEMP_STATIONS[row.place];
    if (!coord) continue;
    const distKm = haversineKm(lat, lon, coord.lat, coord.lon);
    if (!best || distKm < best.distKm) {
      best = { place: row.place, tempC: Number(row.value), distKm };
    }
  }
  return best;
}

/** Match nearest HKO LTMV visibility station */
export function findNearestHkoVisibility(lat, lon, ltmvData = []) {
  let best = null;
  for (const row of ltmvData) {
    if (!Array.isArray(row) || row.length < 3) continue;
    const place = String(row[1]).trim();
    const coord = HKO_VIS_STATIONS[place];
    if (!coord) continue;
    const m = String(row[2]).match(/([\d.]+)/);
    const visKm = m ? parseFloat(m[1]) : null;
    if (visKm == null || Number.isNaN(visKm)) continue;
    const distKm = haversineKm(lat, lon, coord.lat, coord.lon);
    if (!best || distKm < best.distKm) {
      best = { place, visKm, rawText: String(row[2]).trim(), obsTime: String(row[0]), distKm };
    }
  }
  return best;
}

/** Parse HKO LHL past-hour lightning rows into regional + territory totals */
export function parseHkoLightning(lhlData = [], regionName = "") {
  let totalAll = 0;
  let regionTotal = 0;
  let period = "";
  for (const row of lhlData) {
    if (!Array.isArray(row) || row.length < 4) continue;
    period = String(row[0] || period);
    const reg = String(row[2] || "").trim();
    const cnt = parseInt(row[3], 10) || 0;
    totalAll += cnt;
    if (reg === regionName) regionTotal += cnt;
  }
  return { totalAll, regionTotal, regionName, period };
}

/** Classify 0..100 stargazing suitability score into 5 clear tiers */
export function classifyStargazingScore(score) {
  if (score >= 80) return { key: "excellent", label: "極佳", color: "#22c55e", icon: "✨" };
  if (score >= 60) return { key: "good", label: "良好", color: "#38bdf8", icon: "🌙" };
  if (score >= 40) return { key: "fair", label: "普通", color: "#f59e0b", icon: "⛅" };
  if (score >= 20) return { key: "poor", label: "較差", color: "#f97316", icon: "☁️" };
  return { key: "bad", label: "不宜觀星", color: "#ef4444", icon: "🌧" };
}

/**
 * Compute stargazing suitability score (0..100) for a single hourly weather snapshot.
 *
 * @param {object} h - Hourly metrics: { cloudTotal, cloudLow, cloudMid, cloudHigh, visibilityKm, rh, tempC, dewPointC, precipProb, windKmh }
 * @param {object} [opts] - Optional real-time local overrides: { hkoWarnings, hkoRainfallMm, hkoLightningRegion, hkoLightningAll, hkoVisKm }
 */
export function evaluateHourStargazing(h, opts = {}) {
  const cTotal = clamp(Number(h.cloudTotal ?? 0), 0, 100);
  const cLow = clamp(Number(h.cloudLow ?? cTotal), 0, 100);
  const cMid = clamp(Number(h.cloudMid ?? 0), 0, 100);
  const cHigh = clamp(Number(h.cloudHigh ?? 0), 0, 100);

  // Low clouds block almost everything & reflect urban light dome; high thin cirrus is less opaque
  const weightedLayers = Math.min(100, cLow * 1.0 + cMid * 0.8 + cHigh * 0.42);
  const effectiveCloudPct = clamp(Math.max(cTotal * 0.85, weightedLayers), 0, 100);

  const visKm = opts.hkoVisKm != null ? opts.hkoVisKm : (h.visibilityKm != null ? h.visibilityKm : 24);
  const rh = h.rh != null ? clamp(Number(h.rh), 0, 100) : 60;
  const tempC = h.tempC != null ? Number(h.tempC) : 20;
  const dewPointC = h.dewPointC != null ? Number(h.dewPointC) : tempC - 5;
  const dewSpreadC = tempC - dewPointC;
  const precipProb = clamp(Number(h.precipProb ?? 0), 0, 100);
  const windKmh = Math.max(0, Number(h.windKmh ?? 0));

  let score = 100;
  const notes = [];

  // 1. Cloud cover penalty (up to -76 pts)
  const cloudPenalty = Math.pow(effectiveCloudPct / 100, 1.12) * 76;
  score -= cloudPenalty;
  if (effectiveCloudPct >= 75) notes.push("雲層厚重");
  else if (effectiveCloudPct >= 45) notes.push("多雲遮蔽");
  else if (effectiveCloudPct <= 20) notes.push("大致天晴");

  // 2. Precipitation probability & active HKO rain
  const activeRainMm = Number(opts.hkoRainfallMm || 0);
  const precipWarn = precipProb >= 40 || activeRainMm > 0;
  if (activeRainMm > 0) {
    score = Math.min(score - 35, 18);
    notes.push(`實測有雨 (${activeRainMm.toFixed(1)}mm)`);
  } else if (precipProb >= 60) {
    score = Math.min(score - 28, 25);
    notes.push(`降雨機率高 (${Math.round(precipProb)}%)`);
  } else if (precipProb >= 30) {
    score -= (precipProb - 20) * 0.4;
    notes.push(`間中有雨風險 (${Math.round(precipProb)}%)`);
  }

  // 3. Optical visibility / atmospheric transparency
  let visPenalty = 0;
  if (visKm < 6) {
    visPenalty = 24;
    notes.push(`能見度甚低 (${visKm.toFixed(1)}km)`);
  } else if (visKm < 12) {
    visPenalty = 14;
    notes.push(`煙霞／薄霧 (${visKm.toFixed(0)}km)`);
  } else if (visKm < 20) {
    visPenalty = 6;
  }
  score -= visPenalty;

  // 4. Humidity & dew-point spread (fogging on mountain ridges & binocular lenses)
  const dewRisk = dewSpreadC <= 2.0 || rh >= 88;
  if (dewSpreadC <= 1.0 || rh >= 94) {
    score -= 12;
    notes.push("極高結露／山頭起霧風險");
  } else if (dewRisk) {
    score -= 6;
    notes.push("注意結露防霧");
  }

  // 5. Wind speed (handheld binoculars / tripod stability)
  const windWarn = windKmh >= 30;
  if (windKmh >= 42) {
    score -= 12;
    notes.push(`強風 (${Math.round(windKmh)} km/h)`);
  } else if (windWarn) {
    score -= 6;
    notes.push(`風勢較大 (${Math.round(windKmh)} km/h)`);
  }

  // 6. Active HKO severe warnings or nearby lightning
  const warnings = Array.isArray(opts.hkoWarnings) ? opts.hkoWarnings : [];
  const severeWarn = warnings.some((w) => /暴雨|雷暴|熱帶氣旋|烈風|暴風|颶風|山泥傾瀉/.test(w));
  const lightningNear = (opts.hkoLightningRegion || 0) > 0;
  const lightningAny = (opts.hkoLightningAll || 0) >= 5;
  if (severeWarn || lightningNear) {
    score = Math.min(score, 15);
    if (lightningNear) notes.unshift(`本區過去1小時有 ${opts.hkoLightningRegion} 次閃電`);
  } else if (lightningAny) {
    score = Math.min(score, 28);
    notes.unshift(`本港境內有閃電活動`);
  }

  score = Math.round(clamp(score, 0, 100));
  const tier = classifyStargazingScore(score);

  return {
    score,
    grade: tier.label,
    tierKey: tier.key,
    color: tier.color,
    icon: tier.icon,
    effectiveCloudPct: Math.round(effectiveCloudPct),
    visibilityKm: Math.round(visKm * 10) / 10,
    dewSpreadC: Math.round(dewSpreadC * 10) / 10,
    dewRisk,
    windWarn,
    precipWarn,
    severeWarn: severeWarn || lightningNear,
    summary: notes.slice(0, 2).join(" · ") || "天色清朗通透",
  };
}

/** Parse local ISO string 'YYYY-MM-DDTHH:MM' from Open-Meteo cleanly */
function parseLocalIsoHour(isoStr) {
  const [dPart, tPart] = String(isoStr).split("T");
  if (!dPart || !tPart) return new Date(isoStr);
  const [y, mo, d] = dPart.split("-").map(Number);
  const [hh, mm] = tPart.split(":").map(Number);
  return new Date(y, mo - 1, d, hh, mm || 0, 0, 0);
}

function formatYmd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

function formatHH00(date) {
  return `${String(date.getHours()).padStart(2, "0")}:00`;
}

/** Find the best contiguous dark-sky stargazing window from an array of night hour entries */
export function findGoldenStargazingWindow(nightHours) {
  if (!nightHours || !nightHours.length) return null;

  // Prefer hours where Sun is below -6° (nautical/astro dark)
  const darkHours = nightHours.filter((h) => h.sunAlt <= -6);
  const pool = darkHours.length ? darkHours : nightHours;

  // Search longest/highest-scoring contiguous block with score >= 60
  let bestBlock = null;
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    const avg = cur.reduce((s, x) => s + x.eval.score, 0) / cur.length;
    const rank = cur.length * 12 + avg;
    if (!bestBlock || rank > bestBlock.rank) {
      bestBlock = { hours: [...cur], avg: Math.round(avg), rank };
    }
    cur = [];
  };

  for (const h of pool) {
    if (h.eval.score >= 60) {
      cur.push(h);
    } else {
      flush();
    }
  }
  flush();

  if (bestBlock) {
    const first = bestBlock.hours[0];
    const last = bestBlock.hours[bestBlock.hours.length - 1];
    const endDate = new Date(last.timeMs + 3600000);
    const avgCloud = Math.round(
      bestBlock.hours.reduce((s, x) => s + x.eval.effectiveCloudPct, 0) / bestBlock.hours.length
    );
    return {
      isGood: true,
      startMs: first.timeMs,
      endMs: endDate.getTime(),
      label: `${formatHH00(new Date(first.timeMs))} – ${formatHH00(endDate)}`,
      avgScore: bestBlock.avg,
      avgCloud,
      peakScore: Math.max(...bestBlock.hours.map((x) => x.eval.score)),
    };
  }

  // Fallback: pick single highest-scoring dark hour even if below 60
  let peak = pool[0];
  for (const h of pool) {
    if (h.eval.score > peak.eval.score) peak = h;
  }
  return {
    isGood: false,
    startMs: peak.timeMs,
    endMs: peak.timeMs + 3600000,
    label: `${formatHH00(new Date(peak.timeMs))} 相對較佳`,
    avgScore: peak.eval.score,
    avgCloud: peak.eval.effectiveCloudPct,
    peakScore: peak.eval.score,
  };
}

/** Build tonight's hourly list and 3-night summary from evaluated Open-Meteo hours */
export function buildNightForecasts(hourlyEntries, lat, lon, nowDate, hkoFndList = []) {
  // Define base "evening anchor" day: if currently before 06:00, "Tonight" is last night -> this morning!
  const anchor = new Date(nowDate);
  if (anchor.getHours() < 6) {
    anchor.setDate(anchor.getDate() - 1);
  }
  anchor.setHours(18, 0, 0, 0);

  const nightLabels = ["今晚", "明晚", "後晚"];
  const nights = [];

  for (let n = 0; n < 3; n++) {
    const startMs = anchor.getTime() + n * 24 * 3600000;
    const endMs = startMs + 12 * 3600000; // 18:00 to next-day 06:00
    const slice = hourlyEntries.filter((h) => h.timeMs >= startMs && h.timeMs <= endMs);

    const golden = findGoldenStargazingWindow(slice);
    const darkSlice = slice.filter((h) => h.sunAlt <= -6);
    const statsPool = darkSlice.length ? darkSlice : slice;

    const avgScore = statsPool.length
      ? Math.round(statsPool.reduce((s, x) => s + x.eval.score, 0) / statsPool.length)
      : 0;
    const peakScore = statsPool.length
      ? Math.max(...statsPool.map((x) => x.eval.score))
      : 0;
    const avgCloud = statsPool.length
      ? Math.round(statsPool.reduce((s, x) => s + x.eval.effectiveCloudPct, 0) / statsPool.length)
      : 0;
    const minVisKm = statsPool.length
      ? Math.round(Math.min(...statsPool.map((x) => x.eval.visibilityKm)) * 10) / 10
      : 0;
    const hasDewRisk = statsPool.some((x) => x.eval.dewRisk);

    const startDate = new Date(startMs);
    const ymd = formatYmd(startDate);
    const hkoDay = hkoFndList.find((d) => d.forecastDate === ymd) || null;
    const tier = classifyStargazingScore(peakScore);

    nights.push({
      index: n,
      title: nightLabels[n],
      dateLabel: `${startDate.getMonth() + 1}/${startDate.getDate()}`,
      ymd,
      hours: slice,
      golden,
      avgScore,
      peakScore,
      avgCloud,
      minVisKm,
      hasDewRisk,
      grade: tier.label,
      color: tier.color,
      icon: tier.icon,
      hkoForecast: hkoDay ? hkoDay.forecastWeather : "",
      hkoPsr: hkoDay ? hkoDay.PSR : "",
    });
  }

  return nights;
}

/** Find the hourly weather entry closest to an arbitrary Date (used for Time Travel + cloud attenuation) */
export function getWeatherSnapshotForDate(weatherData, date) {
  if (!weatherData || !weatherData.hourly || !weatherData.hourly.length) return null;
  const targetMs = date.getTime();
  // If within 45 min of now and we have fused current snapshot, use it directly
  if (weatherData.current && Math.abs(targetMs - weatherData.fetchedAt) < 45 * 60000) {
    return weatherData.current;
  }
  let best = weatherData.hourly[0];
  let bestDiff = Math.abs(best.timeMs - targetMs);
  for (const h of weatherData.hourly) {
    const diff = Math.abs(h.timeMs - targetMs);
    if (diff < bestDiff) {
      best = h;
      bestDiff = diff;
    }
  }
  // Only apply forecast snapshot if within 3 hours of available forecast range
  if (bestDiff > 3 * 3600000) return null;
  return best;
}

function cacheKey(lat, lon) {
  const gLat = (Math.round(lat * 20) / 20).toFixed(2);
  const gLon = (Math.round(lon * 20) / 20).toFixed(2);
  return `${CACHE_PREFIX}${gLat}_${gLon}`;
}

export function loadCachedWeather(lat, lon) {
  try {
    const raw = localStorage.getItem(cacheKey(lat, lon));
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveCachedWeather(lat, lon, data) {
  try {
    localStorage.setItem(cacheKey(lat, lon), JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

async function fetchJsonWithTimeout(url, timeoutMs = 9000) {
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
 * Fetch real-time + 3-night stargazing weather data (Open-Meteo + HKO Open Data in Hong Kong).
 */
export async function fetchStargazingWeather(lat, lon, { forceRefresh = false } = {}) {
  const cached = loadCachedWeather(lat, lon);
  const nowMs = Date.now();
  if (!forceRefresh && cached && nowMs - cached.fetchedAt < CACHE_FRESH_MS) {
    return { ...cached, fromCache: true, isStale: false };
  }

  const inHK = isInHongKong(lat, lon);
  const omUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,` +
    `relative_humidity_2m,dew_point_2m,precipitation_probability,temperature_2m,wind_speed_10m` +
    `&forecast_days=4&timezone=auto`;

  try {
    const omPromise = fetchJsonWithTimeout(omUrl, 10000);
    const hkoPromises = inHK
      ? [
          fetchJsonWithTimeout("https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=tc").catch(() => null),
          fetchJsonWithTimeout("https://data.weather.gov.hk/weatherAPI/opendata/opendata.php?dataType=LTMV&lang=tc&rformat=json").catch(() => null),
          fetchJsonWithTimeout("https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=flw&lang=tc").catch(() => null),
          fetchJsonWithTimeout("https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=fnd&lang=tc").catch(() => null),
          fetchJsonWithTimeout("https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=swt&lang=tc").catch(() => null),
          fetchJsonWithTimeout("https://data.weather.gov.hk/weatherAPI/opendata/opendata.php?dataType=LHL&lang=tc&rformat=json").catch(() => null),
        ]
      : [];

    const [om, rhrread, ltmv, flw, fnd, swt, lhl] = await Promise.all([omPromise, ...hkoPromises]);

    // Parse HKO local context if available
    let hko = null;
    if (inHK && (rhrread || ltmv || flw || fnd)) {
      const nearestStation = rhrread?.temperature?.data
        ? findNearestHkoStation(lat, lon, rhrread.temperature.data)
        : null;
      const nearestVis = ltmv?.data ? findNearestHkoVisibility(lat, lon, ltmv.data) : null;
      const hkRegion = getHkLightningRegion(lat, lon);
      const lightning = lhl?.data ? parseHkoLightning(lhl.data, hkRegion) : null;

      // Max rainfall reported across HK districts in past hour (or matched district)
      const rainRows = rhrread?.rainfall?.data || [];
      let maxRainMm = 0;
      for (const r of rainRows) {
        if (typeof r.max === "number" && r.max > maxRainMm) maxRainMm = r.max;
      }

      const hkoRh = rhrread?.humidity?.data?.[0]?.value ?? null;
      const warnings = Array.isArray(rhrread?.warningMessage)
        ? rhrread.warningMessage.filter(Boolean)
        : [];
      const swtList = Array.isArray(swt?.swt) ? swt.swt.map((x) => x.desc).filter(Boolean) : [];

      hko = {
        nearestStation,
        nearestVis,
        humidityPct: hkoRh,
        maxRainMm,
        warnings,
        swt: swtList,
        lightning,
        flw: flw
          ? {
              period: flw.forecastPeriod || "",
              desc: flw.forecastDesc || "",
              outlook: flw.outlook || "",
              general: flw.generalSituation || "",
              updateTime: flw.updateTime || "",
            }
          : null,
        fndList: Array.isArray(fnd?.weatherForecast) ? fnd.weatherForecast : [],
        updateTime: rhrread?.updateTime || flw?.updateTime || "",
      };
    }

    // Build evaluated hourly array from Open-Meteo
    const H = om.hourly || {};
    const times = H.time || [];
    const hourly = [];
    for (let i = 0; i < times.length; i++) {
      const dt = parseLocalIsoHour(times[i]);
      const sun = computeSun(dt, lat, lon);
      const raw = {
        timeIso: times[i],
        timeMs: dt.getTime(),
        hourLabel: formatHH00(dt),
        sunAlt: sun.trueAlt,
        cloudTotal: H.cloud_cover?.[i] ?? 0,
        cloudLow: H.cloud_cover_low?.[i] ?? 0,
        cloudMid: H.cloud_cover_mid?.[i] ?? 0,
        cloudHigh: H.cloud_cover_high?.[i] ?? 0,
        visibilityKm: Math.round(((H.visibility?.[i] ?? 24000) / 1000) * 10) / 10,
        rh: H.relative_humidity_2m?.[i] ?? 65,
        tempC: H.temperature_2m?.[i] ?? 20,
        dewPointC: H.dew_point_2m?.[i] ?? 15,
        precipProb: H.precipitation_probability?.[i] ?? 0,
        windKmh: Math.round(H.wind_speed_10m?.[i] ?? 0),
      };
      raw.eval = evaluateHourStargazing(raw);
      hourly.push(raw);
    }

    // Build current-hour fused snapshot (blending Open-Meteo cloud layers with live HKO obs in HK)
    const nowDate = new Date(nowMs);
    let curBase = hourly[0];
    let minDiff = Infinity;
    for (const h of hourly) {
      const d = Math.abs(h.timeMs - nowMs);
      if (d < minDiff) {
        minDiff = d;
        curBase = h;
      }
    }

    const currentFused = curBase ? { ...curBase } : null;
    if (currentFused && hko) {
      if (hko.nearestVis) currentFused.visibilityKm = hko.nearestVis.visKm;
      currentFused.eval = evaluateHourStargazing(currentFused, {
        hkoWarnings: hko.warnings,
        hkoRainfallMm: hko.maxRainMm,
        hkoVisKm: hko.nearestVis ? hko.nearestVis.visKm : null,
        hkoLightningRegion: hko.lightning ? hko.lightning.regionTotal : 0,
        hkoLightningAll: hko.lightning ? hko.lightning.totalAll : 0,
      });
    }

    const nights = buildNightForecasts(hourly, lat, lon, nowDate, hko ? hko.fndList : []);
    const sources = ["Open-Meteo（全球分層雲量與海拔模型）"];
    if (hko) sources.push("香港天文台開放數據（rhrread / LTMV / flw / fnd / swt / LHL）");

    const result = {
      lat,
      lon,
      elevationM: om.elevation ?? null,
      inHK,
      fetchedAt: nowMs,
      current: currentFused,
      hourly,
      nights,
      hko,
      sources,
      fromCache: false,
      isStale: false,
    };

    saveCachedWeather(lat, lon, result);
    return result;
  } catch (err) {
    if (cached) {
      return { ...cached, fromCache: true, isStale: true, error: err.message };
    }
    throw err;
  }
}
