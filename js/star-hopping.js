/**
 * js/star-hopping.js — Naked-Eye & Binocular Star-Hopping Guides + IAU Multi-FOV Route Planner Engine.
 *
 * All guide nodes are verified against local catalog HIP numbers (data/stars.json)
 * and Messier/NGC IDs (data/dsos.json) — zero guessed coordinates.
 */

import { angularSeparationDeg, DEG2RAD, normDeg, raDecToAltAz, RAD2DEG } from "./astro.js";

const SAVED_ROUTES_KEY = "localskymap_iau_hop_routes_v1";

/**
 * 16 Curated Seasonal Star-Hopping Guides:
 *  - 8 Naked-Eye Guides (mode: "naked")
 *  - 8 Binocular Star-Hopping Guides (mode: "binoc")
 */
export const STAR_HOP_GUIDES = [
  // ===================== A. NAKED-EYE GUIDES (8) =====================
  {
    id: "ne-polaris-dipper",
    mode: "naked",
    season: "全年／春",
    titleZh: "北斗指極搵北極星",
    subtitle: "天璇 → 天樞 延長 5 倍直指正北",
    tip: "先搵出大熊座北斗七星勺口頭兩粒星（天璇 β、天樞 α），沿天璇指向天樞嘅方向直線延長約 5 倍距離，第一顆明顯亮星就係北極星。",
    targetConstId: "UMi",
    nodes: [
      { hip: 53910, role: "start", labelZh: "天璇 Merak" },
      { hip: 54061, role: "ref", labelZh: "天樞 Dubhe" },
      { hip: 11767, role: "target", labelZh: "北極星 Polaris" },
    ],
    segments: [
      { from: 0, to: 1, style: "base", label: "基準段 1×" },
      { from: 1, to: 2, style: "extend", label: "延長 5×" },
    ],
    steps: [
      "喺北方天空搵出形似湯勺嘅北斗七星，鎖定勺口外側兩顆「指極星」：天璇（底）與天樞（頂）。",
      "由天璇向天樞方向直線延伸約 5 倍距離（約 29°），即可輕鬆鎖定孤立嘅 2 等星——北極星（正北方）。",
    ],
  },
  {
    id: "ne-polaris-cassiopeia",
    mode: "naked",
    season: "全年／秋",
    titleZh: "仙后座 W 搵北極星",
    subtitle: "當北斗低落時用 W 形開口中線延長 5×",
    tip: "秋冬北斗七星較低時，改搵北方高空明顯嘅「W / M」形仙后座：將中間尖角（策 γ Cas）往開口方向延伸約 5 倍，同樣直指北極星。",
    targetConstId: "UMi",
    nodes: [
      { hip: 6686, role: "ref", labelZh: "閣道三 δ Cas" },
      { hip: 4427, role: "start", labelZh: "策 γ Cas" },
      { hip: 3179, role: "ref", labelZh: "王良一 α Cas" },
      { hip: 11767, role: "target", labelZh: "北極星 Polaris" },
    ],
    segments: [
      { from: 0, to: 1, style: "base", label: "" },
      { from: 1, to: 2, style: "base", label: "" },
      { from: 1, to: 3, style: "extend", label: "開口延長 5×" },
    ],
    steps: [
      "面向北方搵出 5 顆 2–3 等星組成嘅 W（或 M）形仙后座。",
      "以中間尖端「策（γ Cas）」往 W 開口前方延伸約 32°（約仙后座寬度 5 倍），即見北極星。",
    ],
  },
  {
    id: "ne-spring-arc",
    mode: "naked",
    season: "春季",
    titleZh: "春季大曲線（大角星 → 角宿一）",
    subtitle: "順住北斗斗柄弧線一次認出兩大春星",
    tip: "口訣「Arc to Arcturus, Speed on to Spica」：沿北斗斗柄彎曲弧度自然延長，先遇橙紅亮星大角星，再續延至藍白角宿一。",
    targetConstId: "Vir",
    nodes: [
      { hip: 62956, role: "ref", labelZh: "玉衡 ε UMa" },
      { hip: 65378, role: "ref", labelZh: "開陽 ζ UMa" },
      { hip: 67301, role: "start", labelZh: "搖光 η UMa" },
      { hip: 69673, role: "mid", labelZh: "大角星 Arcturus" },
      { hip: 65474, role: "target", labelZh: "角宿一 Spica" },
    ],
    segments: [
      { from: 0, to: 1, style: "base", label: "" },
      { from: 1, to: 2, style: "base", label: "斗柄弧線" },
      { from: 2, to: 3, style: "extend", label: "延長 33°" },
      { from: 3, to: 4, style: "extend", label: "續延 33°" },
    ],
    steps: [
      "由北斗七星彎曲嘅斗柄（玉衡 → 開陽 → 搖光）順著弧度往外延伸約 33°，即見全天第四亮橙色星——大角星。",
      "保持同一弧度繼續延伸約 33°，就能搵到室女座清冷藍白亮星——角宿一。",
    ],
  },
  {
    id: "ne-orion-sirius",
    mode: "naked",
    season: "冬季",
    titleZh: "獵戶腰帶搵天狼星",
    subtitle: "三星直線往東南延伸即見夜空最亮恆星",
    tip: "獵戶座腰帶三顆等距亮星係冬季最強指南針，往左下方（東南）延伸約 20°，就會撞正全夜空最耀眼嘅天狼星（-1.46 等）。",
    targetConstId: "CMa",
    nodes: [
      { hip: 25930, role: "ref", labelZh: "參宿三 δ Ori" },
      { hip: 26311, role: "ref", labelZh: "參宿二 ε Ori" },
      { hip: 26727, role: "start", labelZh: "參宿一 ζ Ori" },
      { hip: 32349, role: "target", labelZh: "天狼星 Sirius" },
    ],
    segments: [
      { from: 0, to: 1, style: "base", label: "" },
      { from: 1, to: 2, style: "base", label: "腰帶 1×" },
      { from: 2, to: 3, style: "extend", label: "往東南 ~7×" },
    ],
    steps: [
      "先認出冬季夜空最搶眼、一字排開嘅獵戶座腰帶三星（參宿三、參宿二、參宿一）。",
      "順著腰帶往東南方延伸約 7 倍腰帶總長（約 20°），最璀璨嘅藍白星就係大犬座天狼星。",
    ],
  },
  {
    id: "ne-orion-aldebaran-m45",
    mode: "naked",
    season: "冬季",
    titleZh: "獵戶腰帶搵畢宿五與昴宿星團",
    subtitle: "三星反方向往西北先見金牛眼再見七姊妹",
    tip: "將獵戶座腰帶往相反方向（西北方）直線延長：先穿過橙紅巨星畢宿五（V 字金牛頭），再往前少少就係肉眼如小霧雲般嘅昴宿星團（七姊妹）。",
    targetConstId: "Tau",
    nodes: [
      { hip: 26727, role: "ref", labelZh: "參宿一 ζ Ori" },
      { hip: 25930, role: "start", labelZh: "參宿三 δ Ori" },
      { hip: 21421, role: "mid", labelZh: "畢宿五 Aldebaran" },
      { dsoId: "M45", role: "target", labelZh: "昴宿星團 M45" },
    ],
    segments: [
      { from: 0, to: 1, style: "base", label: "腰帶方向" },
      { from: 1, to: 2, style: "extend", label: "往西北 21°" },
      { from: 2, to: 3, style: "extend", label: "續延 14°" },
    ],
    steps: [
      "由獵戶腰帶往西北方向延伸約 21°，首先見到橙紅色 1 等星「畢宿五」同旁邊 V 字形畢宿星團。",
      "沿同一方向繼續向前約 14°，就能見到精緻嘅七姊妹星團——昴宿星團 M45。",
    ],
  },
  {
    id: "ne-winter-triangle",
    mode: "naked",
    season: "冬季",
    titleZh: "冬季大三角定位骨架",
    subtitle: "參宿四 × 天狼星 × 南河三 構成正三角形",
    tip: "搵到天狼星與獵戶座右肩紅星參宿四後，往東方望去唯一一顆孤立黃白 0.4 等亮星就係小犬座南河三，三顆星組成幾乎等邊嘅冬季大三角。",
    targetConstId: "CMi",
    nodes: [
      { hip: 27989, role: "start", labelZh: "參宿四 Betelgeuse" },
      { hip: 32349, role: "mid", labelZh: "天狼星 Sirius" },
      { hip: 37279, role: "target", labelZh: "南河三 Procyon" },
    ],
    segments: [
      { from: 0, to: 1, style: "base", label: "27°" },
      { from: 1, to: 2, style: "extend", label: "26°" },
      { from: 2, to: 0, style: "extend", label: "26°" },
    ],
    steps: [
      "先認出獵戶座左上紅亮星「參宿四」同東南方「天狼星」。",
      "於兩者東側約 26° 處組成等邊三角形頂點，即鎖定小犬座主星「南河三」（冬季銀河正穿過三角中央）。",
    ],
  },
  {
    id: "ne-summer-triangle",
    mode: "naked",
    season: "夏季",
    titleZh: "夏季大三角與夏季銀河",
    subtitle: "織女星 × 天津四 × 牛郎星 鎖定銀河主軸",
    tip: "夏夜抬頭最先見到三顆極亮白星：天頂最亮嘅織女星、銀河中軸天津四、同南方帶著兩顆小伴星嘅牛郎星；天津四到牛郎星連線即夏季銀河大道！",
    targetConstId: "Cyg",
    nodes: [
      { hip: 91262, role: "start", labelZh: "織女星 Vega" },
      { hip: 102098, role: "mid", labelZh: "天津四 Deneb" },
      { hip: 97649, role: "target", labelZh: "牛郎星 Altair" },
    ],
    segments: [
      { from: 0, to: 1, style: "base", label: "24°" },
      { from: 1, to: 2, style: "extend", label: "銀河軸 38°" },
      { from: 2, to: 0, style: "extend", label: "34°" },
    ],
    steps: [
      "先搵夏夜天頂最耀眼藍白星「織女星（0.0 等）」，其東側約 24° 為天鵝座尾巴「天津四」。",
      "往南方約 34° 搵到左右各有一顆護衛星嘅「牛郎星」，即可認出貫穿中央嘅夏季銀河。",
    ],
  },
  {
    id: "ne-autumn-fomalhaut",
    mode: "naked",
    season: "秋季",
    titleZh: "秋季四邊形搵北落師門",
    subtitle: "飛馬四邊形西側邊往正南延長 3×",
    tip: "秋夜亮星較少，先認出天頂巨大正方形「飛馬座秋季四邊形」，由西側邊（室宿二 → 室宿一）一直往南延伸約 3 倍，南天孤獨嘅 1 等星就係北落師門。",
    targetConstId: "PsA",
    nodes: [
      { hip: 113881, role: "ref", labelZh: "室宿二 Scheat" },
      { hip: 113963, role: "start", labelZh: "室宿一 Markab" },
      { hip: 113368, role: "target", labelZh: "北落師門 Fomalhaut" },
    ],
    segments: [
      { from: 0, to: 1, style: "base", label: "西邊 1× (13°)" },
      { from: 1, to: 2, style: "extend", label: "往南 ~3.4×" },
    ],
    steps: [
      "喺秋夜高空搵出 4 顆 2–3 等星組成嘅「飛馬四邊形」，鎖定西側嘅室宿二（北）與室宿一（南）。",
      "由室宿二經室宿一往正南方直線延長約 45°，南方低空唯一 1 等孤星即為南魚座北落師門。",
    ],
  },

  // ===================== B. BINOCULAR STAR-HOPPING GUIDES (8) =====================
  {
    id: "bin-m31-andromeda",
    mode: "binoc",
    season: "秋季",
    titleZh: "雙筒跳星搵 M31 仙女座大星系",
    subtitle: "奎宿九 β And → μ → ν 兩小步直達 250 萬光年星系",
    tip: "舉起雙筒對準橙亮星「奎宿九（β And）」，往西北方向跳過兩顆 4 等小星（μ And → ν And），同一視野旁即浮現壯觀橢圓銀霧 M31！",
    targetConstId: "And",
    nodes: [
      { hip: 5447, role: "start", labelZh: "奎宿九 β And" },
      { hip: 4436, role: "mid", labelZh: "奎宿八 μ And" },
      { hip: 3881, role: "mid", labelZh: "奎宿七 ν And" },
      { dsoId: "M31", role: "target", labelZh: "M31 仙女座星系" },
    ],
    segments: [
      { from: 0, to: 1, style: "base", label: "3.9°" },
      { from: 1, to: 2, style: "extend", label: "3.1°" },
      { from: 2, to: 3, style: "extend", label: "1.3° 即見" },
    ],
    steps: [
      "用雙筒先對準飛馬四邊形東北伸出嘅 2 等橙星「奎宿九（β And）」。",
      "往西北偏北移約 4° 搵到 3.9 等嘅 μ And，再往同一方向移 3° 見到 ν And。",
      "ν And 西北僅 1.3°（同一雙筒視野內）即可清晰見到紡錘狀雲霧——M31 仙女座大星系！",
    ],
  },
  {
    id: "bin-m42-orion",
    mode: "binoc",
    season: "冬季",
    titleZh: "雙筒跳星搵 M42 獵戶座大星雲",
    subtitle: "腰帶中央參宿二往正南移半個視野",
    tip: "最易上手嘅雙筒深空！將雙筒中心置於獵戶腰帶中央「參宿二」，往正南方輕移約 4°（不到 1 個 10×50 視野），寶劍中央模糊發光羽翼就係 M42。",
    targetConstId: "Ori",
    nodes: [
      { hip: 26311, role: "start", labelZh: "參宿二 ε Ori" },
      { hip: 26727, role: "ref", labelZh: "參宿一 ζ Ori" },
      { dsoId: "M42", role: "target", labelZh: "M42 獵戶座大星雲" },
    ],
    segments: [
      { from: 0, to: 1, style: "base", label: "腰帶基準" },
      { from: 0, to: 2, style: "extend", label: "正南 4.2°" },
    ],
    steps: [
      "以雙筒瞄準獵戶座腰帶正中央亮星「參宿二（ε Ori）」。",
      "往正南方慢慢下移約 4°（約 0.6 個視野），即可喺獵戶寶劍中段見到如展翅飛鳥般嘅 M42 大星雲。",
    ],
  },
  {
    id: "bin-m45-pleiades",
    mode: "binoc",
    season: "冬季",
    titleZh: "雙筒跳星賞 M45 昴宿星團",
    subtitle: "由畢宿五往西北跳約 2 個雙筒視野",
    tip: "10×50 或 7×50 雙筒係欣賞昴宿星團嘅終極神器：先於畢宿五欣賞 V 字形疏散畢宿星團，再往西北掃描約 2 個視野即見滿框藍寶石群星！",
    targetConstId: "Tau",
    nodes: [
      { hip: 21421, role: "start", labelZh: "畢宿五 Aldebaran" },
      { dsoId: "M45", role: "target", labelZh: "M45 昴宿星團" },
    ],
    segments: [
      { from: 0, to: 1, style: "extend", label: "西北 13.8°" },
    ],
    steps: [
      "先用雙筒對準金牛座橙亮星「畢宿五」，同時欣賞周圍寬廣嘅畢宿星團。",
      "沿西北方向平掃約 14°（約 2.1 個 10×50 視野），整個視場即被數十顆藍白色昴宿亮星填滿。",
    ],
  },
  {
    id: "bin-m4-scorpius",
    mode: "binoc",
    season: "夏季",
    titleZh: "雙筒同框搵 M4 球狀星團",
    subtitle: "心宿二正西方僅 1.3° 即見圓形棉球",
    tip: "M4 係距離地球最近嘅大球狀星團之一：只要將天蠍座紅巨星「心宿二」放喺雙筒視野稍偏左（東）側，正西方僅 1.3° 就係圓潤灰白光斑 M4！",
    targetConstId: "Sco",
    nodes: [
      { hip: 80763, role: "start", labelZh: "心宿二 Antares" },
      { dsoId: "M4", role: "target", labelZh: "M4 球狀星團" },
    ],
    segments: [
      { from: 0, to: 1, style: "extend", label: "正西 1.3°（同框）" },
    ],
    steps: [
      "先將雙筒對準夏季南方最耀眼嘅紅橙色 1 等星——天蠍座心宿二。",
      "唔使移動視野，只需留意心宿二正右（西）方僅 1.3° 處（約兩個半滿月寬），即可見圓形霧球 M4。",
    ],
  },
  {
    id: "bin-m13-hercules",
    mode: "binoc",
    season: "夏季",
    titleZh: "雙筒跳星搵 M13 武仙座大球狀星團",
    subtitle: "武仙四邊形西邊 η → ζ 下方 1/3 處",
    tip: "M13 係北天最壯麗球狀星團（含 30 萬顆恆星）：搵到武仙座「基石四邊形」西邊頂部 η Her，往南移向 ζ Her 僅 2.5°（1/3 處）即見圓亮棉球。",
    targetConstId: "Her",
    nodes: [
      { hip: 81833, role: "start", labelZh: "武仙座 η Her" },
      { dsoId: "M13", role: "target", labelZh: "M13 武仙座球狀星團" },
      { hip: 81693, role: "ref", labelZh: "武仙座 ζ Her" },
    ],
    segments: [
      { from: 0, to: 1, style: "extend", label: "往南 2.5°（1/3 處）" },
      { from: 1, to: 2, style: "base", label: "餘 2/3 至 ζ" },
    ],
    steps: [
      "喺織女星與大角星之間認出武仙座四邊形，用雙筒對準西北角 3.5 等星 η Her。",
      "往正南朝 ζ Her 方向僅移約 2.5°（同視野內三分之一位置），即可捉到北天之王 M13！",
    ],
  },
  {
    id: "bin-m44-beehive",
    mode: "binoc",
    season: "冬／春",
    titleZh: "雙筒搵 M44 鬼宿星團（蜂巢星團）",
    subtitle: "軒轅十四 ↔ 北河三 連線中點偏西",
    tip: "巨蟹座較暗，最穩陣嘅搵法係先認出獅子座軒轅十四同雙子座北河三，雙筒喺兩星正中偏西少許一掃，即見逾百顆群星如蜂群飛舞！",
    targetConstId: "Cnc",
    nodes: [
      { hip: 49669, role: "start", labelZh: "軒轅十四 Regulus" },
      { dsoId: "M44", role: "target", labelZh: "M44 鬼宿星團" },
      { hip: 37826, role: "ref", labelZh: "北河三 Pollux" },
    ],
    segments: [
      { from: 0, to: 1, style: "extend", label: "往西偏北 22°" },
      { from: 1, to: 2, style: "base", label: "至北河三 16°" },
    ],
    steps: [
      "喺春夜高空搵出獅子座 1 等白星「軒轅十四」與雙子座橙亮星「北河三」。",
      "將雙筒移至兩星連線中點略偏向北河三一方，即見寬達 1.5° 璀璨星群——鬼宿星團 M44。",
    ],
  },
  {
    id: "bin-m7-m6-scorpius",
    mode: "binoc",
    season: "夏季",
    titleZh: "雙筒同框賞 M7 托勒密與 M6 蝴蝶星團",
    subtitle: "天蠍尾針「尾宿八」東北方 1 個視野雙星團同框",
    tip: "夏夜南方銀河嘅雙筒極品！對準天蠍尾巴尖端「尾宿八（Shaula）」，往東北移約 4.5° 就見到極明亮嘅 M7，視野西北角仲可以同時影到 M6 蝴蝶星團！",
    targetConstId: "Sco",
    nodes: [
      { hip: 85927, role: "start", labelZh: "尾宿八 Shaula" },
      { dsoId: "M7", role: "target", labelZh: "M7 托勒密星團" },
      { dsoId: "M6", role: "mid", labelZh: "M6 蝴蝶星團" },
    ],
    segments: [
      { from: 0, to: 1, style: "extend", label: "東北 4.8°" },
      { from: 1, to: 2, style: "extend", label: "西北 3.8°" },
    ],
    steps: [
      "對準天蠍座毒針尖端兩顆亮星中較亮嘅「尾宿八（Shaula）」。",
      "往東北方向移動約 4.8°（不足 1 個雙筒視野），首先撞正大而明亮嘅 M7 托勒密星團，再往西北 3.8° 即見精緻 M6 蝴蝶星團。",
    ],
  },
  {
    id: "bin-double-cluster",
    mode: "binoc",
    season: "秋／冬",
    titleZh: "雙筒跳星搵英仙座雙星團（NGC 869）",
    subtitle: "仙后座「策 γ」→「閣道三 δ」往東南延伸 1.2×",
    tip: "北天最夢幻嘅雙筒雙胞胎疏散星團！由仙后座 W 中間嘅「策」經「閣道三」方向往東南延伸略多於一倍，兩團緊鄰嘅碎鑽星雲隨即躍入眼簾。",
    targetConstId: "Per",
    nodes: [
      { hip: 4427, role: "ref", labelZh: "策 γ Cas" },
      { hip: 6686, role: "start", labelZh: "閣道三 δ Cas" },
      { dsoId: "NGC869", role: "target", labelZh: "英仙座雙星團" },
    ],
    segments: [
      { from: 0, to: 1, style: "base", label: "基準 1× (4.3°)" },
      { from: 1, to: 2, style: "extend", label: "延伸 ~1.7× (7.3°)" },
    ],
    steps: [
      "喺仙后座 W 形中搵出中間星「策（γ Cas）」與左側亮星「閣道三（δ Cas）」。",
      "由策指向閣道三嘅方向往東南方延伸約 7.3°（約 1.1 個 10×50 視野），即見兩團並排閃爍嘅英仙座雙星團！",
    ],
  },
];

/** Resolve a Star-Hopping Guide against live catalogs & observer horizontal coordinates */
export function resolveStarHopGuide(guide, { stars, dsos, lat, lst, tfovDeg = 6.5 }) {
  const starByHip = new Map();
  if (stars && stars.stars) {
    for (const s of stars.stars) starByHip.set(s[0], s);
  }
  const dsoById = new Map();
  if (dsos) {
    for (const d of dsos) dsoById.set(d.id, d);
  }

  const resolvedNodes = guide.nodes.map((n) => {
    let ra = null, dec = null, mag = null;
    if (n.hip != null && starByHip.has(n.hip)) {
      const s = starByHip.get(n.hip);
      ra = s[1];
      dec = s[2];
      mag = s[3];
    } else if (n.dsoId && dsoById.has(n.dsoId)) {
      const d = dsoById.get(n.dsoId);
      ra = d.ra;
      dec = d.dec;
      mag = d.mag;
    }
    const hor = ra != null ? raDecToAltAz(ra, dec, lat, lst, true) : { az: 0, alt: -90 };
    return { ...n, ra, dec, mag, az: hor.az, alt: hor.alt };
  });

  const resolvedSegments = guide.segments.map((seg) => {
    const a = resolvedNodes[seg.from];
    const b = resolvedNodes[seg.to];
    const sepDeg = a && b && a.ra != null && b.ra != null ? angularSeparationDeg(a.ra, a.dec, b.ra, b.dec) : 0;
    const fovSteps = tfovDeg > 0 ? sepDeg / tfovDeg : 0;
    return {
      ...seg,
      sepDeg: Math.round(sepDeg * 10) / 10,
      fovSteps: Math.round(fovSteps * 10) / 10,
    };
  });

  const targetNode = resolvedNodes.find((n) => n.role === "target") || resolvedNodes[resolvedNodes.length - 1];
  const minAlt = Math.min(...resolvedNodes.map((n) => n.alt));
  const totalSepDeg = Math.round(resolvedSegments.reduce((acc, s) => acc + s.sepDeg, 0) * 10) / 10;

  return {
    ...guide,
    nodes: resolvedNodes,
    segments: resolvedSegments,
    targetNode,
    minAlt: Math.round(minAlt * 10) / 10,
    targetAlt: Math.round((targetNode?.alt ?? -90) * 10) / 10,
    visibleNow: (targetNode?.alt ?? -90) >= 8 && minAlt >= -2,
    totalSepDeg,
    totalFovSteps: Math.round((totalSepDeg / Math.max(1, tfovDeg)) * 10) / 10,
  };
}

/** Compute inter-step angular distance, binocular FOV ratio & equatorial bearing between two IAU waypoints */
export function computeRouteLegMetrics(wpA, wpB, tfovDeg = 6.5) {
  const sepDeg = angularSeparationDeg(wpA.ra, wpA.dec, wpB.ra, wpB.dec);
  const fovRatio = sepDeg / Math.max(0.5, tfovDeg);

  // Spherical position angle from A to B (0°=North, 90°=East, 180°=South, 270°=West)
  const ra1 = wpA.ra * DEG2RAD, dec1 = wpA.dec * DEG2RAD;
  const ra2 = wpB.ra * DEG2RAD, dec2 = wpB.dec * DEG2RAD;
  const dRa = ra2 - ra1;
  const y = Math.sin(dRa) * Math.cos(dec2);
  const x = Math.cos(dec1) * Math.sin(dec2) - Math.sin(dec1) * Math.cos(dec2) * Math.cos(dRa);
  const paDeg = normDeg(Math.atan2(y, x) * RAD2DEG);
  const dirs = ["北", "東北", "東", "東南", "南", "西南", "西", "西北"];
  const dirZh = dirs[Math.round(paDeg / 45) % 8];

  return {
    sepDeg: Math.round(sepDeg * 10) / 10,
    fovRatio: Math.round(fovRatio * 10) / 10,
    paDeg: Math.round(paDeg),
    dirZh,
    overlapping: fovRatio <= 0.95,
  };
}

/** Find brightest landmark stars & Messier/NGC DSOs inside a planned binocular FOV circle */
export function findLandmarksInCircle(centerRa, centerDec, radiusDeg, { stars, dsos }) {
  const foundStars = [];
  if (stars && stars.stars) {
    const names = stars.names || {};
    for (const s of stars.stars) {
      const [hip, ra, dec, mag] = s;
      if (mag > 5.8) continue;
      if (Math.abs(dec - centerDec) > radiusDeg + 0.2) continue;
      const d = angularSeparationDeg(centerRa, centerDec, ra, dec);
      if (d <= radiusDeg) {
        const nm = names[String(hip)];
        const label = nm ? (nm.zh || nm.en || (nm.bayer ? `${nm.bayer} ${nm.c || ""}`.trim() : "")) : "";
        foundStars.push({ hip, mag, label, distDeg: d });
      }
    }
    foundStars.sort((a, b) => (a.label ? 0 : 1) - (b.label ? 0 : 1) || a.mag - b.mag);
  }

  const foundDsos = [];
  if (dsos) {
    for (const dso of dsos) {
      if (Math.abs(dso.dec - centerDec) > radiusDeg + 0.3) continue;
      const d = angularSeparationDeg(centerRa, centerDec, dso.ra, dso.dec);
      if (d <= radiusDeg) {
        foundDsos.push({ id: dso.id, nameZh: dso.nameZh, mag: dso.mag, distDeg: d });
      }
    }
    foundDsos.sort((a, b) => a.mag - b.mag);
  }

  return {
    stars: foundStars.slice(0, 3),
    dsos: foundDsos.slice(0, 2),
  };
}

/** LocalStorage persistence for custom user-planned IAU binocular star-hop routes */
export function loadSavedHopRoutes() {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(SAVED_ROUTES_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveHopRoute(route) {
  if (typeof localStorage === "undefined") return [];
  const list = loadSavedHopRoutes().filter((r) => r.id !== route.id);
  list.unshift({ ...route, savedAt: Date.now() });
  const trimmed = list.slice(0, 24);
  try {
    localStorage.setItem(SAVED_ROUTES_KEY, JSON.stringify(trimmed));
  } catch { /* ignore */ }
  return trimmed;
}

export function deleteHopRoute(routeId) {
  if (typeof localStorage === "undefined") return [];
  const list = loadSavedHopRoutes().filter((r) => r.id !== routeId);
  try {
    localStorage.setItem(SAVED_ROUTES_KEY, JSON.stringify(list));
  } catch { /* ignore */ }
  return list;
}
