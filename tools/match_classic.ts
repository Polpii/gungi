/**
 * Meruem (ONNX network + Gumbel search, exactly as on the page) against the classic bot: an outside yardstick for Meruem Zero Gungi
 * (research_notes/GUNGI_ZERO_PLAN.md, phase 2h). The classic bot is the imitation teacher (level medium) and the page's strongest bot (hard).
 * match_classic MODEL.onnx OUT.jsonl GAMES SEED [level=medium] [sims=32] [mode=beginner] [shield=0|1: mate shield at the root] [mat=A: value = (1-A) * net + A * tanh(quiescence score / 6)]
 *   [veto=D: after the search, a move the classic depth-2 search scores more than D below its best is replaced by Meruem's next candidate within D, else by the classic best]
 * Game i (0-based) uses the random stream seeded with SEED * 1000 + i; Meruem plays White when i is even, Black when i is odd.
 * One JSON line per game: Meruem's colour, its score (1 win, 0.5 draw, 0 loss), the end reason, the moves.
 */
import { appendFileSync, readFileSync } from "node:fs";
import * as ort from "onnxruntime-web";
import { Game, moveStr, type ModeName } from "../src/gungi/engine/game";
import { classicMove, classicScores, draftMove, mkey, qscore, type Level } from "../src/gungi/ai/classic";
import { searchGumbel } from "../src/gungi/ai/mcts";

const [modelPath, out, n, seed] = [process.argv[2], process.argv[3], +process.argv[4], +process.argv[5]];
const kv = Object.fromEntries(process.argv.slice(6).map((a) => a.split("=")));
const level = (kv.level ?? "medium") as Level, sims = +(kv.sims ?? 32), mode = (kv.mode ?? "beginner") as ModeName, shield = kv.shield === "1", mat = +(kv.mat ?? 0), veto = kv.veto === undefined ? -1 : +kv.veto;

const mulberry = (s0: number) => { let s = s0 >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

async function main() {
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(modelPath)), { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
  const evaluate = async (pos: Game) => {
    const { sq, gl } = pos.encode();
    const o = await session.run({
      sq: new ort.Tensor("int64", BigInt64Array.from(sq, (v) => BigInt(v)), [1, 81, 3]),
      gl: new ort.Tensor("int64", BigInt64Array.from(gl, (v) => BigInt(v)), [1, 31]),
    });
    const v = o.value.data as Float32Array, mx = Math.max(v[0], v[1], v[2]);
    const e0 = Math.exp(v[0] - mx), e1 = Math.exp(v[1] - mx), e2 = Math.exp(v[2] - mx);
    const vn = (e0 - e2) / (e0 + e1 + e2);
    return { logits: o.policy.data as Float32Array, value: mat ? (1 - mat) * vn + mat * Math.tanh(Math.max(-60, Math.min(60, qscore(pos))) / 6) : vn };
  };
  const t0 = Date.now();
  let tot = 0;
  for (let i = 0; i < n; i++) {
    const rand = mulberry(seed * 1000 + i), side = i % 2, g = new Game(mode), played: string[] = [];
    let vetoes = 0;
    while (g.result() === null) {
      let m;
      if (g.turn === side) {
        if (g.draft) m = draftMove(g);
        else {
          const r = await searchGumbel(g, evaluate, { sims, m: 16, noise: true, rand, shield });
          m = r.move;
          if (veto >= 0) {
            const cs = classicScores(g, 2, 1500, veto);
            if (cs) {
              const sc = cs.scores;
              let top = -Infinity;
              for (const v of sc.values()) if (v > top) top = v;
              const ok = (mv: typeof m) => (sc.get(mkey(mv)) ?? -Infinity) >= top - veto;
              if (!ok(m)) {
                vetoes++;
                m = r.visits.map((x) => x.move).find(ok) ?? g.moves().find((mv) => sc.get(mkey(mv)) === top)!;
              }
            }
          }
        }
      }
      else m = classicMove(g, level, rand).move;
      played.push(moveStr(m)); g.push(m);
    }
    const r = g.result()!; // for the side to move now
    const score = ((g.turn === side ? r : -r) + 1) / 2;
    tot += score;
    appendFileSync(out, JSON.stringify({ model: modelPath, level, sims, shield, mat, veto, vetoes, mode, seed, i, meruem: side === 0 ? "white" : "black", score, end: g.endReason(), plies: played.length, played }) + "\n");
    console.log(`game ${i + 1}/${n}: meruem ${side === 0 ? "W" : "B"} score ${score}, ${played.length} plies, ${g.endReason()}, running ${(tot / (i + 1)).toFixed(3)}, ${((Date.now() - t0) / 1000 / (i + 1)).toFixed(0)} s/game`);
  }
}
main();
