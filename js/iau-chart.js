/**
 * js/iau-chart.js — Classic IAU / Sky & Telescope Style Constellation Finder Chart Renderer.
 *
 * Visual layout faithful to official IAU charts:
 *  - Equatorial RA/Dec coordinate grid (RA decreasing left-to-right, Dec increasing bottom-to-top)
 *  - Official IAU 88 constellation boundaries (host constellation filled bright white, neighbors shaded gray)
 *  - Sky-blue Ecliptic curve
 *  - Sage-green constellation stick figures
 *  - Magnitude-scaled star dots + Greek Bayer designations + proper star names + italic uppercase constellation names
 *  - Classic DSO symbols (yellow crossed circle GC, yellow dotted circle OC, green square NB/PN, red oval GX)
 *  - Bottom magnitude legend (●1..●6) + optional Binocular FOV circle overlay + Dark/Red Night Vision palettes
 */

import { angularSeparationDeg, clamp, DEG2RAD, normDeg, RAD2DEG } from "./astro.js";
import { computeRouteLegMetrics } from "./star-hopping.js";

const OBLIQUITY_RAD = 23.4393 * DEG2RAD;

/** Query overlapping 15x15 deg RA/Dec spatial cells from stars_deep.json */
function queryDeepStarCells(deepCatalog, raCenterDeg, decCenterDeg, searchRadiusDeg) {
  if (!deepCatalog || !deepCatalog.cells) return [];
  const cellDeg = deepCatalog.cellDeg || 15;
  const minDec = clamp(decCenterDeg - searchRadiusDeg, -90, 90);
  const maxDec = clamp(decCenterDeg + searchRadiusDeg, -90, 90);
  const minDecBin = Math.max(0, Math.min(11, Math.floor((minDec + 90) / cellDeg)));
  const maxDecBin = Math.max(0, Math.min(11, Math.floor((maxDec + 90) / cellDeg)));

  const cosDec = Math.cos(Math.min(82, Math.abs(decCenterDeg)) * DEG2RAD);
  const raSpan = Math.min(180, searchRadiusDeg / Math.max(0.14, cosDec) + 2);
  const coverAllRa = Math.abs(decCenterDeg) + searchRadiusDeg >= 80 || raSpan >= 175;

  const keys = [];
  for (let db = minDecBin; db <= maxDecBin; db++) {
    if (coverAllRa) {
      for (let rb = 0; rb < 24; rb++) {
        const k = `${rb}_${db}`;
        if (deepCatalog.cells[k]) keys.push(k);
      }
    } else {
      const raStart = normDeg(raCenterDeg - raSpan);
      const steps = Math.ceil((raSpan * 2) / cellDeg) + 1;
      const added = new Set();
      for (let s = 0; s <= steps; s++) {
        const rb = Math.floor(normDeg(raStart + s * cellDeg) / cellDeg) % 24;
        if (added.has(rb)) continue;
        added.add(rb);
        const k = `${rb}_${db}`;
        if (deepCatalog.cells[k]) keys.push(k);
      }
    }
  }
  return keys;
}

function dsoSurfacePenalty(type) {
  return type === "GX" ? 1.45 : type === "NB" ? 1.25 : type === "PN" ? 0.9 : 0.7;
}

/** Signed RA offset relative to a center RA (-180 .. +180 deg) */
function signedDeltaRa(raDeg, centerRaDeg) {
  let d = ((raDeg - centerRaDeg + 540) % 360) - 180;
  return d;
}

/** 2D ray-casting point-in-polygon check with antipodal rejection & polar stereographic support */
function pointInRing(raDeg, decDeg, ring) {
  let minDec = 90, maxDec = -90;
  let minAbsDRa = 180;
  for (let i = 0; i < ring.length; i++) {
    const dec = ring[i][1];
    if (dec < minDec) minDec = dec;
    if (dec > maxDec) maxDec = dec;
    const ad = Math.abs(signedDeltaRa(ring[i][0], raDeg));
    if (ad < minAbsDRa) minAbsDRa = ad;
  }

  // Handle circumpolar constellations containing North/South Celestial Pole (UMi, Oct)
  if (maxDec >= 86 || minDec <= -86) {
    if (maxDec >= 86 && decDeg < minDec) return false;
    if (minDec <= -86 && decDeg > maxDec) return false;
    const sign = maxDec >= 86 ? 1 : -1;
    const toPolarXY = (ra, dec) => {
      const r = 90 - sign * dec;
      const rad = ra * DEG2RAD;
      return [r * Math.cos(rad), r * Math.sin(rad)];
    };
    const [px, py] = toPolarXY(raDeg, decDeg);
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = toPolarXY(ring[i][0], ring[i][1]);
      const [xj, yj] = toPolarXY(ring[j][0], ring[j][1]);
      const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  // Reject polygons outside Dec band or on the opposite hemisphere in RA
  if (decDeg < minDec || decDeg > maxDec || minAbsDRa > 75) return false;

  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = signedDeltaRa(ring[i][0], raDeg);
    const yi = ring[i][1];
    const xj = signedDeltaRa(ring[j][0], raDeg);
    const yj = ring[j][1];
    if (Math.abs(xi - xj) > 120) continue;

    const intersect = (yi > decDeg) !== (yj > decDeg) && 0 < ((xj - xi) * (decDeg - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Determine the official 3-letter IAU constellation containing equatorial (raDeg, decDeg).
 */
export function findHostConstellation(raDeg, decDeg, boundsList, fallbackId = "") {
  if (fallbackId && boundsList && boundsList.some((b) => b.id === fallbackId)) {
    return fallbackId;
  }
  if (!boundsList) return fallbackId || "Ori";

  for (const entry of boundsList) {
    for (const ring of entry.polygons) {
      if (pointInRing(raDeg, decDeg, ring)) {
        return entry.id;
      }
    }
  }
  return fallbackId || "Ori";
}

/** Compute framing bounding box (centerRa, centerDec, spanRa, spanDec) for a host constellation */
function computeConstellationFrame(hostId, targetRa, targetDec, boundsList) {
  const entry = boundsList ? boundsList.find((b) => b.id === hostId) : null;
  if (!entry || !entry.polygons.length) {
    return { centerRa: targetRa, centerDec: targetDec, spanDec: 36 };
  }

  // Pick polygon containing target (important for Serpens which has 2 separate parts!)
  let chosenPolys = entry.polygons;
  if (entry.polygons.length > 1) {
    const matching = entry.polygons.find((ring) => pointInRing(targetRa, targetDec, ring));
    if (matching) chosenPolys = [matching];
  }

  // Compute circular mean RA & Dec bounds
  let sumSin = 0, sumCos = 0, count = 0;
  let minDec = 90, maxDec = -90;
  for (const ring of chosenPolys) {
    for (const [ra, dec] of ring) {
      sumSin += Math.sin(ra * DEG2RAD);
      sumCos += Math.cos(ra * DEG2RAD);
      count++;
      if (dec < minDec) minDec = dec;
      if (dec > maxDec) maxDec = dec;
    }
  }
  const meanRa = count > 0 ? normDeg(Math.atan2(sumSin, sumCos) * RAD2DEG) : targetRa;

  let minDRa = 180, maxDRa = -180;
  for (const ring of chosenPolys) {
    for (const [ra] of ring) {
      const d = signedDeltaRa(ra, meanRa);
      if (d < minDRa) minDRa = d;
      if (d > maxDRa) maxDRa = d;
    }
  }

  const centerRa = normDeg(meanRa + (minDRa + maxDRa) * 0.5);
  const centerDec = clamp((minDec + maxDec) * 0.5, -80, 80);
  const rawDecSpan = Math.max(16, maxDec - minDec);
  const cosC = Math.max(0.28, Math.cos(centerDec * DEG2RAD));
  const rawRaAngularSpan = Math.max(16, (maxDRa - minDRa) * cosC);
  const spanDec = clamp(Math.max(rawDecSpan, rawRaAngularSpan) * 1.32, 22, 72);

  return { centerRa, centerDec, spanDec };
}

/** Format RA hour tick label like "17h" or "17h30m" */
function formatRaTick(raDeg) {
  const hrs = normDeg(raDeg) / 15;
  const h = Math.floor(hrs + 1e-6) % 24;
  const m = Math.round((hrs - Math.floor(hrs + 1e-6)) * 60);
  if (m === 0 || m === 60) return `${(h + (m === 60 ? 1 : 0)) % 24}h`;
  return `${h}h${m}m`;
}

/** Palette definitions: Classic Print IAU Atlas vs Dark Slate vs Red Night Vision */
function getChartPalette(theme) {
  if (theme === "night-vision") {
    return {
      paper: "#0b0101",
      outerBg: "#170303",
      hostBg: "#2a0606",
      frame: "#b91c1c",
      grid: "rgba(220, 48, 48, 0.28)",
      boundary: "rgba(239, 68, 68, 0.55)",
      ecliptic: "#dc2626",
      stick: "rgba(239, 68, 68, 0.65)",
      starFill: "#ff6666",
      starRing: "#2a0606",
      textMain: "#ff6b6b",
      textMuted: "#b93838",
      conName: "rgba(255, 110, 110, 0.78)",
      dsoGc: "#ef4444",
      dsoOc: "#f87171",
      dsoNb: "#dc2626",
      dsoGx: "#ff5555",
      target: "#ff4444",
      binoc: "#ff6b6b",
      compareStick: "#fb923c",
      compareLabel: "#fdba74",
      comparePillBg: "rgba(32, 6, 6, 0.84)",
      dynPillBg: "rgba(28, 4, 4, 0.86)",
      sun: "#ff5555",
      moonLit: "#ff8080",
      moonDark: "#3b0a0a",
      planetDefault: "#ff7a7a",
      meteor: "#ef4444",
      meteorPeak: "#fca5a5",
      satSunlit: "#ff6b6b",
      satShadow: "rgba(239, 68, 68, 0.55)",
      comet: "#ff9999",
    };
  }
  if (theme === "dark") {
    return {
      paper: "#090f1d",
      outerBg: "#0d1629",
      hostBg: "#162440",
      frame: "#64748b",
      grid: "rgba(148, 163, 184, 0.25)",
      boundary: "rgba(148, 163, 184, 0.5)",
      ecliptic: "#38bdf8",
      stick: "#4ade80",
      starFill: "#f8fafc",
      starRing: "#162440",
      textMain: "#e2e8f0",
      textMuted: "#94a3b8",
      conName: "rgba(148, 185, 255, 0.8)",
      dsoGc: "#facc15",
      dsoOc: "#fde047",
      dsoNb: "#4ade80",
      dsoGx: "#f87171",
      target: "#38bdf8",
      binoc: "#fbbf24",
      compareStick: "#fbbf24",
      compareLabel: "#fde047",
      comparePillBg: "rgba(15, 23, 42, 0.82)",
      dynPillBg: "rgba(15, 23, 42, 0.84)",
      sun: "#fbbf24",
      moonLit: "#f8fafc",
      moonDark: "#334155",
      planetDefault: "#fbbf24",
      meteor: "#c4b5fd",
      meteorPeak: "#fde047",
      satSunlit: "#22d3ee",
      satShadow: "rgba(148, 163, 184, 0.65)",
      comet: "#5eead4",
    };
  }
  // Classic IAU / Sky & Telescope White-Highlight Atlas Palette (matches uploaded sample!)
  return {
    paper: "#f1f3f6",
    outerBg: "#d6dbe3",
    hostBg: "#ffffff",
    frame: "#1e293b",
    grid: "rgba(71, 85, 105, 0.34)",
    boundary: "rgba(100, 116, 139, 0.72)",
    ecliptic: "#56a8d8",
    stick: "#89be7c",
    starFill: "#111827",
    starRing: "#ffffff",
    textMain: "#0f172a",
    textMuted: "#475569",
    conName: "#1e293b",
    dsoGc: "#eab308",
    dsoOc: "#eab308",
    dsoNb: "#22c55e",
    dsoGx: "#ef4444",
    target: "#dc2626",
    binoc: "#2563eb",
    compareStick: "#c2410c",
    compareLabel: "#9a3412",
    comparePillBg: "rgba(255, 247, 237, 0.88)",
    dynPillBg: "rgba(255, 255, 255, 0.88)",
    sun: "#d97706",
    moonLit: "#f59e0b",
    moonDark: "#cbd5e1",
    planetDefault: "#b45309",
    meteor: "#7c3aed",
    meteorPeak: "#d97706",
    satSunlit: "#0284c7",
    satShadow: "rgba(71, 85, 105, 0.58)",
    comet: "#0d9488",
  };
}

export class IAUChartRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    // Interactive view state
    this.centerRa = 250;
    this.centerDec = -28;
    this.spanDec = 45;
    this.hostConId = "Sco";
    this.zoom = 1.0;
    this.rotationDeg = 0; // Clockwise chart rotation in (-180, +180] deg (0 = Celestial North Up)
    this.pickables = [];
    this.hopHandles = [];
  }

  /** Normalize clockwise chart rotation into (-180, +180] */
  setRotation(deg) {
    let r = ((Number(deg) || 0) + 180) % 360;
    if (r < 0) r += 360;
    r -= 180;
    if (r <= -180) r += 360;
    this.rotationDeg = Math.abs(r) < 0.05 ? 0 : r;
    return this.rotationDeg;
  }

  /** Center and frame the IAU chart on any searched target */
  focusTarget(target, boundsList) {
    const hostId = findHostConstellation(target.ra, target.dec, boundsList, target.constId || "");
    const frame = computeConstellationFrame(hostId, target.ra, target.dec, boundsList);
    this.hostConId = hostId;
    this.centerRa = frame.centerRa;
    this.centerDec = frame.centerDec;
    this.spanDec = frame.spanDec;
    this.zoom = 1.0;
    this.rotationDeg = 0;
    return { hostId, ...frame };
  }

  /** Project (raDeg, decDeg) using last rendered chart geometry (incl. rotation) */
  projectEquatorial(raDeg, decDeg) {
    const g = this._lastGeom;
    if (!g) return null;
    const dRa = signedDeltaRa(raDeg, g.centerRa);
    if (Math.abs(dRa) > 135) return null;
    const cosD = Math.max(0.18, Math.cos(decDeg * DEG2RAD));
    const scaleCos = g.cosCenterDec * 0.35 + cosD * 0.65;
    const ux = -dRa * scaleCos * g.pxPerDeg;
    const arcLift = (dRa * dRa * Math.sin(g.centerDec * DEG2RAD) * DEG2RAD * 0.5) * g.pxPerDeg;
    const uy = -(decDeg - g.centerDec) * g.pxPerDeg - arcLift * 0.45;
    return {
      x: g.plotCx + ux * g.cosR - uy * g.sinR,
      y: g.plotCy + ux * g.sinR + uy * g.cosR,
    };
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    const tw = Math.round(this.width * this.dpr);
    const th = Math.round(this.height * this.dpr);
    if (this.canvas.width !== tw || this.canvas.height !== th) {
      this.canvas.width = tw;
      this.canvas.height = th;
    }
  }

  /** Exact inverse of IAU chart conic-like projection: screen CSS (x, y) -> { ra, dec } */
  screenToRaDec(x, y) {
    const g = this._lastGeom;
    if (!g) return null;
    // Reconcile if canvas CSS height/width changed right after toggling #iau-hop-bar before next frame
    let sx = x;
    let sy = y;
    const rect = this.canvas && this.canvas.getBoundingClientRect ? this.canvas.getBoundingClientRect() : null;
    if (rect && rect.width > 40 && rect.height > 40 && g.W > 40 && g.H > 40) {
      if (Math.abs(rect.width - g.W) > 2 || Math.abs(rect.height - g.H) > 2) {
        sx = (x / rect.width) * g.W;
        sy = (y / rect.height) * g.H;
      }
    }
    if (sx < g.padL || sx > g.padL + g.plotW || sy < g.padT || sy > g.padT + g.plotH) return null;

    // Undo clockwise chart rotation around (plotCx, plotCy)
    const rx = sx - g.plotCx;
    const ry = sy - g.plotCy;
    const ux = rx * g.cosR + ry * g.sinR;
    const uy = -rx * g.sinR + ry * g.cosR;

    let dRa = -ux / (g.cosCenterDec * g.pxPerDeg);
    let dec = g.centerDec - uy / g.pxPerDeg;
    const sinC = Math.sin(g.centerDec * DEG2RAD);

    for (let it = 0; it < 5; it++) {
      dec = clamp(dec, -89.2, 89.2);
      const cosD = Math.max(0.18, Math.cos(dec * DEG2RAD));
      const scaleCos = g.cosCenterDec * 0.35 + cosD * 0.65;
      dRa = -ux / (scaleCos * g.pxPerDeg);
      const arcLift = (dRa * dRa * sinC * DEG2RAD * 0.5) * g.pxPerDeg;
      dec = g.centerDec + (-uy - arcLift * 0.45) / g.pxPerDeg;
    }

    return {
      ra: normDeg(g.centerRa + dRa),
      dec: clamp(dec, -89.5, 89.5),
    };
  }

  /** Find closest rendered star or DSO on the IAU chart within hitRadius CSS pixels */
  pickObject(x, y, hitRadius = 24) {
    const g = this._lastGeom;
    let sx = x;
    let sy = y;
    const rect = this.canvas && this.canvas.getBoundingClientRect ? this.canvas.getBoundingClientRect() : null;
    if (g && rect && rect.width > 40 && rect.height > 40 && g.W > 40 && g.H > 40) {
      if (Math.abs(rect.width - g.W) > 2 || Math.abs(rect.height - g.H) > 2) {
        sx = (x / rect.width) * g.W;
        sy = (y / rect.height) * g.H;
      }
    }
    let best = null;
    let bestScore = Infinity;
    for (const item of this.pickables) {
      const dist = Math.hypot(item.x - sx, item.y - sy);
      if (dist > hitRadius + (item.radius || 0) * 0.45) continue;
      // Prefer brighter stars & DSOs over dim background stars when tapping a crowded spot
      const score = dist - (item.priority || 0) * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return best;
  }

  /** Find if screen CSS (x, y) hits an existing star-hop circle center handle or number badge */
  pickHopHandle(x, y, hitRadius = 24) {
    if (!this.hopHandles || !this.hopHandles.length) return -1;
    const g = this._lastGeom;
    let sx = x;
    let sy = y;
    const rect = this.canvas && this.canvas.getBoundingClientRect ? this.canvas.getBoundingClientRect() : null;
    if (g && rect && rect.width > 40 && rect.height > 40 && g.W > 40 && g.H > 40) {
      if (Math.abs(rect.width - g.W) > 2 || Math.abs(rect.height - g.H) > 2) {
        sx = (x / rect.width) * g.W;
        sy = (y / rect.height) * g.H;
      }
    }
    let bestIdx = -1;
    let bestDist = Infinity;
    for (const h of this.hopHandles) {
      const dCenter = Math.hypot(h.cx - sx, h.cy - sy);
      const dBadge = Math.hypot(h.bx - sx, h.by - sy);
      const d = Math.min(dCenter, dBadge);
      if (d <= hitRadius && d < bestDist) {
        bestDist = d;
        bestIdx = h.index;
      }
    }
    return bestIdx;
  }

  /** Render the full IAU Finder Chart */
  render({
    catalogs,
    target,
    theme = "light",
    showBinocCircle = false,
    binocConfig = { mag: 10, apertureMm: 50, tfovDeg: 6.5 },
    labelLang = "both",
    maxMagFilter = null,
    bortleFilter = null,
    binocLimitMag = null,
    compareCultureData = null,
    compareCultureLabel = "",
    showWesternLines = true,
    hopRoute = null,
    hopPlanMode = false,
    activeDragHopIdx = -1,
    inspectedId = null,
    meteorDriftTrack = null,
    dynamicOverlays = null,
    showTracks = true,
    showEcliptic = false,
  }) {
    this.resize();
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const pal = getChartPalette(theme);
    const hasBinocLens = Boolean(
      showBinocCircle && target && typeof target.ra === "number" && typeof target.dec === "number"
    );
    const sliderMaxCap = hasBinocLens ? 8.45 : 6.75;
    const isFiltered = typeof maxMagFilter === "number" && Number.isFinite(maxMagFilter) && maxMagFilter < sliderMaxCap;
    const maxStarMag = isFiltered
      ? clamp(maxMagFilter, 0.5, 8.5)
      : (this.zoom >= 1.8 ? 6.85 : 6.2);
    // Real binocular limiting magnitude inside the FOV circle (capped at 8.5 for stars_deep.json)
    const rawBinocLimit = binocLimitMag != null ? binocLimitMag : Math.max(maxStarMag + 2.2, 8.5);
    const effBinocStarLimit = hasBinocLens ? clamp(Math.max(rawBinocLimit, maxStarMag), 1.0, 8.5) : maxStarMag;
    this.lastVisibleStarCount = 0;
    this.lastVisibleDsoCount = 0;
    this.lastBinocStarCount = 0;
    this.lastBinocDsoCount = 0;
    this.lastCompareAsterismCount = 0;
    this.lastCompareLabelCount = 0;
    this.lastDynamicCounts = { solar: 0, meteors: 0, satellites: 0, comets: 0 };
    this.lastDynamicTrackCount = 0;
    this.lastEclipticDrawn = false;
    this.pickables = [];
    this.hopHandles = [];
    const pickSeen = new Set();

    // Chart plot margins (space for RA ticks top/bottom, Dec ticks left/right, legend bar at bottom)
    const padL = 36;
    const padR = 36;
    const padT = 26;
    const padB = 52;
    const plotW = Math.max(80, W - padL - padR);
    const plotH = Math.max(80, H - padT - padB);
    const plotCx = padL + plotW * 0.5;
    const plotCy = padT + plotH * 0.5;

    const effSpanDec = clamp(this.spanDec / this.zoom, 6, 95);
    const pxPerDeg = plotH / effSpanDec;
    const cosCenterDec = Math.max(0.24, Math.cos(this.centerDec * DEG2RAD));
    const rotDeg = this.setRotation(this.rotationDeg);
    const rotRad = rotDeg * DEG2RAD;
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    const isRotated = Math.abs(rotDeg) >= 0.5;
    const diagFactor = isRotated ? clamp(Math.hypot(plotW, plotH) / Math.max(80, Math.min(plotW, plotH)), 1.15, 1.65) : 1.0;

    this._lastGeom = {
      W, H, padL, padR, padT, padB, plotW, plotH, plotCx, plotCy,
      pxPerDeg, cosCenterDec, centerRa: this.centerRa, centerDec: this.centerDec,
      rotationDeg: rotDeg, cosR, sinR,
    };

    // Equatorial Conic-like projection with optional clockwise rotation around (plotCx, plotCy)
    const project = (raDeg, decDeg) => {
      const dRa = signedDeltaRa(raDeg, this.centerRa);
      if (Math.abs(dRa) > 135) return null;
      const cosD = Math.max(0.18, Math.cos(decDeg * DEG2RAD));
      // Blend local cosine(dec) with center cosine for smooth conic meridian curvature like IAU charts
      const scaleCos = cosCenterDec * 0.35 + cosD * 0.65;
      const ux = -dRa * scaleCos * pxPerDeg;
      // Subtle conic arc lift near edges
      const arcLift = (dRa * dRa * Math.sin(this.centerDec * DEG2RAD) * DEG2RAD * 0.5) * pxPerDeg;
      const uy = -(decDeg - this.centerDec) * pxPerDeg - arcLift * 0.45;
      if (!isRotated) {
        return { x: plotCx + ux, y: plotCy + uy };
      }
      return {
        x: plotCx + ux * cosR - uy * sinR,
        y: plotCy + ux * sinR + uy * cosR,
      };
    };

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Paper outer margin background
    ctx.fillStyle = pal.paper;
    ctx.fillRect(0, 0, W, H);

    // Clip to inner chart frame
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.fillStyle = pal.outerBg;
    ctx.fill();
    ctx.clip();

    // 2. Official IAU Constellation Boundaries (fill host white, draw all dashed borders)
    const maxSegPx = Math.max(plotW, plotH) * 1.45;
    const bounds = catalogs.constellationBounds || [];
    for (const entry of bounds) {
      const isHost = entry.id === this.hostConId;
      for (const ring of entry.polygons) {
        if (ring.length < 3) continue;
        ctx.beginPath();
        let started = false;
        let prev = null;
        let prevRa = null;
        for (const [ra, dec] of ring) {
          const p = project(ra, dec);
          if (!p) continue;
          const continuous =
            prev !== null &&
            prevRa !== null &&
            Math.abs(signedDeltaRa(ra, prevRa)) < 90 &&
            Math.hypot(p.x - prev.x, p.y - prev.y) < maxSegPx;
          if (!started) {
            ctx.moveTo(p.x, p.y);
            started = true;
          } else if (continuous) {
            ctx.lineTo(p.x, p.y);
          } else {
            ctx.moveTo(p.x, p.y);
          }
          prev = p;
          prevRa = ra;
        }
        if (started) {
          ctx.closePath();
          if (isHost) {
            ctx.fillStyle = pal.hostBg;
            ctx.fill();
          }
          ctx.strokeStyle = pal.boundary;
          ctx.lineWidth = isHost ? 1.15 : 0.85;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    // 3. Equatorial RA/Dec Gridlines
    const decStep = effSpanDec > 38 ? 10 : effSpanDec > 18 ? 5 : 2;
    const raStepDeg = effSpanDec / cosCenterDec > 42 ? 15 : effSpanDec / cosCenterDec > 18 ? 7.5 : 3.75;

    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 0.75;

    const decTickPositions = [];
    const gridDecSpan = effSpanDec * 0.75 * diagFactor;
    const minDecGrid = Math.max(-85, Math.floor((this.centerDec - gridDecSpan) / decStep) * decStep);
    const maxDecGrid = Math.min(85, Math.ceil((this.centerDec + gridDecSpan) / decStep) * decStep);
    const inlineGridLabels = [];

    for (let dec = minDecGrid; dec <= maxDecGrid; dec += decStep) {
      ctx.beginPath();
      let started = false;
      for (let dRa = -110; dRa <= 110; dRa += 2.5) {
        const p = project(normDeg(this.centerRa + dRa), dec);
        if (!p) continue;
        if (!started) { ctx.moveTo(p.x, p.y); started = true; }
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      const pMid = project(this.centerRa, dec);
      if (pMid && !isRotated && pMid.y >= padT + 6 && pMid.y <= padT + plotH - 6) {
        decTickPositions.push({ dec, y: pMid.y });
      } else if (pMid && isRotated && pMid.x >= padL + 18 && pMid.x <= padL + plotW - 18 && pMid.y >= padT + 14 && pMid.y <= padT + plotH - 14) {
        inlineGridLabels.push({ x: pMid.x, y: pMid.y, text: `${dec > 0 ? "+" : ""}${dec}°` });
      }
    }

    const raTickPositions = [];
    const raHalfSpan = Math.min(125, (Math.max(plotW, plotH) * 0.68 * diagFactor) / (pxPerDeg * cosCenterDec));
    const startRa = Math.floor((this.centerRa - raHalfSpan) / raStepDeg) * raStepDeg;
    const endRa = Math.ceil((this.centerRa + raHalfSpan) / raStepDeg) * raStepDeg;

    for (let raRaw = startRa; raRaw <= endRa; raRaw += raStepDeg) {
      const ra = normDeg(raRaw);
      ctx.beginPath();
      let started = false;
      for (let dec = Math.max(-88, this.centerDec - gridDecSpan); dec <= Math.min(88, this.centerDec + gridDecSpan); dec += 2) {
        const p = project(ra, dec);
        if (!p) continue;
        if (!started) { ctx.moveTo(p.x, p.y); started = true; }
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      const pTop = project(ra, clamp(this.centerDec + effSpanDec * 0.5, -85, 85));
      const pBot = project(ra, clamp(this.centerDec - effSpanDec * 0.5, -85, 85));
      if (!isRotated && pTop && pTop.x >= padL + 10 && pTop.x <= padL + plotW - 10) {
        raTickPositions.push({ ra, xTop: pTop.x, xBot: pBot ? pBot.x : pTop.x });
      } else if (isRotated) {
        const pCenter = project(ra, this.centerDec);
        if (pCenter && pCenter.x >= padL + 18 && pCenter.x <= padL + plotW - 18 && pCenter.y >= padT + 14 && pCenter.y <= padT + plotH - 14) {
          inlineGridLabels.push({ x: pCenter.x, y: pCenter.y, text: formatRaTick(ra) });
        }
      }
    }

    // 4. Optional Sky-Blue Ecliptic Curve: tan(dec) = sin(ra) * tan(obliquity)
    if (showEcliptic) {
      this.lastEclipticDrawn = true;
      ctx.strokeStyle = pal.ecliptic;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      let eclStarted = false;
      let eclPrev = null;
      for (let ra = 0; ra <= 360; ra += 2) {
        const dec = Math.atan(Math.sin(ra * DEG2RAD) * Math.tan(OBLIQUITY_RAD)) * RAD2DEG;
        const p = project(ra, dec);
        if (!p) { eclPrev = null; continue; }
        if (!eclStarted || !eclPrev || Math.hypot(p.x - eclPrev.x, p.y - eclPrev.y) > 80) {
          ctx.moveTo(p.x, p.y);
          eclStarted = true;
        } else {
          ctx.lineTo(p.x, p.y);
        }
        eclPrev = p;
      }
      ctx.stroke();
    }

    // 5. Sage-Green Western IAU Constellation Stick Figures (optional hide when comparing another culture)
    const drawWestern = showWesternLines || !compareCultureData;
    if (drawWestern && catalogs.constellations) {
      ctx.strokeStyle = pal.stick;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const c of catalogs.constellations) {
        ctx.lineWidth = c.id === this.hostConId ? 2.4 : 1.5;
        ctx.beginPath();
        for (const poly of c.lines) {
          let prev = null;
          let prevRa = null;
          for (const [ra, dec] of poly) {
            const p = project(ra, dec);
            if (p && prev && prevRa !== null && Math.abs(signedDeltaRa(ra, prevRa)) < 90 && Math.hypot(p.x - prev.x, p.y - prev.y) < maxSegPx) {
              ctx.moveTo(prev.x, prev.y);
              ctx.lineTo(p.x, p.y);
            }
            prev = p;
            prevRa = ra;
          }
        }
        ctx.stroke();
      }
    }

    // 5b. Overlaid Comparison Sky Culture Dashed Stick Figures (e.g., Chinese 三垣二十八宿 / Arabic / Japanese)
    if (Array.isArray(compareCultureData) && compareCultureData.length) {
      ctx.save();
      ctx.strokeStyle = pal.compareStick;
      ctx.lineWidth = drawWestern ? 1.85 : 2.15;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.setLineDash([6, 4]);
      for (const c of compareCultureData) {
        let drewThis = false;
        ctx.beginPath();
        for (const poly of c.lines) {
          let prev = null;
          let prevRa = null;
          for (const [ra, dec] of poly) {
            const p = project(ra, dec);
            if (p && prev && prevRa !== null && Math.abs(signedDeltaRa(ra, prevRa)) < 90 && Math.hypot(p.x - prev.x, p.y - prev.y) < maxSegPx) {
              if (
                (p.x >= padL - 20 && p.x <= padL + plotW + 20 && p.y >= padT - 20 && p.y <= padT + plotH + 20) ||
                (prev.x >= padL - 20 && prev.x <= padL + plotW + 20 && prev.y >= padT - 20 && prev.y <= padT + plotH + 20)
              ) {
                ctx.moveTo(prev.x, prev.y);
                ctx.lineTo(p.x, p.y);
                drewThis = true;
              }
            }
            prev = p;
            prevRa = ra;
          }
        }
        if (drewThis) {
          ctx.stroke();
          this.lastCompareAsterismCount++;
        }
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Unified 2D label bounding-box registry shared across DSO, Star/Bayer, Western & Comparison culture labels
    const occupiedBoxes = [];
    const measureW = (text, fallbackPx = 8.5) => {
      if (ctx.measureText) {
        const m = ctx.measureText(text);
        if (m && typeof m.width === "number" && m.width > 0) return m.width;
      }
      return String(text).length * fallbackPx;
    };
    const boxesOverlap = (a, b, pad = 2) =>
      !(a.x1 + pad <= b.x0 || b.x1 + pad <= a.x0 || a.y1 + pad <= b.y0 || b.y1 + pad <= a.y0);
    const insidePlot = (b) =>
      b.x0 >= padL + 3 && b.x1 <= padL + plotW - 3 && b.y0 >= padT + 3 && b.y1 <= padT + plotH - 3;
    const canPlace = (b) => insidePlot(b) && !occupiedBoxes.some((o) => boxesOverlap(o, b, 2));

    // Pre-reserve top-left comparison legend pill box so no label ever collides with it
    let legText = "";
    let legW = 0;
    if (Array.isArray(compareCultureData) && compareCultureData.length) {
      legText = drawWestern
        ? `━ 西方 IAU   ┅ ${compareCultureLabel || "文化對比"}`
        : `┅ ${compareCultureLabel || "文化星圖"}（僅顯示該文化）`;
      ctx.font = "700 10px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      legW = measureW(legText, 9) + 14;
      occupiedBoxes.push({ x0: padL + 4, y0: padT + 4, x1: padL + 8 + legW, y1: padT + 27 });
    }

    // Pre-reserve top-right Celestial Compass Rose box when chart is rotated so no labels overlap it
    const compassBox = isRotated
      ? { x0: padL + plotW - 58, y0: padT + 4, x1: padL + plotW - 4, y1: padT + 68 }
      : null;
    if (compassBox) {
      occupiedBoxes.push(compassBox);
    }

    // 6. Deep Sky Objects (Classic Messier / Caldwell / NGC Atlas Symbols)
    const hasBortleFilter = typeof bortleFilter === "number" && Number.isFinite(bortleFilter);
    if (catalogs.dsos) {
      ctx.font = "italic 600 10px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      ctx.textBaseline = "middle";
      const dsoPlaced = [];
      for (const d of catalogs.dsos) {
        if (isFiltered && typeof d.mag === "number" && d.mag > maxStarMag) continue;
        if (hasBortleFilter && typeof d.maxBortle === "number" && bortleFilter > d.maxBortle + 0.4) continue;
        const p = project(d.ra, d.dec);
        if (!p || p.x < padL - 10 || p.x > padL + plotW + 10 || p.y < padT - 10 || p.y > padT + plotH + 10) continue;
        this.lastVisibleDsoCount++;

        const r = clamp(4.2 + (d.sizeArcmin > 40 ? 2.2 : 0), 4, 7);
        ctx.lineWidth = 1.25;
        if (d.type === "GC") {
          ctx.fillStyle = pal.dsoGc;
          ctx.strokeStyle = pal.textMain;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(p.x - r, p.y); ctx.lineTo(p.x + r, p.y);
          ctx.moveTo(p.x, p.y - r); ctx.lineTo(p.x, p.y + r);
          ctx.stroke();
        } else if (d.type === "OC" || d.type === "SC") {
          ctx.fillStyle = pal.dsoOc;
          ctx.strokeStyle = pal.textMain;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.setLineDash([1.8, 1.8]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (d.type === "NB" || d.type === "PN") {
          ctx.fillStyle = pal.dsoNb;
          ctx.strokeStyle = pal.textMain;
          ctx.beginPath();
          ctx.rect(p.x - r * 0.85, p.y - r * 0.85, r * 1.7, r * 1.7);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(-0.45);
          ctx.fillStyle = pal.dsoGx;
          ctx.strokeStyle = pal.textMain;
          ctx.beginPath();
          ctx.ellipse(0, 0, r * 1.35, r * 0.65, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        const dsoPickId = `dso-${d.id}`;
        if (!pickSeen.has(dsoPickId)) {
          pickSeen.add(dsoPickId);
          this.pickables.push({
            id: dsoPickId,
            kind: "dso",
            dso: d,
            constId: d.const || "",
            nameZh: d.nameZh && d.nameZh.startsWith(d.id) ? d.nameZh : `${d.id} ${d.nameZh || d.nameEn || ""}`.trim(),
            nameEn: d.nameEn || d.id,
            ra: d.ra,
            dec: d.dec,
            mag: d.mag,
            x: p.x,
            y: p.y,
            radius: r + 2,
            priority: 3.4,
          });
        }

        const dsoW = measureW(d.id, 7.5);
        const dsoBox = { x0: p.x + r + 2, y0: p.y - 8, x1: p.x + r + 4 + dsoW, y1: p.y + 4 };
        if (canPlace(dsoBox)) {
          occupiedBoxes.push(dsoBox);
          dsoPlaced.push(p);
          ctx.fillStyle = pal.textMain;
          ctx.fillText(d.id, p.x + r + 3, p.y - 2);
        }
      }
    }

    // 7. Stars (magnitude-scaled solid dots + Greek Bayer & Proper Name labels)
    const starLabels = [];
    const mainStarCutoff = Math.min(6.85, maxStarMag);
    if (catalogs.stars && catalogs.stars.stars) {
      const names = catalogs.stars.names || {};
      for (const s of catalogs.stars.stars) {
        const [hip, ra, dec, mag] = s;
        if (mag > mainStarCutoff) break;
        const p = project(ra, dec);
        if (!p || p.x < padL - 6 || p.x > padL + plotW + 6 || p.y < padT - 6 || p.y > padT + plotH + 6) continue;
        this.lastVisibleStarCount++;

        // Classic IAU magnitude radius scale (●1 ≈ 5.5px down to ●6 ≈ 1.1px)
        const rad = clamp(5.9 - mag * 0.78, 0.95, 6.4);

        // White outer halo ring for bright stars (mag <= 1.5, like Antares in the sample!)
        if (mag <= 1.5) {
          ctx.fillStyle = pal.starRing;
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad + 1.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = pal.starFill;
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }

        ctx.fillStyle = pal.starFill;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.fill();

        const info = names[String(hip)];
        const starPickId = `star-${hip}`;
        if (!pickSeen.has(starPickId)) {
          pickSeen.add(starPickId);
          this.pickables.push({
            id: starPickId,
            kind: "star",
            hip,
            constId: (info && info.c) || "",
            bayer: (info && info.bayer) || "",
            nameZh: (info && (info.zh || info.en)) || `HIP ${hip}`,
            nameEn: (info && (info.en || info.bayer)) || `HIP ${hip}`,
            ra,
            dec,
            mag,
            bv: s[4] ?? null,
            x: p.x,
            y: p.y,
            radius: Math.max(4, rad + 1),
            priority: mag <= 1.5 ? 3.2 : mag <= 3.5 ? 2.4 : info && (info.zh || info.en || info.bayer) ? 1.8 : 1.0,
          });
        }
        if (info) {
          const inHost = info.c === this.hostConId;
          if (info.bayer && (inHost || mag <= 3.6)) {
            starLabels.push({ x: p.x + rad + 3, y: p.y + 3, text: info.bayer, priority: inHost ? 3 : 1, isBayer: true });
          }
          if ((info.en || info.zh) && ((inHost && mag <= 2.9) || mag <= 1.4)) {
            const txt = labelLang === "zh" ? (info.zh || info.en) : labelLang === "en" ? (info.en || info.zh) : (info.en || info.zh);
            starLabels.push({ x: p.x + rad + 4, y: p.y - rad - 2, text: txt, priority: 4, isBayer: false });
          }
        }
      }
    }

    // 7b. Full-chart deep stars (6.85..8.5 mag) when user explicitly drags filter slider above 6.85
    if (maxStarMag > 6.85 && catalogs.starsDeep && catalogs.starsDeep.cells) {
      const searchRad = clamp(effSpanDec * 0.85 * diagFactor, 8, 65);
      const cellKeys = queryDeepStarCells(catalogs.starsDeep, this.centerRa, this.centerDec, searchRad);
      ctx.fillStyle = pal.starFill;
      for (let ci = 0; ci < cellKeys.length; ci++) {
        const arr = catalogs.starsDeep.cells[cellKeys[ci]];
        for (let j = 0; j < arr.length; j += 4) {
          const mag = arr[j + 2];
          if (mag > maxStarMag) continue;
          const p = project(arr[j], arr[j + 1]);
          if (!p || p.x < padL - 3 || p.x > padL + plotW + 3 || p.y < padT - 3 || p.y > padT + plotH + 3) continue;
          this.lastVisibleStarCount++;
          const rad = clamp(5.9 - mag * 0.72, 0.55, 1.2);
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
          ctx.fill();
          const deepId = `deep-${Math.round(arr[j] * 100)}_${Math.round(arr[j + 1] * 100)}`;
          if (!pickSeen.has(deepId)) {
            pickSeen.add(deepId);
            this.pickables.push({
              id: deepId,
              kind: "star",
              hip: null,
              isDeepStar: true,
              constId: this.hostConId,
              nameZh: `暗星 (${mag.toFixed(1)}等)`,
              nameEn: `Deep Field Star`,
              ra: arr[j],
              dec: arr[j + 1],
              mag,
              bv: arr[j + 3] ?? null,
              x: p.x,
              y: p.y,
              radius: 3,
              priority: 0.2,
            });
          }
        }
      }
    }

    // Draw star Bayer & proper name labels with unified 2D bounding-box anti-overlap
    starLabels.sort((a, b) => b.priority - a.priority);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    for (const lbl of starLabels) {
      ctx.font = lbl.isBayer
        ? "600 11.5px Georgia, 'Times New Roman', serif"
        : "600 10.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      const lw = measureW(lbl.text, lbl.isBayer ? 8 : 7.5);
      const lh = 12;
      const box = { x0: lbl.x - 1, y0: lbl.y - lh * 0.5, x1: lbl.x + lw + 1, y1: lbl.y + lh * 0.5 };
      if (!canPlace(box)) continue;
      occupiedBoxes.push(box);
      ctx.fillStyle = pal.textMain;
      ctx.fillText(lbl.text, lbl.x, lbl.y);
    }

    // 8. Western Constellation Names (smart vertical avoidance against stars & DSOs)
    if (drawWestern && catalogs.constellations) {
      const seenCon = new Set();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const conOffsets = [[0, 0], [0, -16], [0, 16], [0, -28], [0, 28]];
      for (const c of catalogs.constellations) {
        if (seenCon.has(c.id)) continue;
        seenCon.add(c.id);
        const p = project(c.ra, c.dec);
        if (!p || p.x < padL + 22 || p.x > padL + plotW - 22 || p.y < padT + 14 || p.y > padT + plotH - 14) continue;
        const isHost = c.id === this.hostConId;
        ctx.font = isHost
          ? "italic 700 13px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif"
          : "italic 600 11px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
        ctx.fillStyle = pal.conName;
        const txt = labelLang === "zh" ? c.zh : labelLang === "en" ? c.en.toUpperCase() : `${c.en.toUpperCase()} ${c.zh}`;
        const tw = measureW(txt, isHost ? 8.5 : 7.5) + 4;
        const th = isHost ? 15 : 13;
        let placedBox = null;
        let px = p.x, py = p.y;
        for (const [ox, oy] of conOffsets) {
          const cx = p.x + ox;
          const cy = p.y + oy;
          const cand = { x0: cx - tw * 0.5, y0: cy - th * 0.5, x1: cx + tw * 0.5, y1: cy + th * 0.5 };
          if (canPlace(cand)) {
            placedBox = cand;
            px = cx;
            py = cy;
            break;
          }
        }
        if (!placedBox) continue;
        occupiedBoxes.push(placedBox);
        ctx.fillText(txt, px, py);
      }
      ctx.textAlign = "left";
    }

    // 8b. Overlaid Comparison Sky Culture Asterism Labels (7-slot smart avoidance against ALL chart labels!)
    if (Array.isArray(compareCultureData) && compareCultureData.length) {
      const ordered = [...compareCultureData].sort((a, b) => (a.prio ?? 2) - (b.prio ?? 2));
      const cmpOffsets = [
        [0, 0],
        [0, -17],
        [0, 17],
        [0, -31],
        [0, 31],
        [34, -12],
        [-34, 12],
      ];
      ctx.save();
      ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const c of ordered) {
        const p = project(c.ra, c.dec);
        if (!p || p.x < padL + 16 || p.x > padL + plotW - 16 || p.y < padT + 16 || p.y > padT + plotH - 14) continue;

        const txt = labelLang === "en"
          ? (c.en || c.zh)
          : labelLang === "zh"
            ? (c.zh || c.en)
            : (c.zh && c.en && c.zh !== c.en ? c.zh : (c.zh || c.en));
        const tw = Math.min(112, measureW(txt, 10) + 8);
        const th = 15;

        let chosen = null;
        let px = p.x, py = p.y;
        for (const [ox, oy] of cmpOffsets) {
          const cx = p.x + ox;
          const cy = p.y + oy;
          const cand = { x0: cx - tw * 0.5, y0: cy - th * 0.5, x1: cx + tw * 0.5, y1: cy + th * 0.5 };
          if (canPlace(cand)) {
            chosen = cand;
            px = cx;
            py = cy;
            break;
          }
        }
        if (!chosen) continue;
        occupiedBoxes.push(chosen);
        this.lastCompareLabelCount++;

        ctx.fillStyle = pal.comparePillBg;
        ctx.fillRect(chosen.x0, chosen.y0, tw, th);
        ctx.fillStyle = pal.compareLabel;
        ctx.fillText(txt, px, py + 0.5);
      }
      ctx.restore();

      // Compact top-left corner legend badge inside the chart frame
      ctx.save();
      ctx.font = "700 10px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      ctx.fillStyle = pal.comparePillBg;
      ctx.fillRect(padL + 6, padT + 6, legW, 19);
      ctx.strokeStyle = pal.compareStick;
      ctx.lineWidth = 0.9;
      ctx.strokeRect(padL + 6, padT + 6, legW, 19);
      ctx.fillStyle = pal.compareLabel;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(legText, padL + 13, padT + 15.5);
      ctx.restore();
    }

    // Helper for placing dynamic pill labels with smart multi-slot avoidance into unified occupiedBoxes
    const placeDynLabel = (anchorX, anchorY, text, fgColor, { font = "700 10px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif", radius = 8 } = {}) => {
      ctx.save();
      ctx.font = font;
      const tw = measureW(text, 7.5) + 6;
      const th = 14;
      const slots = [
        [radius + 3, -th * 0.5],
        [-radius - 3 - tw, -th * 0.5],
        [-tw * 0.5, -radius - th - 2],
        [-tw * 0.5, radius + 3],
        [radius + 3, -radius - th],
        [-radius - 3 - tw, radius + 2],
      ];
      let chosen = null;
      for (const [ox, oy] of slots) {
        const cand = { x0: anchorX + ox, y0: anchorY + oy, x1: anchorX + ox + tw, y1: anchorY + oy + th };
        if (canPlace(cand)) {
          chosen = cand;
          break;
        }
      }
      if (chosen) {
        occupiedBoxes.push(chosen);
        ctx.fillStyle = pal.dynPillBg;
        ctx.fillRect(chosen.x0, chosen.y0, tw, th);
        ctx.fillStyle = fgColor;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(text, chosen.x0 + 3, chosen.y0 + th * 0.5 + 0.5);
      }
      ctx.restore();
      return Boolean(chosen);
    };

    const drawMeteorDriftCurve = (driftPts) => {
      if (!driftPts || driftPts.length < 2) return;
      const driftCol = pal.meteor;
      const peakCol = pal.meteorPeak;

      const projDrift = [];
      for (const pt of driftPts) {
        const p = project(pt.ra, pt.dec);
        projDrift.push(p ? { x: p.x, y: p.y, pt } : null);
      }
      const anyInside = projDrift.some((it) => it && it.x >= padL - 25 && it.x <= padL + plotW + 25 && it.y >= padT - 25 && it.y <= padT + plotH + 25);
      if (!anyInside) return;

      ctx.save();
      ctx.strokeStyle = driftCol;
      ctx.lineWidth = 1.75;
      ctx.setLineDash([5, 3]);
      let started = false;
      let prevPt = null;
      let lastPt = null;
      for (const item of projDrift) {
        if (!item) {
          if (started) { ctx.stroke(); started = false; }
          continue;
        }
        if (!started) {
          ctx.beginPath();
          ctx.moveTo(item.x, item.y);
          started = true;
        } else {
          ctx.lineTo(item.x, item.y);
        }
        prevPt = lastPt;
        lastPt = item;
      }
      if (started) ctx.stroke();
      ctx.setLineDash([]);

      // Directional arrowhead at eastern end of drift path
      if (prevPt && lastPt) {
        const dx = lastPt.x - prevPt.x;
        const dy = lastPt.y - prevPt.y;
        if (Math.hypot(dx, dy) > 4) {
          const ang = Math.atan2(dy, dx);
          const sz = 7;
          ctx.fillStyle = driftCol;
          ctx.beginPath();
          ctx.moveTo(lastPt.x, lastPt.y);
          ctx.lineTo(lastPt.x - Math.cos(ang - 0.45) * sz, lastPt.y - Math.sin(ang - 0.45) * sz);
          ctx.lineTo(lastPt.x - Math.cos(ang + 0.45) * sz, lastPt.y - Math.sin(ang + 0.45) * sz);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Sample ticks, peak diamond marker & non-overlapping date labels
      ctx.font = "600 9.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      let lastLX = -999;
      let lastLY = -999;
      for (let i = 0; i < projDrift.length; i++) {
        const item = projDrift[i];
        if (!item) continue;
        const { x, y, pt } = item;
        if (x < padL - 8 || x > padL + plotW + 8 || y < padT - 8 || y > padT + plotH + 8) continue;
        if (pt.isPeak) {
          ctx.fillStyle = peakCol;
          ctx.strokeStyle = pal.hostBg;
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.moveTo(x, y - 5);
          ctx.lineTo(x + 4.5, y);
          ctx.lineTo(x, y + 5);
          ctx.lineTo(x - 4.5, y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillStyle = driftCol;
          ctx.beginPath();
          ctx.arc(x, y, pt.isEndpoint ? 2.8 : 2.0, 0, Math.PI * 2);
          ctx.fill();
        }

        const wantLbl = pt.isPeak || pt.isEndpoint || i % 2 === 0;
        if (wantLbl && Math.hypot(x - lastLX, y - lastLY) >= 32) {
          const lbl = pt.isPeak ? `★${pt.label} 極大` : pt.label;
          const lw = measureW(lbl, 6.5) + 4;
          const box = { x0: x - lw * 0.5, y0: y - 17, x1: x + lw * 0.5, y1: y - 5 };
          if (canPlace(box)) {
            occupiedBoxes.push(box);
            lastLX = x;
            lastLY = y;
            ctx.fillStyle = pt.isPeak ? peakCol : driftCol;
            ctx.fillText(lbl, x, y - 6.5);
          }
        }
      }
      ctx.restore();
    };

    // 8e. Active Meteor Shower Radiants & Drift Tracks (IMO / Stellarium J2000)
    const dynMeteors = (dynamicOverlays && Array.isArray(dynamicOverlays.meteorShowers)) ? dynamicOverlays.meteorShowers : [];
    const drawnMeteorCodes = new Set();
    for (const sh of dynMeteors) {
      if (!sh || typeof sh.ra !== "number" || typeof sh.dec !== "number") continue;
      if (sh.code) drawnMeteorCodes.add(sh.code);
      if (showTracks && sh.track && sh.track.length >= 2) {
        drawMeteorDriftCurve(sh.track);
        this.lastDynamicTrackCount++;
      }
      const p = project(sh.ra, sh.dec);
      if (!p || p.x < padL - 12 || p.x > padL + plotW + 12 || p.y < padT - 12 || p.y > padT + plotH + 12) continue;
      this.lastDynamicCounts.meteors++;

      const col = sh.isPeak ? pal.meteorPeak : pal.meteor;
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = sh.isPeak ? 1.7 : 1.35;
      if (sh.isLockedExtrapolated) ctx.setLineDash([2.5, 2.5]);
      // 8-ray radiant starburst
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const rIn = 3.2;
        const rOut = k % 2 === 0 ? 10.5 : 7.5;
        ctx.beginPath();
        ctx.moveTo(p.x + Math.cos(a) * rIn, p.y + Math.sin(a) * rIn);
        ctx.lineTo(p.x + Math.cos(a) * rOut, p.y + Math.sin(a) * rOut);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const mPickId = `meteor-${sh.code}`;
      if (!pickSeen.has(mPickId)) {
        pickSeen.add(mPickId);
        this.pickables.push({
          id: mPickId,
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
          shortStatus: sh.shortStatus,
          statusLabel: sh.statusLabel,
          nameZh: `${sh.zh}輻射點`,
          nameEn: `${sh.en} Radiant`,
          ra: sh.ra,
          dec: sh.dec,
          mag: 2.0,
          dso: { type: "NB", sizeArcmin: 30, maxBortle: 7, desc: `母天體：${sh.parent} · ${sh.tip}` },
          x: p.x,
          y: p.y,
          radius: 10,
          priority: 4.1,
        });
      }
      const mShort = sh.zh.replace(/流星雨$/, "");
      placeDynLabel(p.x, p.y, `🌠 ${mShort}${sh.isPeak ? "★" : ""}`, col, { radius: 10 });
    }
    // Preserve standalone target meteorDriftTrack if not already drawn by dynamicOverlays.meteorShowers
    const fallbackDrift = meteorDriftTrack || (target && target.driftTrack);
    const targetShCode = target && (target.showerCode || (target.id && target.id.startsWith("meteor-") ? target.id.replace(/^meteor-/, "") : ""));
    if (showTracks && fallbackDrift && fallbackDrift.length >= 2 && (!targetShCode || !drawnMeteorCodes.has(targetShCode))) {
      drawMeteorDriftCurve(fallbackDrift);
      this.lastDynamicTrackCount++;
    }

    // 8f. Optional 120-Day Planet Ecliptic Zodiac Trajectories
    const solarDyn = dynamicOverlays && dynamicOverlays.solarSystem ? dynamicOverlays.solarSystem : null;
    if (showTracks && solarDyn && Array.isArray(solarDyn.zodiacPaths) && solarDyn.zodiacPaths.length) {
      this.lastDynamicTrackCount += solarDyn.zodiacPaths.length;
      ctx.save();
      ctx.font = "600 9px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      for (const zp of solarDyn.zodiacPaths) {
        if (!zp || !Array.isArray(zp.points) || zp.points.length < 2) continue;
        const pCol = theme === "night-vision" ? pal.planetDefault : (zp.color || pal.planetDefault);
        ctx.strokeStyle = pCol;
        ctx.globalAlpha = theme === "light" ? 0.72 : 0.65;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        let started = false;
        let prev = null;
        let prevRa = null;
        for (const pt of zp.points) {
          const p = project(pt.ra, pt.dec);
          if (!p) { started = false; prev = null; prevRa = null; continue; }
          const cont = prev && prevRa !== null && Math.abs(signedDeltaRa(pt.ra, prevRa)) < 45 && Math.hypot(p.x - prev.x, p.y - prev.y) < maxSegPx * 0.5;
          if (!started || !cont) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
          prev = p;
          prevRa = pt.ra;
        }
        ctx.stroke();
        ctx.setLineDash([]);

        for (const pt of zp.points) {
          if (!pt.label) continue;
          const p = project(pt.ra, pt.dec);
          if (!p || p.x < padL + 8 || p.x > padL + plotW - 8 || p.y < padT + 14 || p.y > padT + plotH - 8) continue;
          ctx.fillStyle = pCol;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.0, 0, Math.PI * 2);
          ctx.fill();
          const lw = measureW(pt.label, 6) + 4;
          const box = { x0: p.x - lw * 0.5, y0: p.y - 14, x1: p.x + lw * 0.5, y1: p.y - 3 };
          if (canPlace(box)) {
            occupiedBoxes.push(box);
            ctx.fillText(pt.label, p.x, p.y - 3.5);
          }
        }
      }
      ctx.restore();
    }

    // 8g. Live Satellites & Pass Arcs (Topocentric RA/Dec)
    const dynSats = (dynamicOverlays && Array.isArray(dynamicOverlays.satellites)) ? dynamicOverlays.satellites : [];
    for (const item of dynSats) {
      if (!item || !item.sat || typeof item.ra !== "number" || typeof item.dec !== "number") continue;
      const isCore = !item.sat.isStarlink;

      // Draw pass arc first (sunlit solid, shadowed dashed, + minute tick marks; respects showTracks)
      if (showTracks && Array.isArray(item.arcRaDec) && item.arcRaDec.length >= 2) {
        this.lastDynamicTrackCount++;
        ctx.save();
        ctx.lineWidth = isCore ? 1.65 : 1.15;
        let lastLabelPx = -999;
        let lastLabelPy = -999;
        for (let i = 1; i < item.arcRaDec.length; i++) {
          const a = item.arcRaDec[i - 1];
          const b = item.arcRaDec[i];
          const pa = project(a.ra, a.dec);
          const pb = project(b.ra, b.dec);
          if (!pa || !pb) continue;
          if (Math.abs(signedDeltaRa(b.ra, a.ra)) > 60 || Math.hypot(pb.x - pa.x, pb.y - pa.y) > maxSegPx * 0.6) continue;
          ctx.strokeStyle = b.sunlit ? pal.satSunlit : pal.satShadow;
          ctx.setLineDash(b.sunlit ? [] : [4, 4]);
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();

          // Minute tick marks (+2m, +4m, +6m...) on core satellite passes
          if (isCore && b.offsetMin > 0.5 && Math.abs(b.offsetMin - Math.round(b.offsetMin / 2) * 2) < 0.28) {
            if (pb.x >= padL + 10 && pb.x <= padL + plotW - 10 && pb.y >= padT + 10 && pb.y <= padT + plotH - 10 && Math.hypot(pb.x - lastLabelPx, pb.y - lastLabelPy) >= 34) {
              const tickLbl = `+${Math.round(b.offsetMin)}m`;
              ctx.setLineDash([]);
              ctx.fillStyle = b.sunlit ? pal.satSunlit : pal.satShadow;
              ctx.beginPath();
              ctx.arc(pb.x, pb.y, 2.0, 0, Math.PI * 2);
              ctx.fill();
              ctx.font = "600 9px -apple-system, sans-serif";
              const lw = measureW(tickLbl, 6) + 4;
              const box = { x0: pb.x + 3, y0: pb.y - 7, x1: pb.x + 3 + lw, y1: pb.y + 5 };
              if (canPlace(box)) {
                occupiedBoxes.push(box);
                lastLabelPx = pb.x;
                lastLabelPy = pb.y;
                ctx.textAlign = "left";
                ctx.textBaseline = "middle";
                ctx.fillText(tickLbl, pb.x + 4, pb.y - 1);
              }
            }
          }
        }
        ctx.setLineDash([]);
        ctx.restore();
      }

      const p = project(item.ra, item.dec);
      if (!p || p.x < padL - 10 || p.x > padL + plotW + 10 || p.y < padT - 10 || p.y > padT + plotH + 10) continue;
      this.lastDynamicCounts.satellites++;

      const satCol = item.sunlit ? pal.satSunlit : pal.satShadow;
      ctx.save();
      if (isCore) {
        const d = 5.5;
        ctx.fillStyle = pal.hostBg;
        ctx.strokeStyle = satCol;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - d);
        ctx.lineTo(p.x + d, p.y);
        ctx.lineTo(p.x, p.y + d);
        ctx.lineTo(p.x - d, p.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = satCol;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = satCol;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      const satPickId = item.sat.id;
      if (!pickSeen.has(satPickId)) {
        pickSeen.add(satPickId);
        this.pickables.push({
          id: satPickId,
          kind: "satellite",
          sat: item.sat,
          nameZh: item.sat.nameZh || item.sat.nameEn,
          nameEn: item.sat.nameEn,
          ra: item.ra,
          dec: item.dec,
          az: item.az,
          alt: item.alt,
          rangeKm: item.rangeKm,
          altitudeKm: item.altitudeKm,
          sunlit: item.sunlit,
          mag: item.sat.isStarlink ? 5.5 : (item.sat.norad === 25544 ? -2.0 : 1.0),
          x: p.x,
          y: p.y,
          radius: isCore ? 8 : 5,
          priority: isCore ? 4.3 : 2.9,
        });
      }
      if (isCore) {
        placeDynLabel(p.x, p.y, `🛰 ${item.sat.shortLabel || item.sat.nameZh || item.sat.nameEn}`, satCol, { radius: 8 });
      }
    }

    // 8h. Observable Comets & Anti-Solar Tails
    const dynComets = (dynamicOverlays && Array.isArray(dynamicOverlays.comets)) ? dynamicOverlays.comets : [];
    const dynCometPath = dynamicOverlays && dynamicOverlays.cometPath ? dynamicOverlays.cometPath : null;
    if (showTracks && dynCometPath && Array.isArray(dynCometPath.points) && dynCometPath.points.length >= 2) {
      this.lastDynamicTrackCount++;
      ctx.save();
      ctx.strokeStyle = pal.comet;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      let started = false;
      for (const pt of dynCometPath.points) {
        const p = project(pt.ra, pt.dec);
        if (!p) { started = false; continue; }
        if (!started) { ctx.moveTo(p.x, p.y); started = true; }
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    for (const c of dynComets) {
      if (!c || typeof c.ra !== "number" || typeof c.dec !== "number") continue;
      const p = project(c.ra, c.dec);
      if (!p || p.x < padL - 12 || p.x > padL + plotW + 12 || p.y < padT - 12 || p.y > padT + plotH + 12) continue;
      this.lastDynamicCounts.comets++;

      ctx.save();
      // Anti-solar tail projected directly from (tailRa, tailDec)
      if (typeof c.tailRa === "number" && typeof c.tailDec === "number") {
        const tp = project(c.tailRa, c.tailDec);
        if (tp) {
          const dx = tp.x - p.x;
          const dy = tp.y - p.y;
          const rawLen = Math.hypot(dx, dy);
          if (rawLen > 1) {
            const tailLen = clamp(rawLen * 1.4, 15, 36);
            const ux = dx / rawLen;
            const uy = dy / rawLen;
            const ex = p.x + ux * tailLen;
            const ey = p.y + uy * tailLen;
            const perpX = -uy * 4.2;
            const perpY = ux * 4.2;
            const grad = ctx.createLinearGradient(p.x, p.y, ex, ey);
            grad.addColorStop(0, pal.comet);
            grad.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = grad;
            ctx.globalAlpha = 0.55;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(ex + perpX, ey + perpY);
            ctx.lineTo(ex - perpX, ey - perpY);
            ctx.closePath();
            ctx.fill();
            ctx.globalAlpha = 1;
          }
        }
      }
      // Fuzzy coma ring + bright nucleus
      ctx.strokeStyle = pal.comet;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = pal.comet;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const cPickId = c.id || `comet-${c.cometId}`;
      if (!pickSeen.has(cPickId)) {
        pickSeen.add(cPickId);
        this.pickables.push({
          ...c,
          id: cPickId,
          kind: "comet",
          x: p.x,
          y: p.y,
          radius: 8,
          priority: 3.9,
        });
      }
      placeDynLabel(p.x, p.y, `☄️ ${c.nameZh}`, pal.comet, { radius: 8 });
    }

    // 8i. Solar System Bodies: Five Naked-Eye Planets, Moon (with live phase), and Sun
    if (solarDyn) {
      // 5 Naked-Eye Planets
      if (Array.isArray(solarDyn.planets)) {
        for (const pl of solarDyn.planets) {
          if (!pl || typeof pl.ra !== "number" || typeof pl.dec !== "number") continue;
          const p = project(pl.ra, pl.dec);
          if (!p || p.x < padL - 12 || p.x > padL + plotW + 12 || p.y < padT - 12 || p.y > padT + plotH + 12) continue;
          this.lastDynamicCounts.solar++;

          const pRad = clamp(5.8 - (pl.mag || 0) * 0.45, 4.2, 6.8);
          const pCol = theme === "night-vision" ? pal.planetDefault : (pl.color || pal.planetDefault);
          ctx.save();
          // Outer contrast ring
          ctx.fillStyle = pal.hostBg;
          ctx.beginPath();
          ctx.arc(p.x, p.y, pRad + 2.0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = pCol;
          ctx.lineWidth = 1.6;
          ctx.stroke();

          // Planet disc
          ctx.fillStyle = pCol;
          ctx.beginPath();
          ctx.arc(p.x, p.y, pRad, 0, Math.PI * 2);
          ctx.fill();

          // Iconic tilted rings for Saturn
          if (pl.id === "Saturn") {
            ctx.strokeStyle = theme === "light" ? "#92400e" : pCol;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, pRad * 2.05, pRad * 0.62, -0.38, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();

          const plPickId = `planet-${pl.id}`;
          if (!pickSeen.has(plPickId)) {
            pickSeen.add(plPickId);
            this.pickables.push({
              id: plPickId,
              kind: "planet",
              planetId: pl.id,
              planet: pl,
              nameZh: pl.nameZh,
              nameEn: pl.nameEn,
              ra: pl.ra,
              dec: pl.dec,
              mag: pl.mag,
              x: p.x,
              y: p.y,
              radius: pRad + 3,
              priority: 4.5,
            });
          }
          const lblTxt = labelLang === "en" ? pl.nameEn : `${pl.nameZh}`;
          const lblCol = theme === "light" ? "#92400e" : pCol;
          placeDynLabel(p.x, p.y, `🪐 ${lblTxt}`, lblCol, { radius: pRad + 3 });
        }
      }

      // Moon with realistic phase shading
      if (solarDyn.moon && typeof solarDyn.moon.ra === "number" && typeof solarDyn.moon.dec === "number") {
        const m = solarDyn.moon;
        const p = project(m.ra, m.dec);
        if (p && p.x >= padL - 14 && p.x <= padL + plotW + 14 && p.y >= padT - 14 && p.y <= padT + plotH + 14) {
          this.lastDynamicCounts.solar++;
          const mRad = 8.2;
          const illum = clamp(m.illumination ?? 0.5, 0, 1);
          const waxing = (m.elongation ?? 90) <= 180;
          ctx.save();
          // Outer contrast ring
          ctx.fillStyle = pal.moonDark;
          ctx.beginPath();
          ctx.arc(p.x, p.y, mRad, 0, Math.PI * 2);
          ctx.fill();

          // Illuminated limb
          if (illum > 0.02) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(p.x, p.y, mRad, 0, Math.PI * 2);
            ctx.clip();
            ctx.fillStyle = pal.moonLit;
            // Right semicircle lit when waxing (in standard sky/chart view), left when waning
            ctx.beginPath();
            ctx.arc(p.x, p.y, mRad, waxing ? -Math.PI / 2 : Math.PI / 2, waxing ? Math.PI / 2 : (Math.PI * 3) / 2);
            const termX = Math.abs(1 - 2 * illum) * mRad;
            ctx.ellipse(p.x, p.y, Math.max(0.2, termX), mRad, 0, waxing ? Math.PI / 2 : -Math.PI / 2, waxing ? -Math.PI / 2 : Math.PI / 2, illum < 0.5 ? !waxing : waxing);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }

          ctx.strokeStyle = theme === "light" ? "#78350f" : pal.moonLit;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(p.x, p.y, mRad, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          if (!pickSeen.has("moon")) {
            pickSeen.add("moon");
            this.pickables.push({
              id: "moon",
              kind: "moon",
              moon: m,
              nameZh: "月球",
              nameEn: "Moon",
              ra: m.ra,
              dec: m.dec,
              mag: m.mag,
              x: p.x,
              y: p.y,
              radius: mRad + 3,
              priority: 4.8,
            });
          }
          const pct = Math.round(illum * 100);
          placeDynLabel(p.x, p.y, `🌙 月球 ${pct}%`, theme === "light" ? "#92400e" : pal.moonLit, { radius: mRad + 3 });
        }
      }

      // Sun
      if (solarDyn.sun && typeof solarDyn.sun.ra === "number" && typeof solarDyn.sun.dec === "number") {
        const s = solarDyn.sun;
        const p = project(s.ra, s.dec);
        if (p && p.x >= padL - 14 && p.x <= padL + plotW + 14 && p.y >= padT - 14 && p.y <= padT + plotH + 14) {
          this.lastDynamicCounts.solar++;
          const sRad = 6.5;
          ctx.save();
          ctx.strokeStyle = pal.sun;
          ctx.lineWidth = 1.5;
          for (let k = 0; k < 8; k++) {
            const a = (k * Math.PI) / 4;
            ctx.beginPath();
            ctx.moveTo(p.x + Math.cos(a) * (sRad + 2), p.y + Math.sin(a) * (sRad + 2));
            ctx.lineTo(p.x + Math.cos(a) * (sRad + 5.5), p.y + Math.sin(a) * (sRad + 5.5));
            ctx.stroke();
          }
          ctx.fillStyle = pal.sun;
          ctx.beginPath();
          ctx.arc(p.x, p.y, sRad, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          if (!pickSeen.has("sun")) {
            pickSeen.add("sun");
            this.pickables.push({
              id: "sun",
              kind: "sun",
              sun: s,
              nameZh: "太陽",
              nameEn: "Sun",
              ra: s.ra,
              dec: s.dec,
              mag: s.mag,
              x: p.x,
              y: p.y,
              radius: sRad + 4,
              priority: 4.7,
            });
          }
          placeDynLabel(p.x, p.y, "☀️ 太陽", pal.sun, { radius: sRad + 4 });
        }
      }
    }

    // Compute exact pairwise overlap count across ALL static + dynamic labels for QA verification (guaranteed 0)
    let overlapCnt = 0;
    for (let i = 0; i < occupiedBoxes.length; i++) {
      for (let j = i + 1; j < occupiedBoxes.length; j++) {
        if (boxesOverlap(occupiedBoxes[i], occupiedBoxes[j], 0)) overlapCnt++;
      }
    }
    this.lastLabelOverlapCount = overlapCnt;

    // 9. Target Crosshair + Optional Binocular FOV Contrast Lens Overlay (reveals <=8.5 mag stars & DSOs inside circle!)
    if (target && typeof target.ra === "number" && typeof target.dec === "number") {
      const tp = project(target.ra, target.dec);
      if (tp) {
        if (hasBinocLens && binocConfig) {
          const halfFov = binocConfig.tfovDeg * 0.5;
          const bRad = halfFov * pxPerDeg;

          // Clip to binocular circular FOV to show enhanced deep stars & Messier objects inside lens
          ctx.save();
          ctx.beginPath();
          ctx.arc(tp.x, tp.y, bRad, 0, Math.PI * 2);
          ctx.fillStyle = theme === "night-vision"
            ? "rgba(220, 38, 38, 0.08)"
            : theme === "dark"
              ? "rgba(56, 189, 248, 0.08)"
              : "rgba(37, 99, 235, 0.055)";
          ctx.fill();
          ctx.clip();

          // 9a. Reveal extra main-catalog stars (outerMaxMag < mag <= effBinocStarLimit) inside FOV & count all in-FOV stars
          if (catalogs.stars && catalogs.stars.stars) {
            const namesB = catalogs.stars.names || {};
            const mainBinocCap = Math.min(6.85, effBinocStarLimit);
            ctx.fillStyle = pal.starFill;
            for (const s of catalogs.stars.stars) {
              const [hip, ra, dec, mag] = s;
              if (mag > mainBinocCap) break;
              if (Math.abs(dec - target.dec) > halfFov + 0.5) continue;
              if (angularSeparationDeg(ra, dec, target.ra, target.dec) > halfFov) continue;
              this.lastBinocStarCount++;
              if (mag > maxStarMag) {
                const p = project(ra, dec);
                if (!p) continue;
                const rad = clamp(5.9 - mag * 0.78, 0.85, 4.0);
                ctx.beginPath();
                ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
                ctx.fill();
                const starPickId = `star-${hip}`;
                if (!pickSeen.has(starPickId)) {
                  pickSeen.add(starPickId);
                  const info = namesB[String(hip)];
                  this.pickables.push({
                    id: starPickId,
                    kind: "star",
                    hip,
                    constId: (info && info.c) || this.hostConId,
                    bayer: (info && info.bayer) || "",
                    nameZh: (info && (info.zh || info.en)) || `HIP ${hip}`,
                    nameEn: (info && (info.en || info.bayer)) || `HIP ${hip}`,
                    ra,
                    dec,
                    mag,
                    bv: s[4] ?? null,
                    x: p.x,
                    y: p.y,
                    radius: Math.max(4, rad + 1),
                    priority: 1.2,
                  });
                }
              }
            }
          }

          // 9b. Reveal deep-catalog binocular stars (6.85 < mag <= effBinocStarLimit) inside FOV
          if (effBinocStarLimit > 6.85 && catalogs.starsDeep && catalogs.starsDeep.cells) {
            const cellKeys = queryDeepStarCells(catalogs.starsDeep, target.ra, target.dec, halfFov + 1.0);
            ctx.fillStyle = pal.starFill;
            for (let ci = 0; ci < cellKeys.length; ci++) {
              const arr = catalogs.starsDeep.cells[cellKeys[ci]];
              for (let j = 0; j < arr.length; j += 4) {
                const mag = arr[j + 2];
                if (mag > effBinocStarLimit) continue;
                const ra = arr[j];
                const dec = arr[j + 1];
                if (Math.abs(dec - target.dec) > halfFov + 0.4) continue;
                if (angularSeparationDeg(ra, dec, target.ra, target.dec) > halfFov) continue;
                this.lastBinocStarCount++;
                if (mag > maxStarMag) {
                  const p = project(ra, dec);
                  if (!p) continue;
                  const rad = clamp(5.9 - mag * 0.72, 0.55, 1.25);
                  ctx.beginPath();
                  ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
                  ctx.fill();
                  const deepId = `deep-${Math.round(ra * 100)}_${Math.round(dec * 100)}`;
                  if (!pickSeen.has(deepId)) {
                    pickSeen.add(deepId);
                    this.pickables.push({
                      id: deepId,
                      kind: "star",
                      hip: null,
                      isDeepStar: true,
                      constId: this.hostConId,
                      nameZh: `雙筒暗星 (${mag.toFixed(1)}等)`,
                      nameEn: "Binocular Field Star",
                      ra,
                      dec,
                      mag,
                      bv: arr[j + 3] ?? null,
                      x: p.x,
                      y: p.y,
                      radius: 3,
                      priority: 0.25,
                    });
                  }
                }
              }
            }
          }

          // 9c. Reveal binocular-visible Messier / DSOs inside FOV (with realistic surface-brightness penalty)
          if (catalogs.dsos) {
            ctx.font = "italic 600 9.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
            ctx.textBaseline = "middle";
            for (const d of catalogs.dsos) {
              if (Math.abs(d.dec - target.dec) > halfFov + 0.8) continue;
              if (angularSeparationDeg(d.ra, d.dec, target.ra, target.dec) > halfFov) continue;
              const effDsoMag = d.mag + dsoSurfacePenalty(d.type);
              if (effDsoMag > rawBinocLimit + 0.3) continue;
              this.lastBinocDsoCount++;
              // Only re-draw if it was previously filtered out outside the lens (by magnitude or Bortle)
              const hiddenOutside =
                (isFiltered && typeof d.mag === "number" && d.mag > maxStarMag) ||
                (hasBortleFilter && typeof d.maxBortle === "number" && bortleFilter > d.maxBortle + 0.4);
              if (hiddenOutside) {
                const p = project(d.ra, d.dec);
                if (!p) continue;
                const r = clamp(4.0 + (d.sizeArcmin > 40 ? 1.8 : 0), 3.8, 6.2);
                ctx.lineWidth = 1.2;
                ctx.fillStyle = d.type === "GC" ? pal.dsoGc : d.type === "OC" || d.type === "SC" ? pal.dsoOc : d.type === "NB" || d.type === "PN" ? pal.dsoNb : pal.dsoGx;
                ctx.strokeStyle = pal.textMain;
                ctx.beginPath();
                ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = pal.textMain;
                ctx.fillText(d.id, p.x + r + 3, p.y - 2);
                const dsoPickId = `dso-${d.id}`;
                if (!pickSeen.has(dsoPickId)) {
                  pickSeen.add(dsoPickId);
                  this.pickables.push({
                    id: dsoPickId,
                    kind: "dso",
                    dso: d,
                    constId: d.const || "",
                    nameZh: d.nameZh && d.nameZh.startsWith(d.id) ? d.nameZh : `${d.id} ${d.nameZh || d.nameEn || ""}`.trim(),
                    nameEn: d.nameEn || d.id,
                    ra: d.ra,
                    dec: d.dec,
                    mag: d.mag,
                    x: p.x,
                    y: p.y,
                    radius: r + 2,
                    priority: 3.4,
                  });
                }
              }
            }
          }

          ctx.restore();

          // Crisp dashed binocular optical boundary & live in-FOV star/DSO summary
          ctx.strokeStyle = pal.binoc;
          ctx.lineWidth = 1.7;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.arc(tp.x, tp.y, bRad, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.font = "600 10px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
          ctx.fillStyle = pal.binoc;
          ctx.textAlign = "center";
          const dsoNote = this.lastBinocDsoCount > 0 ? `/${this.lastBinocDsoCount}深空` : "";
          const deepLoadingNote = effBinocStarLimit > 6.85 && !catalogs.starsDeep ? " (載入深空星…)" : "";
          ctx.fillText(
            `${binocConfig.mag}×${binocConfig.apertureMm} (${binocConfig.tfovDeg.toFixed(1)}°) · 圈內≤${effBinocStarLimit.toFixed(1)}等 · ${this.lastBinocStarCount}星${dsoNote}${deepLoadingNote}`,
            tp.x,
            tp.y + bRad + 12
          );
          ctx.textAlign = "left";
        }

        // Crisp target crosshair ring (dashed + hint if target is dimmer than active magnitude filter AND not revealed by binoc)
        const visibleInBinoc = hasBinocLens && typeof target.mag === "number" && target.mag <= effBinocStarLimit;
        const targetDimmed = isFiltered && typeof target.mag === "number" && target.mag > maxStarMag && !visibleInBinoc;
        ctx.strokeStyle = pal.target;
        ctx.lineWidth = 1.8;
        if (targetDimmed) ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, 11, 0, Math.PI * 2);
        ctx.moveTo(tp.x - 16, tp.y); ctx.lineTo(tp.x - 6, tp.y);
        ctx.moveTo(tp.x + 6, tp.y); ctx.lineTo(tp.x + 16, tp.y);
        ctx.moveTo(tp.x, tp.y - 16); ctx.lineTo(tp.x, tp.y - 6);
        ctx.moveTo(tp.x, tp.y + 6); ctx.lineTo(tp.x, tp.y + 16);
        ctx.stroke();
        ctx.setLineDash([]);
        if (targetDimmed) {
          placeDynLabel(tp.x, tp.y, `暗於 ≤${maxStarMag.toFixed(1)} 等`, pal.target, {
            font: "700 9.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif",
            radius: 13,
          });
        }
      }
    }

    // 9b. Interactive Multi-FOV Binocular Star-Hop Route Planner Overlay
    if (hopRoute && Array.isArray(hopRoute.waypoints) && hopRoute.waypoints.length > 0) {
      const wps = hopRoute.waypoints;
      const routeFov = hopRoute.tfovDeg || binocConfig.tfovDeg || 6.5;
      const hopRadPx = (routeFov * 0.5) * pxPerDeg;
      const hopStroke = theme === "night-vision" ? "#ff5555" : theme === "light" ? "#0284c7" : "#38bdf8";
      const hopFill = theme === "night-vision"
        ? "rgba(239, 68, 68, 0.10)"
        : theme === "light"
          ? "rgba(2, 132, 199, 0.08)"
          : "rgba(56, 189, 248, 0.11)";
      const arrowCol = theme === "night-vision" ? "#ff8888" : theme === "light" ? "#b45309" : "#fbbf24";

      const projectedWps = wps.map((wp) => ({ wp, pt: project(wp.ra, wp.dec) }));

      for (let i = 0; i < projectedWps.length - 1; i++) {
        const a = projectedWps[i];
        const b = projectedWps[i + 1];
        if (!a.pt || !b.pt) continue;
        const dx = b.pt.x - a.pt.x;
        const dy = b.pt.y - a.pt.y;
        if (Math.hypot(dx, dy) < 4) continue;
        const ang = Math.atan2(dy, dx);

        ctx.save();
        ctx.strokeStyle = arrowCol;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(a.pt.x, a.pt.y);
        ctx.lineTo(b.pt.x, b.pt.y);
        ctx.stroke();
        ctx.setLineDash([]);

        const mx = (a.pt.x + b.pt.x) * 0.5;
        const my = (a.pt.y + b.pt.y) * 0.5;
        const head = 7.5;
        ctx.fillStyle = arrowCol;
        ctx.beginPath();
        ctx.moveTo(mx + Math.cos(ang) * head, my + Math.sin(ang) * head);
        ctx.lineTo(mx + Math.cos(ang + 2.45) * head, my + Math.sin(ang + 2.45) * head);
        ctx.lineTo(mx + Math.cos(ang - 2.45) * head, my + Math.sin(ang - 2.45) * head);
        ctx.closePath();
        ctx.fill();

        const leg = computeRouteLegMetrics(a.wp, b.wp, routeFov);
        const legTxt = `${leg.sepDeg}° · ${leg.fovRatio}視場`;
        ctx.font = "700 9.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
        const tw = ctx.measureText ? ctx.measureText(legTxt).width : legTxt.length * 6;
        ctx.fillStyle = theme === "light" ? "rgba(255,255,255,0.88)" : "rgba(8,14,28,0.86)";
        ctx.fillRect(mx - tw * 0.5 - 4, my - 19, tw + 8, 14);
        ctx.fillStyle = arrowCol;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(legTxt, mx, my - 12);
        ctx.restore();
      }

      for (let i = 0; i < projectedWps.length; i++) {
        const { pt } = projectedWps[i];
        if (!pt) continue;
        const isDraggingThis = i === activeDragHopIdx;
        const strokeCol = isDraggingThis
          ? (theme === "night-vision" ? "#ff9999" : "#f59e0b")
          : hopStroke;
        ctx.save();
        ctx.fillStyle = hopFill;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, hopRadPx, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = isDraggingThis ? 2.6 : i === projectedWps.length - 1 ? 2.1 : 1.5;
        ctx.setLineDash(isDraggingThis || i === projectedWps.length - 1 ? [] : [6, 4]);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, hopRadPx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Center draggable reticle handle
        if (hopPlanMode) {
          ctx.fillStyle = theme === "light" ? "rgba(255,255,255,0.92)" : "rgba(10,16,32,0.88)";
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, isDraggingThis ? 7.5 : 5.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        ctx.fillStyle = strokeCol;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isDraggingThis ? 3.5 : 2.6, 0, Math.PI * 2);
        ctx.fill();

        const bx = pt.x - hopRadPx * 0.68;
        const by = pt.y - hopRadPx * 0.68;
        ctx.fillStyle = strokeCol;
        ctx.beginPath();
        ctx.arc(bx, by, isDraggingThis ? 11 : 9.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 10.5px -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1), bx, by + 0.5);
        ctx.restore();

        this.hopHandles.push({ index: i, cx: pt.x, cy: pt.y, bx, by });
      }
    }

    // Inline rotated grid labels (placed cleanly via canPlace so 0 overlap with stars/labels/compass!)
    if (isRotated && inlineGridLabels.length) {
      ctx.save();
      ctx.font = "600 9px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillStyle = pal.textMuted;
      ctx.globalAlpha = 0.72;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const gl of inlineGridLabels) {
        const lw = measureW(gl.text, 6) + 4;
        const box = { x0: gl.x - lw * 0.5, y0: gl.y - 6, x1: gl.x + lw * 0.5, y1: gl.y + 6 };
        if (canPlace(box)) {
          occupiedBoxes.push(box);
          ctx.fillText(gl.text, gl.x, gl.y);
        }
      }
      ctx.restore();
    }

    // Dynamic Celestial N / E Compass Rose & Rotation Badge in top-right corner when rotated
    if (isRotated && compassBox) {
      const ccx = (compassBox.x0 + compassBox.x1) * 0.5;
      const ccy = compassBox.y0 + 25;
      const cRad = 18;
      ctx.save();
      ctx.fillStyle = pal.dynPillBg;
      ctx.strokeStyle = pal.boundary;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(compassBox.x0, compassBox.y0, compassBox.x1 - compassBox.x0, compassBox.y1 - compassBox.y0, 8) : ctx.rect(compassBox.x0, compassBox.y0, compassBox.x1 - compassBox.x0, compassBox.y1 - compassBox.y0);
      ctx.fill();
      ctx.stroke();

      // Subtle compass ring
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(ccx, ccy, cRad - 2, 0, Math.PI * 2);
      ctx.stroke();

      // Celestial North vector (0, -1) rotated clockwise by rotRad -> (+sinR, -cosR)
      const nx = sinR;
      const ny = -cosR;
      const ex = -cosR;
      const ey = -sinR;

      // East indicator line (subtle)
      ctx.strokeStyle = pal.textMuted;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(ccx, ccy);
      ctx.lineTo(ccx + ex * (cRad - 6), ccy + ey * (cRad - 6));
      ctx.stroke();
      ctx.fillStyle = pal.textMuted;
      ctx.font = "700 8.5px -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("E", ccx + ex * (cRad - 1.5), ccy + ey * (cRad - 1.5));

      // North arrow (accent / red)
      const nTipX = ccx + nx * (cRad - 4);
      const nTipY = ccy + ny * (cRad - 4);
      ctx.strokeStyle = pal.target;
      ctx.fillStyle = pal.target;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(ccx - nx * 4, ccy - ny * 4);
      ctx.lineTo(nTipX, nTipY);
      ctx.stroke();
      const nAng = Math.atan2(ny, nx);
      ctx.beginPath();
      ctx.moveTo(nTipX, nTipY);
      ctx.lineTo(nTipX - Math.cos(nAng - 0.5) * 5.5, nTipY - Math.sin(nAng - 0.5) * 5.5);
      ctx.lineTo(nTipX - Math.cos(nAng + 0.5) * 5.5, nTipY - Math.sin(nAng + 0.5) * 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.font = "800 9px -apple-system, sans-serif";
      ctx.fillText("N", ccx + nx * (cRad + 1.5), ccy + ny * (cRad + 1.5));

      // Rotation readout underneath
      const rInt = Math.round(rotDeg);
      const rotTxt = Math.abs(Math.abs(rInt) - 180) <= 1 ? "倒像 180°" : `↻ ${rInt > 0 ? "+" : ""}${rInt}°`;
      ctx.fillStyle = pal.textMain;
      ctx.font = "700 9.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      ctx.fillText(rotTxt, ccx, compassBox.y1 - 8.5);
      ctx.restore();
    }

    // 9c. Highlight ring around single-tapped inspected star/DSO
    if (inspectedId) {
      const hit = this.pickables.find((it) => it.id === inspectedId);
      if (hit) {
        ctx.save();
        ctx.strokeStyle = theme === "night-vision" ? "#ff8888" : theme === "light" ? "#0284c7" : "#fbbf24";
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(hit.x, hit.y, Math.max(9.5, (hit.radius || 5) + 5.5), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Unclip chart plot area
    ctx.restore();

    // 10. Outer Black Chart Border & Axis Tick Labels
    ctx.strokeStyle = pal.frame;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(padL, padT, plotW, plotH);

    ctx.fillStyle = pal.textMain;
    ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, sans-serif";

    // RA labels (top & bottom — shown in classic 0° upright mode; rotated mode uses inline grid labels)
    if (!isRotated) {
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      for (const rt of raTickPositions) {
        const lbl = formatRaTick(rt.ra);
        ctx.fillText(lbl, rt.xTop, padT - 5);
        ctx.textBaseline = "top";
        ctx.fillText(lbl, clamp(rt.xBot, padL + 10, padL + plotW - 10), padT + plotH + 5);
        ctx.textBaseline = "bottom";
      }

      // Dec labels (left & right)
      ctx.textBaseline = "middle";
      for (const dt of decTickPositions) {
        const lbl = `${dt.dec > 0 ? "+" : ""}${dt.dec}°`;
        ctx.textAlign = "right";
        ctx.fillText(lbl, padL - 5, dt.y);
        ctx.textAlign = "left";
        ctx.fillText(lbl, padL + plotW + 5, dt.y);
      }
    }

    // 11. Bottom Classic Magnitude Legend (●1..●6, responsive spacing prevents right-tag collision on narrow iPhones!)
    const legY = H - 15;
    let lx = padL + 2;
    const showDeepLegend = hasBinocLens || maxStarMag > 6.85;
    const maxLegM = showDeepLegend ? 8 : 6;
    const legCap = hasBinocLens ? Math.max(maxStarMag, effBinocStarLimit) : maxStarMag;
    const isNarrow = W < 420;
    const stepGap = showDeepLegend ? (isNarrow ? 11 : 15) : (isNarrow ? 14 : 21);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = isNarrow ? "600 9.5px -apple-system, sans-serif" : "600 10px -apple-system, sans-serif";
    for (let m = 1; m <= maxLegM; m++) {
      const r = m <= 6 ? clamp(5.5 - m * 0.75, 0.95, 5.0) : clamp(5.5 - m * 0.68, 0.65, 1.0);
      const dimmed = (isFiltered || hasBinocLens) && m > legCap + 0.05;
      ctx.save();
      if (dimmed) ctx.globalAlpha = 0.2;
      ctx.fillStyle = pal.starFill;
      ctx.beginPath();
      ctx.arc(lx + r, legY, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.textMuted;
      ctx.fillText(String(m), lx + r * 2 + 2.5, legY + 0.5);
      ctx.restore();
      lx += r * 2 + stepGap;
    }

    ctx.textAlign = "right";
    ctx.font = isNarrow ? "700 9.5px -apple-system, sans-serif" : "700 10px -apple-system, sans-serif";
    ctx.fillStyle = pal.textMuted;
    const rightTag = hasBinocLens
      ? `🔭 ≤${effBinocStarLimit.toFixed(1)}M · ${hasBortleFilter ? `B${bortleFilter.toFixed(1)}` : `外≤${maxStarMag.toFixed(1)}M`}`
      : hasBortleFilter
        ? `B${bortleFilter.toFixed(1)} · ≤${maxStarMag.toFixed(1)}M (${this.lastVisibleStarCount}星)`
        : isFiltered
          ? `≤${maxStarMag.toFixed(1)}M (${this.lastVisibleStarCount}星)`
          : "IAU STYLE · J2000";
    ctx.fillText(rightTag, padL + plotW, legY + 0.5);

    ctx.restore();
  }
}
