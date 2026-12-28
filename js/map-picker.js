/**
 * js/map-picker.js — Zero-Dependency Interactive Web Mercator Stargazing Map Picker.
 *
 * Features:
 *  - Smooth 1-finger pan, 2-finger pinch zoom, desktop wheel zoom, and tap-to-pick pin
 *  - High-DPI dark cartographic tiles (CartoDB Dark Matter) with automatic offline graticule fallback
 *  - Displays curated HK & Global stargazing presets as tappable pins
 *  - Live offline Bortle light-pollution estimation on every tap
 */

import { clamp } from "./astro.js";
import { estimateBortleOffline, PRESET_LOCATIONS } from "./light-pollution.js";

const TILE_SIZE = 256;
const MIN_ZOOM = 2;
const MAX_ZOOM = 16;

/** Convert WGS84 (lat, lon) to Web Mercator world pixel coordinates at given zoom */
export function latLonToWorldPx(lat, lon, zoom) {
  const clampedLat = clamp(lat, -85.0511, 85.0511);
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * scale;
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/** Inverse Web Mercator world pixel coordinates back to WGS84 (lat, lon) */
export function worldPxToLatLon(wx, wy, zoom) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lon = ((wx / scale) * 360 - 180 + 540) % 360 - 180;
  const n = Math.PI - (2 * Math.PI * wy) / scale;
  const lat = clamp((180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), -85.0511, 85.0511);
  return { lat, lon };
}

export class LocationMapPicker {
  constructor(canvas, { onSelect } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onSelect = onSelect || (() => {});

    this.centerLat = 22.345;
    this.centerLon = 114.175;
    this.zoom = 10.6;
    this.selectedLat = 22.3578;
    this.selectedLon = 114.3745;
    this.selectedName = "";
    this.nightVision = false;

    this.width = 320;
    this.height = 280;
    this.dpr = 1;

    this.tileCache = new Map();
    this.tileFailedCount = 0;
    this.tileLoadedCount = 0;
    this.rafPending = false;

    this._bindGestures();
  }

  setNightVision(flag) {
    this.nightVision = Boolean(flag);
    this.scheduleRender();
  }

  setLocation(lat, lon, name = "", zoom = null) {
    this.selectedLat = clamp(lat, -85, 85);
    this.selectedLon = lon;
    this.selectedName = name || "";
    this.centerLat = this.selectedLat;
    this.centerLon = this.selectedLon;
    if (typeof zoom === "number") {
      this.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    }
    this.scheduleRender();
  }

  zoomBy(delta) {
    this.zoom = clamp(this.zoom + delta, MIN_ZOOM, MAX_ZOOM);
    this.scheduleRender();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = rect.width;
    this.height = rect.height;
    const tw = Math.round(this.width * this.dpr);
    const th = Math.round(this.height * this.dpr);
    if (this.canvas.width !== tw || this.canvas.height !== th) {
      this.canvas.width = tw;
      this.canvas.height = th;
    }
  }

  scheduleRender() {
    if (this.rafPending) return;
    this.rafPending = true;
    requestAnimationFrame(() => {
      this.rafPending = false;
      this.render();
    });
  }

  _latLonToScreen(lat, lon) {
    const c = latLonToWorldPx(this.centerLat, this.centerLon, this.zoom);
    const p = latLonToWorldPx(lat, lon, this.zoom);
    return {
      x: this.width * 0.5 + (p.x - c.x),
      y: this.height * 0.5 + (p.y - c.y),
    };
  }

  _screenToLatLon(sx, sy) {
    const c = latLonToWorldPx(this.centerLat, this.centerLon, this.zoom);
    return worldPxToLatLon(c.x + (sx - this.width * 0.5), c.y + (sy - this.height * 0.5), this.zoom);
  }

  _getTile(z, tx, ty) {
    const maxTile = Math.pow(2, z);
    if (ty < 0 || ty >= maxTile) return null;
    const wrappedX = ((tx % maxTile) + maxTile) % maxTile;
    const key = `${z}/${wrappedX}/${ty}`;
    const existing = this.tileCache.get(key);
    if (existing) return existing;

    // Limit memory footprint
    if (this.tileCache.size > 160) {
      const oldestKey = this.tileCache.keys().next().value;
      this.tileCache.delete(oldestKey);
    }

    const sub = ["a", "b", "c", "d"][(wrappedX + ty) % 4];
    const retina = this.dpr > 1.25 ? "@2x" : "";
    const entry = { img: new Image(), status: "loading" };
    entry.img.crossOrigin = "anonymous";
    entry.img.onload = () => {
      entry.status = "ok";
      this.tileLoadedCount++;
      this.scheduleRender();
    };
    entry.img.onerror = () => {
      entry.status = "error";
      this.tileFailedCount++;
      this.scheduleRender();
    };
    entry.img.src = `https://${sub}.basemaps.cartocdn.com/dark_all/${z}/${wrappedX}/${ty}${retina}.png`;
    this.tileCache.set(key, entry);
    return entry;
  }

  _bindGestures() {
    const pointers = new Map();
    let dragStart = null;
    let moved = false;
    let pinchStartDist = 0;
    let pinchStartZoom = this.zoom;

    this.canvas.addEventListener("pointerdown", (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = false;
      if (pointers.size === 1) {
        dragStart = {
          x: e.clientX,
          y: e.clientY,
          world: latLonToWorldPx(this.centerLat, this.centerLon, this.zoom),
        };
      } else if (pointers.size === 2) {
        const pts = [...pointers.values()];
        pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        pinchStartZoom = this.zoom;
      }
    });

    this.canvas.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 2 && pinchStartDist > 12) {
        moved = true;
        const pts = [...pointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        this.zoom = clamp(pinchStartZoom + Math.log2(dist / pinchStartDist), MIN_ZOOM, MAX_ZOOM);
        this.scheduleRender();
        return;
      }

      if (pointers.size === 1 && dragStart) {
        const dx = e.clientX - dragStart.x;
        const dy = e.clientY - dragStart.y;
        if (Math.hypot(dx, dy) > 6) moved = true;
        if (!moved) return;
        const next = worldPxToLatLon(dragStart.world.x - dx, dragStart.world.y - dy, this.zoom);
        this.centerLat = next.lat;
        this.centerLon = next.lon;
        this.scheduleRender();
      }
    });

    const onUp = (e) => {
      const wasSingle = pointers.size === 1;
      pointers.delete(e.pointerId);
      if (wasSingle && !moved && dragStart) {
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        this._handleTap(sx, sy);
      }
      if (pointers.size === 0) dragStart = null;
    };

    this.canvas.addEventListener("pointerup", onUp);
    this.canvas.addEventListener("pointercancel", onUp);

    this.canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.zoomBy(e.deltaY < 0 ? 0.6 : -0.6);
    }, { passive: false });
  }

  _handleTap(sx, sy) {
    // Snap to a nearby curated stargazing preset if tapped within 18px
    let snapped = null;
    let bestDist = 18;
    for (const loc of PRESET_LOCATIONS) {
      const sp = this._latLonToScreen(loc.lat, loc.lon);
      const d = Math.hypot(sp.x - sx, sp.y - sy);
      if (d < bestDist) {
        bestDist = d;
        snapped = loc;
      }
    }

    if (snapped) {
      this.selectedLat = snapped.lat;
      this.selectedLon = snapped.lon;
      this.selectedName = snapped.name;
    } else {
      const pt = this._screenToLatLon(sx, sy);
      this.selectedLat = pt.lat;
      this.selectedLon = pt.lon;
      const est = estimateBortleOffline(pt.lat, pt.lon);
      this.selectedName = est.nearestName && est.nearestDistKm < 8
        ? `自點位置（${est.nearestName}附近）`
        : `地圖自點 (${pt.lat.toFixed(2)}°, ${pt.lon.toFixed(2)}°)`;
    }

    const est = estimateBortleOffline(this.selectedLat, this.selectedLon);
    this.scheduleRender();
    this.onSelect({
      lat: this.selectedLat,
      lon: this.selectedLon,
      name: this.selectedName,
      bortle: est.bortle,
      nearestName: est.nearestName,
      snappedPreset: Boolean(snapped),
    });
  }

  render() {
    this.resize();
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    if (W < 10 || H < 10) return;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Deep night background
    ctx.fillStyle = this.nightVision ? "#120303" : "#0b1120";
    ctx.fillRect(0, 0, W, H);

    // 2. Slippy Map Tiles (integer zoom layer smoothly scaled to fractional zoom)
    const tileZ = clamp(Math.round(this.zoom), MIN_ZOOM, MAX_ZOOM);
    const scaleFactor = Math.pow(2, this.zoom - tileZ);
    const drawTileSize = TILE_SIZE * scaleFactor;
    const centerWorld = latLonToWorldPx(this.centerLat, this.centerLon, tileZ);
    const halfW = W / (2 * scaleFactor);
    const halfH = H / (2 * scaleFactor);

    const minTx = Math.floor((centerWorld.x - halfW) / TILE_SIZE);
    const maxTx = Math.floor((centerWorld.x + halfW) / TILE_SIZE);
    const minTy = Math.floor((centerWorld.y - halfH) / TILE_SIZE);
    const maxTy = Math.floor((centerWorld.y + halfH) / TILE_SIZE);

    let drewAnyTile = false;
    ctx.save();
    if (this.nightVision) {
      ctx.filter = "sepia(1) hue-rotate(-55deg) saturate(3) brightness(0.55)";
    }
    for (let tx = minTx; tx <= maxTx; tx++) {
      for (let ty = minTy; ty <= maxTy; ty++) {
        const entry = this._getTile(tileZ, tx, ty);
        if (entry && entry.status === "ok") {
          const dx = W * 0.5 + (tx * TILE_SIZE - centerWorld.x) * scaleFactor;
          const dy = H * 0.5 + (ty * TILE_SIZE - centerWorld.y) * scaleFactor;
          ctx.drawImage(entry.img, dx, dy, drawTileSize + 0.6, drawTileSize + 0.6);
          drewAnyTile = true;
        }
      }
    }
    ctx.restore();

    // 3. Offline / Loading fallback cartographic graticule
    if (!drewAnyTile) {
      this._drawOfflineGrid(ctx, W, H);
    }

    // 4. Curated Stargazing Hotspot Pins
    const placedLabels = [];
    ctx.font = "600 10px -apple-system, BlinkMacSystemFont, 'PingFang TC', sans-serif";
    ctx.textBaseline = "middle";
    for (const loc of PRESET_LOCATIONS) {
      const sp = this._latLonToScreen(loc.lat, loc.lon);
      if (sp.x < -20 || sp.x > W + 20 || sp.y < -20 || sp.y > H + 20) continue;

      ctx.fillStyle = this.nightVision ? "rgba(239, 68, 68, 0.85)" : "rgba(52, 211, 153, 0.9)";
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(4, 7, 17, 0.9)";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      if (this.zoom >= 9.2 || loc.group.includes("海外")) {
        if (!placedLabels.some((q) => Math.abs(q.x - sp.x) < 62 && Math.abs(q.y - sp.y) < 16)) {
          placedLabels.push(sp);
          ctx.fillStyle = this.nightVision ? "rgba(255, 170, 170, 0.9)" : "rgba(226, 240, 255, 0.92)";
          ctx.fillText(loc.name, sp.x + 7, sp.y);
        }
      }
    }

    // 5. Active Selected Pin (Crisp Pulsing Target Drop)
    const sel = this._latLonToScreen(this.selectedLat, this.selectedLon);
    if (sel.x >= -30 && sel.x <= W + 30 && sel.y >= -30 && sel.y <= H + 30) {
      const pinColor = this.nightVision ? "#ff4d4d" : "#38bdf8";
      ctx.fillStyle = this.nightVision ? "rgba(255, 77, 77, 0.24)" : "rgba(56, 189, 248, 0.24)";
      ctx.beginPath();
      ctx.arc(sel.x, sel.y, 14, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pinColor;
      ctx.beginPath();
      ctx.arc(sel.x, sel.y, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 6. Attribution / Offline Badge
    ctx.font = "500 9.5px -apple-system, sans-serif";
    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(200, 215, 240, 0.6)";
    ctx.fillText(
      drewAnyTile ? "© OpenStreetMap · CARTO" : "離線格網模式（可照常點擊選址）",
      W - 8,
      H - 8
    );
    ctx.textAlign = "left";

    ctx.restore();
  }

  _drawOfflineGrid(ctx, W, H) {
    const stepDeg = this.zoom >= 11 ? 0.05 : this.zoom >= 9 ? 0.2 : this.zoom >= 6 ? 2 : 15;
    const tl = this._screenToLatLon(0, 0);
    const br = this._screenToLatLon(W, H);
    const minLat = Math.floor(br.lat / stepDeg) * stepDeg;
    const maxLat = Math.ceil(tl.lat / stepDeg) * stepDeg;
    const minLon = Math.floor(tl.lon / stepDeg) * stepDeg;
    const maxLon = Math.ceil(br.lon / stepDeg) * stepDeg;

    ctx.strokeStyle = this.nightVision ? "rgba(180, 40, 40, 0.22)" : "rgba(120, 160, 220, 0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let lat = minLat; lat <= maxLat; lat += stepDeg) {
      const p = this._latLonToScreen(lat, this.centerLon);
      ctx.moveTo(0, p.y);
      ctx.lineTo(W, p.y);
    }
    for (let lon = minLon; lon <= maxLon; lon += stepDeg) {
      const p = this._latLonToScreen(this.centerLat, lon);
      ctx.moveTo(p.x, 0);
      ctx.lineTo(p.x, H);
    }
    ctx.stroke();
  }
}
