/** mini-match between two classic-bot levels (colours alternate); prints the score of A */
import { Game } from "../src/gungi/engine/game";
import { classicMove, type Level } from "../src/gungi/ai/classic";
const [mode, A, B, n] = process.argv.slice(2) as ["beginner" | "advanced", Level | "random", Level | "random", string];
let score = 0, w = 0, d = 0, l = 0;
for (let i = 0; i < +n; i++) {
  const aWhite = i % 2 === 0;
  const g = new Game(mode);
  while (g.result() === null) {
    const who = (g.turn === 0) === aWhite ? A : B;
    const M = g.moves();
    g.push(who === "random" ? M[Math.floor(Math.random() * M.length)] : classicMove(g, who).move);
  }
  const r = g.result()!;
  const winner = r === 0 ? -1 : r === 1 ? g.turn : 1 - g.turn;
  const aSide = aWhite ? 0 : 1;
  if (winner === -1) { d++; score += 0.5; } else if (winner === aSide) { w++; score += 1; } else l++;
  console.log(`game ${i + 1}: A as ${aWhite ? "White" : "Black"} -> ${winner === -1 ? "draw" : winner === aSide ? "A wins" : "B wins"} (${g.endReason()}, ${g.ply} plies)`);
}
console.log(`${A} vs ${B} (${mode}): ${w}W ${d}D ${l}L, score ${(score / +n).toFixed(2)}`);
