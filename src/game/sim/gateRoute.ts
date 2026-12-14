// 班機到指定機門的滑行路線：實際執行與地圖預覽共用同一個算法。
import { planGroundRoute, planRouteAhead, RUNWAY_EXIT_WAIT_NODE } from '../map';
import { Flight, GateId } from '../types';
import { isValidGateRoute } from './routeEdit';

export interface GateRoute {
  /** 節點 id，依行進順序；不含班機目前已經過的節點。 */
  nodes: string[];
  /** true：從班機目前位置出發；false：班機還在空中／落地滾行，從跑道出口等待點開始。 */
  fromPlane: boolean;
  /** 班機剛經過的節點（fromPlane 時用來判斷第一個節點能不能分岔）；其他情況為 null。 */
  prev: string | null;
}

/** 依班機目前所在位置，算出到機門的滑行路線（玩家改過就用玩家的）；班機還不在地面也不知道跑道時回傳 null。 */
export function gateRouteFor(f: Flight, gate: GateId, via: string[] = []): GateRoute | null {
  const mine = f.assignedGate === gate;
  switch (f.phase) {
    case 'TAXI_IN':
    case 'TAXI_WAIT': {
      const next = f.taxiPath[0];
      if (next) {
        if (mine && f.taxiPath[f.taxiPath.length - 1] === gate && isValidGateRoute(f.taxiPath, gate)) {
          return { nodes: [...f.taxiPath], fromPlane: true, prev: f.currentTaxiNode };
        }
        return { nodes: planRouteAhead(next, f.currentTaxiNode, gate, via), fromPlane: true, prev: f.currentTaxiNode };
      }
      if (f.currentTaxiNode) return { nodes: planGroundRoute(f.currentTaxiNode, gate, via).slice(1), fromPlane: true, prev: f.currentTaxiNode };
      return null;
    }
    case 'APPROACH':
    case 'FINAL':
    case 'LANDING_ROLL': {
      if (mine && f.gateRoute && isValidGateRoute(f.gateRoute, gate)) return { nodes: [...f.gateRoute], fromPlane: false, prev: null };
      return { nodes: planGroundRoute(RUNWAY_EXIT_WAIT_NODE[f.assignedRunway], gate, via), fromPlane: false, prev: null };
    }
    default:
      return null;
  }
}
