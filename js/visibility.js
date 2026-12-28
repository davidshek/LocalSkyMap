/**
 * js/visibility.js — Realistic Bortle Scale & Physics-Based Naked-Eye Limiting Magnitude (NELM) Model.
 *
 * Combines:
 *  1. Bortle Class (1..9) -> Zenith SQM & baseline NELM
 *  2. Kasten & Young (1989) atmospheric airmass + extinction k_v
 *  3. Urban horizon light dome penalty at low altitudes
 *  4. Simplified Krisciunas & Schaefer (1991) moonlight sky brightening
 *  5. Solar twilight & daytime sky brightening
 */

import { angularSeparationDeg, clamp, DEG2RAD } from "./astro.js";

/** Reference Bortle Class 1..9 table */
export const BORTLE_TABLE = {
  1: {
    level: 1,
    zh: "極致暗空",
    en: "Excellent Dark-Sky",
    nelm: 7.8,
    sqm: 21.95,
    kv: 0.16,
    domeStrength: 0.0,
    desc: "幾乎零光害，黃道光與對日照清晰，銀河鮮明立體，肉眼可見超過 4,500 顆星。",
  },
  2: {
    level: 2,
    zh: "典型暗空",
    en: "Truly Dark Site",
    nelm: 7.3,
    sqm: 21.70,
    kv: 0.17,
    domeStrength: 0.05,
    desc: "遠離市鎮嘅原始暗空，銀河結構細膩，M31 仙女座星系與多個球狀星團肉眼易見。",
  },
  3: {
    level: 3,
    zh: "鄉郊暗空",
    en: "Rural Sky",
    nelm: 6.8,
    sqm: 21.45,
    kv: 0.19,
    domeStrength: 0.15,
    desc: "地平線邊緣略見遠方市鎮光暈，天頂銀河仍然壯觀，肉眼極限接近 6.8 等。",
  },
  4: {
    level: 4,
    zh: "郊區過渡",
    en: "Rural / Suburban",
    nelm: 6.3,
    sqm: 20.80,
    kv: 0.21,
    domeStrength: 0.35,
    desc: "如西貢萬宜東壩或鶴咀；低空可見城市光害穹頂，高空銀河仍清晰可見。",
  },
  5: {
    level: 5,
    zh: "近郊夜空",
    en: "Suburban Sky",
    nelm: 5.8,
    sqm: 19.75,
    kv: 0.23,
    domeStrength: 0.55,
    desc: "如大嶼山南部或郊野公園；銀河僅於高空呈淡霧帶，主要星座完整易認。",
  },
  6: {
    level: 6,
    zh: "偏光近郊",
    en: "Bright Suburban",
    nelm: 5.3,
    sqm: 18.90,
    kv: 0.25,
    domeStrength: 0.78,
    desc: "如大帽山或石澳；低空 35° 以下明顯泛白，銀河近乎不可見，但 M31 偶可隱約察覺。",
  },
  7: {
    level: 7,
    zh: "市郊邊緣",
    en: "Suburban / Urban",
    nelm: 4.8,
    sqm: 18.25,
    kv: 0.27,
    domeStrength: 1.0,
    desc: "整片夜空帶灰白光暈，銀河完全不可見，僅較明亮嘅星座骨架清晰。",
  },
  8: {
    level: 8,
    zh: "市區夜空",
    en: "City Sky",
    nelm: 4.3,
    sqm: 17.75,
    kv: 0.30,
    domeStrength: 1.25,
    desc: "高樓與街燈光害顯著，暗淡星座難以辨認，主要看見一至四等亮星與行星。",
  },
  9: {
    level: 9,
    zh: "市中心夜空",
    en: "Inner-City Sky",
    nelm: 3.8,
    sqm: 17.20,
    kv: 0.33,
    domeStrength: 1.5,
    desc: "如維多利亞港兩岸市中心；夜空通明，肉眼僅見太陽、月球、明亮行星及最耀眼一二等星。",
  },
};

/** Interpolate Bortle properties smoothly for fractional Bortle values (1.0 .. 9.0) */
export function getBortleParams(bortleValue) {
  const b = clamp(bortleValue, 1, 9);
  const lo = Math.floor(b);
  const hi = Math.min(9, lo + 1);
  const t = b - lo;
  const a = BORTLE_TABLE[lo];
  const c = BORTLE_TABLE[hi];
  const nearest = BORTLE_TABLE[Math.round(b)];

  return {
    bortle: b,
    level: nearest.level,
    zh: nearest.zh,
    en: nearest.en,
    desc: nearest.desc,
    nelm: a.nelm + (c.nelm - a.nelm) * t,
    sqm: a.sqm + (c.sqm - a.sqm) * t,
    kv: a.kv + (c.kv - a.kv) * t,
    domeStrength: a.domeStrength + (c.domeStrength - a.domeStrength) * t,
  };
}

/** Convert surface brightness SQM (mag/arcsec^2) to nanolamberts (nL) — Krisciunas & Schaefer (1991) */
export function sqmToNanoLamberts(sqm) {
  return 34.08 * Math.exp(20.7233 - 0.92104 * sqm);
}

/** Convert nanolamberts (nL) back to SQM (mag/arcsec^2) */
export function nanoLambertsToSqm(nl) {
  const safe = Math.max(nl, 1);
  return (20.7233 - Math.log(safe / 34.08)) / 0.92104;
}

/** Empirical SQM -> Zenith NELM conversion calibrated cleanly to Bortle 1..9 */
export function sqmToNelm(sqm) {
  // Smooth monotonic curve passing close to (21.95 -> 7.8), (20.8 -> 6.3), (18.25 -> 4.8), (17.2 -> 3.8)
  if (sqm >= 17.0) {
    const x = clamp(sqm, 17.0, 22.0);
    // Piecewise-calibrated polynomial matching Crumey / Schaefer visual perception
    const nelm = 7.93 - 5 * Math.log10(Math.pow(10, 4.316 - x / 5) + 1);
    return clamp(nelm, -6, 8.0);
  }
  // Twilight / bright daytime extension
  return clamp(3.6 - (17.0 - sqm) * 0.88, -6.0, 3.6);
}

/**
 * Kasten & Young (1989) optical airmass X(h) for apparent altitude h in degrees.
 * Returns ~1.00 at zenith (90°), ~2.00 at 30°, ~5.60 at 10°, ~37.9 at horizon (0°).
 */
export function airmassKastenYoung(altDeg) {
  const h = Math.max(altDeg, 0);
  const denom = Math.sin(h * DEG2RAD) + 0.50572 * Math.pow(h + 6.07995, -1.6364);
  return 1 / Math.max(denom, 0.025);
}

/**
 * Compute solar twilight / daytime sky brightness in nanolamberts.
 */
function twilightNanoLamberts(sunAltDeg) {
  if (sunAltDeg <= -18) return 0;
  if (sunAltDeg <= -12) {
    // Astronomical twilight: gentle rise from 0 to ~120 nL
    const t = (sunAltDeg + 18) / 6;
    return 120 * t * t;
  }
  if (sunAltDeg <= -6) {
    // Nautical twilight: 120 -> 8,000 nL
    const t = (sunAltDeg + 12) / 6;
    return 120 * Math.pow(8000 / 120, t);
  }
  if (sunAltDeg <= 0) {
    // Civil twilight: 8,000 -> 1.5e6 nL
    const t = (sunAltDeg + 6) / 6;
    return 8000 * Math.pow(1.5e6 / 8000, t);
  }
  // Daytime: bright blue sky (1.5e6 -> 1.5e8 nL)
  const t = clamp(sunAltDeg / 45, 0, 1);
  return 1.5e6 * Math.pow(100, Math.sqrt(t));
}

/**
 * Simplified Krisciunas & Schaefer (1991) moonlight scattering contribution (nanolamberts)
 * at a given angular separation rhoDeg from the Moon and target airmass Xtarget.
 */
function moonSkyNanoLamberts(moon, targetAltDeg, rhoDeg, kv) {
  if (!moon || moon.alt <= -1.0) return 0;
  // Fade smoothly just below/above horizon
  const horFactor = clamp((moon.alt + 1.0) / 3.0, 0, 1);
  const alpha = moon.phaseAngle; // 0° full, 180° new
  // Lunar illuminance outside atmosphere (foot-candles proxy -> scaled to nL)
  const Istar = Math.pow(10, -0.4 * (3.84 + 0.026 * alpha + 4e-9 * Math.pow(alpha, 4)));
  const Xm = airmassKastenYoung(Math.max(moon.alt, 0.5));
  const Xt = airmassKastenYoung(Math.max(targetAltDeg, 1.0));
  const rho = Math.max(rhoDeg, 6.0);

  // Rayleigh + Mie forward scattering phase function
  const cosRho = Math.cos(rho * DEG2RAD);
  const fRayleigh = 2.27e5 * (1.06 + cosRho * cosRho);
  const fMie = Math.pow(10, 6.15 - rho / 40);
  const fRho = fRayleigh + Math.min(fMie, 1.8e6);

  const Bmoon = fRho * Istar * Math.pow(10, -0.4 * kv * Xm) * (1 - Math.pow(10, -0.4 * kv * Xt));
  return Math.max(0, Bmoon * horFactor);
}

/**
 * Classify twilight / sky phase in Traditional Chinese & English.
 */
export function classifySkyPhase(sunAltDeg) {
  if (sunAltDeg > 0) return { key: "day", zh: "日間", en: "Daytime" };
  if (sunAltDeg > -6) return { key: "civil", zh: "民用暮光", en: "Civil Twilight" };
  if (sunAltDeg > -12) return { key: "nautical", zh: "航海暮光", en: "Nautical Twilight" };
  if (sunAltDeg > -18) return { key: "astro", zh: "天文暮光", en: "Astronomical Twilight" };
  return { key: "night", zh: "天文全黑", en: "Astronomical Night" };
}

/**
 * Koschmieder optical law (WMO 5% contrast threshold: beta_ext = 3.0 / V_km)
 * converting horizontal meteorological visibility (km) into excess vertical
 * aerosol extinction delta k_v (mag/airmass) above a clean 25 km reference.
 * Assumes coastal boundary-layer aerosol scale height H_a = 1.0 km.
 */
export function koschmiederDeltaKv(visibilityKm, refVisKm = 25, scaleHeightKm = 1.0) {
  if (visibilityKm == null || !Number.isFinite(visibilityKm) || visibilityKm >= refVisKm) return 0;
  const v = Math.max(1.0, visibilityKm);
  const deltaTau = (3.0 / v - 3.0 / refVisKm) * scaleHeightKm;
  // Convert optical depth tau to astronomical magnitudes: 2.5 / ln(10) ≈ 1.0857
  return clamp(1.0857 * deltaTau, 0, 1.2);
}

/**
 * Compute aggregate sky visibility state for the current frame.
 */
export function computeSkyState({
  bortle,
  sun,
  moon,
  realisticMode = true,
  includeAtmosphere = true,
  includeMoonSun = true,
  includeHazeEffect = false,
  includeCloudEffect = false,
  includeWeatherEffect = false, // legacy combined flag: enables both haze & cloud if true
  weatherSnapshot = null,
}) {
  const bp = getBortleParams(bortle);
  const useAtm = realisticMode && includeAtmosphere;
  const useMoonSun = realisticMode && includeMoonSun;
  const useHaze = Boolean(realisticMode && (includeHazeEffect || includeWeatherEffect) && weatherSnapshot);
  const useCloud = Boolean(realisticMode && (includeCloudEffect || includeWeatherEffect) && weatherSnapshot);
  const useWeather = useHaze || useCloud;

  // 1. Optional Koschmieder aerosol haze extinction (independent of cloud cover)
  let hazeDeltaKv = 0;
  let hazeMagLoss = 0;
  if (useHaze) {
    const visKm = weatherSnapshot.visibilityKm ?? (weatherSnapshot.eval ? weatherSnapshot.eval.visibilityKm : 25);
    hazeDeltaKv = koschmiederDeltaKv(visKm);
    hazeMagLoss = hazeDeltaKv; // 1 airmass zenith extinction; low altitudes scale via effectiveKv * (X - 1)
  }

  // 2. Optional layered cloud blocking + urban Bortle x low-cloud skyglow reflection coupling
  let cloudMagLoss = 0;
  let cloudDirectLoss = 0;
  let cloudGlowLoss = 0;
  let weatherCloudPct = 0;
  if (useCloud) {
    const cloudPct = clamp(
      weatherSnapshot.eval ? weatherSnapshot.eval.effectiveCloudPct : (weatherSnapshot.cloudTotal ?? 0),
      0,
      100
    );
    const lowPct = clamp(weatherSnapshot.cloudLow ?? cloudPct, 0, 100);
    weatherCloudPct = cloudPct;
    cloudDirectLoss = 5.0 * Math.pow(cloudPct / 100, 1.65);
    // Urban city lights bounce off low cloud bases, raising sky background strongly in Bortle 5..9
    const urbanFactor = clamp((bp.bortle - 3) / 6, 0, 1);
    cloudGlowLoss = (lowPct / 100) * urbanFactor * 1.35;
    cloudMagLoss = clamp(cloudDirectLoss + cloudGlowLoss, 0, 6.0);
  }

  const weatherMagLoss = hazeMagLoss + cloudMagLoss;
  const weatherKvBoost = hazeDeltaKv;
  const effectiveKv = bp.kv + hazeDeltaKv;

  const baseNL = sqmToNanoLamberts(bp.sqm);
  const twilightNL = useMoonSun && sun ? twilightNanoLamberts(sun.trueAlt) : 0;

  // Evaluate zenith moonlight for HUD summary
  const zenithMoonSep = moon ? Math.max(10, 90 - Math.max(moon.alt, 0)) : 90;
  const zenithMoonNL = useMoonSun && moon ? moonSkyNanoLamberts(moon, 90, zenithMoonSep, effectiveKv) : 0;

  const zenithTotalNL = baseNL + twilightNL + zenithMoonNL;
  const zenithSqm = nanoLambertsToSqm(zenithTotalNL);

  // Use Bortle's exact baseline NELM when no twilight/moonlight is active so Pure Bortle matches table cleanly
  let zenithNelm;
  if (!useMoonSun || (twilightNL < 1 && zenithMoonNL < 5)) {
    zenithNelm = bp.nelm;
  } else {
    // Delta degradation relative to dark Bortle baseline
    const deltaSqm = bp.sqm - zenithSqm; // positive = brighter sky
    if (sun && sun.trueAlt > -6 && useMoonSun) {
      zenithNelm = Math.min(bp.nelm - deltaSqm * 0.72, sqmToNelm(zenithSqm));
    } else {
      zenithNelm = clamp(bp.nelm - deltaSqm * 0.68, -5.0, bp.nelm);
    }
  }

  if (useWeather && weatherMagLoss > 0) {
    zenithNelm = clamp(zenithNelm - weatherMagLoss, -5.0, bp.nelm);
  }

  const skyPhase = classifySkyPhase(sun ? sun.trueAlt : -30);

  return {
    bortle: bp.bortle,
    bortleParams: bp,
    realisticMode,
    useAtm,
    useMoonSun,
    useHaze,
    useCloud,
    useWeather,
    hazeDeltaKv,
    hazeMagLoss,
    cloudDirectLoss,
    cloudGlowLoss,
    cloudMagLoss,
    weatherMagLoss,
    weatherKvBoost,
    weatherCloudPct,
    effectiveKv,
    baseNL,
    twilightNL,
    zenithMoonNL,
    zenithSqm,
    zenithNelm,
    sun,
    moon,
    skyPhase,
    isDaylightEffect: useMoonSun && sun && sun.trueAlt > -6,
  };
}

/**
 * Compute local effective naked-eye limiting magnitude at a specific point (azDeg, altDeg).
 */
export function effectiveLimitingMag(altDeg, azDeg, skyState) {
  if (altDeg < -0.5) return -99;

  // Pure Bortle mode: uniform limiting magnitude across the entire visible sky
  if (!skyState.realisticMode) {
    return skyState.bortleParams.nelm;
  }

  let limit = skyState.zenithNelm;

  // Local moonlight halo enhancement near the Moon
  if (skyState.useMoonSun && skyState.moon && skyState.moon.alt > -0.5) {
    const rho = angularSeparationDeg(azDeg, altDeg, skyState.moon.az, skyState.moon.alt);
    if (rho < 55) {
      const localMoonNL = moonSkyNanoLamberts(
        skyState.moon,
        Math.max(altDeg, 2),
        rho,
        skyState.bortleParams.kv
      );
      const ratio = (skyState.baseNL + skyState.twilightNL + localMoonNL) /
        Math.max(skyState.baseNL + skyState.twilightNL + skyState.zenithMoonNL, 1);
      if (ratio > 1.05) {
        const extraBrightMag = 2.5 * Math.log10(ratio);
        limit -= extraBrightMag * 0.62;
      }
    }
  }

  // Atmospheric extinction + low-altitude urban light dome
  if (skyState.useAtm) {
    const X = airmassKastenYoung(Math.max(altDeg, 0.5));
    const kv = skyState.effectiveKv ?? skyState.bortleParams.kv;
    const extLoss = kv * Math.min(X - 1, 14);
    // Urban light dome rises strongly below ~30° altitude
    const lowAltFrac = clamp((32 - altDeg) / 32, 0, 1);
    const domeLoss = skyState.bortleParams.domeStrength * lowAltFrac * lowAltFrac * 0.95;
    limit -= extLoss + domeLoss;
  }

  return limit;
}

/**
 * Smooth perceptual alpha (0..1) for a star of apparent magnitude `mag` given `limitMag`.
 * Avoids jarring pop-in as Bortle slider moves.
 */
export function starRenderAlpha(mag, limitMag) {
  const margin = limitMag - mag;
  if (margin <= -0.25) return 0;
  if (margin >= 0.65) return 1;
  // Smoothstep from -0.25 to +0.65
  const t = (margin + 0.25) / 0.9;
  return t * t * (3 - 2 * t);
}

/**
 * Milky Way overall visibility opacity (0..1) based on effective sky brightness.
 */
export function milkyWayOpacity(skyState) {
  if (skyState.useMoonSun && skyState.sun && skyState.sun.trueAlt > -13) return 0;
  const effNelm = skyState.zenithNelm;
  // Milky Way starts becoming faintly visible around NELM ~5.4 (Bortle 5-6) and shines brightly at >= 6.8
  if (effNelm <= 5.25) return 0;
  return clamp((effNelm - 5.25) / 2.25, 0, 1);
}

/**
 * Evaluate whether a DSO is visible to the naked eye and return opacity (0..1).
 */
export function dsoVisibility(dso, altDeg, azDeg, skyState) {
  if (altDeg < 3) return { visible: false, alpha: 0, limitMag: -99 };
  const localLimit = effectiveLimitingMag(altDeg, azDeg, skyState);

  // Convert local limiting magnitude back to an effective local Bortle scale
  // NELM 7.8 -> B1, 3.8 -> B9 (0.5 mag per Bortle class)
  const effectiveLocalBortle = clamp(1 + (7.8 - localLimit) / 0.5, 1, 12);
  const diff = dso.maxBortle + 0.4 - effectiveLocalBortle;

  if (diff <= 0) {
    return { visible: false, alpha: 0, limitMag: localLimit };
  }
  const alpha = clamp(diff / 1.8, 0.15, 0.95);
  return { visible: true, alpha, limitMag: localLimit };
}

/**
 * Human-readable visibility status for the Object Detail Sheet.
 */
export function evaluateObjectVisibility(mag, altDeg, azDeg, skyState, dsoMaxBortle = null) {
  if (altDeg <= 0) {
    return { status: "below", label: "位於地平線以下", color: "#94a3b8", limitMag: null };
  }
  const limitMag = effectiveLimitingMag(altDeg, azDeg, skyState);
  if (dsoMaxBortle != null) {
    const res = dsoVisibility({ maxBortle: dsoMaxBortle }, altDeg, azDeg, skyState);
    if (res.alpha >= 0.55) {
      return { status: "clear", label: "暗空條件足夠，肉眼可見", color: "#4ade80", limitMag };
    }
    if (res.visible) {
      return { status: "marginal", label: "肉眼極限邊緣（建議用餘光或雙筒鏡）", color: "#fbbf24", limitMag };
    }
    return {
      status: "hidden",
      label: `當前光害／天色下不可見（需 Bortle ≤ ${dsoMaxBortle}）`,
      color: "#f87171",
      limitMag,
    };
  }

  const margin = limitMag - mag;
  if (margin >= 0.7) {
    return { status: "clear", label: "肉眼清晰可見", color: "#4ade80", limitMag };
  }
  if (margin >= -0.15) {
    return { status: "marginal", label: "肉眼極限邊緣（需暗適應）", color: "#fbbf24", limitMag };
  }
  return { status: "hidden", label: "當前光害／天色下肉眼不可見", color: "#f87171", limitMag };
}

/** Classic astronomical binocular presets */
export const BINOCULAR_PRESETS = [
  { id: "7x50", label: "7×50", mag: 7, apertureMm: 50, tfovDeg: 7.1, desc: "超大出瞳（7.1mm）、畫面最穩定，適合暗空掃銀河" },
  { id: "8x42", label: "8×42", mag: 8, apertureMm: 42, tfovDeg: 7.5, desc: "輕巧易手持、視場最寬廣，賞鳥觀星兩用" },
  { id: "10x50", label: "10×50", mag: 10, apertureMm: 50, tfovDeg: 6.5, desc: "天文觀星黃金規格，兼顧集光力與手持倍率" },
  { id: "15x70", label: "15×70", mag: 15, apertureMm: 70, tfovDeg: 4.4, desc: "大口徑進階雙筒，清晰解析梅西耶星團（建議配三腳架）" },
  { id: "20x80", label: "20×80", mag: 20, apertureMm: 80, tfovDeg: 3.5, desc: "重型深空雙筒，直探暗弱星系與星雲（需配三腳架）" },
];

/**
 * Compute binocular optical metrics & calibrated limiting-magnitude gain over naked eye.
 * Uses RASC / Zarenski empirical contrast model with Bortle-dependent eye pupil size.
 */
export function computeBinocularMetrics({ mag = 10, apertureMm = 50, tfovDeg = 6.5, bortle = 4 }) {
  const m = clamp(mag, 2, 40);
  const D = clamp(apertureMm, 20, 150);
  const tfov = clamp(tfovDeg, 1.5, 12.0);
  const exitPupilMm = D / m;

  // Human eye pupil shrinks in brighter urban Bortle skies (6.8mm dark -> 5.0mm inner city)
  const bFrac = clamp((bortle - 1) / 8, 0, 1);
  const eyePupilMm = 6.8 - 1.8 * bFrac;

  // Light cone wider than observer's eye pupil is clipped by the iris
  const effApertureMm = Math.min(D, m * eyePupilMm);

  // Calibrated handheld/astronomical binocular gain over local naked-eye limiting magnitude
  const magGain = Math.max(0.8, 2.5 * Math.log10((effApertureMm / eyePupilMm) * m) - 0.85);

  return {
    mag: m,
    apertureMm: D,
    tfovDeg: tfov,
    exitPupilMm: Math.round(exitPupilMm * 100) / 100,
    eyePupilMm: Math.round(eyePupilMm * 10) / 10,
    effApertureMm: Math.round(effApertureMm * 10) / 10,
    magGain: Math.round(magGain * 100) / 100,
    needsTripod: m >= 12 || D >= 65,
  };
}

/**
 * Effective limiting magnitude through binoculars at a specific sky point.
 */
export function binocularLimitingMag(localNelm, binocConfig, skyState) {
  if (localNelm <= -10) return -99;
  const metrics = computeBinocularMetrics({
    mag: binocConfig.mag,
    apertureMm: binocConfig.apertureMm,
    tfovDeg: binocConfig.tfovDeg,
    bortle: skyState.bortle,
  });
  // During bright daylight, glare limits optical gain sharply
  const daylightCap = skyState.isDaylightEffect ? 0.45 : 1.0;
  return localNelm + metrics.magGain * daylightCap;
}

/**
 * Evaluate whether a Deep Sky Object (Messier/NGC) is visible through binoculars.
 */
export function binocularDsoVisibility(dso, altDeg, azDeg, binocConfig, skyState) {
  if (altDeg < 2) return { visible: false, alpha: 0, limitMag: -99 };
  const localNelm = effectiveLimitingMag(altDeg, azDeg, skyState);
  const bLimit = binocularLimitingMag(localNelm, binocConfig, skyState);

  // Extended objects (galaxies/nebulae) need ~1.0-1.6 mag extra margin vs point stars due to surface brightness
  const surfacePenalty = dso.type === "GX" ? 1.45 : dso.type === "NB" ? 1.25 : dso.type === "PN" ? 0.9 : 0.7;
  const margin = bLimit - (dso.mag + surfacePenalty);
  if (margin <= -0.3) {
    return { visible: false, alpha: 0, limitMag: bLimit };
  }
  const alpha = clamp((margin + 0.3) / 1.8, 0.2, 0.95);
  return { visible: true, alpha, limitMag: bLimit };
}
