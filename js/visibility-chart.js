/**
 * js/visibility-chart.js — Interactive 24-Hour Object Visibility & Altitude Curve Renderer.
 *
 * Visual layout matching classic astronomy visibility charts:
 *  - Top strip of 12 two-hourly rotated compass direction arrows ("—" when below horizon)
 *  - 24h horizontal axis centered on local midnight (12h, 16h, 20h, 00h, 04h, 08h, 12h)
 *  - Altitude axis (30°, 60°, 90°) with realistic solar twilight & night color bands
 *  - Smooth altitude curve (muted gray in daytime, bright white in twilight/night)
 *  - Culmination transit peak marker + time pill & live/scrubbed vertical dashed line + green dot
 *  - Full touch/pointer scrubbing to preview any time of night
 */

import { clamp, DEG2RAD } from "./astro.js";

function formatHHMM(date) {
  const h = String(date.getHours()).padStart(2, "0");
  const m = String(date.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

/** Map solar altitude (deg) to realistic sky-band RGB color */
function twilightBandColor(sunAlt, nightVision) {
  if (nightVision) {
    if (sunAlt <= -18) return "rgb(14, 2, 2)";
    if (sunAlt <= -6) {
      const t = (sunAlt + 18) / 12;
      return `rgb(${Math.round(14 + 32 * t)}, 4, 4)`;
    }
    if (sunAlt <= 1) {
      const t = (sunAlt + 6) / 7;
      return `rgb(${Math.round(46 + 44 * t)}, ${Math.round(4 + 12 * t)}, 4)`;
    }
    return "rgb(34, 8, 8)";
  }

  if (sunAlt <= -18) {
    return "rgb(11, 13, 19)"; // Astronomical night
  }
  if (sunAlt <= -8) {
    // Nautical / astronomical twilight: deep cobalt blue
    const t = (sunAlt + 18) / 10;
    const r = Math.round(11 + 14 * t);
    const g = Math.round(13 + 38 * t);
    const b = Math.round(19 + 96 * t);
    return `rgb(${r},${g},${b})`;
  }
  if (sunAlt <= -1) {
    // Civil twilight: blue transitioning into warm sunset gold/amber
    const t = (sunAlt + 8) / 7;
    const r = Math.round(25 + 135 * t);
    const g = Math.round(51 + 52 * t);
    const b = Math.round(115 - 88 * t);
    return `rgb(${r},${g},${b})`;
  }
  if (sunAlt <= 4) {
    // Golden horizon fading into daytime dark slate
    const t = (sunAlt + 1) / 5;
    const r = Math.round(160 - 124 * t);
    const g = Math.round(103 - 65 * t);
    const b = Math.round(27 + 16 * t);
    return `rgb(${r},${g},${b})`;
  }
  return "rgb(35, 38, 45)"; // Daytime neutral slate
}

/** Draw a crisp miniature navigation arrow rotated to azimuth (0° = pointing straight up/North) */
function drawDirectionArrow(ctx, cx, cy, azDeg, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(azDeg * DEG2RAD);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -6.2);
  ctx.lineTo(4.6, 5.2);
  ctx.lineTo(0, 2.5);
  ctx.lineTo(-4.6, 5.2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export class VisibilityChartRenderer {
  constructor(canvas, onScrub = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onScrub = onScrub;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.lastProfile = null;
    this.lastPlot = null;
    this.scrubMs = null;
    this.isScrubbing = false;

    this._bindInteractions();
  }

  _bindInteractions() {
    if (!this.canvas || typeof this.canvas.addEventListener !== "function") return;

    const updateFromClientX = (clientX) => {
      if (!this.lastProfile || !this.lastPlot) return;
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const frac = clamp((x - this.lastPlot.left) / Math.max(1, this.lastPlot.width), 0, 1);
      const tMs = Math.round(this.lastProfile.startMs + frac * (this.lastProfile.endMs - this.lastProfile.startMs));
      this.scrubMs = tMs;
      if (this.onScrub) {
        const sample = this._sampleAt(tMs);
        this.onScrub(sample);
      }
    };

    this.canvas.addEventListener("pointerdown", (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      this.isScrubbing = true;
      updateFromClientX(e.clientX);
    });

    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.isScrubbing) return;
      updateFromClientX(e.clientX);
    });

    const end = () => {
      this.isScrubbing = false;
    };
    this.canvas.addEventListener("pointerup", end);
    this.canvas.addEventListener("pointercancel", end);
  }

  resetScrub() {
    this.scrubMs = null;
    this.isScrubbing = false;
  }

  /** Linearly interpolate (alt, az, sunAlt) at any timestamp inside lastProfile */
  _sampleAt(tMs) {
    const prof = this.lastProfile;
    if (!prof || !prof.points.length) return null;
    const frac = clamp((tMs - prof.startMs) / (prof.endMs - prof.startMs), 0, 1);
    const fIdx = frac * (prof.points.length - 1);
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(prof.points.length - 1, i0 + 1);
    const t = fIdx - i0;
    const p0 = prof.points[i0];
    const p1 = prof.points[i1];

    const alt = p0.alt + (p1.alt - p0.alt) * t;
    let dAz = ((p1.az - p0.az + 540) % 360) - 180;
    let az = (p0.az + dAz * t) % 360;
    if (az < 0) az += 360;
    const sunAlt = p0.sunAlt + (p1.sunAlt - p0.sunAlt) * t;
    return { tMs, date: new Date(tMs), alt, az, sunAlt };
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

  /** Render the 24-hour visibility graph */
  render({ profile, activeDateMs, nightVision = false }) {
    this.lastProfile = profile;
    this.resize();
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;

    const padL = 8;
    const padR = 36;
    const arrowH = 28;
    const padT = 6;
    const padB = 22;
    const plotLeft = padL;
    const plotTop = padT + arrowH;
    const plotW = Math.max(80, W - padL - padR);
    const plotH = Math.max(70, H - plotTop - padB);
    this.lastPlot = { left: plotLeft, top: plotTop, width: plotW, height: plotH };

    const timeToX = (tMs) => plotLeft + clamp((tMs - profile.startMs) / (profile.endMs - profile.startMs), 0, 1) * plotW;
    const altToY = (alt) => plotTop + (1 - clamp(alt, 0, 90) / 90) * plotH;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Card canvas background
    ctx.fillStyle = nightVision ? "#120202" : "#141821";
    ctx.fillRect(0, 0, W, H);

    // 2. Top compass direction arrow bar
    const slotW = plotW / 12;
    ctx.strokeStyle = nightVision ? "rgba(220, 48, 48, 0.2)" : "rgba(148, 163, 184, 0.16)";
    ctx.lineWidth = 1;
    ctx.strokeRect(plotLeft, padT, plotW, arrowH);

    for (let s = 0; s < 12; s++) {
      const sx = plotLeft + s * slotW;
      if (s > 0) {
        ctx.beginPath();
        ctx.moveTo(sx, padT);
        ctx.lineTo(sx, padT + arrowH);
        ctx.stroke();
      }
      const arrow = profile.hourlyArrows[s];
      const acx = sx + slotW * 0.5;
      const acy = padT + arrowH * 0.5;
      if (arrow && arrow.az != null) {
        drawDirectionArrow(ctx, acx, acy, arrow.az, nightVision ? "#ff6b6b" : "#cbd5e1");
      } else {
        ctx.strokeStyle = nightVision ? "rgba(220, 60, 60, 0.45)" : "rgba(148, 163, 184, 0.45)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(acx - 4.5, acy);
        ctx.lineTo(acx + 4.5, acy);
        ctx.stroke();
        ctx.lineWidth = 1;
        ctx.strokeStyle = nightVision ? "rgba(220, 48, 48, 0.2)" : "rgba(148, 163, 184, 0.16)";
      }
    }

    // 3. Twilight & Night color-banded plot background
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotLeft, plotTop, plotW, plotH);
    ctx.clip();

    const cols = 96;
    const colW = plotW / cols;
    for (let i = 0; i < cols; i++) {
      const sAlt = (profile.points[i].sunAlt + profile.points[i + 1].sunAlt) * 0.5;
      ctx.fillStyle = twilightBandColor(sAlt, nightVision);
      ctx.fillRect(plotLeft + i * colW, plotTop, colW + 0.8, plotH);
    }

    // Highlight best dark-sky observing window subtly along bottom band
    if (profile.bestWindow) {
      const bx0 = timeToX(profile.bestWindow.startMs);
      const bx1 = timeToX(profile.bestWindow.endMs);
      ctx.fillStyle = nightVision ? "rgba(239, 68, 68, 0.14)" : "rgba(74, 222, 128, 0.10)";
      ctx.fillRect(bx0, plotTop, Math.max(2, bx1 - bx0), plotH);
    }

    // 4. Horizontal Altitude Gridlines (30°, 60°, 90°) & Vertical 4-Hour Gridlines
    ctx.strokeStyle = nightVision ? "rgba(220, 48, 48, 0.22)" : "rgba(148, 163, 184, 0.18)";
    ctx.lineWidth = 0.8;
    for (const altTick of [30, 60]) {
      const y = altToY(altTick);
      ctx.beginPath();
      ctx.moveTo(plotLeft, y);
      ctx.lineTo(plotLeft + plotW, y);
      ctx.stroke();
    }

    ctx.setLineDash([2, 3]);
    for (let h = 2; h < 24; h += 2) {
      const x = plotLeft + (h / 24) * plotW;
      ctx.beginPath();
      ctx.moveTo(x, plotTop);
      ctx.lineTo(x, plotTop + plotH);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 5. Altitude Curve (daytime muted gray, twilight/night bright crisp white)
    ctx.lineWidth = 2.8;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let i = 1; i < profile.points.length; i++) {
      const p0 = profile.points[i - 1];
      const p1 = profile.points[i];
      if (p0.alt < 0 && p1.alt < 0) continue;

      let x0 = timeToX(p0.tMs);
      let y0 = altToY(p0.alt);
      let x1 = timeToX(p1.tMs);
      let y1 = altToY(p1.alt);

      // Clip segment cleanly at 0° horizon
      if (p0.alt < 0 && p1.alt >= 0) {
        const frac = -p0.alt / (p1.alt - p0.alt);
        x0 = x0 + (x1 - x0) * frac;
        y0 = altToY(0);
      } else if (p0.alt >= 0 && p1.alt < 0) {
        const frac = p0.alt / (p0.alt - p1.alt);
        x1 = x0 + (x1 - x0) * frac;
        y1 = altToY(0);
      }

      const midSun = (p0.sunAlt + p1.sunAlt) * 0.5;
      const isNight = midSun <= -4;
      if (nightVision) {
        ctx.strokeStyle = isNight ? "#ff5c5c" : "rgba(185, 56, 56, 0.55)";
      } else {
        ctx.strokeStyle = isNight ? "#ffffff" : "rgba(148, 163, 184, 0.65)";
      }
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }

    // 6. Transit (Culmination) Peak Dot + Time Pill
    if (profile.transitAlt > 0) {
      const tx = timeToX(profile.transitTime.getTime());
      const ty = altToY(profile.transitAlt);

      ctx.fillStyle = nightVision ? "#ff8888" : "#f8fafc";
      ctx.strokeStyle = "#0b0e14";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tx, ty, 4.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const pillTxt = formatHHMM(profile.transitTime);
      ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, sans-serif";
      const pw = ctx.measureText(pillTxt).width + 12;
      const px = clamp(tx - pw * 0.5, plotLeft + 3, plotLeft + plotW - pw - 3);
      const py = ty + 9 < plotTop + plotH - 20 ? ty + 9 : ty - 25;

      ctx.fillStyle = nightVision ? "rgba(38, 6, 6, 0.9)" : "rgba(32, 38, 48, 0.92)";
      ctx.strokeStyle = nightVision ? "rgba(239, 68, 68, 0.45)" : "rgba(148, 163, 184, 0.32)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") ctx.roundRect(px, py, pw, 18, 9);
      else ctx.rect(px, py, pw, 18);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = nightVision ? "#ff8888" : "#e2e8f0";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(pillTxt, px + pw * 0.5, py + 9.5);
    }

    // 7. Active / Scrubbed Time Vertical Dashed Line + Emerald Dot
    const markMs = this.scrubMs != null ? this.scrubMs : activeDateMs;
    if (markMs >= profile.startMs && markMs <= profile.endMs) {
      const mx = timeToX(markMs);
      ctx.strokeStyle = nightVision ? "rgba(255, 110, 110, 0.72)" : "rgba(226, 232, 240, 0.65)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(mx, plotTop);
      ctx.lineTo(mx, plotTop + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      const sample = this._sampleAt(markMs);
      if (sample && sample.alt >= 0) {
        const my = altToY(sample.alt);
        ctx.fillStyle = nightVision ? "#ff3b3b" : "#4ade80";
        ctx.strokeStyle = "#0b0e14";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(mx, my, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.restore(); // unclip plot area

    // Plot outer border
    ctx.strokeStyle = nightVision ? "rgba(220, 48, 48, 0.28)" : "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1;
    ctx.strokeRect(plotLeft, plotTop, plotW, plotH);

    // 8. Right Y-axis altitude labels (30°, 60°, 90°)
    ctx.fillStyle = nightVision ? "#b93838" : "#94a3b8";
    ctx.font = "500 10px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const altTick of [30, 60, 90]) {
      const y = altTick === 90 ? plotTop + 6 : altToY(altTick);
      ctx.fillText(`${altTick}°`, plotLeft + plotW + 6, y);
    }

    // 9. Bottom X-axis 4-hour time labels (12h, 16h, 20h, 00h, 04h, 08h, 12h)
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const startHour = new Date(profile.startMs).getHours();
    for (let h = 0; h <= 24; h += 4) {
      const x = plotLeft + (h / 24) * plotW;
      const hr = (startHour + h) % 24;
      const lbl = `${String(hr).padStart(2, "0")}h`;
      const cx = h === 0 ? plotLeft + 10 : h === 24 ? plotLeft + plotW - 10 : x;
      ctx.fillText(lbl, cx, plotTop + plotH + 5);
    }

    ctx.restore();
  }
}
