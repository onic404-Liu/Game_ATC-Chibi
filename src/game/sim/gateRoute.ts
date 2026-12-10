// 班機到指定機門的滑行路線：實際執行與地圖預覽共用同一個算法。
import { planGroundRoute, RUNWAY_EXIT_WAIT_NODE } from '../map';
import { Flight, GateId } from '../types';

export interface GateRoute {
  /** 節點 id，依行進順序；不含班機目前已經過的節點。 */
  nodes: string[];
  /** true：從班機目前位置出發；false：班機還在空中／落地滾行，從跑道出口等待點開始。 */
  fromPlane: boolean;
}

/** 依班機目前所在位置，算出到機門的滑行路線；班機還不在地面也不知道跑道時回傳 null。 */
export function gateRouteFor(f: Flight, gate: GateId, via: string[] = []): GateRoute | null {
  switch (f.phase) {
    case 'TAXI_IN':
    case 'TAXI_WAIT': {
      const next = f.taxiPath[0];
      if (next) return { nodes: planGroundRoute(next, gate, via), fromPlane: true };
      if (f.currentTaxiNode) return { nodes: planGroundRoute(f.currentTaxiNode, gate, via).slice(1), fromPlane: true };
      return null;
    }
    case 'APPROACH':
    case 'FINAL':
    case 'LANDING_ROLL':
      return { nodes: planGroundRoute(RUNWAY_EXIT_WAIT_NODE[f.assignedRunway], gate, via), fromPlane: false };
    default:
      return null;
  }
}
