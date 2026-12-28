/**
 * js/comets.js — Offline Comet Orbital Propagator (Elliptical, Parabolic & Hyperbolic)
 * following Jean Meeus "Astronomical Algorithms" Chapters 33–35.
 *
 * Source elements: IAU Minor Planet Center (MPC) CometEls.txt (J2000.0 heliocentric ecliptic).
 */

import {
  angularSeparationDeg,
  clamp,
  dateToJD,
  DEG2RAD,
  lstDeg,
  normDeg,
  RAD2DEG,
  raDecToAltAz,
} from "./astro.js";

// Gaussian gravitational constant k (rad / day)
const K_GAUSS = 0.01720209895;
const OBLIQUITY_J2000_RAD = 23.4392911 * DEG2RAD;

/** Compute Earth heliocentric J2000 ecliptic rectangular coordinates (AU) for Julian Date jd */
export function computeEarthHeliocentricEcl(jd) {
  const T = (jd - 2451545.0) / 36525.0;
  // Mean longitude & mean anomaly of Sun (Meeus Ch. 25, accurate to ~0.01°)
  const L0 = normDeg(280.46646 + 36000.76983 * T + 0.0003032 * T * T);
  const M = normDeg(357.52911 + 35999.05029 * T - 0.0001537 * T * T);
  const Mrad = M * DEG2RAD;
  const e = 0.016708634 - 0.000042037 * T - 0.0000001267 * T * T;

  const C =
    (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(Mrad) +
    (0.019993 - 0.000101 * T) * Math.sin(2 * Mrad) +
    0.000289 * Math.sin(3 * Mrad);

  const sunTrueLonDeg = normDeg(L0 + C);
  const nuRad = (M + C) * DEG2RAD;
  const R = (1.000001018 * (1 - e * e)) / (1 + e * Math.cos(nuRad));

  // Precess from mean equinox of date back to J2000 (~1.396°/century)
  const lonJ2000Rad = normDeg(sunTrueLonDeg - 1.396971 * T) * DEG2RAD;
  // Earth heliocentric longitude = Sun geocentric longitude + 180°
  const earthLon = lonJ2000Rad + Math.PI;
  return {
    x: R * Math.cos(earthLon),
    y: R * Math.sin(earthLon),
    z: 0,
    sunLonRad: lonJ2000Rad,
    R,
  };
}

/**
 * Solve true anomaly nu (rad) & heliocentric distance r (AU) for ANY conic orbit:
 *  - Elliptical (e < 0.9999)
 *  - Parabolic / near-parabolic (0.9999 <= e <= 1.0001, Barker equation)
 *  - Hyperbolic (e > 1.0001)
 */
export function solveCometOrbit(comet, jd) {
  const q = comet.q;
  const e = comet.e;
  const dt = jd - comet.tPeriJD; // days since perihelion

  if (Math.abs(1 - e) <= 1e-4) {
    // Parabolic orbit (Meeus Ch. 34, Barker's equation: s^3 + 3s = 2W)
    const W = (0.03649116245 / (q * Math.sqrt(q))) * dt;
    // Exact real root of s^3 + 3s - 2W = 0 via Cardano / sinh
    const c = Math.cbrt(W + Math.sqrt(W * W + 1));
    const s = c - 1 / c;
    const nu = 2 * Math.atan(s);
    const r = q * (1 + s * s);
    return { r, nu };
  }

  if (e < 1) {
    // Elliptical orbit (Meeus Ch. 30 / 33)
    const a = q / (1 - e);
    const n = K_GAUSS / Math.pow(a, 1.5); // rad/day
    let M = (n * dt) % (2 * Math.PI);
    if (M > Math.PI) M -= 2 * Math.PI;
    if (M < -Math.PI) M += 2 * Math.PI;

    // Solve E - e*sin(E) = M via Newton-Raphson (robust even for e ~ 0.998)
    let E = e > 0.8 ? Math.sign(M || 1) * Math.PI * 0.75 : M + e * Math.sin(M);
    for (let i = 0; i < 32; i++) {
      const f = E - e * Math.sin(E) - M;
      const fp = 1 - e * Math.cos(E);
      const dE = f / fp;
      E -= dE;
      if (Math.abs(dE) < 1e-11) break;
    }
    const cosE = Math.cos(E);
    const sinE = Math.sin(E);
    const nu = Math.atan2(Math.sqrt(1 - e * e) * sinE, cosE - e);
    const r = a * (1 - e * cosE);
    return { r, nu };
  }

  // Hyperbolic orbit (e > 1): e*sinh(H) - H = M_h
  const aAbs = q / (e - 1);
  const Mh = (K_GAUSS / Math.pow(aAbs, 1.5)) * dt;
  let H = Math.asinh(Mh / e);
  for (let i = 0; i < 32; i++) {
    const f = e * Math.sinh(H) - H - Mh;
    const fp = e * Math.cosh(H) - 1;
    const dH = f / fp;
    H -= dH;
    if (Math.abs(dH) < 1e-11) break;
  }
  const nu = 2 * Math.atan(Math.sqrt((e + 1) / (e - 1)) * Math.tanh(H * 0.5));
  const r = aAbs * (e * Math.cosh(H) - 1);
  return { r, nu };
}

/**
 * Compute full geocentric & topocentric position, predicted magnitude & anti-solar tail direction.
 */
export function computeCometPosition(comet, date, latDeg, lonDeg, earthCache = null, lstCache = null) {
  const jd = dateToJD(date);
  const { r, nu } = solveCometOrbit(comet, jd);
  if (!Number.isFinite(r) || r <= 0.001) return null;

  const omega = comet.omega * DEG2RAD;
  const node = comet.node * DEG2RAD;
  const inc = comet.inc * DEG2RAD;
  const u = omega + nu;

  const cosO = Math.cos(node), sinO = Math.sin(node);
  const cosU = Math.cos(u), sinU = Math.sin(u);
  const cosI = Math.cos(inc), sinI = Math.sin(inc);

  // Heliocentric ecliptic J2000 rectangular coordinates (AU)
  const xh = r * (cosO * cosU - sinO * sinU * cosI);
  const yh = r * (sinO * cosU + cosO * sinU * cosI);
  const zh = r * (sinU * sinI);

  const earth = earthCache || computeEarthHeliocentricEcl(jd);

  // Geocentric ecliptic J2000 rectangular coordinates
  const xg = xh - earth.x;
  const yg = yh - earth.y;
  const zg = zh - earth.z;
  const deltaAU = Math.hypot(xg, yg, zg);
  if (!Number.isFinite(deltaAU) || deltaAU < 1e-5) return null;

  // Rotate J2000 ecliptic -> equatorial
  const cosEps = Math.cos(OBLIQUITY_J2000_RAD);
  const sinEps = Math.sin(OBLIQUITY_J2000_RAD);
  const xEq = xg;
  const yEq = yg * cosEps - zg * sinEps;
  const zEq = yg * sinEps + zg * cosEps;

  const ra = normDeg(Math.atan2(yEq, xEq) * RAD2DEG);
  const dec = Math.asin(clamp(zEq / deltaAU, -1, 1)) * RAD2DEG;

  // Anti-solar tail tip point (0.04 AU further along heliocentric radius vector away from Sun)
  const tailScale = 0.04 / r;
  const txEcl = xg + xh * tailScale;
  const tyEcl = yg + yh * tailScale;
  const tzEcl = zg + zh * tailScale;
  const tDist = Math.hypot(txEcl, tyEcl, tzEcl) || 1;
  const txEq = txEcl;
  const tyEq = tyEcl * cosEps - tzEcl * sinEps;
  const tzEq = tyEcl * sinEps + tzEcl * cosEps;
  const tailRa = normDeg(Math.atan2(tyEq, txEq) * RAD2DEG);
  const tailDec = Math.asin(clamp(tzEq / tDist, -1, 1)) * RAD2DEG;

  // Sun geocentric RA/Dec for solar elongation
  const sxEcl = -earth.x, syEcl = -earth.y, szEcl = -earth.z;
  const sunRa = normDeg(Math.atan2(syEcl * cosEps - szEcl * sinEps, sxEcl) * RAD2DEG);
  const sunDec = Math.asin(clamp((syEcl * sinEps + szEcl * cosEps) / (earth.R || 1), -1, 1)) * RAD2DEG;
  const elongDeg = angularSeparationDeg(ra, dec, sunRa, sunDec);

  // Standard MPC comet total visual magnitude formula: m1 = H + 5*log10(delta) + 2.5*G*log10(r)
  const H = typeof comet.H === "number" ? comet.H : 12.0;
  const G = typeof comet.G === "number" ? comet.G : 4.0;
  const mag = H + 5 * Math.log10(deltaAU) + 2.5 * G * Math.log10(r);

  const lst = lstCache != null ? lstCache : lstDeg(date, lonDeg);
  const hor = raDecToAltAz(ra, dec, latDeg, lst, true);
  const tailHor = raDecToAltAz(tailRa, tailDec, latDeg, lst, true);

  return {
    id: `comet-${comet.id}`,
    kind: "comet",
    cometId: comet.id,
    comet,
    nameZh: comet.nameZh || comet.nameEn,
    nameEn: comet.nameEn,
    ra,
    dec,
    tailRa,
    tailDec,
    az: hor.az,
    alt: hor.alt,
    tailAz: tailHor.az,
    tailAlt: tailHor.alt,
    rAU: Math.round(r * 1000) / 1000,
    deltaAU: Math.round(deltaAU * 1000) / 1000,
    elongDeg: Math.round(elongDeg * 10) / 10,
    mag: Math.round(mag * 100) / 100,
  };
}

/** Propagate all catalog comets and return brightest / observable ones sorted by magnitude */
export function computeVisibleComets(comets, date, latDeg, lonDeg, { maxMag = 12.5, maxCount = 24, includeIds = [], allowBelowHorizon = false } = {}) {
  if (!Array.isArray(comets) || !comets.length) return [];
  const jd = dateToJD(date);
  const earth = computeEarthHeliocentricEcl(jd);
  const lst = lstDeg(date, lonDeg);
  const includeSet = new Set(includeIds.filter(Boolean));
  const out = [];

  for (const c of comets) {
    const pos = computeCometPosition(c, date, latDeg, lonDeg, earth, lst);
    if (!pos) continue;
    const force = includeSet.has(pos.id);
    if (!force && (pos.mag > maxMag || (!allowBelowHorizon && pos.alt <= -2))) continue;
    out.push(pos);
  }
  out.sort((a, b) => a.mag - b.mag);
  const limited = out.slice(0, maxCount);
  // Ensure forced locked/selected comet is never truncated
  for (const pos of out.slice(maxCount)) {
    if (includeSet.has(pos.id)) limited.push(pos);
  }
  return limited;
}

/** Compute 60-day equatorial sky path (-daysBack..+daysForward) for a locked comet */
export function computeCometPath(comet, date, daysBack = 30, daysForward = 30, stepDays = 3) {
  const baseMs = date.getTime();
  const points = [];
  for (let d = -daysBack; d <= daysForward; d += stepDays) {
    const dt = new Date(baseMs + d * 86400000);
    const jd = dateToJD(dt);
    const earth = computeEarthHeliocentricEcl(jd);
    const pos = computeCometPosition(comet, dt, 0, 0, earth, 0);
    if (!pos) continue;
    points.push({
      dayOffset: d,
      label: d === 0 ? "今日" : `${dt.getMonth() + 1}/${dt.getDate()}`,
      ra: pos.ra,
      dec: pos.dec,
      mag: pos.mag,
    });
  }
  return { cometId: comet.id, nameZh: comet.nameZh, points };
}
