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
  };
  for (const [cssVar, assetKey] of Object.entries(vars)) {
    root.setProperty(cssVar, `url("${ASSET_URLS[assetKey]}")`);
  }
}
