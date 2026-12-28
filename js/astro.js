/**
 * js/astro.js — Astronomical coordinate transforms, timekeeping, and solar system ephemerides.
 * Pure ES module, zero external dependencies.
 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function normDeg(deg) {
  let r = deg % 360;
  if (r < 0) r += 360;
  return r;
}

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/** Convert JS Date (UTC) to Julian Date */
export function dateToJD(date) {
  return date.getTime() / 86400000 + 2440587.5;
}

/** Days since J2000.0 (2000-01-01 12:00:00 TT/UTC approx) */
export function daysSinceJ2000(date) {
  return dateToJD(date) - 2451545.0;
}

/** Greenwich Mean Sidereal Time in degrees (0..360) */
export function gmstDeg(date) {
  const jd = dateToJD(date);
  const d = jd - 2451545.0;
  const T = d / 36525.0;
  const gmst = 280.46061837 + 360.98564736629 * d + 0.000387933 * T * T - (T * T * T) / 38710000;
  return normDeg(gmst);
}

/** Local Sidereal Time in degrees (0..360), East longitude positive */
export function lstDeg(date, lonDeg) {
  return normDeg(gmstDeg(date) + lonDeg);
}

/**
 * Saemundsson atmospheric refraction correction (degrees) added to true altitude.
 * Valid near and above horizon.
 */
export function atmosphericRefractionDeg(trueAltDeg) {
  if (trueAltDeg < -2) return 0;
  const h = Math.max(trueAltDeg, -1.0);
  const R = 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * DEG2RAD); // arcminutes
  return Math.max(0, R / 60);
}

/**
 * Convert Equatorial (RA deg, Dec deg) to Horizontal (Az deg clockwise from North, Alt deg).
 * Returns { az, alt, trueAlt }.
 */
export function raDecToAltAz(raDeg, decDeg, latDeg, lstDegrees, applyRefraction = false) {
  const ha = normDeg(lstDegrees - raDeg) * DEG2RAD;
  const dec = decDeg * DEG2RAD;
  const lat = latDeg * DEG2RAD;

  const sinDec = Math.sin(dec);
  const cosDec = Math.cos(dec);
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const cosHa = Math.cos(ha);
  const sinHa = Math.sin(ha);

  const sinAlt = clamp(sinDec * sinLat + cosDec * cosLat * cosHa, -1, 1);
  const trueAlt = Math.asin(sinAlt) * RAD2DEG;

  const y = -cosDec * sinHa;
  const x = sinDec * cosLat - cosDec * sinLat * cosHa;
  const az = normDeg(Math.atan2(y, x) * RAD2DEG);

  const alt = applyRefraction ? trueAlt + atmosphericRefractionDeg(trueAlt) : trueAlt;
  return { az, alt, trueAlt };
}

/**
 * Inverse transform: Horizontal (Az deg clockwise from North, Alt deg) -> Equatorial (RA deg, Dec deg).
 */
export function altAzToRaDec(azDeg, altDeg, latDeg, lstDegrees) {
  const az = azDeg * DEG2RAD;
  const alt = altDeg * DEG2RAD;
  const lat = latDeg * DEG2RAD;

  const sinAlt = Math.sin(alt);
  const cosAlt = Math.cos(alt);
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const cosAz = Math.cos(az);
  const sinAz = Math.sin(az);

  const sinDec = clamp(sinAlt * sinLat + cosAlt * cosLat * cosAz, -1, 1);
  const dec = Math.asin(sinDec) * RAD2DEG;

  const y = -cosAlt * sinAz;
  const x = sinAlt * cosLat - cosAlt * sinLat * cosAz;
  const haDeg = Math.atan2(y, x) * RAD2DEG;
  const ra = normDeg(lstDegrees - haDeg);
  return { ra, dec };
}

/**
 * Parallactic angle q (deg, in (-180, +180]) of celestial point (raDeg, decDeg) at observer (latDeg, lstDegrees).
 * Jean Meeus, Astronomical Algorithms Ch. 14 Eq. 14.1:
 *   tan(q) = sin(H) / (tan(phi)*cos(dec) - sin(dec)*cos(H))
 * Matches clockwise rotation of Celestial North relative to Zenith on screen:
 *   - Rising in East (Northern Hemisphere): negative (Celestial North tilted up-left)
 *   - Setting in West (Northern Hemisphere): positive (Celestial North tilted up-right)
 *   - Southern transit or North-of-zenith culmination: ~180° (Celestial North down)
 */
export function parallacticAngleDeg(raDeg, decDeg, latDeg, lstDegrees) {
  const H = (((lstDegrees - raDeg + 540) % 360) - 180) * DEG2RAD;
  const phi = clamp(latDeg, -89.9, 89.9) * DEG2RAD;
  const dec = clamp(decDeg, -89.9, 89.9) * DEG2RAD;
  const y = Math.sin(H);
  const x = Math.tan(phi) * Math.cos(dec) - Math.sin(dec) * Math.cos(H);
  if (Math.hypot(x, y) < 1e-9) return 0;
  let q = Math.atan2(y, x) * RAD2DEG;
  if (q <= -180) q += 360;
  return q;
}

/**
 * Fast precomputed trigonometric context for converting thousands of stars per frame.
 */
export function createSkyTransform(latDeg, lstDegrees) {
  const lat = latDeg * DEG2RAD;
  return {
    latDeg,
    lstDeg: lstDegrees,
    lstRad: lstDegrees * DEG2RAD,
    sinLat: Math.sin(lat),
    cosLat: Math.cos(lat),
  };
}

/**
 * Convert unit equatorial vector or (ra, dec) quickly using precomputed transform.
 * Writes [azDeg, altDeg] into out array if provided.
 */
export function raDecToAltAzFast(raDeg, decDeg, tf) {
  const ha = tf.lstRad - raDeg * DEG2RAD;
  const dec = decDeg * DEG2RAD;
  const sinDec = Math.sin(dec);
  const cosDec = Math.cos(dec);
  const cosHa = Math.cos(ha);
  const sinAlt = clamp(sinDec * tf.sinLat + cosDec * tf.cosLat * cosHa, -1, 1);
  const alt = Math.asin(sinAlt) * RAD2DEG;
  const y = -cosDec * Math.sin(ha);
  const x = sinDec * tf.cosLat - cosDec * tf.sinLat * cosHa;
  let az = Math.atan2(y, x) * RAD2DEG;
  if (az < 0) az += 360;
  return { az, alt };
}

/** Angular separation in degrees between two spherical points (az1, alt1) and (az2, alt2) */
export function angularSeparationDeg(az1Deg, alt1Deg, az2Deg, alt2Deg) {
  const a1 = alt1Deg * DEG2RAD;
  const a2 = alt2Deg * DEG2RAD;
  const dAz = (az2Deg - az1Deg) * DEG2RAD;
  const cosSep = clamp(
    Math.sin(a1) * Math.sin(a2) + Math.cos(a1) * Math.cos(a2) * Math.cos(dAz),
    -1,
    1
  );
  return Math.acos(cosSep) * RAD2DEG;
}

/** Mean obliquity of the ecliptic in degrees */
function obliquityDeg(d) {
  return 23.4393 - 3.563e-7 * d;
}

/** Solve Kepler's equation E - e*sin(E) = M (radians) */
function solveKepler(Mrad, e) {
  let E = Mrad + e * Math.sin(Mrad) * (1 + e * Math.cos(Mrad));
  for (let i = 0; i < 6; i++) {
    const dE = (E - e * Math.sin(E) - Mrad) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-7) break;
  }
  return E;
}

/** Compute Sun geocentric RA, Dec, ecliptic longitude, distance (AU), and horizontal coords */
export function computeSun(date, latDeg, lonDeg) {
  // Paul Schlyter day number (2000 Jan 0.0 UT = JD 2451543.5)
  const d = dateToJD(date) - 2451543.5;
  const w = normDeg(282.9404 + 4.70935e-5 * d);
  const e = 0.016709 - 1.151e-9 * d;
  const M = normDeg(356.0470 + 0.9856002585 * d);
  const oblecl = obliquityDeg(d);

  const E = solveKepler(M * DEG2RAD, e);
  const xv = Math.cos(E) - e;
  const yv = Math.sin(E) * Math.sqrt(1 - e * e);
  const v = Math.atan2(yv, xv) * RAD2DEG;
  const r = Math.hypot(xv, yv);

  const lonsun = normDeg(v + w);
  const xs = r * Math.cos(lonsun * DEG2RAD);
  const ys = r * Math.sin(lonsun * DEG2RAD);

  const obl = oblecl * DEG2RAD;
  const xe = xs;
  const ye = ys * Math.cos(obl);
  const ze = ys * Math.sin(obl);

  const ra = normDeg(Math.atan2(ye, xe) * RAD2DEG);
  const dec = Math.atan2(ze, Math.hypot(xe, ye)) * RAD2DEG;

  const lst = lstDeg(date, lonDeg);
  const hor = raDecToAltAz(ra, dec, latDeg, lst, true);

  return {
    id: "Sun",
    kind: "sun",
    nameZh: "太陽",
    nameEn: "Sun",
    ra,
    dec,
    lonEcl: lonsun,
    distAU: r,
    mag: -26.74,
    az: hor.az,
    alt: hor.alt,
    trueAlt: hor.trueAlt,
  };
}

/** Traditional Chinese lunar phase name from phase cycle (0 = New Moon, 0.5 = Full Moon) */
export function moonPhaseName(cycle) {
  const c = ((cycle % 1) + 1) % 1;
  if (c < 0.03 || c >= 0.97) return { zh: "新月（朔）", en: "New Moon" };
  if (c < 0.22) return { zh: "蛾眉月", en: "Waxing Crescent" };
  if (c < 0.28) return { zh: "上弦月", en: "First Quarter" };
  if (c < 0.47) return { zh: "盈凸月", en: "Waxing Gibbous" };
  if (c < 0.53) return { zh: "滿月（望）", en: "Full Moon" };
  if (c < 0.72) return { zh: "虧凸月", en: "Waning Gibbous" };
  if (c < 0.78) return { zh: "下弦月", en: "Last Quarter" };
  return { zh: "殘月", en: "Waning Crescent" };
}

/**
 * Compute Moon topocentric RA/Dec, horizontal position, illumination fraction, phase angle, age.
 */
export function computeMoon(date, latDeg, lonDeg, sunObj = null) {
  const sun = sunObj || computeSun(date, latDeg, lonDeg);
  const d = dateToJD(date) - 2451543.5;

  const N = normDeg(125.1228 - 0.0529538083 * d);
  const i = 5.1454;
  const w = normDeg(318.0634 + 0.1643573223 * d);
  const a = 60.2666; // Earth radii
  const e = 0.054900;
  const M = normDeg(115.3654 + 13.0649929509 * d);

  const E = solveKepler(M * DEG2RAD, e);
  const xv = a * (Math.cos(E) - e);
  const yv = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const v = Math.atan2(yv, xv) * RAD2DEG;
  const r = Math.hypot(xv, yv);

  const Nrad = N * DEG2RAD;
  const vwRad = (v + w) * DEG2RAD;
  const irad = i * DEG2RAD;

  const xh = r * (Math.cos(Nrad) * Math.cos(vwRad) - Math.sin(Nrad) * Math.sin(vwRad) * Math.cos(irad));
  const yh = r * (Math.sin(Nrad) * Math.cos(vwRad) + Math.cos(Nrad) * Math.sin(vwRad) * Math.cos(irad));
  const zh = r * (Math.sin(vwRad) * Math.sin(irad));

  let lon = normDeg(Math.atan2(yh, xh) * RAD2DEG);
  let lat = Math.atan2(zh, Math.hypot(xh, yh)) * RAD2DEG;

  // Major lunar perturbations (evection, variation, yearly equation, etc.)
  const Ms = normDeg(356.0470 + 0.9856002585 * d);
  const Ls = sun.lonEcl;
  const Lm = normDeg(N + w + M);
  const D = normDeg(Lm - Ls);
  const F = normDeg(Lm - N);

  lon +=
    -1.274 * Math.sin((M - 2 * D) * DEG2RAD) +
    0.658 * Math.sin(2 * D * DEG2RAD) -
    0.186 * Math.sin(Ms * DEG2RAD) -
    0.059 * Math.sin((2 * M - 2 * D) * DEG2RAD) -
    0.057 * Math.sin((M - 2 * D + Ms) * DEG2RAD) +
    0.053 * Math.sin((M + 2 * D) * DEG2RAD) +
    0.046 * Math.sin((2 * D - Ms) * DEG2RAD) +
    0.041 * Math.sin((M - Ms) * DEG2RAD) -
    0.035 * Math.sin(D * DEG2RAD) -
    0.031 * Math.sin((M + Ms) * DEG2RAD) -
    0.015 * Math.sin((2 * F - 2 * D) * DEG2RAD) +
    0.011 * Math.sin((M - 4 * D) * DEG2RAD);

  lat +=
    -0.173 * Math.sin((F - 2 * D) * DEG2RAD) -
    0.055 * Math.sin((M - F - 2 * D) * DEG2RAD) -
    0.046 * Math.sin((M + F - 2 * D) * DEG2RAD) +
    0.033 * Math.sin((F + 2 * D) * DEG2RAD) +
    0.017 * Math.sin((2 * M + F) * DEG2RAD);

  const rPert =
    r -
    0.58 * Math.cos((M - 2 * D) * DEG2RAD) -
    0.46 * Math.cos(2 * D * DEG2RAD);

  const lonR = lon * DEG2RAD;
  const latR = lat * DEG2RAD;
  const xg = rPert * Math.cos(lonR) * Math.cos(latR);
  const yg = rPert * Math.sin(lonR) * Math.cos(latR);
  const zg = rPert * Math.sin(latR);

  const obl = obliquityDeg(d) * DEG2RAD;
  const xe = xg;
  const ye = yg * Math.cos(obl) - zg * Math.sin(obl);
  const ze = yg * Math.sin(obl) + zg * Math.cos(obl);

  const raGeo = normDeg(Math.atan2(ye, xe) * RAD2DEG);
  const decGeo = Math.atan2(ze, Math.hypot(xe, ye)) * RAD2DEG;

  const lst = lstDeg(date, lonDeg);
  const horGeo = raDecToAltAz(raGeo, decGeo, latDeg, lst, false);

  // Topocentric parallax correction for altitude (~0.95° at horizon)
  const mpar = Math.asin(1 / rPert) * RAD2DEG;
  const trueAlt = horGeo.trueAlt - mpar * Math.cos(horGeo.trueAlt * DEG2RAD);
  const alt = trueAlt + atmosphericRefractionDeg(trueAlt);

  // Phase calculation: elongation from Sun
  const elong = normDeg(lon - sun.lonEcl);
  const phaseAngle = Math.abs(180 - elong); // 0° at Full Moon, 180° at New Moon
  const illumination = (1 + Math.cos(phaseAngle * DEG2RAD)) / 2;
  const cycle = elong / 360; // 0=New, 0.25=FQ, 0.5=Full, 0.75=LQ
  const ageDays = cycle * 29.53059;
  const phaseLabel = moonPhaseName(cycle);

  // Approximate visual magnitude of the Moon (Allen / Krisciunas-Schaefer)
  const mag = -12.73 + 0.026 * phaseAngle + 4e-9 * Math.pow(phaseAngle, 4);

  return {
    id: "Moon",
    kind: "moon",
    nameZh: "月球",
    nameEn: "Moon",
    ra: raGeo,
    dec: decGeo,
    az: horGeo.az,
    alt,
    trueAlt,
    distKm: Math.round(rPert * 6378.14),
    elongation: elong,
    phaseAngle,
    illumination,
    cycle,
    ageDays,
    phaseZh: phaseLabel.zh,
    phaseEn: phaseLabel.en,
    mag,
  };
}

/** Orbital elements for the 5 naked-eye planets (Paul Schlyter / J2000) */
const PLANET_DEFS = [
  {
    id: "Mercury",
    nameZh: "水星",
    nameEn: "Mercury",
    color: "#d4cfc7",
    N: [48.3313, 3.24587e-5],
    i: [7.0047, 5.00e-8],
    w: [29.1241, 1.01444e-5],
    a: [0.387098, 0],
    e: [0.205635, 5.59e-10],
    M: [168.6562, 4.0923344368],
    magFn: (r, R, fv) => -0.36 + 5 * Math.log10(r * R) + 0.027 * fv + 2.2e-13 * Math.pow(fv, 6),
  },
  {
    id: "Venus",
    nameZh: "金星",
    nameEn: "Venus",
    color: "#fff4d2",
    N: [76.6799, 2.46590e-5],
    i: [3.3946, 2.75e-8],
    w: [54.8910, 1.38374e-5],
    a: [0.723330, 0],
    e: [0.006773, -1.302e-9],
    M: [48.0052, 1.6021302244],
    magFn: (r, R, fv) => -4.34 + 5 * Math.log10(r * R) + 0.013 * fv + 4.2e-7 * Math.pow(fv, 3),
  },
  {
    id: "Mars",
    nameZh: "火星",
    nameEn: "Mars",
    color: "#ff9b6a",
    N: [49.5574, 2.11081e-5],
    i: [1.8497, -1.78e-8],
    w: [286.5016, 2.92961e-5],
    a: [1.523688, 0],
    e: [0.093405, 2.516e-9],
    M: [18.6021, 0.5240207766],
    magFn: (r, R, fv) => -1.51 + 5 * Math.log10(r * R) + 0.016 * fv,
  },
  {
    id: "Jupiter",
    nameZh: "木星",
    nameEn: "Jupiter",
    color: "#f5ddb3",
    N: [100.4542, 2.76854e-5],
    i: [1.3030, -1.557e-7],
    w: [273.8777, 1.64505e-5],
    a: [5.20256, 0],
    e: [0.048498, 4.469e-9],
    M: [19.8950, 0.0830853001],
    magFn: (r, R, fv) => -9.25 + 5 * Math.log10(r * R) + 0.014 * fv,
  },
  {
    id: "Saturn",
    nameZh: "土星",
    nameEn: "Saturn",
    color: "#eed699",
    N: [113.6634, 2.38980e-5],
    i: [2.4886, -1.081e-7],
    w: [339.3939, 2.97661e-5],
    a: [9.55475, 0],
    e: [0.055546, -9.499e-9],
    M: [316.9670, 0.0334442282],
    magFn: (r, R, fv) => -9.0 + 5 * Math.log10(r * R) + 0.044 * fv,
  },
];

/** Compute positions and apparent magnitudes of the 5 naked-eye planets */
export function computePlanets(date, latDeg, lonDeg, sunObj = null) {
  const sun = sunObj || computeSun(date, latDeg, lonDeg);
  const d = dateToJD(date) - 2451543.5;
  const obl = obliquityDeg(d) * DEG2RAD;
  const lst = lstDeg(date, lonDeg);

  // Sun geocentric ecliptic rectangular coords (xs, ys, 0)
  const xs = sun.distAU * Math.cos(sun.lonEcl * DEG2RAD);
  const ys = sun.distAU * Math.sin(sun.lonEcl * DEG2RAD);

  // Mean anomalies for Jupiter-Saturn great inequality perturbation
  const Mj = normDeg(19.8950 + 0.0830853001 * d) * DEG2RAD;
  const Ms = normDeg(316.9670 + 0.0334442282 * d) * DEG2RAD;

  return PLANET_DEFS.map((p) => {
    const N = normDeg(p.N[0] + p.N[1] * d) * DEG2RAD;
    const i = (p.i[0] + p.i[1] * d) * DEG2RAD;
    const w = normDeg(p.w[0] + p.w[1] * d) * DEG2RAD;
    const a = p.a[0] + p.a[1] * d;
    const e = p.e[0] + p.e[1] * d;
    const M = normDeg(p.M[0] + p.M[1] * d) * DEG2RAD;

    const E = solveKepler(M, e);
    const xv = a * (Math.cos(E) - e);
    const yv = a * Math.sqrt(1 - e * e) * Math.sin(E);
    const v = Math.atan2(yv, xv);
    const r = Math.hypot(xv, yv);

    let xh = r * (Math.cos(N) * Math.cos(v + w) - Math.sin(N) * Math.sin(v + w) * Math.cos(i));
    let yh = r * (Math.sin(N) * Math.cos(v + w) + Math.cos(N) * Math.sin(v + w) * Math.cos(i));
    let zh = r * (Math.sin(v + w) * Math.sin(i));

    // Apply major mutual Jupiter-Saturn perturbations
    if (p.id === "Jupiter" || p.id === "Saturn") {
      let lonh = Math.atan2(yh, xh) * RAD2DEG;
      let lath = Math.atan2(zh, Math.hypot(xh, yh)) * RAD2DEG;
      if (p.id === "Jupiter") {
        lonh +=
          -0.332 * Math.sin(2 * Mj - 5 * Ms - 67.6 * DEG2RAD) -
          0.056 * Math.sin(2 * Mj - 2 * Ms + 21 * DEG2RAD) +
          0.042 * Math.sin(3 * Mj - 5 * Ms + 21 * DEG2RAD);
      } else {
        lonh +=
          0.812 * Math.sin(2 * Mj - 5 * Ms - 67.6 * DEG2RAD) -
          0.229 * Math.cos(2 * Mj - 4 * Ms - 2 * DEG2RAD) +
          0.119 * Math.sin(Mj - 2 * Ms - 3 * DEG2RAD);
        lath +=
          -0.020 * Math.cos(2 * Mj - 4 * Ms - 2 * DEG2RAD) +
          0.018 * Math.sin(2 * Mj - 6 * Ms - 49 * DEG2RAD);
      }
      xh = r * Math.cos(lonh * DEG2RAD) * Math.cos(lath * DEG2RAD);
      yh = r * Math.sin(lonh * DEG2RAD) * Math.cos(lath * DEG2RAD);
      zh = r * Math.sin(lath * DEG2RAD);
    }

    // Geocentric ecliptic coordinates
    const xg = xh + xs;
    const yg = yh + ys;
    const zg = zh;
    const distAU = Math.hypot(xg, yg, zg);

    // Geocentric equatorial coordinates
    const xe = xg;
    const ye = yg * Math.cos(obl) - zg * Math.sin(obl);
    const ze = yg * Math.sin(obl) + zg * Math.cos(obl);

    const ra = normDeg(Math.atan2(ye, xe) * RAD2DEG);
    const dec = Math.atan2(ze, Math.hypot(xe, ye)) * RAD2DEG;

    // Phase angle fv (deg)
    const cosFv = clamp((r * r + distAU * distAU - sun.distAU * sun.distAU) / (2 * r * distAU), -1, 1);
    const fv = Math.acos(cosFv) * RAD2DEG;
    const mag = p.magFn(r, distAU, fv);

    const hor = raDecToAltAz(ra, dec, latDeg, lst, true);
    return {
      id: p.id,
      kind: "planet",
      nameZh: p.nameZh,
      nameEn: p.nameEn,
      color: p.color,
      ra,
      dec,
      az: hor.az,
      alt: hor.alt,
      trueAlt: hor.trueAlt,
      distAU,
      mag: Math.round(mag * 100) / 100,
    };
  });
}

/**
 * Convert astronomical B-V color index (-0.4 to +2.0) to RGB tuple [r, g, b] (0..255).
 * Based on Ballesteros (2012) blackbody approximation, subtly desaturated for realistic star hues.
 */
export function bvToRgb(bv) {
  const v = clamp(bv ?? 0.5, -0.4, 2.0);
  let r, g, b;

  if (v < 0.0) {
    const t = (v + 0.4) / 0.4;
    r = 155 + 45 * t;
    g = 185 + 35 * t;
    b = 255;
  } else if (v < 0.4) {
    const t = v / 0.4;
    r = 200 + 55 * t;
    g = 220 + 32 * t;
    b = 255;
  } else if (v < 0.8) {
    const t = (v - 0.4) / 0.4;
    r = 255;
    g = 252 - 18 * t;
    b = 255 - 45 * t;
  } else if (v < 1.3) {
    const t = (v - 0.8) / 0.5;
    r = 255;
    g = 234 - 46 * t;
    b = 210 - 80 * t;
  } else {
    const t = (v - 1.3) / 0.7;
    r = 255;
    g = 188 - 58 * t;
    b = 130 - 50 * t;
  }

  return [Math.round(r), Math.round(g), Math.round(b)];
}

/** Format compass azimuth in Traditional Chinese + degrees, e.g. "東北 45°" */
export function formatCompass(azDeg) {
  const dirs = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"];
  const idx = Math.round(normDeg(azDeg) / 45) % 8;
  return `${dirs[idx]} ${Math.round(normDeg(azDeg))}°`;
}

/** Format RA degrees into HHh MMm */
export function formatRA(raDeg) {
  const totalMin = (normDeg(raDeg) / 15) * 60;
  const h = Math.floor(totalMin / 60);
  const m = Math.floor(totalMin % 60);
  return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
}

/** Format Dec degrees into ±DD° MM' */
export function formatDec(decDeg) {
  const sign = decDeg >= 0 ? "+" : "−";
  const abs = Math.abs(decDeg);
  const d = Math.floor(abs);
  const m = Math.floor((abs - d) * 60);
  return `${sign}${String(d).padStart(2, "0")}° ${String(m).padStart(2, "0")}'`;
}

/**
 * Find the next or nearest astronomical night time (Sun alt <= -18° or lowest point tonight)
 * relative to a given date, for the "跳至今晚入黑" quick button.
 */
export function findTonightDarkTime(baseDate, latDeg, lonDeg) {
  const start = new Date(baseDate.getTime());
  // Step forward in 15-min increments over 24h; pick first time Sun < -16° or minimum Sun alt
  let bestTime = new Date(start.getTime());
  let minSunAlt = 999;

  for (let step = 0; step <= 96; step++) {
    const candidate = new Date(start.getTime() + step * 15 * 60000);
    const s = computeSun(candidate, latDeg, lonDeg);
    if (s.trueAlt < minSunAlt) {
      minSunAlt = s.trueAlt;
      bestTime = candidate;
    }
    // Prefer an evening time (at least 1 hour after sunset / astronomical dusk)
    if (s.trueAlt <= -18 && step >= 2) {
      // Advance 30 min into full astronomical night
      return new Date(candidate.getTime() + 30 * 60000);
    }
  }
  return bestTime;
}

/**
 * Compute the next UTC Date when a celestial object rises above `minAltDeg` (default +5°).
 * Works for fixed equatorial targets (stars, DSOs, constellations) and dynamic Sun/Moon/Planets.
 * Returns { status: "up" | "rises" | "circumpolar" | "never", date?: Date }.
 */
export function findNextRiseTime(target, baseDate, latDeg, lonDeg, minAltDeg = 5) {
  const evalAlt = (dt) => {
    if (target.kind === "sun") return computeSun(dt, latDeg, lonDeg).alt;
    if (target.kind === "moon") return computeMoon(dt, latDeg, lonDeg).alt;
    if (target.kind === "planet") {
      const p = computePlanets(dt, latDeg, lonDeg).find((x) => x.id === target.planetId || x.id === target.id.replace(/^planet-/, ""));
      return p ? p.alt : -90;
    }
    const lst = lstDeg(dt, lonDeg);
    return raDecToAltAz(target.ra, target.dec, latDeg, lst, true).alt;
  };

  // Analytical circumpolar / never-rises quick check for fixed targets
  if (target.kind !== "sun" && target.kind !== "moon" && target.kind !== "planet") {
    const maxAlt = 90 - Math.abs(latDeg - target.dec);
    const minAlt = Math.abs(latDeg + target.dec) - 90;
    if (maxAlt < minAltDeg - 0.5) return { status: "never" };
    if (minAlt >= minAltDeg) return { status: "circumpolar" };
  }

  const startAlt = evalAlt(baseDate);
  if (startAlt >= minAltDeg) {
    return { status: "up", date: new Date(baseDate.getTime()) };
  }

  // Scan forward up to 24h in 15-min steps for rising crossing of minAltDeg
  let prevDt = baseDate;
  let prevAlt = startAlt;
  for (let step = 1; step <= 96; step++) {
    const dt = new Date(baseDate.getTime() + step * 15 * 60000);
    const alt = evalAlt(dt);
    if (prevAlt < minAltDeg && alt >= minAltDeg) {
      // Binary refine to ~1 minute accuracy
      let lo = prevDt.getTime();
      let hi = dt.getTime();
      for (let i = 0; i < 5; i++) {
        const mid = Math.round((lo + hi) * 0.5);
        if (evalAlt(new Date(mid)) >= minAltDeg) hi = mid;
        else lo = mid;
      }
      return { status: "rises", date: new Date(hi) };
    }
    prevDt = dt;
    prevAlt = alt;
  }

  return { status: "never" };
}

/** Cache 97-point 24h solar altitude curve for a given night & location */
const _sun24hCache = { key: "", startMs: 0, sunAlts: null };

function getNightStartMs(baseDate) {
  const d = new Date(baseDate.getTime());
  if (d.getHours() < 12) {
    d.setDate(d.getDate() - 1);
  }
  d.setHours(12, 0, 0, 0);
  return d.getTime();
}

function getSun24hAlts(startMs, latDeg, lonDeg) {
  const key = `${startMs}_${latDeg.toFixed(2)}_${lonDeg.toFixed(2)}`;
  if (_sun24hCache.key === key && _sun24hCache.sunAlts) {
    return _sun24hCache.sunAlts;
  }
  const sunAlts = new Float32Array(97);
  for (let i = 0; i <= 96; i++) {
    const dt = new Date(startMs + i * 15 * 60000);
    sunAlts[i] = computeSun(dt, latDeg, lonDeg).trueAlt;
  }
  _sun24hCache.key = key;
  _sun24hCache.startMs = startMs;
  _sun24hCache.sunAlts = sunAlts;
  return sunAlts;
}

/**
 * Compute full 24-hour visibility profile centered on local midnight (12:00 -> 00:00 -> 12:00).
 * Returns { startMs, endMs, points, riseTime, setTime, transitTime, transitAlt, status, bestWindow, hourlyArrows }.
 */
export function computeObject24hProfile(target, baseDate, latDeg, lonDeg) {
  const startMs = getNightStartMs(baseDate);
  const endMs = startMs + 24 * 3600000;
  const sunAlts = getSun24hAlts(startMs, latDeg, lonDeg);

  const isDynamic = target.kind === "sun" || target.kind === "moon" || target.kind === "planet";
  const planetId = target.planetId || (target.id ? target.id.replace(/^planet-/, "") : "");

  // Fast precomputed trig for fixed equatorial targets
  const latRad = latDeg * DEG2RAD;
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const raRad = (target.ra || 0) * DEG2RAD;
  const decRad = (target.dec || 0) * DEG2RAD;
  const sinDec = Math.sin(decRad);
  const cosDec = Math.cos(decRad);

  const evalHor = (tMs) => {
    const dt = new Date(tMs);
    if (isDynamic) {
      if (target.kind === "sun") {
        const s = computeSun(dt, latDeg, lonDeg);
        return { az: s.az, alt: s.alt };
      }
      if (target.kind === "moon") {
        const m = computeMoon(dt, latDeg, lonDeg);
        return { az: m.az, alt: m.alt };
      }
      const p = computePlanets(dt, latDeg, lonDeg).find((x) => x.id === planetId);
      return p ? { az: p.az, alt: p.alt } : { az: 0, alt: -90 };
    }
    const lstR = lstDeg(dt, lonDeg) * DEG2RAD;
    const ha = lstR - raRad;
    const cosHa = Math.cos(ha);
    const sinAlt = clamp(sinDec * sinLat + cosDec * cosLat * cosHa, -1, 1);
    const trueAlt = Math.asin(sinAlt) * RAD2DEG;
    const y = -cosDec * Math.sin(ha);
    const x = sinDec * cosLat - cosDec * sinLat * cosHa;
    const az = normDeg(Math.atan2(y, x) * RAD2DEG);
    const alt = trueAlt + atmosphericRefractionDeg(trueAlt);
    return { az, alt };
  };

  const points = [];
  let maxAlt = -999;
  let minAlt = 999;
  let transitIdx = 0;

  for (let i = 0; i <= 96; i++) {
    const tMs = startMs + i * 15 * 60000;
    const hor = evalHor(tMs);
    const sunAlt = sunAlts[i];
    points.push({ tMs, alt: hor.alt, az: hor.az, sunAlt });
    if (hor.alt > maxAlt) {
      maxAlt = hor.alt;
      transitIdx = i;
    }
    if (hor.alt < minAlt) {
      minAlt = hor.alt;
    }
  }

  // Refine transit peak to ~1-minute precision
  let transitMs = points[transitIdx].tMs;
  let transitAlt = maxAlt;
  const refineLo = Math.max(startMs, transitMs - 15 * 60000);
  const refineHi = Math.min(endMs, transitMs + 15 * 60000);
  for (let t = refineLo; t <= refineHi; t += 60000) {
    const h = evalHor(t);
    if (h.alt > transitAlt) {
      transitAlt = h.alt;
      transitMs = t;
    }
  }

  // Find rise (crossing 0° upward) and set (crossing 0° downward) within the 24h window
  const bisectZero = (t0, t1, rising) => {
    let lo = t0, hi = t1;
    for (let k = 0; k < 5; k++) {
      const mid = Math.round((lo + hi) * 0.5);
      const a = evalHor(mid).alt;
      if (rising ? a >= 0 : a <= 0) hi = mid;
      else lo = mid;
    }
    return new Date(hi);
  };

  let riseTime = null;
  let setTime = null;
  for (let i = 1; i <= 96; i++) {
    const a0 = points[i - 1].alt;
    const a1 = points[i].alt;
    if (!riseTime && a0 < 0 && a1 >= 0) {
      riseTime = bisectZero(points[i - 1].tMs, points[i].tMs, true);
    }
    if (!setTime && a0 >= 0 && a1 < 0) {
      setTime = bisectZero(points[i - 1].tMs, points[i].tMs, false);
    }
  }

  let status = "normal";
  if (maxAlt < 0) status = "never";
  else if (minAlt >= 0) status = "circumpolar";

  // Find best night observing window (Sun <= -12° nautical/astro dark AND object alt >= threshold)
  const altThreshold = transitAlt < 18 ? 5 : 15;
  let bestWindow = null;
  let curStart = null;
  let curPeak = -999;

  for (let i = 0; i <= 96; i++) {
    const p = points[i];
    const isGood = target.kind === "sun"
      ? p.alt >= 10
      : (p.sunAlt <= -12 && p.alt >= altThreshold);
    if (isGood) {
      if (curStart === null) {
        curStart = p.tMs;
        curPeak = p.alt;
      } else if (p.alt > curPeak) {
        curPeak = p.alt;
      }
    } else if (curStart !== null) {
      const endT = points[Math.max(0, i - 1)].tMs;
      if (!bestWindow || endT - curStart > bestWindow.endMs - bestWindow.startMs) {
        bestWindow = { startMs: curStart, endMs: endT, startDate: new Date(curStart), endDate: new Date(endT), peakAlt: curPeak };
      }
      curStart = null;
      curPeak = -999;
    }
  }
  if (curStart !== null) {
    const endT = points[96].tMs;
    if (!bestWindow || endT - curStart > bestWindow.endMs - bestWindow.startMs) {
      bestWindow = { startMs: curStart, endMs: endT, startDate: new Date(curStart), endDate: new Date(endT), peakAlt: curPeak };
    }
  }

  // 12 evenly spaced 2-hour compass direction arrows across the 24h window (+1h, +3h, ..., +23h)
  const hourlyArrows = [];
  for (let slot = 0; slot < 12; slot++) {
    const idx = slot * 8 + 4; // 15-min index: 4 = +1h, 12 = +3h, ..., 92 = +23h
    const p = points[idx];
    hourlyArrows.push({
      tMs: p.tMs,
      alt: p.alt,
      az: p.alt > 0 ? p.az : null,
    });
  }

  return {
    startMs,
    endMs,
    points,
    riseTime,
    setTime,
    transitTime: new Date(transitMs),
    transitAlt,
    status,
    bestWindow,
    hourlyArrows,
  };
}

/**
 * Compute 24-hour apparent diurnal sky trajectory arc (local 00:00 -> 24:00)
 * for Sun, Moon, or any of the 5 naked-eye Planets.
 * Returns { points: [{ az, alt, hour, label }], rise, set, transit }.
 */
export function computeDiurnalArc(kind, planetId, date, latDeg, lonDeg) {
  const dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  const startMs = dayStart.getTime();
  const steps = 72; // every 20 minutes across 24 hours
  const points = [];
  let rise = null;
  let set = null;
  let transit = null;

  for (let i = 0; i <= steps; i++) {
    const tMs = startMs + i * 20 * 60000;
    const dt = new Date(tMs);
    let az = 0, alt = -90;
    if (kind === "sun") {
      const s = computeSun(dt, latDeg, lonDeg);
      az = s.az;
      alt = s.alt;
    } else if (kind === "moon") {
      const m = computeMoon(dt, latDeg, lonDeg);
      az = m.az;
      alt = m.alt;
    } else if (kind === "planet") {
      const p = computePlanets(dt, latDeg, lonDeg).find((x) => x.id === planetId);
      if (p) {
        az = p.az;
        alt = p.alt;
      }
    }

    const isEvenHour = i % 6 === 0 && i < steps;
    const hourNum = Math.floor((i * 20) / 60);
    const pt = {
      tMs,
      az,
      alt,
      hour: hourNum,
      label: isEvenHour ? `${String(hourNum).padStart(2, "0")}h` : "",
    };
    points.push(pt);

    if (!transit || alt > transit.alt) {
      transit = { az, alt, tMs, label: `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}` };
    }
    if (i > 0) {
      const prev = points[i - 1];
      if (prev.alt <= 0 && alt > 0 && !rise) {
        const frac = (0 - prev.alt) / (alt - prev.alt || 1);
        const rDt = new Date(prev.tMs + frac * 20 * 60000);
        rise = {
          az: prev.az + (((az - prev.az + 540) % 360) - 180) * frac,
          alt: 0,
          tMs: rDt.getTime(),
          label: `${String(rDt.getHours()).padStart(2, "0")}:${String(rDt.getMinutes()).padStart(2, "0")}`,
        };
      }
      if (prev.alt > 0 && alt <= 0 && !set) {
        const frac = prev.alt / (prev.alt - alt || 1);
        const sDt = new Date(prev.tMs + frac * 20 * 60000);
        set = {
          az: prev.az + (((az - prev.az + 540) % 360) - 180) * frac,
          alt: 0,
          tMs: sDt.getTime(),
          label: `${String(sDt.getHours()).padStart(2, "0")}:${String(sDt.getMinutes()).padStart(2, "0")}`,
        };
      }
    }
  }

  return { kind, planetId: planetId || kind, points, rise, set, transit };
}

/**
 * Compute multi-month equatorial (RA, Dec) zodiac trajectory for a planet
 * (e.g. -15 days to +120 days) to visualize prograde motion & retrograde loops across constellations.
 */
export function computePlanetZodiacPath(planetId, baseDate, daysBack = 15, daysForward = 120, stepDays = 4) {
  const baseMs = baseDate.getTime();
  const points = [];
  for (let d = -daysBack; d <= daysForward; d += stepDays) {
    const dt = new Date(baseMs + d * 86400000);
    const p = computePlanets(dt, 0, 0).find((x) => x.id === planetId);
    if (!p) continue;
    const isTick = d >= 0 && d % 28 === 0;
    points.push({
      dayOffset: d,
      ra: p.ra,
      dec: p.dec,
      color: p.color,
      label: isTick ? `${dt.getMonth() + 1}/${dt.getDate()}` : "",
    });
  }
  return { planetId, points };
}
