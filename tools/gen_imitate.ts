/**
 * Imitation games for Meruem's warm start (phase 2f, research_notes/GUNGI_ZERO_PLAN.md): the classic bot plays itself.
 * gen_imitate OUT.jsonl GAMES SEED [level=medium] [eps=0.1] [mode=beginner]
 * One JSON line per game: the moves played, the bot's choice at every position (the training target), the result for White.
 * With probability eps (eps_open in the first OPEN plies) a random legal move is played instead of the bot's choice (more varied positions); the target stays the bot's choice.
 * Positions, network inputs and move indices are rebuilt in Python by imitate_data.py with the training engine (gungigame.py), which also checks every move.
 */
import { appendFileSync } from "node:fs";
import { Game, moveStr, type ModeName } from "../src/gungi/engine/game";
import { classicMove, type Level } from "../src/gungi/ai/classic";

const [out, n, seed] = [process.argv[2], +process.argv[3], +process.argv[4]];
const kv = Object.fromEntries(process.argv.slice(5).map((a) => a.split("=")));
const level = (kv.level ?? "medium") as Level, eps = +(kv.eps ?? 0.1), mode = (kv.mode ?? "beginner") as ModeName;
const open = +(kv.open ?? 12), epsOpen = +(kv.eps_open ?? 0.5); // more random moves in the first OPEN plies: varied openings

let s = seed >>> 0; // mulberry32
const rand = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const t0 = Date.now();
for (let i = 0; i < n; i++) {
  const g = new Game(mode), played: string[] = [], target: string[] = [];
  while (g.result() === null) {
    const M = g.moves();
    const best = classicMove(g, level, rand).move;
    const m = rand() < (g.ply < open ? epsOpen : eps) ? M[Math.floor(rand() * M.length)] : best;
    target.push(moveStr(best)); played.push(moveStr(m));
    g.push(m);
  }
  const r = g.result()!; // for the side to move now
  const rw = g.turn === 0 ? r : -r;
  appendFileSync(out, JSON.stringify({ mode, level, eps, open, eps_open: epsOpen, played, target, result_white: rw, end: g.endReason() }) + "\n");
  console.log(`game ${i + 1}/${n}: ${played.length} plies, white ${rw}, ${g.endReason()}, ${((Date.now() - t0) / 1000 / (i + 1)).toFixed(0)} s/game`);
}
