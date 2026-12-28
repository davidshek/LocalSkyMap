/**
 * js/moon-atlas.js — Moon Phase Observatory, Monthly Phase Calendar & High-Res Bilingual Lunar Atlas.
 *
 * Authoritative Public-Domain Sources:
 *  - Surface Texture: NASA SVS #4720 CGI Moon Kit (LRO WAC Global Mosaic, Public Domain)
 *  - Nomenclature & Selenographic Coords: USGS / IAU Gazetteer of Planetary Nomenclature (1,199 near-side features)
 *  - Terminator Physics: Jean Meeus "Astronomical Algorithms" Ch. 53 (subsolar selenographic lon/lat & colongitude)
 */

import { clamp, computeMoon, computeSun, dateToJD, DEG2RAD, normDeg, RAD2DEG } from "./astro.js";

const R_MOON_KM = 1737.4;
const LRO_DISK_SCALE = 0.494; // Matches scripts/build_moon_assets.py orthographic limb margin

export const MOON_VIS_TIERS = {
  1: { id: 1, icon: "👁", shortZh: "肉眼可見", fullZh: "極易 · 肉眼可見", color: "#4ade80" },
  2: { id: 2, icon: "🔭", shortZh: "雙筒可見", fullZh: "容易 · 雙筒望遠鏡可見", color: "#38bdf8" },
  3: { id: 3, icon: "🔭", shortZh: "小型望遠鏡", fullZh: "中等 · 小型望遠鏡 (60–100mm)", color: "#fbbf24" },
  4: { id: 4, icon: "🔬", shortZh: "中大型鏡", fullZh: "挑戰 · 中大型望遠鏡 (≥130mm)", color: "#c084fc" },
};

export function moonPhaseEmoji(cycle) {
  const c = ((cycle % 1) + 1) % 1;
  if (c < 0.03 || c >= 0.97) return "🌑";
  if (c < 0.22) return "🌒";
  if (c < 0.28) return "🌓";
  if (c < 0.47) return "🌔";
  if (c < 0.53) return "🌕";
  if (c < 0.72) return "🌖";
  if (c < 0.78) return "🌗";
  return "🌘";
}

function wrap180(deg) {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  return d === -180 ? 180 : d;
}

/**
 * Compute extended physical lunar ephemeris for Moon Observatory & Terminator shadow rendering.
 */
export function computeMoonPhysical(date, latDeg = 22.3578, lonDeg = 114.3745) {
  const sun = computeSun(date, latDeg, lonDeg);
  const moon = computeMoon(date, latDeg, lonDeg, sun);
  const d = dateToJD(date) - 2451543.5;

  // Mean longitude of Moon's ascending node (deg) for subsolar selenographic latitude b0
  const omega = normDeg(125.1228 - 0.0529538083 * d);
  // Subsolar selenographic longitude: +90°E at First Quarter, 0° at Full Moon, -90°W at Last Quarter
  const sunLonDeg = wrap180(180 - moon.elongation);
  // Lunar equator inclination to ecliptic I = 1.54242°
  const sunLatDeg = -1.54242 * Math.sin((sun.lonEcl - omega) * DEG2RAD);
  const colongitudeDeg = normDeg(90 - sunLonDeg);

  // Apparent angular diameter in arcminutes (~29.4' at apogee, ~33.5' at perigee)
  const apparentDiamArcmin = 2 * Math.asin(clamp(R_MOON_KM / Math.max(moon.distKm, 300000), 0, 1)) * RAD2DEG * 60;

  // Sun direction unit vector in selenographic frame (+X=East, +Y=North, +Z=Earthward)
  const b0 = sunLatDeg * DEG2RAD;
  const l0 = sunLonDeg * DEG2RAD;
  const sunVec = [
    Math.cos(b0) * Math.sin(l0),
    Math.sin(b0),
    Math.cos(b0) * Math.cos(l0),
  ];

  return {
    ...moon,
    date,
    sunLonDeg,
    sunLatDeg,
    colongitudeDeg,
    sunVec,
    apparentDiamArcmin,
    emoji: moonPhaseEmoji(moon.cycle),
    isSupermoon: moon.distKm <= 362000,
    isMicromoon: moon.distKm >= 404000,
  };
}

/**
 * Project selenographic (latDeg, lonDeg) to normalized screen disk coords (nx, ny) in [-1, +1]
 * with optical orientation support:
 *  - "upright"  : Naked eye / Binocular (North Up, East Right)
 *  - "mirror"   : Refractor with star diagonal (North Up, East Left)
 *  - "inverted" : Newtonian reflector (South Up, East Left)
 */
export function projectLunarFeature(latDeg, lonDeg, orientMode = "upright") {
  const lat = latDeg * DEG2RAD;
  const lon = lonDeg * DEG2RAD;
  const z = Math.cos(lat) * Math.cos(lon);
  if (z < 0) return { nx: 0, ny: 0, z, visible: false };

  let nx = Math.cos(lat) * Math.sin(lon); // +East
  let ny = -Math.sin(lat);                // +Down (screen Y), so North (+lat) is -ny

  if (orientMode === "mirror") {
    nx = -nx;
  } else if (orientMode === "inverted") {
    nx = -nx;
    ny = -ny;
  }
  return { nx, ny, z, visible: true };
}

/**
 * Evaluate real-time solar lighting & terminator relief quality for a specific lunar feature.
 */
export function evaluateLunarFeatureLighting(feature, phys) {
  const lat = feature.lat * DEG2RAD;
  const lon = feature.lon * DEG2RAD;
  const fx = Math.cos(lat) * Math.sin(lon);
  const fy = Math.sin(lat);
  const fz = Math.cos(lat) * Math.cos(lon);

  const [sx, sy, sz] = phys.sunVec;
  const sinElev = clamp(fx * sx + fy * sy + fz * sz, -1, 1);
  const sunElevDeg = Math.asin(sinElev) * RAD2DEG;
  const inSunlight = sunElevDeg > -0.5;
  const nearTerminator = sunElevDeg > 0 && sunElevDeg <= 16;

  let lightLabel = "🌑 目前位於夜面（陰影區）";
  if (nearTerminator) {
    lightLabel = `✨ 晨昏線黃金帶（太陽仰角 ${sunElevDeg.toFixed(1)}°·立體陰影極佳）`;
  } else if (sunElevDeg > 16 && sunElevDeg <= 45) {
    lightLabel = `☀️ 斜照清晰（太陽仰角 ${sunElevDeg.toFixed(0)}°）`;
  } else if (sunElevDeg > 45) {
    lightLabel = `☀️ 正午高光（太陽仰角 ${sunElevDeg.toFixed(0)}°·輻射紋最明顯）`;
  }

  return {
    sunElevDeg: Math.round(sunElevDeg * 10) / 10,
    inSunlight,
    nearTerminator,
    lightLabel,
  };
}

/**
 * Format bilingual lunar feature name cleanly without fabricated translations.
 */
export function formatLunarFeatureName(f, labelLang = "both") {
  if (labelLang === "en") return f.en;
  if (labelLang === "zh") return f.zh || `${f.en}（${f.typeZh}）`;
  return f.zh ? `${f.zh} · ${f.en}` : `${f.en}（${f.typeZh}）`;
}

/**
 * Format compact on-canvas label for a lunar feature.
 */
function formatCanvasFeatureLabel(f, labelLang, zoom) {
  if (labelLang === "en") return f.en;
  if (labelLang === "zh") return f.zh || f.en;
  if (f.zh) {
    return zoom >= 2.2 ? `${f.zh} ${f.en}` : f.zh;
  }
  return f.en;
}

/**
 * Compute full monthly moon phase calendar + exact primary phase timestamps (New/FQ/Full/LQ).
 */
export function computeMonthMoonCalendar(year, month0, latDeg = 22.3578, lonDeg = 114.3745) {
  const daysInMonth = new Date(year, month0 + 1, 0).getDate();
  const firstWeekday = new Date(year, month0, 1).getDay(); // 0=Sun..6=Sat
  const days = [];

  for (let day = 1; day <= daysInMonth; day++) {
    const dt = new Date(year, month0, day, 20, 0, 0); // Evening local view
    const m = computeMoon(dt, latDeg, lonDeg);
    days.push({
      day,
      date: dt,
      illuminationPct: Math.round(m.illumination * 100),
      ageDays: Math.round(m.ageDays * 10) / 10,
      cycle: m.cycle,
      phaseZh: m.phaseZh,
      emoji: moonPhaseEmoji(m.cycle),
      primaryKey: null,
    });
  }

  // Scan every 6 hours across the month to detect exact New (0), FQ (90), Full (180), LQ (270) crossings
  const primaryEvents = [];
  const targets = [
    { key: "new", targetElong: 0, emoji: "🌑", zh: "新月（朔）" },
    { key: "fq", targetElong: 90, emoji: "🌓", zh: "上弦月" },
    { key: "full", targetElong: 180, emoji: "🌕", zh: "滿月（望）" },
    { key: "lq", targetElong: 270, emoji: "🌗", zh: "下弦月" },
  ];

  const startMs = new Date(year, month0, 1, 0, 0, 0).getTime();
  const endMs = new Date(year, month0 + 1, 1, 0, 0, 0).getTime();
  const stepMs = 6 * 3600000;

  let prevElong = computeMoon(new Date(startMs), latDeg, lonDeg).elongation;
  for (let t = startMs + stepMs; t <= endMs; t += stepMs) {
    const curElong = computeMoon(new Date(t), latDeg, lonDeg).elongation;
    for (const tg of targets) {
      const dPrev = wrap180(prevElong - tg.targetElong);
      const dCur = wrap180(curElong - tg.targetElong);
      if (dPrev <= 0 && dCur > 0 && dCur - dPrev < 45) {
        // Binary refine crossing to ~10-minute precision
        let lo = t - stepMs;
        let hi = t;
        for (let k = 0; k < 6; k++) {
          const mid = (lo + hi) * 0.5;
          const midD = wrap180(computeMoon(new Date(mid), latDeg, lonDeg).elongation - tg.targetElong);
          if (midD <= 0) lo = mid;
          else hi = mid;
        }
        const evDate = new Date((lo + hi) * 0.5);
        if (evDate.getMonth() === month0) {
          primaryEvents.push({
            ...tg,
            date: evDate,
            day: evDate.getDate(),
          });
          const dayObj = days[evDate.getDate() - 1];
          if (dayObj) dayObj.primaryKey = tg.key;
        }
      }
    }
    prevElong = curElong;
  }

  return { year, month0, firstWeekday, daysInMonth, days, primaryEvents };
}

/**
 * Interactive High-Resolution Moon Atlas & Real-Time Terminator Renderer.
 */
export class MoonAtlasRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.width = 360;
    this.height = 360;
    this.dpr = 1;
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this.pickables = [];
    this.lastLabelCount = 0;
    this._shadowCanvas = null;
    this._shadowKey = "";
  }

  resetView() {
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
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

  /** Center and zoom smoothly onto a specific lunar feature (e.g. from search) */
  focusFeature(feature, orientMode = "upright") {
    const p = projectLunarFeature(feature.lat, feature.lon, orientMode);
    if (!p.visible) return;
    const targetZoom = feature.visTier === 1 ? 1.8 : feature.visTier === 2 ? 2.6 : feature.visTier === 3 ? 3.5 : 4.2;
    this.zoom = clamp(targetZoom, 1.0, 5.0);
    const baseR = Math.min(this.width, this.height) * 0.44;
    const R = baseR * this.zoom;
    this.panX = clamp(-p.nx * R, -R * 0.95, R * 0.95);
    this.panY = clamp(-p.ny * R, -R * 0.95, R * 0.95);
  }

  /** Build cached 256x256 offscreen terminator + earthshine shadow overlay */
  _getShadowOverlay(phys, orientMode, nightVision) {
    if (typeof document === "undefined" || typeof document.createElement !== "function") return null;
    const key = `${phys.sunLonDeg.toFixed(1)}_${phys.sunLatDeg.toFixed(1)}_${orientMode}_${nightVision}`;
    if (this._shadowCanvas && this._shadowKey === key) return this._shadowCanvas;

    const S = 256;
    if (!this._shadowCanvas) {
      this._shadowCanvas = document.createElement("canvas");
      this._shadowCanvas.width = S;
      this._shadowCanvas.height = S;
    }
    const sctx = this._shadowCanvas.getContext("2d");
    const imgData = sctx.createImageData(S, S);
    const buf = imgData.data;

    const [sx, sy, sz] = phys.sunVec;
    const half = S * 0.5;
    const rad = S * 0.496;

    for (let py = 0; py < S; py++) {
      let ny = (half - (py + 0.5)) / rad; // +North
      if (orientMode === "inverted") ny = -ny;
      const ny2 = ny * ny;
      for (let px = 0; px < S; px++) {
        let nx = ((px + 0.5) - half) / rad; // +East
        if (orientMode === "mirror" || orientMode === "inverted") nx = -nx;
        const r2 = nx * nx + ny2;
        const idx = (py * S + px) * 4;
        if (r2 > 1.0) {
          buf[idx + 3] = 0;
          continue;
        }
        const nz = Math.sqrt(Math.max(0, 1 - r2));
        const mu0 = nx * sx + ny * sy + nz * sz;

        // Smooth lunar terminator + subtle realistic earthshine (~0.09 brightness on dark side)
        let darkAlpha = 0;
        if (mu0 <= -0.04) {
          darkAlpha = 0.87;
        } else if (mu0 < 0.18) {
          const t = (mu0 + 0.04) / 0.22; // 0..1 across terminator penumbra
          const smooth = t * t * (3 - 2 * t);
          darkAlpha = 0.87 * (1 - smooth);
        } else {
          // Very gentle spherical limb shading
          darkAlpha = Math.max(0, (1 - Math.pow(mu0, 0.35)) * 0.16);
        }

        buf[idx] = nightVision ? 14 : 4;
        buf[idx + 1] = nightVision ? 2 : 7;
        buf[idx + 2] = nightVision ? 2 : 16;
        buf[idx + 3] = Math.round(clamp(darkAlpha, 0, 0.92) * 255);
      }
    }

    sctx.putImageData(imgData, 0, 0);
    this._shadowKey = key;
    return this._shadowCanvas;
  }

  render({
    phys,
    features = [],
    textureImg = null,
    orientMode = "upright",
    categoryFilter = "all",
    tierFilter = 0, // 0 = all, 1..4 = specific tier
    labelLang = "both",
    showLabels = true,
    selectedId = null,
    nightVision = false,
  }) {
    this.resize();
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    if (W < 20 || H < 20) return;

    const baseR = Math.min(W, H) * 0.44;
    const R = baseR * this.zoom;
    const maxPan = Math.max(0, R * 0.95);
    this.panX = clamp(this.panX, -maxPan, maxPan);
    this.panY = clamp(this.panY, -maxPan, maxPan);
    const cx = W * 0.5 + this.panX;
    const cy = H * 0.5 + this.panY;

    this.pickables = [];
    this.lastLabelCount = 0;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Background deep space
    ctx.fillStyle = nightVision ? "#0a0101" : "#050812";
    ctx.fillRect(0, 0, W, H);

    // 1. Clip to circular lunar disk & draw NASA LRO photographic texture (with orientation flip)
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    if (textureImg && textureImg.complete && textureImg.naturalWidth > 0) {
      ctx.save();
      ctx.translate(cx, cy);
      if (orientMode === "mirror") ctx.scale(-1, 1);
      else if (orientMode === "inverted") ctx.scale(-1, -1);
      const drawHalf = R / LRO_DISK_SCALE * 0.5;
      ctx.drawImage(textureImg, -drawHalf, -drawHalf, drawHalf * 2, drawHalf * 2);
      ctx.restore();
    } else {
      // Fallback smooth monochrome disk before texture finishes loading
      const g = ctx.createRadialGradient(cx - R * 0.2, cy - R * 0.2, R * 0.1, cx, cy, R);
      g.addColorStop(0, nightVision ? "#5e1515" : "#b8bec8");
      g.addColorStop(1, nightVision ? "#2b0707" : "#646d7a");
      ctx.fillStyle = g;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    }

    // Night vision red filter tint
    if (nightVision) {
      ctx.fillStyle = "rgba(180, 18, 18, 0.56)";
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    }

    // 2. Real-time physical lunar terminator shadow + earthshine overlay
    const shadow = this._getShadowOverlay(phys, orientMode, nightVision);
    if (shadow) {
      ctx.drawImage(shadow, cx - R, cy - R, R * 2, R * 2);
    }
    ctx.restore();

    // Subtle crisp lunar limb ring
    ctx.strokeStyle = nightVision ? "rgba(255, 85, 85, 0.35)" : "rgba(148, 185, 255, 0.28)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    // Orientation compass markers (N / S / E / W) around disk edge
    const nDir = orientMode === "inverted" ? 1 : -1;
    const eDir = orientMode === "upright" ? 1 : -1;
    ctx.font = "700 10px -apple-system, sans-serif";
    ctx.fillStyle = nightVision ? "rgba(255,100,100,0.65)" : "rgba(148,185,255,0.62)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const pad = 11;
    if (cy + nDir * (R + pad) > 6 && cy + nDir * (R + pad) < H - 6) ctx.fillText("N 北", cx, cy + nDir * (R + pad));
    if (cy - nDir * (R + pad) > 6 && cy - nDir * (R + pad) < H - 6) ctx.fillText("S 南", cx, cy - nDir * (R + pad));
    if (cx + eDir * (R + pad) > 12 && cx + eDir * (R + pad) < W - 12) ctx.fillText("E 東", cx + eDir * (R + pad), cy);
    if (cx - eDir * (R + pad) > 12 && cx - eDir * (R + pad) < W - 12) ctx.fillText("W 西", cx - eDir * (R + pad), cy);

    // 3. Determine zoom-progressive visibility tier cutoff (unless user explicitly filtered to a tier)
    const autoMaxTier = this.zoom >= 3.3 ? 4 : this.zoom >= 2.2 ? 3 : this.zoom >= 1.4 ? 2 : 2;
    const maxTierToDraw = tierFilter > 0 ? tierFilter : autoMaxTier;

    // Unified 2D label collision boxes so 1,199 features stay 100% crisp and never overlap
    const occupied = [];
    const collides = (b) => {
      for (let i = 0; i < occupied.length; i++) {
        const o = occupied[i];
        if (b.x1 < o.x2 && b.x2 > o.x1 && b.y1 < o.y2 && b.y2 > o.y1) return true;
      }
      return false;
    };

    // Draw features (already sorted by easiest tier -> curated Chinese name -> largest diameter)
    for (let i = 0; i < features.length; i++) {
      const f = features[i];
      const isSelected = selectedId && f.id === selectedId;
      if (!isSelected) {
        if (categoryFilter !== "all" && f.cat !== categoryFilter) continue;
        if (tierFilter > 0 && f.visTier !== tierFilter) continue;
        if (tierFilter === 0 && f.visTier > maxTierToDraw) continue;
        // At base 1.0x zoom, only show Tier 1 + top curated Tier 2 features to keep overview ultra-clean
        if (tierFilter === 0 && this.zoom < 1.35 && f.visTier === 2 && !f.zh) continue;
      }

      const proj = projectLunarFeature(f.lat, f.lon, orientMode);
      if (!proj.visible) continue;
      const sx = cx + proj.nx * R;
      const sy = cy + proj.ny * R;
      if (sx < -24 || sx > W + 24 || sy < -24 || sy > H + 24) continue;

      const light = evaluateLunarFeatureLighting(f, phys);
      const tierMeta = MOON_VIS_TIERS[f.visTier] || MOON_VIS_TIERS[4];

      // Register tappable target (prioritize easier/selected/named features)
      this.pickables.push({
        feature: f,
        light,
        x: sx,
        y: sy,
        priority: isSelected ? 10 : (5 - f.visTier) + (f.zh ? 1.5 : 0) + (light.nearTerminator ? 1.2 : 0),
      });

      // Marker dot / ring
      const baseCol = nightVision
        ? (light.nearTerminator ? "#ff8888" : "#ef4444")
        : (light.nearTerminator ? "#fbbf24" : tierMeta.color);

      if (isSelected) {
        ctx.strokeStyle = nightVision ? "#ff5555" : "#38bdf8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, 10, 0, Math.PI * 2);
        ctx.stroke();
      } else if (light.nearTerminator && f.cat !== "mare") {
        // Subtle golden relief highlight ring for terminator craters/mountains
        ctx.strokeStyle = nightVision ? "rgba(255,100,100,0.55)" : "rgba(251,191,36,0.62)";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(sx, sy, 5.2, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (f.cat === "landing") {
        // Diamond landing site beacon
        const dr = isSelected ? 4.8 : 3.6;
        ctx.fillStyle = nightVision ? "#ff6666" : "#f472b6";
        ctx.beginPath();
        ctx.moveTo(sx, sy - dr);
        ctx.lineTo(sx + dr, sy);
        ctx.lineTo(sx, sy + dr);
        ctx.lineTo(sx - dr, sy);
        ctx.closePath();
        ctx.fill();
      } else if (f.cat !== "mare" || isSelected) {
        ctx.fillStyle = baseCol;
        ctx.globalAlpha = light.inSunlight || isSelected ? 0.92 : 0.45;
        ctx.beginPath();
        ctx.arc(sx, sy, isSelected ? 3.8 : (f.visTier <= 2 ? 2.6 : 1.9), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Collision-free bilingual label placement
      if (!showLabels && !isSelected) continue;
      const lbl = formatCanvasFeatureLabel(f, labelLang, this.zoom);
      const isMare = f.cat === "mare";
      const fontSize = isSelected ? 12 : (isMare ? (f.visTier === 1 ? 11.5 : 10) : (f.visTier <= 2 ? 10.5 : 9.5));
      ctx.font = `${isMare || isSelected ? "700" : "600"} ${fontSize}px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif`;
      const tw = ctx.measureText ? ctx.measureText(lbl).width : lbl.length * fontSize * 0.72;
      const th = fontSize + 3;

      const lx = isMare ? sx - tw * 0.5 : sx + 6;
      const ly = isMare ? sy : sy - 2;
      const box = { x1: lx - 2, y1: ly - th * 0.55, x2: lx + tw + 2, y2: ly + th * 0.55 };

      if (!isSelected && (box.x1 < 2 || box.x2 > W - 2 || box.y1 < 2 || box.y2 > H - 2 || collides(box))) {
        continue;
      }
      occupied.push(box);
      this.lastLabelCount++;

      // Subtle translucent dark pill backing for crisp readability over bright highlands
      ctx.fillStyle = nightVision ? "rgba(18, 2, 2, 0.68)" : "rgba(4, 8, 20, 0.62)";
      ctx.fillRect(box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1);

      ctx.textAlign = isMare ? "center" : "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = isSelected
        ? (nightVision ? "#ff8888" : "#ffffff")
        : (light.inSunlight
          ? (isMare ? (nightVision ? "#ff9999" : "#dbeafe") : (light.nearTerminator ? (nightVision ? "#ff7b7b" : "#fde68a") : "#f1f5f9"))
          : (nightVision ? "rgba(220,70,70,0.62)" : "rgba(148,163,184,0.68)"));
      ctx.fillText(lbl, isMare ? sx : lx, ly);
    }

    ctx.restore();
  }

  /** Pick closest rendered lunar feature within CSS hitRadius */
  pickFeature(x, y, hitRadius = 26) {
    let best = null;
    let bestScore = Infinity;
    for (let i = 0; i < this.pickables.length; i++) {
      const p = this.pickables[i];
      const d = Math.hypot(p.x - x, p.y - y);
      if (d > hitRadius) continue;
      const score = d - p.priority * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }
}
