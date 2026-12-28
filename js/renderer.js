/**
 * js/renderer.js — High-DPI 60fps HTML5 2D Canvas Sky Map Renderer.
 *
 * Supports two projection modes:
 *  1. "planisphere" : Stereographic all-sky dome (Zenith centered, horizon ring, N up, E left, W right).
 *  2. "live"        : Wide-angle stereographic perspective viewport centered on (viewAz, viewAlt, viewRoll).
 */

import {
  altAzToRaDec,
  angularSeparationDeg,
  bvToRgb,
  clamp,
  createSkyTransform,
  DEG2RAD,
  normDeg,
  RAD2DEG,
  raDecToAltAzFast,
} from "./astro.js";
import {
  binocularDsoVisibility,
  binocularLimitingMag,
  dsoVisibility,
  effectiveLimitingMag,
  milkyWayOpacity,
  starRenderAlpha,
} from "./visibility.js";

/** Convert horizontal (azDeg, altDeg) to 3D unit vector in ENU (East=x, North=y, Up=z) */
function azAltToVec(azDeg, altDeg) {
  const az = azDeg * DEG2RAD;
  const alt = altDeg * DEG2RAD;
  const ca = Math.cos(alt);
  return [ca * Math.sin(az), ca * Math.cos(az), Math.sin(alt)];
}

/** Build camera basis vectors (forward, right, up) for Live Sky mode */
function createLiveCamera(viewAzDeg, viewAltDeg, rollRad) {
  const fwd = azAltToVec(viewAzDeg, viewAltDeg);
  const az = viewAzDeg * DEG2RAD;
  const alt = viewAltDeg * DEG2RAD;

  // Looking outward from inside celestial sphere:
  // When facing North (az=0), East is to the RIGHT (+X in view? Wait: facing North looking at sky,
  // East is on your RIGHT, West is on your LEFT!)
  // Right vector in ENU for facing az: [cos(az), -sin(az), 0]
  const right0 = [Math.cos(az), -Math.sin(az), 0];
  // Sky up vector perpendicular to fwd & right0:
  const up0 = [
    -Math.sin(alt) * Math.sin(az),
    -Math.sin(alt) * Math.cos(az),
    Math.cos(alt),
  ];

  // Apply screen roll
  const cr = Math.cos(rollRad);
  const sr = Math.sin(rollRad);
  const right = [
    right0[0] * cr + up0[0] * sr,
    right0[1] * cr + up0[1] * sr,
    right0[2] * cr + up0[2] * sr,
  ];
  const up = [
    -right0[0] * sr + up0[0] * cr,
    -right0[1] * sr + up0[1] * cr,
    -right0[2] * sr + up0[2] * cr,
  ];

  return { fwd, right, up };
}

/** Precompute Galactic plane anchor points in J2000 (RA, Dec) for smooth Milky Way radiance */
function buildGalacticPlaneCurve() {
  // North Galactic Pole J2000: RA = 192.8595°, Dec = +27.1283°, l_NCP = 122.9319°
  const raNGP = 192.8595 * DEG2RAD;
  const decNGP = 27.1283 * DEG2RAD;
  const lNCP = 122.9319 * DEG2RAD;

  const pts = [];
  for (let lDeg = 0; lDeg < 360; lDeg += 6) {
    const l = lDeg * DEG2RAD;
    const b = 0;
    const sinDec = Math.sin(b) * Math.sin(decNGP) + Math.cos(b) * Math.cos(decNGP) * Math.cos(lNCP - l);
    const dec = Math.asin(clamp(sinDec, -1, 1));
    const y = Math.cos(b) * Math.sin(lNCP - l);
    const x = Math.sin(b) * Math.cos(decNGP) - Math.cos(b) * Math.sin(decNGP) * Math.cos(lNCP - l);
    const ra = normDeg((Math.atan2(y, x) + raNGP) * RAD2DEG);

    // Brighter near Galactic Center (l=0°, Sagittarius) and Cygnus (l=75°), fainter near anticenter (l=180°)
    const distFromCenter = Math.min(lDeg, 360 - lDeg);
    const coreWeight = 0.42 + 0.58 * Math.exp(-(distFromCenter * distFromCenter) / (48 * 48));
    const cygnusBoost = 0.22 * Math.exp(-Math.pow(lDeg - 75, 2) / (30 * 30));
    const carinaBoost = 0.24 * Math.exp(-Math.pow(lDeg - 295, 2) / (32 * 32));
    pts.push({
      ra,
      dec: dec * RAD2DEG,
      weight: Math.min(1.0, coreWeight + cygnusBoost + carinaBoost),
    });
  }
  return pts;
}

const GALACTIC_CURVE = buildGalacticPlaneCurve();

const CARDINALS = [
  { az: 0, zh: "北", en: "N", major: true },
  { az: 45, zh: "東北", en: "NE", major: false },
  { az: 90, zh: "東", en: "E", major: true },
  { az: 135, zh: "東南", en: "SE", major: false },
  { az: 180, zh: "南", en: "S", major: true },
  { az: 225, zh: "西南", en: "SW", major: false },
  { az: 270, zh: "西", en: "W", major: true },
  { az: 315, zh: "西北", en: "NW", major: false },
];

/**
 * Build live-mode projector supporting both:
 *  - Rectilinear pinhole projection (arCameraActive=true): matches real camera optics 1:1
 *  - Stereographic wide-angle projection (arCameraActive=false): distortion-free sky dome
 * Both provide exact forward project(azDeg, altDeg) and exact inverse unproject(x, y).
 */
export function createLiveProjector(W, H, view, arCameraActive = false) {
  const cx = W * 0.5;
  const cy = H * 0.5;
  const cam = createLiveCamera(view.liveAz, view.liveAlt, view.liveRoll);
  const fovRad = clamp(view.liveFov, 28, 108) * DEG2RAD;
  const minDim = Math.min(W, H);

  if (arCameraActive) {
    // True pinhole / rectilinear camera projection
    const focal = (minDim * 0.5) / Math.tan(fovRad * 0.5);
    return {
      mode: "live",
      rectilinear: true,
      cx,
      cy,
      focal,
      cam,
      project(azDeg, altDeg) {
        const v = azAltToVec(azDeg, altDeg);
        const dotF = v[0] * cam.fwd[0] + v[1] * cam.fwd[1] + v[2] * cam.fwd[2];
        if (dotF <= 0.12) return null; // behind camera or extreme off-axis (>83°)
        const dotR = v[0] * cam.right[0] + v[1] * cam.right[1] + v[2] * cam.right[2];
        const dotU = v[0] * cam.up[0] + v[1] * cam.up[1] + v[2] * cam.up[2];
        const x = cx + (focal * dotR) / dotF;
        const y = cy - (focal * dotU) / dotF;
        if (x < -140 || x > W + 140 || y < -140 || y > H + 140) return null;
        return { x, y, dotF };
      },
      unproject(x, y) {
        const ux = (x - cx) / focal;
        const uy = -(y - cy) / focal;
        const vx = cam.fwd[0] + ux * cam.right[0] + uy * cam.up[0];
        const vy = cam.fwd[1] + ux * cam.right[1] + uy * cam.up[1];
        const vz = cam.fwd[2] + ux * cam.right[2] + uy * cam.up[2];
        const len = Math.hypot(vx, vy, vz);
        if (len < 1e-9) return null;
        const alt = Math.asin(clamp(vz / len, -1, 1)) * RAD2DEG;
        const az = normDeg(Math.atan2(vx / len, vy / len) * RAD2DEG);
        return { az, alt };
      },
    };
  }

  // Wide-angle stereographic projection for pure dark Live Sky mode
  const focal = (minDim * 0.5) / Math.tan(fovRad * 0.25);
  return {
    mode: "live",
    rectilinear: false,
    cx,
    cy,
    focal,
    cam,
    project(azDeg, altDeg) {
      const v = azAltToVec(azDeg, altDeg);
      const dotF = v[0] * cam.fwd[0] + v[1] * cam.fwd[1] + v[2] * cam.fwd[2];
      if (dotF <= -0.15) return null; // behind camera hemisphere
      const dotR = v[0] * cam.right[0] + v[1] * cam.right[1] + v[2] * cam.right[2];
      const dotU = v[0] * cam.up[0] + v[1] * cam.up[1] + v[2] * cam.up[2];
      const denom = 1 + dotF;
      if (denom <= 0.05) return null;
      const x = cx + (focal * dotR) / denom;
      const y = cy - (focal * dotU) / denom;
      if (x < -120 || x > W + 120 || y < -120 || y > H + 120) return null;
      return { x, y, dotF };
    },
    unproject(x, y) {
      const p = (x - cx) / focal;
      const q = -(y - cy) / focal;
      const r2 = p * p + q * q;
      const inv = 1 / (1 + r2);
      const dotF = (1 - r2) * inv;
      const dotR = 2 * p * inv;
      const dotU = 2 * q * inv;
      const vx = dotF * cam.fwd[0] + dotR * cam.right[0] + dotU * cam.up[0];
      const vy = dotF * cam.fwd[1] + dotR * cam.right[1] + dotU * cam.up[1];
      const vz = dotF * cam.fwd[2] + dotR * cam.right[2] + dotU * cam.up[2];
      const alt = Math.asin(clamp(vz, -1, 1)) * RAD2DEG;
      const az = normDeg(Math.atan2(vx, vy) * RAD2DEG);
      return { az, alt };
    },
  };
}

export class SkyRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: true });
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.pickables = [];
    this.lastVisibleStarCount = 0;
    this.lastProjector = null;
    this.lastBinocReport = null;
    this.lastBinocLens = null;
    this._colorCache = new Map();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    const targetW = Math.round(this.width * this.dpr);
    const targetH = Math.round(this.height * this.dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  _getStarRgb(bv, nightVision) {
    if (nightVision) return [255, 68, 68];
    const key = Math.round((bv ?? 0.5) * 10);
    if (!this._colorCache.has(key)) {
      this._colorCache.set(key, bvToRgb(key / 10));
    }
    return this._colorCache.get(key);
  }

  /** Format bilingual/ZH/EN label according to user language mode */
  _formatLabel(zh, en, labelLang) {
    if (labelLang === "zh") return zh || en || "";
    if (labelLang === "en") return en || zh || "";
    if (zh && en && zh !== en) return `${zh} ${en}`;
    return zh || en || "";
  }

  /**
   * Build active projection closure for current frame.
   */
  _createProjector(view, arCameraActive = false, options = {}) {
    const W = this.width;
    const H = this.height;

    if (view.mode === "planisphere") {
      // Dynamically reserve safe area for 3-row top HUD, right button rail & bottom dock when unlocked
      const proLayout = options.proUnlocked !== false;
      let cx, cy, baseRadius;
      if (proLayout) {
        const topSafe = Math.min(182, H * 0.215);
        const bottomSafe = Math.min(108, H * 0.13);
        const leftSafe = 12;
        const rightSafe = W < 540 ? 58 : 66;
        const availW = Math.max(160, W - leftSafe - rightSafe);
        const availH = Math.max(160, H - topSafe - bottomSafe);
        cx = leftSafe + availW * 0.5 + view.panX;
        cy = topSafe + availH * 0.5 + view.panY;
        baseRadius = Math.max(60, Math.min(availW * 0.5 - 24, availH * 0.5 - 24));
      } else {
        cx = W * 0.5 + view.panX;
        cy = H * 0.49 + view.panY;
        baseRadius = Math.min(W * 0.45, H * 0.37);
      }
      const radius = baseRadius * view.zoom;
      const rotRad = view.rotationDeg * DEG2RAD;

      return {
        mode: "planisphere",
        cx,
        cy,
        radius,
        project(azDeg, altDeg) {
          if (altDeg < -2) return null;
          // Stereographic projection: r = R * tan((90 - alt) / 2)
          const zRad = (90 - altDeg) * DEG2RAD;
          const r = radius * Math.tan(zRad * 0.5);
          // Looking UP at sky dome: North at top, East to LEFT, West to RIGHT
          // Standard screen angle: theta=0 is top (0, -1); East (az=90) goes left (-1, 0)
          const theta = azDeg * DEG2RAD - rotRad;
          const x = cx - r * Math.sin(theta);
          const y = cy - r * Math.cos(theta);
          return { x, y, r };
        },
        unproject(x, y) {
          const dx = cx - x;
          const dy = cy - y;
          let r = Math.hypot(dx, dy);
          if (r > radius * 1.05) return null;
          r = Math.min(r, radius);
          const zRad = 2 * Math.atan(r / Math.max(radius, 1));
          const alt = clamp(90 - zRad * RAD2DEG, 0, 90);
          const theta = Math.atan2(dx, dy);
          const az = normDeg((theta + rotRad) * RAD2DEG);
          return { az, alt };
        },
      };
    }

    return createLiveProjector(W, H, view, arCameraActive);
  }

  /**
   * Compute dynamic sky zenith & horizon colors based on Sun altitude, Bortle, and Night Vision.
   */
  _computeSkyColors(skyState, nightVision) {
    if (nightVision) {
      return {
        outer: "#090101",
        zenith: "#140202",
        horizon: "#2b0505",
        ground: "#0c0101",
      };
    }

    const sunAlt = skyState.useMoonSun && skyState.sun ? skyState.sun.trueAlt : -30;
    const bFrac = clamp((skyState.bortle - 1) / 8, 0, 1);

    // Night baseline modulated by Bortle light pollution
    let zR = Math.round(4 + bFrac * 18);
    let zG = Math.round(8 + bFrac * 22);
    let zB = Math.round(20 + bFrac * 28);

    // Horizon shows realistic urban amber-slate light dome in higher Bortle
    let hR = Math.round(9 + bFrac * 44);
    let hG = Math.round(15 + bFrac * 36);
    let hB = Math.round(32 + bFrac * 30);

    // Blend moonlight wash
    if (skyState.useMoonSun && skyState.moon && skyState.moon.alt > 0) {
      const mFactor = skyState.moon.illumination * clamp(skyState.moon.alt / 45, 0, 1) * 0.45;
      zR += Math.round(16 * mFactor);
      zG += Math.round(24 * mFactor);
      zB += Math.round(42 * mFactor);
      hR += Math.round(18 * mFactor);
      hG += Math.round(26 * mFactor);
      hB += Math.round(40 * mFactor);
    }

    // Blend solar twilight & daytime
    if (sunAlt > -18) {
      if (sunAlt <= -6) {
        const t = (sunAlt + 18) / 12;
        zR = Math.round(zR + 18 * t);
        zG = Math.round(zG + 36 * t);
        zB = Math.round(zB + 82 * t);
        hR = Math.round(hR + 95 * t);
        hG = Math.round(hG + 58 * t);
        hB = Math.round(hB + 62 * t);
      } else if (sunAlt <= 2) {
        const t = (sunAlt + 6) / 8;
        zR = Math.round(22 + 34 * t);
        zG = Math.round(48 + 76 * t);
        zB = Math.round(108 + 94 * t);
        hR = Math.round(135 + 80 * t);
        hG = Math.round(102 + 68 * t);
        hB = Math.round(105 + 75 * t);
      } else {
        const t = clamp((sunAlt - 2) / 30, 0, 1);
        zR = Math.round(52 - 14 * t);
        zG = Math.round(124 + 28 * t);
        zB = Math.round(202 + 36 * t);
        hR = Math.round(155 - 20 * t);
        hG = Math.round(188 + 16 * t);
        hB = Math.round(230 + 18 * t);
      }
    }

    return {
      outer: "#040711",
      zenith: `rgb(${clamp(zR, 0, 255)},${clamp(zG, 0, 255)},${clamp(zB, 0, 255)})`,
      horizon: `rgb(${clamp(hR, 0, 255)},${clamp(hG, 0, 255)},${clamp(hB, 0, 255)})`,
      ground: "#070b14",
    };
  }

  /**
   * Main render entry point.
   */
  render({
    catalogs,
    lat,
    lst,
    skyState,
    sun,
    moon,
    planets,
    view,
    options,
    selectedId,
    probe = null,
    binocular = null,
    landmarks = null,
    refLockTarget = null,
    lockedTarget = null,
    primaryCultureData = null,
    compareCultureData = null,
    trajectories = null,
    satellitesLive = null,
    cometsLive = null,
    lockedCometPath = null,
    activeStarHop = null,
    meteorRadiants = null,
    nowMs,
  }) {
    this.resize();
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const nightVision = !!options.nightVision;
    const binocActive = !!(binocular && binocular.active);
    const eyepieceMode = binocActive && !!binocular.eyepieceMode;
    const arCameraActive = !eyepieceMode && view.mode === "live" && !!options.arCameraActive;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Determine binocular aim center (in Live/AR uses live pointing; in Planisphere uses draggable target)
    const binocAz = view.mode === "live" ? view.liveAz : (binocular ? binocular.targetAz : 180);
    const binocAlt = view.mode === "live" ? view.liveAlt : (binocular ? binocular.targetAlt : 45);

    // In Full Eyepiece Mode, override projector with magnified circular eyepiece viewport
    let activeView = view;
    if (eyepieceMode) {
      activeView = {
        ...view,
        mode: "live",
        liveAz: binocAz,
        liveAlt: binocAlt,
        liveRoll: view.mode === "live" ? view.liveRoll : 0,
        liveFov: clamp(binocular.tfovDeg * 1.16, 2.2, 16),
      };
    }

    const proj = this._createProjector(activeView, arCameraActive, options);
    this.lastProjector = proj;
    const colors = this._computeSkyColors(skyState, nightVision);
    const tf = createSkyTransform(lat, lst);
    this.pickables = [];
    this._labelQueue = [];
    this.lastLabelOverlapCount = 0;
    this.lastPrimaryLabelCount = 0;
    this.lastCompareLabelCount = 0;
    this.lastBinocReport = null;
    this.lastBinocLens = null;

    // 1. Background sky fill (transparent in AR camera mode)
    if (proj.mode === "planisphere") {
      ctx.fillStyle = colors.outer;
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.beginPath();
      ctx.arc(proj.cx, proj.cy, proj.radius, 0, Math.PI * 2);
      const grad = ctx.createRadialGradient(
        proj.cx,
        proj.cy,
        proj.radius * 0.05,
        proj.cx,
        proj.cy,
        proj.radius
      );
      grad.addColorStop(0, colors.zenith);
      grad.addColorStop(0.72, colors.zenith);
      grad.addColorStop(1, colors.horizon);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.clip();
    } else if (arCameraActive) {
      // Clear canvas so live rear camera video shows cleanly underneath
      ctx.clearRect(0, 0, W, H);
      const veilAlpha = clamp(options.arSkyOpacity ?? 0.2, 0, 0.9);
      if (veilAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = veilAlpha;
        const grad = ctx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, colors.zenith);
        grad.addColorStop(0.72, colors.zenith);
        grad.addColorStop(1, colors.horizon);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    } else {
      // Live sky / Eyepiece full-viewport sky gradient (slightly darker contrast inside eyepiece)
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, eyepieceMode ? (nightVision ? "#0e0101" : "#030714") : colors.zenith);
      grad.addColorStop(0.7, colors.zenith);
      grad.addColorStop(1, colors.horizon);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }

    // 2. Milky Way (soft galactic band + real contour polygons)
    const mwAlpha = options.showMilkyWay ? milkyWayOpacity(skyState) : 0;
    if (mwAlpha > 0.01) {
      this._drawMilkyWay(ctx, catalogs.milkyway, tf, proj, mwAlpha, nightVision);
    }

    // 3. Alt-Az reference grid (optional)
    if (options.showGrid && !eyepieceMode) {
      this._drawGrid(ctx, proj, nightVision);
    }

    // 4. Constellation stick lines (primary + optional dual-culture comparison overlay)
    const primaryCon = primaryCultureData || catalogs.constellations;
    if (options.showConstellations && primaryCon) {
      this._drawConstellationLines(ctx, primaryCon, tf, proj, skyState, nightVision, false);
    }
    if (options.showConstellations && compareCultureData) {
      this._drawConstellationLines(ctx, compareCultureData, tf, proj, skyState, nightVision, true);
    }

    // 5. Stars (naked-eye pass; in Eyepiece Mode, binocular pass draws the deeper stars too)
    this.lastVisibleStarCount = this._drawStars(
      ctx,
      catalogs.stars,
      tf,
      proj,
      skyState,
      options,
      nightVision,
      nowMs
    );

    // 6. Deep Sky Objects (naked-eye pass)
    if (options.showDsos && catalogs.dsos && !eyepieceMode) {
      this._drawDsos(ctx, catalogs.dsos, tf, proj, skyState, options, nightVision, activeView);
    }

    // 6b. Binocular Enhancement (FOV Comparison Lens OR Full Eyepiece deep stars + 110 Messier + report)
    if (binocActive) {
      this._renderBinocularLayer({
        ctx,
        W,
        H,
        catalogs,
        tf,
        lat,
        lst,
        proj,
        skyState,
        sun,
        moon,
        planets,
        binocular,
        binocAz,
        binocAlt,
        eyepieceMode,
        options,
        nightVision,
      });
    }

    // 7. Constellation labels (primary + optional dual-culture comparison labels)
    if (options.showConstellations && options.showLabels && primaryCon && !eyepieceMode) {
      const sharedPlaced = [];
      this._drawConstellationLabels(ctx, primaryCon, tf, proj, skyState, options, nightVision, false, sharedPlaced);
      if (compareCultureData) {
        this._drawConstellationLabels(ctx, compareCultureData, tf, proj, skyState, options, nightVision, true, sharedPlaced);
      }
    }

    // 7b. Sun / Moon 24h Trajectories & 5-Planet Trajectories (diurnal or 120-day zodiac/retrograde)
    if (trajectories && !eyepieceMode) {
      this._drawTrajectories(ctx, trajectories, tf, proj, options, lockedTarget, nightVision);
    }

    // 8. Solar System (Planets, Moon with true phase, Sun)
    this._drawPlanets(ctx, planets, proj, skyState, options, nightVision);
    this._drawMoon(ctx, moon, proj, skyState, options, nightVision);
    this._drawSun(ctx, sun, proj, options, nightVision);

    // 8b. Live Artificial Satellites (Core + Starlink & Starlink Trains) & Sky-Pass Trajectory Arcs
    if (satellitesLive && satellitesLive.length && !eyepieceMode) {
      this._drawSatellites(ctx, satellitesLive, proj, options, lockedTarget, selectedId, nightVision, nowMs);
    }

    // 8b2. Observable Comets (IAU MPC) with Anti-Solar Tail & Optional Locked 60-Day Sky Path
    if (options.showComets !== false && ((cometsLive && cometsLive.length) || lockedCometPath) && !eyepieceMode) {
      this._drawComets(ctx, cometsLive || [], lockedCometPath, tf, proj, options, lockedTarget, nightVision);
    }

    // 8c. Active Naked-Eye / Binocular Star-Hopping Guide Overlay
    if (activeStarHop && activeStarHop.nodes && activeStarHop.nodes.length >= 2 && !eyepieceMode) {
      this._drawStarHopGuide(ctx, activeStarHop, tf, proj, nightVision, nowMs);
    }

    // 8d. Active Meteor Shower Radiants (IMO Working List + Solar-Longitude Drift Tracks)
    if (options.showMeteorRadiants !== false && meteorRadiants && meteorRadiants.length && !eyepieceMode) {
      this._drawMeteorRadiants(ctx, meteorRadiants, proj, nightVision, nowMs, lockedTarget ? lockedTarget.id : null, options);
    }

    // 8e. Interactive Hand Angular Ruler Overlay (1° pinky / 5° 3-fingers / 10° fist / 20° full hand)
    if (options.showHandRuler && !eyepieceMode) {
      this._drawHandRuler(ctx, W, H, proj, activeView, nightVision);
    }

    // 8f. Unified Priority 2D Anti-Overlap Label Flush (Solar System > Meteors/Sats/Comets > Bright Stars > Constellations > DSOs)
    if (this._labelQueue.length > 0) {
      this._flushLabels(ctx, W, H, nightVision, proj);
    }

    // 9. Selection reticle
    if (selectedId) {
      const hit = this.pickables.find((p) => p.id === selectedId);
      if (hit) {
        this._drawReticle(ctx, hit.x, hit.y, hit.radius + 9, nightVision, nowMs);
      }
    }

    // 10. Horizon frame, AR landmarks, eyepiece vignette mask & reticles
    if (proj.mode === "planisphere") {
      ctx.restore(); // unclip dome
      this._drawPlanisphereFrame(ctx, proj, view, options, nightVision);
      if (binocActive && this.lastBinocLens) {
        this._drawBinocRingChrome(ctx, this.lastBinocLens, binocular, nightVision, true);
      }
      if (lockedTarget) {
        this._drawPlanisphereLockedTarget(ctx, proj, view, lockedTarget, nightVision, nowMs);
      }
    } else if (eyepieceMode) {
      this._drawLiveHorizon(ctx, proj, options, nightVision, false);
      if (lockedTarget) {
        this._drawLiveLockedGuidance(ctx, proj, activeView, lockedTarget, nightVision, nowMs);
      }
      this._drawEyepieceVignette(ctx, W, H, binocular, nightVision);
    } else {
      this._drawLiveHorizon(ctx, proj, options, nightVision, arCameraActive);
      if (options.showArLandmarks && landmarks && landmarks.length > 0) {
        this._drawArLandmarks(ctx, landmarks, proj, nightVision);
      }
      if (binocActive && this.lastBinocLens) {
        this._drawBinocRingChrome(ctx, this.lastBinocLens, binocular, nightVision, false);
      }
      if (lockedTarget && !refLockTarget) {
        this._drawLiveLockedGuidance(ctx, proj, activeView, lockedTarget, nightVision, nowMs);
      }
      if (refLockTarget) {
        this._drawRefLockReticle(ctx, proj, refLockTarget, nightVision, nowMs);
      }
      if (probe && probe.active) {
        const pp = proj.project(probe.az, probe.alt);
        if (pp) {
          this._drawProbeCrosshair(ctx, pp.x, pp.y, nightVision, probe.isDragging, nowMs);
        }
      }
    }

    ctx.restore();
  }

  _drawMilkyWay(ctx, milkywayData, tf, proj, opacity, nightVision) {
    ctx.save();

    // Soft glowing Galactic Plane nebula puffs (gives organic cloudy depth)
    const puffScale = proj.mode === "planisphere" ? proj.radius * 0.16 : Math.min(this.width, this.height) * 0.19;
    for (const pt of GALACTIC_CURVE) {
      const hor = raDecToAltAzFast(pt.ra, pt.dec, tf);
      if (hor.alt < -8) continue;
      const p = proj.project(hor.az, hor.alt);
      if (!p) continue;

      const altFade = clamp((hor.alt + 4) / 22, 0, 1);
      const r = puffScale * (0.75 + 0.45 * pt.weight);
      const a = opacity * pt.weight * altFade * 0.13;
      if (a <= 0.004) continue;

      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      if (nightVision) {
        g.addColorStop(0, `rgba(180, 28, 28, ${a.toFixed(3)})`);
        g.addColorStop(1, "rgba(180, 28, 28, 0)");
      } else {
        g.addColorStop(0, `rgba(165, 195, 245, ${a.toFixed(3)})`);
        g.addColorStop(0.55, `rgba(120, 150, 210, ${(a * 0.45).toFixed(3)})`);
        g.addColorStop(1, "rgba(100, 130, 190, 0)");
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Real contour polygon overlay from d3-celestial mw.json
    if (milkywayData && milkywayData.layers) {
      ctx.fillStyle = nightVision
        ? `rgba(160, 25, 25, ${(opacity * 0.09).toFixed(3)})`
        : `rgba(175, 200, 245, ${(opacity * 0.085).toFixed(3)})`;
      for (const layer of milkywayData.layers) {
        for (const ring of layer.polygons) {
          let started = false;
          let prev = null;
          ctx.beginPath();
          for (const [ra, dec] of ring) {
            const hor = raDecToAltAzFast(ra, dec, tf);
            const p = proj.project(hor.az, Math.max(hor.alt, -1));
            if (!p) {
              prev = null;
              continue;
            }
            if (!started) {
              ctx.moveTo(p.x, p.y);
              started = true;
            } else if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 160) {
              ctx.lineTo(p.x, p.y);
            } else {
              ctx.moveTo(p.x, p.y);
            }
            prev = p;
          }
          if (started) {
            ctx.closePath();
            ctx.fill();
          }
        }
      }
    }

    ctx.restore();
  }

  _drawGrid(ctx, proj, nightVision) {
    ctx.save();
    ctx.strokeStyle = nightVision ? "rgba(180, 35, 35, 0.22)" : "rgba(120, 160, 220, 0.16)";
    ctx.lineWidth = 0.8;
    ctx.setLineDash([3, 4]);

    if (proj.mode === "planisphere") {
      for (const alt of [30, 60]) {
        const r = proj.radius * Math.tan(((90 - alt) * DEG2RAD) / 2);
        ctx.beginPath();
        ctx.arc(proj.cx, proj.cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let az = 0; az < 360; az += 45) {
        const pEdge = proj.project(az, 0);
        if (!pEdge) continue;
        ctx.beginPath();
        ctx.moveTo(proj.cx, proj.cy);
        ctx.lineTo(pEdge.x, pEdge.y);
        ctx.stroke();
      }
    } else {
      // Altitude circles every 30°
      for (const alt of [0, 30, 60]) {
        ctx.beginPath();
        let prev = null;
        for (let az = 0; az <= 360; az += 5) {
          const p = proj.project(az, alt);
          if (p && prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 120) {
            ctx.lineTo(p.x, p.y);
          } else if (p) {
            ctx.moveTo(p.x, p.y);
          }
          prev = p;
        }
        ctx.stroke();
      }
      // Azimuth meridians every 45°
      for (let az = 0; az < 360; az += 45) {
        ctx.beginPath();
        let prev = null;
        for (let alt = 0; alt <= 90; alt += 5) {
          const p = proj.project(az, alt);
          if (p && prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 120) {
            ctx.lineTo(p.x, p.y);
          } else if (p) {
            ctx.moveTo(p.x, p.y);
          }
          prev = p;
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawConstellationLines(ctx, constellations, tf, proj, skyState, nightVision, isCompare = false) {
    const dimDay = skyState.isDaylightEffect ? 0.25 : 1.0;
    const dense = constellations.length > 140;
    const baseAlpha = isCompare ? (dense ? 0.36 : 0.48) : (dense ? 0.24 : 0.30);
    ctx.save();
    if (isCompare) {
      ctx.strokeStyle = nightVision
        ? `rgba(255, 130, 82, ${(baseAlpha * dimDay).toFixed(2)})`
        : `rgba(251, 191, 36, ${(baseAlpha * dimDay).toFixed(2)})`;
      ctx.setLineDash([5, 4]);
    } else {
      ctx.strokeStyle = nightVision
        ? `rgba(210, 48, 48, ${(0.34 * dimDay).toFixed(2)})`
        : `rgba(115, 168, 255, ${(baseAlpha * dimDay).toFixed(2)})`;
    }
    ctx.lineWidth = proj.mode === "live" ? (isCompare ? 1.25 : 1.15) : (isCompare ? 1.0 : 0.9);

    ctx.beginPath();
    for (const c of constellations) {
      for (const polyline of c.lines) {
        let prev = null;
        for (const [ra, dec] of polyline) {
          const hor = raDecToAltAzFast(ra, dec, tf);
          if (hor.alt < -4) {
            prev = null;
            continue;
          }
          const p = proj.project(hor.az, hor.alt);
          if (p && prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 350) {
            ctx.moveTo(prev.x, prev.y);
            ctx.lineTo(p.x, p.y);
          }
          prev = p;
        }
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  _drawStars(ctx, starData, tf, proj, skyState, options, nightVision, nowMs) {
    if (!starData || !starData.stars) return 0;
    const stars = starData.stars;
    const names = starData.names || {};

    // Upper-bound magnitude cutoff for early exit (stars are sorted brightest first!)
    const maxMagCutoff = skyState.zenithNelm + 0.35;
    if (maxMagCutoff < -2.0) return 0;

    // Precompute altitude-only limiting mag LUT (1° steps) for fast path when away from Moon
    const altLut = new Float32Array(91);
    const hasMoonAbove = skyState.useMoonSun && skyState.moon && skyState.moon.alt > -0.5;
    const baseStateNoLocalMoon = { ...skyState, useMoonSun: false };
    for (let a = 0; a <= 90; a++) {
      // Base zenith already includes zenith moonlight & twilight; compute alt extinction+dome delta
      if (!skyState.realisticMode) {
        altLut[a] = skyState.bortleParams.nelm;
      } else {
        altLut[a] = effectiveLimitingMag(a, 0, {
          ...baseStateNoLocalMoon,
          zenithNelm: skyState.zenithNelm,
        });
      }
    }

    const sizeBoost = proj.mode === "live" ? 1.25 : 1.0;
    let visibleCount = 0;
    const starLabels = [];

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const mag = s[3];
      if (mag > maxMagCutoff) break;

      const hor = raDecToAltAzFast(s[1], s[2], tf);
      if (hor.alt <= 0) continue;

      // Fast local limiting magnitude
      let limitMag = altLut[Math.min(90, Math.max(0, Math.round(hor.alt)))];
      if (hasMoonAbove) {
        // Only run full angular-separation Moon halo check if near Moon in altitude/azimuth
        const dAlt = Math.abs(hor.alt - skyState.moon.alt);
        if (dAlt < 55) {
          limitMag = effectiveLimitingMag(hor.alt, hor.az, skyState);
        }
      }

      const alpha = starRenderAlpha(mag, limitMag);
      if (alpha <= 0.02) continue;

      visibleCount++;

      const p = proj.project(hor.az, hor.alt);
      if (!p) continue;

      // Perceptual star radius scaled by magnitude relative to bright reference
      const normBright = clamp((6.8 - mag) / 8.2, 0.05, 1.2);
      const radius = (0.55 + Math.pow(normBright, 1.85) * 3.1) * sizeBoost;

      const [r, g, b] = this._getStarRgb(s[4], nightVision);

      // Gentle twinkle for bright stars
      let twinkle = 1.0;
      if (mag < 2.2) {
        twinkle = 0.92 + 0.08 * Math.sin(nowMs * 0.004 + s[0] * 1.7);
      }

      // Outer glow for bright stars (mag < 2.4)
      if (mag < 2.4) {
        const haloR = radius * (mag < 0.8 ? 4.2 : 2.8);
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, haloR);
        grad.addColorStop(0, `rgba(${r},${g},${b},${(alpha * 0.55 * twinkle).toFixed(2)})`);
        grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp star core
      ctx.fillStyle = `rgba(${r},${g},${b},${(alpha * twinkle).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.6, radius * 0.68), 0, Math.PI * 2);
      ctx.fill();

      // Bright star center pinpoint highlight
      if (mag < 1.6 && !nightVision) {
        ctx.fillStyle = `rgba(255,255,255,${(alpha * 0.88).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.7, radius * 0.36), 0, Math.PI * 2);
        ctx.fill();
      }

      // Register bright / named stars for tap hit-testing
      const hipKey = String(s[0]);
      const nameObj = names[hipKey];
      if (nameObj || mag <= 3.8) {
        this.pickables.push({
          id: `star-${s[0]}`,
          kind: "star",
          hip: s[0],
          nameZh: nameObj?.zh || "",
          nameEn: nameObj?.en || nameObj?.bayer || `HIP ${s[0]}`,
          bayer: nameObj?.bayer || "",
          constId: nameObj?.c || "",
          ra: s[1],
          dec: s[2],
          az: hor.az,
          alt: hor.alt,
          mag,
          bv: s[4],
          x: p.x,
          y: p.y,
          radius: Math.max(4, radius),
          priority: mag < 1.5 ? 2 : 1,
        });
      }

      // Queue labels for brightest named stars (compact single-lang on unzoomed narrow 2D disc; full bilingual when zoomed or in Live mode)
      const labelMagThreshold = proj.mode === "live" ? 2.15 : 1.55;
      const effStarLang = (proj.mode === "planisphere" && proj.radius < 170 && options.labelLang === "both") ? "zh" : options.labelLang;
      if (options.showLabels && nameObj && (nameObj.zh || nameObj.en) && mag <= labelMagThreshold && alpha > 0.45) {
        starLabels.push({
          x: p.x,
          y: p.y,
          radius: Math.max(4, radius),
          mag,
          text: this._formatLabel(nameObj.zh, nameObj.en, effStarLang),
          alpha,
        });
      }
    }

    // Queue bright star labels into unified priority 2D anti-overlap engine
    if (starLabels.length > 0) {
      for (const lbl of starLabels) {
        const col = nightVision
          ? `rgba(255, 115, 115, ${(lbl.alpha * 0.9).toFixed(2)})`
          : `rgba(226, 238, 255, ${(lbl.alpha * 0.92).toFixed(2)})`;
        this._queueLabel({
          x: lbl.x,
          y: lbl.y,
          radius: lbl.radius + 1,
          text: lbl.text,
          font: "500 11px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif",
          color: col,
          priority: 62 + clamp((2.5 - (lbl.mag ?? 1.5)) * 3.5, 0, 12),
          mode: "around",
        });
      }
    }

    return visibleCount;
  }

  /** Format DSO label cleanly without duplicating prefix IDs (fixes "NGC2264 NGC2264 疏散星團") */
  _formatDsoLabel(dso, labelLang) {
    const raw = (labelLang === "en" ? dso.nameEn : dso.nameZh) || dso.nameEn || dso.id;
    const idNorm = String(dso.id || "").replace(/\s+/g, "").toUpperCase();
    const rawNorm = String(raw).replace(/\s+/g, "").toUpperCase();
    if (idNorm && rawNorm.startsWith(idNorm)) return raw;
    return `${dso.id} ${raw}`.trim();
  }

  _queueLabel(entry) {
    if (!entry || !entry.text) return;
    if (!this._labelQueue) this._labelQueue = [];
    this._labelQueue.push(entry);
  }

  /** Draw all queued sky labels in strict priority order with 6-slot 2D bounding-box anti-overlap (0 overlaps) */
  _flushLabels(ctx, W, H, nightVision, proj) {
    const queue = this._labelQueue;
    if (!queue || !queue.length) return;
    queue.sort((a, b) => (b.priority || 0) - (a.priority || 0));

    const occupied = [];
    const pad = 1.5;
    const boxesOverlap = (a, b, margin = pad) =>
      !(a.x1 + margin <= b.x0 || b.x1 + margin <= a.x0 || a.y1 + margin <= b.y0 || b.y1 + margin <= a.y0);
    const measureW = (text) => {
      if (ctx.measureText) {
        const m = ctx.measureText(text);
        if (m && typeof m.width === "number" && m.width > 0) return m.width;
      }
      let w = 0;
      for (const ch of String(text)) {
        w += ch.charCodeAt(0) > 127 ? 9.5 : 5.4;
      }
      return w;
    };
    const insideBounds = (b) => {
      if (b.x0 < 2 || b.x1 > W - 2 || b.y0 < 2 || b.y1 > H - 2) return false;
      if (proj && proj.mode === "planisphere") {
        const cx = (b.x0 + b.x1) * 0.5;
        const cy = (b.y0 + b.y1) * 0.5;
        if (Math.hypot(cx - proj.cx, cy - proj.cy) > proj.radius + 8) return false;
      }
      return true;
    };

    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    const haloStroke = nightVision ? "rgba(14, 2, 2, 0.88)" : "rgba(5, 9, 22, 0.82)";

    let priConDrawn = 0;
    let cmpConDrawn = 0;

    for (const item of queue) {
      ctx.font = item.font || "500 11px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      const tw = measureW(item.text) + 3;
      const th = item.lineHeight || 11.5;
      const r = item.radius || 6;

      let slots;
      if (item.mode === "center") {
        const cyOff = item.yOff || 0;
        slots = [
          [-tw * 0.5, cyOff - th * 0.5],
          [-tw * 0.5, cyOff - th * 0.5 - 13],
          [-tw * 0.5, cyOff - th * 0.5 + 13],
          [-tw * 0.5 + 18, cyOff - th * 0.5],
          [-tw * 0.5 - 18, cyOff - th * 0.5],
          [-tw * 0.5, cyOff - th * 0.5 - 24],
          [-tw * 0.5, cyOff - th * 0.5 + 24],
        ];
      } else {
        slots = [
          [r + 4, -th * 0.5],
          [-r - 4 - tw, -th * 0.5],
          [-tw * 0.5, -r - th - 2],
          [-tw * 0.5, r + 3],
          [r + 3, -r - th],
          [-r - 3 - tw, r + 2],
        ];
      }

      let chosen = null;
      for (const [ox, oy] of slots) {
        const cand = { x0: item.x + ox, y0: item.y + oy, x1: item.x + ox + tw, y1: item.y + oy + th };
        if (!insideBounds(cand)) continue;
        if (occupied.some((o) => boxesOverlap(o, cand, pad))) continue;
        chosen = cand;
        break;
      }
      if (!chosen) continue;

      occupied.push(chosen);
      if (item.isPrimaryCon) priConDrawn++;
      if (item.isCompareCon) cmpConDrawn++;

      const tx = chosen.x0 + 2;
      const ty = (chosen.y0 + chosen.y1) * 0.5;
      if (ctx.strokeText) {
        ctx.lineWidth = item.haloWidth || 2.8;
        ctx.strokeStyle = haloStroke;
        ctx.strokeText(item.text, tx, ty);
      }
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, tx, ty);
    }

    ctx.restore();
    this.lastPrimaryLabelCount = priConDrawn;
    this.lastCompareLabelCount = cmpConDrawn;

    let overlaps = 0;
    for (let i = 0; i < occupied.length; i++) {
      for (let j = i + 1; j < occupied.length; j++) {
        if (boxesOverlap(occupied[i], occupied[j], 0)) overlaps++;
      }
    }
    this.lastLabelOverlapCount = overlaps;
  }

  _drawDsos(ctx, dsos, tf, proj, skyState, options, nightVision, view = null) {
    ctx.save();
    const zoom = view && typeof view.zoom === "number" ? view.zoom : 1.0;
    const unzoomedPlanisphere = proj.mode === "planisphere" && zoom < 1.45;
    for (const dso of dsos) {
      const hor = raDecToAltAzFast(dso.ra, dso.dec, tf);
      if (hor.alt < 2) continue;

      const vis = dsoVisibility(dso, hor.alt, hor.az, skyState);
      if (!vis.visible) continue;

      const p = proj.project(hor.az, hor.alt);
      if (!p) continue;

      const a = vis.alpha;
      const strokeColor = nightVision
        ? `rgba(255, 85, 85, ${(a * 0.82).toFixed(2)})`
        : dso.type === "GX"
          ? `rgba(244, 198, 130, ${(a * 0.85).toFixed(2)})`
          : dso.type === "NB"
            ? `rgba(196, 148, 255, ${(a * 0.85).toFixed(2)})`
            : `rgba(110, 231, 210, ${(a * 0.82).toFixed(2)})`;

      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = strokeColor;
      ctx.lineWidth = 1.1;

      const r = proj.mode === "live" ? 7 : 5.5;
      if (dso.type === "GX") {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(-0.45);
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.35, r * 0.62, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (dso.type === "GC") {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.moveTo(p.x - r, p.y);
        ctx.lineTo(p.x + r, p.y);
        ctx.moveTo(p.x, p.y - r);
        ctx.lineTo(p.x, p.y + r);
        ctx.stroke();
      } else if (dso.type === "NB") {
        ctx.beginPath();
        ctx.rect(p.x - r * 0.85, p.y - r * 0.85, r * 1.7, r * 1.7);
        ctx.stroke();
      } else {
        ctx.save();
        ctx.setLineDash([2.5, 2.5]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const cleanZh = this._formatDsoLabel(dso, "zh");
      const cleanEn = this._formatDsoLabel(dso, "en");
      if (options.showLabels) {
        const isIconic = /^(M\d+|Mel25|SMC|LMC)$/i.test(String(dso.id || "")) || (typeof dso.mag === "number" && dso.mag <= 5.5);
        if (!unzoomedPlanisphere || isIconic) {
          const lbl = options.labelLang === "en" ? cleanEn : cleanZh;
          this._queueLabel({
            x: p.x,
            y: p.y,
            radius: r + 1,
            text: lbl,
            font: "500 10px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif",
            color: strokeColor,
            priority: isIconic ? 32 : 22,
            mode: "around",
          });
        }
      }

      this.pickables.push({
        id: `dso-${dso.id}`,
        kind: "dso",
        dso,
        nameZh: cleanZh,
        nameEn: cleanEn,
        ra: dso.ra,
        dec: dso.dec,
        az: hor.az,
        alt: hor.alt,
        mag: dso.mag,
        x: p.x,
        y: p.y,
        radius: r + 3,
        priority: 3,
      });
    }
    ctx.restore();
  }

  _drawConstellationLabels(ctx, constellations, tf, proj, skyState, options, nightVision, isCompare = false) {
    const dimDay = skyState.isDaylightEffect ? 0.3 : 1.0;
    const dense = constellations.length > 140;
    const font = proj.mode === "live"
      ? (isCompare ? "600 11.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif" : "600 12px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif")
      : "500 10.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
    const color = isCompare
      ? (nightVision
        ? `rgba(255, 155, 105, ${(0.76 * dimDay).toFixed(2)})`
        : `rgba(253, 224, 71, ${(0.82 * dimDay).toFixed(2)})`)
      : (nightVision
        ? `rgba(235, 78, 78, ${(0.64 * dimDay).toFixed(2)})`
        : `rgba(130, 178, 255, ${(0.66 * dimDay).toFixed(2)})`);

    const ordered = dense
      ? [...constellations].sort((a, b) => (a.prio ?? a.rank ?? 2) - (b.prio ?? b.rank ?? 2))
      : constellations;

    const seen = new Set();
    const yOff = isCompare ? 13 : 0;

    for (const c of ordered) {
      const key = `${isCompare ? "cmp_" : "pri_"}${c.id}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const prio = c.prio ?? c.rank ?? 2;
      if (proj.mode === "planisphere" && prio > 2 && proj.radius < 280) continue;

      const hor = raDecToAltAzFast(c.ra, c.dec, tf);
      if (hor.alt < 8) continue;
      const p = proj.project(hor.az, hor.alt);
      if (!p) continue;

      const effConLang = (proj.mode === "planisphere" && proj.radius < 170 && options.labelLang === "both") ? "zh" : options.labelLang;
      const text = this._formatLabel(c.zh, c.en, effConLang);
      this._queueLabel({
        x: p.x,
        y: p.y,
        yOff,
        text,
        font,
        color,
        priority: isCompare ? (42 - prio * 2) : (48 - prio * 2),
        mode: "center",
        isPrimaryCon: !isCompare,
        isCompareCon: isCompare,
      });
    }
  }

  _drawPlanets(ctx, planets, proj, skyState, options, nightVision) {
    if (!planets) return;
    ctx.save();
    ctx.font = "600 11.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";

    for (const pl of planets) {
      if (pl.alt <= -0.5) continue;
      const limitMag = effectiveLimitingMag(pl.alt, pl.az, skyState);
      const alpha = starRenderAlpha(pl.mag, limitMag);
      if (alpha <= 0.05) continue;

      const p = proj.project(pl.az, pl.alt);
      if (!p) continue;

      const baseR = pl.id === "Venus" ? 5.2 : pl.id === "Jupiter" ? 4.8 : 4.0;
      const col = nightVision ? "#ff4d4d" : pl.color;

      // Soft planetary glow
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, baseR * 3.2);
      glow.addColorStop(0, nightVision ? "rgba(255,70,70,0.65)" : "rgba(255,240,200,0.55)");
      glow.addColorStop(1, "rgba(255,240,200,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, baseR * 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Saturn ring accent
      if (pl.id === "Saturn") {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(-0.35);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.ellipse(0, 0, baseR * 2.1, baseR * 0.65, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Planet disc
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, baseR, 0, Math.PI * 2);
      ctx.fill();

      if (options.showLabels) {
        this._queueLabel({
          x: p.x,
          y: p.y,
          radius: baseR + 2,
          text: this._formatLabel(pl.nameZh, pl.nameEn, options.labelLang),
          font: "600 11.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif",
          color: nightVision ? "#ff7777" : "#fde68a",
          priority: 95 - (pl.mag || 0) * 0.5,
          mode: "around",
        });
      }

      this.pickables.push({
        id: `planet-${pl.id}`,
        kind: "planet",
        planet: pl,
        nameZh: pl.nameZh,
        nameEn: pl.nameEn,
        ra: pl.ra,
        dec: pl.dec,
        az: pl.az,
        alt: pl.alt,
        mag: pl.mag,
        x: p.x,
        y: p.y,
        radius: baseR + 5,
        priority: 4,
      });
    }
    ctx.restore();
  }

  _drawMoon(ctx, moon, proj, skyState, options, nightVision) {
    if (!moon || moon.alt <= -1.0) return;
    const p = proj.project(moon.az, moon.alt);
    if (!p) return;

    const r = proj.mode === "live" ? 11 : 9;
    ctx.save();

    // Moonlight atmospheric halo
    const haloScale = 2.5 + moon.illumination * 4.0;
    const halo = ctx.createRadialGradient(p.x, p.y, r * 0.6, p.x, p.y, r * haloScale);
    if (nightVision) {
      halo.addColorStop(0, `rgba(255, 65, 65, ${(0.28 * moon.illumination + 0.08).toFixed(2)})`);
      halo.addColorStop(1, "rgba(255, 65, 65, 0)");
    } else {
      halo.addColorStop(0, `rgba(220, 232, 255, ${(0.32 * moon.illumination + 0.08).toFixed(2)})`);
      halo.addColorStop(1, "rgba(180, 205, 255, 0)");
    }
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * haloScale, 0, Math.PI * 2);
    ctx.fill();

    // Dark side of Moon disc
    ctx.fillStyle = nightVision ? "#380909" : "#1c2436";
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();

    // Illuminated phase shape using cycle (0=New, 0.25=First Quarter right lit, 0.5=Full, 0.75=Last Quarter left lit)
    const litColor = nightVision ? "#ff6b6b" : "#f8f4e3";
    const c = ((moon.cycle % 1) + 1) % 1;
    const waxing = c <= 0.5;
    const k = Math.cos(c * 2 * Math.PI); // +1 at New, 0 at Quarter, -1 at Full

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();

    // Draw lit hemisphere
    ctx.fillStyle = litColor;
    ctx.beginPath();
    if (waxing) {
      ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
    } else {
      ctx.arc(0, 0, r, Math.PI / 2, -Math.PI / 2, false);
    }
    ctx.closePath();
    ctx.fill();

    // Terminator ellipse adds or carves away half-disc
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.abs(k) * r, r, 0, 0, Math.PI * 2);
    // Crescent (k > 0): carve with dark color; Gibbous (k < 0): fill with lit color
    ctx.fillStyle = k > 0 ? (nightVision ? "#380909" : "#1c2436") : litColor;
    ctx.fill();
    ctx.restore();

    // Rim stroke
    ctx.strokeStyle = nightVision ? "rgba(255,90,90,0.5)" : "rgba(255,255,255,0.35)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();

    if (options.showLabels) {
      const pct = Math.round(moon.illumination * 100);
      const label = options.labelLang === "en" ? `Moon (${pct}%)` : `月球 (${moon.phaseZh} ${pct}%)`;
      this._queueLabel({
        x: p.x,
        y: p.y,
        radius: r + 2,
        text: label,
        font: "600 11.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif",
        color: nightVision ? "#ff8888" : "#f8fafc",
        priority: 102,
        mode: "around",
      });
    }

    this.pickables.push({
      id: "moon",
      kind: "moon",
      moon,
      nameZh: `月球 · ${moon.phaseZh}`,
      nameEn: `Moon · ${moon.phaseEn}`,
      ra: moon.ra,
      dec: moon.dec,
      az: moon.az,
      alt: moon.alt,
      mag: moon.mag,
      x: p.x,
      y: p.y,
      radius: r + 6,
      priority: 5,
    });

    ctx.restore();
  }

  _drawSun(ctx, sun, proj, options, nightVision) {
    if (!sun || sun.alt <= -1.5) return;
    const p = proj.project(sun.az, sun.alt);
    if (!p) return;

    const r = proj.mode === "live" ? 13 : 10;
    ctx.save();

    const corona = ctx.createRadialGradient(p.x, p.y, r * 0.4, p.x, p.y, r * 4.5);
    if (nightVision) {
      corona.addColorStop(0, "rgba(255, 90, 90, 0.9)");
      corona.addColorStop(0.4, "rgba(255, 50, 50, 0.35)");
      corona.addColorStop(1, "rgba(255, 50, 50, 0)");
    } else {
      corona.addColorStop(0, "rgba(255, 250, 210, 0.95)");
      corona.addColorStop(0.35, "rgba(255, 200, 90, 0.45)");
      corona.addColorStop(1, "rgba(255, 170, 50, 0)");
    }
    ctx.fillStyle = corona;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = nightVision ? "#ff7777" : "#fffbe6";
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 0.78, 0, Math.PI * 2);
    ctx.fill();

    if (options.showLabels) {
      this._queueLabel({
        x: p.x,
        y: p.y,
        radius: r + 2,
        text: this._formatLabel(sun.nameZh, sun.nameEn, options.labelLang),
        font: "600 11.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif",
        color: nightVision ? "#ff9999" : "#fef08a",
        priority: 105,
        mode: "around",
      });
    }

    this.pickables.push({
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
      x: p.x,
      y: p.y,
      radius: r + 6,
      priority: 5,
    });

    ctx.restore();
  }

  _drawReticle(ctx, x, y, r, nightVision, nowMs) {
    const pulse = 1 + 0.08 * Math.sin(nowMs * 0.006);
    const rr = r * pulse;
    ctx.save();
    ctx.strokeStyle = nightVision ? "#ff4444" : "#38bdf8";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, rr, 0, Math.PI * 2);
    ctx.stroke();

    const tick = 5;
    ctx.beginPath();
    ctx.moveTo(x - rr - tick, y); ctx.lineTo(x - rr + 2, y);
    ctx.moveTo(x + rr - 2, y); ctx.lineTo(x + rr + tick, y);
    ctx.moveTo(x, y - rr - tick); ctx.lineTo(x, y - rr + 2);
    ctx.moveTo(x, y + rr - 2); ctx.lineTo(x, y + rr + tick);
    ctx.stroke();
    ctx.restore();
  }

  _drawPlanisphereFrame(ctx, proj, view, options, nightVision) {
    ctx.save();
    // Horizon ring
    ctx.strokeStyle = nightVision ? "rgba(220, 48, 48, 0.55)" : "rgba(148, 185, 255, 0.42)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(proj.cx, proj.cy, proj.radius, 0, Math.PI * 2);
    ctx.stroke();

    // Zenith tiny cross
    ctx.strokeStyle = nightVision ? "rgba(220, 48, 48, 0.35)" : "rgba(180, 210, 255, 0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(proj.cx - 4, proj.cy); ctx.lineTo(proj.cx + 4, proj.cy);
    ctx.moveTo(proj.cx, proj.cy - 4); ctx.lineTo(proj.cx, proj.cy + 4);
    ctx.stroke();

    // Cardinal direction labels outside horizon ring
    const rotRad = view.rotationDeg * DEG2RAD;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const c of CARDINALS) {
      const theta = c.az * DEG2RAD - rotRad;
      const offset = c.major ? 16 : 14;
      const lx = proj.cx - (proj.radius + offset) * Math.sin(theta);
      const ly = proj.cy - (proj.radius + offset) * Math.cos(theta);

      ctx.font = c.major
        ? "700 13px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif"
        : "500 10px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";

      if (c.az === 0) {
        ctx.fillStyle = nightVision ? "#ff4444" : "#f87171";
      } else {
        ctx.fillStyle = nightVision
          ? (c.major ? "#e05555" : "rgba(220, 70, 70, 0.65)")
          : (c.major ? "#e2e8f0" : "rgba(148, 163, 184, 0.72)");
      }
      const txt = options.labelLang === "en" ? c.en : c.major ? `${c.zh} ${c.en}` : c.zh;
      ctx.fillText(txt, lx, ly);
    }
    ctx.restore();
  }

  _drawLiveHorizon(ctx, proj, options, nightVision, arCameraActive = false) {
    ctx.save();
    // Draw glowing horizon curve
    const pts = [];
    for (let az = 0; az <= 360; az += 3) {
      const p = proj.project(az, 0);
      if (p) pts.push({ az, x: p.x, y: p.y });
    }

    if (pts.length >= 2) {
      ctx.strokeStyle = nightVision
        ? "rgba(255, 65, 65, 0.72)"
        : arCameraActive
          ? "rgba(56, 189, 248, 0.85)"
          : "rgba(96, 165, 250, 0.6)";
      ctx.lineWidth = arCameraActive ? 2.0 : 1.6;
      if (arCameraActive) ctx.setLineDash([8, 6]);
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0 || Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) > 150) {
          ctx.moveTo(pts[i].x, pts[i].y);
        } else {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Subtle center alignment guide in AR camera mode
    if (arCameraActive) {
      ctx.strokeStyle = nightVision ? "rgba(255, 75, 75, 0.35)" : "rgba(255, 255, 255, 0.28)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(proj.cx - 8, proj.cy); ctx.lineTo(proj.cx - 3, proj.cy);
      ctx.moveTo(proj.cx + 3, proj.cy); ctx.lineTo(proj.cx + 8, proj.cy);
      ctx.moveTo(proj.cx, proj.cy - 8); ctx.lineTo(proj.cx, proj.cy - 3);
      ctx.moveTo(proj.cx, proj.cy + 3); ctx.lineTo(proj.cx, proj.cy + 8);
      ctx.stroke();
    }

    // Cardinal direction markers along horizon
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const c of CARDINALS) {
      const p = proj.project(c.az, 0);
      if (!p) continue;
      ctx.font = c.major
        ? "700 13px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif"
        : "500 11px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      ctx.fillStyle = c.az === 0
        ? (nightVision ? "#ff4444" : "#f87171")
        : (nightVision ? "#eb6666" : "#e2e8f0");
      const txt = options.labelLang === "en" ? c.en : `${c.zh} ${c.en}`;
      ctx.fillText(txt, p.x, p.y + 15);
    }

    // Zenith marker if in view
    const pz = proj.project(0, 90);
    if (pz) {
      ctx.strokeStyle = nightVision ? "rgba(255, 80, 80, 0.5)" : "rgba(148, 197, 255, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(pz.x, pz.y, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = "500 10px -apple-system, sans-serif";
      ctx.fillStyle = nightVision ? "rgba(255, 95, 95, 0.7)" : "rgba(186, 215, 255, 0.7)";
      ctx.fillText(options.labelLang === "en" ? "Zenith" : "天頂", pz.x, pz.y - 12);
    }

    ctx.restore();
  }

  _drawProbeCrosshair(ctx, x, y, nightVision, isDragging, nowMs) {
    const pulse = isDragging ? 1.12 : 1 + 0.06 * Math.sin(nowMs * 0.007);
    const r = 14 * pulse;
    const stroke = nightVision ? "#ff4d4d" : "#fbbf24";
    const glow = nightVision ? "rgba(255, 70, 70, 0.35)" : "rgba(251, 191, 36, 0.32)";

    ctx.save();
    // Outer soft halo
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.45, 0, Math.PI * 2);
    ctx.fill();

    // Precision ring + crosshair ticks
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();

    const tick = 7;
    ctx.beginPath();
    ctx.moveTo(x - r - tick, y); ctx.lineTo(x - 4, y);
    ctx.moveTo(x + 4, y); ctx.lineTo(x + r + tick, y);
    ctx.moveTo(x, y - r - tick); ctx.lineTo(x, y - 4);
    ctx.moveTo(x, y + 4); ctx.lineTo(x, y + r + tick);
    ctx.stroke();

    // Center pinpoint dot
    ctx.fillStyle = stroke;
    ctx.beginPath();
    ctx.arc(x, y, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Unproject CSS pixel coordinates to horizontal (az, alt) using the active frame projector */
  unprojectScreen(cssX, cssY) {
    if (!this.lastProjector || typeof this.lastProjector.unproject !== "function") return null;
    return this.lastProjector.unproject(cssX, cssY);
  }

  /** Project horizontal (az, alt) to CSS pixel coordinates using the active frame projector */
  projectHorizontal(azDeg, altDeg) {
    if (!this.lastProjector || typeof this.lastProjector.project !== "function") return null;
    return this.lastProjector.project(azDeg, altDeg);
  }

  /** Query overlapping 15x15 deg RA/Dec spatial cells from stars_deep.json */
  _queryDeepStarCells(deepCatalog, raCenterDeg, decCenterDeg, searchRadiusDeg) {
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

  /**
   * Render binocular-enhanced faint stars & Messier/DSOs inside the binocular FOV
   * and compile the live in-FOV targets report.
   */
  _renderBinocularLayer({
    ctx,
    W,
    H,
    catalogs,
    tf,
    lat,
    lst,
    proj,
    skyState,
    sun,
    moon,
    planets,
    binocular,
    binocAz,
    binocAlt,
    eyepieceMode,
    options,
    nightVision,
  }) {
    const halfFov = binocular.tfovDeg * 0.5;
    const centerPt = proj.project(binocAz, binocAlt);

    let lensR = 0;
    if (eyepieceMode) {
      lensR = Math.min(W, H) * 0.435;
    } else if (centerPt) {
      const edgeAlt = binocAlt + halfFov <= 89 ? binocAlt + halfFov : binocAlt - halfFov;
      const edgePt = proj.project(binocAz, edgeAlt);
      lensR = edgePt ? Math.hypot(edgePt.x - centerPt.x, edgePt.y - centerPt.y) : 20;
      this.lastBinocLens = {
        x: centerPt.x,
        y: centerPt.y,
        trueR: lensR,
        drawR: Math.max(15, lensR),
      };
    }

    const nakedNelmCenter = effectiveLimitingMag(Math.max(binocAlt, 0.5), binocAz, skyState);
    const binocLimitCenter = binocularLimitingMag(nakedNelmCenter, binocular, skyState);

    const report = {
      az: binocAz,
      alt: binocAlt,
      tfovDeg: binocular.tfovDeg,
      nakedNelm: nakedNelmCenter,
      binocLimitMag: binocLimitCenter,
      starCount: 0,
      nakedStarCount: 0,
      extraStarCount: 0,
      dsoCount: 0,
      planets: [],
      dsos: [],
      stars: [],
    };

    // 1. Solar system objects inside binocular FOV
    if (moon && moon.alt > -0.5 && angularSeparationDeg(moon.az, moon.alt, binocAz, binocAlt) <= halfFov) {
      report.planets.push({
        id: "moon",
        kind: "moon",
        moon,
        nameZh: `月球（${moon.phaseZh}）`,
        nameEn: "Moon",
        mag: moon.mag,
        az: moon.az,
        alt: moon.alt,
        ra: moon.ra,
        dec: moon.dec,
      });
    }
    if (planets) {
      for (const pl of planets) {
        if (pl.alt <= 0) continue;
        if (angularSeparationDeg(pl.az, pl.alt, binocAz, binocAlt) <= halfFov) {
          if (pl.mag <= binocLimitCenter + 0.3) {
            report.planets.push({
              id: `planet-${pl.id}`,
              kind: "planet",
              planet: pl,
              nameZh: pl.nameZh,
              nameEn: pl.nameEn,
              mag: pl.mag,
              az: pl.az,
              alt: pl.alt,
              ra: pl.ra,
              dec: pl.dec,
            });
          }
        }
      }
    }

    const canDrawInsideLens = eyepieceMode || (centerPt && lensR >= 18);
    if (canDrawInsideLens) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(eyepieceMode ? W * 0.5 : centerPt.x, eyepieceMode ? H * 0.5 : centerPt.y, lensR, 0, Math.PI * 2);
      ctx.clip();

      // Subtle darker optical contrast interior in FOV comparison lens mode
      if (!eyepieceMode) {
        ctx.fillStyle = nightVision ? "rgba(18, 2, 2, 0.36)" : "rgba(4, 9, 22, 0.42)";
        ctx.fillRect(centerPt.x - lensR, centerPt.y - lensR, lensR * 2, lensR * 2);
      }
    }

    // 2. Main catalog stars (<= 6.85 mag) inside binocular FOV
    const starData = catalogs.stars;
    if (starData && starData.stars) {
      const stars = starData.stars;
      const names = starData.names || {};
      const maxMag = binocLimitCenter + 0.35;

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        const mag = s[3];
        if (mag > maxMag) break;

        const hor = raDecToAltAzFast(s[1], s[2], tf);
        if (hor.alt <= 0) continue;
        // Quick altitude filter before spherical separation
        if (Math.abs(hor.alt - binocAlt) > halfFov + 0.5) continue;
        const sep = angularSeparationDeg(hor.az, hor.alt, binocAz, binocAlt);
        if (sep > halfFov) continue;

        const localNelm = effectiveLimitingMag(hor.alt, hor.az, skyState);
        const localBinocLim = binocularLimitingMag(localNelm, binocular, skyState);
        const bAlpha = starRenderAlpha(mag, localBinocLim);
        if (bAlpha <= 0.02) continue;

        const nAlpha = starRenderAlpha(mag, localNelm);
        report.starCount++;
        if (nAlpha > 0.02) report.nakedStarCount++;
        else report.extraStarCount++;

        const hipKey = String(s[0]);
        const nameObj = names[hipKey];
        if (report.stars.length < 40 && (nameObj || mag <= 6.2)) {
          report.stars.push({
            id: `star-${s[0]}`,
            kind: "star",
            hip: s[0],
            nameZh: nameObj?.zh || "",
            nameEn: nameObj?.en || nameObj?.bayer || `HIP ${s[0]}`,
            bayer: nameObj?.bayer || "",
            constId: nameObj?.c || "",
            ra: s[1],
            dec: s[2],
            az: hor.az,
            alt: hor.alt,
            mag,
            bv: s[4],
            sepDeg: Math.round(sep * 10) / 10,
            nakedVisible: nAlpha > 0.02,
          });
        }

        // Draw newly revealed stars (fainter than naked eye) inside the binocular lens
        if (canDrawInsideLens && nAlpha < 0.75) {
          const p = proj.project(hor.az, hor.alt);
          if (!p) continue;
          const [r, g, b] = this._getStarRgb(s[4], nightVision);
          const normB = clamp((localBinocLim + 0.5 - mag) / 7.5, 0.08, 1.0);
          const rad = (eyepieceMode ? 0.75 : 0.6) + Math.pow(normB, 1.55) * (eyepieceMode ? 2.5 : 1.7);
          ctx.fillStyle = `rgba(${r},${g},${b},${(bAlpha * 0.92).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
          ctx.fill();

          if (eyepieceMode && (nameObj || mag <= 5.5)) {
            this.pickables.push({
              id: `star-${s[0]}`,
              kind: "star",
              hip: s[0],
              nameZh: nameObj?.zh || "",
              nameEn: nameObj?.en || nameObj?.bayer || `HIP ${s[0]}`,
              bayer: nameObj?.bayer || "",
              constId: nameObj?.c || "",
              ra: s[1],
              dec: s[2],
              az: hor.az,
              alt: hor.alt,
              mag,
              bv: s[4],
              x: p.x,
              y: p.y,
              radius: Math.max(4, rad),
              priority: nameObj ? 2 : 1,
            });
          }
        }
      }
    }

    // 3. Lazy-loaded spatial deep stars (6.85 < mag <= 8.5)
    if (catalogs.starsDeep && binocLimitCenter > 6.6) {
      const eqCenter = altAzToRaDec(binocAz, Math.max(binocAlt, 0.5), lat, lst);
      const cellKeys = this._queryDeepStarCells(catalogs.starsDeep, eqCenter.ra, eqCenter.dec, halfFov + 1.2);
      const cells = catalogs.starsDeep.cells;

      for (let ci = 0; ci < cellKeys.length; ci++) {
        const arr = cells[cellKeys[ci]];
        for (let j = 0; j < arr.length; j += 4) {
          const mag = arr[j + 2];
          if (mag > binocLimitCenter + 0.3) continue;

          const hor = raDecToAltAzFast(arr[j], arr[j + 1], tf);
          if (hor.alt <= 0) continue;
          if (Math.abs(hor.alt - binocAlt) > halfFov + 0.4) continue;
          const sep = angularSeparationDeg(hor.az, hor.alt, binocAz, binocAlt);
          if (sep > halfFov) continue;

          const localNelm = effectiveLimitingMag(hor.alt, hor.az, skyState);
          const localBinocLim = binocularLimitingMag(localNelm, binocular, skyState);
          const bAlpha = starRenderAlpha(mag, localBinocLim);
          if (bAlpha <= 0.03) continue;

          report.starCount++;
          report.extraStarCount++;

          if (canDrawInsideLens) {
            const p = proj.project(hor.az, hor.alt);
            if (!p) continue;
            const [r, g, b] = this._getStarRgb(arr[j + 3], nightVision);
            const normB = clamp((localBinocLim + 0.3 - mag) / 4.2, 0.06, 0.85);
            const rad = (eyepieceMode ? 0.65 : 0.52) + normB * (eyepieceMode ? 1.45 : 0.95);
            ctx.fillStyle = `rgba(${r},${g},${b},${(bAlpha * 0.86).toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // 4. Binocular-visible Messier & Deep Sky Objects inside FOV
    if (catalogs.dsos) {
      ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      for (const dso of catalogs.dsos) {
        const hor = raDecToAltAzFast(dso.ra, dso.dec, tf);
        if (hor.alt < 2) continue;
        if (Math.abs(hor.alt - binocAlt) > halfFov + 1.0) continue;
        const sep = angularSeparationDeg(hor.az, hor.alt, binocAz, binocAlt);
        if (sep > halfFov) continue;

        const bVis = binocularDsoVisibility(dso, hor.alt, hor.az, binocular, skyState);
        if (!bVis.visible) continue;

        report.dsoCount++;
        report.dsos.push({
          id: `dso-${dso.id}`,
          kind: "dso",
          dso,
          nameZh: `${dso.id} ${dso.nameZh}`,
          nameEn: `${dso.id} ${dso.nameEn}`,
          mag: dso.mag,
          az: hor.az,
          alt: hor.alt,
          ra: dso.ra,
          dec: dso.dec,
          sepDeg: Math.round(sep * 10) / 10,
        });

        if (canDrawInsideLens) {
          const p = proj.project(hor.az, hor.alt);
          if (!p) continue;
          const a = bVis.alpha;
          const stroke = nightVision
            ? `rgba(255, 85, 85, ${(a * 0.9).toFixed(2)})`
            : dso.type === "GX"
              ? `rgba(251, 207, 130, ${(a * 0.92).toFixed(2)})`
              : dso.type === "NB" || dso.type === "PN"
                ? `rgba(196, 148, 255, ${(a * 0.92).toFixed(2)})`
                : `rgba(94, 234, 212, ${(a * 0.92).toFixed(2)})`;
          const dr = eyepieceMode ? Math.max(8, Math.min(26, (dso.sizeArcmin / 60) * (lensR / halfFov))) : 6.5;

          ctx.strokeStyle = stroke;
          ctx.fillStyle = stroke;
          ctx.lineWidth = 1.25;
          if (dso.type === "GX") {
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(-0.4);
            ctx.beginPath();
            ctx.ellipse(0, 0, dr * 1.35, dr * 0.62, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          } else if (dso.type === "GC") {
            ctx.beginPath();
            ctx.arc(p.x, p.y, dr, 0, Math.PI * 2);
            ctx.moveTo(p.x - dr, p.y); ctx.lineTo(p.x + dr, p.y);
            ctx.moveTo(p.x, p.y - dr); ctx.lineTo(p.x, p.y + dr);
            ctx.stroke();
          } else if (dso.type === "NB" || dso.type === "PN") {
            ctx.beginPath();
            ctx.rect(p.x - dr * 0.85, p.y - dr * 0.85, dr * 1.7, dr * 1.7);
            ctx.stroke();
          } else {
            ctx.save();
            ctx.setLineDash([2.5, 2.5]);
            ctx.beginPath();
            ctx.arc(p.x, p.y, dr, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          if (options.showLabels) {
            const lbl = options.labelLang === "en" ? `${dso.id} ${dso.nameEn}` : `${dso.id} ${dso.nameZh}`;
            ctx.fillText(lbl, p.x + dr + 5, p.y + 3);
          }

          this.pickables.push({
            id: `dso-${dso.id}`,
            kind: "dso",
            dso,
            nameZh: `${dso.id} ${dso.nameZh}`,
            nameEn: `${dso.id} ${dso.nameEn}`,
            ra: dso.ra,
            dec: dso.dec,
            az: hor.az,
            alt: hor.alt,
            mag: dso.mag,
            x: p.x,
            y: p.y,
            radius: dr + 4,
            priority: 4,
          });
        }
      }
    }

    if (canDrawInsideLens) {
      ctx.restore();
    }

    this.lastBinocReport = report;
  }

  /** Draw circular optical bezel for FOV Comparison Lens mode */
  _drawBinocRingChrome(ctx, lens, binocular, nightVision, isPlanisphere) {
    ctx.save();
    const accent = nightVision ? "#ff4d4d" : "#38bdf8";
    const glow = nightVision ? "rgba(255, 65, 65, 0.25)" : "rgba(56, 189, 248, 0.22)";

    // Outer subtle optical rim glow
    ctx.strokeStyle = glow;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(lens.x, lens.y, lens.drawR, 0, Math.PI * 2);
    ctx.stroke();

    // Main sharp FOV circle
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(lens.x, lens.y, lens.drawR, 0, Math.PI * 2);
    ctx.stroke();

    // Small center reticle dots
    ctx.strokeStyle = nightVision ? "rgba(255, 85, 85, 0.55)" : "rgba(186, 230, 253, 0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(lens.x - 6, lens.y); ctx.lineTo(lens.x - 2, lens.y);
    ctx.moveTo(lens.x + 2, lens.y); ctx.lineTo(lens.x + 6, lens.y);
    ctx.moveTo(lens.x, lens.y - 6); ctx.lineTo(lens.x, lens.y - 2);
    ctx.moveTo(lens.x, lens.y + 2); ctx.lineTo(lens.x, lens.y + 6);
    ctx.stroke();

    // Tag pill below ring
    const tag = `${binocular.mag}×${binocular.apertureMm} · ${binocular.tfovDeg.toFixed(1)}°${isPlanisphere ? "（可拖動）" : ""}`;
    ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = accent;
    ctx.fillText(tag, lens.x, lens.y + lens.drawR + 7);
    ctx.restore();
  }

  /** Draw realistic full-screen black circular eyepiece mask & degree ticks */
  _drawEyepieceVignette(ctx, W, H, binocular, nightVision) {
    const cx = W * 0.5;
    const cy = H * 0.5;
    const r = Math.min(W, H) * 0.435;

    ctx.save();
    // Black optical baffle mask outside the circular eyepiece aperture
    ctx.fillStyle = nightVision ? "#060000" : "#02040a";
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.arc(cx, cy, r, 0, Math.PI * 2, true);
    ctx.fill("evenodd");

    // Soft inner optical vignette gradient
    const vig = ctx.createRadialGradient(cx, cy, r * 0.84, cx, cy, r);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, nightVision ? "rgba(25,2,2,0.75)" : "rgba(2,4,10,0.72)");
    ctx.fillStyle = vig;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Crisp metallic-feel eyepiece field stop ring
    ctx.strokeStyle = nightVision ? "rgba(239, 68, 68, 0.65)" : "rgba(56, 189, 248, 0.58)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle 4-cardinal eyepiece ticks
    ctx.strokeStyle = nightVision ? "rgba(239, 68, 68, 0.4)" : "rgba(148, 197, 255, 0.35)";
    ctx.lineWidth = 1.2;
    for (let a = 0; a < 360; a += 90) {
      const rad = a * DEG2RAD;
      ctx.beginPath();
      ctx.moveTo(cx + (r - 8) * Math.cos(rad), cy + (r - 8) * Math.sin(rad));
      ctx.lineTo(cx + (r + 4) * Math.cos(rad), cy + (r + 4) * Math.sin(rad));
      ctx.stroke();
    }

    // Top-of-ring eyepiece spec caption
    ctx.font = "600 11.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = nightVision ? "#ff6b6b" : "#93c5fd";
    ctx.fillText(
      `目鏡視角 ${binocular.mag}×${binocular.apertureMm} · 真實視場 ${binocular.tfovDeg.toFixed(1)}°`,
      cx,
      cy - r - 10
    );
    ctx.restore();
  }

  /** Draw nearby ground peaks, towers & lighthouses along AR/Live horizon */
  _drawArLandmarks(ctx, landmarks, proj, nightVision) {
    ctx.save();
    ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";

    const placed = [];
    for (const lm of landmarks) {
      const p = proj.project(lm.az, lm.alt);
      if (!p || p.x < 35 || p.x > this.width - 35 || p.y < 80 || p.y > this.height - 90) continue;

      if (placed.some((q) => Math.abs(q.x - p.x) < 78 && Math.abs(q.y - p.y) < 28)) continue;
      placed.push(p);

      const icon = lm.kind === "peak" ? "⛰" : lm.kind === "lighthouse" ? "💡" : "🗼";
      const distTxt = lm.distKm >= 10 ? `${Math.round(lm.distKm)}km` : `${lm.distKm.toFixed(1)}km`;
      const label = `${icon} ${lm.nameZh} ${distTxt}`;

      const pinColor = nightVision ? "rgba(255, 85, 85, 0.85)" : "rgba(52, 211, 153, 0.9)";
      ctx.strokeStyle = pinColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x, p.y - 16);
      ctx.stroke();

      ctx.fillStyle = pinColor;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();

      const tw = ctx.measureText(label).width + 12;
      const bx = p.x - tw * 0.5;
      const by = p.y - 34;
      ctx.fillStyle = nightVision ? "rgba(24, 3, 3, 0.78)" : "rgba(7, 16, 30, 0.76)";
      ctx.strokeStyle = nightVision ? "rgba(239, 68, 68, 0.45)" : "rgba(52, 211, 153, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(bx, by, tw, 18, 9);
      } else {
        ctx.rect(bx, by, tw, 18);
      }
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = nightVision ? "#ff8888" : "#d1fae5";
      ctx.fillText(label, p.x, by + 14);
    }
    ctx.restore();
  }

  /** Draw high-contrast guided alignment crosshair at screen center during AR reference lock */
  _drawRefLockReticle(ctx, proj, target, nightVision, nowMs) {
    const cx = proj.cx;
    const cy = proj.cy;
    const pulse = 1 + 0.06 * Math.sin(nowMs * 0.008);
    const r = 28 * pulse;
    const color = nightVision ? "#ff4444" : "#34d399";

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - r - 12, cy); ctx.lineTo(cx - 7, cy);
    ctx.moveTo(cx + 7, cy); ctx.lineTo(cx + r + 12, cy);
    ctx.moveTo(cx, cy - r - 12); ctx.lineTo(cx, cy - 7);
    ctx.moveTo(cx, cy + 7); ctx.lineTo(cx, cy + r + 12);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = "700 12px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(`請將十字對準「${target.nameZh}」`, cx, cy + r + 16);
    ctx.restore();
  }

  /** Draw pulsing lock beacon on 2D Planisphere */
  _drawPlanisphereLockedTarget(ctx, proj, view, target, nightVision, nowMs) {
    const pulse = 1 + 0.1 * Math.sin(nowMs * 0.007);
    const color = nightVision ? "#ff4444" : "#34d399";
    ctx.save();

    if (target.alt >= 0) {
      const p = proj.project(target.az, target.alt);
      if (p) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 13 * pulse, 0, Math.PI * 2);
        ctx.stroke();

        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 20 * pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = "700 11px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
        ctx.fillStyle = color;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(`🎯 ${target.nameZh || target.nameEn}`, p.x, p.y - 22);
      }
    } else {
      // Below horizon: show azimuth beacon outside horizon circle
      const theta = target.az * DEG2RAD - view.rotationDeg * DEG2RAD;
      const ex = proj.cx - (proj.radius + 26) * Math.sin(theta);
      const ey = proj.cy - (proj.radius + 26) * Math.cos(theta);
      ctx.fillStyle = nightVision ? "#ff6666" : "#fbbf24";
      ctx.beginPath();
      ctx.arc(ex, ey, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "600 10px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(`${target.nameZh || target.nameEn} (地平線下)`, ex, ey + 6);
    }
    ctx.restore();
  }

  /**
   * Draw Live / AR directional arrow guidance ring toward lockedTarget.
   * Turns emerald-green with "已對準目標" when within 3.2° of screen center!
   */
  _drawLiveLockedGuidance(ctx, proj, activeView, target, nightVision, nowMs) {
    const cam = proj.cam;
    if (!cam) return;

    const v = azAltToVec(target.az, target.alt);
    const dotF = v[0] * cam.fwd[0] + v[1] * cam.fwd[1] + v[2] * cam.fwd[2];
    const dotR = v[0] * cam.right[0] + v[1] * cam.right[1] + v[2] * cam.right[2];
    const dotU = v[0] * cam.up[0] + v[1] * cam.up[1] + v[2] * cam.up[2];
    const sepDeg = Math.acos(clamp(dotF, -1, 1)) * RAD2DEG;
    const isAligned = sepDeg <= 3.2;

    const pulse = 1 + 0.08 * Math.sin(nowMs * 0.008);
    const alignedCol = nightVision ? "#ff5555" : "#4ade80";
    const guideCol = nightVision ? "#ff4444" : "#38bdf8";
    const col = isAligned ? alignedCol : guideCol;

    ctx.save();

    // 1. If target projects on screen, draw lock beacon ring directly around target
    const tp = proj.project(target.az, target.alt);
    if (tp && tp.x >= -20 && tp.x <= this.width + 20 && tp.y >= -20 && tp.y <= this.height + 20) {
      const r = (isAligned ? 18 : 14) * pulse;
      ctx.strokeStyle = col;
      ctx.lineWidth = isAligned ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, r, 0, Math.PI * 2);
      ctx.stroke();

      // Corner reticle ticks
      ctx.beginPath();
      ctx.moveTo(tp.x - r - 6, tp.y); ctx.lineTo(tp.x - r + 2, tp.y);
      ctx.moveTo(tp.x + r - 2, tp.y); ctx.lineTo(tp.x + r + 6, tp.y);
      ctx.moveTo(tp.x, tp.y - r - 6); ctx.lineTo(tp.x, tp.y - r + 2);
      ctx.moveTo(tp.x, tp.y + r - 2); ctx.lineTo(tp.x, tp.y + r + 6);
      ctx.stroke();

      ctx.font = "700 11.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      ctx.fillStyle = col;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      const lbl = isAligned
        ? `✓ 已對準 ${target.nameZh || target.nameEn}`
        : `🎯 ${target.nameZh || target.nameEn}`;
      ctx.fillText(lbl, tp.x, tp.y - r - 8);
    }

    // 2. If off-center (> 3.2°), draw center directional compass chevron pointing toward target
    if (!isAligned) {
      const cx = proj.cx;
      const cy = proj.cy;
      const ringR = 58;
      const dirAngle = Math.atan2(-dotU, dotR);

      // Subtle dashed guidance ring
      ctx.strokeStyle = nightVision ? "rgba(255, 68, 68, 0.35)" : "rgba(56, 189, 248, 0.34)";
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Bold directional arrowhead on the ring pointing toward target
      const ax = cx + Math.cos(dirAngle) * ringR;
      const ay = cy + Math.sin(dirAngle) * ringR;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(dirAngle);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-7, -8);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-7, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Human-readable turn & tilt instruction pill
      let dAz = ((target.az - activeView.liveAz + 540) % 360) - 180;
      const dAlt = target.alt - activeView.liveAlt;
      const parts = [];
      if (Math.abs(dAz) >= 2) {
        parts.push(dAz > 0 ? `向右轉 ${Math.round(dAz)}°` : `向左轉 ${Math.round(-dAz)}°`);
      }
      if (Math.abs(dAlt) >= 2) {
        parts.push(dAlt > 0 ? `抬高 ${Math.round(dAlt)}°` : `放低 ${Math.round(-dAlt)}°`);
      }
      let instr = parts.length ? parts.join(" · ") : `距離 ${Math.round(sepDeg)}°`;
      if (target.alt < 0) instr += "（地平線下）";

      ctx.font = "600 11.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      const tw = ctx.measureText(instr).width + 20;
      const bx = cx - tw * 0.5;
      const by = cy + ringR + 14;
      ctx.fillStyle = nightVision ? "rgba(24, 3, 3, 0.85)" : "rgba(8, 15, 30, 0.82)";
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") ctx.roundRect(bx, by, tw, 24, 12);
      else ctx.rect(bx, by, tw, 24);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = col;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(instr, cx, by + 12);
    }

    ctx.restore();
  }

  /** Draw Sun/Moon 24h diurnal arcs & 5-Planet diurnal or 120-day zodiac/retrograde paths */
  _drawTrajectories(ctx, traj, tf, proj, options, lockedTarget, nightVision) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.font = "600 9.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
    ctx.textBaseline = "middle";

    const drawAltAzArc = (arc, strokeCol, tickCol, width, dashed, showTicks, riseTag, setTag) => {
      if (!arc || !arc.points || !arc.points.length) return;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = width;
      ctx.setLineDash(dashed ? [5, 4] : []);
      ctx.beginPath();
      let prev = null;
      for (const pt of arc.points) {
        if (pt.alt < -1) {
          prev = null;
          continue;
        }
        const p = proj.project(pt.az, Math.max(pt.alt, 0));
        if (p && prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 180) {
          ctx.lineTo(p.x, p.y);
        } else if (p) {
          ctx.moveTo(p.x, p.y);
        }
        prev = p;
      }
      ctx.stroke();
      ctx.setLineDash([]);

      if (showTicks) {
        ctx.fillStyle = tickCol;
        ctx.textAlign = "center";
        for (const pt of arc.points) {
          if (!pt.label || pt.alt < 3) continue;
          const p = proj.project(pt.az, pt.alt);
          if (!p) continue;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillText(pt.label, p.x, p.y - 8);
        }
        if (arc.rise && riseTag) {
          const rp = proj.project(arc.rise.az, 1.2);
          if (rp) ctx.fillText(`${riseTag} ${arc.rise.label}`, rp.x, rp.y - 9);
        }
        if (arc.set && setTag) {
          const sp = proj.project(arc.set.az, 1.2);
          if (sp) ctx.fillText(`${setTag} ${arc.set.label}`, sp.x, sp.y - 9);
        }
      }
    };

    // 1. Sun & Moon 24-hour diurnal arcs
    if (options.showSunMoonPath) {
      if (traj.sunArc) {
        drawAltAzArc(
          traj.sunArc,
          nightVision ? "rgba(239, 68, 68, 0.55)" : "rgba(251, 191, 36, 0.62)",
          nightVision ? "rgba(255, 130, 130, 0.85)" : "rgba(253, 224, 71, 0.9)",
          1.6,
          true,
          true,
          "☀升",
          "☀落"
        );
      }
      if (traj.moonArc) {
        drawAltAzArc(
          traj.moonArc,
          nightVision ? "rgba(248, 113, 113, 0.48)" : "rgba(186, 230, 253, 0.58)",
          nightVision ? "rgba(252, 165, 165, 0.82)" : "rgba(224, 242, 254, 0.88)",
          1.45,
          true,
          true,
          "☽升",
          "☽落"
        );
      }
    }

    // 2. Five Planets Trajectories (24h diurnal arcs OR 120-day equatorial zodiac/retrograde loops)
    if (options.showPlanetPath) {
      const lockedPlanetId = lockedTarget && lockedTarget.kind === "planet"
        ? (lockedTarget.planetId || lockedTarget.id.replace(/^planet-/, ""))
        : null;

      if (options.planetPathMode === "zodiac" && Array.isArray(traj.planetZodiacPaths)) {
        for (const zp of traj.planetZodiacPaths) {
          const isLocked = lockedPlanetId && zp.planetId === lockedPlanetId;
          const alpha = lockedPlanetId ? (isLocked ? 0.88 : 0.25) : 0.65;
          const col = nightVision ? `rgba(255, 95, 95, ${alpha})` : zp.color || "#93c5fd";
          ctx.save();
          ctx.globalAlpha = nightVision ? 1 : alpha;
          ctx.strokeStyle = col;
          ctx.lineWidth = isLocked ? 2.1 : 1.3;
          ctx.beginPath();
          let prev = null;
          for (const pt of zp.points) {
            const hor = raDecToAltAzFast(pt.ra, pt.dec, tf);
            if (hor.alt < -2) {
              prev = null;
              continue;
            }
            const p = proj.project(hor.az, Math.max(hor.alt, 0));
            if (p && prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 160) {
              ctx.lineTo(p.x, p.y);
            } else if (p) {
              ctx.moveTo(p.x, p.y);
            }
            prev = p;
          }
          ctx.stroke();

          // Date markers along the 120-day zodiac path
          ctx.fillStyle = col;
          ctx.textAlign = "center";
          for (const pt of zp.points) {
            if (!pt.label) continue;
            const hor = raDecToAltAzFast(pt.ra, pt.dec, tf);
            if (hor.alt < 3) continue;
            const p = proj.project(hor.az, hor.alt);
            if (!p) continue;
            ctx.beginPath();
            ctx.arc(p.x, p.y, isLocked ? 2.6 : 1.9, 0, Math.PI * 2);
            ctx.fill();
            if (isLocked || !lockedPlanetId) {
              ctx.fillText(pt.label, p.x, p.y - 8);
            }
          }
          ctx.restore();
        }
      } else if (Array.isArray(traj.planetDiurnalArcs)) {
        for (const pa of traj.planetDiurnalArcs) {
          const isLocked = lockedPlanetId && pa.planetId === lockedPlanetId;
          const baseCol = nightVision ? "#ff6b6b" : (pa.color || "#93c5fd");
          ctx.save();
          ctx.globalAlpha = lockedPlanetId ? (isLocked ? 0.92 : 0.22) : 0.56;
          drawAltAzArc(
            pa,
            baseCol,
            baseCol,
            isLocked ? 1.9 : 1.15,
            true,
            isLocked,
            isLocked ? `${pa.nameZh}升` : "",
            isLocked ? `${pa.nameZh}落` : ""
          );
          ctx.restore();
        }
      }
    }

    ctx.restore();
  }

  /** Draw real-time Artificial Satellites (Core ISS/CSS/HST + Starlink & Trains) & live pass trajectory arcs */
  _drawSatellites(ctx, satsLive, proj, options, lockedTarget, selectedId, nightVision, nowMs) {
    ctx.save();
    ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
    ctx.textBaseline = "middle";
    const pulse = 0.65 + 0.35 * Math.sin(nowMs * 0.006);

    // 0. Connect visible Starlink Train batches with a delicate golden-cyan spine & 1 clean batch label
    const trainBatches = new Map();
    for (const item of satsLive) {
      if (item.sat.isTrain && item.sat.trainBatch && item.alt > 0) {
        const p = proj.project(item.az, item.alt);
        if (!p) continue;
        let grp = trainBatches.get(item.sat.trainBatch);
        if (!grp) {
          grp = [];
          trainBatches.set(item.sat.trainBatch, grp);
        }
        grp.push({ item, p });
      }
    }
    if (trainBatches.size > 0) {
      ctx.save();
      for (const [batch, members] of trainBatches.entries()) {
        if (members.length >= 2) {
          // Order train members along orbital anomaly for smooth spine
          members.sort((a, b) => (a.item.sat.maDeg ?? 0) - (b.item.sat.maDeg ?? 0));
          ctx.strokeStyle = nightVision ? "rgba(255, 110, 110, 0.45)" : "rgba(251, 191, 36, 0.46)";
          ctx.lineWidth = 1.25;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          let prevP = null;
          for (const m of members) {
            if (prevP && Math.hypot(m.p.x - prevP.x, m.p.y - prevP.y) < 140) {
              ctx.lineTo(m.p.x, m.p.y);
            } else {
              ctx.moveTo(m.p.x, m.p.y);
            }
            prevP = m.p;
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
        // Single clean batch label on highest-altitude member in view
        const leader = members.reduce((best, cur) => (cur.item.alt > best.item.alt ? cur : best), members[0]);
        if (options.showLabels || members.length >= 2) {
          ctx.font = "600 10px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
          ctx.fillStyle = nightVision ? "#ff8888" : "#fcd34d";
          ctx.textAlign = "left";
          ctx.fillText(`🚂 ${batch} 星鏈列車 (${members.length})`, leader.p.x + 8, leader.p.y - 6);
        }
      }
      ctx.restore();
    }

    for (const item of satsLive) {
      const isLocked = lockedTarget && lockedTarget.id === item.sat.id;
      const isSelected = selectedId && selectedId === item.sat.id;
      const isStarlink = Boolean(item.sat.isStarlink);
      const isTrain = Boolean(item.sat.isTrain);

      // 1. Draw live sky-pass trajectory arc (always for Core sats; on-demand when selected/locked for Starlink; respects showDynTracks)
      const showArc = options.showDynTracks !== false && (!isStarlink || isLocked || isSelected) && Array.isArray(item.arc) && item.arc.length >= 2;
      if (showArc) {
        ctx.save();
        ctx.lineWidth = isLocked ? 2.0 : 1.25;
        let prevP = null;
        for (let i = 0; i < item.arc.length; i++) {
          const pt = item.arc[i];
          if (pt.alt < 0) {
            prevP = null;
            continue;
          }
          const p = proj.project(pt.az, pt.alt);
          if (p && prevP && Math.hypot(p.x - prevP.x, p.y - prevP.y) < 160) {
            ctx.strokeStyle = nightVision
              ? (pt.sunlit ? "rgba(255, 95, 95, 0.72)" : "rgba(180, 45, 45, 0.35)")
              : (isTrain
                ? (pt.sunlit ? "rgba(251, 191, 36, 0.82)" : "rgba(148, 163, 184, 0.36)")
                : (pt.sunlit ? "rgba(45, 212, 191, 0.78)" : "rgba(148, 163, 184, 0.38)"));
            ctx.setLineDash(pt.sunlit ? [] : [4, 4]);
            ctx.beginPath();
            ctx.moveTo(prevP.x, prevP.y);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
          }
          prevP = p;
        }
        ctx.setLineDash([]);

        // Draw minute tick dots (+2m, +4m, +6m...) along pass arc for locked, selected Starlink, or iconic satellites
        if (isLocked || isSelected || item.sat.priority >= 9) {
          ctx.fillStyle = nightVision ? "#ff7b7b" : (isTrain ? "#fde68a" : "#5eead4");
          ctx.textAlign = "center";
          ctx.font = "600 9px -apple-system, sans-serif";
          for (const pt of item.arc) {
            if (pt.alt < 3) continue;
            const mRound = Math.round(pt.offsetMin);
            if (mRound > 0 && mRound % 2 === 0 && Math.abs(pt.offsetMin - mRound) < 0.22) {
              const p = proj.project(pt.az, pt.alt);
              if (!p) continue;
              ctx.beginPath();
              ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillText(`+${mRound}m`, p.x, p.y - 8);
            }
          }
        }
        ctx.restore();
      }

      // 2. Draw current satellite position marker
      if (item.alt <= 0) continue;
      const p = proj.project(item.az, item.alt);
      if (!p) continue;

      let r = 3.6;
      if (isStarlink && !isLocked && !isSelected) {
        // Crisp Starlink constellation dot (amber-gold bead for Train, silver-cyan dot for regular Starlink)
        const dotCol = nightVision
          ? (item.sunlit ? (isTrain ? "#ff7b7b" : "#ef4444") : "#7f1d1d")
          : (isTrain
            ? (item.sunlit ? "#fbbf24" : "#94a3b8")
            : (item.sunlit ? "#7dd3fc" : "#64748b"));
        r = isTrain ? 3.2 : (item.sunlit ? 2.5 : 1.9);

        if (item.sunlit) {
          ctx.fillStyle = nightVision
            ? "rgba(255, 85, 85, 0.26)"
            : (isTrain ? "rgba(251, 191, 36, 0.30)" : "rgba(125, 211, 252, 0.22)");
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = dotCol;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Core bright satellites or locked/selected Starlink: full diamond beacon + pulse ring + label
        const col = nightVision
          ? (item.sunlit ? "#ff5555" : "#991b1b")
          : (isTrain
            ? (item.sunlit ? "#fbbf24" : "#94a3b8")
            : (item.sunlit ? "#2dd4bf" : "#94a3b8"));

        if (item.sunlit || isLocked || isSelected) {
          ctx.strokeStyle = nightVision
            ? `rgba(255, 85, 85, ${(0.5 * pulse).toFixed(2)})`
            : (isTrain
              ? `rgba(251, 191, 36, ${(0.55 * pulse).toFixed(2)})`
              : `rgba(45, 212, 191, ${(0.55 * pulse).toFixed(2)})`);
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(p.x, p.y, isLocked ? 9.5 : 7, 0, Math.PI * 2);
          ctx.stroke();
        }

        r = isLocked || item.sat.priority >= 9 ? 4.8 : 3.8;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - r);
        ctx.lineTo(p.x + r, p.y);
        ctx.lineTo(p.x, p.y + r);
        ctx.lineTo(p.x - r, p.y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 0.9;
        ctx.stroke();

        if (options.showLabels || isLocked || isSelected || item.sat.priority >= 9) {
          ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
          ctx.fillStyle = col;
          ctx.textAlign = "left";
          const tag = item.sat.priority >= 9 ? `🛰 ${item.sat.nameZh}` : item.sat.nameZh;
          ctx.fillText(tag, p.x + r + 5, p.y + 1);
        }
      }

      this.pickables.push({
        id: item.sat.id,
        kind: "satellite",
        sat: item.sat,
        norad: item.sat.norad,
        nameZh: item.sat.nameZh,
        nameEn: item.sat.isStarlink
          ? `NORAD ${item.sat.norad}${item.sat.launchBatch ? ` · 批次 ${item.sat.launchBatch}` : ""}`
          : `NORAD ${item.sat.norad}`,
        ra: null,
        dec: null,
        az: item.az,
        alt: item.alt,
        mag: item.sat.mag,
        rangeKm: item.rangeKm,
        altitudeKm: item.altitudeKm,
        sunlit: item.sunlit,
        x: p.x,
        y: p.y,
        radius: r + 5,
        priority: isStarlink ? (isTrain ? 4.5 : 3.5) : 5,
      });
    }

    ctx.restore();
  }

  /** Draw active Naked-Eye / Binocular Star-Hopping guide lines, arrowheads & distance multiplier badges */
  _drawStarHopGuide(ctx, hop, tf, proj, nightVision, nowMs) {
    ctx.save();
    const baseCol = nightVision ? "#ff6666" : "#38bdf8";
    const extCol = nightVision ? "#ff9999" : "#fbbf24";
    const tgtCol = nightVision ? "#ff4444" : "#34d399";
    const pulse = 0.65 + 0.35 * Math.sin(nowMs * 0.005);

    const raDecToVec = (raDeg, decDeg) => {
      const r = raDeg * DEG2RAD, d = decDeg * DEG2RAD;
      return [Math.cos(d) * Math.cos(r), Math.cos(d) * Math.sin(r), Math.sin(d)];
    };

    // 1. Draw great-circle interpolated guide segments with directional arrowheads & multiplier labels
    for (const seg of hop.segments || []) {
      const nA = hop.nodes[seg.from];
      const nB = hop.nodes[seg.to];
      if (!nA || !nB || nA.ra == null || nB.ra == null) continue;

      const vA = raDecToVec(nA.ra, nA.dec);
      const vB = raDecToVec(nB.ra, nB.dec);
      const steps = 16;
      const screenPts = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const vx = vA[0] * (1 - t) + vB[0] * t;
        const vy = vA[1] * (1 - t) + vB[1] * t;
        const vz = vA[2] * (1 - t) + vB[2] * t;
        const len = Math.hypot(vx, vy, vz) || 1;
        const dec = Math.asin(clamp(vz / len, -1, 1)) * RAD2DEG;
        const ra = normDeg(Math.atan2(vy, vx) * RAD2DEG);
        const hor = raDecToAltAzFast(ra, dec, tf);
        if (hor.alt < -2) {
          screenPts.push(null);
        } else {
          screenPts.push(proj.project(hor.az, Math.max(0, hor.alt)));
        }
      }

      const isExt = seg.style === "extend";
      ctx.save();
      ctx.strokeStyle = isExt ? extCol : baseCol;
      ctx.lineWidth = isExt ? 2.1 : 2.5;
      ctx.setLineDash(isExt ? [7, 5] : []);
      ctx.beginPath();
      let prev = null;
      for (const p of screenPts) {
        if (p && prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 180) {
          ctx.lineTo(p.x, p.y);
        } else if (p) {
          ctx.moveTo(p.x, p.y);
        }
        prev = p;
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw directional arrowhead near 60% along visible segment
      const midIdx = Math.floor(steps * 0.58);
      const p0 = screenPts[midIdx - 1];
      const p1 = screenPts[midIdx];
      if (p0 && p1 && Math.hypot(p1.x - p0.x, p1.y - p0.y) > 2) {
        const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
        const head = 8.5;
        ctx.fillStyle = isExt ? extCol : baseCol;
        ctx.beginPath();
        ctx.moveTo(p1.x + Math.cos(ang) * head, p1.y + Math.sin(ang) * head);
        ctx.lineTo(p1.x + Math.cos(ang + 2.45) * head, p1.y + Math.sin(ang + 2.45) * head);
        ctx.lineTo(p1.x + Math.cos(ang - 2.45) * head, p1.y + Math.sin(ang - 2.45) * head);
        ctx.closePath();
        ctx.fill();

        const lbl = seg.label || (hop.mode === "binoc" && seg.fovSteps > 0 ? `${seg.fovSteps} 視場` : "");
        if (lbl) {
          ctx.font = "700 10.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = nightVision ? "rgba(18, 2, 2, 0.8)" : "rgba(6, 11, 24, 0.82)";
          const w = lbl.length * 7.5 + 12;
          ctx.fillRect(p1.x - w * 0.5, p1.y - 22, w, 16);
          ctx.fillStyle = isExt ? extCol : baseCol;
          ctx.fillText(lbl, p1.x, p1.y - 14);
        }
      }
      ctx.restore();
    }

    // 2. Highlight guide nodes (start, mid, target) with crisp rings & labels
    for (const n of hop.nodes) {
      if (n.ra == null) continue;
      const hor = raDecToAltAzFast(n.ra, n.dec, tf);
      if (hor.alt < 0) continue;
      const p = proj.project(hor.az, hor.alt);
      if (!p) continue;

      const isTarget = n.role === "target";
      const col = isTarget ? tgtCol : (n.role === "start" ? baseCol : extCol);
      const r = isTarget ? 11 + 2.5 * pulse : 7.5;
      ctx.strokeStyle = col;
      ctx.lineWidth = isTarget ? 2.2 : 1.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = `${isTarget ? "700" : "600"} 11px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif`;
      ctx.fillStyle = col;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(isTarget ? `🎯 ${n.labelZh}` : n.labelZh, p.x + r + 5, p.y);
    }

    ctx.restore();
  }

  /** Draw observable IAU MPC Comets with coma glow, anti-solar tail & optional locked 60-day path */
  _drawComets(ctx, cometsLive, lockedCometPath, tf, proj, options, lockedTarget, nightVision) {
    ctx.save();
    const col = nightVision ? "#ff7777" : "#2dd4bf";
    const tailCol = nightVision ? "rgba(255, 110, 110, 0.45)" : "rgba(45, 212, 191, 0.48)";

    // Optional 60-day equatorial trajectory path for the currently locked comet (respects showDynTracks)
    if (options.showDynTracks !== false && lockedCometPath && Array.isArray(lockedCometPath.points) && lockedCometPath.points.length >= 2) {
      ctx.save();
      ctx.strokeStyle = nightVision ? "rgba(255,110,110,0.65)" : "rgba(45,212,191,0.72)";
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      let prev = null;
      for (const pt of lockedCometPath.points) {
        const hor = raDecToAltAzFast(pt.ra, pt.dec, tf);
        const p = hor.alt > -2 ? proj.project(hor.az, hor.alt) : null;
        if (p && prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 160) {
          ctx.lineTo(p.x, p.y);
        } else if (p) {
          ctx.moveTo(p.x, p.y);
        }
        prev = p;
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Date tick labels along path
      ctx.font = "600 9.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      ctx.fillStyle = col;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      for (let i = 0; i < lockedCometPath.points.length; i += 3) {
        const pt = lockedCometPath.points[i];
        const hor = raDecToAltAzFast(pt.ra, pt.dec, tf);
        if (hor.alt <= 1) continue;
        const p = proj.project(hor.az, hor.alt);
        if (!p) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillText(pt.label, p.x + 5, p.y);
      }
      ctx.restore();
    }

    for (const c of cometsLive) {
      if (c.alt <= 0.5) continue;
      const p = proj.project(c.az, c.alt);
      if (!p) continue;

      const isLocked = lockedTarget && lockedTarget.id === c.id;
      const comaR = clamp(8.5 - (c.mag - 4) * 0.45, 3.2, 9.5);

      // Compute anti-solar tail direction vector on screen
      const tp = proj.project(c.tailAz, c.tailAlt);
      let tx = 1, ty = -0.6;
      if (tp) {
        const dx = tp.x - p.x;
        const dy = tp.y - p.y;
        const len = Math.hypot(dx, dy);
        if (len > 0.5) {
          tx = dx / len;
          ty = dy / len;
        }
      }
      const tailLen = clamp(28 - (c.mag - 4) * 1.8, 11, 34);

      // Gradient fan tail pointing away from Sun
      const ex = p.x + tx * tailLen;
      const ey = p.y + ty * tailLen;
      const perpX = -ty * (comaR * 0.85);
      const perpY = tx * (comaR * 0.85);
      const tGrad = ctx.createLinearGradient(p.x, p.y, ex, ey);
      tGrad.addColorStop(0, tailCol);
      tGrad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = tGrad;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(ex + perpX, ey + perpY);
      ctx.lineTo(ex - perpX, ey - perpY);
      ctx.closePath();
      ctx.fill();

      // Soft glowing coma + bright nucleus
      const cGrad = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, comaR);
      cGrad.addColorStop(0, nightVision ? "#ffaaaa" : "#e6fffa");
      cGrad.addColorStop(0.45, tailCol);
      cGrad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = cGrad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, comaR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = nightVision ? "#ffcccc" : "#ffffff";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.0, 0, Math.PI * 2);
      ctx.fill();

      if (options.showLabels || isLocked) {
        ctx.font = `${isLocked ? "700" : "600"} 10.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif`;
        ctx.fillStyle = col;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const shortLbl = options.labelLang === "en" ? c.comet.desig : c.nameZh;
        ctx.fillText(`☄️ ${shortLbl}`, p.x + comaR + 4, p.y);
      }

      this.pickables.push({
        ...c,
        x: p.x,
        y: p.y,
        radius: Math.max(8, comaR + 3),
        priority: isLocked ? 5 : 3.8,
      });
    }
    ctx.restore();
  }

  /** Draw active IMO Meteor Shower Radiants + Solar-Longitude Drift Tracks */
  _drawMeteorRadiants(ctx, radiants, proj, nightVision, nowMs, lockedId = null, options = {}) {
    ctx.save();
    const col = nightVision ? "#ff6b6b" : "#a78bfa";
    const trackCol = nightVision ? "#f87171" : "#c4b5fd";
    const peakCol = nightVision ? "#fca5a5" : "#fde047";
    const pulse = 0.7 + 0.3 * Math.sin(nowMs * 0.004);
    const showTracks = options.showDynTracks !== false;

    for (const sh of radiants) {
      const id = `meteor-${sh.code}`;
      const isLocked = lockedId === id;
      const isOutside = sh.statusKey === "outside";

      // 1. Draw active-window daily radiant drift track (IMO / Stellarium solar-longitude path)
      const track = sh.driftTrack;
      if (showTracks && track && track.length >= 2) {
        const projected = [];
        for (const pt of track) {
          if (pt.alt <= -2) {
            projected.push(null);
            continue;
          }
          const q = proj.project(pt.az, Math.max(0.2, pt.alt));
          projected.push(q ? { x: q.x, y: q.y, pt } : null);
        }

        // Dashed polyline segments
        ctx.save();
        ctx.strokeStyle = trackCol;
        ctx.lineWidth = isLocked ? 1.55 : 1.1;
        ctx.globalAlpha = isLocked ? 0.78 : 0.48;
        ctx.setLineDash([4, 4]);
        let segOpen = false;
        let lastVis = null;
        let prevVis = null;
        for (const item of projected) {
          if (!item) {
            if (segOpen) {
              ctx.stroke();
              segOpen = false;
            }
            continue;
          }
          if (!segOpen) {
            ctx.beginPath();
            ctx.moveTo(item.x, item.y);
            segOpen = true;
          } else {
            ctx.lineTo(item.x, item.y);
          }
          prevVis = lastVis;
          lastVis = item;
        }
        if (segOpen) ctx.stroke();
        ctx.setLineDash([]);

        // Eastward drift direction arrowhead at end of visible track
        if (prevVis && lastVis) {
          const dx = lastVis.x - prevVis.x;
          const dy = lastVis.y - prevVis.y;
          const len = Math.hypot(dx, dy);
          if (len > 4) {
            const ang = Math.atan2(dy, dx);
            const sz = isLocked ? 6.5 : 5;
            ctx.fillStyle = trackCol;
            ctx.globalAlpha = isLocked ? 0.88 : 0.62;
            ctx.beginPath();
            ctx.moveTo(lastVis.x, lastVis.y);
            ctx.lineTo(lastVis.x - Math.cos(ang - 0.45) * sz, lastVis.y - Math.sin(ang - 0.45) * sz);
            ctx.lineTo(lastVis.x - Math.cos(ang + 0.45) * sz, lastVis.y - Math.sin(ang + 0.45) * sz);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Date tick dots + peak diamond marker + compact labels
        ctx.font = "600 9.2px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        let lastLblX = -999;
        let lastLblY = -999;
        for (let i = 0; i < projected.length; i++) {
          const item = projected[i];
          if (!item) continue;
          const { x, y, pt } = item;
          if (pt.isPeak) {
            ctx.globalAlpha = isLocked ? 0.95 : 0.78;
            ctx.fillStyle = peakCol;
            ctx.beginPath();
            ctx.moveTo(x, y - 4.2);
            ctx.lineTo(x + 3.6, y);
            ctx.lineTo(x, y + 4.2);
            ctx.lineTo(x - 3.6, y);
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.globalAlpha = isLocked ? 0.75 : 0.48;
            ctx.fillStyle = trackCol;
            ctx.beginPath();
            ctx.arc(x, y, pt.isEndpoint ? 2.2 : 1.5, 0, Math.PI * 2);
            ctx.fill();
          }

          const wantLabel = pt.isPeak || pt.isEndpoint || (isLocked && i % 3 === 0);
          if (wantLabel && Math.hypot(x - lastLblX, y - lastLblY) >= 26) {
            lastLblX = x;
            lastLblY = y;
            ctx.globalAlpha = pt.isPeak ? 0.95 : (isLocked ? 0.8 : 0.62);
            ctx.fillStyle = pt.isPeak ? peakCol : trackCol;
            ctx.fillText(pt.isPeak ? `★${pt.label}` : pt.label, x, y - 6);
          }
        }
        ctx.restore();
      }

      // 2. Draw today's live drifted radiant starburst
      if (sh.alt <= 1) continue;
      const p = proj.project(sh.az, sh.alt);
      if (!p) continue;

      ctx.strokeStyle = col;
      ctx.lineWidth = isLocked ? 1.6 : 1.3;
      ctx.globalAlpha = (isOutside ? 0.48 : 0.8) * pulse;
      if (isOutside) ctx.setLineDash([2, 2]);
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(p.x + Math.cos(a) * 4, p.y + Math.sin(a) * 4);
        ctx.lineTo(p.x + Math.cos(a) * 11.5, p.y + Math.sin(a) * 11.5);
        ctx.stroke();
      }
      if (isOutside) ctx.setLineDash([]);

      ctx.globalAlpha = isOutside ? 0.7 : 1;
      ctx.fillStyle = sh.isPeak ? peakCol : col;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.7, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const tag = isOutside ? " (期外)" : (sh.isPeak ? " ★極大" : "");
      ctx.fillText(`🌠 ${sh.zh}${tag} (ZHR ${sh.zhr})`, p.x + 13, p.y);

      this.pickables.push({
        id,
        kind: "dso",
        isMeteorRadiant: true,
        showerCode: sh.code,
        iauNo: sh.iauNo,
        zhr: sh.zhr,
        dRa: sh.dRa,
        dDec: sh.dDec,
        speed: sh.speed,
        parent: sh.parent,
        peakRa: sh.peakRa,
        peakDec: sh.peakDec,
        peakLam: sh.peakLam,
        startLam: sh.startLam,
        finishLam: sh.finishLam,
        statusKey: sh.statusKey,
        statusLabel: sh.statusLabel,
        shortStatus: sh.shortStatus,
        daysFromPeak: sh.daysFromPeak,
        isActive: sh.isActive,
        isPeak: sh.isPeak,
        driftTrack: sh.driftTrack || null,
        nameZh: `${sh.zh}輻射點`,
        nameEn: `${sh.en} Radiant (ZHR ${sh.zhr})`,
        ra: sh.ra,
        dec: sh.dec,
        az: sh.az,
        alt: sh.alt,
        mag: 2.0,
        dso: { type: "NB", sizeArcmin: 30, maxBortle: 7, desc: `母天體：${sh.parent} · ${sh.tip}` },
        x: p.x,
        y: p.y,
        radius: 12,
        priority: 4.5,
      });
    }
    ctx.restore();
  }

  /** Draw true-scale Hand Angular Ruler circles (1° pinky, 5° 3-fingers, 10° fist, 20° span) */
  _drawHandRuler(ctx, W, H, proj, view, nightVision) {
    ctx.save();
    const cx = proj.mode === "planisphere" ? proj.cx : W * 0.5;
    const cy = proj.mode === "planisphere" ? proj.cy : H * 0.5;

    // Exact screen pixels per degree at viewport center
    let pxPerDeg = 6;
    if (proj.mode === "planisphere") {
      // Stereographic near zenith: r(theta) = R * tan(theta/2) -> dr/ddeg = R * (pi/360)
      pxPerDeg = (proj.radius * Math.PI) / 360;
    } else {
      const fov = clamp(view.liveFov || 68, 28, 108);
      pxPerDeg = Math.min(W, H) / fov;
    }

    const rings = [
      { deg: 1, label: "1° 尾指" },
      { deg: 5, label: "5° 三指" },
      { deg: 10, label: "10° 拳頭" },
      { deg: 20, label: "20° 張掌" },
    ];
    const col = nightVision ? "rgba(255, 110, 110, 0.62)" : "rgba(125, 211, 252, 0.58)";
    ctx.strokeStyle = col;
    ctx.fillStyle = nightVision ? "#ff8888" : "#bae6fd";
    ctx.lineWidth = 1.1;
    ctx.font = "600 10px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";

    for (const rObj of rings) {
      const radPx = (rObj.deg * 0.5) * pxPerDeg;
      if (radPx < 5 || radPx > Math.max(W, H) * 0.48) continue;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, radPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillText(rObj.label, cx, cy - radPx - 3);
    }

    // Center tiny crosshair
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy); ctx.lineTo(cx + 5, cy);
    ctx.moveTo(cx, cy - 5); ctx.lineTo(cx, cy + 5);
    ctx.stroke();
    ctx.restore();
  }

  /** Find closest rendered celestial object within hitRadius CSS pixels */
  pickObject(x, y, hitRadius = 26) {
    let best = null;
    let bestScore = Infinity;

    for (const item of this.pickables) {
      const dist = Math.hypot(item.x - x, item.y - y);
      if (dist > hitRadius + item.radius * 0.4) continue;
      // Slightly prefer higher priority objects (Sun/Moon/Planets/DSOs/bright stars)
      const score = dist - item.priority * 2.2;
      if (score < bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return best;
  }
}
