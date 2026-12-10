export const ASSET_URLS = {
  bg_ocean: 'assets/bg_ocean.jpg',
  island_airport: 'assets/island_airport.png',

  prop_control_tower: 'assets/prop_control_tower.png',
  prop_beacon_tower: 'assets/prop_beacon_tower.png',
  prop_trees: 'assets/prop_trees.png',
  prop_bush: 'assets/prop_bush.png',
  prop_windsock: 'assets/prop_windsock.png',
  prop_service_cart: 'assets/prop_service_cart.png',
  prop_jetbridge: 'assets/prop_jetbridge.png',
  prop_tugboat: 'assets/prop_tugboat.png',
  prop_ferry: 'assets/prop_ferry.png',

  plane_CRN_DH8B: 'assets/plane_CRN_DH8B.png',
  plane_CRN_B737: 'assets/plane_CRN_B737.png',
  plane_CRN_B777: 'assets/plane_CRN_B777.png',
  plane_BLU_DH8B: 'assets/plane_BLU_DH8B.png',
  plane_BLU_B737: 'assets/plane_BLU_B737.png',
  plane_BLU_B777: 'assets/plane_BLU_B777.png',
  plane_GRN_DH8B: 'assets/plane_GRN_DH8B.png',
  plane_GRN_B737: 'assets/plane_GRN_B737.png',
  plane_GRN_B777: 'assets/plane_GRN_B777.png',
  plane_RBW_DH8B: 'assets/plane_RBW_DH8B.png',
  plane_RBW_B737: 'assets/plane_RBW_B737.png',
  plane_RBW_B777: 'assets/plane_RBW_B777.png',
  plane_vip: 'assets/plane_vip.png',
  plane_sos: 'assets/plane_sos.png',

  vfx_thundercloud: 'assets/vfx_thundercloud.png',
  vfx_cloud_lg: 'assets/vfx_cloud_lg.png',
  vfx_cloud_sm: 'assets/vfx_cloud_sm.png',
  vfx_smoke_puff: 'assets/vfx_smoke_puff.png',
  vfx_select_ring: 'assets/vfx_select_ring.png',
  vfx_sweat: 'assets/vfx_sweat.png',
  vfx_star_burst: 'assets/vfx_star_burst.png',

  cat_normal: 'assets/cat_normal.png',
  cat_happy: 'assets/cat_happy.png',
  cat_alert: 'assets/cat_alert.png',
  cat_victory: 'assets/cat_victory.png',

  ui_wood_plaque: 'assets/ui_wood_plaque.png',
  ui_radar_bezel: 'assets/ui_radar_bezel.png',
  ui_combo_ribbon: 'assets/ui_combo_ribbon.png',
  ui_btn_pause: 'assets/ui_btn_pause.png',
  ui_btn_restart: 'assets/ui_btn_restart.png',
  ui_btn_speed: 'assets/ui_btn_speed.png',
  ui_btn_audio: 'assets/ui_btn_audio.png',
  ui_btn_help: 'assets/ui_btn_help.png',
  ui_stress_happy: 'assets/ui_stress_happy.png',
  ui_stress_sweat: 'assets/ui_stress_sweat.png',
  ui_stress_angry: 'assets/ui_stress_angry.png',
  ui_starry_panel: 'assets/ui_starry_panel.png',
  ui_cmd_green: 'assets/ui_cmd_green.png',
  ui_cmd_red: 'assets/ui_cmd_red.png',
  ui_cmd_blue: 'assets/ui_cmd_blue.png',
  ui_cmd_slate: 'assets/ui_cmd_slate.png',
  ui_cat_bubble: 'assets/ui_cat_bubble.png',
  plane_vip_crown: 'assets/plane_vip_crown.png',
  vfx_crown: 'assets/vfx_crown.png',
  vfx_sos_siren: 'assets/vfx_sos_siren.png',
  vfx_gear: 'assets/vfx_gear.png',
  vfx_prop_blur: 'assets/vfx_prop_blur.png',
  face_sleepy: 'assets/face_sleepy.png',
  face_worried: 'assets/face_worried.png',
  face_surprised: 'assets/face_surprised.png',
  face_happy: 'assets/face_happy.png',
  ui_star_full: 'assets/ui_star_full.png',
  ui_star_empty: 'assets/ui_star_empty.png',
  ui_trophy: 'assets/ui_trophy.png',
  ui_seal: 'assets/ui_seal.png',
  ui_title_banner: 'assets/ui_title_banner.png',
  ui_strip_CRN: 'assets/ui_strip_CRN.png',
  ui_strip_BLU: 'assets/ui_strip_BLU.png',
  ui_strip_GRN: 'assets/ui_strip_GRN.png',
  ui_strip_RBW: 'assets/ui_strip_RBW.png',
  ui_gate_CRN: 'assets/ui_gate_CRN.png',
  ui_gate_BLU: 'assets/ui_gate_BLU.png',
  ui_gate_GRN: 'assets/ui_gate_GRN.png',
  ui_gate_RBW: 'assets/ui_gate_RBW.png',
  ui_wind_pill: 'assets/ui_wind_pill.png',
  ui_radio_box: 'assets/ui_radio_box.png',
  ui_btn_zoom: 'assets/ui_btn_zoom.png',
  ui_btn_play: 'assets/ui_btn_play.png',
  ui_btn_bell: 'assets/ui_btn_bell.png',
  ui_btn_mute: 'assets/ui_btn_mute.png',
  ui_cmd_gold: 'assets/ui_cmd_gold.png',
} as const;

export type AssetKey = keyof typeof ASSET_URLS;

const CANVAS_ASSET_KEYS: AssetKey[] = [
  'bg_ocean',
  'island_airport',
  'prop_control_tower',
  'prop_beacon_tower',
  'prop_trees',
  'prop_bush',
  'prop_windsock',
  'prop_service_cart',
  'prop_jetbridge',
  'prop_tugboat',
  'prop_ferry',
  'plane_CRN_DH8B',
  'plane_CRN_B737',
  'plane_CRN_B777',
  'plane_BLU_DH8B',
  'plane_BLU_B737',
  'plane_BLU_B777',
  'plane_GRN_DH8B',
  'plane_GRN_B737',
  'plane_GRN_B777',
  'plane_RBW_DH8B',
  'plane_RBW_B737',
  'plane_RBW_B777',
  'plane_vip',
  'plane_sos',
  'vfx_thundercloud',
  'vfx_cloud_lg',
  'vfx_cloud_sm',
  'vfx_smoke_puff',
  'vfx_select_ring',
  'vfx_sweat',
  'vfx_star_burst',
  'plane_vip_crown',
  'vfx_crown',
  'vfx_sos_siren',
  'vfx_gear',
  'vfx_prop_blur',
  'face_sleepy',
  'face_worried',
  'face_surprised',
  'face_happy',
];

export class AssetBank {
  private images = new Map<AssetKey, HTMLImageElement>();
  private loadingStarted = false;

  public preloadCanvasAssets(): void {
    if (this.loadingStarted || typeof Image === 'undefined') return;
    this.loadingStarted = true;
    for (const key of CANVAS_ASSET_KEYS) {
      this.ensureLoaded(key);
    }
  }

  private ensureLoaded(key: AssetKey): HTMLImageElement | null {
    if (typeof Image === 'undefined') return null;
    let img = this.images.get(key);
    if (!img) {
      img = new Image();
      img.src = ASSET_URLS[key];
      this.images.set(key, img);
    }
    return img;
  }

  public get(key: AssetKey): HTMLImageElement | null {
    this.preloadCanvasAssets();
    const img = this.ensureLoaded(key);
    if (!img || !img.complete || img.naturalWidth === 0) return null;
    return img;
  }
}

export const assets = new AssetBank();

export function applyUiAssetCssVars(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  const vars: Record<string, AssetKey> = {
    '--img-wood-plaque': 'ui_wood_plaque',
    '--img-radar-bezel': 'ui_radar_bezel',
    '--img-combo-ribbon': 'ui_combo_ribbon',
    '--img-btn-pause': 'ui_btn_pause',
    '--img-btn-restart': 'ui_btn_restart',
    '--img-btn-speed': 'ui_btn_speed',
    '--img-btn-audio': 'ui_btn_audio',
    '--img-btn-help': 'ui_btn_help',
    '--img-starry-panel': 'ui_starry_panel',
    '--img-cmd-green': 'ui_cmd_green',
    '--img-cmd-red': 'ui_cmd_red',
    '--img-cmd-blue': 'ui_cmd_blue',
    '--img-cmd-slate': 'ui_cmd_slate',
    '--img-cat-bubble': 'ui_cat_bubble',
    '--img-strip-CRN': 'ui_strip_CRN',
    '--img-strip-BLU': 'ui_strip_BLU',
    '--img-strip-GRN': 'ui_strip_GRN',
    '--img-strip-RBW': 'ui_strip_RBW',
    '--img-gate-CRN': 'ui_gate_CRN',
    '--img-gate-BLU': 'ui_gate_BLU',
    '--img-gate-GRN': 'ui_gate_GRN',
    '--img-gate-RBW': 'ui_gate_RBW',
    '--img-wind-pill': 'ui_wind_pill',
    '--img-radio-box': 'ui_radio_box',
    '--img-btn-zoom': 'ui_btn_zoom',
    '--img-btn-play': 'ui_btn_play',
    '--img-btn-bell': 'ui_btn_bell',
    '--img-btn-mute': 'ui_btn_mute',
    '--img-cmd-gold': 'ui_cmd_gold',
    '--img-star-full': 'ui_star_full',
    '--img-star-empty': 'ui_star_empty',
    '--img-trophy': 'ui_trophy',
    '--img-seal': 'ui_seal',
    '--img-title-banner': 'ui_title_banner',
  };
  for (const [cssVar, assetKey] of Object.entries(vars)) {
    // 自訂屬性裡的相對 url() 會以「樣式表」為基準（正式版是 /assets/index-*.css，
    // 結果變成 /assets/assets/...），因此改用相對於頁面的絕對網址。
    root.setProperty(cssVar, `url("${new URL(ASSET_URLS[assetKey], document.baseURI).href}")`);
  }
}
