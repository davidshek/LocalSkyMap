import {
  altAzToRaDec,
  dateToJD,
  gmstDeg,
  lstDeg,
  parallacticAngleDeg,
  raDecToAltAz,
  computeObject24hProfile,
  computeSun,
  computeMoon,
  computePlanets,
  computeDiurnalArc,
  computePlanetZodiacPath,
  bvToRgb,
  findNextRiseTime,
  findTonightDarkTime,
} from "../js/astro.js";
import {
  collectDistinctNoteLocations,
  DEFAULT_UNLOCK_HASH,
  deleteNoteById,
  exportNotesPayload,
  filterNotes,
  getNoteDisplayTitle,
  mergeImportedNotes,
  normalizeNotesStore,
  processNoteSubmission,
  sha256Hex,
  upsertNote,
  VAULT_STORAGE_KEYS,
} from "../js/vault.js";
import { findHostConstellation, IAUChartRenderer } from "../js/iau-chart.js";
import {
  computeCometPath,
  computeCometPosition,
  computeVisibleComets,
  solveCometOrbit,
} from "../js/comets.js";
import { buildCultureSearchEntries, buildSearchIndex, querySearchIndex } from "../js/search.js";
import {
  CITY_DOUBLE_STARS,
  computeAnnualAstroCalendar,
  computeMeteorRadiantAtDate,
  computeMeteorRadiantTrack,
  getActiveMeteorShowers,
  getMeteorShowerByCode,
  METEOR_SHOWERS,
  MOON_CONJUNCTION_TARGETS,
  resolveCityDoubleStars,
} from "../js/astro-calendar.js";
import {
  computeRouteLegMetrics,
  findLandmarksInCircle,
  resolveStarHopGuide,
  STAR_HOP_GUIDES,
} from "../js/star-hopping.js";
import { computeJupiterMoons, JupiterMoonsRenderer } from "../js/jupiter-moons.js";
import {
  computeMonthMoonCalendar,
  computeMoonPhysical,
  evaluateLunarFeatureLighting,
  formatLunarFeatureName,
  MoonAtlasRenderer,
  projectLunarFeature,
} from "../js/moon-atlas.js";
import {
  computeSatellitePassArc,
  computeVisibleStarlink,
  detectStarlinkTrains,
  findNextSatellitePass,
  parseGpRecord,
  propagateSatellite,
  selectLocalStarlinkWindow,
  sunUnitVectorEci,
} from "../js/satellites.js";
import {
  evaluateHourStargazing,
  findGoldenStargazingWindow,
  findNearestHkoStation,
  findNearestHkoVisibility,
  getHkLightningRegion,
  isInHongKong,
  parseHkoLightning,
} from "../js/weather.js";
import {
  airmassKastenYoung,
  binocularDsoVisibility,
  binocularLimitingMag,
  computeBinocularMetrics,
  computeSkyState,
  effectiveLimitingMag,
  koschmiederDeltaKv,
  milkyWayOpacity,
  dsoVisibility,
  starRenderAlpha,
  evaluateObjectVisibility,
} from "../js/visibility.js";
import {
  angularSeparationHorDeg,
  applyCalibrationToHorizontal,
  applyRotationMatrix3,
  azAltToEnu,
  computeLandmarkHorizontal,
  computeLockCalibration,
  enuToAzAlt,
  getNearbyGroundLandmarks,
  HK_LANDMARKS,
  scoreRefCandidateForMultiPoint,
  solveMultiPointAlignment,
} from "../js/landmarks.js";
import { estimateBortleOffline } from "../js/light-pollution.js";
import {
  buildAchievementChecklists,
  buildTonightStudyPlan,
  exportObservingLogJson,
  FIELD_HANDBOOK_CARDS,
  generateQuizQuestion,
  importObservingLogJson,
  isItemObserved,
  QuizCanvasRenderer,
  toggleObservedItem,
} from "../js/learning.js";
import { latLonToWorldPx, worldPxToLatLon } from "../js/map-picker.js";
import { createLiveProjector, SkyRenderer } from "../js/renderer.js";
import {
  COMPASS_MAX_ACCURACY_DEG,
  COMPASS_MAX_JUMP_DEG,
  COMPASS_SAFE_ALT_MAX_DEG,
  COMPASS_SAFE_ALT_MIN_DEG,
  deviceToWorldVectors,
  OrientationController,
  shortestAngleDiffDeg,
} from "../js/sensors.js";

const ROOT = (typeof import.meta.filename === "string"
  ? import.meta.filename
  : decodeURIComponent(String(import.meta.url).replace(/^file:\/\//, ""))
).replace(/\/tests\/[^/]+$/, "/");

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    print(`PASS: ${name}`);
    passed++;
  } catch (err) {
    print(`FAIL: ${name} -> ${err.message}`);
    failed++;
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || "Assertion failed");
}

function assertNear(actual, expected, tol, label) {
  if (Math.abs(actual - expected) > tol) {
    throw new Error(`${label}: expected ${expected} ± ${tol}, got ${actual}`);
  }
}

// 1. J2000.0 JD & GMST
test("J2000.0 Julian Date & GMST", () => {
  const j2000 = new Date("2000-01-01T12:00:00Z");
  assertNear(dateToJD(j2000), 2451545.0, 1e-6, "JD at J2000");
  assertNear(gmstDeg(j2000), 280.4606, 0.01, "GMST at J2000");
});

// 2. Polaris altitude in Hong Kong (~22.3°N)
test("Polaris horizontal altitude ≈ observer latitude", () => {
  const date = new Date("2026-12-23T14:00:00Z");
  const lst = lstDeg(date, 114.17);
  const hor = raDecToAltAz(37.95, 89.26, 22.3, lst, false);
  assertNear(hor.alt, 22.3, 1.0, "Polaris Alt in HK");
  assert(hor.az < 2 || hor.az > 358, `Polaris Az near North, got ${hor.az}`);
});

// 3. Winter Solstice Sun ephemeris
test("Sun ephemeris on Winter Solstice 2026-12-21", () => {
  const solstice = new Date("2026-12-21T16:00:00Z");
  const sun = computeSun(solstice, 22.3, 114.17);
  assertNear(sun.dec, -23.44, 0.2, "Winter Solstice Sun Dec");
  assertNear(sun.lonEcl, 270.0, 0.5, "Winter Solstice Ecliptic Lon");
});

// 4. Hong Kong midnight astronomical darkness
test("Sun deeply below horizon at Hong Kong midnight", () => {
  const hkMidnight = new Date("2026-12-23T16:00:00Z"); // 00:00 HKT
  const sun = computeSun(hkMidnight, 22.3578, 114.3745);
  assert(sun.trueAlt < -60, `Expected Sun alt < -60°, got ${sun.trueAlt}`);
});

// 5. Moon & 5 naked-eye planets
test("Moon & 5 Planets ephemerides produce valid coordinates & magnitudes", () => {
  const dt = new Date("2026-12-23T14:00:00Z");
  const sun = computeSun(dt, 22.3578, 114.3745);
  const moon = computeMoon(dt, 22.3578, 114.3745, sun);
  assert(moon.illumination >= 0 && moon.illumination <= 1, "Moon illumination in [0,1]");
  assert(moon.distKm > 350000 && moon.distKm < 415000, `Moon dist reasonable: ${moon.distKm}`);
  const planets = computePlanets(dt, 22.3578, 114.3745, sun);
  assert(planets.length === 5, "5 planets computed");
  for (const p of planets) {
    assert(Number.isFinite(p.ra) && Number.isFinite(p.dec) && Number.isFinite(p.mag), `${p.id} valid`);
  }
});

// 6. Kasten-Young airmass
test("Kasten-Young airmass at zenith, 30°, and horizon", () => {
  assertNear(airmassKastenYoung(90), 1.0, 0.01, "Zenith airmass");
  assertNear(airmassKastenYoung(30), 2.0, 0.02, "30° airmass");
  assert(airmassKastenYoung(0) > 35 && airmassKastenYoung(0) < 42, "Horizon airmass ~38");
});

// 7. Bortle physics: NELM, extinction, moonlight, Pure Bortle, Milky Way, DSOs
test("Bortle 1 vs 9 NELM, extinction, moonlight, Pure Bortle, Milky Way & DSO", () => {
  const nightSun = { trueAlt: -45, alt: -45, az: 0 };
  const newMoon = { alt: -20, az: 180, phaseAngle: 175, illumination: 0.01 };
  const fullMoon = { alt: 60, az: 180, phaseAngle: 3, illumination: 0.99 };

  const darkB1 = computeSkyState({ bortle: 1, sun: nightSun, moon: newMoon, realisticMode: true });
  const cityB9 = computeSkyState({ bortle: 9, sun: nightSun, moon: newMoon, realisticMode: true });
  const moonB2 = computeSkyState({ bortle: 2, sun: nightSun, moon: fullMoon, realisticMode: true });

  assert(darkB1.zenithNelm > 7.5, `Bortle 1 zenith NELM > 7.5, got ${darkB1.zenithNelm}`);
  assert(cityB9.zenithNelm < 4.1, `Bortle 9 zenith NELM < 4.1, got ${cityB9.zenithNelm}`);
  assert(moonB2.zenithNelm < darkB1.zenithNelm - 1.0, "Full Moon degrades dark sky NELM");

  const limZenith = effectiveLimitingMag(85, 0, darkB1);
  const limLow = effectiveLimitingMag(5, 0, darkB1);
  assert(limLow < limZenith - 1.0, "Horizon extinction reduces limiting mag");

  const pureB4 = computeSkyState({ bortle: 4, sun: nightSun, moon: fullMoon, realisticMode: false });
  assertNear(effectiveLimitingMag(5, 0, pureB4), effectiveLimitingMag(85, 0, pureB4), 1e-6, "Pure Bortle uniform");

  assert(milkyWayOpacity(darkB1) > 0.85, "Milky Way bright in Bortle 1");
  assert(milkyWayOpacity(cityB9) === 0, "Milky Way invisible in Bortle 9");

  const m31 = { maxBortle: 6 };
  assert(dsoVisibility(m31, 60, 0, darkB1).visible === true, "M31 visible in Bortle 1");
  assert(dsoVisibility(m31, 60, 0, cityB9).visible === false, "M31 hidden in Bortle 9");
});

// 8. Offline Light Pollution Estimator
test("Offline Bortle estimator for Hong Kong & Global landmarks", () => {
  const tst = estimateBortleOffline(22.2988, 114.1722);
  const eastDam = estimateBortleOffline(22.3578, 114.3745);
  const shuiHau = estimateBortleOffline(22.2185, 113.9180);
  const atacama = estimateBortleOffline(-22.9576, -67.7876);
  const tokyo = estimateBortleOffline(35.6812, 139.7671);

  assert(tst.bortle >= 8.5, `TST expected >=8.5, got ${tst.bortle}`);
  assert(eastDam.bortle >= 3.8 && eastDam.bortle <= 4.6, `East Dam expected ~4.1, got ${eastDam.bortle}`);
  assert(shuiHau.bortle >= 4.2 && shuiHau.bortle <= 5.2, `Shui Hau expected ~4.7, got ${shuiHau.bortle}`);
  assert(atacama.bortle <= 1.5, `Atacama expected <=1.5, got ${atacama.bortle}`);
  assert(tokyo.bortle >= 8.5, `Tokyo expected >=8.5, got ${tokyo.bortle}`);
});

// 9. B-V star color & Tonight Dark Time finder
test("B-V color conversion & tonight dark time finder", () => {
  const blueStar = bvToRgb(-0.3);
  const redStar = bvToRgb(1.8);
  assert(blueStar[2] > blueStar[0], "Blue star B > R");
  assert(redStar[0] > redStar[2], "Red star R > B");

  const noonHK = new Date("2026-12-23T04:00:00Z"); // 12:00 HKT
  const darkTime = findTonightDarkTime(noonHK, 22.3578, 114.3745);
  const sunAtDark = computeSun(darkTime, 22.3578, 114.3745);
  assert(sunAtDark.trueAlt < -18, `findTonightDarkTime should land in astro night, got Sun alt ${sunAtDark.trueAlt}`);
});

// 10. Simulate actual visible star count across Bortle 1, 4, 9 using real data/stars.json
test("Real star catalog visibility count scales realistically across Bortle 1, 4, 9", () => {
  const raw = readFile(ROOT + "data/stars.json");
  const catalog = JSON.parse(raw);
  assert(catalog.stars.length > 9000, `Catalog stars > 9000, got ${catalog.stars.length}`);

  const date = new Date("2026-12-23T14:00:00Z"); // 22:00 HKT winter sky
  const lat = 22.3578;
  const lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const newMoon = { alt: -30, az: 0, phaseAngle: 180, illumination: 0 };

  const countForBortle = (b) => {
    const sky = computeSkyState({ bortle: b, sun, moon: newMoon, realisticMode: true });
    let cnt = 0;
    for (const s of catalog.stars) {
      if (s[3] > sky.zenithNelm + 0.35) break;
      const hor = raDecToAltAz(s[1], s[2], lat, lst, false);
      if (hor.alt <= 0) continue;
      const lim = effectiveLimitingMag(hor.alt, hor.az, sky);
      if (starRenderAlpha(s[3], lim) > 0.02) cnt++;
    }
    return cnt;
  };

  const c1 = countForBortle(1);
  const c4 = countForBortle(4);
  const c9 = countForBortle(9);
  print(`   Simulated HK 22:00 visible stars -> Bortle 1: ${c1}, Bortle 4: ${c4}, Bortle 9: ${c9}`);
  assert(c1 > 4000, `Bortle 1 should show >4000 stars, got ${c1}`);
  assert(c4 > 800 && c4 < c1, `Bortle 4 should show 800..c1 stars, got ${c4}`);
  assert(c9 > 15 && c9 < 250, `Bortle 9 should show ~15..250 stars, got ${c9}`);
});

// 11. AR Rectilinear & Pure Live Stereographic projection / unprojection round-trip accuracy
test("AR pinhole & Live stereographic unproject(project(az, alt)) round-trip < 0.01°", () => {
  const views = [
    { liveAz: 180, liveAlt: 30, liveRoll: 0, liveFov: 64 },
    { liveAz: 5, liveAlt: 55, liveRoll: 0.25, liveFov: 70 },
    { liveAz: 352, liveAlt: -5, liveRoll: -0.18, liveFov: 58 },
  ];
  const samples = [
    [180, 30], [192.5, 42.3], [164.2, 15.8],
    [5, 55], [358.4, 62.1], [18.7, 44.0],
    [352, -5], [359.5, 8.2], [341.0, 2.5],
  ];

  for (const arCameraActive of [true, false]) {
    for (let vi = 0; vi < views.length; vi++) {
      const proj = createLiveProjector(393, 852, views[vi], arCameraActive);
      // Center pixel must unproject to exact camera look direction
      const center = proj.unproject(393 * 0.5, 852 * 0.5);
      let dAzCenter = Math.abs(center.az - views[vi].liveAz);
      if (dAzCenter > 180) dAzCenter = 360 - dAzCenter;
      assertNear(dAzCenter, 0, 1e-4, `Center Az (ar=${arCameraActive})`);
      assertNear(center.alt, views[vi].liveAlt, 1e-4, `Center Alt (ar=${arCameraActive})`);

      // Round-trip test for points within FOV
      for (let si = vi * 3; si < vi * 3 + 3; si++) {
        const [az, alt] = samples[si];
        const pt = proj.project(az, alt);
        assert(pt !== null, `Point (${az}, ${alt}) should project in view`);
        const back = proj.unproject(pt.x, pt.y);
        assert(back !== null, `Unproject returned null`);
        let dAz = Math.abs(back.az - az);
        if (dAz > 180) dAz = 360 - dAz;
        assertNear(dAz, 0, 0.01, `Round-trip Az (ar=${arCameraActive}, pt=${az},${alt})`);
        assertNear(back.alt, alt, 0.01, `Round-trip Alt (ar=${arCameraActive}, pt=${az},${alt})`);
      }
    }
  }
});

// 12. altAzToRaDec <-> raDecToAltAz inverse round-trip
test("altAzToRaDec <-> raDecToAltAz round-trip < 0.01°", () => {
  const lat = 22.3578;
  const lst = 128.4;
  for (const [ra, dec] of [[83.82, -5.39], [247.35, -26.43], [37.95, 89.26], [10.68, 41.27]]) {
    const hor = raDecToAltAz(ra, dec, lat, lst, false);
    const back = altAzToRaDec(hor.az, hor.alt, lat, lst);
    let dRa = Math.abs(back.ra - ra);
    if (dRa > 180) dRa = 360 - dRa;
    assertNear(dRa * Math.cos((dec * Math.PI) / 180), 0, 0.01, `RA round-trip for ${ra},${dec}`);
    assertNear(back.dec, dec, 0.01, `Dec round-trip for ${ra},${dec}`);
  }
});

// 13. Binocular optical physics & Messier visibility
test("Binocular optical limiting magnitude & Messier DSO visibility", () => {
  const m7x50 = computeBinocularMetrics({ mag: 7, apertureMm: 50, tfovDeg: 7.1, bortle: 4 });
  const m10x50 = computeBinocularMetrics({ mag: 10, apertureMm: 50, tfovDeg: 6.5, bortle: 4 });
  const m15x70 = computeBinocularMetrics({ mag: 15, apertureMm: 70, tfovDeg: 4.4, bortle: 4 });

  assertNear(m10x50.exitPupilMm, 5.0, 0.01, "10x50 exit pupil");
  assert(m10x50.magGain > m7x50.magGain, `10x50 gain (${m10x50.magGain}) > 7x50 (${m7x50.magGain})`);
  assert(m15x70.magGain > m10x50.magGain, `15x70 gain (${m15x70.magGain}) > 10x50 (${m10x50.magGain})`);
  assert(m10x50.magGain >= 3.2 && m10x50.magGain <= 4.3, `10x50 gain realistic: ${m10x50.magGain}`);

  const nightSun = { trueAlt: -45, alt: -45, az: 0 };
  const newMoon = { alt: -20, az: 180, phaseAngle: 175, illumination: 0.01 };
  const cityB8 = computeSkyState({ bortle: 8, sun: nightSun, moon: newMoon, realisticMode: true });
  const m13 = { id: "M13", type: "GC", mag: 5.8 };
  assert(binocularDsoVisibility(m13, 55, 180, { mag: 10, apertureMm: 50, tfovDeg: 6.5 }, cityB8).visible === true, "M13 visible in 10x50 even from Bortle 8");
});

// 14. Deep star spatial catalog & all 110 Messier objects integrity
test("Deep star catalog (8.5 mag spatial grid) & all 110 Messier objects", () => {
  const deep = JSON.parse(readFile(ROOT + "data/stars_deep.json"));
  assert(deep.count > 40000, `Expected >40,000 deep stars, got ${deep.count}`);
  assert(Object.keys(deep.cells).length === 288, `Expected 288 spatial cells, got ${Object.keys(deep.cells).length}`);

  const dsos = JSON.parse(readFile(ROOT + "data/dsos.json"));
  const ids = new Set(dsos.map((d) => d.id));
  for (let m = 1; m <= 110; m++) {
    assert(ids.has(`M${m}`), `Missing Messier object M${m}`);
  }
});

// 15. Geodetic landmark bearing/elevation & 1-tap wrap-around calibration lock
test("AR geodetic landmark bearing/elevation & 1-tap calibration lock", () => {
  const peak = HK_LANDMARKS.find((l) => l.id === "hk-victoria");
  // From Tsim Sha Tsui (22.2988, 114.1722, 10m) looking at Victoria Peak (22.2759, 114.1455, 552m)
  const h = computeLandmarkHorizontal(22.2988, 114.1722, 10, peak);
  assert(h.distKm > 3.2 && h.distKm < 4.2, `TST->Peak distance ~3.7km, got ${h.distKm}`);
  assert(h.az > 215 && h.az < 240, `TST->Peak bearing SW (~227°), got ${h.az}`);
  assert(h.alt > 7 && h.alt < 10.5, `TST->Peak apparent alt ~8.2°, got ${h.alt}`);

  const nearby = getNearbyGroundLandmarks(22.3578, 114.3745, 50, [], 35);
  assert(nearby.length >= 20, `East Dam should have >=20 HK landmarks within 35km, got ${nearby.length}`);

  // 1-tap lock across 0°/360° wrap
  const lockGround = computeLockCalibration({
    rawAz: 355,
    rawAlt: 12,
    targetAz: 10,
    targetAlt: 8.2,
    calibrateAltitude: false,
    currentAltOffset: 0,
  });
  assertNear(lockGround.azOffsetDeg, 15.0, 0.01, "Wrap-around Az lock offset");
  assertNear(lockGround.altOffsetDeg, 0.0, 0.01, "Ground lock keeps Alt=0 by default");

  const lockMoon = computeLockCalibration({
    rawAz: 185,
    rawAlt: 40,
    targetAz: 178.5,
    targetAlt: 43.2,
    calibrateAltitude: true,
    currentAltOffset: 0,
  });
  assertNear(lockMoon.azOffsetDeg, -6.5, 0.01, "Celestial Az lock");
  assertNear(lockMoon.altOffsetDeg, 3.2, 0.01, "Celestial Alt lock");
});

// 16. Official IAU 88 constellation bounds & host constellation point-in-polygon lookup
test("IAU 88 constellation bounds & host point-in-polygon lookup", () => {
  const bounds = JSON.parse(readFile(ROOT + "data/constellation_bounds.json"));
  const uniqueIds = new Set(bounds.map((b) => b.id));
  assert(uniqueIds.size >= 88, `Expected >=88 IAU bounds, got ${uniqueIds.size}`);

  // Antares (RA 247.35, Dec -26.43) -> Sco; M42 (83.82, -5.39) -> Ori; M31 (10.68, 41.27) -> And
  assert(findHostConstellation(247.35, -26.43, bounds) === "Sco", "Antares should be in Sco");
  assert(findHostConstellation(83.82, -5.39, bounds) === "Ori", "M42 should be in Ori");
  assert(findHostConstellation(10.685, 41.269, bounds) === "And", "M31 should be in And");
});

// 17. Offline Search Engine across stars, HIP, Messier, constellations & planets
test("Offline search engine matches Chinese, English, Messier, constellations & HIP", () => {
  const catalogs = {
    stars: JSON.parse(readFile(ROOT + "data/stars.json")),
    constellations: JSON.parse(readFile(ROOT + "data/constellations.json")),
    dsos: JSON.parse(readFile(ROOT + "data/dsos.json")),
  };
  const idx = buildSearchIndex(catalogs);
  const date = new Date("2026-12-23T14:00:00Z");
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });
  const ctx = { date, lat, lon, lst, sun, moon, planets, skyState };

  const r1 = querySearchIndex(idx, { ...ctx, query: "心宿二" });
  assert(r1.length > 0 && r1[0].nameEn === "Antares", `Expected Antares for 心宿二, got ${r1[0]?.nameEn}`);

  const r2 = querySearchIndex(idx, { ...ctx, query: "M42" });
  assert(r2.length > 0 && r2[0].shortId === "M42", `Expected M42, got ${r2[0]?.shortId}`);

  const r3 = querySearchIndex(idx, { ...ctx, query: "HIP 32349" });
  assert(r3.length > 0 && r3[0].hip === 32349, `Expected Sirius HIP 32349, got ${r3[0]?.hip}`);

  const r4 = querySearchIndex(idx, { ...ctx, query: "天蠍座" });
  assert(r4.length > 0 && r4[0].constId === "Sco", `Expected Sco for 天蠍座, got ${r4[0]?.constId}`);

  const r5 = querySearchIndex(idx, { ...ctx, query: "木星" });
  assert(r5.length > 0 && r5[0].kind === "planet", `Expected Jupiter planet, got ${r5[0]?.kind}`);

  const tonight = querySearchIndex(idx, { ...ctx, query: "", category: "tonight" });
  assert(tonight.length >= 10, `Expected >=10 tonight recommendations, got ${tonight.length}`);
});

// 18. Next rise-time calculator (rises, circumpolar, never)
test("findNextRiseTime accurately handles rising, circumpolar, and never-rising targets", () => {
  const date = new Date("2026-12-23T14:00:00Z"); // 22:00 HKT — Antares is below horizon in HK!
  const lat = 22.3578, lon = 114.3745;

  const antaresRise = findNextRiseTime({ kind: "star", ra: 247.35, dec: -26.43 }, date, lat, lon, 5);
  assert(antaresRise.status === "rises" && antaresRise.date instanceof Date, `Antares should rise in next 24h, got ${antaresRise.status}`);
  const altAtRise = raDecToAltAz(247.35, -26.43, lat, lstDeg(antaresRise.date, lon), true).alt;
  assertNear(altAtRise, 5.0, 0.8, "Antares altitude at predicted rise time");

  const polaris = findNextRiseTime({ kind: "star", ra: 37.95, dec: 89.26 }, date, lat, lon, 5);
  assert(polaris.status === "circumpolar", `Polaris should be circumpolar in HK, got ${polaris.status}`);

  const southPole = findNextRiseTime({ kind: "star", ra: 0, dec: -85.0 }, date, lat, lon, 5);
  assert(southPole.status === "never", `Dec -85° should never rise in HK, got ${southPole.status}`);
});

// 19. 24-hour visibility profile (rise, set, transit, twilight arrows, best observing window)
test("computeObject24hProfile computes 97-point curve, transit, rise/set & tonight bestWindow", () => {
  const afternoonHK = new Date("2026-12-23T07:26:00Z"); // 15:26 HKT
  const lat = 22.3578, lon = 114.3745;

  // M42 Orion Nebula (RA 83.822, Dec -5.391) peaks ~62.2° in HK during winter night!
  const prof = computeObject24hProfile({ kind: "dso", id: "dso-M42", ra: 83.822, dec: -5.391 }, afternoonHK, lat, lon);
  assert(prof.points.length === 97, `Expected 97 points, got ${prof.points.length}`);
  assert(prof.hourlyArrows.length === 12, `Expected 12 2-hourly arrows, got ${prof.hourlyArrows.length}`);
  assertNear(prof.transitAlt, 62.25, 1.5, "M42 transit alt in HK");
  assert(prof.riseTime instanceof Date && prof.setTime instanceof Date, "M42 should have rise & set times");
  assert(prof.bestWindow !== null && prof.bestWindow.peakAlt > 55, "M42 should have rich dark-sky observing window tonight");

  const polarisProf = computeObject24hProfile({ kind: "star", ra: 37.95, dec: 89.26 }, afternoonHK, lat, lon);
  assert(polarisProf.status === "circumpolar", `Polaris should be circumpolar, got ${polarisProf.status}`);
});

// 20. Daytime "今晚推薦" evaluates tonight's dark sky and includes observingSummary
test("Daytime Tonight's Best evaluates tonight dark sky with observing window summaries", () => {
  const catalogs = {
    stars: JSON.parse(readFile(ROOT + "data/stars.json")),
    constellations: JSON.parse(readFile(ROOT + "data/constellations.json")),
    dsos: JSON.parse(readFile(ROOT + "data/dsos.json")),
  };
  const idx = buildSearchIndex(catalogs);
  const afternoonHK = new Date("2026-12-23T07:26:00Z"); // 15:26 HKT (daytime!)
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(afternoonHK, lon);
  const sun = computeSun(afternoonHK, lat, lon);
  const moon = computeMoon(afternoonHK, lat, lon, sun);
  const planets = computePlanets(afternoonHK, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });

  const tonight = querySearchIndex(idx, {
    query: "", category: "tonight", date: afternoonHK, lat, lon, lst, sun, moon, planets, skyState,
  });
  assert(tonight.length >= 12, `Expected >=12 tonight picks even at 15:26 HKT, got ${tonight.length}`);
  const withWindow = tonight.filter((t) => t.hasGoodWindow);
  assert(withWindow.length >= 10, `Expected >=10 tonight picks with dark-sky observing window, got ${withWindow.length}`);
});

// 21. Stargazing weather scoring engine (clear, overcast, dew risk, rain, HKO lightning/warning)
test("Stargazing weather scoring handles clear dark sky, overcast, dew risk & HKO alerts", () => {
  const clearDry = evaluateHourStargazing({
    cloudTotal: 5, cloudLow: 0, cloudMid: 5, cloudHigh: 0,
    visibilityKm: 35, rh: 52, tempC: 18, dewPointC: 8, precipProb: 0, windKmh: 10,
  });
  assert(clearDry.score >= 90 && clearDry.tierKey === "excellent", `Clear sky should score >=90, got ${clearDry.score}`);
  assert(!clearDry.dewRisk && !clearDry.windWarn && !clearDry.precipWarn, "Clear dry sky should have no warnings");

  const thinCirrus = evaluateHourStargazing({
    cloudTotal: 60, cloudLow: 0, cloudMid: 0, cloudHigh: 60,
    visibilityKm: 28, rh: 60, tempC: 20, dewPointC: 12, precipProb: 5, windKmh: 12,
  });
  const thickLow = evaluateHourStargazing({
    cloudTotal: 60, cloudLow: 60, cloudMid: 0, cloudHigh: 0,
    visibilityKm: 28, rh: 60, tempC: 20, dewPointC: 12, precipProb: 5, windKmh: 12,
  });
  assert(thinCirrus.score > thickLow.score, `Thin high cirrus (${thinCirrus.score}) should outscore low cloud (${thickLow.score})`);

  const mountainFog = evaluateHourStargazing({
    cloudTotal: 90, cloudLow: 85, cloudMid: 30, cloudHigh: 0,
    visibilityKm: 4.5, rh: 96, tempC: 14.2, dewPointC: 13.7, precipProb: 65, windKmh: 45,
  });
  assert(mountainFog.score <= 25 && mountainFog.dewRisk && mountainFog.windWarn && mountainFog.precipWarn,
    `Foggy/windy/rainy peak should score <=25 with all flags, got ${mountainFog.score}`);

  const lightningHit = evaluateHourStargazing(
    { cloudTotal: 15, cloudLow: 10, cloudMid: 5, cloudHigh: 0, visibilityKm: 30, rh: 65, tempC: 24, dewPointC: 17, precipProb: 10, windKmh: 12 },
    { hkoLightningRegion: 4, hkoLightningAll: 9 }
  );
  assert(lightningHit.score <= 15 && lightningHit.severeWarn, `Active local lightning must cap score <=15, got ${lightningHit.score}`);

  // Golden window detector picks contiguous >=60 block
  const baseMs = Date.parse("2026-12-23T11:00:00Z"); // 19:00 HKT
  const sampleNight = [
    { timeMs: baseMs, sunAlt: -15, eval: { score: 40, effectiveCloudPct: 60 } },
    { timeMs: baseMs + 3600000, sunAlt: -25, eval: { score: 78, effectiveCloudPct: 18 } },
    { timeMs: baseMs + 7200000, sunAlt: -35, eval: { score: 88, effectiveCloudPct: 8 } },
    { timeMs: baseMs + 10800000, sunAlt: -45, eval: { score: 82, effectiveCloudPct: 12 } },
    { timeMs: baseMs + 14400000, sunAlt: -50, eval: { score: 35, effectiveCloudPct: 70 } },
  ];
  const golden = findGoldenStargazingWindow(sampleNight);
  assert(golden && golden.isGood && golden.startMs === baseMs + 3600000 && golden.avgScore >= 80,
    `Golden window should pick 3-hour clear block, got ${JSON.stringify(golden)}`);
});

// 22. Hong Kong bounds detection & HKO nearest station / LTMV / LHL parsing
test("HKO station matching, visibility LTMV & lightning LHL region detection", () => {
  assert(isInHongKong(22.4119, 114.1233), "Tai Mo Shan should be in HK");
  assert(isInHongKong(22.3578, 114.3745), "High Island East Dam should be in HK");
  assert(!isInHongKong(35.6762, 139.6503), "Tokyo should NOT be in HK");

  const nearest = findNearestHkoStation(22.3578, 114.3745, [
    { place: "香港天文台", value: 21 },
    { place: "西貢", value: 19 },
    { place: "赤鱲角", value: 22 },
  ]);
  assert(nearest && nearest.place === "西貢" && nearest.distKm < 12, `East Dam nearest HKO station should be 西貢, got ${nearest?.place}`);

  const vis = findNearestHkoVisibility(22.3578, 114.3745, [
    ["202612231630", "中環", "35 公里"],
    ["202612231630", "赤鱲角", "9 公里"],
    ["202612231630", "西灣河", "50 公里"],
    ["202612231630", "橫瀾島", "24 公里"],
  ]);
  assert(vis && (vis.place === "西灣河" || vis.place === "橫瀾島") && vis.visKm >= 20, `East Dam LTMV match failed: ${JSON.stringify(vis)}`);

  assert(getHkLightningRegion(22.3578, 114.3745) === "新界東", "East Dam should be 新界東");
  assert(getHkLightningRegion(22.25, 113.94) === "大嶼山", "Lantau should be 大嶼山");
  const lhl = parseHkoLightning([
    ["202612231500-202612231559", "雲對地", "新界東", "3"],
    ["202612231500-202612231559", "雲對雲", "新界東", "2"],
    ["202612231500-202612231559", "雲對地", "新界西", "1"],
  ], "新界東");
  assert(lhl.regionTotal === 5 && lhl.totalAll === 6, `LHL parsing expected 5/6, got ${lhl.regionTotal}/${lhl.totalAll}`);
});

// 23. Opt-in real-time cloud/haze limiting magnitude attenuation in visibility.js
test("Opt-in weather attenuation preserves Bortle default (OFF) and dims sky realistically when ON", () => {
  const darkSun = { trueAlt: -30 };
  const noMoon = { alt: -30, az: 0, phaseAngle: 180, illumination: 0 };
  const cloudySnap = { eval: { effectiveCloudPct: 80 }, visibilityKm: 8 };

  const baseSky = computeSkyState({
    bortle: 4, sun: darkSun, moon: noMoon, realisticMode: true,
    includeWeatherEffect: false, weatherSnapshot: cloudySnap,
  });
  assertNear(baseSky.zenithNelm, 6.3, 0.05, "Default OFF weather effect must preserve exact Bortle 4 NELM");

  const cloudySky = computeSkyState({
    bortle: 4, sun: darkSun, moon: noMoon, realisticMode: true,
    includeWeatherEffect: true, weatherSnapshot: cloudySnap,
  });
  assert(cloudySky.useWeather && cloudySky.weatherMagLoss > 2.5, `80% cloud + 8km haze should cause >2.5 mag loss, got ${cloudySky.weatherMagLoss}`);
  assert(cloudySky.zenithNelm < baseSky.zenithNelm - 2.5, `Cloudy zenithNelm (${cloudySky.zenithNelm}) should drop >2.5 mag`);

  const baseLowAlt = effectiveLimitingMag(15, 180, baseSky);
  const cloudyLowAlt = effectiveLimitingMag(15, 180, cloudySky);
  assert(cloudyLowAlt < baseLowAlt - 3.0, "Low-altitude stars should experience extra haze extinction");
});

// 24. IAU Finder Chart magnitude filter smoke test (stars & DSOs filtered + legend renders cleanly)
test("IAU Finder Chart maxMagFilter filters stars & DSOs and renders dimmed legend without errors", () => {
  const catalogs = {
    stars: JSON.parse(readFile(ROOT + "data/stars.json")),
    constellations: JSON.parse(readFile(ROOT + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(ROOT + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(ROOT + "data/dsos.json")),
  };

  // Minimal mock Canvas2D context for headless WebKit JSC smoke testing
  const noop = () => {};
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 380, height: 480,
    getBoundingClientRect: () => ({ width: 380, height: 480 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const chart = new IAUChartRenderer(mockCanvas);
  const target = { kind: "star", nameZh: "心宿二", nameEn: "Antares", ra: 247.35, dec: -26.43, mag: 1.06 };
  chart.focusTarget(target, catalogs.constellationBounds);

  chart.render({ catalogs, target, theme: "light", maxMagFilter: null });
  const fullStars = chart.lastVisibleStarCount;
  const fullDsos = chart.lastVisibleDsoCount;

  chart.render({ catalogs, target, theme: "light", maxMagFilter: 3.0 });
  const filteredStars = chart.lastVisibleStarCount;
  const filteredDsos = chart.lastVisibleDsoCount;

  print(`   IAU Scorpius mag filter -> Full: ${fullStars} stars / ${fullDsos} DSOs | <=3.0 mag: ${filteredStars} stars / ${filteredDsos} DSOs`);
  assert(fullStars > 80 && filteredStars > 5 && filteredStars < fullStars * 0.35,
    `Expected strong star reduction at <=3.0 mag (full=${fullStars}, filtered=${filteredStars})`);
  assert(filteredDsos <= fullDsos && filteredDsos === 0,
    `No Scorpius DSOs should be <=3.0 mag (got ${filteredDsos} vs full ${fullDsos})`);
});

// 25. Koschmieder 1/V haze extinction, independent Haze vs Cloud toggles & Bortle x low-cloud coupling
test("Koschmieder 1/V extinction, independent Haze/Cloud toggles & urban low-cloud coupling", () => {
  assertNear(koschmiederDeltaKv(30), 0, 1e-6, "Clean 30km air should have 0 excess delta k_v");
  const dk15 = koschmiederDeltaKv(15);
  const dk10 = koschmiederDeltaKv(10);
  const dk5 = koschmiederDeltaKv(5);
  assertNear(dk10, 0.195, 0.015, "10km visibility Koschmieder delta k_v");
  assert(dk5 > dk10 * 2.2 && dk10 > dk15, `Non-linear 1/V curve expected: dk15=${dk15}, dk10=${dk10}, dk5=${dk5}`);

  const darkSun = { trueAlt: -30 };
  const noMoon = { alt: -30, az: 0, phaseAngle: 180, illumination: 0 };
  const snap = { eval: { effectiveCloudPct: 90 }, cloudLow: 90, visibilityKm: 10 };

  // Independent Haze-only mode must NOT be attenuated by 90% cloud cover!
  const hazeOnly = computeSkyState({
    bortle: 4, sun: darkSun, moon: noMoon, realisticMode: true,
    includeHazeEffect: true, includeCloudEffect: false, weatherSnapshot: snap,
  });
  assert(hazeOnly.useHaze && !hazeOnly.useCloud, "Only haze flag should be active");
  assertNear(hazeOnly.cloudMagLoss, 0, 1e-6, "Haze-only mode must have 0 cloud loss");
  assertNear(hazeOnly.hazeDeltaKv, dk10, 1e-5, "Haze-only delta k_v should match Koschmieder");
  const lowAltHaze = effectiveLimitingMag(15, 180, hazeOnly);
  const baseSky = computeSkyState({ bortle: 4, sun: darkSun, moon: noMoon, realisticMode: true });
  const lowAltBase = effectiveLimitingMag(15, 180, baseSky);
  assert(lowAltBase - lowAltHaze > 0.7, `Low-alt 15° haze extinction should exceed 0.7 mag, got ${lowAltBase - lowAltHaze}`);

  // Urban Bortle 9 low-cloud skyglow coupling must penalize more than dark-sky Bortle 2!
  const darkCloud = computeSkyState({
    bortle: 2, sun: darkSun, moon: noMoon, realisticMode: true,
    includeHazeEffect: false, includeCloudEffect: true, weatherSnapshot: snap,
  });
  const urbanCloud = computeSkyState({
    bortle: 9, sun: darkSun, moon: noMoon, realisticMode: true,
    includeHazeEffect: false, includeCloudEffect: true, weatherSnapshot: snap,
  });
  assert(darkCloud.cloudGlowLoss === 0, `Dark Bortle 2 should have 0 urban cloud reflection, got ${darkCloud.cloudGlowLoss}`);
  assert(urbanCloud.cloudGlowLoss > 1.0 && urbanCloud.cloudMagLoss > darkCloud.cloudMagLoss + 0.8,
    `Urban Bortle 9 low cloud (${urbanCloud.cloudMagLoss}) must lose significantly more than Bortle 2 (${darkCloud.cloudMagLoss})`);
});

// 26. IAU Finder Chart Binocular FOV Circle loads stars_deep.json & reveals deep stars + DSOs inside circle
test("IAU Finder Chart binocular lens reveals stars_deep.json (6.85..8.5 mag) & Messier DSOs inside FOV", () => {
  const catalogs = {
    stars: JSON.parse(readFile(ROOT + "data/stars.json")),
    starsDeep: JSON.parse(readFile(ROOT + "data/stars_deep.json")),
    constellations: JSON.parse(readFile(ROOT + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(ROOT + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(ROOT + "data/dsos.json")),
  };
  const noop = () => {};
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 380, height: 480,
    getBoundingClientRect: () => ({ width: 380, height: 480 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const chart = new IAUChartRenderer(mockCanvas);
  const target = { kind: "star", nameZh: "心宿二", nameEn: "Antares", ra: 247.35, dec: -26.43, mag: 1.06 };
  chart.focusTarget(target, catalogs.constellationBounds);

  // Compare binocular FOV WITH stars_deep.json (<=8.5M) vs WITHOUT stars_deep.json (<=6.85M) vs city <=4.0M
  chart.render({
    catalogs: { ...catalogs, starsDeep: null },
    target,
    theme: "light",
    showBinocCircle: true,
    binocConfig: { mag: 10, apertureMm: 50, tfovDeg: 6.5 },
    maxMagFilter: 4.0,
    binocLimitMag: 4.0,
  });
  const nakedInFov = chart.lastBinocStarCount;

  chart.render({
    catalogs: { ...catalogs, starsDeep: null },
    target,
    theme: "light",
    showBinocCircle: true,
    binocConfig: { mag: 10, apertureMm: 50, tfovDeg: 6.5 },
    maxMagFilter: 4.0,
    binocLimitMag: 8.5,
  });
  const mainOnlyInFov = chart.lastBinocStarCount;

  chart.render({
    catalogs,
    target,
    theme: "light",
    showBinocCircle: true,
    binocConfig: { mag: 10, apertureMm: 50, tfovDeg: 6.5 },
    maxMagFilter: 4.0,
    binocLimitMag: 8.5,
  });

  print(`   IAU Antares 10x50 6.5° FOV -> <=4.0M: ${nakedInFov} | <=6.85M: ${mainOnlyInFov} | <=8.5M (stars_deep): ${chart.lastBinocStarCount} stars, ${chart.lastBinocDsoCount} DSOs`);
  assert(chart.lastBinocStarCount >= 30 && chart.lastBinocStarCount > mainOnlyInFov * 2,
    `stars_deep.json should more than double in-FOV stars (main=${mainOnlyInFov}, deep=${chart.lastBinocStarCount})`);
  assert(chart.lastBinocStarCount > nakedInFov * 5,
    `10x50 lens should reveal >5x stars vs 4.0M city sky (naked=${nakedInFov}, binoc=${chart.lastBinocStarCount})`);
  assert(chart.lastBinocDsoCount >= 1, `10x50 FOV around Antares should reveal M4 (globular cluster), got ${chart.lastBinocDsoCount}`);
});

// 27. Web Mercator map picker projection round-trip precision
test("Map picker Web Mercator latLonToWorldPx <-> worldPxToLatLon round-trip < 0.0001°", () => {
  const pts = [
    [22.3578, 114.3745], // HK East Dam
    [35.6762, 139.6503], // Tokyo
    [51.5074, -0.1278],  // London
    [-33.8688, 151.2093], // Sydney
    [64.1466, -21.9426], // Reykjavik
  ];
  for (const z of [4, 10.6, 15]) {
    for (const [lat, lon] of pts) {
      const px = latLonToWorldPx(lat, lon, z);
      const back = worldPxToLatLon(px.x, px.y, z);
      assertNear(back.lat, lat, 1e-4, `Mercator lat z=${z}`);
      assertNear(back.lon, lon, 1e-4, `Mercator lon z=${z}`);
    }
  }
});

// 28. 13-Culture World Sky Atlas integrity check (Stellarium HIP data)
test("All 13 sky cultures manifest & JSONs are valid with authentic Traditional Chinese asterisms", () => {
  const root = ROOT;
  const manifest = JSON.parse(readFile(root + "data/skycultures/manifest.json"));
  assert(manifest.length === 13, `Expected 13 sky cultures in manifest, got ${manifest.length}`);

  const requiredIds = [
    "western", "chinese", "modern_rey", "japanese", "korean", "tibetan", "mongolian",
    "arabic_al-sufi", "greek_almagest", "egyptian", "indian_nakshatras", "norse", "hawaiian_starlines",
  ];
  for (const id of requiredIds) {
    const entry = manifest.find((m) => m.id === id);
    assert(entry, `Missing culture ${id} in manifest`);
    const filePath = root + entry.file.replace(/^\.\//, "");
    const items = JSON.parse(readFile(filePath));
    assert(items.length === entry.count && items.length >= 4, `Culture ${id} expected ${entry.count} items, got ${items.length}`);
    for (const c of items) {
      assert(c.ra >= 0 && c.ra <= 360 && c.dec >= -90 && c.dec <= 90, `Invalid coords in ${id}/${c.id}`);
      assert(Array.isArray(c.lines) && c.lines.length >= 1, `Empty lines in ${id}/${c.id}`);
    }
  }

  const ch = JSON.parse(readFile(root + "data/skycultures/chinese.json"));
  const chNames = new Set(ch.map((x) => x.zh));
  for (const must of ["參宿", "心宿", "畢宿", "北斗", "紫微左垣", "織女", "河鼓"]) {
    assert(chNames.has(must), `Expected Traditional Chinese asterism "${must}" in chinese.json`);
  }
});

// 29. Dual Sky-Culture Comparison Overlay smoke test in SkyRenderer
test("SkyRenderer renders primary (Western) + comparison (Chinese) sky cultures simultaneously", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    milkyway: JSON.parse(readFile(root + "data/milkyway.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const chinese = JSON.parse(readFile(root + "data/skycultures/chinese.json"));

  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    createRadialGradient: () => grad, createLinearGradient: () => grad,
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 393, height: 852,
    getBoundingClientRect: () => ({ width: 393, height: 852 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const renderer = new SkyRenderer(mockCanvas);
  const date = new Date("2026-12-23T14:00:00Z"); // 22:00 HKT winter sky
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });

  renderer.render({
    catalogs,
    lat,
    lst,
    skyState,
    sun,
    moon,
    planets,
    view: { mode: "planisphere", zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0, liveAz: 180, liveAlt: 35, liveRoll: 0, liveFov: 68 },
    options: { nightVision: false, arCameraActive: false, labelLang: "both", showConstellations: true, showLabels: true, showMilkyWay: true, showDsos: true, showGrid: false },
    selectedId: null,
    primaryCultureData: catalogs.constellations,
    compareCultureData: chinese,
    nowMs: 1000,
  });

  print(`   Dual-culture overlay labels drawn -> Western: ${renderer.lastPrimaryLabelCount}, Chinese: ${renderer.lastCompareLabelCount}`);
  assert(renderer.lastPrimaryLabelCount >= 12, `Expected >=12 primary Western labels, got ${renderer.lastPrimaryLabelCount}`);
  assert(renderer.lastCompareLabelCount >= 10, `Expected >=10 comparison Chinese labels, got ${renderer.lastCompareLabelCount}`);
});

// 30. IAU Finder Chart Multi-Culture Overlay Comparison smoke test (light/dark/night-vision + overlay vs culture-only)
test("IAU Finder Chart overlays comparison sky cultures (Chinese on Scorpius) cleanly across all themes", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(root + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const chinese = JSON.parse(readFile(root + "data/skycultures/chinese.json"));

  const noop = () => {};
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    measureText: (t) => ({ width: String(t).length * 9 }),
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 380, height: 480,
    getBoundingClientRect: () => ({ width: 380, height: 480 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const chart = new IAUChartRenderer(mockCanvas);
  const target = { kind: "star", nameZh: "心宿二", nameEn: "Antares", ra: 247.35, dec: -26.43, mag: 1.06 };
  chart.focusTarget(target, catalogs.constellationBounds);

  for (const theme of ["light", "dark", "night-vision"]) {
    for (const showWesternLines of [true, false]) {
      chart.render({
        catalogs,
        target,
        theme,
        compareCultureData: chinese,
        compareCultureLabel: "中國傳統星官",
        showWesternLines,
      });
      assert(chart.lastCompareAsterismCount >= 8, `Expected >=8 Chinese asterisms on Scorpius IAU (${theme}), got ${chart.lastCompareAsterismCount}`);
      assert(chart.lastCompareLabelCount >= 6, `Expected >=6 Chinese labels on Scorpius IAU (${theme}), got ${chart.lastCompareLabelCount}`);
      assert(chart.lastLabelOverlapCount === 0, `Expected 0 overlapping labels across stars/Western/Chinese (${theme}), got ${chart.lastLabelOverlapCount}`);
    }
  }
  print(`   IAU Scorpius x Chinese overlay -> ${chart.lastCompareAsterismCount} asterisms, ${chart.lastCompareLabelCount} labels, ${chart.lastLabelOverlapCount} overlaps`);
});

// 31. Tall portrait iPhone Canis Major (CMa) boundary polygon must remain 1 continuous closed fill (no diagonal cut!)
test("IAU Chart Canis Major (CMa) boundary polygon renders continuously on narrow portrait iPhone canvas", () => {
  const root = ROOT;
  const bounds = JSON.parse(readFile(root + "data/constellation_bounds.json"));
  const cmaOnly = bounds.filter((b) => b.id === "CMa");
  const catalogs = {
    stars: { stars: [], names: {} },
    constellations: [],
    constellationBounds: cmaOnly,
    dsos: [],
  };

  let curMoveTos = 0;
  let hostFillMoveTos = -1;
  const noop = () => {};
  const mockCtx = {
    save: noop, restore: noop, scale: noop, rect: noop, clip: noop,
    stroke: noop, lineTo: noop, arc: noop, ellipse: noop, translate: noop,
    rotate: noop, closePath: noop, fillRect: noop, strokeRect: noop,
    fillText: noop, setLineDash: noop,
    beginPath: () => { curMoveTos = 0; },
    moveTo: () => { curMoveTos++; },
    fill: function () {
      if (this.fillStyle === "#ffffff") hostFillMoveTos = curMoveTos;
    },
    measureText: (t) => ({ width: String(t).length * 9 }),
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  // Narrow portrait iPhone canvas (same aspect ratio as screenshot!)
  const mockCanvas = {
    width: 340, height: 680,
    getBoundingClientRect: () => ({ width: 340, height: 680 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const chart = new IAUChartRenderer(mockCanvas);
  const sirius = { kind: "star", nameZh: "天狼星", nameEn: "Sirius", ra: 101.287, dec: -16.716, mag: -1.46 };
  chart.focusTarget(sirius, bounds);
  chart.render({ catalogs, target: sirius, theme: "light" });

  assert(hostFillMoveTos === 1, `CMa white fill polygon should be 1 unbroken path (moveTo=1), got moveTo=${hostFillMoveTos}`);
});

// 32. Jupiter Galilean Moons (Jean Meeus Ch. 44) & Observatory Renderer
test("Jupiter Galilean Moons positions, orbital radii, Io period & observatory renderer", () => {
  const t0 = new Date("2026-12-23T14:00:00Z");
  const st0 = computeJupiterMoons(t0);
  assert(st0.moons.length === 4, `Expected 4 Galilean moons, got ${st0.moons.length}`);
  assert(st0.deltaAU > 3.9 && st0.deltaAU < 6.6, `Jupiter distance AU out of range: ${st0.deltaAU}`);
  assert(st0.apparentDiamArcsec > 28 && st0.apparentDiamArcsec < 52, `Jupiter diameter arcsec out of range: ${st0.apparentDiamArcsec}`);

  const maxBounds = { Io: 6.2, Europa: 9.8, Ganymede: 15.5, Callisto: 27.0 };
  for (const m of st0.moons) {
    assert(Math.abs(m.x) <= maxBounds[m.id], `${m.id} |X|=${Math.abs(m.x)} exceeds ${maxBounds[m.id]} R_J`);
    assert(Number.isFinite(m.y) && Number.isFinite(m.z), `${m.id} non-finite Y/Z`);
  }

  // Io completes 1 full orbit in ~1.769138 days (~360° in uDeg)
  const t1 = new Date(t0.getTime() + 1.769138 * 86400000);
  const st1 = computeJupiterMoons(t1);
  const ioDiff = Math.abs((((st1.moons[0].uDeg - st0.moons[0].uDeg) + 540) % 360) - 180);
  assert(ioDiff < 2.5, `Io should return near same orbital longitude after 1.769d, diff=${ioDiff.toFixed(2)}°`);

  // Smoke test JupiterMoonsRenderer
  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    createRadialGradient: () => grad, createLinearGradient: () => grad,
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 340, height: 320,
    getBoundingClientRect: () => ({ width: 340, height: 320 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };
  const jupRenderer = new JupiterMoonsRenderer(mockCanvas);
  const rendered = jupRenderer.render({ date: t0, inverted: false, nightVision: false });
  assert(rendered && rendered.moons.length === 4, "JupiterMoonsRenderer should return 4-moon state");
  print(`   Jupiter delta=${st0.deltaAU.toFixed(2)} AU, diam=${st0.apparentDiamArcsec.toFixed(1)}", Io X=${st0.moons[0].x.toFixed(2)} R_J (${st0.moons[0].statusZh})`);
});

// 33. Artificial Satellite J2 Propagator, Pass Predictor & Sky-Pass Arc
test("Artificial Satellite J2 propagator (ISS), pass predictor & horizon-to-horizon arc", () => {
  const issGp = {
    OBJECT_NAME: "ISS (ZARYA)",
    NORAD_CAT_ID: 25544,
    EPOCH: "2026-12-23T12:00:00",
    MEAN_MOTION: 15.501,
    ECCENTRICITY: 0.00052,
    INCLINATION: 51.6416,
    RA_OF_ASC_NODE: 145.2,
    ARG_OF_PERICENTER: 88.4,
    MEAN_ANOMALY: 210.5,
  };
  const iss = parseGpRecord(issGp);
  assert(iss && iss.norad === 25544 && iss.nameZh.includes("ISS"), "ISS GP record should parse with Chinese label");
  assert(iss.periodMin > 90 && iss.periodMin < 95, `ISS period expected ~92.9 min, got ${iss.periodMin}`);

  const baseDate = new Date("2026-12-23T12:00:00Z");
  const lat = 22.3578, lon = 114.3745;
  const sunVec = sunUnitVectorEci(baseDate, lat, lon);
  const pos = propagateSatellite(iss, baseDate, lat, lon, 20, sunVec);
  assert(pos.altitudeKm >= 390 && pos.altitudeKm <= 445, `ISS orbital altitude expected ~415km, got ${pos.altitudeKm}km`);
  assert(pos.az >= 0 && pos.az <= 360 && pos.alt >= -90 && pos.alt <= 90, `Invalid Az/Alt: ${pos.az}/${pos.alt}`);
  assert(typeof pos.sunlit === "boolean", "sunlit should be boolean");

  const nextPass = findNextSatellitePass(iss, baseDate, lat, lon, 15, 36);
  assert(nextPass && nextPass.peakAlt >= 15, "ISS should have a >=15° pass over HK within 36 hours");

  const arc = computeSatellitePassArc(iss, nextPass.peakDate, lat, lon, 20, 10);
  assert(arc.length >= 10, `Pass arc around peak should contain >=10 points, got ${arc.length}`);
  const maxArcAlt = Math.max(...arc.map((p) => p.alt));
  assert(maxArcAlt >= 14, `Pass arc peak alt should be >=14°, got ${maxArcAlt.toFixed(1)}°`);
  print(`   ISS alt=${pos.altitudeKm}km, next HK pass peak +${nextPass.peakAlt}° (${arc.length} arc pts)`);
});

// 34. Sun/Moon 24h Diurnal Arcs & 5-Planet 120-Day Zodiac Trajectory
test("Sun/Moon 24h diurnal arcs & 5-planet 120-day zodiac path computation", () => {
  const date = new Date("2026-12-23T14:00:00Z");
  const lat = 22.3578, lon = 114.3745;

  const sunArc = computeDiurnalArc("sun", null, date, lat, lon);
  const moonArc = computeDiurnalArc("moon", null, date, lat, lon);
  assert(sunArc.points.length === 73, `Expected 73 diurnal points for Sun, got ${sunArc.points.length}`);
  assert(moonArc.points.length === 73, `Expected 73 diurnal points for Moon, got ${moonArc.points.length}`);
  assert(sunArc.rise && sunArc.set && sunArc.transit && sunArc.transit.alt > 40, `Sun diurnal transit expected >40° in HK winter, got ${sunArc.transit?.alt}`);

  const marsPath = computePlanetZodiacPath("Mars", date, 15, 120, 4);
  assert(marsPath.points.length >= 30, `Expected >=30 Mars zodiac points, got ${marsPath.points.length}`);
  for (const pt of marsPath.points) {
    assert(pt.ra >= 0 && pt.ra <= 360 && pt.dec >= -35 && pt.dec <= 35, `Mars RA/Dec out of range: ${pt.ra}/${pt.dec}`);
  }
  print(`   Sun transit +${sunArc.transit.alt.toFixed(1)}°, Mars zodiac path ${marsPath.points.length} pts`);
});

// 35. Multi-Culture Star & Asterism Search + Targeted Satellite Search
test("Multi-culture search matches Chinese asterisms & native star names + targeted ISS search", () => {
  const root = ROOT;
  const stars = JSON.parse(readFile(root + "data/stars.json"));
  const constellations = JSON.parse(readFile(root + "data/constellations.json"));
  const dsos = JSON.parse(readFile(root + "data/dsos.json"));
  const manifest = JSON.parse(readFile(root + "data/skycultures/manifest.json"));
  const chinese = JSON.parse(readFile(root + "data/skycultures/chinese.json"));
  const starNames = JSON.parse(readFile(root + "data/skycultures/star_names.json"));

  assert(Array.isArray(starNames.chinese) && starNames.chinese.length >= 1000, `Expected >=1000 Chinese native stars, got ${starNames.chinese?.length}`);

  const index = buildSearchIndex({ stars, constellations, dsos });
  const cultureCache = new Map([["chinese", chinese]]);
  const cultureEntries = buildCultureSearchEntries({
    enabledCultureIds: ["western", "chinese"],
    cultureManifest: manifest,
    cultureCache,
    cultureStarNames: starNames,
    hipMap: index.hipMap,
  });
  assert(cultureEntries.length > 1200, `Expected >1200 Chinese culture search entries, got ${cultureEntries.length}`);

  const date = new Date("2026-12-23T14:00:00Z");
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });

  // 1) Asterism search: 北斗
  const resAsterism = querySearchIndex(index, {
    query: "北斗", date, lat, lon, lst, sun, moon, planets, skyState, cultureEntries,
  });
  assert(resAsterism.some((r) => r.cultureId === "chinese" && r.nameZh.includes("北斗")), "Query '北斗' should match Chinese asterism 北斗");

  // 2) Native star name search from star_names.json (pick first Chinese native star)
  const sampleNative = starNames.chinese.find((row) => row[1] && row[1].length >= 2 && index.hipMap.has(row[0]));
  assert(sampleNative, "Should find a valid Chinese native star mapped to stars.json");
  const resStar = querySearchIndex(index, {
    query: sampleNative[1], date, lat, lon, lst, sun, moon, planets, skyState, cultureEntries,
  });
  assert(
    resStar.some((r) => r.kind === "star" && r.cultureId === "chinese" && r.nameZh === sampleNative[1]),
    `Query '${sampleNative[1]}' should match Chinese native star`
  );

  // 3) Targeted satellite search: querying "iss" should return ISS only (not Tiangong)
  const issSat = parseGpRecord({ OBJECT_NAME: "ISS (ZARYA)", NORAD_CAT_ID: 25544, EPOCH: "2026-12-23T12:00:00", MEAN_MOTION: 15.5, ECCENTRICITY: 0.0005, INCLINATION: 51.6, RA_OF_ASC_NODE: 100, ARG_OF_PERICENTER: 50, MEAN_ANOMALY: 10 });
  const cssSat = parseGpRecord({ OBJECT_NAME: "CSS (TIANHE)", NORAD_CAT_ID: 48274, EPOCH: "2026-12-23T12:00:00", MEAN_MOTION: 15.6, ECCENTRICITY: 0.0004, INCLINATION: 41.5, RA_OF_ASC_NODE: 200, ARG_OF_PERICENTER: 30, MEAN_ANOMALY: 40 });
  const resIss = querySearchIndex(index, {
    query: "iss", date, lat, lon, lst, sun, moon, planets, skyState, satellites: [issSat, cssSat],
  });
  const satHits = resIss.filter((r) => r.kind === "satellite");
  assert(satHits.length === 1 && satHits[0].norad === 25544, `Query 'iss' should match only ISS (25544), got ${satHits.map((x) => x.norad).join(",")}`);
  print(`   Multi-culture search verified -> asterism '北斗', native star '${sampleNative[1]}', targeted ISS hit`);
});

// 36. SkyRenderer smoke test with Sun/Moon trajectories, 5-Planet trajectories (diurnal + zodiac) & live Satellites
test("SkyRenderer draws Sun/Moon/Planet trajectories (diurnal & zodiac) and registers live satellites", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    milkyway: JSON.parse(readFile(root + "data/milkyway.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    createRadialGradient: () => grad, createLinearGradient: () => grad,
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 393, height: 852,
    getBoundingClientRect: () => ({ width: 393, height: 852 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const renderer = new SkyRenderer(mockCanvas);
  const date = new Date("2026-12-23T14:00:00Z");
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });

  const iss = parseGpRecord({
    OBJECT_NAME: "ISS (ZARYA)",
    NORAD_CAT_ID: 25544,
    EPOCH: "2026-12-23T12:00:00",
    MEAN_MOTION: 15.5,
    ECCENTRICITY: 0.0005,
    INCLINATION: 51.6,
    RA_OF_ASC_NODE: 120,
    ARG_OF_PERICENTER: 60,
    MEAN_ANOMALY: 20,
  });

  const trajectories = {
    sunArc: computeDiurnalArc("sun", null, date, lat, lon),
    moonArc: computeDiurnalArc("moon", null, date, lat, lon),
    planetDiurnalArcs: planets.map((p) => ({
      ...computeDiurnalArc("planet", p.id, date, lat, lon),
      color: p.color,
      nameZh: p.nameZh,
    })),
    planetZodiacPaths: planets.map((p) => ({
      ...computePlanetZodiacPath(p.id, date, 15, 120, 6),
      color: p.color,
      nameZh: p.nameZh,
    })),
  };

  const satellitesLive = [
    {
      sat: iss,
      az: 180,
      alt: 48,
      rangeKm: 520,
      altitudeKm: 420,
      sunlit: true,
      arc: [
        { offsetMin: -4, az: 240, alt: 12, sunlit: true },
        { offsetMin: 0, az: 180, alt: 48, sunlit: true },
        { offsetMin: 2, az: 145, alt: 35, sunlit: true },
        { offsetMin: 4, az: 115, alt: 14, sunlit: false },
      ],
    },
  ];

  for (const planetPathMode of ["diurnal", "zodiac"]) {
    renderer.render({
      catalogs,
      lat,
      lst,
      skyState,
      sun,
      moon,
      planets,
      view: { mode: "planisphere", zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0, liveAz: 180, liveAlt: 35, liveRoll: 0, liveFov: 68 },
      options: {
        nightVision: false, arCameraActive: false, labelLang: "both",
        showConstellations: true, showLabels: true, showMilkyWay: true, showDsos: true, showGrid: false,
        showSunMoonPath: true, showPlanetPath: true, planetPathMode, showSatellites: true,
      },
      selectedId: null,
      trajectories,
      satellitesLive,
      nowMs: 2500,
    });
    const issPick = renderer.pickables.find((p) => p.kind === "satellite" && p.norad === 25544);
    assert(issPick, `ISS should be registered in renderer.pickables (planetPathMode=${planetPathMode})`);
  }
});

// 37. Starlink Train auto-detection & two-stage local window propagator
test("Starlink Train detection & two-stage fast local window ranking", () => {
  const mkSl = (norad, batch, idx, mm, raan, ma) =>
    parseGpRecord(
      {
        OBJECT_NAME: `STARLINK-${norad}`,
        OBJECT_ID: `${batch}${String.fromCharCode(65 + (idx % 26))}`,
        NORAD_CAT_ID: norad,
        EPOCH: "2026-12-23T12:00:00",
        MEAN_MOTION: mm,
        ECCENTRICITY: 0.0002,
        INCLINATION: 53.16,
        RA_OF_ASC_NODE: raan,
        ARG_OF_PERICENTER: 90,
        MEAN_ANOMALY: ma,
      },
      { isStarlink: true }
    );

  const sats = [];
  // Batch 2026-256: fresh orbit-raising Starlink Train (MM=15.85)
  for (let i = 0; i < 10; i++) sats.push(mkSl(60000 + i, "2026-256", i, 15.85, 248 + i * 0.2, 20 + i * 2.5));
  // Batch 2026-244: tightly clustered Starlink Train (RAAN span < 2°, MA span < 20°)
  for (let i = 0; i < 10; i++) sats.push(mkSl(60100 + i, "2026-244", i, 15.30, 66 + i * 0.1, 80 + i * 1.8));
  // Batch 2023-050: old dispersed operational shell (spread across 360° MA & 50° RAAN, MM=15.06)
  for (let i = 0; i < 12; i++) sats.push(mkSl(55000 + i, "2023-050", i, 15.06, 10 + i * 25, i * 30));

  const info = detectStarlinkTrains(sats);
  assert(info.trainBatches.includes("2026-256"), "Fresh raising batch 2026-256 should be detected as Train");
  assert(info.trainBatches.includes("2026-244"), "Tightly clustered batch 2026-244 should be detected as Train");
  assert(!info.trainBatches.includes("2023-050"), "Old dispersed shell 2023-050 should NOT be tagged as Train");
  assert(info.trainCount === 20, `Expected 20 train satellites, got ${info.trainCount}`);

  // Compact tuple round-trip parsing
  const tupleSat = parseGpRecord([60001, "STARLINK-60001", "2026-256A", Date.parse("2026-12-23T12:00:00Z"), 15.85, 0.0002, 53.16, 248, 90, 20]);
  assert(tupleSat && tupleSat.isStarlink && tupleSat.launchBatch === "2026-256", "Compact Starlink tuple should parse cleanly");

  // Stage 1 + Stage 2 local window check
  const dt = new Date("2026-12-23T12:00:00Z");
  const local = selectLocalStarlinkWindow(sats, dt, 22.3578, 114.3745, 20, -90); // full hemisphere check
  assert(local.length === sats.length, "Full-sky threshold (-90°) should keep all test satellites");
  const sunVec = sunUnitVectorEci(dt, 22.3578, 114.3745);
  const vis = computeVisibleStarlink(local, dt, 22.3578, 114.3745, 20, sunVec, { maxCount: 10 });
  assert(vis.length <= 10, `Expected <=10 visible Starlink with cap=10, got ${vis.length}`);
  print(`   Starlink Trains detected: [${info.trainBatches.join(", ")}] (${info.trainCount} train sats)`);
});

// 38. SkyRenderer renders mixed Core ISS + Starlink regular dots + Starlink Train connecting spine + locked arc
test("SkyRenderer draws mixed ISS, Starlink dots, Starlink Train spine & locked Starlink arc", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    milkyway: JSON.parse(readFile(root + "data/milkyway.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    createRadialGradient: () => grad, createLinearGradient: () => grad,
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 393, height: 852,
    getBoundingClientRect: () => ({ width: 393, height: 852 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const renderer = new SkyRenderer(mockCanvas);
  const date = new Date("2026-12-23T14:00:00Z");
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });

  const slTrain1 = parseGpRecord([70001, "STARLINK-70001", "2026-256A", Date.parse("2026-12-23T12:00:00Z"), 15.85, 0.0002, 53.16, 248, 90, 20]);
  const slTrain2 = parseGpRecord([70002, "STARLINK-70002", "2026-256B", Date.parse("2026-12-23T12:00:00Z"), 15.85, 0.0002, 53.16, 248, 90, 23]);
  slTrain1.isTrain = true; slTrain1.trainBatch = "2026-256"; slTrain1.nameZh = "🚂 STARLINK-70001";
  slTrain2.isTrain = true; slTrain2.trainBatch = "2026-256"; slTrain2.nameZh = "🚂 STARLINK-70002";
  const slReg = parseGpRecord([70099, "STARLINK-70099", "2024-010A", Date.parse("2026-12-23T12:00:00Z"), 15.06, 0.0002, 53.16, 120, 90, 100]);

  const satsLive = [
    { sat: slTrain1, az: 160, alt: 42, rangeKm: 430, altitudeKm: 320, sunlit: true, arc: null },
    { sat: slTrain2, az: 164, alt: 45, rangeKm: 415, altitudeKm: 320, sunlit: true, arc: null },
    {
      sat: slReg, az: 210, alt: 55, rangeKm: 620, altitudeKm: 545, sunlit: true,
      arc: [{ offsetMin: -2, az: 230, alt: 28, sunlit: true }, { offsetMin: 0, az: 210, alt: 55, sunlit: true }, { offsetMin: 2, az: 185, alt: 34, sunlit: false }],
    },
  ];

  renderer.render({
    catalogs, lat, lst, skyState, sun, moon, planets,
    view: { mode: "planisphere", zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0, liveAz: 180, liveAlt: 35, liveRoll: 0, liveFov: 68 },
    options: { nightVision: false, arCameraActive: false, labelLang: "both", showConstellations: true, showLabels: true, showMilkyWay: true, showDsos: true, showGrid: false, showSatellites: true, showStarlink: true },
    selectedId: slReg.id,
    lockedTarget: null,
    satellitesLive: satsLive,
    nowMs: 3200,
  });

  const pickedSl = renderer.pickables.filter((p) => p.kind === "satellite");
  assert(pickedSl.length === 3, `Expected 3 Starlink satellites registered in pickables, got ${pickedSl.length}`);
});

// 39. Search engine Starlink & Train sub-filters and text query
test("Search engine supports Starlink/Train sub-filters & text search ('星鏈' / '2026-256')", () => {
  const root = ROOT;
  const stars = JSON.parse(readFile(root + "data/stars.json"));
  const constellations = JSON.parse(readFile(root + "data/constellations.json"));
  const dsos = JSON.parse(readFile(root + "data/dsos.json"));
  const index = buildSearchIndex({ stars, constellations, dsos });

  const date = new Date("2026-12-23T14:00:00Z");
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });

  const iss = parseGpRecord({ OBJECT_NAME: "ISS (ZARYA)", NORAD_CAT_ID: 25544, EPOCH: "2026-12-23T12:00:00", MEAN_MOTION: 15.5, ECCENTRICITY: 0.0005, INCLINATION: 51.6, RA_OF_ASC_NODE: 100, ARG_OF_PERICENTER: 50, MEAN_ANOMALY: 10 });
  const slTrain = parseGpRecord([70001, "STARLINK-70001", "2026-256A", Date.parse("2026-12-23T12:00:00Z"), 15.85, 0.0002, 53.16, 248, 90, 20]);
  slTrain.isTrain = true; slTrain.trainBatch = "2026-256"; slTrain.nameZh = "🚂 STARLINK-70001";
  const slReg = parseGpRecord([70099, "STARLINK-70099", "2024-010A", Date.parse("2026-12-23T12:00:00Z"), 15.06, 0.0002, 53.16, 120, 90, 100]);

  const trainOnly = querySearchIndex(index, {
    category: "satellites", satSubFilter: "train", date, lat, lon, lst, sun, moon, planets, skyState,
    satellites: [iss], starlinkLocal: [slTrain, slReg],
  });
  assert(trainOnly.length === 1 && trainOnly[0].norad === 70001, `train sub-filter should return only Train 70001, got ${trainOnly.map((x) => x.norad).join(",")}`);

  const slQuery = querySearchIndex(index, {
    query: "星鏈", date, lat, lon, lst, sun, moon, planets, skyState,
    satellites: [iss], starlinkLocal: [slTrain, slReg],
  });
  assert(slQuery.filter((x) => x.kind === "satellite").length === 2, "Query '星鏈' should match both Starlink entries and not ISS");
});

// 40. 2-Point 3D SO(3) AR Alignment exact recovery across full sky dome
test("2-Point 3D SO(3) Davenport q-Method recovers exact compound 3D rotation (<0.01°)", () => {
  // Build a known compound 3D sensor misalignment R_true = Rz(18°) * Rx(7°) * Ry(-5°)
  const d2r = Math.PI / 180;
  const mul3 = (A, B) => {
    const out = new Array(9).fill(0);
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++)
        for (let k = 0; k < 3; k++) out[r * 3 + c] += A[r * 3 + k] * B[k * 3 + c];
    return out;
  };
  const cz = Math.cos(18 * d2r), sz = Math.sin(18 * d2r);
  const cx = Math.cos(7 * d2r), sx = Math.sin(7 * d2r);
  const cy = Math.cos(-5 * d2r), sy = Math.sin(-5 * d2r);
  const Rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
  const Rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
  const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const Rtrue = mul3(mul3(Rz, Rx), Ry);
  // Inverse (transpose) maps true sky -> raw sensor
  const Rinv = [Rtrue[0], Rtrue[3], Rtrue[6], Rtrue[1], Rtrue[4], Rtrue[7], Rtrue[2], Rtrue[5], Rtrue[8]];

  const mkPair = (id, tAz, tAlt) => {
    const tVec = azAltToEnu(tAz, tAlt);
    const mVec = applyRotationMatrix3(Rinv, tVec);
    const raw = enuToAzAlt(mVec);
    return { id, nameZh: id, category: "celestial", rawAz: raw.az, rawAlt: raw.alt, targetAz: tAz, targetAlt: tAlt, calibrateAltitude: true, weight: 1.0 };
  };

  // Two alignment stars ~76° apart
  const pts = [mkPair("Sirius", 135, 38), mkPair("Polaris", 0, 22.3)];
  const sol = solveMultiPointAlignment(pts);
  assert(sol.mode === "2pt" && sol.rotMatrix && sol.rotMatrix.length === 9, "Should solve 2-point SO(3) matrix");
  assert(sol.rmsDeg < 0.01, `Exact 2-point fit RMS should be <0.01°, got ${sol.rmsDeg}°`);

  // Check determinant det(R) == +1 (proper rotation, no reflection)
  const R = sol.rotMatrix;
  const det =
    R[0] * (R[4] * R[8] - R[5] * R[7]) -
    R[1] * (R[3] * R[8] - R[5] * R[6]) +
    R[2] * (R[3] * R[7] - R[4] * R[6]);
  assertNear(det, 1.0, 1e-6, "det(R)");

  // Verify accuracy on 3 completely UNSEEN stars across opposite parts of the sky dome!
  for (const [tAz, tAlt] of [[260, 62], [45, 75], [310, 14]]) {
    const raw = enuToAzAlt(applyRotationMatrix3(Rinv, azAltToEnu(tAz, tAlt)));
    const cal = applyCalibrationToHorizontal(raw.az, raw.alt, R, 0, 0);
    const err = angularSeparationHorDeg(cal.az, cal.alt, tAz, tAlt);
    assert(err < 0.01, `Unseen sky target (${tAz},${tAlt}) error should be <0.01°, got ${err.toFixed(4)}°`);
  }
  print(`   2-pt SO(3) det=${det.toFixed(6)}, RMS=${sol.rmsDeg}°, unseen-sky error <0.01°`);
});

// 41. 3-Point Least-Squares Alignment noise resilience & high-residual outlier detection
test("3-Point 3D Alignment averages hand jitter & detects bad-aim outlier point", () => {
  const d2r = Math.PI / 180;
  const cz = Math.cos(-24 * d2r), sz = Math.sin(-24 * d2r);
  const cx = Math.cos(6 * d2r), sx = Math.sin(6 * d2r);
  const Rtrue = [cz, -sz * cx, sz * sx, sz, cz * cx, -cz * sx, 0, sx, cx];
  const Rinv = [Rtrue[0], Rtrue[3], Rtrue[6], Rtrue[1], Rtrue[4], Rtrue[7], Rtrue[2], Rtrue[5], Rtrue[8]];

  const mkNoisy = (id, tAz, tAlt, dAz, dAlt) => {
    const raw = enuToAzAlt(applyRotationMatrix3(Rinv, azAltToEnu(tAz, tAlt)));
    return { id, nameZh: id, category: "celestial", rawAz: raw.az + dAz, rawAlt: raw.alt + dAlt, targetAz: tAz, targetAlt: tAlt, calibrateAltitude: true, weight: 1.0 };
  };

  // Case A: Small realistic ~0.4° hand-aiming noise across 3 well-separated stars
  const good3 = [
    mkNoisy("S1", 20, 25, 0.3, -0.2),
    mkNoisy("S2", 145, 58, -0.4, 0.3),
    mkNoisy("S3", 275, 32, 0.2, 0.3),
  ];
  const solGood = solveMultiPointAlignment(good3);
  assert(solGood.mode === "3pt" && solGood.quality === "excellent", `Expected excellent 3pt fit, got mode=${solGood.mode}, quality=${solGood.quality}, rms=${solGood.rmsDeg}`);
  assert(solGood.rmsDeg < 0.6 && solGood.warnings.length === 0, `Expected low RMS <0.6° and 0 warnings, got rms=${solGood.rmsDeg}`);

  // Case B: 3rd star mis-aimed by 12° -> should flag warning & detect outlier
  const bad3 = [
    mkNoisy("S1", 20, 25, 0, 0),
    mkNoisy("S2", 145, 58, 0, 0),
    mkNoisy("S3", 275, 32, 12.0, -4.0),
  ];
  const solBad = solveMultiPointAlignment(bad3);
  assert(solBad.rmsDeg > 4.0 && solBad.warnings.length > 0, `Mis-aimed 3rd star should trigger high-residual warning (rms=${solBad.rmsDeg})`);
  print(`   3-pt clean RMS=${solGood.rmsDeg}° (${solGood.quality}) | outlier RMS=${solBad.rmsDeg}° (warned)`);
});

// 42. Smart pairing recommendations (30°-120°) & near-collinear geometry warnings
test("Smart multi-point pairing ranks 30°-120° targets first & warns on collinear/too-close sets", () => {
  const pt1 = { id: "s1", targetAz: 90, targetAlt: 30, rawAz: 95, rawAlt: 30, calibrateAltitude: true };
  const candGood = { id: "s2", az: 165, alt: 45 }; // ~68° away
  const candClose = { id: "s3", az: 96, alt: 34 }; // ~6.6° away

  const scGood = scoreRefCandidateForMultiPoint(candGood, [pt1]);
  const scClose = scoreRefCandidateForMultiPoint(candClose, [pt1]);
  assert(scGood.recommended && scGood.score > scClose.score, "68° candidate should be recommended and rank above 7° candidate");
  assert(scClose.tooClosePair, "7° candidate should be flagged tooClosePair");

  // 3 nearly coplanar horizon points should trigger collinearity warning
  const coplanar = [
    { id: "h1", rawAz: 10, rawAlt: 2, targetAz: 0, targetAlt: 2, calibrateAltitude: true },
    { id: "h2", rawAz: 90, rawAlt: 2, targetAz: 80, targetAlt: 2, calibrateAltitude: true },
    { id: "h3", rawAz: 180, rawAlt: 2, targetAz: 170, targetAlt: 2, calibrateAltitude: true },
  ];
  const solCoplanar = solveMultiPointAlignment(coplanar);
  assert(solCoplanar.warnings.some((w) => w.includes("共線")), `Coplanar horizon triple should trigger collinearity warning: ${JSON.stringify(solCoplanar.warnings)}`);
});

// 43. Moon Physical Ephemeris, Terminator Colongitude & Feature Lighting
test("Moon physical ephemeris computes subsolar terminator, apparent diameter & crater lighting", () => {
  const fullMoon = new Date("2026-12-24T01:28:00Z"); // Near Full Moon Dec 2026
  const physFull = computeMoonPhysical(fullMoon, 22.3578, 114.3745);
  assert(physFull.illumination > 0.96, `Near Full Moon illumination should be >96%, got ${(physFull.illumination * 100).toFixed(1)}%`);
  assert(physFull.apparentDiamArcmin > 29 && physFull.apparentDiamArcmin < 34, `Apparent diameter out of range: ${physFull.apparentDiamArcmin}`);

  // First Quarter ~7.4 days earlier -> East hemisphere (Mare Tranquillitatis, lon +31°E) sunlit, West (Oceanus Procellarum, lon -57°W) dark!
  const fq = new Date(fullMoon.getTime() - 7.4 * 86400000);
  const physFq = computeMoonPhysical(fq, 22.3578, 114.3745);
  assert(physFq.sunLonDeg > 50 && physFq.sunLonDeg < 130, `First Quarter sunLon expected ~+90°E, got ${physFq.sunLonDeg.toFixed(1)}°`);

  const mareTranquil = { lat: 8.35, lon: 30.83 };
  const oceanProc = { lat: 20.67, lon: -56.68 };
  const lEast = evaluateLunarFeatureLighting(mareTranquil, physFq);
  const lWest = evaluateLunarFeatureLighting(oceanProc, physFq);
  assert(lEast.inSunlight && !lWest.inSunlight, `At First Quarter East Mare should be lit (${lEast.sunElevDeg}°) and West Oceanus dark (${lWest.sunElevDeg}°)`);
  print(`   Full Moon diam=${physFull.apparentDiamArcmin.toFixed(1)}', FQ sunLon=${physFq.sunLonDeg.toFixed(1)}°E`);
});

// 44. Complete Near-Side USGS/IAU Bilingual Lunar Nomenclature & 4-Tier Difficulty + Orientations
test("Complete near-side USGS/IAU moon_features.json has >=1000 bilingual features across 4 tiers & valid projections", () => {
  const root = ROOT;
  const features = JSON.parse(readFile(root + "data/moon_features.json"));
  assert(features.length >= 1000, `Expected >=1000 complete near-side features, got ${features.length}`);

  const tiers = new Set();
  for (const f of features) {
    assert(f.en && typeof f.lat === "number" && typeof f.lon === "number", `Invalid feature ${JSON.stringify(f)}`);
    assert(f.lat >= -90 && f.lat <= 90 && f.lon >= -90 && f.lon <= 90, `Out-of-range coords ${f.en}`);
    assert(f.visTier >= 1 && f.visTier <= 4, `Invalid visTier ${f.visTier}`);
    tiers.add(f.visTier);
  }
  assert(tiers.size === 4, "All 4 visibility difficulty tiers (1..4) must be populated");

  // Verify iconic curated Traditional Chinese + IAU English features exist
  const mustHave = ["Mare Tranquillitatis", "Tycho", "Copernicus", "Plato", "Rupes Recta", "Apollo 11 · Tranquility Base", "Chang'e 3 · Mare Imbrium"];
  for (const name of mustHave) {
    const found = features.find((x) => x.en === name);
    assert(found && found.zh.length > 0, `Expected curated Chinese+English feature '${name}'`);
  }

  // Verify upright / mirror / inverted optical orientations for Mare Crisium (+17°N, +59°E)
  const pUp = projectLunarFeature(17, 59, "upright");
  const pMir = projectLunarFeature(17, 59, "mirror");
  const pInv = projectLunarFeature(17, 59, "inverted");
  assert(pUp.nx > 0 && pUp.ny < 0, "Upright: East (+nx) & North (-ny)");
  assertNear(pMir.nx, -pUp.nx, 1e-9, "Mirror flips East-West");
  assertNear(pMir.ny, pUp.ny, 1e-9, "Mirror preserves North-South");
  assertNear(pInv.nx, -pUp.nx, 1e-9, "Inverted flips East-West");
  assertNear(pInv.ny, -pUp.ny, 1e-9, "Inverted flips North-South");
  print(`   moon_features.json: ${features.length} official near-side features across 4 difficulty tiers`);
});

// 45. Monthly Moon Phase Calendar & MoonAtlasRenderer smoke test
test("Monthly Moon Phase Calendar & MoonAtlasRenderer render & pick cleanly across zooms/orientations", () => {
  const root = ROOT;
  const features = JSON.parse(readFile(root + "data/moon_features.json"));
  const cal = computeMonthMoonCalendar(2026, 11, 22.3578, 114.3745); // Dec 2026
  assert(cal.daysInMonth === 31 && cal.days.length === 31, `Expected 31 days in Dec 2026, got ${cal.days.length}`);
  assert(cal.primaryEvents.length >= 3, `Expected >=3 primary phase events in Dec 2026, got ${cal.primaryEvents.length}`);

  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, translate: noop, closePath: noop, fillRect: noop,
    fillText: noop, drawImage: noop, createRadialGradient: () => grad,
    measureText: (t) => ({ width: String(t).length * 7 }),
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 360, height: 360,
    getBoundingClientRect: () => ({ width: 360, height: 360 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const atlas = new MoonAtlasRenderer(mockCanvas);
  const phys = computeMoonPhysical(new Date("2026-12-23T14:00:00Z"), 22.3578, 114.3745);
  for (const orientMode of ["upright", "mirror", "inverted"]) {
    atlas.zoom = orientMode === "upright" ? 1.0 : 3.2;
    atlas.render({ phys, features, orientMode, labelLang: "both", nightVision: orientMode === "inverted" });
    assert(atlas.pickables.length >= 20, `Expected >=20 pickable lunar features (${orientMode}), got ${atlas.pickables.length}`);
    assert(atlas.lastLabelCount >= 8, `Expected >=8 collision-free lunar labels (${orientMode}), got ${atlas.lastLabelCount}`);
  }
  const tycho = features.find((f) => f.en === "Tycho");
  atlas.focusFeature(tycho, "upright");
  atlas.render({ phys, features, orientMode: "upright", selectedId: tycho.id });
  const picked = atlas.pickFeature(180, 180, 30);
  assert(picked && picked.feature.en === "Tycho", `Focusing Tycho and picking canvas center should hit Tycho, got ${picked?.feature?.en}`);
  assert(formatLunarFeatureName(tycho, "both").includes("第谷") && formatLunarFeatureName(tycho, "both").includes("Tycho"), "Bilingual Moon label should include both Chinese & English");
});

// 46. All 16 Naked-Eye & Binocular Star-Hopping Guides resolve verified HIP/DSO coords & real angular geometry
test("All 16 Naked-Eye & Binocular Star-Hopping Guides resolve verified coords & real angular distances", () => {
  const root = ROOT;
  const stars = JSON.parse(readFile(root + "data/stars.json"));
  const dsos = JSON.parse(readFile(root + "data/dsos.json"));
  const date = new Date("2026-12-23T14:00:00Z");
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);

  assert(STAR_HOP_GUIDES.length === 16, `Expected 16 curated guides, got ${STAR_HOP_GUIDES.length}`);
  const naked = STAR_HOP_GUIDES.filter((g) => g.mode === "naked");
  const binoc = STAR_HOP_GUIDES.filter((g) => g.mode === "binoc");
  assert(naked.length === 8 && binoc.length === 8, `Expected 8 naked + 8 binoc guides`);

  for (const g of STAR_HOP_GUIDES) {
    const r = resolveStarHopGuide(g, { stars, dsos, lat, lst, tfovDeg: 6.5 });
    for (const n of r.nodes) {
      assert(typeof n.ra === "number" && typeof n.dec === "number", `Unresolved node in ${g.id}: ${n.labelZh}`);
    }
    assert(r.totalSepDeg > 1.0, `Total angular distance should be >1° in ${g.id}`);
  }

  // Verify classic astronomical facts: Big Dipper Merak->Dubhe ≈ 5.4°, Dubhe->Polaris ≈ 28.7° (~5.3x!)
  const dipper = resolveStarHopGuide(STAR_HOP_GUIDES.find((g) => g.id === "ne-polaris-dipper"), { stars, dsos, lat, lst, tfovDeg: 6.5 });
  assertNear(dipper.segments[0].sepDeg, 5.4, 0.4, "Merak-Dubhe separation");
  assertNear(dipper.segments[1].sepDeg, 28.7, 0.6, "Dubhe-Polaris separation");

  // Verify Antares -> M4 ≈ 1.3°
  const m4Guide = resolveStarHopGuide(STAR_HOP_GUIDES.find((g) => g.id === "bin-m4-scorpius"), { stars, dsos, lat, lst, tfovDeg: 6.5 });
  assertNear(m4Guide.segments[0].sepDeg, 1.3, 0.3, "Antares-M4 separation");
  print(`   16 guides verified -> Dipper 1x=${dipper.segments[0].sepDeg}°, 5x=${dipper.segments[1].sepDeg}°, Antares->M4=${m4Guide.segments[0].sepDeg}°`);
});

// 47. IAU screenToRaDec inverse projection accuracy & Binocular Route leg/landmark engine
test("IAU screenToRaDec inverse projection (<0.05°) & binocular route leg metrics + circle landmarks", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(root + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const noop = () => {};
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    measureText: (t) => ({ width: String(t).length * 8 }),
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 380, height: 480,
    getBoundingClientRect: () => ({ width: 380, height: 480 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const chart = new IAUChartRenderer(mockCanvas);
  const antares = { kind: "star", nameZh: "心宿二", nameEn: "Antares", ra: 247.35, dec: -26.43, mag: 1.06 };
  chart.focusTarget(antares, catalogs.constellationBounds);
  chart.render({ catalogs, target: antares, theme: "light" });

  // Screen center of plot frame should invert to (centerRa, centerDec) within <0.05°
  const g = chart._lastGeom;
  const invCenter = chart.screenToRaDec(g.plotCx, g.plotCy);
  assert(invCenter, "screenToRaDec should return valid coords inside plot frame");
  assertNear(invCenter.ra, chart.centerRa, 0.05, "IAU inverse RA center");
  assertNear(invCenter.dec, chart.centerDec, 0.05, "IAU inverse Dec center");

  // Leg metrics & circle landmark finder around Antares (should detect Antares + M4 inside 3.25° radius!)
  const leg = computeRouteLegMetrics({ ra: 247.35, dec: -26.43 }, { ra: 245.9, dec: -26.53 }, 6.5);
  assertNear(leg.sepDeg, 1.3, 0.2, "Leg sepDeg");
  assert(leg.overlapping, "1.3° leg in 6.5° FOV should be overlapping");
  const lm = findLandmarksInCircle(247.35, -26.43, 3.25, catalogs);
  assert(lm.dsos.some((d) => d.id === "M4"), "Circle around Antares should detect M4 landmark");
  assert(lm.stars.length >= 1, "Circle around Antares should detect bright landmark stars");
});

// 48. Smoke test: SkyRenderer activeStarHop & IAUChartRenderer multi-FOV hopRoute across all themes
test("SkyRenderer draws activeStarHop guide & IAUChartRenderer draws multi-FOV binocular hopRoute cleanly", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(root + "data/constellation_bounds.json")),
    milkyway: JSON.parse(readFile(root + "data/milkyway.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    createRadialGradient: () => grad, createLinearGradient: () => grad,
    measureText: (t) => ({ width: String(t).length * 8 }),
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 393, height: 852,
    getBoundingClientRect: () => ({ width: 393, height: 852 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const date = new Date("2026-12-23T14:00:00Z");
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });

  const orionGuide = resolveStarHopGuide(STAR_HOP_GUIDES.find((g) => g.id === "ne-orion-sirius"), {
    stars: catalogs.stars, dsos: catalogs.dsos, lat, lst, tfovDeg: 6.5,
  });

  const renderer = new SkyRenderer(mockCanvas);
  renderer.render({
    catalogs, lat, lst, skyState, sun, moon, planets,
    view: { mode: "planisphere", zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0, liveAz: 180, liveAlt: 35, liveRoll: 0, liveFov: 68 },
    options: { nightVision: false, arCameraActive: false, labelLang: "both", showConstellations: true, showLabels: true, showMilkyWay: true, showDsos: true, showGrid: false },
    selectedId: null,
    activeStarHop: orionGuide,
    nowMs: 4000,
  });

  const chart = new IAUChartRenderer(mockCanvas);
  const m31 = { kind: "dso", id: "dso-M31", constId: "And", nameZh: "M31", nameEn: "M31", ra: 10.685, dec: 41.269, mag: 3.4 };
  chart.focusTarget(m31, catalogs.constellationBounds);
  const hopRoute = {
    tfovDeg: 6.5,
    waypoints: [
      { ra: 17.43, dec: 35.62 },
      { ra: 14.19, dec: 38.50 },
      { ra: 10.685, dec: 41.269 },
    ],
  };
  for (const theme of ["light", "dark", "night-vision"]) {
    chart.render({ catalogs, target: m31, theme, hopRoute });
  }
});

// 49. Full-Year Astronomical Events Calendar (2026 & 2027) verification
test("Full-year astronomical calendar computes equinoxes/solstices, meteor showers, NASA eclipses & planet events", () => {
  const ev2026 = computeAnnualAstroCalendar(2026, 22.3578, 114.3745);
  const seasons = ev2026.filter((e) => e.cat === "season");
  const meteors = ev2026.filter((e) => e.cat === "meteor");
  const eclipses = ev2026.filter((e) => e.cat === "eclipse");
  const planets = ev2026.filter((e) => e.cat === "planet");

  assert(seasons.length === 4, `Expected 4 equinoxes/solstices in 2026, got ${seasons.length}`);
  assert(meteors.length === 12, `Expected 12 major IMO meteor showers, got ${meteors.length}`);
  assert(eclipses.length === 4, `Expected 4 NASA eclipses in 2026, got ${eclipses.length}`);
  assert(planets.length >= 6, `Expected >=6 planet oppositions/elongations/conjunctions in 2026, got ${planets.length}`);
  assert(eclipses.some((e) => e.titleZh.includes("月全食")), "2026 must include March 3 Total Lunar Eclipse");
  print(`   2026 Astro Calendar: ${ev2026.length} total events (${seasons.length} seasons, ${meteors.length} showers, ${eclipses.length} eclipses, ${planets.length} planet events)`);
});

// 50. 16 City Colorful Double Stars & Active IMO Meteor Shower Radiants
test("All 16 City Colorful Double Stars resolve verified HIP coords & Geminids active on Dec 14", () => {
  const root = ROOT;
  const stars = JSON.parse(readFile(root + "data/stars.json"));
  const date = new Date("2026-12-14T14:00:00Z");
  const lst = lstDeg(date, 114.3745);

  assert(CITY_DOUBLE_STARS.length === 16, `Expected 16 city double stars, got ${CITY_DOUBLE_STARS.length}`);
  const resolved = resolveCityDoubleStars({ stars, lat: 22.3578, lst });
  for (const d of resolved) {
    assert(d.ra !== 0 || d.dec !== 0, `Unresolved double star ${d.en}`);
  }
  const activeDec14 = getActiveMeteorShowers(date, 22.3578, 114.3745);
  assert(activeDec14.some((s) => s.code === "GEM"), "Geminids (GEM) must be active on Dec 14");
});

// 51. SkyRenderer Meteor Shower Radiant layer smoke test
test("SkyRenderer draws active meteor shower radiants & registers them in pickables", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    milkyway: JSON.parse(readFile(root + "data/milkyway.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    createRadialGradient: () => grad, createLinearGradient: () => grad,
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 393, height: 852,
    getBoundingClientRect: () => ({ width: 393, height: 852 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const date = new Date("2026-12-14T15:00:00Z"); // 23:00 HKT Geminids high in East!
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });
  const radiants = getActiveMeteorShowers(date, lat, lon);

  const renderer = new SkyRenderer(mockCanvas);
  renderer.render({
    catalogs, lat, lst, skyState, sun, moon, planets,
    view: { mode: "planisphere", zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0, liveAz: 180, liveAlt: 35, liveRoll: 0, liveFov: 68 },
    options: { nightVision: false, arCameraActive: false, labelLang: "both", showConstellations: true, showLabels: true, showMilkyWay: true, showDsos: true, showGrid: false, showMeteorRadiants: true },
    selectedId: null,
    meteorRadiants: radiants,
    nowMs: 5000,
  });
  assert(renderer.pickables.some((p) => p.id === "meteor-GEM"), "Geminids radiant should be registered in renderer.pickables");
});

// 52. Complete Caldwell C1-C109 & OpenNGC bright catalog integrity + search sub-filters
test("Complete Caldwell (109) & OpenNGC bright catalog (>=800) with Messier/Caldwell/NGC search filters", () => {
  const root = ROOT;
  const stars = JSON.parse(readFile(root + "data/stars.json"));
  const constellations = JSON.parse(readFile(root + "data/constellations.json"));
  const dsos = JSON.parse(readFile(root + "data/dsos.json"));
  const dsosNgc = JSON.parse(readFile(root + "data/dsos_ngc.json"));

  const caldwells = dsosNgc.filter((d) => d.catalog === "caldwell");
  const ngcs = dsosNgc.filter((d) => d.catalog === "ngc");
  assert(caldwells.length === 109, `Expected all 109 Caldwell objects C1..C109, got ${caldwells.length}`);
  assert(ngcs.length >= 800, `Expected >=800 bright OpenNGC objects, got ${ngcs.length}`);
  for (let i = 1; i <= 109; i++) {
    assert(caldwells.some((c) => c.id === `C${i}`), `Missing Caldwell object C${i}`);
  }

  const index = buildSearchIndex({ stars, constellations, dsos, dsosNgc });
  const date = new Date("2026-12-23T14:00:00Z");
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });

  const hitC20 = querySearchIndex(index, { query: "C20", date, lat, lon, lst, sun, moon, planets, skyState });
  assert(hitC20.some((r) => r.shortId === "C20" && r.nameZh.includes("北美洲")), "Query 'C20' should hit North America Nebula");
  const hitNgc = querySearchIndex(index, { query: "NGC 7000", date, lat, lon, lst, sun, moon, planets, skyState });
  assert(hitNgc.some((r) => r.shortId === "C20"), "Query 'NGC 7000' should hit C20 North America Nebula");

  const calOnly = querySearchIndex(index, { category: "dsos", dsoSubFilter: "caldwell", date, lat, lon, lst, sun, moon, planets, skyState });
  assert(calOnly.length > 0 && calOnly.every((r) => r.dsoCatalog === "caldwell"), "caldwell sub-filter should return only Caldwell DSOs");
  print(`   OpenNGC+Caldwell verified: 109 Caldwell + ${ngcs.length} bright NGC searchable & filterable`);
});

// 53. Tonight's Personalized 4-Stage Study Plan (Bortle-adaptive City vs Dark Sky)
test("Tonight's personalized study plan adapts to city Bortle 8 vs dark-sky Bortle 3", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
    dsosNgc: JSON.parse(readFile(root + "data/dsos_ngc.json")),
  };
  const moonFeatures = JSON.parse(readFile(root + "data/moon_features.json"));
  const date = new Date("2026-12-23T14:00:00Z");

  const cityPlan = buildTonightStudyPlan({ date, lat: 22.3193, lon: 114.1694, bortle: 8.2, catalogs, moonFeatures });
  const darkPlan = buildTonightStudyPlan({ date, lat: 22.3578, lon: 114.3745, bortle: 3.5, catalogs, moonFeatures });

  assert(cityPlan.stages.length >= 2, `City plan should have >=2 stages, got ${cityPlan.stages.length}`);
  assert(darkPlan.stages.length >= 2, `Dark plan should have >=2 stages, got ${darkPlan.stages.length}`);
  const cityStage2 = cityPlan.stages.find((s) => s.id === "s2");
  assert(cityStage2 && cityStage2.title.includes("雙星"), `City Bortle 8.2 Stage 2 should prioritize double stars, got ${cityStage2?.title}`);
  const darkStage2 = darkPlan.stages.find((s) => s.id === "s2");
  assert(darkStage2 && darkStage2.items.some((x) => x.kind === "dso"), "Dark sky Stage 2 should recommend binocular DSOs");
  assert(FIELD_HANDBOOK_CARDS.length === 6, `Expected 6 Field Handbook cards, got ${FIELD_HANDBOOK_CARDS.length}`);
});

// 54. Interactive Sky Quiz (Western / Chinese / Bright Stars) & Blind-Test Canvas Renderer
test("Interactive Sky Quiz generates valid 4-option questions and renders blind/revealed starfields", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
  };
  const chineseCulture = JSON.parse(readFile(root + "data/skycultures/chinese.json"));

  const noop = () => {};
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, closePath: noop, fillRect: noop, strokeRect: noop,
    fillText: noop, setLineDash: noop,
    measureText: (t) => ({ width: String(t).length * 8 }),
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textAlign: "center", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 320, height: 215,
    getBoundingClientRect: () => ({ width: 320, height: 215 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };
  const qRenderer = new QuizCanvasRenderer(mockCanvas);

  for (const mode of ["western", "chinese", "bright_stars"]) {
    const q = generateQuizQuestion({ mode, catalogs, chineseCulture, lat: 22.3578, lst: 80, onlyVisible: true });
    assert(q.options.length === 4, `Quiz mode '${mode}' should produce 4 options`);
    const correctCount = q.options.filter((o) => o.isCorrect).length;
    assert(correctCount === 1, `Quiz mode '${mode}' should have exactly 1 correct option, got ${correctCount}`);
    const uniqueLabels = new Set(q.options.map((o) => o.label));
    assert(uniqueLabels.size === 4, `Quiz mode '${mode}' options should all be unique`);
    qRenderer.render({ question: q, stars: catalogs.stars, revealed: false, nightVision: false });
    qRenderer.render({ question: q, stars: catalogs.stars, revealed: true, nightVision: true });
  }
});

// 55. Observing Log 5 Achievement Checklists (incl. 109 Caldwell), JSON Round-Trip & Hand Angular Ruler
test("Observing log 5 achievement checklists, JSON backup round-trip & SkyRenderer Hand Angular Ruler", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    milkyway: JSON.parse(readFile(root + "data/milkyway.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
    dsosNgc: JSON.parse(readFile(root + "data/dsos_ngc.json")),
  };
  const moonFeatures = JSON.parse(readFile(root + "data/moon_features.json"));

  // Mock localStorage for observing log persistence & round-trip backup test
  const memStore = new Map();
  globalThis.localStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k),
  };

  toggleObservedItem({ id: "star-32349", name: "天狼星", kind: "star" }, { locationName: "萬宜東壩", bortle: 4.1 });
  toggleObservedItem({ id: "dso-C14", name: "C14 英仙座雙星團", kind: "dso" }, { locationName: "萬宜東壩", bortle: 4.1 });
  toggleObservedItem({ id: "moon-Tycho", name: "第谷環形山", kind: "moon_feature" }, { locationName: "香港", bortle: 8.0 });
  assert(isItemObserved("star-32349") && isItemObserved("dso-C14") && isItemObserved("moon-Tycho"), "Logged items should persist");

  const lists = buildAchievementChecklists({ stars: catalogs.stars, dsos: catalogs.dsos, dsosNgc: catalogs.dsosNgc, moonFeatures });
  assert(lists.length === 5, `Expected 5 achievement checklists, got ${lists.length}`);
  const m110 = lists.find((l) => l.key === "messier110");
  const c109 = lists.find((l) => l.key === "caldwell109");
  const b20 = lists.find((l) => l.key === "bright20");
  assert(m110.totalCount === 110, `Messier checklist expected 110, got ${m110.totalCount}`);
  assert(c109.totalCount === 109 && c109.doneCount === 1, `Caldwell checklist expected 109 (1 done), got ${c109.totalCount} (${c109.doneCount})`);
  assert(b20.totalCount === 20 && b20.doneCount === 1, `Bright 20 checklist expected 20 (1 done), got ${b20.totalCount} (${b20.doneCount})`);

  const exported = exportObservingLogJson();
  memStore.clear();
  assert(!isItemObserved("dso-C14"), "Store should be empty after clear");
  const imp = importObservingLogJson(exported);
  assert(imp.total === 3 && imp.added === 3 && isItemObserved("dso-C14"), `JSON import round-trip failed: total=${imp.total}`);

  // Smoke-test SkyRenderer with showHandRuler=true in both Planisphere and Live modes
  const noop = () => {};
  const grad = { addColorStop: noop };
  let rulerLabelsDrawn = 0;
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, setLineDash: noop,
    fillText: (t) => { if (String(t).includes("拳頭")) rulerLabelsDrawn++; },
    createRadialGradient: () => grad, createLinearGradient: () => grad,
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 393, height: 852,
    getBoundingClientRect: () => ({ width: 393, height: 852 }),
    getContext: () => mockCtx,
  };
  const renderer = new SkyRenderer(mockCanvas);
  const date = new Date("2026-12-23T14:00:00Z");
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });

  for (const mode of ["planisphere", "live"]) {
    renderer.render({
      catalogs, lat, lst, skyState, sun, moon, planets,
      view: { mode, zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0, liveAz: 180, liveAlt: 35, liveRoll: 0, liveFov: 68 },
      options: { nightVision: false, arCameraActive: false, labelLang: "both", showConstellations: true, showLabels: true, showMilkyWay: true, showDsos: true, showGrid: false, showHandRuler: true },
      selectedId: null,
      nowMs: 6000,
    });
  }
  assert(rulerLabelsDrawn >= 2, `Hand Angular Ruler should draw labels in both planisphere & live modes, got ${rulerLabelsDrawn}`);
});

// 56. IAU Finder Chart single-tap pickObject (stars, deep stars & DSOs) + post-reflow screenToRaDec
test("IAUChartRenderer pickObject hits stars, DSOs & deep stars accurately and reconciles post-reflow coords", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    starsDeep: JSON.parse(readFile(root + "data/stars_deep.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(root + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const noop = () => {};
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    measureText: (t) => ({ width: String(t).length * 8 }),
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  let curH = 520;
  const mockCanvas = {
    width: 360, height: 520,
    getBoundingClientRect: () => ({ width: 360, height: curH }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const chart = new IAUChartRenderer(mockCanvas);
  const antares = { kind: "star", id: "star-80763", constId: "Sco", nameZh: "心宿二", nameEn: "Antares", ra: 247.3519, dec: -26.432, mag: 1.06 };
  chart.focusTarget(antares, catalogs.constellationBounds);
  chart.render({
    catalogs,
    target: antares,
    theme: "light",
    showBinocCircle: true,
    binocConfig: { mag: 10, apertureMm: 50, tfovDeg: 6.5 },
    binocLimitMag: 8.5,
    inspectedId: "star-80763",
  });

  assert(chart.pickables.length > 50, `Expected >50 IAU pickables, got ${chart.pickables.length}`);
  const antaresEntry = chart.pickables.find((p) => p.id === "star-80763");
  const m4Entry = chart.pickables.find((p) => p.id === "dso-M4");
  assert(antaresEntry, "Antares should be in IAU pickables");
  assert(m4Entry, "M4 globular cluster should be in IAU pickables");
  assert(chart.pickables.some((p) => p.isDeepStar), "Binocular lens should register deep field stars in pickables");

  const hitAntares = chart.pickObject(antaresEntry.x + 2, antaresEntry.y - 2, 24);
  assert(hitAntares && hitAntares.id === "star-80763", `Expected Antares hit, got ${hitAntares?.id}`);
  const hitM4 = chart.pickObject(m4Entry.x, m4Entry.y, 12);
  assert(hitM4 && hitM4.id === "dso-M4", `Expected M4 hit, got ${hitM4?.id}`);
  assert(chart.pickObject(5, 5, 10) === null, "Tapping empty corner margin should return null");

  // Simulate #iau-hop-bar shrinking canvas height before next render -> screenToRaDec still returns valid RA/Dec
  curH = 445;
  const scaledCenter = chart.screenToRaDec(180, curH * 0.48);
  assert(scaledCenter && Math.abs(scaledCenter.dec - chart.centerDec) < 4, `Post-reflow screenToRaDec drifted: ${JSON.stringify(scaledCenter)}`);
});

// 57. Meteor Shower Radiant pickables carry isMeteorRadiant flag & respect showMeteorRadiants=false
test("Meteor shower radiants expose isMeteorRadiant flag and vanish cleanly when hidden", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    milkyway: JSON.parse(readFile(root + "data/milkyway.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    createRadialGradient: () => grad, createLinearGradient: () => grad,
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 393, height: 852,
    getBoundingClientRect: () => ({ width: 393, height: 852 }),
    getContext: () => mockCtx,
  };
  const renderer = new SkyRenderer(mockCanvas);
  const date = new Date("2026-12-22T15:00:00Z"); // Ursids peak
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });
  const radiants = getActiveMeteorShowers(date, lat, lon);

  // Enabled -> Ursids radiant registered with isMeteorRadiant=true
  renderer.render({
    catalogs, lat, lst, skyState, sun, moon, planets,
    view: { mode: "planisphere", zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0, liveAz: 180, liveAlt: 35, liveRoll: 0, liveFov: 68 },
    options: { nightVision: false, arCameraActive: false, labelLang: "both", showConstellations: true, showLabels: true, showMilkyWay: true, showDsos: true, showGrid: false, showMeteorRadiants: true },
    selectedId: null,
    meteorRadiants: radiants,
    nowMs: 7000,
  });
  const urs = renderer.pickables.find((p) => p.id === "meteor-URS");
  assert(urs && urs.isMeteorRadiant === true && urs.showerCode === "URS", "Ursids radiant should carry isMeteorRadiant=true");

  // Disabled -> 0 meteor radiants registered
  renderer.render({
    catalogs, lat, lst, skyState, sun, moon, planets,
    view: { mode: "planisphere", zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0, liveAz: 180, liveAlt: 35, liveRoll: 0, liveFov: 68 },
    options: { nightVision: false, arCameraActive: false, labelLang: "both", showConstellations: true, showLabels: true, showMilkyWay: true, showDsos: true, showGrid: false, showMeteorRadiants: false },
    selectedId: null,
    meteorRadiants: null,
    nowMs: 7100,
  });
  assert(!renderer.pickables.some((p) => p.isMeteorRadiant), "No meteor radiants should appear when disabled");
});

// 58. IAU Draggable Star-Hop FOV Handles (pickHopHandle center & badge + move via screenToRaDec)
test("IAUChartRenderer pickHopHandle hits circle center & badge for live drag repositioning", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(root + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const noop = () => {};
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    measureText: (t) => ({ width: String(t).length * 8 }),
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 360, height: 520,
    getBoundingClientRect: () => ({ width: 360, height: 520 }),
    getContext: () => mockCtx,
  };
  const chart = new IAUChartRenderer(mockCanvas);
  const m31 = { kind: "dso", id: "dso-M31", constId: "And", nameZh: "M31", nameEn: "M31", ra: 10.685, dec: 41.269, mag: 3.4 };
  chart.focusTarget(m31, catalogs.constellationBounds);
  const wps = [
    { ra: 17.43, dec: 35.62 },
    { ra: 14.19, dec: 38.50 },
    { ra: 10.685, dec: 41.269 },
  ];
  chart.render({
    catalogs, target: m31, theme: "light",
    hopRoute: { tfovDeg: 6.5, waypoints: wps },
    hopPlanMode: true, activeDragHopIdx: 1,
  });
  assert(chart.hopHandles.length === 3, `Expected 3 hopHandles, got ${chart.hopHandles.length}`);
  const h1 = chart.hopHandles[1];
  assert(chart.pickHopHandle(h1.cx + 4, h1.cy - 3, 24) === 1, "Should hit waypoint #1 via center handle");
  assert(chart.pickHopHandle(h1.bx, h1.by, 24) === 1, "Should hit waypoint #1 via number badge");
  assert(chart.pickHopHandle(5, 5, 16) === -1, "Corner tap should miss all hop handles");
  const movedCoord = chart.screenToRaDec(h1.cx + 18, h1.cy - 12);
  assert(movedCoord && Math.abs(movedCoord.dec - wps[1].dec) > 0.2, "Dragging handle should shift (RA, Dec) cleanly");
});

// 59. IAU Finder Chart Bortle Scale Filter (B3 dark sky vs B8.5 city light pollution)
test("IAUChartRenderer Bortle filter reduces visible stars & filters DSOs by maxBortle", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(root + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const noop = () => {};
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    measureText: (t) => ({ width: String(t).length * 8 }),
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 360, height: 520,
    getBoundingClientRect: () => ({ width: 360, height: 520 }),
    getContext: () => mockCtx,
  };
  const chart = new IAUChartRenderer(mockCanvas);
  const antares = { kind: "star", id: "star-80763", constId: "Sco", nameZh: "心宿二", nameEn: "Antares", ra: 247.3519, dec: -26.432, mag: 1.06 };
  chart.focusTarget(antares, catalogs.constellationBounds);

  chart.render({ catalogs, target: antares, theme: "light", maxMagFilter: 6.8, bortleFilter: 3.0 });
  const darkStars = chart.lastVisibleStarCount;
  const darkDsos = chart.lastVisibleDsoCount;

  chart.render({ catalogs, target: antares, theme: "light", maxMagFilter: 4.05, bortleFilter: 8.5 });
  const cityStars = chart.lastVisibleStarCount;
  const cityDsos = chart.lastVisibleDsoCount;

  assert(darkStars > cityStars * 3, `Bortle 3 (${darkStars} stars) should show >3x stars vs Bortle 8.5 (${cityStars})`);
  assert(darkDsos > cityDsos, `Bortle 3 (${darkDsos} DSOs) should show more DSOs than Bortle 8.5 (${cityDsos})`);
  print(`   IAU Bortle filter -> B3.0: ${darkStars} stars / ${darkDsos} DSOs | B8.5: ${cityStars} stars / ${cityDsos} DSOs`);
});

// 60. IAU-Style Blind-Test Sky Quiz: Bilingual Options, Magnitude Filter & Spoiler-Free Host Boundary Reveal
test("IAU-style Sky Quiz includes bilingual names, filters stars by maxMag & reveals host boundary only after answer", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(root + "data/constellation_bounds.json")),
  };
  const chineseCulture = JSON.parse(readFile(root + "data/skycultures/chinese.json"));

  const noop = () => {};
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, closePath: noop, fillRect: noop, strokeRect: noop,
    fillText: noop, setLineDash: noop,
    measureText: (t) => ({ width: String(t).length * 8 }),
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "center", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 340, height: 225,
    getBoundingClientRect: () => ({ width: 340, height: 225 }),
    getContext: () => mockCtx,
  };
  const qr = new QuizCanvasRenderer(mockCanvas);

  // Verify bilingual names across all 3 modes (including Chinese asterisms!)
  const qCh = generateQuizQuestion({ mode: "chinese", catalogs, chineseCulture, lat: 22.3578, lst: 80, onlyVisible: false });
  assert(qCh.options.some((o) => o.label.includes("·")), `Chinese quiz options should include bilingual English names: ${qCh.options.map((x) => x.label).join(", ")}`);

  const qWest = generateQuizQuestion({ mode: "western", catalogs, chineseCulture, lat: 22.3578, lst: 80, onlyVisible: false });
  assert(qWest.hostConId && qWest.options.every((o) => o.label.includes("·")), "Western quiz must include hostConId and bilingual labels");

  // Blind render at <=3.5 mag vs <=6.0 mag
  qr.render({ question: qWest, stars: catalogs.stars, constellationBounds: catalogs.constellationBounds, maxMag: 3.5, revealed: false });
  const stars35 = qr.lastStarCount;
  assert(qr.lastRevealedHostFill === false, "Host constellation white boundary must NOT appear before answering!");

  qr.render({ question: qWest, stars: catalogs.stars, constellationBounds: catalogs.constellationBounds, maxMag: 6.0, revealed: true });
  const stars60 = qr.lastStarCount;
  assert(stars60 > stars35, `Quiz <=6.0 mag (${stars60}) should draw more stars than <=3.5 mag (${stars35})`);
  assert(qr.lastRevealedHostFill === true, "Host constellation white boundary MUST appear after answering!");
  print(`   IAU Quiz verified -> <=3.5M: ${stars35} stars | <=6.0M: ${stars60} stars, bilingual Chinese & Western OK`);
});

// 61. All Annual Calendar events expose valid focusTarget for auto-focus & meteor radiant lock
test("Every Annual Calendar event provides a structured focusTarget (meteor radiants, eclipses, planets, moons)", () => {
  const ev2026 = computeAnnualAstroCalendar(2026, 22.3578, 114.3745);
  assert(ev2026.length >= 30, `Expected >=30 events in 2026, got ${ev2026.length}`);
  for (const ev of ev2026) {
    assert(ev.focusTarget && ev.focusTarget.id && ev.focusTarget.kind, `Event ${ev.id} missing valid focusTarget`);
  }
  const urs = ev2026.find((e) => e.id === "meteor_2026_URS");
  assert(urs && urs.focusTarget.isMeteorRadiant === true && Math.abs(urs.focusTarget.dec - 76) < 1, "Ursids focusTarget must carry isMeteorRadiant=true and RA/Dec");
  const eclipse = ev2026.find((e) => e.cat === "eclipse" && e.titleZh.includes("月全食"));
  assert(eclipse && eclipse.focusTarget.kind === "moon", "Total lunar eclipse focusTarget must be moon");
});

// 62. IAU narrow iPhone canvas bottom legend renders without overflow across Bortle & Mag modes
test("IAUChartRenderer narrow iPhone (340px) bottom legend keeps clean gap between mag dots & Bortle tag", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(root + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  let lastDot6X = 0;
  let rightTagText = "";
  const noop = () => {};
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, setLineDash: noop,
    fillText: (t, x, y) => {
      if (y > 495 && String(t) === "6") lastDot6X = x;
      if (y > 495 && String(t).startsWith("B8.0")) rightTagText = String(t);
    },
    measureText: (t) => ({ width: String(t).length * 6.2 }),
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 340, height: 520,
    getBoundingClientRect: () => ({ width: 340, height: 520 }),
    getContext: () => mockCtx,
  };
  const chart = new IAUChartRenderer(mockCanvas);
  const sirius = { kind: "star", id: "star-32349", constId: "CMa", nameZh: "天狼星", nameEn: "Sirius", ra: 101.287, dec: -16.716, mag: -1.46 };
  chart.focusTarget(sirius, catalogs.constellationBounds);
  chart.render({ catalogs, target: sirius, theme: "light", maxMagFilter: 4.3, bortleFilter: 8.0 });
  assert(rightTagText.includes("B8.0"), `Expected Bortle rightTag, got '${rightTagText}'`);
  const rightTagLeftX = (340 - 36) - rightTagText.length * 6.2;
  assert(lastDot6X + 8 < rightTagLeftX, `Legend dot '6' (x=${lastDot6X.toFixed(1)}) overlaps rightTag (leftX=${rightTagLeftX.toFixed(1)})`);
});

// 63. Layout structure audit: unified #hud-banners-stack inside .hud-top & non-shrinking .status-msg
test("Layout structure audit: all 7 top banners live in #hud-banners-stack & .status-msg has flex-shrink:0", () => {
  const root = ROOT;
  const html = readFile(root + "index.html");
  const css = readFile(root + "css/style.css");
  const stackStart = html.indexOf('id="hud-banners-stack"');
  const headerEnd = html.indexOf("</header>", stackStart);
  assert(stackStart > 0 && headerEnd > stackStart, "#hud-banners-stack must live inside <header class='hud-top'>");
  const stackSlice = html.slice(stackStart, headerEnd);
  for (const id of ["live-readout", "locked-target-bar", "calendar-event-bar", "compare-bar", "sky-banner", "ref-lock-banner", "starhop-bar"]) {
    assert(stackSlice.includes(`id="${id}"`), `Banner #${id} must be inside #hud-banners-stack`);
  }
  assert(css.includes(".status-msg {\n  flex-shrink: 0;"), ".status-msg must declare flex-shrink: 0 to prevent overlap in flex hub panels");
  assert(css.includes(".iau-mag-bar {\n  display: flex;\n  flex-wrap: wrap;"), ".iau-mag-bar must wrap cleanly on narrow iPhone screens");
});

// 64. Official IAU MPC Comet Catalog integrity (data/comets.json)
test("Official IAU MPC data/comets.json contains >=500 valid comets incl. Halley, Encke & C/2023 A3", () => {
  const root = ROOT;
  const data = JSON.parse(readFile(root + "data/comets.json"));
  assert(data.source && data.source.includes("Minor Planet Center"), "Must record official MPC source");
  assert(Array.isArray(data.comets) && data.comets.length >= 500, `Expected >=500 MPC comets, got ${data.comets?.length}`);
  const halley = data.comets.find((c) => c.desig === "1P");
  const encke = data.comets.find((c) => c.desig === "2P");
  const a3 = data.comets.find((c) => c.desig === "C/2023 A3");
  assert(halley && halley.nameZh.includes("哈雷"), "1P/Halley must exist with Chinese name");
  assert(encke && encke.nameZh.includes("恩克"), "2P/Encke must exist with Chinese name");
  assert(a3 && a3.nameZh.includes("紫金山"), "C/2023 A3 must exist with Chinese name");
  print(`   MPC Comets loaded: ${data.comets.length} comets (updated ${data.updatedAt})`);
});

// 65. Meeus Elliptical, Parabolic & Hyperbolic Comet Orbit Solver accuracy
test("Comet orbital solver handles elliptical, parabolic (Barker) & hyperbolic trajectories accurately", () => {
  const root = ROOT;
  const data = JSON.parse(readFile(root + "data/comets.json"));
  const date = new Date("2026-12-25T14:00:00Z");

  // 1. Elliptical (2P/Encke)
  const encke = data.comets.find((c) => c.desig === "2P");
  const posEncke = computeCometPosition(encke, date, 22.3578, 114.3745);
  assert(posEncke && posEncke.rAU > 0.3 && posEncke.rAU < 4.5, `2P/Encke rAU out of bounds: ${posEncke?.rAU}`);
  assert(posEncke.ra >= 0 && posEncke.ra <= 360 && posEncke.dec >= -90 && posEncke.dec <= 90, "Invalid Encke RA/Dec");

  // 2. Exact parabolic test (e=1.0, at perihelion dt=0 -> r === q, nu === 0)
  const para = { id: "P_TEST", q: 0.75, e: 1.0, tPeriJD: 2461400.0, omega: 45, node: 120, inc: 30, H: 6.0, G: 4.0 };
  const solP = solveCometOrbit(para, 2461400.0);
  assert(Math.abs(solP.r - 0.75) < 1e-6 && Math.abs(solP.nu) < 1e-6, `Parabolic perihelion error: r=${solP.r}, nu=${solP.nu}`);

  // 3. Real hyperbolic comet from MPC catalog (e > 1.001)
  const hyp = data.comets.find((c) => c.e > 1.001);
  assert(hyp, "MPC catalog should contain hyperbolic comets");
  const posHyp = computeCometPosition(hyp, date, 22.3578, 114.3745);
  assert(posHyp && Number.isFinite(posHyp.ra) && Number.isFinite(posHyp.mag), "Hyperbolic comet propagation failed");

  const path = computeCometPath(encke, date, 30, 30, 5);
  assert(path.points.length >= 12, `Expected >=12 path points for 60-day comet path, got ${path.points.length}`);
  print(`   2P/Encke on 2026-12-25: r=${posEncke.rAU}AU, delta=${posEncke.deltaAU}AU, mag=${posEncke.mag}, elong=${posEncke.elongDeg}°`);
});

// 66. Search Engine Comet Search ('哈雷' / 'C/2023 A3') & 'comets' Category Tab
test("Search engine matches comets by Chinese name, designation & dedicated 'comets' category tab", () => {
  const root = ROOT;
  const stars = JSON.parse(readFile(root + "data/stars.json"));
  const constellations = JSON.parse(readFile(root + "data/constellations.json"));
  const dsos = JSON.parse(readFile(root + "data/dsos.json"));
  const cometsData = JSON.parse(readFile(root + "data/comets.json"));
  const index = buildSearchIndex({ stars, constellations, dsos });

  const date = new Date("2026-12-25T14:00:00Z");
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });

  const hitHalley = querySearchIndex(index, { query: "哈雷", date, lat, lon, lst, sun, moon, planets, skyState, comets: cometsData.comets });
  assert(hitHalley.some((r) => r.kind === "comet" && r.comet.desig === "1P"), "Query '哈雷' must return 1P/Halley");

  const hitA3 = querySearchIndex(index, { query: "C/2023 A3", date, lat, lon, lst, sun, moon, planets, skyState, comets: cometsData.comets });
  assert(hitA3.some((r) => r.kind === "comet" && r.comet.desig === "C/2023 A3"), "Query 'C/2023 A3' must return Tsuchinshan-ATLAS");

  const tabComets = querySearchIndex(index, { category: "comets", date, lat, lon, lst, sun, moon, planets, skyState, comets: cometsData.comets, limit: 25 });
  assert(tabComets.length >= 20 && tabComets.every((r) => r.kind === "comet"), `Expected >=20 comets in 'comets' tab, got ${tabComets.length}`);
  print(`   Brightest observable comet on 2026-12-25: ${tabComets[0].nameZh} (${tabComets[0].mag} mag, alt ${tabComets[0].alt.toFixed(1)}°)`);
});

// 67. SkyRenderer Comet Coma, Anti-Solar Tail, 60-Day Locked Path & Pickable Registration
test("SkyRenderer renders observable comets with anti-solar tail, 60-day locked path & registers pickables", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    milkyway: JSON.parse(readFile(root + "data/milkyway.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const cometsData = JSON.parse(readFile(root + "data/comets.json"));
  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    createRadialGradient: () => grad, createLinearGradient: () => grad,
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 393, height: 852,
    getBoundingClientRect: () => ({ width: 393, height: 852 }),
    getContext: () => mockCtx,
  };
  const renderer = new SkyRenderer(mockCanvas);
  const date = new Date("2026-12-25T14:00:00Z");
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });

  // Synthesize a high-altitude bright comet + real 60-day path for smoke test
  const sampleComet = cometsData.comets.find((c) => c.desig === "2P");
  const fakeVisible = [{
    id: "comet-2P",
    kind: "comet",
    cometId: "2P",
    comet: sampleComet,
    nameZh: "2P 恩克彗星",
    nameEn: "2P/Encke",
    ra: 100, dec: 15, az: 180, alt: 45,
    tailAz: 185, tailAlt: 50,
    rAU: 0.9, deltaAU: 0.8, elongDeg: 75, mag: 6.5,
  }];
  const path = computeCometPath(sampleComet, date, 30, 30, 5);

  renderer.render({
    catalogs, lat, lst, skyState, sun, moon, planets,
    view: { mode: "planisphere", zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0, liveAz: 180, liveAlt: 35, liveRoll: 0, liveFov: 68 },
    options: { nightVision: false, arCameraActive: false, labelLang: "both", showConstellations: true, showLabels: true, showMilkyWay: true, showDsos: true, showGrid: false, showComets: true },
    selectedId: null,
    lockedTarget: fakeVisible[0],
    cometsLive: fakeVisible,
    lockedCometPath: path,
    nowMs: 8000,
  });
  assert(renderer.pickables.some((p) => p.kind === "comet" && p.id === "comet-2P"), "Comet should be registered in SkyRenderer.pickables");
});

// 68. IMO 12-Shower Drift Catalog Integrity & Peak Zero-Drift Sanity
test("All 12 IMO meteor showers carry verified solar-longitude & radiant drift parameters", () => {
  assert(METEOR_SHOWERS.length === 12, `Expected 12 IMO showers, got ${METEOR_SHOWERS.length}`);
  const lat = 22.3578, lon = 114.3745;
  for (const sh of METEOR_SHOWERS) {
    assert(typeof sh.peakLam === "number" && sh.peakLam >= 0 && sh.peakLam < 360, `${sh.code} peakLam invalid`);
    assert(typeof sh.startLam === "number" && typeof sh.finishLam === "number", `${sh.code} active solar lon missing`);
    assert(typeof sh.dRa === "number" && typeof sh.dDec === "number", `${sh.code} drift rates missing`);
    assert(typeof sh.speed === "number" && sh.speed >= 15 && sh.speed <= 75, `${sh.code} speed out of range`);
    assert(getMeteorShowerByCode(sh.code) === sh, `Lookup failed for ${sh.code}`);
    // At exact peak solar longitude, drifted (ra, dec) must match reference peak (ra, dec)
    const atPeak = computeMeteorRadiantAtDate(sh, new Date("2026-06-01T00:00:00Z"), lat, lon, sh.peakLam, 0);
    assert(Math.abs(atPeak.ra - sh.ra) < 1e-6 && Math.abs(atPeak.dec - sh.dec) < 1e-6, `${sh.code} peak drift mismatch`);
    assert(atPeak.statusKey === "peak" && atPeak.isActive && atPeak.isPeak, `${sh.code} should be peak at peakLam`);
  }
});

// 69. Daily Radiant Drift Direction, Year-Boundary Wrap (QUA), and Active/Outside Status
test("Meteor radiant drifts eastward across days, wraps cleanly across year boundary, and tracks active/outside status", () => {
  const lat = 22.3578, lon = 114.3745;

  // Perseids (dRa = +1.40 deg/degLam, dDec = +0.26 deg/degLam): Aug 1 -> Aug 13 -> Aug 23
  const perAug1 = computeMeteorRadiantAtDate("PER", new Date("2026-08-01T18:00:00Z"), lat, lon);
  const perAug13 = computeMeteorRadiantAtDate("PER", new Date("2026-08-13T18:00:00Z"), lat, lon);
  const perAug23 = computeMeteorRadiantAtDate("PER", new Date("2026-08-23T18:00:00Z"), lat, lon);
  const dRaPre = perAug13.ra - perAug1.ra;
  const dRaPost = perAug23.ra - perAug13.ra;
  assert(dRaPre > 12 && dRaPre < 22, `Expected PER pre-peak RA drift ~16°, got ${dRaPre.toFixed(2)}°`);
  assert(dRaPost > 10 && dRaPost < 18, `Expected PER post-peak RA drift ~14°, got ${dRaPost.toFixed(2)}°`);
  assert(perAug23.dec > perAug1.dec + 3.0, `Expected PER Dec to drift northward, got ${perAug1.dec.toFixed(2)} -> ${perAug23.dec.toFixed(2)}`);

  // Quadrantids (peakLam=283.15, Jan 3–4): Dec 30 -> Jan 4 smooth continuous drift across year boundary
  const quaDec30 = computeMeteorRadiantAtDate("QUA", new Date("2026-12-30T18:00:00Z"), lat, lon);
  const quaJan4 = computeMeteorRadiantAtDate("QUA", new Date("2027-01-04T18:00:00Z"), lat, lon);
  assert(quaDec30.isActive && quaJan4.isActive, "QUA must remain active across Dec 30 -> Jan 4");
  const quaDriftRa = quaJan4.ra - quaDec30.ra;
  assert(quaDriftRa > 1.8 && quaDriftRa < 4.0, `Expected QUA 5-day RA drift ~2.8°, got ${quaDriftRa.toFixed(2)}°`);

  // Geminids active window & outside extrapolation via includeLockedCode
  const gemDec8 = computeMeteorRadiantAtDate("GEM", new Date("2026-12-08T18:00:00Z"), lat, lon);
  const gemDec14 = computeMeteorRadiantAtDate("GEM", new Date("2026-12-14T18:00:00Z"), lat, lon);
  const gemDec28 = computeMeteorRadiantAtDate("GEM", new Date("2026-12-28T18:00:00Z"), lat, lon);
  assert(gemDec8.statusKey === "active", `GEM Dec 8 should be active, got ${gemDec8.statusKey}`);
  assert(gemDec14.statusKey === "peak", `GEM Dec 14 should be peak, got ${gemDec14.statusKey}`);
  assert(gemDec28.statusKey === "outside" && !gemDec28.isActive, `GEM Dec 28 should be outside, got ${gemDec28.statusKey}`);

  const activeNoLock = getActiveMeteorShowers(new Date("2026-12-28T18:00:00Z"), lat, lon);
  assert(!activeNoLock.some((s) => s.code === "GEM"), "Unlocked GEM must not appear on Dec 28");
  const activeWithLock = getActiveMeteorShowers(new Date("2026-12-28T18:00:00Z"), lat, lon, { includeLockedCode: "GEM" });
  const lockedGem = activeWithLock.find((s) => s.code === "GEM");
  assert(lockedGem && lockedGem.isLockedExtrapolated && lockedGem.statusKey === "outside", "Locked GEM on Dec 28 should be retained as extrapolated outside-window radiant");
  print(`   PER drift Aug 1→13→23: RA ${perAug1.ra.toFixed(1)}° → ${perAug13.ra.toFixed(1)}° → ${perAug23.ra.toFixed(1)}°`);
});

// 70. Single-Night Diurnal Motion + Smooth Sub-Day Drift Consistency
test("Single-night timeline moves meteor radiant smoothly across sky (east rise -> high culmination -> west descent)", () => {
  const lat = 22.3578, lon = 114.3745;
  // Geminids night 2026-12-14 in HKT (UTC+8): 20:00 (12:00Z) -> 02:00 next day (18:00Z) -> 06:00 (22:00Z)
  const t20 = computeMeteorRadiantAtDate("GEM", new Date("2026-12-14T12:00:00Z"), lat, lon);
  const t02 = computeMeteorRadiantAtDate("GEM", new Date("2026-12-14T18:00:00Z"), lat, lon);
  const t06 = computeMeteorRadiantAtDate("GEM", new Date("2026-12-14T22:00:00Z"), lat, lon);
  assert(t02.alt > t20.alt + 45, `GEM should climb strongly from 20:00 (${t20.alt.toFixed(1)}°) to 02:00 (${t02.alt.toFixed(1)}°)`);
  assert(t02.alt > 70, `GEM at 02:00 HKT should be near zenith (>70°), got ${t02.alt.toFixed(1)}°`);
  assert(t06.alt < t02.alt - 25, `GEM should descend by 06:00 (${t06.alt.toFixed(1)}°)`);
  // Sub-day continuous drift over 10 hours (~0.417 day * 1.15° ≈ +0.48°)
  const subDayDrift = t06.ra - t20.ra;
  assert(subDayDrift > 0.3 && subDayDrift < 0.7, `Expected smooth 10h sub-day RA drift ~0.48°, got ${subDayDrift.toFixed(3)}°`);
});

// 71. Drift Track Sampling & Dual-View (SkyRenderer + IAUChartRenderer) Smoke Test
test("Meteor radiant drift track samples active window & renders cleanly on SkyRenderer and IAUChartRenderer", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(root + "data/constellation_bounds.json")),
    milkyway: JSON.parse(readFile(root + "data/milkyway.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const date = new Date("2026-12-14T18:00:00Z"); // Geminids peak 02:00 HKT
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(date, lon);
  const sun = computeSun(date, lat, lon);
  const moon = computeMoon(date, lat, lon, sun);
  const planets = computePlanets(date, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 4, sun, moon, realisticMode: true });

  const track = computeMeteorRadiantTrack("GEM", date, lat, lon, { lstNow: lst, precomputedSolLon: sun.lonEcl });
  assert(track.length >= 8, `Expected >=8 drift track samples for GEM, got ${track.length}`);
  assert(track.some((p) => p.isPeak), "Drift track must include exact peak point");
  assert(track[track.length - 1].ra > track[0].ra + 12, "GEM drift track must span >12° eastward in RA");

  const active = getActiveMeteorShowers(date, lat, lon, { precomputedSolLon: sun.lonEcl, precomputedLst: lst });
  const gem = active.find((s) => s.code === "GEM");
  assert(gem, "GEM must be active on Dec 14");
  gem.driftTrack = track;

  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    measureText: (t) => ({ width: String(t || "").length * 6 }),
    createRadialGradient: () => grad, createLinearGradient: () => grad,
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 393, height: 852,
    getBoundingClientRect: () => ({ width: 393, height: 852 }),
    getContext: () => mockCtx,
  };

  const skyRenderer = new SkyRenderer(mockCanvas);
  skyRenderer.render({
    catalogs, lat, lst, skyState, sun, moon, planets,
    view: { mode: "planisphere", zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0, liveAz: 180, liveAlt: 35, liveRoll: 0, liveFov: 68 },
    options: { nightVision: false, arCameraActive: false, labelLang: "both", showConstellations: true, showLabels: true, showMilkyWay: true, showDsos: true, showGrid: false, showMeteorRadiants: true },
    selectedId: null,
    lockedTarget: { id: "meteor-GEM", isMeteorRadiant: true, showerCode: "GEM", ra: gem.ra, dec: gem.dec, az: gem.az, alt: gem.alt, nameZh: "雙子座流星雨輻射點" },
    meteorRadiants: [gem],
    nowMs: 9000,
  });
  const gemPick = skyRenderer.pickables.find((p) => p.id === "meteor-GEM");
  assert(gemPick && gemPick.isMeteorRadiant && gemPick.statusKey === "peak" && Array.isArray(gemPick.driftTrack), "Drifted GEM radiant & track must be registered in SkyRenderer.pickables");

  const iauRenderer = new IAUChartRenderer(mockCanvas);
  iauRenderer.focusTarget({ id: "meteor-GEM", ra: gem.ra, dec: gem.dec, nameZh: "雙子座流星雨輻射點" }, catalogs.constellationBounds);
  iauRenderer.render({
    catalogs,
    target: { id: "meteor-GEM", isMeteorRadiant: true, ra: gem.ra, dec: gem.dec, mag: 2.0, nameZh: "雙子座流星雨輻射點" },
    theme: "light",
    meteorDriftTrack: track,
  });
  assert(iauRenderer.lastVisibleStarCount > 10, "IAU chart should render GEM stars alongside radiant drift track");
});

// 72. Pure-JS RFC 6234 SHA-256 Standard ASCII & UTF-8 CJK Vector Verification
test("Pure-JS SHA-256 matches FIPS 180-4 standard vectors for ASCII and UTF-8 Traditional Chinese", () => {
  assert(
    sha256Hex("") === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "SHA-256('') mismatch"
  );
  assert(
    sha256Hex("abc") === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    "SHA-256('abc') mismatch"
  );
  assert(
    sha256Hex("觀星筆記") === "77bcb5b9353e8823caefc143aae2b7f43a7e558c0372edfaaf5e15e10c793dc6",
    "SHA-256 UTF-8 CJK vector mismatch"
  );
  assert(/^[0-9a-f]{64}$/.test(DEFAULT_UNLOCK_HASH), "DEFAULT_UNLOCK_HASH must be a valid 64-char hex digest");
});

// 73. Notes Vault Command Parsing, Zero-Trace Stripping & Custom Passphrase Rotation
test("Notes vault parses /unlock, bare passphrase, /lock, /setpass, /resetpass and strips command lines cleanly", () => {
  const testHash = sha256Hex("測試密語2026");

  // Plain note passes through untouched
  const plain = processNoteSubmission("今晚萬宜東壩能見度極佳\n見到冬季大三角", { isUnlocked: false, activeHash: testHash });
  assert(plain.action === "none" && plain.cleanedText.includes("冬季大三角"), "Plain note must remain intact");

  // Explicit /unlock <pass> unlocks & strips command line completely
  const u1 = processNoteSubmission("備忘行\n/unlock 測試密語2026", { isUnlocked: false, activeHash: testHash });
  assert(u1.action === "unlock" && u1.cleanedText === "備忘行", `Expected unlock & stripped line, got ${JSON.stringify(u1)}`);

  // Bare passphrase line also unlocks & strips itself cleanly
  const u2 = processNoteSubmission("測試密語2026", { isUnlocked: false, activeHash: testHash });
  assert(u2.action === "unlock" && u2.cleanedText === "", `Expected bare unlock & empty cleanedText, got ${JSON.stringify(u2)}`);

  // Wrong passphrase fails unlock & still strips /unlock line so attempt leaves no trace
  const uBad = processNoteSubmission("保留文字\n/unlock wrong123", { isUnlocked: false, activeHash: testHash });
  assert(uBad.action === "unlock_failed" && uBad.cleanedText === "保留文字", "Wrong /unlock must fail and strip line");

  // /lock re-locks & strips command line
  const lk = processNoteSubmission("觀星結束\n/lock", { isUnlocked: true, activeHash: testHash });
  assert(lk.action === "lock" && lk.cleanedText === "觀星結束", "/lock must trigger lock and strip line");

  // /setpass denied when locked, allowed when unlocked
  const spDenied = processNoteSubmission("/setpass 新密碼999", { isUnlocked: false, activeHash: testHash });
  assert(spDenied.action === "setpass_denied" && !spDenied.newHash, "/setpass must be denied while locked");
  const spOk = processNoteSubmission("/setpass 新密碼999", { isUnlocked: true, activeHash: testHash });
  assert(spOk.action === "setpass" && spOk.newHash === sha256Hex("新密碼999") && spOk.cleanedText === "", "/setpass must emit new SHA-256 hash when unlocked");

  // Verify new custom hash unlocks with new passphrase
  const uNew = processNoteSubmission("/unlock 新密碼999", { isUnlocked: false, activeHash: spOk.newHash });
  assert(uNew.action === "unlock", "New custom hash must unlock with rotated passphrase");

  // /resetpass works when unlocked
  const rp = processNoteSubmission("/resetpass", { isUnlocked: true, activeHash: spOk.newHash });
  assert(rp.action === "resetpass" && rp.cleanedText === "", "/resetpass must succeed when unlocked");
});

// 74. Multi-Location & General Take-Notes CRUD, Locked General-Only Isolation & Clean JSON Backup
test("Multi-location & general notes CRUD, locked-mode general-only isolation & zero-secret JSON export/import", () => {
  let notes = normalizeNotesStore([], "舊版單行記事");
  assert(notes.length === 1 && notes[0].kind === "general" && getNoteDisplayTitle(notes[0]) === "舊版單行記事", "Legacy note migration failed");

  notes = upsertNote(notes, { kind: "location", title: "東壩銀河", body: "南低空光害少", locName: "萬宜水庫東壩", lat: 22.3578, lon: 114.3745 }, 2000);
  notes = upsertNote(notes, { kind: "location", title: "大帽山露水", body: "記得帶鏡頭除霧帶", locName: "大帽山山頂", lat: 22.4114, lon: 114.1243 }, 3000);
  notes = upsertNote(notes, { kind: "general", title: "裝備清單", body: "紅光電筒、雙筒 10x50", locName: "", lat: null, lon: null }, 4000);

  // Locked mode MUST strictly isolate & expose general notes ONLY
  const lockedVisible = filterNotes(notes, { isUnlocked: false, tab: "all", locFilter: "all", query: "" });
  assert(lockedVisible.length === 2 && lockedVisible.every((n) => n.kind === "general"), `Locked mode leaked location notes: ${lockedVisible.length}`);

  // Unlocked mode exposes all, location-filtered & keyword-searched notes
  const allPro = filterNotes(notes, { isUnlocked: true, tab: "all" });
  const locOnly = filterNotes(notes, { isUnlocked: true, tab: "location", locFilter: "萬宜水庫東壩" });
  const qHit = filterNotes(notes, { isUnlocked: true, tab: "all", query: "除霧帶" });
  assert(allPro.length === 4, `Expected 4 total notes, got ${allPro.length}`);
  assert(locOnly.length === 1 && locOnly[0].title === "東壩銀河", "Location filter failed");
  assert(qHit.length === 1 && qHit[0].locName === "大帽山山頂", "Keyword search failed");

  const distinctLocs = collectDistinctNoteLocations(notes);
  assert(distinctLocs.length === 2, `Expected 2 distinct note locations, got ${distinctLocs.length}`);

  // Clean JSON backup export/import (strictly zero hashes or unlock keys)
  const payload = exportNotesPayload(notes, new Date("2026-12-25T12:00:00Z"));
  const serialized = JSON.stringify(payload);
  assert(!serialized.includes(DEFAULT_UNLOCK_HASH) && !serialized.includes("passHash") && !serialized.includes("unlocked"), "Exported notes backup must never contain hashes or unlock flags");

  const afterDel = deleteNoteById(notes, locOnly[0].id);
  assert(afterDel.length === 3, "deleteNoteById failed");
  const merged = mergeImportedNotes(afterDel, payload);
  assert(merged.notes.length === 4 && merged.added === 1, `Expected merge to restore 1 deleted note, got added=${merged.added}`);
});

// 75. Index HTML Minimalist Lock Guardrails & Notes Dual-View DOM Audit
test("index.html defaults to body.pro-locked, guards all pro controls with data-pro-only & provides Notes dual views", () => {
  const html = readFile(ROOT + "index.html");
  assert(/<body[^>]*class="[^"]*pro-locked[^"]*"/.test(html), "<body> must start with class='pro-locked' for zero-flash lock");
  const requiredProOnlyIds = [
    "btn-search",
    "btn-guides",
    "hud-banners-stack",
    "btn-mode",
    "btn-ar",
    "btn-binoc",
    "btn-night-vision",
    "btn-layers",
    "bottom-dock",
    "detail-vis-banner",
    "detail-stat-limit",
    "vis-section",
    "btn-notes-new-loc",
    "btn-notes-relock",
  ];
  for (const id of requiredProOnlyIds) {
    const m = html.match(new RegExp(`<[^>]+id="${id}"[^>]*>`));
    assert(m && m[0].includes("data-pro-only"), `Element #${id} must carry data-pro-only attribute`);
  }
  assert(html.includes('id="btn-notes"') && html.includes('id="notes-list-view"') && html.includes('id="notes-editor-view"'), "Notes trigger & dual views missing in index.html");
});

// 76. Minimalist Locked Mode Noon 12:00 Pure Starry Sky Smoke Test (Zero Daylight Washout)
test("Minimalist locked mode renders >2,000 crisp stars even at Hong Kong noon 12:00 (no daylight washout)", () => {
  const root = ROOT;
  const catalogs = {
    stars: JSON.parse(readFile(root + "data/stars.json")),
    constellations: JSON.parse(readFile(root + "data/constellations.json")),
    milkyway: JSON.parse(readFile(root + "data/milkyway.json")),
    dsos: JSON.parse(readFile(root + "data/dsos.json")),
  };
  const noop = () => {};
  const grad = { addColorStop: noop };
  const mockCtx = {
    save: noop, restore: noop, scale: noop, beginPath: noop, rect: noop,
    fill: noop, clip: noop, stroke: noop, moveTo: noop, lineTo: noop,
    arc: noop, ellipse: noop, translate: noop, rotate: noop, closePath: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, setLineDash: noop,
    createRadialGradient: () => grad, createLinearGradient: () => grad,
    globalAlpha: 1, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
    textAlign: "left", textBaseline: "middle",
  };
  const mockCanvas = {
    width: 393, height: 852,
    getBoundingClientRect: () => ({ width: 393, height: 852 }),
    getContext: () => mockCtx,
  };
  const renderer = new SkyRenderer(mockCanvas);
  const noonDate = new Date("2026-12-25T04:00:00Z"); // 12:00 HKT bright noon
  const lat = 22.3578, lon = 114.3745;
  const lst = lstDeg(noonDate, lon);
  const sun = computeSun(noonDate, lat, lon);
  const moon = computeMoon(noonDate, lat, lon, sun);
  const planets = computePlanets(noonDate, lat, lon, sun);

  // Pure planisphere skyState used when locked
  const lockedSky = computeSkyState({
    bortle: 4.0,
    sun,
    moon,
    realisticMode: false,
    includeAtmosphere: false,
    includeMoonSun: false,
    includeHazeEffect: false,
    includeCloudEffect: false,
    weatherSnapshot: null,
  });
  renderer.render({
    catalogs, lat, lst, skyState: lockedSky, sun, moon, planets,
    view: { mode: "planisphere", zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0, liveAz: 180, liveAlt: 35, liveRoll: 0, liveFov: 68 },
    options: { nightVision: false, arCameraActive: false, labelLang: "both", showConstellations: true, showLabels: true, showMilkyWay: true, showDsos: false, showGrid: false, showComets: false, showMeteorRadiants: false, showHandRuler: false },
    selectedId: null,
    nowMs: 10000,
  });
  assert(renderer.lastVisibleStarCount > 2000, `Expected >2000 visible stars in locked noon mode, got ${renderer.lastVisibleStarCount}`);
  print(`   Locked noon 12:00 HKT pure planisphere stars: ${renderer.lastVisibleStarCount}`);
});

// 77. Startup & Lock-Reset Static Regression Guard (cameraCtrl, eyepieceMode, guides.activeGuideId)
test("app.js lock-reset startup path uses valid cameraCtrl, eyepieceMode & guides.activeGuideId references", () => {
  const appSrc = readFile(ROOT + "js/app.js");
  assert(!/\barCamera\b/.test(appSrc), "Undefined identifier 'arCamera' must not appear in js/app.js (use cameraCtrl)");
  assert(!/state\.binocular\.eyepiece\b(?!Mode)/.test(appSrc), "Invalid 'state.binocular.eyepiece' (use eyepieceMode)");
  assert(!/\bstate\.starHop\b/.test(appSrc), "Invalid 'state.starHop' (use state.guides.activeGuideId)");
  assert(appSrc.includes("if (state.options.arCameraActive) cameraCtrl.stop();"), "applyProLockState must stop cameraCtrl cleanly");
});

// 78. iOS OrientationController: 39° -> 48° -> 75° pitch sweep with 180° webkitCompassHeading flip must NOT flip azimuth
test("OrientationController holds gyro yaw above safe elevation and ignores iOS 180° webkitCompassHeading flip", () => {
  let latest = null;
  const ctrl = new OrientationController((reading) => {
    latest = reading;
  });
  ctrl.active = true;

  // Step 1: Start in low-elevation safe zone (beta = 110° -> alt = +20°) facing SE 145°
  // Device raw alpha = 15° -> rawAz = 345° (since lookE = -sin(a)*sin(b), lookN = cos(a)*sin(b)), desired yawOffset = 160°
  ctrl._handleEvent({ alpha: 15, beta: 110, gamma: 0, webkitCompassHeading: 145, webkitCompassAccuracy: 12 });
  assert(latest !== null, "Expected initial orientation reading");
  assert(latest.compassCalibrated === true, "Low-elevation reading should calibrate compass");
  assert(latest.usingGyroHold === false, "Low-elevation reading should not be in gyro-hold");
  assertNear(latest.az, 145, 0.5, "Initial calibrated azimuth");
  assertNear(latest.alt, 20, 0.5, "Initial elevation");

  // Step 2: Pitch up through 39° -> 48° -> 75° (beta = 129° -> 138° -> 165°)
  // Simulate iOS CoreLocation CLHeading flipping webkitCompassHeading by 180° (145° -> 325°) once alt >= 40°
  const sweepBetas = [120, 129, 134, 138, 145, 155, 165];
  for (const beta of sweepBetas) {
    const trueAlt = beta - 90;
    const simulatedCompass = trueAlt >= 40 ? 325 : 145;
    for (let i = 0; i < 15; i++) {
      ctrl._handleEvent({
        alpha: 15,
        beta,
        gamma: 0,
        webkitCompassHeading: simulatedCompass,
        webkitCompassAccuracy: 15,
      });
    }
    assertNear(Math.abs(shortestAngleDiffDeg(latest.az, 145)), 0, 1.0, `Azimuth at alt=${trueAlt}° must remain 145° (got ${latest.az.toFixed(1)}°)`);
  }
  assert(latest.usingGyroHold === true, "High elevation (>30°) should report usingGyroHold=true");
  assertNear(latest.alt, 75, 2.0, "High elevation should reach ~75°");
});

// 79. High-elevation startup waits for safe zone to calibrate, then snaps cleanly to magnetic north
test("OrientationController started at high elevation defers compass lock until lowered into safe zone", () => {
  let latest = null;
  const ctrl = new OrientationController((reading) => {
    latest = reading;
  });
  ctrl.active = true;

  // Enter Live/AR mode while already tilted at alt = 48° (beta = 138°) where iOS compass is flipped to 325°
  ctrl._handleEvent({ alpha: 0, beta: 138, gamma: 0, webkitCompassHeading: 325, webkitCompassAccuracy: 15 });
  assert(latest.compassCalibrated === false, "High-elevation startup must NOT lock onto flipped compass");
  assert(ctrl.yawOffsetDeg === null, "yawOffsetDeg must remain null until safe elevation reached");

  // Lower phone into safe zone (alt = 20°, beta = 110°) with true SE 145° heading
  ctrl._handleEvent({ alpha: 0, beta: 110, gamma: 0, webkitCompassHeading: 145, webkitCompassAccuracy: 12 });
  assert(latest.compassCalibrated === true, "Lowering into safe zone must complete calibration");
  assertNear(latest.az, 145, 0.5, "Azimuth must immediately snap to calibrated magnetic north (145°)");
});

// 80. Magnetic jump rejection, poor accuracy filtering & manual recalibrateHeading()
test("OrientationController filters bad accuracy & >60° jumps, absorbs small drift, and supports recalibrateHeading()", () => {
  let latest = null;
  const ctrl = new OrientationController((reading) => {
    latest = reading;
  });
  ctrl.active = true;

  // Initial lock at alt = 10° (beta = 100°), heading = 145°
  ctrl._handleEvent({ alpha: 0, beta: 100, gamma: 0, webkitCompassHeading: 145, webkitCompassAccuracy: 10 });
  const lockedOffset = ctrl.yawOffsetDeg;
  assertNear(latest.az, 145, 0.5, "Initial lock 145°");

  // Inject invalid negative accuracy, poor accuracy (>50°), and sudden 180° / 90° magnetic spikes
  for (let i = 0; i < 20; i++) {
    ctrl._handleEvent({ alpha: 0, beta: 100, gamma: 0, webkitCompassHeading: 325, webkitCompassAccuracy: -1 });
    ctrl._handleEvent({ alpha: 0, beta: 100, gamma: 0, webkitCompassHeading: 250, webkitCompassAccuracy: COMPASS_MAX_ACCURACY_DEG + 25 });
    ctrl._handleEvent({ alpha: 0, beta: 100, gamma: 0, webkitCompassHeading: 325, webkitCompassAccuracy: 15 });
    ctrl._handleEvent({ alpha: 0, beta: 100, gamma: 0, webkitCompassHeading: 145 + COMPASS_MAX_JUMP_DEG + 15, webkitCompassAccuracy: 15 });
  }
  assertNear(Math.abs(shortestAngleDiffDeg(ctrl.yawOffsetDeg, lockedOffset)), 0, 0.01, "Anomalous spikes and bad accuracy must not alter yawOffsetDeg");

  // Inject small natural drift (+6°) with good accuracy -> should gently converge
  for (let i = 0; i < 40; i++) {
    ctrl._handleEvent({ alpha: 0, beta: 100, gamma: 0, webkitCompassHeading: 151, webkitCompassAccuracy: 12 });
  }
  assert(Math.abs(shortestAngleDiffDeg(latest.az, 151)) < 1.5, `Small gyro drift should converge toward 151° (got ${latest.az.toFixed(1)}°)`);

  // Manual recalibration via 歸北 allows re-locking even if new heading differs by >60°
  ctrl.recalibrateHeading();
  assert(ctrl.compassCalibrated === false && ctrl.yawOffsetDeg === null, "recalibrateHeading() must clear calibration state");
  ctrl._handleEvent({ alpha: 0, beta: 100, gamma: 0, webkitCompassHeading: 30, webkitCompassAccuracy: 12 });
  assert(latest.compassCalibrated === true, "Recalibration should lock immediately in safe zone");
  assertNear(latest.az, 30, 0.5, "Recalibrated azimuth should snap to 30°");
});

// 81. Android absolute orientation compatibility, inverted-phone guard & sw.js cache bump
test("OrientationController supports Android absolute mode, blocks upside-down calibration & sw.js bumped to v25", () => {
  let latest = null;
  const ctrl = new OrientationController((reading) => {
    latest = reading;
  });
  ctrl.active = true;

  // Upside-down phone (beta = -100° -> alt = +10° but up[2] = sin(-100°) < 0) must NOT calibrate iOS compass
  const vecs = deviceToWorldVectors(0, -100, 0, 0);
  assert(vecs.up[2] < 0, "Upside-down phone should have negative up[2]");
  ctrl._handleEvent({ alpha: 0, beta: -100, gamma: 0, webkitCompassHeading: 200, webkitCompassAccuracy: 10 });
  assert(ctrl.compassCalibrated === false, "Upside-down posture must not calibrate compass");

  // Android deviceorientationabsolute (no webkitCompassHeading, absolute=true)
  ctrl._handleEvent({ alpha: 0, beta: 120, gamma: 0, absolute: true });
  assert(latest.compassCalibrated === true, "Android absolute event should mark compassCalibrated=true");
  assertNear(ctrl.yawOffsetDeg, 0, 1e-6, "Android absolute event should keep yawOffsetDeg=0");

  // Verify safe zone constants & sw.js cache bump (>= v25)
  assert(COMPASS_SAFE_ALT_MIN_DEG === -30 && COMPASS_SAFE_ALT_MAX_DEG === 30, "Safe elevation constants should be -30..+30");
  const swSrc = readFile(ROOT + "sw.js");
  const verM = swSrc.match(/CACHE_NAME\s*=\s*"localskymap-v(\d+)"/);
  assert(verM && Number(verM[1]) >= 25, "sw.js CACHE_NAME must be >= localskymap-v25");
});

// 82. IAU Finder Chart dynamic overlays: Sun/Moon/Planets + 120d zodiac track + meteor radiants + satellites + comets
test("IAUChartRenderer renders all 4 dynamic celestial overlay layers across 3 themes with zero label overlap & full pickables", () => {
  const catalogs = {
    stars: JSON.parse(readFile(ROOT + "data/stars.json")),
    constellations: JSON.parse(readFile(ROOT + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(ROOT + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(ROOT + "data/dsos.json")),
  };
  let drawCalls = 0;
  const mockCtx = {
    save() {}, restore() {}, scale() {}, fillRect() { drawCalls++; }, strokeRect() { drawCalls++; },
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, rect() {},
    clip() {}, fill() { drawCalls++; }, stroke() { drawCalls++; }, setLineDash() {}, translate() {}, rotate() {},
    fillText() { drawCalls++; },
    measureText: (t) => ({ width: String(t).length * 6.5 }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const mockCanvas = {
    width: 390, height: 500,
    getBoundingClientRect: () => ({ width: 390, height: 500 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const chart = new IAUChartRenderer(mockCanvas);
  const target = { kind: "dso", id: "dso-M45", constId: "Tau", nameZh: "七姊妹星團", nameEn: "Pleiades", ra: 56.75, dec: 24.12, mag: 1.6 };
  chart.focusTarget(target, catalogs.constellationBounds);

  // Build realistic dynamic overlays positioned inside Taurus frame
  const dt = new Date("2026-11-12T14:00:00Z");
  const sun = computeSun(dt, 22.36, 114.37);
  const fakeMoon = { ...computeMoon(dt, 22.36, 114.37, sun), ra: 58.2, dec: 23.4, illumination: 0.32, elongation: 68 };
  const fakeSaturn = { id: "Saturn", nameZh: "土星", nameEn: "Saturn", ra: 54.0, dec: 20.5, mag: 0.7, color: "#f6d89c", distAU: 9.1 };
  const fakeJupiter = { id: "Jupiter", nameZh: "木星", nameEn: "Jupiter", ra: 62.5, dec: 22.0, mag: -2.5, color: "#ffd8a8", distAU: 4.3 };
  const zodiacPaths = [
    { ...computePlanetZodiacPath("Jupiter", dt, 10, 60, 10), color: "#ffd8a8", nameZh: "木星" },
  ];
  const nta = getMeteorShowerByCode("NTA");
  const ntaLive = computeMeteorRadiantAtDate(nta, dt, 22.36, 114.37);
  const ntaTrack = computeMeteorRadiantTrack(nta, dt, 22.36, 114.37);
  const fakeSat = {
    sat: { id: "sat-25544", norad: 25544, nameZh: "國際太空站 ISS", nameEn: "ISS (ZARYA)", shortLabel: "ISS", isStarlink: false },
    ra: 55.5, dec: 26.0, az: 75, alt: 48, rangeKm: 520, altitudeKm: 420, sunlit: true,
    arcRaDec: [
      { ra: 50.0, dec: 22.0, sunlit: true, offsetMin: -2 },
      { ra: 55.5, dec: 26.0, sunlit: true, offsetMin: 0 },
      { ra: 61.0, dec: 29.5, sunlit: false, offsetMin: 2 },
      { ra: 66.0, dec: 32.0, sunlit: false, offsetMin: 4 },
    ],
  };
  const fakeComet = {
    id: "comet-1P", cometId: "1P", nameZh: "1P/哈雷彗星", nameEn: "1P/Halley",
    ra: 60.2, dec: 18.2, tailRa: 64.5, tailDec: 21.0, mag: 7.4, rAU: 1.12, deltaAU: 0.85, elongDeg: 112.4,
  };

  for (const theme of ["light", "dark", "night-vision"]) {
    chart.render({
      catalogs,
      target,
      theme,
      dynamicOverlays: {
        solarSystem: { sun: { ...sun, ra: 50.5, dec: 15.0 }, moon: fakeMoon, planets: [fakeSaturn, fakeJupiter], zodiacPaths },
        meteorShowers: [{ ...ntaLive, track: ntaTrack }],
        satellites: [fakeSat],
        comets: [fakeComet],
      },
    });
    assert(chart.lastLabelOverlapCount === 0, `IAU dynamic overlays (${theme}) must have 0 label overlaps (got ${chart.lastLabelOverlapCount})`);
    assert(chart.lastDynamicCounts.solar >= 4, `Expected >=4 solar system bodies rendered (${theme}), got ${chart.lastDynamicCounts.solar}`);
    assert(chart.lastDynamicCounts.meteors >= 1, `Expected >=1 meteor radiant rendered (${theme})`);
    assert(chart.lastDynamicCounts.satellites >= 1, `Expected >=1 satellite rendered (${theme})`);
    assert(chart.lastDynamicCounts.comets >= 1, `Expected >=1 comet rendered (${theme})`);
  }
  const kinds = new Set(chart.pickables.map((p) => p.isMeteorRadiant ? "meteor" : p.kind));
  for (const k of ["planet", "moon", "sun", "meteor", "satellite", "comet"]) {
    assert(kinds.has(k), `IAU pickables must include dynamic kind '${k}'`);
  }
  assert(drawCalls > 150, `Expected substantial canvas draw calls, got ${drawCalls}`);
  print(`   IAU dynamic overlays verified across 3 themes (0 overlaps, pickable kinds: ${Array.from(kinds).join(",")})`);
});

// 83. Topocentric satellite (az, alt) -> altAzToRaDec round-trip for IAU projection
test("Satellite topocentric (az, alt) converts accurately to equatorial (RA, Dec) via altAzToRaDec", () => {
  const dt = new Date("2026-12-27T13:30:00Z");
  const lat = 22.3578;
  const lon = 114.3745;
  const lst = lstDeg(dt, lon);
  const samplePts = [
    { az: 45, alt: 35 },
    { az: 180, alt: 62 },
    { az: 310, alt: 18 },
  ];
  for (const pt of samplePts) {
    const eq = altAzToRaDec(pt.az, pt.alt, lat, lst);
    const back = raDecToAltAz(eq.ra, eq.dec, lat, lst, false);
    assertNear(back.alt, pt.alt, 0.05, `Round-trip alt mismatch for (${pt.az},${pt.alt})`);
    const dAz = Math.abs(((back.az - pt.az + 540) % 360) - 180);
    assert(dAz < 0.08, `Round-trip az mismatch ${dAz.toFixed(3)}°`);
  }
});

// 84. Full-Year Calendar high-precision All-5-Planet Moon Conjunctions (2026 & 2027)
test("Full-Year Calendar detects all 5 naked-eye planets Moon conjunctions precisely without daily-sampling misses", () => {
  for (const yr of [2026, 2027]) {
    const evs = computeAnnualAstroCalendar(yr, 22.3578, 114.3745);
    const pConjs = evs.filter((e) => e.cat === "mconj_planet");
    assert(pConjs.length >= 30, `${yr} should detect >=30 observable planet-Moon conjunctions across 5 planets (got ${pConjs.length})`);
    const coveredPlanets = new Set(pConjs.map((e) => e.planetId));
    for (const pid of ["Mercury", "Venus", "Mars", "Jupiter", "Saturn"]) {
      assert(coveredPlanets.has(pid), `${yr} planet-Moon conjunctions must include ${pid}`);
    }
    for (const ev of pConjs) {
      assert(ev.date.getFullYear() === yr, `Event year mismatch: ${ev.id}`);
      assert(ev.minSepDeg <= 7.81, `Planet-Moon sep > 7.8°: ${ev.titleZh}`);
      assert(ev.sunSepDeg >= 14.0, `Planet-Moon too close to Sun: ${ev.titleZh} (${ev.sunSepDeg}°)`);
      assert(ev.focusTarget && ev.focusTarget.kind === "planet", `Missing planet focusTarget on ${ev.id}`);
    }
    print(`   ${yr} All-5-Planet Moon Conjunctions: ${pConjs.length} events (planets: ${Array.from(coveredPlanets).join(",")})`);
  }
});

// 85. Full-Year Calendar Famous Star Clusters (M45 Pleiades, M44 Beehive, Mel25 Hyades) & 4 Ecliptic 1st-Mag Stars Moon Conjunctions + Anti-Flood
test("Full-Year Calendar detects Pleiades, Beehive, Hyades & 4 ecliptic 1st-mag stars Moon conjunctions with anti-flood 'all' filtering", () => {
  assert(MOON_CONJUNCTION_TARGETS.length === 7, "Expected 7 curated star/cluster Moon conjunction targets");
  for (const yr of [2026, 2027]) {
    const evs = computeAnnualAstroCalendar(yr, 22.3578, 114.3745);
    const sConjs = evs.filter((e) => e.cat === "mconj_star");
    assert(sConjs.length >= 25, `${yr} should detect >=25 star/cluster Moon conjunctions (got ${sConjs.length})`);
    const byTarget = new Set(sConjs.map((e) => e.targetId));
    // M45 Pleiades, M44 Beehive, Regulus, Spica, Antares must occur multiple times each year
    for (const reqId of ["dso-M45", "dso-M44", "star-49669", "star-65474", "star-80763"]) {
      assert(byTarget.has(reqId), `${yr} star/cluster conjunctions must include ${reqId}`);
    }
    const m45Count = sConjs.filter((e) => e.targetId === "dso-M45").length;
    assert(m45Count >= 8, `${yr} M45 Pleiades Moon conjunctions should be >=8/year (got ${m45Count})`);

    // Anti-flood verification: "all" filter keeps only featured close conjunctions (<=2.5°)
    const allView = evs.filter((e) => (e.cat !== "mconj_planet" && e.cat !== "mconj_star") || e.featuredInAll);
    assert(allView.length < evs.length, "Anti-flood 'all' filter must be smaller than raw full conjunction list");
    for (const ev of allView) {
      if (ev.cat === "mconj_planet" || ev.cat === "mconj_star") {
        assert(ev.minSepDeg <= 2.51, `Non-featured conjunction leaked into 'all' view: ${ev.titleZh}`);
      }
    }
    print(`   ${yr} Star/Cluster Moon Conjunctions: ${sConjs.length} (M45 Pleiades: ${m45Count}) | 'all' curated total: ${allView.length}/${evs.length}`);
  }
});

// 86. v26 DOM ID, Fullscreen Chrome-Hide & SW Cache v26 Regression Guard
test("v26 IAU dynamic controls, fullscreen chrome hide, calendar filters & sw.js v26 cache bump are intact", () => {
  const html = readFile(ROOT + "index.html");
  const css = readFile(ROOT + "css/style.css");
  const app = readFile(ROOT + "js/app.js");
  const sw = readFile(ROOT + "sw.js");

  for (const id of [
    "iau-dyn-bar",
    "btn-iau-dyn-master",
    "btn-iau-dyn-solar",
    "btn-iau-dyn-track",
    "btn-iau-dyn-meteor",
    "btn-iau-dyn-sat",
    "btn-iau-dyn-comet",
  ]) {
    assert(html.includes(`id="${id}"`), `index.html missing id="${id}"`);
    assert(app.includes(`"${id}"`), `js/app.js missing reference to "${id}"`);
  }
  assert(html.includes('value="mconj_planet"') && html.includes('value="mconj_star"'), "index.html missing new calendar conjunction filter options");
  assert(css.includes("#iau-modal.iau-fullscreen.iau-chrome-hidden .iau-dyn-bar"), "style.css must hide .iau-dyn-bar in fullscreen chrome-hidden mode");
  const ver26 = sw.match(/CACHE_NAME\s*=\s*"localskymap-v(\d+)"/);
  assert(ver26 && Number(ver26[1]) >= 26, "sw.js CACHE_NAME must be >= localskymap-v26");
});

// 87. Parallactic Angle q(ra, dec, lat, lst) physics verification (Meeus Ch. 14)
test("parallacticAngleDeg matches Meeus Ch. 14 signs for Eastern rise, Western set, N/S transits & lower culmination", () => {
  const latN = 22.3578;
  // Rising in East (H = -90° -> lst=0, ra=90) on celestial equator: Celestial North tilts up-left (negative)
  const qEast = parallacticAngleDeg(90, 0, latN, 0);
  assert(qEast < -60 && qEast > -75, `Eastern rise q should be ~-67.6° (got ${qEast.toFixed(2)}°)`);
  // Setting in West (H = +90° -> lst=180, ra=90): Celestial North tilts up-right (positive, symmetric!)
  const qWest = parallacticAngleDeg(90, 0, latN, 180);
  assertNear(qWest, -qEast, 0.05, `Western set q should be symmetric +67.6° (got ${qWest.toFixed(2)}°)`);
  // Southern transit on equator in Northern Hemisphere (H = 0): Celestial North is straight UP (0°)
  assertNear(parallacticAngleDeg(90, 0, latN, 90), 0, 0.01, "Southern transit in NH should be 0°");
  // Upper culmination NORTH of zenith in NH (dec = +45° > lat +22.36°, H = 0): Celestial North is DOWN (180°)
  assertNear(Math.abs(parallacticAngleDeg(90, 45, latN, 90)), 180, 0.01, "North-of-zenith culmination should be 180°");
  // Lower culmination below North Pole (dec = +75°, H = 180°): Celestial North is UP (0°)
  assertNear(parallacticAngleDeg(90, 75, latN, 270), 0, 0.01, "Lower culmination below pole should be 0°");
  // Southern Hemisphere transit on equator (Sydney lat -33.86°, H = 0): Celestial North is DOWN (180°)
  assertNear(Math.abs(parallacticAngleDeg(90, 0, -33.86, 90)), 180, 0.01, "Equatorial transit in SH should be 180°");
  print(`   Parallactic angle verified -> HK East rise: ${qEast.toFixed(1)}°, West set: +${qWest.toFixed(1)}°, SH transit: 180°`);
});

// 88. IAUChartRenderer rotated projection <-> inverse screenToRaDec round-trip & 0-overlap compass rose
test("IAUChartRenderer supports arbitrary rotation (0°, 37°, -65°, 180°) with <0.08° round-trip, full corner coverage & 0 overlaps", () => {
  const catalogs = {
    stars: JSON.parse(readFile(ROOT + "data/stars.json")),
    constellations: JSON.parse(readFile(ROOT + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(ROOT + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(ROOT + "data/dsos.json")),
  };
  let drawCalls = 0;
  const mockCtx = {
    save() {}, restore() {}, scale() {}, fillRect() { drawCalls++; }, strokeRect() { drawCalls++; },
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, rect() {}, roundRect() {},
    clip() {}, fill() { drawCalls++; }, stroke() { drawCalls++; }, setLineDash() {}, translate() {}, rotate() {},
    fillText() { drawCalls++; },
    measureText: (t) => ({ width: String(t).length * 6.5 }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const mockCanvas = {
    width: 390, height: 500,
    getBoundingClientRect: () => ({ width: 390, height: 500 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const chart = new IAUChartRenderer(mockCanvas);
  const target = { kind: "star", nameZh: "參宿四", nameEn: "Betelgeuse", ra: 88.79, dec: 7.41, mag: 0.45 };
  chart.focusTarget(target, catalogs.constellationBounds);

  const testPts = [
    { ra: 88.79, dec: 7.41 },  // Betelgeuse
    { ra: 78.63, dec: -8.20 }, // Rigel
    { ra: 84.05, dec: -1.20 }, // Alnilam
  ];

  for (const ang of [0, 37, -65, 180]) {
    chart.setRotation(ang);
    chart.render({ catalogs, target, theme: ang === -65 ? "dark" : "light" });
    assert(chart.lastLabelOverlapCount === 0, `Rotated IAU chart (${ang}°) must have 0 overlaps (got ${chart.lastLabelOverlapCount})`);
    assert(chart.lastVisibleStarCount > 120, `Rotated IAU chart (${ang}°) should preserve full star density (got ${chart.lastVisibleStarCount})`);

    for (const pt of testPts) {
      const sp = chart.projectEquatorial(pt.ra, pt.dec);
      assert(sp !== null, `Failed to project point at rot=${ang}°`);
      const inv = chart.screenToRaDec(sp.x, sp.y);
      assert(inv !== null, `Failed to invert point at rot=${ang}°`);
      const dRa = Math.abs(((inv.ra - pt.ra + 540) % 360) - 180);
      const dDec = Math.abs(inv.dec - pt.dec);
      assert(dRa < 0.08 && dDec < 0.08, `Rotation ${ang}° round-trip error too large: dRa=${dRa.toFixed(4)}°, dDec=${dDec.toFixed(4)}°`);
    }
  }
  print(`   IAU rotation verified across 0°/37°/-65°/180° (round-trip <0.08°, 0 overlaps, ${drawCalls} draw calls)`);
});

// 89. Rotated IAU chart hit-testing for pickObject & star-hop pickHopHandle
test("IAUChartRenderer pickObject and pickHopHandle remain accurate under 48° chart rotation", () => {
  const catalogs = {
    stars: JSON.parse(readFile(ROOT + "data/stars.json")),
    constellations: JSON.parse(readFile(ROOT + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(ROOT + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(ROOT + "data/dsos.json")),
  };
  const mockCtx = {
    save() {}, restore() {}, scale() {}, fillRect() {}, strokeRect() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, rect() {}, roundRect() {},
    clip() {}, fill() {}, stroke() {}, setLineDash() {}, translate() {}, rotate() {},
    fillText() {},
    measureText: (t) => ({ width: String(t).length * 6.5 }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const mockCanvas = {
    width: 390, height: 500,
    getBoundingClientRect: () => ({ width: 390, height: 500 }),
    getContext: () => mockCtx,
  };
  const chart = new IAUChartRenderer(mockCanvas);
  const target = { kind: "star", nameZh: "心宿二", nameEn: "Antares", ra: 247.35, dec: -26.43, mag: 1.06 };
  chart.focusTarget(target, catalogs.constellationBounds);
  chart.setRotation(48);
  chart.render({
    catalogs,
    target,
    hopPlanMode: true,
    hopRoute: { waypoints: [{ ra: 247.35, dec: -26.43 }, { ra: 245.90, dec: -26.53 }], tfovDeg: 6.5 },
  });
  const antPt = chart.projectEquatorial(247.35, -26.43);
  const picked = chart.pickObject(antPt.x, antPt.y, 18);
  assert(picked && picked.id === "star-80763", `Expected to pick Antares (star-80763) under 48° rotation, got ${picked ? picked.id : "null"}`);
  const hopIdx = chart.pickHopHandle(antPt.x, antPt.y, 20);
  assert(hopIdx === 0, `Expected pickHopHandle to hit waypoint 0 under 48° rotation, got ${hopIdx}`);
});

// 90. Satellite IAU Finder Chart access enabled across Detail Sheet, Locked Bar & Search Cards + smart next-pass jump
test("Artificial satellites expose IAU Finder Chart across all 3 UI entry points, compute live RA/Dec & smart-jump below horizon", () => {
  const app = readFile(ROOT + "js/app.js");
  assert(!app.includes('$("btn-detail-iau").classList.toggle("hidden", obj.kind === "satellite")'), "Detail sheet must NOT hide IAU button for satellites");
  assert(!app.includes('$("btn-locked-iau").classList.toggle("hidden", resolved.kind === "satellite")'), "Locked target bar must NOT hide IAU button for satellites");
  assert(!app.includes('const iauBtnHtml = item.kind === "satellite" ? ""'), "Search result cards must NOT omit IAU button for satellites");
  assert(app.includes("findNextSatellitePass(resolved.sat"), "openIAUChart must find next visible pass for below-horizon satellites");
  assert(app.includes("forceSat: focusSat"), "buildIAUDynamicOverlays must force-include focused satellite with pass arc");
  assert(app.includes("const eq = altAzToRaDec(pos.az, pos.alt, state.location.lat, lst);"), "resolveTargetLive must attach live topocentric RA/Dec to satellites");
});

// 91. v27 Rotation DOM controls & sw.js v27 cache bump
test("v27 IAU rotation toolbar controls & sw.js localskymap-v27 cache bump are intact", () => {
  const html = readFile(ROOT + "index.html");
  const app = readFile(ROOT + "js/app.js");
  const sw = readFile(ROOT + "sw.js");
  for (const id of ["btn-iau-align-sky", "btn-iau-rot-180", "btn-iau-rot-reset"]) {
    assert(html.includes(`id="${id}"`), `index.html missing id="${id}"`);
    assert(app.includes(`"${id}"`), `js/app.js missing reference to "${id}"`);
  }
  const ver27 = sw.match(/CACHE_NAME\s*=\s*"localskymap-v(\d+)"/);
  assert(ver27 && Number(ver27[1]) >= 27, "sw.js CACHE_NAME must be >= localskymap-v27");
});

// 92. Main SkyRenderer unified 2D anti-overlap engine & DSO duplicate prefix fix (2026-12-28 00:27 HKT Mars-Jupiter-Moon scene)
test("SkyRenderer unified 2D label engine guarantees 0 overlaps during Mars-Jupiter-Moon conjunction & fixes NGC2264 duplicate prefix", () => {
  const catalogs = {
    stars: JSON.parse(readFile(ROOT + "data/stars.json")),
    constellations: JSON.parse(readFile(ROOT + "data/constellations.json")),
    milkyway: JSON.parse(readFile(ROOT + "data/milkyway.json")),
    dsos: JSON.parse(readFile(ROOT + "data/dsos.json")),
  };
  const drawnTexts = [];
  const mockCtx = {
    save() {}, restore() {}, scale() {}, fillRect() {}, strokeRect() {}, clearRect() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, rect() {},
    clip() {}, fill() {}, stroke() {}, setLineDash() {}, translate() {}, rotate() {},
    strokeText() {},
    fillText(t) { drawnTexts.push(String(t)); },
    measureText: (t) => ({ width: String(t).length * 6.5 }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const mockCanvas = {
    width: 390, height: 844,
    getBoundingClientRect: () => ({ width: 390, height: 844 }),
    getContext: () => mockCtx,
  };
  globalThis.window = globalThis.window || { devicePixelRatio: 1 };

  const renderer = new SkyRenderer(mockCanvas);
  const dt = new Date("2026-12-27T16:27:00Z"); // 2026-12-28 00:27 HKT (exact user screenshot moment!)
  const lat = 22.31, lon = 114.26;
  const lst = lstDeg(dt, lon);
  const sun = computeSun(dt, lat, lon);
  const moon = computeMoon(dt, lat, lon, sun);
  const planets = computePlanets(dt, lat, lon, sun);
  const skyState = computeSkyState({ bortle: 7, sun, moon, realisticMode: true, includeAtmosphere: true, includeMoonSun: true });

  // Inject an NGC2264 entry whose nameZh already begins with "NGC2264" to verify zero duplication
  const dsosWithDup = [
    ...catalogs.dsos,
    { id: "NGC2264", nameZh: "NGC2264 疏散星團", nameEn: "NGC2264 Christmas Tree Cluster", type: "OC", ra: 100.25, dec: 9.9, mag: 4.1, maxBortle: 8 },
  ];
  renderer.render({
    catalogs: { ...catalogs, dsos: dsosWithDup },
    lat,
    lst,
    skyState,
    sun,
    moon,
    planets,
    view: { mode: "planisphere", zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0 },
    options: { showConstellations: true, showLabels: true, showMilkyWay: true, showDsos: true, showGrid: false, labelLang: "both", proUnlocked: true },
  });

  assert(renderer.lastLabelOverlapCount === 0, `SkyRenderer must have 0 label overlaps (got ${renderer.lastLabelOverlapCount})`);
  const dupHits = drawnTexts.filter((t) => /NGC\s*2264.*NGC\s*2264/i.test(t));
  assert(dupHits.length === 0, `Duplicate DSO ID prefix found: ${dupHits.join(", ")}`);
  assert(drawnTexts.some((t) => t.includes("月球")), "Moon label must be drawn with highest priority");
  assert(drawnTexts.some((t) => t.includes("木星") || t.includes("火星")), "Conjunction planets must be labeled cleanly without overlap");
  print(`   Main 2D Planisphere (2026-12-28 00:27 HKT): ${drawnTexts.length} labels drawn, 0 overlaps, 0 duplicate NGC prefixes`);
});

// 93. 2D Planisphere Safe-Zone Centering on iPhone 390x844 (North clears top HUD, West clears right button rail)
test("SkyRenderer 2D planisphere centers cleanly in unlocked iPhone 390x844 safe zone without clipping top HUD or right rail", () => {
  const mockCtx = {
    save() {}, restore() {}, scale() {}, fillRect() {}, beginPath() {}, closePath() {},
    arc() {}, clip() {}, fill() {}, stroke() {}, moveTo() {}, lineTo() {}, fillText() {},
    measureText: (t) => ({ width: String(t).length * 6.5 }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const mockCanvas = {
    width: 390, height: 844,
    getBoundingClientRect: () => ({ width: 390, height: 844 }),
    getContext: () => mockCtx,
  };
  const renderer = new SkyRenderer(mockCanvas);
  renderer.width = 390;
  renderer.height = 844;
  const proj = renderer._createProjector({ mode: "planisphere", zoom: 1.0, panX: 0, panY: 0, rotationDeg: 0 }, false, { proUnlocked: true });
  const northLabelY = proj.cy - proj.radius - 16;
  const southLabelY = proj.cy + proj.radius + 16;
  const westLabelRight = proj.cx + proj.radius + 16 + 10;
  assert(northLabelY >= 180, `North label y=${northLabelY.toFixed(1)} must sit cleanly below 3-row top HUD (>=180)`);
  assert(southLabelY <= 736, `South label y=${southLabelY.toFixed(1)} must sit cleanly above bottom dock (<=736)`);
  assert(westLabelRight <= 336, `West label right edge x=${westLabelRight.toFixed(1)} must clear right button rail (<=336)`);
  print(`   iPhone 390x844 safe disc: cx=${proj.cx.toFixed(0)}, cy=${proj.cy.toFixed(0)}, R=${proj.radius.toFixed(0)} | N y=${northLabelY.toFixed(0)}, W right=${westLabelRight.toFixed(0)}`);
});

// 94. Independent Trajectory ON/OFF Toggle in IAU Chart & Main SkyRenderer
test("IAUChartRenderer showTracks=false and SkyRenderer showDynTracks=false hide trajectory arcs while preserving body markers & pickables", () => {
  const catalogs = {
    stars: JSON.parse(readFile(ROOT + "data/stars.json")),
    constellations: JSON.parse(readFile(ROOT + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(ROOT + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(ROOT + "data/dsos.json")),
  };
  const mockCtx = {
    save() {}, restore() {}, scale() {}, fillRect() {}, strokeRect() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, rect() {}, roundRect() {},
    clip() {}, fill() {}, stroke() {}, setLineDash() {}, translate() {}, rotate() {}, fillText() {},
    measureText: (t) => ({ width: String(t).length * 6.5 }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const mockCanvas = {
    width: 390, height: 500,
    getBoundingClientRect: () => ({ width: 390, height: 500 }),
    getContext: () => mockCtx,
  };
  const chart = new IAUChartRenderer(mockCanvas);
  const target = { kind: "comet", id: "comet-161P", nameZh: "161P", nameEn: "161P", ra: 287.5, dec: 25.0, mag: 11.5 };
  chart.focusTarget(target, catalogs.constellationBounds);
  const dynOverlays = {
    solarSystem: { sun: null, moon: null, planets: [], zodiacPaths: [{ color: "#ffd8a8", points: [{ ra: 280, dec: 20 }, { ra: 295, dec: 28 }] }] },
    meteorShowers: [],
    satellites: [{
      sat: { id: "sat-99", norad: 99, nameZh: "TESTSAT", nameEn: "TESTSAT", isStarlink: false },
      ra: 285, dec: 30, az: 90, alt: 40, sunlit: true,
      arcRaDec: [{ ra: 280, dec: 25, sunlit: true, offsetMin: -2 }, { ra: 290, dec: 35, sunlit: true, offsetMin: 2 }],
    }],
    comets: [{ id: "comet-161P", cometId: "161P", nameZh: "161P", nameEn: "161P", ra: 287.5, dec: 25.0, tailRa: 289, tailDec: 26, mag: 11.5 }],
    cometPath: { cometId: "161P", points: [{ ra: 286, dec: 20 }, { ra: 288, dec: 30 }] },
  };
  chart.render({ catalogs, target, dynamicOverlays: dynOverlays, showTracks: true });
  assert(chart.lastDynamicTrackCount >= 3, `Expected >=3 tracks drawn when showTracks=true (got ${chart.lastDynamicTrackCount})`);
  chart.render({ catalogs, target, dynamicOverlays: dynOverlays, showTracks: false });
  assert(chart.lastDynamicTrackCount === 0, `Expected 0 tracks drawn when showTracks=false (got ${chart.lastDynamicTrackCount})`);
  assert(chart.lastDynamicCounts.satellites === 1 && chart.lastDynamicCounts.comets === 1, "Bodies must remain rendered when showTracks=false");
  assert(chart.pickables.some((p) => p.id === "sat-99") && chart.pickables.some((p) => p.id === "comet-161P"), "Bodies must remain pickable when showTracks=false");
});

// 95. Stale previously-viewed satellite isolation & auto-jump restore regression guard
test("openIAUChart isolates satellites for non-satellite targets, ignores stale main-map satellites & restores auto-jumped clock", () => {
  const app = readFile(ROOT + "js/app.js");
  assert(app.includes('state.iau.dynSatellites = Boolean(resolved.kind === "satellite");'), "openIAUChart must NOT leak main-sky satellites onto non-satellite IAU charts");
  assert(app.includes("ignoreMainTargets: true"), "buildIAUDynamicOverlays must pass ignoreMainTargets: true so stale main-map satellites never linger");
  assert(app.includes("function restoreSatAutoJumpIfNeeded()"), "app.js must provide restoreSatAutoJumpIfNeeded() to restore clock on close/switch");
  assert(app.includes('if (!target || target.kind !== "satellite") {\n    restoreSatAutoJumpIfNeeded();'), "openIAUChart must restore clock when switching from satellite to non-satellite");
});

// 96. IAU dimmed-target label anti-overlap, top HUD single-line CSS, fullscreen theme bg & sw.js v28
test("IAU dimmed target label uses anti-overlap, HUD buttons are single-line nowrap & sw.js bumped to v28", () => {
  const iauSrc = readFile(ROOT + "js/iau-chart.js");
  const css = readFile(ROOT + "css/style.css");
  const html = readFile(ROOT + "index.html");
  const sw = readFile(ROOT + "sw.js");
  assert(iauSrc.includes('placeDynLabel(tp.x, tp.y, `暗於 ≤${maxStarMag.toFixed(1)} 等`'), "Dimmed target hint must use placeDynLabel anti-overlap");
  assert(css.includes(".hud-search-btn") && css.includes("white-space: nowrap;"), "Top HUD search/guides buttons must prevent vertical wrapping");
  assert(css.includes('#iau-modal.iau-fullscreen.iau-chrome-hidden[data-iau-theme="light"]'), "Fullscreen IAU modal must match paper background theme only when chrome is hidden");
  assert(html.includes('id="opt-dyn-tracks"'), "Layers panel must include #opt-dyn-tracks switch");
  const ver28 = sw.match(/CACHE_NAME\s*=\s*"localskymap-v(\d+)"/);
  assert(ver28 && Number(ver28[1]) >= 28, "sw.js CACHE_NAME must be >= localskymap-v28");
});

// 97. IAU Finder Chart independent Ecliptic curve toggle (default OFF, optional ON)
test("IAUChartRenderer showEcliptic defaults OFF and cleanly toggles ecliptic curve ON/OFF with 0 overlaps", () => {
  const catalogs = {
    stars: JSON.parse(readFile(ROOT + "data/stars.json")),
    constellations: JSON.parse(readFile(ROOT + "data/constellations.json")),
    constellationBounds: JSON.parse(readFile(ROOT + "data/constellation_bounds.json")),
    dsos: JSON.parse(readFile(ROOT + "data/dsos.json")),
  };
  let strokeCalls = 0;
  const mockCtx = {
    save() {}, restore() {}, scale() {}, fillRect() {}, strokeRect() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, ellipse() {}, rect() {}, roundRect() {},
    clip() {}, fill() {}, stroke() { strokeCalls++; }, setLineDash() {}, translate() {}, rotate() {}, fillText() {},
    measureText: (t) => ({ width: String(t).length * 6.5 }),
    createLinearGradient: () => ({ addColorStop() {} }),
  };
  const mockCanvas = {
    width: 390, height: 500,
    getBoundingClientRect: () => ({ width: 390, height: 500 }),
    getContext: () => mockCtx,
  };
  const chart = new IAUChartRenderer(mockCanvas);
  const target = { kind: "star", nameZh: "軒轅十四", nameEn: "Regulus", ra: 152.09, dec: 11.97, mag: 1.36 };
  chart.focusTarget(target, catalogs.constellationBounds);

  strokeCalls = 0;
  chart.render({ catalogs, target, showEcliptic: false });
  const strokesOff = strokeCalls;
  assert(chart.lastEclipticDrawn === false, "Ecliptic curve must NOT be drawn when showEcliptic=false");
  assert(chart.lastLabelOverlapCount === 0, "Expected 0 overlaps with showEcliptic=false");

  strokeCalls = 0;
  chart.render({ catalogs, target, showEcliptic: true });
  const strokesOn = strokeCalls;
  assert(chart.lastEclipticDrawn === true, "Ecliptic curve MUST be drawn when showEcliptic=true");
  assert(strokesOn === strokesOff + 1, `Expected exactly +1 ecliptic stroke call (off=${strokesOff}, on=${strokesOn})`);
  assert(chart.lastLabelOverlapCount === 0, "Expected 0 overlaps with showEcliptic=true");
});

// 98. v29 Fullscreen double-tap chrome readability guard, Ecliptic DOM/persistence & sw.js v29 bump
test("v29 scopes fullscreen white bg strictly to .iau-chrome-hidden, adds #btn-iau-ecliptic & bumps sw.js to v29", () => {
  const css = readFile(ROOT + "css/style.css");
  const html = readFile(ROOT + "index.html");
  const app = readFile(ROOT + "js/app.js");
  const sw = readFile(ROOT + "sw.js");
  assert(!css.includes('#iau-modal.iau-fullscreen[data-iau-theme="light"]'), "Fullscreen light bg must NOT apply when toolbar chrome is visible (prevents white-on-white buttons)");
  assert(css.includes('#iau-modal.iau-fullscreen.iau-chrome-hidden[data-iau-theme="light"]'), "Fullscreen light bg must strictly require .iau-chrome-hidden");
  assert(html.includes('id="btn-iau-ecliptic"') && app.includes('"btn-iau-ecliptic"'), "#btn-iau-ecliptic must exist in HTML and app.js");
  assert(app.includes("localskymap_iau_ecliptic"), "Ecliptic preference must persist in localStorage");
  assert(sw.includes('CACHE_NAME = "localskymap-v29"'), "sw.js CACHE_NAME must be bumped to localskymap-v29");
});

print(`\nSUMMARY: ${passed}/${passed + failed} PASSED (${failed} FAILED)`);
if (failed > 0) {
  throw new Error(`${failed} test(s) failed`);
}
