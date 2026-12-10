// ICAO 風格無線電用語：呼號與跑道的念法。
import { AirlineCode } from '../types';

const TELEPHONY: Record<AirlineCode, string> = {
  CRN: 'Crown',
  BLU: 'Blue',
  GRN: 'Green',
  RBW: 'Rainbow',
};

const DIGIT_WORDS: Record<string, string> = {
  '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four',
  '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'niner',
};

export function spokenDigits(digits: string): string {
  return digits.split('').map((d) => DIGIT_WORDS[d] ?? d).join(' ');
}

/** CRN214 → "Crown two one four"。 */
export function spokenCallsign(callsign: string): string {
  const code = callsign.slice(0, 3) as AirlineCode;
  const name = TELEPHONY[code];
  if (!name) return callsign;
  return `${name} ${spokenDigits(callsign.slice(3))}`;
}

/** "09" → "zero niner"。 */
export function spokenRunway(runway: string): string {
  return spokenDigits(runway);
}

/** 風向風速：090°/8kt → "wind zero niner zero, eight knots"。 */
export function spokenWind(directionDeg: number, speedKt: number): string {
  return `wind ${spokenDigits(String(((Math.round(directionDeg) + 359) % 360) + 1).padStart(3, '0'))} at ${speedKt}`;
}
