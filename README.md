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
- ✅ **手繪圖庫全畫面整合與無邊緣去背管線（`public/assets/`, `scripts/extract_assets.py`, `src/render/assets.ts`）**：
  - 整合 53 項獨立去背／微調素材：海洋日出背景、2.5D 海島機場（精準對齊跑道／滑行道／停機門座標系統）、主塔台／信標塔／樹叢／花叢／風向袋／空橋／行李拖車／拖船與渡輪、12 架各航司機型＋VIP／SOS 專機、雷雨雲／選取星環／汗滴／星芒／煙霧特效、4 種貓咪教官立繪（含 `victory` 雙讚勝利版），以及木牌／黃銅雷達框／連段緞帶／糖果按鈕／壓力表情／星空側欄與指令按鈕素材。
- ✅ **HUD、貓咪教官與音效語音（`index.html`, `src/main.ts`, `src/audio/sound.ts`）**：
  - 左上木牌倒數／分數／壓力計（三段臉譜）、貓咪教官四段表情立繪（`normal` / `happy` / `alert` / `victory`）與手繪對話框、黃銅質感 `SECTOR RADAR`、右側星空 `FLIGHT STRIPS` 飛航資料條與 2×2 糖果指令面板，搭配 Web Audio 程序化音效與 Web Speech 無線電英語語音（`ALL` / `SFX_ONLY` / `MUTED`）。
- ✅ **動態演出與程序化備援精靈圖（`src/render/canvasRenderer.ts`, `src/render/scene/`, `src/render/planeSprites.ts`）**：
  - 結合手繪機身與即時動態起落架機輪、螺旋槳旋轉殘影、觸地彈性壓縮、爬升仰角、航行燈、加速線、塔台閃爍信標、跑道兔躍進場燈與海浪船跡；保留 `PlaneSpriteAtlas` 作為載入備援與 `sprites.html` 圖庫檢視／圖表匯出工具。
- ✅ **即時參數調校與設計匯出面板（`src/game/tuning.ts`, `src/ui/tuningPanel.ts`）**：
  - 點擊右上角雷達下方 `🎛️ 參數調校`（或按 `T`）可即時微調遊戲倍速、各類飛行／地面滑行速度、大中小機（`DH8B` / `B737` / `B777`）專屬航速與尺寸、起飛加速度曲線、訊息維持秒數、塔台壓力與計分參數，內建搜尋、快速測試鈕、`localStorage` 自動記憶與一鍵複製 Markdown + JSON 參數對照表。
- ✅ **單檔免安裝可玩版（`ATC-Chibi.html`, `scripts/build-standalone.mjs`）**：
  - 透過 `npm run build:standalone` 將完整遊戲邏輯、樣式與 53 項圖片資產內嵌打包為單一離線 HTML 檔案，直接雙擊即可遊玩。

## 專案目錄結構

```text
.
├── index.html                  # 主遊戲頁面與 HUD 結構
├── ATC-Chibi.html              # 獨立單檔免伺服器可玩版（內嵌全數 53 項資產）
├── sprites.html                # 圖庫素材總覽、實機動畫預覽與備援精靈圖表匯出頁
├── public/assets/              # 53 項裁切去背完成之遊戲圖片資產
├── scripts/
│   ├── extract_assets.py       # 圖庫精準去背、去紫邊、無縫星空磚與裁切腳本
│   └── build-standalone.mjs    # 打包單檔離線版 ATC-Chibi.html 腳本
└── src/
    ├── main.ts                 # 60fps 主迴圈、DOM HUD 同步與鍵鼠互動綁定
    ├── spritePreview.ts        # sprites.html 預覽頁面腳本
    ├── style.css               # 整體介面、木牌 HUD、糖果按鈕與調校面板樣式
    ├── audio/
    │   └── sound.ts            # Web Audio 合成音效與 Web Speech 無線電語音
    ├── game/
    │   ├── types.ts            # 航機、停機門、風向與遊戲狀態型別定義
    │   ├── map.ts              # 2.5D 海島對齊座標投影、跑滑道節點與 BFS 尋路
    │   ├── stage1.ts           # Stage 1 波次生成與氣象／特殊事件腳本
    │   ├── tuning.ts           # 全遊戲參數架構、預設值、持久化與匯出格式器
    │   ├── simulation.ts       # AtcSimulation 外觀：持有狀態、逐格推進時間，規則委派給 sim/
    │   └── sim/                # 模擬規則（皆為 `(ctx, …)` 函式，ctx 即 AtcSimulation）
    │       ├── types.ts            # SoundCue / SimCallbacks / SimContext / PhaseEnv
    │       ├── initialState.ts     # 開局狀態（初始機門與三架開場班機）
    │       ├── stageScript.ts      # 關卡腳本：風向轉變、雷雨雲、班機生成
    │       ├── flightUpdate.ts     # 單機每格更新，依階段分派
    │       ├── airbornePhases.ts   # 雷達接近／盤旋／進場／重飛／離場爬升
    │       ├── groundPhases.ts     # 著陸滾行／滑入／整備／後推／滑出／跑道頭／起飛滾行
    │       ├── taxi.ts             # 地面滑行與禮讓、著陸判定
    │       ├── goAround.ts         # 重飛與空中安全檢查
    │       ├── commands.ts         # 指令面板：依階段列出可用指令
    │       ├── clearances.ts       # 塔台放行指令（進場、速度、後推、改道、起飛）
    │       ├── airportResources.ts # 機門指派與跑道占用
    │       ├── scoring.ts          # 計分、連鎖與壓力
    │       ├── effects.ts          # 浮動字卡、煙霧、貓咪對話
    │       ├── radio.ts            # 無線電紀錄／語音／音效事件
    │       ├── liveTuning.ts       # 調校面板即時改值
    │       ├── modelSpec.ts        # 機型即時規格；selection.ts 班機選取；ids.ts 流水號
    │       └── debug.ts            # 調校面板的測試功能
    ├── ui/
    │   └── tuningPanel.ts      # 可拖曳浮動即時調校面板元件
    └── render/
        ├── assets.ts           # 53 項資產集中註冊表、預載器與 CSS 變數綁定
        ├── canvasRenderer.ts   # 主畫面渲染協調、飛機動態疊加特效與點選判定
        ├── scene/              # 2.5D 海島機場場景（index.ts 為對外匯出）
        │   ├── backdrop.ts         # 天空、海面、雲朵、船隻
        │   ├── island.ts           # 島嶼地形與草地裝飾
        │   ├── airfield.ts         # 跑道、滑行道、機坪、風向袋
        │   ├── terminal.ts         # 航廈、登機橋、機門、地勤車
        │   ├── flora.ts / towers.ts # 植栽與塔台
        │   ├── weather.ts          # 雷雨雲
        │   └── common.ts / layout.ts # 共用繪圖輔助、固定種子的裝飾配置
        ├── planeSprites.ts     # 程序化 Q 版飛機精靈圖集（載入備援與預覽匯出）
        └── radarRenderer.ts    # 右上角 SECTOR RADAR 區域雷達渲染
```

## 快捷鍵與操作

- 點擊畫面飛機或右側 `FLIGHT STRIPS` 資料條選取班機
- 點擊空停機門標籤 `G1–G4` 可手動指派或改派目標機門
- `Space`：戰術暫停／繼續（暫停時仍可選機預先查看與下達指令）
- `1`～`4`：快速執行右下角 2×2 情境指令按鈕
- `T`：開啟／關閉「🎛️ 參數調校」即時調參面板
- 畫面控制鈕：左上可切換戰術暫停、重開本關、倍速（`1x/2x/3x`）、音效／語音模式與塔台手冊（`?`）；右上雷達下方可開啟參數調校面板；右下可切換海島近景縮放（`🔍`）與快速倍速

## 本機開發、預覽與建置

```bash
npm install
npm run dev              # 啟動開發伺服器（主遊戲 / 與圖庫預覽 /sprites.html）
npm run build            # TypeScript 型別檢查與 Vite 正式建置 (dist/)
npm run build:standalone # 建置並重新打包單檔離線版 ATC-Chibi.html
```

> 開發／測試網址參數：`?dev` 顯示「參數調校」與「不會失敗」並解鎖全部關卡；`?stage=2` 略過標題直接開始指定關卡（可組合：`?dev&stage=2`）。正式版不加參數時看不到這些。


- **預覽圖庫與飛機動畫**：在 `npm run dev` 啟動後開啟 `/sprites.html`，可檢視全數 53 項去背素材、實機動畫狀態與下載備援精靈圖表 `plane_sprites.png`。
- **線上部署**：Cloudflare 已連接本 repo，合併進 `main` 後會自動建置並部署至 https://atc-chibi.o-corp.workers.dev 。
- **免伺服器單檔試玩**：直接用瀏覽器開啟專案根目錄的 `ATC-Chibi.html` 即可立即遊玩。

## 重構回歸測試

拆分或改動模擬／場景程式時，可用下列腳本確認行為與畫面完全不變（先在改動前輸出基準檔，改動後再輸出並以 `cmp` 比對）：

```bash
node scripts/sim-regression.mjs /tmp/sim-before.json    # 固定亂數種子的無頭模擬（飛機狀態、分數、壓力、無線電、指令面板）
node scripts/render-regression.mjs /tmp/render-before.json  # 無頭 Chromium 逐圖層畫素雜湊（需安裝 playwright）
```
