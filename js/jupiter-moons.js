/**
 * js/jupiter-moons.js — Offline Galilean Satellites of Jupiter Engine & Observatory Renderer.
 *
 * Implements Jean Meeus, "Astronomical Algorithms" (2nd ed.), Chapter 44
 * (Low-Accuracy Method, < 0.05 Jupiter radii precision):
 *  - Io (I), Europa (II), Ganymede (III), Callisto (IV)
 *  - Exact (X, Y, Z) coordinates in Jupiter equatorial radii (R_J)
 *  - Detects Transit (凌木), Shadow Transit (影凌), Occultation (掩食), and Eclipse (木衛食)
 *  - Renders interactive telescope eyepiece view + 48-hour sinusoidal orbital ephemeris chart
 */

import { clamp, dateToJD, DEG2RAD, normDeg, RAD2DEG } from "./astro.js";

const JUPITER_FLATTENING = 0.93513; // polar / equatorial radius ratio

export const GALILEAN_MOONS = [
  { id: "Io", num: "I", zh: "木衛一", en: "Io", periodDays: 1.769138, color: "#fbbf24" },
  { id: "Europa", num: "II", zh: "木衛二", en: "Europa", periodDays: 3.551181, color: "#93c5fd" },
  { id: "Ganymede", num: "III", zh: "木衛三", en: "Ganymede", periodDays: 7.154553, color: "#6ee7b7" },
  { id: "Callisto", num: "IV", zh: "木衛四", en: "Callisto", periodDays: 16.689018, color: "#c4b5fd" },
];

/**
 * Compute positions & events of Jupiter's 4 Galilean moons at a given Date.
 * Convention: X > 0 = West (celestial), X < 0 = East; Z < 0 = in front of Jupiter.
 */
export function computeJupiterMoons(date) {
  const jd = dateToJD(date);
  const d = jd - 2451545.0; // days since J2000.0

  // Argument for Jupiter's long-period inequality
  const V = normDeg(172.74 + 0.00111588 * d);
  const M = normDeg(357.529 + 0.9856003 * d); // Earth mean anomaly
  const N = normDeg(20.020 + 0.0830853 * d + 0.329 * Math.sin(V * DEG2RAD)); // Jupiter mean anomaly
  const J = normDeg(66.115 + 0.9025179 * d - 0.329 * Math.sin(V * DEG2RAD));

  const A = 1.915 * Math.sin(M * DEG2RAD) + 0.020 * Math.sin(2 * M * DEG2RAD);
  const B = 5.555 * Math.sin(N * DEG2RAD) + 0.168 * Math.sin(2 * N * DEG2RAD);
  const K = J + A - B;

  const R = 1.00014 - 0.01671 * Math.cos(M * DEG2RAD) - 0.00014 * Math.cos(2 * M * DEG2RAD);
  const r = 5.20872 - 0.25208 * Math.cos(N * DEG2RAD) - 0.00611 * Math.cos(2 * N * DEG2RAD);
  const delta = Math.sqrt(Math.max(0.01, r * r + R * R - 2 * r * R * Math.cos(K * DEG2RAD)));

  // Phase angle psi (deg) & light-time corrected day count
  const sinPsi = clamp((R / delta) * Math.sin(K * DEG2RAD), -1, 1);
  const psi = Math.asin(sinPsi) * RAD2DEG;
  const dLight = d - delta / 173.0;

  // Planetocentric declination of Earth (De) relative to Jupiter's equator
  const lambda = normDeg(34.35 + 0.083091 * d + 0.329 * Math.sin(V * DEG2RAD) + B);
  const Ds = 3.12 * Math.sin((lambda + 42.8) * DEG2RAD);
  const De =
    Ds -
    2.22 * Math.sin(psi * DEG2RAD) * Math.cos((lambda + 22.0) * DEG2RAD) -
    1.30 * ((r - delta) / delta) * Math.sin((lambda - 100.5) * DEG2RAD);

  // Uncorrected longitudes u1..u4 measured from inferior geocentric conjunction
  let u1 = normDeg(163.8069 + 203.4058646 * dLight + psi - B);
  let u2 = normDeg(358.4140 + 101.2916335 * dLight + psi - B);
  let u3 = normDeg(5.7176 + 50.2345180 * dLight + psi - B);
  let u4 = normDeg(224.8092 + 21.4879800 * dLight + psi - B);

  // First-order mutual & orbital eccentricity perturbations
  const G = normDeg(331.18 + 50.310482 * dLight);
  const H = normDeg(87.45 + 21.569231 * dLight);
  u1 = normDeg(u1 + 0.473 * Math.sin(2 * (u1 - u2) * DEG2RAD));
  u2 = normDeg(u2 + 1.065 * Math.sin(2 * (u2 - u3) * DEG2RAD));
  u3 = normDeg(u3 + 0.165 * Math.sin(G * DEG2RAD));
  u4 = normDeg(u4 + 0.843 * Math.sin(H * DEG2RAD));

  const radii = [
    5.9057 - 0.0244 * Math.cos(2 * (u1 - u2) * DEG2RAD),
    9.3966 - 0.0882 * Math.cos(2 * (u2 - u3) * DEG2RAD),
    14.9883 - 0.0216 * Math.cos(G * DEG2RAD),
    26.3627 - 0.1939 * Math.cos(H * DEG2RAD),
  ];
  const uList = [u1, u2, u3, u4];

  const sinDe = Math.sin(De * DEG2RAD);
  const cosDe = Math.cos(De * DEG2RAD);
  const sinDs = Math.sin(Ds * DEG2RAD);

  const moons = GALILEAN_MOONS.map((meta, i) => {
    const uRad = uList[i] * DEG2RAD;
    const rad = radii[i];

    // Geocentric apparent rectangular coordinates in R_J
    const x = rad * Math.sin(uRad);
    const y = -rad * Math.cos(uRad) * sinDe;
    const z = -rad * Math.cos(uRad) * cosDe; // < 0 in front of Jupiter, > 0 behind

    // Heliocentric coordinates for shadow transit & eclipse detection
    const uSunRad = (uList[i] - psi) * DEG2RAD;
    const xSun = rad * Math.sin(uSunRad);
    const ySun = -rad * Math.cos(uSunRad) * sinDs;
    const zSun = -rad * Math.cos(uSunRad);

    const diskDist = Math.hypot(x, y / JUPITER_FLATTENING);
    const sunDiskDist = Math.hypot(xSun, ySun / JUPITER_FLATTENING);

    const inTransit = z < 0 && diskDist < 1.0;
    const inOccultation = z > 0 && diskDist < 1.0;
    const shadowTransit = zSun < 0 && sunDiskDist < 1.0;
    const inEclipse = zSun > 0 && sunDiskDist < 1.0;

    let statusZh = x >= 0 ? "木星西側" : "木星東側";
    if (inTransit) statusZh = "凌木中（位於盤面前）";
    else if (inOccultation) statusZh = "掩食中（隱於木星後）";
    else if (inEclipse) statusZh = "木衛食（入木星影）";
    else if (shadowTransit) statusZh = "衛星影凌木星";

    return {
      ...meta,
      uDeg: uList[i],
      radiusRJ: rad,
      x,
      y,
      z,
      shadowX: shadowTransit ? xSun : null,
      shadowY: shadowTransit ? ySun : null,
      inTransit,
      inOccultation,
      shadowTransit,
      inEclipse,
      statusZh,
    };
  });

  // Approximate apparent equatorial diameter of Jupiter (arcsec)
  const apparentDiamArcsec = 196.94 / delta;

  return {
    date,
    deltaAU: delta,
    phaseAngleDeg: psi,
    DeDeg: De,
    apparentDiamArcsec,
    moons,
  };
}

/**
 * Interactive Telescope Disk & 48-Hour Sinusoidal Ephemeris Chart Renderer for Jupiter's Moons.
 */
export class JupiterMoonsRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.width = 340;
    this.height = 320;
    this.dpr = 1;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.width = rect.width;
    this.height = rect.height;
    const tw = Math.round(this.width * this.dpr);
    const th = Math.round(this.height * this.dpr);
    if (this.canvas.width !== tw || this.canvas.height !== th) {
      this.canvas.width = tw;
      this.canvas.height = th;
    }
  }

  render({ date, inverted = false, nightVision = false }) {
    this.resize();
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    if (W < 20 || H < 20) return null;

    const state = computeJupiterMoons(date);
    const dirSign = inverted ? -1 : 1;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Background
    ctx.fillStyle = nightVision ? "#120202" : "#070c1a";
    ctx.fillRect(0, 0, W, H);

    // === TOP SECTION: Magnified Live Telescope Disk View (top 44%) ===
    const topH = Math.round(H * 0.44);
    const cx = W * 0.5;
    const cy = topH * 0.52;
    const maxRJ = 28.5;
    const pxPerRJ = (W * 0.46) / maxRJ;
    const jupRx = Math.max(9.5, pxPerRJ * 1.45); // slightly enlarged disk for crisp mobile clarity
    const jupRy = jupRx * JUPITER_FLATTENING;

    // Subtle equatorial orbital plane guide line
    ctx.strokeStyle = nightVision ? "rgba(220, 50, 50, 0.22)" : "rgba(148, 185, 255, 0.18)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(14, cy);
    ctx.lineTo(W - 14, cy);
    ctx.stroke();
    ctx.setLineDash([]);

    // E / W cardinal orientation hints
    ctx.font = "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillStyle = nightVision ? "rgba(255, 110, 110, 0.72)" : "rgba(160, 190, 235, 0.72)";
    ctx.textAlign = "left";
    ctx.fillText(inverted ? "西 (W)" : "東 (E)", 10, 16);
    ctx.textAlign = "right";
    ctx.fillText(inverted ? "東 (E)" : "西 (W)", W - 10, 16);
    ctx.textAlign = "center";
    ctx.fillText(
      `木星視直徑 ${state.apparentDiamArcsec.toFixed(1)}" · 距地 ${state.deltaAU.toFixed(2)} AU`,
      cx,
      16
    );

    const drawMoonDot = (m) => {
      const mx = cx + m.x * dirSign * pxPerRJ;
      const my = cy - m.y * dirSign * pxPerRJ * 1.6;
      const col = nightVision ? "#ff6b6b" : m.color;
      ctx.save();
      if (m.inEclipse || m.inOccultation) ctx.globalAlpha = 0.35;
      // Glow
      const g = ctx.createRadialGradient(mx, my, 0, mx, my, 8);
      g.addColorStop(0, col);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(mx, my, 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = m.inEclipse ? "#475569" : "#ffffff";
      ctx.beginPath();
      ctx.arc(mx, my, 2.7, 0, Math.PI * 2);
      ctx.fill();

      // Label staggered above/below by moon index to minimize crowding
      const lblY = my + (m.num === "I" || m.num === "III" ? -13 : 15);
      ctx.font = "700 10px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
      ctx.fillStyle = col;
      ctx.textAlign = "center";
      ctx.fillText(`${m.num} ${m.zh}`, mx, lblY);
      ctx.restore();
    };

    // Draw moons behind Jupiter first (z > 0)
    for (const m of state.moons) {
      if (m.z > 0 && !m.inOccultation) drawMoonDot(m);
    }

    // Draw Jupiter equatorial disk with realistic cloud bands
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, jupRx, jupRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = nightVision ? "#8f1d1d" : "#e7cba0";
    ctx.fill();
    ctx.clip();

    // North & South Equatorial Belts
    ctx.fillStyle = nightVision ? "rgba(180, 45, 45, 0.7)" : "rgba(168, 102, 58, 0.78)";
    ctx.fillRect(cx - jupRx, cy - jupRy * 0.42, jupRx * 2, jupRy * 0.24);
    ctx.fillRect(cx - jupRx, cy + jupRy * 0.16, jupRx * 2, jupRy * 0.28);
    ctx.fillStyle = nightVision ? "rgba(120, 20, 20, 0.45)" : "rgba(130, 82, 52, 0.45)";
    ctx.fillRect(cx - jupRx, cy - jupRy, jupRx * 2, jupRy * 0.28);
    ctx.fillRect(cx - jupRx, cy + jupRy * 0.72, jupRx * 2, jupRy * 0.28);

    // Shadow transit black dots on Jupiter disk
    for (const m of state.moons) {
      if (m.shadowTransit && m.shadowX != null) {
        const sx = cx + m.shadowX * dirSign * jupRx;
        const sy = cy - m.shadowY * dirSign * jupRy;
        ctx.fillStyle = "#05070e";
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // Crisp rim
    ctx.strokeStyle = nightVision ? "rgba(255, 110, 110, 0.55)" : "rgba(255, 232, 195, 0.5)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, cy, jupRx, jupRy, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Draw moons in front of Jupiter (z <= 0)
    for (const m of state.moons) {
      if (m.z <= 0) drawMoonDot(m);
    }

    // === BOTTOM SECTION: 48-Hour Wavy Sinusoidal Ephemeris Chart ===
    const chartTop = topH + 10;
    const chartBot = H - 14;
    const chartH = Math.max(80, chartBot - chartTop);
    const padL = 42;
    const padR = 14;
    const chartW = W - padL - padR;
    const chartCx = padL + chartW * 0.5;
    const chartPxPerRJ = (chartW * 0.48) / maxRJ;

    // Divider
    ctx.strokeStyle = nightVision ? "rgba(220, 50, 50, 0.28)" : "rgba(148, 185, 255, 0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, topH);
    ctx.lineTo(W, topH);
    ctx.stroke();

    // Central Jupiter column band
    const jBandW = Math.max(8, chartPxPerRJ * 2.0);
    ctx.fillStyle = nightVision ? "rgba(180, 40, 40, 0.16)" : "rgba(251, 191, 36, 0.12)";
    ctx.fillRect(chartCx - jBandW * 0.5, chartTop, jBandW, chartH);

    // Time gridlines (0h, +12h, +24h, +36h, +48h)
    ctx.font = "600 9.5px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let h = 0; h <= 48; h += 12) {
      const y = chartTop + (h / 48) * chartH;
      ctx.strokeStyle = h === 0
        ? (nightVision ? "rgba(255, 90, 90, 0.7)" : "rgba(56, 189, 248, 0.7)")
        : (nightVision ? "rgba(200, 45, 45, 0.18)" : "rgba(148, 185, 255, 0.14)");
      ctx.lineWidth = h === 0 ? 1.4 : 0.8;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();

      ctx.fillStyle = h === 0
        ? (nightVision ? "#ff7b7b" : "#38bdf8")
        : (nightVision ? "rgba(255, 130, 130, 0.65)" : "rgba(160, 190, 235, 0.68)");
      ctx.fillText(h === 0 ? "現在" : `+${h}h`, padL - 6, y);
    }

    // Sample 48 hours in 1-hour increments for smooth sine curves
    const steps = 48;
    const baseMs = date.getTime();
    const samples = [];
    for (let s = 0; s <= steps; s++) {
      samples.push(computeJupiterMoons(new Date(baseMs + s * 3600000)));
    }

    for (let mi = 0; mi < 4; mi++) {
      const col = nightVision
        ? ["#ff4d4d", "#ff7b7b", "#fca5a5", "#dc2626"][mi]
        : GALILEAN_MOONS[mi].color;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const m = samples[s].moons[mi];
        const x = chartCx + m.x * dirSign * chartPxPerRJ;
        const y = chartTop + (s / steps) * chartH;
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Starting dot on the "Now" line
      const m0 = samples[0].moons[mi];
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(chartCx + m0.x * dirSign * chartPxPerRJ, chartTop, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    return state;
  }
}
