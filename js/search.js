/**
 * js/search.js — Offline Celestial Object Search Engine & Tonight's Best Recommender.
 *
 * Indexes:
 *  - Solar System (Sun, Moon, Mercury, Venus, Mars, Jupiter, Saturn)
 *  - 88 IAU Constellations (bilingual zh / en / IAU 3-letter ID)
 *  - 121 Deep Sky Objects (all 110 Messier M1..M110 + 11 iconic NGC/LMC/SMC/Clusters)
 *  - ~2,000 Named & Bayer Stars + instant exact "HIP <id>" lookup across all 13,144 stars
 */

import {
  computeMoon,
  computeObject24hProfile,
  computePlanets,
  computeSun,
  createSkyTransform,
  findNextRiseTime,
  findTonightDarkTime,
  lstDeg,
  raDecToAltAzFast,
} from "./astro.js";
import {
  binocularDsoVisibility,
  binocularLimitingMag,
  computeSkyState,
  dsoVisibility,
  effectiveLimitingMag,
} from "./visibility.js";
import { computeCometPosition, computeEarthHeliocentricEcl } from "./comets.js";
import { findNextSatellitePass, propagateSatellite, sunUnitVectorEci } from "./satellites.js";

function fmtHHMM(date) {
  if (!date) return "--:--";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** Attach concise tonight observing window summary via 24h profile */
function attachObservingSummary(enrichedItem, date, lat, lon) {
  const prof = computeObject24hProfile(enrichedItem, date, lat, lon);
  let observingSummary = "";
  let hasGoodWindow = false;

  if (prof.status === "never") {
    observingSummary = "此緯度全年不可見";
  } else if (prof.bestWindow) {
    hasGoodWindow = true;
    const s = fmtHHMM(prof.bestWindow.startDate);
    const e = fmtHHMM(prof.bestWindow.endDate);
    const tr = fmtHHMM(prof.transitTime);
    observingSummary = `適合觀測 ${s}–${e} · 中天 ${tr} (+${Math.round(prof.transitAlt)}°)`;
  } else if (enrichedItem.kind === "sun") {
    observingSummary = prof.riseTime && prof.setTime
      ? `日出 ${fmtHHMM(prof.riseTime)} · 日落 ${fmtHHMM(prof.setTime)}`
      : "日間天體";
  } else {
    observingSummary = `今晚暗空時段仰角過低（中天 ${fmtHHMM(prof.transitTime)}）`;
  }

  return {
    ...enrichedItem,
    observingSummary,
    hasGoodWindow,
    bestWindow: prof.bestWindow,
    transitTime: prof.transitTime,
    transitAlt: prof.transitAlt,
  };
}

/** Build reusable static search index once catalogs are loaded */
export function buildSearchIndex({ stars, constellations, dsos, dsosNgc = [] }) {
  const entries = [];
  const hipMap = new Map();
  const conById = new Map();

  // 1. Constellations (deduplicate Serpens Caput/Cauda for search cleanly)
  if (constellations) {
    const seenCon = new Set();
    for (const c of constellations) {
      if (!conById.has(c.id)) conById.set(c.id, c);
      if (seenCon.has(c.id)) continue;
      seenCon.add(c.id);
      entries.push({
        id: `con-${c.id}`,
        kind: "constellation",
        constId: c.id,
        nameZh: c.zh,
        nameEn: c.en,
        ra: c.ra,
        dec: c.dec,
        mag: null,
        rank: c.rank || 2,
        searchText: `${c.zh} ${c.en} ${c.id}`.toLowerCase(),
      });
    }
  }

  // 2. Deep Sky Objects (110 Messier + curated + 109 Caldwell C1..C109 + 904 bright OpenNGC)
  const addDso = (d, defaultCat) => {
    const con = conById.get(d.const);
    const cat = d.catalog || (String(d.id).startsWith("M") && /^M\d+$/.test(d.id) ? "messier" : defaultCat);
    const ngcSpaced = d.ngc ? d.ngc.replace(/^(NGC|IC)(\d)/, "$1 $2") : "";
    const calTag = d.caldwell ? `caldwell ${d.caldwell} 科德韋爾` : "";
    const catBadge = cat === "caldwell" ? `科德韋爾 ${d.caldwell}` : cat === "ngc" ? "NGC" : "";
    entries.push({
      id: `dso-${d.id}`,
      kind: "dso",
      dso: d,
      dsoCatalog: cat,
      cultureLabel: catBadge,
      constId: d.const || "",
      nameZh: d.nameZh.startsWith(d.id) ? d.nameZh : `${d.id} ${d.nameZh}`,
      nameEn: d.nameEn.includes(d.id) ? d.nameEn : `${d.id} ${d.nameEn}`,
      shortId: d.id,
      ra: d.ra,
      dec: d.dec,
      mag: d.mag,
      searchText: `${d.id} ${d.ngc || ""} ${ngcSpaced} ${calTag} ${d.nameZh} ${d.nameEn} ${d.const || ""} ${con ? con.zh + " " + con.en : ""}`.toLowerCase(),
    });
  };
  if (dsos) {
    for (const d of dsos) addDso(d, "messier");
  }
  if (dsosNgc) {
    for (const d of dsosNgc) addDso(d, "ngc");
  }

  // 3. Stars (index all named/Bayer stars + map every HIP for direct "HIP <num>" lookup)
  if (stars && stars.stars) {
    const names = stars.names || {};
    for (const s of stars.stars) {
      const [hip, ra, dec, mag, bv] = s;
      const hipStr = String(hip);
      const nameObj = names[hipStr];
      hipMap.set(hip, { hip, ra, dec, mag, bv, nameObj });

      if (nameObj && (nameObj.zh || nameObj.en || (nameObj.bayer && mag <= 5.5))) {
        const con = conById.get(nameObj.c);
        const bayerFull = nameObj.bayer && nameObj.c ? `${nameObj.bayer} ${nameObj.c}` : (nameObj.bayer || "");
        entries.push({
          id: `star-${hip}`,
          kind: "star",
          hip,
          constId: nameObj.c || "",
          bayer: nameObj.bayer || "",
          nameZh: nameObj.zh || (bayerFull ? `${con ? con.zh : nameObj.c} ${nameObj.bayer}` : `HIP ${hip}`),
          nameEn: nameObj.en || bayerFull || `HIP ${hip}`,
          ra,
          dec,
          mag,
          bv,
          searchText: `${nameObj.zh || ""} ${nameObj.en || ""} ${bayerFull} hip${hip} hip ${hip} ${con ? con.zh + " " + con.en : ""}`.toLowerCase(),
        });
      }
    }
  }

  return { entries, hipMap, conById };
}

/** Build live Solar System entries for the current date */
function buildSolarEntries({ sun, moon, planets }) {
  const list = [];
  if (moon) {
    list.push({
      id: "moon",
      kind: "moon",
      moon,
      nameZh: `月球（${moon.phaseZh}）`,
      nameEn: "Moon",
      ra: moon.ra,
      dec: moon.dec,
      az: moon.az,
      alt: moon.alt,
      mag: moon.mag,
      searchText: `月球 月亮 moon ${moon.phaseZh} ${moon.phaseEn}`.toLowerCase(),
    });
  }
  if (planets) {
    for (const p of planets) {
      list.push({
        id: `planet-${p.id}`,
        kind: "planet",
        planetId: p.id,
        planet: p,
        nameZh: p.nameZh,
        nameEn: p.nameEn,
        ra: p.ra,
        dec: p.dec,
        az: p.az,
        alt: p.alt,
        mag: p.mag,
        searchText: `${p.nameZh} ${p.nameEn} planet 行星`.toLowerCase(),
      });
    }
  }
  if (sun) {
    list.push({
      id: "sun",
      kind: "sun",
      sun,
      nameZh: "太陽",
      nameEn: "Sun",
      ra: sun.ra,
      dec: sun.dec,
      az: sun.az,
      alt: sun.alt,
      mag: sun.mag,
      searchText: "太陽 日頭 sun",
    });
  }
  return list;
}

/** Evaluate live visibility badge & rise time for a search result */
function enrichResult(item, { tf, date, lat, lon, skyState, binocConfig, includeRise = true }) {
  let az = item.az;
  let alt = item.alt;
  if (az == null || alt == null) {
    const hor = raDecToAltAzFast(item.ra, item.dec, tf);
    az = hor.az;
    alt = hor.alt;
  }

  let visStatus = "below";
  let visLabel = "地平線下";
  let nextRise = null;

  if (alt <= 0.5) {
    visStatus = "below";
    if (includeRise) {
      nextRise = findNextRiseTime(item, date, lat, lon, 5);
      if (nextRise.status === "never") visLabel = "此緯度不可見";
      else if (nextRise.status === "rises" && nextRise.date) {
        const hh = String(nextRise.date.getHours()).padStart(2, "0");
        const mm = String(nextRise.date.getMinutes()).padStart(2, "0");
        visLabel = `${hh}:${mm} 升起`;
      }
    }
  } else if (item.kind === "constellation") {
    visStatus = "naked";
    visLabel = `仰角 +${Math.round(alt)}°`;
  } else if (item.kind === "dso") {
    const nVis = dsoVisibility(item.dso, alt, az, skyState);
    if (nVis.visible) {
      visStatus = "naked";
      visLabel = "肉眼可見";
    } else {
      const bVis = binocularDsoVisibility(item.dso, alt, az, binocConfig, skyState);
      if (bVis.visible) {
        visStatus = "binoc";
        visLabel = `${binocConfig.mag}×${binocConfig.apertureMm} 雙筒可見`;
      } else {
        visStatus = "faint";
        visLabel = "需更暗天空／望遠鏡";
      }
    }
  } else {
    const lim = effectiveLimitingMag(alt, az, skyState);
    const bLim = binocularLimitingMag(lim, binocConfig, skyState);
    if (item.mag <= lim + 0.1) {
      visStatus = "naked";
      visLabel = "肉眼可見";
    } else if (item.mag <= bLim + 0.1) {
      visStatus = "binoc";
      visLabel = `${binocConfig.mag}×${binocConfig.apertureMm} 雙筒可見`;
    } else {
      visStatus = "faint";
      visLabel = "目前光害不可見";
    }
  }

  return {
    ...item,
    az,
    alt,
    visStatus,
    visLabel,
    nextRise,
  };
}

/**
 * Build searchable entries for enabled non-western sky cultures (both asterisms AND native star names).
 */
export function buildCultureSearchEntries({
  enabledCultureIds = [],
  cultureManifest = [],
  cultureCache = null,
  cultureStarNames = null,
  hipMap = null,
}) {
  const out = [];
  const metaById = new Map((cultureManifest || []).map((m) => [m.id, m]));

  for (const cid of enabledCultureIds) {
    if (cid === "western") continue;
    const meta = metaById.get(cid);
    const cultureLabel = meta ? meta.zh : cid;

    // 1. Asterisms / constellations in this culture
    const list = cultureCache && typeof cultureCache.get === "function" ? cultureCache.get(cid) : null;
    if (Array.isArray(list)) {
      for (const c of list) {
        out.push({
          id: `c_${cid}_${c.id}`,
          kind: "constellation",
          cultureId: cid,
          cultureLabel,
          constId: c.id,
          nameZh: c.zh || c.en,
          nameEn: c.en && c.en !== c.zh ? c.en : cultureLabel,
          ra: c.ra,
          dec: c.dec,
          mag: null,
          rank: c.prio || 2,
          searchText: `${c.zh || ""} ${c.en || ""} ${cultureLabel} ${cid}`.toLowerCase(),
        });
      }
    }

    // 2. Native star names in this culture (mapped via exact HIP to stars.json)
    const starArr = cultureStarNames && cultureStarNames[cid];
    if (Array.isArray(starArr) && hipMap) {
      for (const [hip, nativeName, enName] of starArr) {
        const star = hipMap.get(hip);
        if (!star) continue;
        out.push({
          id: `cs_${cid}_${hip}`,
          kind: "star",
          hip,
          cultureId: cid,
          cultureLabel,
          constId: star.nameObj?.c || "",
          bayer: star.nameObj?.bayer || "",
          nameZh: nativeName,
          nameEn: enName || star.nameObj?.en || `HIP ${hip}`,
          ra: star.ra,
          dec: star.dec,
          mag: star.mag,
          bv: star.bv,
          searchText: `${nativeName} ${enName || ""} ${cultureLabel} hip${hip} hip ${hip}`.toLowerCase(),
        });
      }
    }
  }
  return out;
}

/**
 * Query the offline search index by text query and/or category tab.
 * Categories: "tonight" | "solar" | "satellites" | "stars" | "dsos" | "constellations"
 */
export function querySearchIndex(
  index,
  {
    query = "",
    category = "tonight",
    date,
    lat,
    lon,
    lst,
    sun,
    moon,
    planets,
    skyState,
    binocConfig = { mag: 10, apertureMm: 50, tfovDeg: 6.5 },
    cultureEntries = [],
    satellites = [],
    starlinkLocal = [],
    satSubFilter = "all",
    dsoSubFilter = "all",
    comets = [],
    limit = 36,
  }
) {
  const tf = createSkyTransform(lat, lst);
  const solar = buildSolarEntries({ sun, moon, planets });
  const q = query.trim().toLowerCase();

  // Build live satellite search entries helper
  const buildSatResults = (satList, includeNextPass = true) => {
    const sunVec = sunUnitVectorEci(date, lat, lon);
    const out = [];
    for (const s of satList) {
      const pos = propagateSatellite(s, date, lat, lon, 20, sunVec);
      const isUp = pos.alt > 0.5;
      const nextPass = !isUp && includeNextPass ? findNextSatellitePass(s, date, lat, lon, 15, 24) : null;
      let visStatus = "below";
      let visLabel = "地平線下";
      let observingSummary = `軌道高度 ${pos.altitudeKm}km · 週期 ${Math.round(s.periodMin)}分`;

      const batchNote = s.isTrain ? ` · 星鏈列車 ${s.trainBatch}` : (s.launchBatch ? ` · 批次 ${s.launchBatch}` : "");
      if (isUp) {
        if (pos.sunlit && sunVec.sunAlt < -3) {
          visStatus = "naked";
          visLabel = "✨ 過境可見";
        } else if (pos.sunlit) {
          visStatus = "binoc";
          visLabel = "日間／暮光在空";
        } else {
          visStatus = "faint";
          visLabel = "🌑 在空（地影內）";
        }
        observingSummary = `現正過境 · 斜距 ${pos.rangeKm}km · 高度 ${pos.altitudeKm}km${batchNote}`;
      } else if (nextPass) {
        const hhmm = fmtHHMM(nextPass.peakDate);
        visLabel = `${hhmm} 過境 (+${nextPass.peakAlt}°)`;
        observingSummary = `${nextPass.visibleNight ? "✨ 夜間可見過境" : "下次過境"} ${fmtHHMM(nextPass.startDate)}–${fmtHHMM(nextPass.endDate)} · 最高 +${nextPass.peakAlt}°${batchNote}`;
      }

      out.push({
        id: s.id,
        kind: "satellite",
        sat: s,
        norad: s.norad,
        nameZh: s.nameZh,
        nameEn: s.isStarlink && s.launchBatch ? `NORAD ${s.norad} · ${s.launchBatch}` : `NORAD ${s.norad}`,
        cultureLabel: s.isTrain ? `星鏈列車 ${s.trainBatch}` : (s.isStarlink ? "Starlink" : ""),
        az: pos.az,
        alt: pos.alt,
        ra: null,
        dec: null,
        mag: s.mag,
        visStatus,
        visLabel,
        observingSummary,
        hasGoodWindow: isUp || Boolean(nextPass && nextPass.visibleNight),
        nextRise: nextPass ? { status: "rises", date: nextPass.startDate } : null,
        priority: s.priority,
        searchText: `${s.nameZh} ${s.nameEn} norad ${s.norad} ${s.launchBatch || ""} ${s.isStarlink ? "starlink 星鏈" : ""} ${s.isTrain ? "train 星鏈火車 列車" : ""} 衛星 人造衛星 satellite`.toLowerCase(),
      });
    }
    out.sort((a, b) => {
      const aUp = a.alt > 0.5 ? 1 : 0;
      const bUp = b.alt > 0.5 ? 1 : 0;
      if (aUp !== bUp) return bUp - aUp;
      if (a.priority !== b.priority) return b.priority - a.priority;
      return b.alt - a.alt;
    });
    return out;
  };

  // Helper: evaluate & format MPC comets for live date & location
  const buildCometResults = (cometList, maxReturn = 35, includeWindow = true) => {
    if (!Array.isArray(cometList) || !cometList.length) return [];
    const jd = date.getTime() / 86400000 + 2440587.5;
    const earth = computeEarthHeliocentricEcl(jd);
    const out = [];
    for (const c of cometList) {
      const pos = computeCometPosition(c, date, lat, lon, earth, lst);
      if (!pos) continue;
      let visStatus = "below";
      let visLabel = "地平線下";
      if (pos.alt > 0.5) {
        const lim = effectiveLimitingMag(pos.alt, pos.az, skyState);
        const bLim = binocularLimitingMag(lim, binocConfig, skyState);
        if (pos.mag <= lim + 0.1) {
          visStatus = "naked";
          visLabel = "肉眼可見";
        } else if (pos.mag <= bLim + 0.2) {
          visStatus = "binoc";
          visLabel = `${binocConfig.mag}×${binocConfig.apertureMm} 雙筒可見`;
        } else if (pos.mag <= 13.5) {
          visStatus = "faint";
          visLabel = `望遠鏡目標 (${pos.mag.toFixed(1)}等)`;
        } else {
          visStatus = "faint";
          visLabel = `極暗彗星 (${pos.mag.toFixed(1)}等)`;
        }
      }
      const periNote = c.periDate ? ` · 近日點 ${c.periDate}` : "";
      const orbType = c.e > 1.0001 ? "雙曲線" : Math.abs(1 - c.e) <= 1e-4 ? "拋物線" : "週期";
      const summary = `${orbType}彗星 · 日距 ${pos.rAU.toFixed(2)} AU · 地距 ${pos.deltaAU.toFixed(2)} AU · 距日 ${Math.round(pos.elongDeg)}°${periNote}`;
      out.push({
        ...pos,
        visStatus,
        visLabel,
        observingSummary: summary,
        hasGoodWindow: pos.alt > 8 && pos.mag <= 12.5 && pos.elongDeg >= 20,
      });
    }
    out.sort((a, b) => {
      const aScore = (a.mag <= 13 ? 0 : 10) + (a.alt > 5 ? 0 : 4) + a.mag;
      const bScore = (b.mag <= 13 ? 0 : 10) + (b.alt > 5 ? 0 : 4) + b.mag;
      return aScore - bScore;
    });
    const sliced = out.slice(0, maxReturn);
    return includeWindow ? sliced.map((r) => attachObservingSummary(r, date, lat, lon)) : sliced;
  };

  // Direct text search across all categories (including enabled sky cultures, satellites & comets!)
  if (q.length > 0) {
    const scored = [];

    // Direct HIP number lookup (e.g. "HIP 32349" or "32349")
    const hipMatch = q.match(/^(?:hip\s*)?(\d{1,6})$/);
    if (hipMatch) {
      const hipNum = parseInt(hipMatch[1], 10);
      const found = index.hipMap.get(hipNum);
      if (found) {
        const nameObj = found.nameObj;
        scored.push({
          score: 1000,
          item: {
            id: `star-${found.hip}`,
            kind: "star",
            hip: found.hip,
            constId: nameObj?.c || "",
            bayer: nameObj?.bayer || "",
            nameZh: nameObj?.zh || `HIP ${found.hip}`,
            nameEn: nameObj?.en || nameObj?.bayer || `HIP ${found.hip}`,
            ra: found.ra,
            dec: found.dec,
            mag: found.mag,
            bv: found.bv,
          },
        });
      }
    }

    // Match satellites (core + local Starlink/Trains) if query hits satellite names / NORAD / Starlink
    const combinedSats = [...(satellites || []), ...(starlinkLocal || [])];
    const matchedSats = combinedSats.filter((s) =>
      `${s.nameZh} ${s.nameEn} norad ${s.norad} ${s.launchBatch || ""} ${s.isStarlink ? "starlink 星鏈" : ""} ${s.isTrain ? "train 星鏈火車 列車" : ""} 衛星 人造衛星 satellite`
        .toLowerCase()
        .includes(q)
    );
    const satEnriched = matchedSats.length ? buildSatResults(matchedSats.slice(0, 14), true) : [];

    // Match IAU MPC comets if query hits designation, English/Chinese name, or "彗星"/"comet"
    const matchedComets = (comets || []).filter((c) =>
      `${c.desig} ${c.nameZh} ${c.nameEn} 彗星 comet`.toLowerCase().includes(q)
    );
    const cometEnriched = matchedComets.length ? buildCometResults(matchedComets.slice(0, 24), 16, true) : [];

    const pool = [...solar, ...index.entries, ...cultureEntries];
    const seenIds = new Set(scored.map((s) => s.item.id));
    for (const item of pool) {
      if (seenIds.has(item.id)) continue;
      const hay = item.searchText;
      const pos = hay.indexOf(q);
      if (pos === -1) continue;

      let score = 50 - Math.min(pos, 40);
      const zhL = (item.nameZh || "").toLowerCase();
      const enL = (item.nameEn || "").toLowerCase();
      const shortL = (item.shortId || item.constId || "").toLowerCase();

      if (shortL === q || zhL === q || enL === q) score += 200;
      else if (zhL.startsWith(q) || enL.startsWith(q) || shortL.startsWith(q)) score += 100;

      // Prefer brighter objects on ties
      if (typeof item.mag === "number") score += Math.max(0, 10 - item.mag) * 1.5;
      if (item.kind === "planet" || item.kind === "moon") score += 25;
      if (item.cultureId && (zhL === q || zhL.startsWith(q))) score += 35;
      scored.push({ score, item });
      seenIds.add(item.id);
    }

    scored.sort((a, b) => b.score - a.score);
    const celResults = scored
      .slice(0, Math.max(1, limit - satEnriched.length - cometEnriched.length))
      .map((s) =>
        attachObservingSummary(
          enrichResult(s.item, { tf, date, lat, lon, skyState, binocConfig, includeRise: true }),
          date,
          lat,
          lon
        )
      );
    return [...satEnriched, ...cometEnriched, ...celResults];
  }

  // Dedicated Comets browse tab (all 989+ MPC observable comets ranked by live brightness & altitude!)
  if (category === "comets") {
    return buildCometResults(comets || [], limit, true);
  }

  // Satellites category tab (with core / Starlink / Train sub-filters)
  if (category === "satellites") {
    const core = satellites || [];
    const sl = starlinkLocal || [];
    if (satSubFilter === "core") {
      return core.length ? buildSatResults(core.slice(0, 18), true) : [];
    }
    if (satSubFilter === "train") {
      const trains = sl.filter((s) => s.isTrain);
      // Avoid 24h next-pass scans on >16 trains at once to stay instant on mobile
      return trains.length ? buildSatResults(trains.slice(0, 16), true) : [];
    }
    if (satSubFilter === "starlink") {
      return sl.length ? buildSatResults(sl.slice(0, 24), false) : [];
    }
    // "all": core iconic + top local Starlink/Trains
    const coreRes = core.length ? buildSatResults(core.slice(0, 14), true) : [];
    const slRes = sl.length ? buildSatResults(sl.slice(0, 12), false) : [];
    return [...coreRes, ...slRes];
  }

  // Category browse mode (no text query)
  if (category === "solar") {
    return solar.map((item) =>
      attachObservingSummary(
        enrichResult(item, { tf, date, lat, lon, skyState, binocConfig, includeRise: true }),
        date,
        lat,
        lon
      )
    );
  }

  if (category === "stars") {
    return index.entries
      .filter((e) => e.kind === "star" && (e.nameZh || e.nameEn))
      .sort((a, b) => a.mag - b.mag)
      .slice(0, limit)
      .map((item) =>
        attachObservingSummary(
          enrichResult(item, { tf, date, lat, lon, skyState, binocConfig, includeRise: true }),
          date,
          lat,
          lon
        )
      );
  }

  if (category === "dsos") {
    const allDsos = index.entries
      .filter((e) => e.kind === "dso" && (dsoSubFilter === "all" || e.dsoCatalog === dsoSubFilter))
      .map((item) => enrichResult(item, { tf, date, lat, lon, skyState, binocConfig, includeRise: false }));
    allDsos.sort((a, b) => {
      const aUp = a.alt > 8 ? 0 : 1;
      const bUp = b.alt > 8 ? 0 : 1;
      if (aUp !== bUp) return aUp - bUp;
      return a.mag - b.mag;
    });
    return allDsos.slice(0, limit).map((r) =>
      attachObservingSummary(
        r.alt <= 0.5 ? enrichResult(r, { tf, date, lat, lon, skyState, binocConfig, includeRise: true }) : r,
        date,
        lat,
        lon
      )
    );
  }

  if (category === "constellations") {
    const allCons = index.entries
      .filter((e) => e.kind === "constellation")
      .map((item) => enrichResult(item, { tf, date, lat, lon, skyState, binocConfig, includeRise: false }));
    allCons.sort((a, b) => b.alt - a.alt);
    return allCons;
  }

  // Default "tonight": if currently daytime/bright twilight, evaluate tonight's astronomical dark sky!
  const isDayOrBrightDusk = sun && sun.trueAlt > -10;
  let evalDate = date;
  let evalTf = tf;
  let evalSolar = solar;
  let evalSkyState = skyState;

  if (isDayOrBrightDusk) {
    evalDate = findTonightDarkTime(date, lat, lon);
    const darkLst = lstDeg(evalDate, lon);
    evalTf = createSkyTransform(lat, darkLst);
    const darkSun = computeSun(evalDate, lat, lon);
    const darkMoon = computeMoon(evalDate, lat, lon, darkSun);
    const darkPlanets = computePlanets(evalDate, lat, lon, darkSun);
    evalSolar = buildSolarEntries({ sun: darkSun, moon: darkMoon, planets: darkPlanets });
    evalSkyState = computeSkyState({
      bortle: skyState.bortle,
      sun: darkSun,
      moon: darkMoon,
      realisticMode: skyState.realisticMode,
      includeAtmosphere: skyState.useAtm,
      includeMoonSun: skyState.useMoonSun,
    });
  }

  const candidates = [
    ...evalSolar.filter((s) => s.kind !== "sun"),
    ...index.entries.filter((e) => (e.kind === "star" && e.mag <= 1.6) || (e.kind === "dso" && e.mag <= 7.5)),
  ];

  const rankedTonight = candidates
    .map((item) => {
      const darkEnriched = enrichResult(item, {
        tf: evalTf,
        date: evalDate,
        lat,
        lon,
        skyState: evalSkyState,
        binocConfig,
        includeRise: false,
      });
      return { item, darkAlt: darkEnriched.alt, darkVis: darkEnriched.visStatus };
    })
    .filter((x) => x.darkAlt >= 12 && (x.darkVis === "naked" || x.darkVis === "binoc"));

  rankedTonight.sort((a, b) => {
    const rankKind = (k) => (k === "moon" ? 0 : k === "planet" ? 1 : k === "dso" ? 2 : 3);
    const dk = rankKind(a.item.kind) - rankKind(b.item.kind);
    if (dk !== 0) return dk;
    return (a.item.mag ?? 9) - (b.item.mag ?? 9);
  });

  // Return enriched with CURRENT live position + full tonight observing window summary
  const liveSolarMap = new Map(solar.map((s) => [s.id, s]));
  return rankedTonight.slice(0, 26).map(({ item }) => {
    const liveBase = liveSolarMap.get(item.id) || item;
    const enrichedNow = enrichResult(liveBase, {
      tf,
      date,
      lat,
      lon,
      skyState,
      binocConfig,
      includeRise: true,
    });
    return attachObservingSummary(enrichedNow, date, lat, lon);
  });
}
