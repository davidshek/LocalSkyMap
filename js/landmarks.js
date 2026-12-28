/**
 * js/landmarks.js — AR Reference-Point Alignment Engine.
 *
 * Combines 3 calibration reference sources:
 *  1. Bright Celestial Bodies (Moon, 5 Planets, Polaris, 1st-mag stars) — 100% offline, highest accuracy
 *  2. Curated Offline Hong Kong Peaks, Skyscrapers, Bridges & Lighthouses (32+ calibrated landmarks)
 *  3. Global on-demand OpenStreetMap Overpass API nearby peaks/lighthouses/towers (cached in localStorage)
 */

import { clamp, DEG2RAD, normDeg, RAD2DEG, raDecToAltAz } from "./astro.js";
import { haversineKm } from "./light-pollution.js";

/** Effective Earth radius accounting for standard terrestrial refraction (k ~ 0.13) */
const R_EARTH_EFF_M = 7320000;

/**
 * Curated offline Hong Kong & nearby GBA prominent visual landmarks (peaks, skyscrapers, bridges, lighthouses).
 * Coordinates & elevations from public geographic surveys (Hong Kong Lands Dept / OSM).
 */
export const HK_LANDMARKS = [
  // Iconic Peaks
  { id: "hk-tms", nameZh: "大帽山", nameEn: "Tai Mo Shan", kind: "peak", lat: 22.4117, lon: 114.1227, eleM: 957 },
  { id: "hk-lantau", nameZh: "鳳凰山", nameEn: "Lantau Peak", kind: "peak", lat: 22.2508, lon: 113.9188, eleM: 934 },
  { id: "hk-sunset", nameZh: "大東山", nameEn: "Sunset Peak", kind: "peak", lat: 22.2611, lon: 113.9519, eleM: 869 },
  { id: "hk-mos", nameZh: "馬鞍山", nameEn: "Ma On Shan", kind: "peak", lat: 22.4083, lon: 114.2528, eleM: 702 },
  { id: "hk-kowloon", nameZh: "飛鵝山", nameEn: "Kowloon Peak", kind: "peak", lat: 22.3455, lon: 114.2194, eleM: 602 },
  { id: "hk-castle", nameZh: "青山", nameEn: "Castle Peak", kind: "peak", lat: 22.3886, lon: 113.9522, eleM: 583 },
  { id: "hk-kaikung", nameZh: "雞公嶺", nameEn: "Kai Kung Leng", kind: "peak", lat: 22.4633, lon: 114.0844, eleM: 585 },
  { id: "hk-tates", nameZh: "大老山", nameEn: "Tate's Cairn", kind: "peak", lat: 22.3622, lon: 114.2178, eleM: 577 },
  { id: "hk-victoria", nameZh: "太平山頂（扯旗山）", nameEn: "Victoria Peak", kind: "peak", lat: 22.2759, lon: 114.1455, eleM: 552 },
  { id: "hk-parker", nameZh: "柏架山", nameEn: "Mount Parker", kind: "peak", lat: 22.2647, lon: 114.2211, eleM: 532 },
  { id: "hk-patsin", nameZh: "八仙嶺（仙姑峰）", nameEn: "Pat Sin Leng", kind: "peak", lat: 22.4875, lon: 114.2219, eleM: 511 },
  { id: "hk-lionrock", nameZh: "獅子山", nameEn: "Lion Rock", kind: "peak", lat: 22.3528, lon: 114.1869, eleM: 495 },
  { id: "hk-sharp", nameZh: "蚺蛇尖", nameEn: "Sharp Peak", kind: "peak", lat: 22.4328, lon: 114.3775, eleM: 468 },
  { id: "hk-butler", nameZh: "畢拿山", nameEn: "Mount Butler", kind: "peak", lat: 22.2669, lon: 114.2022, eleM: 436 },
  { id: "hk-highjunk", nameZh: "釣魚翁", nameEn: "High Junk Peak", kind: "peak", lat: 22.2994, lon: 114.2875, eleM: 344 },
  { id: "hk-shekop", nameZh: "打爛埕頂山（龍脊）", nameEn: "Shek O Peak", kind: "peak", lat: 22.2392, lon: 114.2422, eleM: 284 },
  { id: "hk-davis", nameZh: "摩星嶺", nameEn: "Mount Davis", kind: "peak", lat: 22.2772, lon: 114.1244, eleM: 269 },
  { id: "hk-westbuffalo", nameZh: "水牛山", nameEn: "Buffalo Hill", kind: "peak", lat: 22.3750, lon: 114.2400, eleM: 606 },
  { id: "hk-taikamchung", nameZh: "大枕蓋", nameEn: "Tai Cham Koi", kind: "peak", lat: 22.4058, lon: 114.3408, eleM: 408 },
  { id: "hk-lammamt", nameZh: "山地塘（南丫島）", nameEn: "Mount Stenhouse", kind: "peak", lat: 22.1950, lon: 114.1325, eleM: 353 },
  // Skyscrapers & Bridges (easily visible at night due to aviation warning lights)
  { id: "hk-icc", nameZh: "環球貿易廣場 ICC", nameEn: "ICC Tower", kind: "tower", lat: 22.3034, lon: 114.1602, eleM: 484 },
  { id: "hk-ifc2", nameZh: "國際金融中心 IFC2", nameEn: "Two IFC", kind: "tower", lat: 22.2852, lon: 114.1592, eleM: 415 },
  { id: "hk-boc", nameZh: "中銀大廈", nameEn: "Bank of China Tower", kind: "tower", lat: 22.2793, lon: 114.1615, eleM: 367 },
  { id: "hk-center", nameZh: "中環中心", nameEn: "The Center", kind: "tower", lat: 22.2847, lon: 114.1548, eleM: 346 },
  { id: "hk-stonecutters", nameZh: "昂船洲大橋塔頂", nameEn: "Stonecutters Bridge", kind: "tower", lat: 22.3264, lon: 114.1189, eleM: 298 },
  { id: "hk-tsingma", nameZh: "青馬大橋主塔", nameEn: "Tsing Ma Bridge", kind: "tower", lat: 22.3514, lon: 114.0742, eleM: 206 },
  { id: "hk-pingan", nameZh: "深圳平安金融中心", nameEn: "Ping An Finance Centre", kind: "tower", lat: 22.5333, lon: 114.0558, eleM: 599 },
  // Coastal Lighthouses & Stargazing Landmarks
  { id: "hk-daguilar", nameZh: "鶴咀燈塔", nameEn: "Cape D'Aguilar Lighthouse", kind: "lighthouse", lat: 22.2089, lon: 114.2598, eleM: 60 },
  { id: "hk-waglan", nameZh: "橫瀾島燈塔", nameEn: "Waglan Lighthouse", kind: "lighthouse", lat: 22.1820, lon: 114.3031, eleM: 69 },
  { id: "hk-potoi-lh", nameZh: "蒲台島南角咀燈塔", nameEn: "Po Toi Lighthouse", kind: "lighthouse", lat: 22.1595, lon: 114.2610, eleM: 38 },
  { id: "hk-eastdam", nameZh: "萬宜東壩破邊洲", nameEn: "Po Pin Chau", kind: "lighthouse", lat: 22.3547, lon: 114.3775, eleM: 60 },
  { id: "hk-greenisland", nameZh: "青洲燈塔", nameEn: "Green Island Lighthouse", kind: "lighthouse", lat: 22.2842, lon: 114.1112, eleM: 58 },
];

/** Brightest high-confidence celestial stars for 1-tap offline sky lock */
const ALIGNMENT_STARS = [
  { id: "polaris", nameZh: "北極星", nameEn: "Polaris", ra: 37.9546, dec: 89.2641, mag: 1.98 },
  { id: "sirius", nameZh: "天狼星", nameEn: "Sirius", ra: 101.2872, dec: -16.7161, mag: -1.46 },
  { id: "canopus", nameZh: "老人星", nameEn: "Canopus", ra: 95.9880, dec: -52.6957, mag: -0.74 },
  { id: "arcturus", nameZh: "大角星", nameEn: "Arcturus", ra: 213.9153, dec: 19.1824, mag: -0.05 },
  { id: "vega", nameZh: "織女星", nameEn: "Vega", ra: 279.2347, dec: 38.7837, mag: 0.03 },
  { id: "capella", nameZh: "五車二", nameEn: "Capella", ra: 79.1723, dec: 45.9980, mag: 0.08 },
  { id: "rigel", nameZh: "參宿七", nameEn: "Rigel", ra: 78.6345, dec: -8.2016, mag: 0.13 },
  { id: "procyon", nameZh: "南河三", nameEn: "Procyon", ra: 114.8255, dec: 5.2250, mag: 0.34 },
  { id: "betelgeuse", nameZh: "參宿四", nameEn: "Betelgeuse", ra: 88.7929, dec: 7.4071, mag: 0.42 },
  { id: "altair", nameZh: "牛郎星", nameEn: "Altair", ra: 297.6958, dec: 8.8683, mag: 0.76 },
  { id: "antares", nameZh: "心宿二", nameEn: "Antares", ra: 247.3519, dec: -26.4320, mag: 0.96 },
  { id: "spica", nameZh: "角宿一", nameEn: "Spica", ra: 201.2983, dec: -11.1613, mag: 0.97 },
];

/**
 * Compute true geographic forward bearing (Az, deg clockwise from True North),
 * surface distance (km), and apparent elevation angle (Alt, deg) including Earth curvature.
 */
export function computeLandmarkHorizontal(obsLat, obsLon, obsEleM, target) {
  const distKm = haversineKm(obsLat, obsLon, target.lat, target.lon);
  const distM = distKm * 1000;

  const phi1 = obsLat * DEG2RAD;
  const phi2 = target.lat * DEG2RAD;
  const dLon = (target.lon - obsLon) * DEG2RAD;

  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  const az = normDeg(Math.atan2(y, x) * RAD2DEG);

  const targetEle = typeof target.eleM === "number" ? target.eleM : 20;
  const obsEle = typeof obsEleM === "number" ? obsEleM : 20;
  let alt = 0;
  if (distM > 5) {
    const curvDropM = (distM * distM) / (2 * R_EARTH_EFF_M);
    const dH = (targetEle - obsEle) - curvDropM;
    alt = Math.atan2(dH, distM) * RAD2DEG;
  }

  // Approximate worst-case azimuth error from ±10m GPS jitter
  const estAzErrorDeg = distM > 10 ? Math.atan2(10, distM) * RAD2DEG : 90;

  return {
    ...target,
    category: "ground",
    distKm: Math.round(distKm * 100) / 100,
    az,
    alt,
    estAzErrorDeg: Math.round(estAzErrorDeg * 100) / 100,
    tooClose: distKm < 0.5,
  };
}

/**
 * Wrap signed angular delta into [-180, +180] degrees.
 */
export function wrapSigned180(deg) {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d === -180) d = 180;
  return d;
}

/**
 * Compute required (azOffsetDeg, altOffsetDeg) to lock raw camera direction onto a reference target.
 */
export function computeLockCalibration({
  rawAz,
  rawAlt,
  targetAz,
  targetAlt,
  calibrateAltitude = false,
  currentAltOffset = 0,
}) {
  const azOffsetDeg = Math.round(wrapSigned180(targetAz - rawAz) * 10) / 10;
  const altOffsetDeg = calibrateAltitude
    ? Math.round(clamp(targetAlt - rawAlt, -45, 45) * 10) / 10
    : currentAltOffset;
  return { azOffsetDeg, altOffsetDeg };
}

/** Convert horizontal (azDeg, altDeg) to 3D ENU unit vector [East, North, Up] */
export function azAltToEnu(azDeg, altDeg) {
  const az = azDeg * DEG2RAD;
  const alt = altDeg * DEG2RAD;
  const ca = Math.cos(alt);
  return [ca * Math.sin(az), ca * Math.cos(az), Math.sin(alt)];
}

/** Convert 3D ENU unit vector [East, North, Up] back to horizontal { az, alt } (degrees) */
export function enuToAzAlt(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  const e = v[0] / len;
  const n = v[1] / len;
  const u = clamp(v[2] / len, -1, 1);
  return {
    az: normDeg(Math.atan2(e, n) * RAD2DEG),
    alt: Math.asin(u) * RAD2DEG,
  };
}

/** Great-circle angular separation (degrees) between two horizontal directions */
export function angularSeparationHorDeg(az1, alt1, az2, alt2) {
  const a = azAltToEnu(az1, alt1);
  const b = azAltToEnu(az2, alt2);
  const dot = clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1);
  return Math.acos(dot) * RAD2DEG;
}

/** Apply 3x3 row-major rotation matrix R (9-element array) to 3-vector v */
export function applyRotationMatrix3(R, v) {
  return [
    R[0] * v[0] + R[1] * v[1] + R[2] * v[2],
    R[3] * v[0] + R[4] * v[1] + R[5] * v[2],
    R[6] * v[0] + R[7] * v[1] + R[8] * v[2],
  ];
}

/** Apply 3D rotation calibration matrix R (with optional fine-tune Az/Alt overlay) to raw sensor (az, alt) */
export function applyCalibrationToHorizontal(rawAz, rawAlt, rotMatrix, fineAzOffsetDeg = 0, fineAltOffsetDeg = 0) {
  let az = rawAz;
  let alt = rawAlt;
  if (Array.isArray(rotMatrix) && rotMatrix.length === 9) {
    const vRaw = azAltToEnu(rawAz, rawAlt);
    const vCal = applyRotationMatrix3(rotMatrix, vRaw);
    const hor = enuToAzAlt(vCal);
    az = hor.az;
    alt = hor.alt;
  }
  return {
    az: normDeg(az + (fineAzOffsetDeg || 0)),
    alt: clamp(alt + (fineAltOffsetDeg || 0), -85, 89.5),
  };
}

/** Exact 4x4 symmetric Jacobi eigensolver — returns eigenvector of largest eigenvalue */
function maxEigenvector4x4Symmetric(K) {
  const A = K.map((row) => row.slice());
  const V = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];

  for (let sweep = 0; sweep < 24; sweep++) {
    let maxOff = 0;
    for (let p = 0; p < 3; p++) {
      for (let q = p + 1; q < 4; q++) {
        const apq = A[p][q];
        const absApq = Math.abs(apq);
        if (absApq > maxOff) maxOff = absApq;
        if (absApq < 1e-14) continue;

        const app = A[p][p];
        const aqq = A[q][q];
        const tau = (aqq - app) / (2 * apq);
        const t = tau >= 0 ? 1 / (tau + Math.hypot(1, tau)) : -1 / (-tau + Math.hypot(1, tau));
        const c = 1 / Math.hypot(1, t);
        const s = t * c;

        A[p][p] = app - t * apq;
        A[q][q] = aqq + t * apq;
        A[p][q] = 0;
        A[q][p] = 0;

        for (let r = 0; r < 4; r++) {
          if (r !== p && r !== q) {
            const arp = A[r][p];
            const arq = A[r][q];
            A[r][p] = A[p][r] = c * arp - s * arq;
            A[r][q] = A[q][r] = s * arp + c * arq;
          }
          const vrp = V[r][p];
          const vrq = V[r][q];
          V[r][p] = c * vrp - s * vrq;
          V[r][q] = s * vrp + c * vrq;
        }
      }
    }
    if (maxOff < 1e-13) break;
  }

  let bestIdx = 0;
  let bestVal = A[0][0];
  for (let i = 1; i < 4; i++) {
    if (A[i][i] > bestVal) {
      bestVal = A[i][i];
      bestIdx = i;
    }
  }

  const q = [V[0][bestIdx], V[1][bestIdx], V[2][bestIdx], V[3][bestIdx]];
  const norm = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  const sign = q[3] < 0 ? -1 : 1;
  return [
    (q[0] / norm) * sign,
    (q[1] / norm) * sign,
    (q[2] / norm) * sign,
    (q[3] / norm) * sign,
  ];
}

/**
 * Progressive 1-Point / 2-Point / 3-Point AR Spherical Calibration Solver.
 *
 * - N = 0: Identity / uncalibrated
 * - N = 1: Exact scalar (azOffsetDeg, altOffsetDeg) via computeLockCalibration()
 * - N >= 2: Exact SO(3) rigid-body 3D rotation via Wahba's Problem / Davenport's q-Method
 *   (4x4 symmetric Jacobi eigensolver, guaranteed det(R) = +1, zero reflection risk).
 *   Computes per-point residuals, overall RMS accuracy (deg), geometry quality & warnings.
 */
export function solveMultiPointAlignment(points) {
  if (!Array.isArray(points) || points.length === 0) {
    return {
      mode: "none",
      rotMatrix: null,
      azOffsetDeg: 0,
      altOffsetDeg: 0,
      rmsDeg: 0,
      pointResiduals: [],
      worstIndex: -1,
      minSepDeg: 0,
      quality: "none",
      warnings: [],
    };
  }

  if (points.length === 1) {
    const p = points[0];
    const { azOffsetDeg, altOffsetDeg } = computeLockCalibration({
      rawAz: p.rawAz,
      rawAlt: p.rawAlt,
      targetAz: p.targetAz,
      targetAlt: p.targetAlt,
      calibrateAltitude: Boolean(p.calibrateAltitude),
      currentAltOffset: 0,
    });
    return {
      mode: "1pt",
      rotMatrix: null,
      azOffsetDeg,
      altOffsetDeg,
      rmsDeg: 0,
      pointResiduals: [0],
      worstIndex: -1,
      minSepDeg: 0,
      quality: "single",
      warnings: [],
    };
  }

  // Build weighted ENU vector pairs (m_i = raw sensor, t_i = true reference)
  const pairs = points.map((p) => {
    const effTargetAlt = p.calibrateAltitude ? p.targetAlt : p.rawAlt;
    const m = azAltToEnu(p.rawAz, p.rawAlt);
    const t = azAltToEnu(p.targetAz, effTargetAlt);
    const w = typeof p.weight === "number" && p.weight > 0 ? p.weight : 1.0;
    return { m, t, w, effTargetAlt };
  });

  // Geometry checks: pairwise angular separation & 3-point non-collinearity triple product
  let minSepDeg = 180;
  let maxSepDeg = 0;
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      const ti = pairs[i].t;
      const tj = pairs[j].t;
      const sep = Math.acos(clamp(ti[0] * tj[0] + ti[1] * tj[1] + ti[2] * tj[2], -1, 1)) * RAD2DEG;
      if (sep < minSepDeg) minSepDeg = sep;
      if (sep > maxSepDeg) maxSepDeg = sep;
    }
  }

  const warnings = [];
  if (minSepDeg < 15) {
    warnings.push(`參考點夾角過細（僅 ${minSepDeg.toFixed(0)}°，建議 30°–120°），遠方天區精度可能下降`);
  }

  let tripleVol = 1;
  if (pairs.length >= 3) {
    const [a, b, c] = [pairs[0].t, pairs[1].t, pairs[2].t];
    const cx = b[1] * c[2] - b[2] * c[1];
    const cy = b[2] * c[0] - b[0] * c[2];
    const cz = b[0] * c[1] - b[1] * c[0];
    tripleVol = Math.abs(a[0] * cx + a[1] * cy + a[2] * cz);
    if (tripleVol < 0.08 && minSepDeg >= 15) {
      warnings.push("三個參考點接近共線／同平面，建議其中一點改選高仰角亮星以提升 3D 精度");
    }
  }

  // Attitude profile matrix B = sum(w_i * t_i * m_i^T)
  const B = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (const { m, t, w } of pairs) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        B[r][c] += w * t[r] * m[c];
      }
    }
  }

  const sigma = B[0][0] + B[1][1] + B[2][2];
  const z = [
    B[2][1] - B[1][2],
    B[0][2] - B[2][0],
    B[1][0] - B[0][1],
  ];
  const K = [
    [2 * B[0][0] - sigma, B[0][1] + B[1][0], B[0][2] + B[2][0], z[0]],
    [B[1][0] + B[0][1], 2 * B[1][1] - sigma, B[1][2] + B[2][1], z[1]],
    [B[2][0] + B[0][2], B[2][1] + B[1][2], 2 * B[2][2] - sigma, z[2]],
    [z[0], z[1], z[2], sigma],
  ];

  const [qx, qy, qz, qw] = maxEigenvector4x4Symmetric(K);
  const rotMatrix = [
    1 - 2 * (qy * qy + qz * qz),
    2 * (qx * qy - qw * qz),
    2 * (qx * qz + qw * qy),
    2 * (qx * qy + qw * qz),
    1 - 2 * (qx * qx + qz * qz),
    2 * (qy * qz - qw * qx),
    2 * (qx * qz - qw * qy),
    2 * (qy * qz + qw * qx),
    1 - 2 * (qx * qx + qy * qy),
  ];

  // Per-point angular residuals & RMS accuracy
  let sumSq = 0;
  let worstIndex = 0;
  let worstErr = -1;
  const pointResiduals = pairs.map(({ m, t }, idx) => {
    const rm = applyRotationMatrix3(rotMatrix, m);
    const dot = clamp(rm[0] * t[0] + rm[1] * t[1] + rm[2] * t[2], -1, 1);
    const errDeg = Math.acos(dot) * RAD2DEG;
    sumSq += errDeg * errDeg;
    if (errDeg > worstErr) {
      worstErr = errDeg;
      worstIndex = idx;
    }
    return Math.round(errDeg * 100) / 100;
  });

  const rmsDeg = Math.round(Math.sqrt(sumSq / pairs.length) * 100) / 100;
  if (rmsDeg > 4.0) {
    warnings.push(`校正殘差偏高（±${rmsDeg.toFixed(1)}°），建議重瞄誤差最大嘅第 ${worstIndex + 1} 點`);
  }

  let quality = "good";
  if (rmsDeg <= 1.0 && minSepDeg >= 25 && (pairs.length < 3 || tripleVol >= 0.12)) {
    quality = "excellent";
  } else if (rmsDeg > 4.0 || minSepDeg < 15) {
    quality = "poor";
  } else if (rmsDeg > 2.0 || (pairs.length >= 3 && tripleVol < 0.08)) {
    quality = "fair";
  }

  return {
    mode: pairs.length >= 3 ? "3pt" : "2pt",
    rotMatrix,
    azOffsetDeg: 0,
    altOffsetDeg: 0,
    rmsDeg,
    pointResiduals,
    worstIndex,
    minSepDeg: Math.round(minSepDeg * 10) / 10,
    maxSepDeg: Math.round(maxSepDeg * 10) / 10,
    tripleVol: Math.round(tripleVol * 1000) / 1000,
    quality,
    warnings,
  };
}

/**
 * Score a candidate reference point against already-captured calibration points
 * to guide users toward optimal 30°-120° pairing & 3D non-collinear geometry.
 */
export function scoreRefCandidateForMultiPoint(candidate, existingPoints = []) {
  if (!existingPoints || existingPoints.length === 0) {
    return { alreadyCaptured: false, minSepDeg: null, recommended: false, tooClosePair: false, score: 0, badgeText: "" };
  }

  const alreadyCaptured = existingPoints.some((p) => p.id === candidate.id);
  let minSepDeg = 180;
  for (const p of existingPoints) {
    const sep = angularSeparationHorDeg(candidate.az, candidate.alt, p.targetAz, p.targetAlt);
    if (sep < minSepDeg) minSepDeg = sep;
  }

  // For the 3rd point, also evaluate 3D solid-angle volume |a . (b x c)| to avoid collinear triangles
  let volScore = 1;
  if (existingPoints.length >= 2) {
    const a = azAltToEnu(existingPoints[0].targetAz, existingPoints[0].targetAlt);
    const b = azAltToEnu(existingPoints[1].targetAz, existingPoints[1].targetAlt);
    const c = azAltToEnu(candidate.az, candidate.alt);
    const cx = b[1] * c[2] - b[2] * c[1];
    const cy = b[2] * c[0] - b[0] * c[2];
    const cz = b[0] * c[1] - b[1] * c[0];
    volScore = Math.abs(a[0] * cx + a[1] * cy + a[2] * cz);
  }

  const tooClosePair = !alreadyCaptured && minSepDeg < 15;
  const goodSep = minSepDeg >= 30 && minSepDeg <= 125;
  const good3D = existingPoints.length < 2 || volScore >= 0.14;
  const recommended = !alreadyCaptured && goodSep && good3D;

  // Higher score sorts ideal pairings to the top of the reference modal
  let score = 0;
  if (alreadyCaptured) {
    score = -200;
  } else if (recommended) {
    // Peak preference near 65°-85° separation + strong 3D triangle volume
    score = 100 - Math.abs(minSepDeg - 75) * 0.4 + volScore * 35;
  } else if (tooClosePair) {
    score = -100 + minSepDeg;
  } else {
    score = 20 - Math.abs(minSepDeg - 75) * 0.25 + volScore * 15;
  }

  let badgeText = "";
  if (alreadyCaptured) badgeText = "已鎖定（點此重瞄）";
  else if (recommended) badgeText = `✨ 推薦配對 · 角距 ${Math.round(minSepDeg)}°`;
  else if (tooClosePair) badgeText = `過近 ${Math.round(minSepDeg)}°`;
  else badgeText = `角距 ${Math.round(minSepDeg)}°`;

  return {
    alreadyCaptured,
    minSepDeg: Math.round(minSepDeg * 10) / 10,
    volScore: Math.round(volScore * 1000) / 1000,
    recommended,
    tooClosePair,
    score,
    badgeText,
  };
}

/**
 * Get sorted list of nearby ground landmarks (combining offline HK landmarks + cached/fetched OSM landmarks).
 */
export function getNearbyGroundLandmarks(obsLat, obsLon, obsEleM, extraOsmLandmarks = [], maxDistKm = 35) {
  const combined = [];
  const seen = new Set();

  for (const lm of [...HK_LANDMARKS, ...extraOsmLandmarks]) {
    const key = `${lm.nameZh || lm.nameEn}_${lm.lat.toFixed(3)}_${lm.lon.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const h = computeLandmarkHorizontal(obsLat, obsLon, obsEleM, lm);
    if (h.distKm < 0.15 || h.distKm > maxDistKm) continue;
    combined.push(h);
  }

  // Prefer ideal distance landmarks (>= 0.8 km) and prominent elevation/towers
  combined.sort((a, b) => {
    const aIdeal = a.tooClose ? 1 : 0;
    const bIdeal = b.tooClose ? 1 : 0;
    if (aIdeal !== bIdeal) return aIdeal - bIdeal;
    return a.distKm - b.distKm;
  });

  return combined;
}

/**
 * Build list of currently visible bright celestial reference points (100% offline, zero GPS elevation error).
 */
export function getCelestialRefPoints({ sun, moon, planets, lat, lst }) {
  const refs = [];

  if (moon && moon.alt > 2) {
    refs.push({
      id: "ref-moon",
      category: "celestial",
      kind: "moon",
      nameZh: `月球（${moon.phaseZh}）`,
      nameEn: "Moon",
      az: moon.az,
      alt: moon.alt,
      mag: moon.mag,
    });
  }

  if (planets) {
    for (const p of planets) {
      if (p.alt > 3 && p.mag <= 1.8) {
        refs.push({
          id: `ref-${p.id}`,
          category: "celestial",
          kind: "planet",
          nameZh: p.nameZh,
          nameEn: p.nameEn,
          az: p.az,
          alt: p.alt,
          mag: p.mag,
        });
      }
    }
  }

  for (const s of ALIGNMENT_STARS) {
    const hor = raDecToAltAz(s.ra, s.dec, lat, lst, true);
    if (hor.alt > 6) {
      refs.push({
        id: `ref-${s.id}`,
        category: "celestial",
        kind: "star",
        nameZh: s.nameZh,
        nameEn: s.nameEn,
        az: hor.az,
        alt: hor.alt,
        mag: s.mag,
      });
    }
  }

  if (sun && sun.alt > 1 && sun.alt < 25) {
    refs.push({
      id: "ref-sun",
      category: "celestial",
      kind: "sun",
      nameZh: "太陽（請勿直視）",
      nameEn: "Sun",
      az: sun.az,
      alt: sun.alt,
      mag: sun.mag,
    });
  }

  refs.sort((a, b) => a.mag - b.mag);
  return refs;
}

const OSM_CACHE_PREFIX = "localskymap_osm_v1_";

function cacheKeyForCoords(lat, lon) {
  const rLat = (Math.round(lat * 20) / 20).toFixed(2);
  const rLon = (Math.round(lon * 20) / 20).toFixed(2);
  return `${OSM_CACHE_PREFIX}${rLat}_${rLon}`;
}

export function loadCachedOSMLandmarks(lat, lon) {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(cacheKeyForCoords(lat, lon));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

/**
 * Query OpenStreetMap Overpass API directly from browser (CORS enabled) for nearby peaks,
 * lighthouses, and prominent towers within radiusKm.
 */
export async function fetchNearbyOSMLandmarks(lat, lon, radiusKm = 20) {
  const radiusM = Math.round(clamp(radiusKm, 3, 35) * 1000);
  const query = `
[out:json][timeout:18];
(
  node["natural"="peak"]["name"](around:${radiusM},${lat.toFixed(4)},${lon.toFixed(4)});
  node["man_made"="lighthouse"]["name"](around:${radiusM},${lat.toFixed(4)},${lon.toFixed(4)});
  node["man_made"="tower"]["name"]["height"](around:${Math.min(radiusM, 15000)},${lat.toFixed(4)},${lon.toFixed(4)});
);
out body 60;
`.trim();

  const endpoints = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
  ];

  let data = null;
  let lastError = null;
  for (const endpoint of endpoints) {
    try {
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: query }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      data = await resp.json();
      break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!data || !Array.isArray(data.elements)) {
    throw new Error(lastError ? `查詢 OpenStreetMap 失敗（${lastError.message}）` : "無法連線 OpenStreetMap 查詢附近地標");
  }

  const items = [];
  for (const el of data.elements) {
    if (typeof el.lat !== "number" || typeof el.lon !== "number" || !el.tags) continue;
    const tags = el.tags;
    const nameZh = tags["name:zh-Hant"] || tags["name:zh"] || tags.name || "";
    const nameEn = tags["name:en"] || tags.name || "";
    if (!nameZh && !nameEn) continue;

    const kind = tags.natural === "peak"
      ? "peak"
      : tags.man_made === "lighthouse"
        ? "lighthouse"
        : "tower";

    const eleParsed = parseFloat(String(tags.ele || tags.height || ""));
    const eleM = Number.isFinite(eleParsed) ? Math.round(eleParsed) : (kind === "peak" ? 250 : 50);

    items.push({
      id: `osm-${el.id}`,
      nameZh: nameZh || nameEn,
      nameEn: nameEn || nameZh,
      kind,
      lat: el.lat,
      lon: el.lon,
      eleM,
      source: "osm",
    });
  }

  // Sort tallest/most prominent first and cap to 40
  items.sort((a, b) => b.eleM - a.eleM);
  const trimmed = items.slice(0, 40);

  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(cacheKeyForCoords(lat, lon), JSON.stringify({ ts: Date.now(), items: trimmed }));
    } catch {
      // Ignore quota errors
    }
  }

  return trimmed;
}
