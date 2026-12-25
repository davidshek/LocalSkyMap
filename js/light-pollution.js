/**
 * js/light-pollution.js — Offline Light Pollution & Bortle Scale Estimator.
 *
 * Layer 1: High-resolution calibrated Hong Kong & GBA anchor grid (IDW interpolation).
 * Layer 2: Global offline urban sky-glow model using Walker's Law (I ~ P * d^-2.5) across major cities.
 * Layer 3: Curated Hong Kong & International stargazing presets.
 */

import { clamp, DEG2RAD } from "./astro.js";

/** Haversine surface distance in kilometers */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * DEG2RAD;
  const dLon = (lon2 - lon1) * DEG2RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG2RAD) * Math.cos(lat2 * DEG2RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Layer 1: Calibrated Hong Kong & Greater Bay Area light-pollution reference stations.
 * Each entry: [lat, lon, bortle, nameZh]
 */
const HK_ANCHORS = [
  // Core urban Victoria Harbour (Bortle 9)
  [22.2819, 114.1585, 9.0, "中環"],
  [22.2988, 114.1722, 9.0, "尖沙咀"],
  [22.3193, 114.1694, 9.0, "旺角"],
  [22.2797, 114.1846, 9.0, "銅鑼灣"],
  [22.3120, 114.2250, 8.9, "觀塘"],
  [22.3370, 114.1550, 8.8, "長沙灣"],
  // New Towns & Dense Suburbs (Bortle 7.5 - 8.5)
  [22.3814, 114.1883, 8.3, "沙田"],
  [22.3707, 114.1114, 8.5, "荃灣"],
  [22.3908, 113.9725, 8.2, "屯門"],
  [22.4445, 114.0222, 8.1, "元朗"],
  [22.4508, 114.1642, 7.6, "大埔"],
  [22.4947, 114.1381, 7.8, "上水"],
  [22.3145, 114.2650, 8.0, "將軍澳"],
  [22.2485, 114.1540, 8.0, "香港仔"],
  [22.2889, 113.9411, 7.9, "東涌"],
  [22.3080, 113.9185, 8.4, "赤鱲角機場"],
  // Suburban / Country Park Transition (Bortle 5.5 - 7.0)
  [22.3817, 114.2735, 6.8, "西貢市"],
  [22.4120, 114.1230, 6.0, "大帽山"],
  [22.2180, 114.2120, 6.0, "赤柱"],
  [22.2910, 114.2980, 5.8, "清水灣大坳門"],
  [22.2305, 114.2515, 5.6, "石澳"],
  [22.4630, 114.2480, 5.5, "大美督"],
  // Hong Kong Dark-Sky Stargazing Hotspots (Bortle 4.0 - 5.2)
  [22.2395, 113.9785, 5.1, "大嶼山貝澳"],
  [22.2265, 113.9475, 4.9, "大嶼山長沙"],
  [22.2185, 113.9180, 4.7, "大嶼山水口"],
  [22.2535, 113.8625, 5.0, "大澳"],
  [22.2085, 114.2595, 4.5, "鶴咀"],
  [22.3792, 114.3315, 4.4, "西貢天文公園"],
  [22.3578, 114.3745, 4.1, "萬宜水庫東壩"],
  [22.4180, 114.3690, 4.0, "西灣／鹹田灣"],
  [22.4730, 114.3610, 4.2, "塔門"],
  [22.1645, 114.2620, 4.0, "蒲台島"],
  // Nearby GBA major sources (prevents border artifacts)
  [22.5431, 114.0579, 9.0, "深圳福田"],
  [22.5333, 113.9304, 8.8, "深圳南山"],
  [22.1987, 113.5439, 8.8, "澳門"],
  [22.2707, 113.5767, 8.5, "珠海"],
];

/**
 * Layer 2: Global metropolitan light-pollution centers.
 * Format: [lat, lon, popMillions, name]
 */
const GLOBAL_CITIES = [
  // East Asia
  [22.30, 114.17, 7.5, "Hong Kong"],
  [22.54, 114.06, 17.5, "Shenzhen"],
  [23.13, 113.26, 18.7, "Guangzhou"],
  [25.03, 121.57, 7.0, "Taipei"],
  [24.15, 120.67, 2.8, "Taichung"],
  [22.63, 120.30, 2.7, "Kaohsiung"],
  [31.23, 121.47, 24.9, "Shanghai"],
  [39.90, 116.41, 21.9, "Beijing"],
  [30.57, 104.07, 20.9, "Chengdu"],
  [29.56, 106.55, 16.0, "Chongqing"],
  [30.59, 114.30, 12.3, "Wuhan"],
  [32.06, 118.80, 9.3, "Nanjing"],
  [30.27, 120.15, 11.9, "Hangzhou"],
  [34.34, 108.94, 12.9, "Xi'an"],
  [35.68, 139.69, 37.4, "Tokyo"],
  [34.69, 135.50, 19.2, "Osaka"],
  [35.18, 136.91, 9.5, "Nagoya"],
  [43.06, 141.35, 2.6, "Sapporo"],
  [33.59, 130.40, 2.8, "Fukuoka"],
  [26.21, 127.68, 1.2, "Naha"],
  [37.57, 126.98, 25.6, "Seoul"],
  [35.18, 129.08, 3.4, "Busan"],
  [33.50, 126.53, 0.7, "Jeju"],
  // Southeast & South Asia
  [1.35, 103.82, 5.9, "Singapore"],
  [3.14, 101.69, 8.4, "Kuala Lumpur"],
  [13.76, 100.50, 10.7, "Bangkok"],
  [18.79, 98.99, 1.2, "Chiang Mai"],
  [10.82, 106.63, 9.0, "Ho Chi Minh City"],
  [21.03, 105.85, 8.2, "Hanoi"],
  [14.60, 120.98, 14.4, "Manila"],
  [-6.21, 106.85, 11.0, "Jakarta"],
  [-8.65, 115.22, 1.5, "Denpasar"],
  [28.61, 77.21, 32.0, "Delhi"],
  [19.08, 72.88, 21.0, "Mumbai"],
  [12.97, 77.59, 13.2, "Bengaluru"],
  [22.57, 88.36, 15.1, "Kolkata"],
  [13.08, 80.27, 11.5, "Chennai"],
  [23.81, 90.41, 22.5, "Dhaka"],
  [24.86, 67.01, 16.8, "Karachi"],
  [31.55, 74.35, 13.5, "Lahore"],
  [27.72, 85.32, 1.5, "Kathmandu"],
  // Middle East & Africa
  [25.20, 55.27, 3.6, "Dubai"],
  [24.71, 46.68, 7.6, "Riyadh"],
  [32.09, 34.78, 4.3, "Tel Aviv"],
  [35.69, 51.39, 9.5, "Tehran"],
  [41.01, 28.98, 15.6, "Istanbul"],
  [30.04, 31.24, 21.8, "Cairo"],
  [6.52, 3.38, 15.4, "Lagos"],
  [-26.20, 28.05, 6.1, "Johannesburg"],
  [-33.92, 18.42, 4.8, "Cape Town"],
  [-1.29, 36.82, 5.1, "Nairobi"],
  [33.57, -7.59, 3.8, "Casablanca"],
  // Europe
  [51.51, -0.13, 14.2, "London"],
  [53.48, -2.24, 2.8, "Manchester"],
  [55.95, -3.19, 0.9, "Edinburgh"],
  [48.86, 2.35, 11.1, "Paris"],
  [45.76, 4.84, 1.7, "Lyon"],
  [52.52, 13.41, 4.5, "Berlin"],
  [48.14, 11.58, 2.6, "Munich"],
  [50.11, 8.68, 2.3, "Frankfurt"],
  [53.55, 9.99, 2.5, "Hamburg"],
  [52.37, 4.90, 2.5, "Amsterdam"],
  [50.85, 4.35, 2.1, "Brussels"],
  [47.37, 8.54, 1.4, "Zurich"],
  [48.21, 16.37, 2.0, "Vienna"],
  [50.08, 14.44, 1.4, "Prague"],
  [45.46, 9.19, 3.1, "Milan"],
  [41.90, 12.50, 4.3, "Rome"],
  [40.42, -3.70, 6.7, "Madrid"],
  [41.39, 2.17, 5.6, "Barcelona"],
  [38.72, -9.14, 2.9, "Lisbon"],
  [59.33, 18.07, 1.7, "Stockholm"],
  [59.91, 10.75, 1.1, "Oslo"],
  [55.68, 12.57, 1.4, "Copenhagen"],
  [60.17, 24.94, 1.3, "Helsinki"],
  [64.15, -21.94, 0.24, "Reykjavik"],
  [52.23, 21.01, 1.8, "Warsaw"],
  [37.98, 23.73, 3.2, "Athens"],
  [55.76, 37.62, 12.6, "Moscow"],
  [59.93, 30.34, 5.5, "St Petersburg"],
  // North America
  [40.71, -74.01, 19.6, "New York"],
  [34.05, -118.24, 13.0, "Los Angeles"],
  [41.88, -87.63, 9.5, "Chicago"],
  [29.76, -95.37, 7.2, "Houston"],
  [32.78, -96.80, 7.7, "Dallas"],
  [33.45, -112.07, 4.9, "Phoenix"],
  [37.77, -122.42, 4.7, "San Francisco"],
  [47.61, -122.33, 4.0, "Seattle"],
  [25.76, -80.19, 6.2, "Miami"],
  [33.75, -84.39, 6.1, "Atlanta"],
  [42.36, -71.06, 4.9, "Boston"],
  [38.91, -77.04, 6.3, "Washington DC"],
  [39.74, -104.99, 2.9, "Denver"],
  [36.17, -115.14, 2.3, "Las Vegas"],
  [21.31, -157.86, 1.0, "Honolulu"],
  [43.65, -79.38, 6.3, "Toronto"],
  [49.28, -123.12, 2.6, "Vancouver"],
  [45.50, -73.57, 4.3, "Montreal"],
  [51.05, -114.07, 1.6, "Calgary"],
  [19.43, -99.13, 22.0, "Mexico City"],
  // South America
  [-23.55, -46.63, 22.4, "Sao Paulo"],
  [-22.91, -43.17, 13.6, "Rio de Janeiro"],
  [-34.60, -58.38, 15.4, "Buenos Aires"],
  [-33.45, -70.67, 6.8, "Santiago"],
  [-12.05, -77.04, 11.0, "Lima"],
  [4.71, -74.07, 11.3, "Bogota"],
  // Oceania
  [-33.87, 151.21, 5.3, "Sydney"],
  [-37.81, 144.96, 5.1, "Melbourne"],
  [-27.47, 153.03, 2.6, "Brisbane"],
  [-31.95, 115.86, 2.2, "Perth"],
  [-36.85, 174.76, 1.7, "Auckland"],
  [-43.53, 172.64, 0.4, "Christchurch"],
  [-45.03, 168.66, 0.05, "Queenstown"],
];

/** Curated stargazing presets (Hong Kong & Worldwide) */
export const PRESET_LOCATIONS = [
  { group: "香港觀星熱點", name: "萬宜水庫東壩", nameEn: "High Island East Dam", lat: 22.3578, lon: 114.3745, note: "香港最受歡迎暗空觀星地之一" },
  { group: "香港觀星熱點", name: "西貢天文公園", nameEn: "Sai Kung Astropark", lat: 22.3792, lon: 114.3315, note: "設有觀星躺椅及暗空設施" },
  { group: "香港觀星熱點", name: "鶴咀海岸保護區", nameEn: "Cape D'Aguilar", lat: 22.2085, lon: 114.2595, note: "港島東南角，南方海面光害極少" },
  { group: "香港觀星熱點", name: "大嶼山水口", nameEn: "Shui Hau, Lantau", lat: 22.2185, lon: 113.9180, note: "西南向視野開闊，適合睇夏季銀河" },
  { group: "香港觀星熱點", name: "蒲台島", nameEn: "Po Toi Island", lat: 22.1645, lon: 114.2620, note: "香港最南端離岸島嶼，南方零遮擋" },
  { group: "香港觀星熱點", name: "大帽山觀景台", nameEn: "Tai Mo Shan", lat: 22.4120, lon: 114.1230, note: "全港最高點，霧少時視野極佳" },
  { group: "香港觀星熱點", name: "維多利亞港（尖沙咀）", nameEn: "Victoria Harbour, HK", lat: 22.2988, lon: 114.1722, note: "市中心 Bortle 9 對比體驗" },
  { group: "世界著名星空", name: "台灣合歡山暗空公園", nameEn: "Hehuanshan Dark Sky Park", lat: 24.1425, lon: 121.2718, note: "亞洲高海拔國際暗空公園（3,275m）" },
  { group: "世界著名星空", name: "日本富士山五合目", nameEn: "Mt. Fuji 5th Station", lat: 35.3944, lon: 138.7331, note: "高海拔清新空氣觀星" },
  { group: "世界著名星空", name: "紐西蘭特卡波湖", nameEn: "Lake Tekapo, NZ", lat: -44.0047, lon: 170.4771, note: "南半球著名暗空保護區（Bortle 1–2）" },
  { group: "世界著名星空", name: "智利阿塔卡馬沙漠", nameEn: "Atacama Desert, Chile", lat: -22.9576, lon: -67.7876, note: "地球頂級極致暗空（Bortle 1）" },
  { group: "世界著名星空", name: "冰島雷克雅未克郊外", nameEn: "Thingvellir, Iceland", lat: 64.2559, lon: -21.1299, note: "高緯度北極圈星空與極光勝地" },
  { group: "世界著名星空", name: "日本東京市中心", nameEn: "Tokyo, Japan", lat: 35.6812, lon: 139.7671, note: "特大都會 Bortle 9 夜空" },
];

/**
 * Estimate Bortle Scale (1.0 .. 9.0) offline from geographic coordinates.
 * Returns { bortle, rounded, source, nearestName, nearestDistKm }.
 */
export function estimateBortleOffline(lat, lon) {
  // Check if within Hong Kong / GBA high-resolution box
  if (lat >= 22.05 && lat <= 22.62 && lon >= 113.45 && lon <= 114.55) {
    let weightSum = 0;
    let valSum = 0;
    let nearest = null;
    let minD = Infinity;

    for (const [aLat, aLon, aBortle, name] of HK_ANCHORS) {
      const d = haversineKm(lat, lon, aLat, aLon);
      if (d < minD) {
        minD = d;
        nearest = { name, bortle: aBortle, dist: d };
      }
      if (d < 0.35) {
        return {
          bortle: aBortle,
          rounded: Math.round(aBortle),
          source: "hk-grid",
          nearestName: name,
          nearestDistKm: Math.round(d * 10) / 10,
        };
      }
      const w = 1 / Math.pow(d, 2.15);
      weightSum += w;
      valSum += w * aBortle;
    }

    // Pull gently toward Bortle 3.5 over open ocean far from anchors
    if (minD > 12) {
      const seaWeight = Math.min((minD - 12) / 30, 0.7);
      const idwVal = valSum / weightSum;
      const blended = idwVal * (1 - seaWeight) + 3.5 * seaWeight;
      return {
        bortle: Math.round(clamp(blended, 1, 9) * 10) / 10,
        rounded: Math.round(clamp(blended, 1, 9)),
        source: "hk-grid",
        nearestName: nearest.name,
        nearestDistKm: Math.round(minD * 10) / 10,
      };
    }

    const est = clamp(valSum / weightSum, 3.8, 9.0);
    return {
      bortle: Math.round(est * 10) / 10,
      rounded: Math.round(est),
      source: "hk-grid",
      nearestName: nearest.name,
      nearestDistKm: Math.round(minD * 10) / 10,
    };
  }

  // Layer 2: Global Walker's Law artificial skyglow summation
  // Natural skyglow baseline = 1.0; artificial ratio R_art = sum( C * P^0.85 / (d + r0)^2.2 )
  let totalRatio = 0;
  let nearestName = "";
  let minD = Infinity;

  for (const [cLat, cLon, popM, name] of GLOBAL_CITIES) {
    // Quick bounding-box prefilter (~5 degrees ~ 550 km)
    if (Math.abs(lat - cLat) > 6 || Math.abs(lon - cLon) > 8) continue;
    const d = haversineKm(lat, lon, cLat, cLon);
    if (d < minD) {
      minD = d;
      nearestName = name;
    }
    if (d > 450) continue;

    // Calibrated Walker's Law urban core brightness & radial skyglow decay
    const rScale = 6.0 + 3.5 * Math.pow(popM, 0.45);
    const centerRatio = 40 * Math.pow(popM, 0.55);
    const contrib = centerRatio / Math.pow(1 + d / rScale, 2.2);
    totalRatio += contrib;
  }

  // Convert artificial-to-natural sky brightness ratio to SQM & Bortle
  // Natural zenith SQM = 21.95
  const sqm = 21.95 - 2.5 * Math.log10(1 + totalRatio);
  // Map SQM back onto Bortle 1..9 smoothly
  let bortle;
  if (sqm >= 21.80) bortle = 1.0 + ((21.95 - sqm) / 0.15) * 0.6;
  else if (sqm >= 21.50) bortle = 1.6 + ((21.80 - sqm) / 0.30) * 1.0;
  else if (sqm >= 20.80) bortle = 2.6 + ((21.50 - sqm) / 0.70) * 1.4;
  else if (sqm >= 19.75) bortle = 4.0 + ((20.80 - sqm) / 1.05) * 1.0;
  else if (sqm >= 18.90) bortle = 5.0 + ((19.75 - sqm) / 0.85) * 1.0;
  else if (sqm >= 18.25) bortle = 6.0 + ((18.90 - sqm) / 0.65) * 1.0;
  else if (sqm >= 17.75) bortle = 7.0 + ((18.25 - sqm) / 0.50) * 1.0;
  else bortle = 8.0 + ((17.75 - sqm) / 0.55) * 1.0;

  bortle = clamp(bortle, 1.0, 9.0);
  return {
    bortle: Math.round(bortle * 10) / 10,
    rounded: Math.round(bortle),
    source: "global-model",
    nearestName: minD < 450 ? nearestName : "偏遠暗空區域",
    nearestDistKm: minD < 450 ? Math.round(minD) : null,
  };
}
