# LocalSkyMap · 本地光害星圖（iPhone PWA）

專為 **iPhone Safari（「加入主畫面」離線 PWA）** 設計嘅本地星圖應用程式，根據 GPS 位置（或手動地點）、即時時間與 **Bortle 光害等級（1–9 級）**，結合大氣消光、低空光害穹頂、月相月光與暮光物理模型，精準呈現「此時此地肉眼真正睇得到嘅星空」。

## 主要功能
- **2D 全天星盤 + 實時指天模式**：預設 Stereographic 立體球面星盤（支援單指旋轉、雙指縮放），一鍵切換「指天模式」透過 iPhone 指南針與陀螺儀對準夜空即時追蹤。
- **真實物理肉眼可見度**：結合 Bortle 1–9 級、Kasten–Young 大氣消光、城市地平線光害、月光散射與太陽暮光，可自由切換「真實物理模式」與「純 Bortle 模式」。
- **離線光害估算**：內置香港與大灣區高精細觀星點光害模型（萬宜水庫東壩、西貢天文公園、鶴咀、大嶼山水口、蒲台島、維港等）及全球主要城市離線光害估算模型。
- **完整離線星表**：逾 13,000 顆真實恆星（含 B-V 真實色溫）、88 個現代星座中英雙語標示、太陽、月球（即時月相繪製）、五大肉眼行星、銀河輪廓及 30 個肉眼深空天體。
- **紅光夜視模式 & 時間軸模擬**：保護暗視覺、可隨時預覽今晚入黑或任何日期嘅星空，並可點擊任何天體查看詳情與肉眼可見評估。

## 本機執行與測試
```bash
# 1. 本機 HTTP 預覽（Mac 瀏覽器）
python3 scripts/dev_https.py

# 2. 同 Wi-Fi 下用 iPhone 真機試用（自簽 HTTPS，啟用 GPS 與陀螺儀）
python3 scripts/dev_https.py --https
```

## 免費 HTTPS 部署俾 iPhone「加入主畫面」使用

### 方法 A：GitHub Pages（已內建 `.github/workflows/deploy-pages.yml`）
1. 將 `LocalSkyMap` 資料夾 push 上一個 GitHub Repository（分支 `main`）。
2. 在 GitHub Repo 的 **Settings → Pages → Source** 選擇 **GitHub Actions**。
3. 等候約 1 分鐘即可獲得 `https://<username>.github.io/<repo>/` 免費 HTTPS 網址。

### 方法 B：Cloudflare Pages
1. 登入 Cloudflare Dashboard → **Workers & Pages → Create → Pages → Direct Upload**。
2. 直接拖入整個 `LocalSkyMap` 資料夾即可即時取得免費 `https://*.pages.dev` 網址。

### iPhone 安裝與離線使用
1. 用 **iPhone Safari** 打開上述 HTTPS 網址。
2. 點底部 **「分享」圖示 →「加入主畫面」**。
3. 由主畫面打開「本地星圖」，首次載入後即可喺無訊號嘅暗空觀星地點（如萬宜東壩）**100% 離線使用**。
