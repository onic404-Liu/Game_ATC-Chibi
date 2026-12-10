// 壓力來源的顯示文字：結算回顧與 HUD 提示條共用。新增 StressSource 時在這裡補一筆即可。
import { StressSource } from './types';

export interface StressSourceInfo {
  label: string; // 結算回顧的完整名稱
  short: string; // HUD 提示條上的簡短原因
  advice: string; // 結算回顧的改善建議
  major: boolean; // 重大失誤：HUD 要震動；否則只做輕微提示
}

export const STRESS_INFO: Record<StressSource, StressSourceInfo> = {
  FORCED_GO_AROUND: {
    label: '被動重飛（跑道占用、間距不足等）',
    short: '被迫重飛',
    advice: '進場前先確認跑道已淨空、前後班機間距足夠，必要時先減速拉距。',
    major: true,
  },
  VOLUNTARY_GO_AROUND: {
    label: '主動重飛',
    short: '主動重飛',
    advice: '主動重飛會加壓力，盡量在放行進場前就判斷好順序。',
    major: true,
  },
  WAIT_HOLDING: {
    label: '空中盤旋等太久',
    short: '盤旋等太久',
    advice: '盤旋超過約 30 秒壓力就會上升，優先放行等最久的班機進場。',
    major: false,
  },
  WAIT_READY_DEP: {
    label: '整備完成後等太久沒推出',
    short: '等太久沒推出',
    advice: '整備完成的班機請盡快推出，同時也會騰出機門。',
    major: false,
  },
  WAIT_HOLD_SHORT: {
    label: '跑道頭等太久沒放行起飛',
    short: '等太久沒放行',
    advice: '等待點的班機超過約 28 秒會加壓，跑道淨空就放行起飛。',
    major: false,
  },
  WAIT_TAXI_ASSIGN: {
    label: '落地後等太久沒指定停機門',
    short: '等太久沒指定機門',
    advice: '落地的班機會停在滑行道等你指定停機門，超過約 15 秒會加壓，記得盡快點機門或用指令選單。',
    major: false,
  },
  TAILWIND_ABORT: {
    label: '順風起飛距離不足，中止起飛',
    short: '順風中止起飛',
    advice: '順風起飛要跑更長才飛得起來，可能被迫中止、占住跑道。看風向牌，改用逆風跑道起飛。',
    major: true,
  },
};
