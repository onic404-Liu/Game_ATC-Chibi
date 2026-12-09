# Q版海島航管 | ATC-Chibi

一款結合《我是航空管制官》排程樂趣與快節奏街機手感的 **Q 版海島航空管制遊戲**（Vite + TypeScript + HTML5 Canvas）。

## 核心玩法特色

- **極簡 2 鍵節奏 ＋ Turnaround 真實循環**：
  - **到場進場**：從右上角 `SECTOR RADAR` 掌握遠距來機，引導空中盤旋班機進場落地，並可透過加速／減速拉開前後安全距離。
  - **同色停機門配對（`G1～G4`）**：客機落地後優先滑入同色空門（`G1` 金、`G2` 藍、`G3` 綠、`G4` 紅），立刻獲得**雙倍分數與整備時間減半**；提前推出佔位班機即可騰出空門！
  - **地面自動禮讓**：平行滑行道採進場優先與 BFS 尋路自動排隊禮讓，零對撞卡死。
- **順逆風切換與 Combo 連段**：
  - 依右上角風向牌選擇逆風跑道起降，累積 `COMBO` 倍率並舒緩塔台壓力。
  - Stage 1 三波攻勢（`03:30`）：海風由 `090°` 轉向 `270°`、快慢機型（`DH8B` / `B737` / `B777`）混編、金色 `CRN888` VIP 專機、雷雨胞遮蔽 `RWY 27` 進場區與 `RBW911` 低油量緊急班機。
- **零挫敗自動重飛保護**：跑道未淨空、停機門全滿或雷雨雲遮蔽時，班機自動安全重飛（斷 Combo 並增加壓力，壓力滿 `100%` 才結束）。

## 目前開發進度（Current Progress）

- ✅ **Stage 1 核心模擬與完整關卡（`src/game/`）**：
  - 3 分 30 秒三波段劇本、4 家航空公司（皇冠 `CRN` / 藍海 `BLU` / 翠翼 `GRN` / 彩虹 `RBW`）× 3 種機型（`DH8B` / `B737` / `B777`）、15 段航機狀態機與星級目標結算（`600` / `1,400` / `2,200` 分）。
- ✅ **HUD、貓咪教官與音效語音（`index.html`, `src/main.ts`, `src/audio/sound.ts`）**：
  - 左上木牌倒數／分數／壓力計、貓咪教官三段表情立繪（`normal` / `happy` / `alert`）、右側 `FLIGHT STRIPS` 飛航資料條與 2×2 情境指令面板，搭配 Web Audio 程序化音效與 Web Speech 無線電英語語音（`ALL` / `SFX_ONLY` / `MUTED`）。
- ✅ **程序化 Q 版飛機動態精靈圖集（`src/render/planeSprites.ts`, `sprites.html`）**：
  - 3x 超取樣離屏渲染圖集（`PlaneSpriteAtlas`），包含 4 格機身動畫（螺旋槳／渦扇旋轉、機翼微幅彈性）、起落架收放、各航空尾翼 Logo 與 VIP 塗裝、7 種可切換表情（`open` / `half` / `closed` / `happy` / `worried` / `surprised` / `sleepy`），並結合空中浮動、觸地彈性壓縮、爬升仰角、航行燈、加速線、星芒與待機打瞌睡特效；附獨立精靈圖預覽與匯出頁 `sprites.html`。
- ✅ **2.5D 海島機場場景美術細化（`src/render/scene.ts`, `src/render/canvasRenderer.ts`）**：
  - 太陽與立體雲層、遠島、波光浪花與漸層淺灘、岩岸沙灘、草地花叢、跑道進場與邊界燈光、航廈玻璃帷幕與空橋、整備中動態行李車、棕櫚樹與圓冠樹、主副塔台旋轉雷達天線，以及雷雨事件生氣烏雲與閃電特效，並支援右下角海島近景縮放（`🔍`）。
- ✅ **單檔免安裝可玩版（`ATC-Chibi.html`）**：
  - 將完整遊戲邏輯、樣式與立繪資源封裝為單一 HTML 檔案，直接雙擊即可離線遊玩。

## 專案目錄結構

```text
.
├── index.html                  # 主遊戲頁面與 HUD 結構
├── ATC-Chibi.html              # 獨立單檔免伺服器可玩版
├── sprites.html                # Q 版飛機精靈圖動態預覽與 PNG 匯出頁
├── public/assets/              # 貓咪教官三段表情立繪
└── src/
    ├── main.ts                 # 60fps 主迴圈、DOM HUD 同步與鍵鼠互動綁定
    ├── spritePreview.ts        # sprites.html 預覽頁面腳本
    ├── style.css               # 整體介面、木牌 HUD 與右側資料條樣式
    ├── audio/
    │   └── sound.ts            # Web Audio 合成音效與 Web Speech 無線電語音
    ├── game/
    │   ├── types.ts            # 航機、停機門、風向與遊戲狀態型別定義
    │   ├── map.ts              # 2.5D 海島座標投影、跑滑道節點與 BFS 尋路
    │   ├── stage1.ts           # Stage 1 波次生成與氣象／特殊事件腳本
    │   └── simulation.ts       # 核心航管模擬、地面禮讓與計分狀態機
    └── render/
        ├── canvasRenderer.ts   # 主畫面渲染協調與點選飛機碰撞判定
        ├── scene.ts            # 2.5D 海島機場靜態與動態場景美術繪製
        ├── planeSprites.ts     # 程序化 Q 版飛機精靈圖集與表情圖層
        └── radarRenderer.ts    # 右上角 SECTOR RADAR 區域雷達渲染
```

## 快捷鍵與操作

- 點擊畫面飛機或右側 `FLIGHT STRIPS` 資料條選取班機
- 點擊空停機門標籤 `G1–G4` 可手動指派或改派目標機門
- `Space`：戰術暫停／繼續（暫停時仍可選機預先查看與下達指令）
- `1`～`4`：快速執行右下角 2×2 情境指令按鈕
- 畫面控制鈕：左上可切換戰術暫停（`⏸`）、重開本關（`⏹`）、倍速 `1x/2x/3x`（`1▶`）、音效／語音模式（`🔊`/`🔔`/`🔇`）與塔台手冊（`?`）；右下可切換海島近景縮放（`🔍`）與快速倍速（`⏩`）

## 本機開發、預覽與建置

```bash
npm install
npm run dev      # 啟動開發伺服器（主遊戲 / 與精靈圖預覽 /sprites.html）
npm run build    # TypeScript 型別檢查與 Vite 正式建置 (dist/)
```

- **預覽飛機精靈圖表**：在 `npm run dev` 啟動後開啟 `/sprites.html`，可檢視各動畫幀並下載 `plane_sprites.png`。
- **免伺服器單檔試玩**：直接用瀏覽器開啟專案根目錄的 `ATC-Chibi.html` 即可立即遊玩。
