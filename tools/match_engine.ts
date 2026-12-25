/**
 * Phase 3: alpha-beta engine against alpha-beta engine, each with the hand-written or a learned evaluation.
 * match_engine OUT.jsonl GAMES SEED A B [mode=beginner]
 * A and B are player specs: "level=medium", "level=hard", or "depth=2,ms=1500,noise=0[,net=PATH.json]".
 * Game i (0-based) uses the random stream seeded with SEED * 1000 + i; A plays White when i is even, Black when i is odd.
 * One JSON line per game: A's colour, A's score (1 win, 0.5 draw, 0 loss), the end reason, the moves.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { Game, moveStr, type ModeName } from "../src/gungi/engine/game";
import { classicMove, draftMove, setLeafEval, type Level, type LevelSpec } from "../src/gungi/ai/classic";
import { evalNet, loadEvalNet } from "../src/gungi/ai/evalnet";

const [out, n, seed, specA, specB] = [process.argv[2], +process.argv[3], +process.argv[4], process.argv[5], process.argv[6]];
const kv = Object.fromEntries(process.argv.slice(7).map((a) => a.split("=")));
const mode = (kv.mode ?? "beginner") as ModeName;
const mulberry = (s0: number) => { let s = s0 >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

interface Player { level: Level | LevelSpec; leaf: ((g: Game, side: number) => number) | null }
function player(spec: string): Player {
  const o = Object.fromEntries(spec.split(",").map((a) => a.split("=")));
  if (o.level) return { level: o.level as Level, leaf: null };
  const net = o.net ? loadEvalNet(JSON.parse(readFileSync(o.net, "utf8"))) : null;
  return { level: { depth: +(o.depth ?? 2), ms: +(o.ms ?? 1500), noise: +(o.noise ?? 0) }, leaf: net ? (g, side) => evalNet(net, g, side) : null };
}
const P = [player(specA), player(specB)];

const t0 = Date.now();
let tot = 0;
for (let i = 0; i < n; i++) {
  const rand = mulberry(seed * 1000 + i), aSide = i % 2, g = new Game(mode), played: string[] = [];
  while (g.result() === null) {
    const p = P[g.turn === aSide ? 0 : 1];
    let m;
    if (g.draft) m = draftMove(g, rand);
    else { setLeafEval(p.leaf); m = classicMove(g, p.level, rand).move; }
    played.push(moveStr(m)); g.push(m);
  }
  const r = g.result()!; // for the side to move now
  const score = ((g.turn === aSide ? r : -r) + 1) / 2;
  tot += score;
  appendFileSync(out, JSON.stringify({ A: specA, B: specB, mode, seed, i, a: aSide === 0 ? "white" : "black", score, end: g.endReason(), plies: played.length, played }) + "\n");
  console.log(`game ${i + 1}/${n}: A ${aSide === 0 ? "W" : "B"} score ${score}, ${played.length} plies, ${g.endReason()}, running ${(tot / (i + 1)).toFixed(3)}, ${((Date.now() - t0) / 1000 / (i + 1)).toFixed(0)} s/game`);
}
