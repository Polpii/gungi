/** Meruem (ONNX + Gumbel MCTS, as in the browser) against the classic bot or random, in Node with onnxruntime-web (wasm) */
import * as ort from "onnxruntime-web";
import { readFileSync } from "node:fs";
import { Game } from "../src/gungi/engine/game";
import { classicMove, type Level } from "../src/gungi/ai/classic";
import { searchGumbel } from "../src/gungi/ai/mcts";
const [opp, n, sims, model] = [process.argv[2] as Level | "random", +(process.argv[3] ?? 4), +(process.argv[4] ?? 32), process.argv[5] ?? "public/gungi/models/meruem_g6c41.int8.onnx"];
ort.env.wasm.numThreads = 1;
const s = await ort.InferenceSession.create(readFileSync(model));
const ev = async (g: Game) => {
  const { sq, gl } = g.encode();
  const out = await s.run({ sq: new ort.Tensor("int64", BigInt64Array.from(sq, (v) => BigInt(v)), [1, 81, 3]), gl: new ort.Tensor("int64", BigInt64Array.from(gl, (v) => BigInt(v)), [1, 31]) });
  const v = out.value.data as Float32Array, mx = Math.max(v[0], v[1], v[2]);
  const e = [0, 1, 2].map((i) => Math.exp(v[i] - mx));
  return { logits: out.policy.data as Float32Array, value: (e[0] - e[2]) / (e[0] + e[1] + e[2]) };
};
let w = 0, d = 0, l = 0;
for (let i = 0; i < n; i++) {
  const mWhite = i % 2 === 0, g = new Game("beginner");
  while (g.result() === null) {
    if ((g.turn === 0) === mWhite) g.push((await searchGumbel(g, ev, { sims, m: 16, noise: true })).move);
    else { const M = g.moves(); g.push(opp === "random" ? M[Math.floor(Math.random() * M.length)] : classicMove(g, opp).move); }
  }
  const r = g.result()!, winner = r === 0 ? -1 : r === 1 ? g.turn : 1 - g.turn;
  if (winner === -1) d++; else if ((winner === 0) === mWhite) w++; else l++;
  console.log(`game ${i + 1}: Meruem as ${mWhite ? "White" : "Black"} -> ${winner === -1 ? "draw" : (winner === 0) === mWhite ? "Meruem wins" : "opponent wins"} (${g.endReason()}, ${g.ply} plies)`);
}
console.log(`Meruem (${sims} sims) vs ${opp}: ${w}W ${d}D ${l}L`);
