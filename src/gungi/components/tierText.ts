import { INF, JUMPS, RAYS } from "../engine/game";

/** one line on what standing higher changes for a piece type, in plain words */
export function tierNote(type: number, t: number): string {
  if (t <= 1) return "";
  const short = RAYS[type].some(([, b]) => b !== INF);
  const unlock = (JUMPS[type] ?? []).filter(([, , lo]) => lo === t);
  const bits: string[] = [];
  if (short) bits.push(`its short moves reach ${t - 1} farther`);
  if (unlock.length) bits.push(`it unlocks ${unlock.length > 1 ? "longer jumps" : "a longer jump"}`);
  bits.push(`it can take towers up to ${t} high`);
  return `On tier ${t}: ${bits.join(", ")}.`;
}
