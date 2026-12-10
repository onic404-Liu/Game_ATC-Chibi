/** 固定設計尺寸舞台的等比縮放：依視窗大小設定 --stage-scale，上下或左右留邊。 */
export const STAGE_WIDTH = 1680;
export const STAGE_HEIGHT = 900;

export function installStageScale(stage: HTMLElement): void {
  const apply = (): void => {
    const vv = window.visualViewport;
    const w = vv?.width ?? window.innerWidth;
    const h = vv?.height ?? window.innerHeight;
    const scale = Math.min(w / STAGE_WIDTH, h / STAGE_HEIGHT);
    stage.style.setProperty('--stage-scale', String(Math.max(0.1, scale)));
  };
  apply();
  window.addEventListener('resize', apply);
  window.visualViewport?.addEventListener('resize', apply);
}
