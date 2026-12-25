/**
 * Learned evaluation for the classic alpha-beta search (Meruem Zero Gungi, phase 3).
 * Sparse features seen from the side to move (the board is rotated by 180 degrees when Black is to move):
 * piece x tier x square x own/opponent, the top piece of each tower, and the counts in hand. A small MLP turns them into
 * a score in the classic evaluation's units (a soldier is about 1).
 */
import { Game } from "../engine/game";
import { evaluate } from "./classic";

export const NFEAT = 81 * 3 * 14 * 2 + 81 * 14 * 2 + 14 * 5 * 2;
const TOP0 = 81 * 3 * 14 * 2, HAND0 = TOP0 + 81 * 14 * 2;

export function features(g: Game, side: number = g.turn): number[] {
  const f: number[] = [];
  for (let sq = 0; sq < 81; sq++) {
    const t = g.board[sq];
    if (!t.length) continue;
    const r = side === 0 ? sq : 80 - sq;
    for (let i = 0; i < t.length; i++) {
      const q = t[i], o = (q > 0) === (side === 0) ? 0 : 1, k = Math.abs(q) - 1;
      f.push(((r * 3 + i) * 14 + k) * 2 + o);
      if (i === t.length - 1) f.push(TOP0 + (r * 14 + k) * 2 + o);
    }
  }
  for (let k = 1; k < 15; k++) {
    f.push(HAND0 + ((k - 1) * 5 + Math.min(4, g.hand[side][k])) * 2);
    f.push(HAND0 + ((k - 1) * 5 + Math.min(4, g.hand[1 - side][k])) * 2 + 1);
  }
  return f;
}

export interface EvalNet { residual: boolean; H: number; H2: number; scale: number; W1: Float32Array; b1: Float32Array; W2: Float32Array; b2: Float32Array; w3: Float32Array; b3: number }

export function loadEvalNet(j: { residual?: boolean; H: number; H2: number; scale: number; W1: number[]; b1: number[]; W2: number[]; b2: number[]; w3: number[]; b3: number }): EvalNet {
  return { residual: !!j.residual, H: j.H, H2: j.H2, scale: j.scale, W1: Float32Array.from(j.W1), b1: Float32Array.from(j.b1), W2: Float32Array.from(j.W2), b2: Float32Array.from(j.b2), w3: Float32Array.from(j.w3), b3: j.b3 };
}

/** W1 is NFEAT x H (row per feature), W2 is H x H2; clipped ReLU on both hidden layers; output tanh, mapped back by scale * atanh */
/** residual nets add a learned correction (scale * raw output) to the hand-written evaluation */
export function evalNet(net: EvalNet, g: Game, side: number): number {
  if (net.residual) return evaluate(g, side) + net.scale * rawFeatures(net, features(g, side));
  return evalFeatures(net, features(g, side));
}

export function evalFeatures(net: EvalNet, idx: number[]): number {
  const t = Math.tanh(rawFeatures(net, idx));
  return net.scale * Math.atanh(Math.max(-0.999, Math.min(0.999, t)));
}

export function rawFeatures(net: EvalNet, idx: number[]): number {
  const { H, H2, W1, b1, W2, b2, w3 } = net;
  const h = new Float32Array(H);
  h.set(b1);
  for (const i of idx) { const o = i * H; for (let j = 0; j < H; j++) h[j] += W1[o + j]; }
  for (let j = 0; j < H; j++) h[j] = h[j] < 0 ? 0 : h[j] > 1 ? 1 : h[j];
  let y = net.b3;
  for (let k = 0; k < H2; k++) {
    let a = b2[k];
    for (let j = 0; j < H; j++) a += h[j] * W2[j * H2 + k];
    a = a < 0 ? 0 : a > 1 ? 1 : a;
    y += a * w3[k];
  }
  return y;
}
