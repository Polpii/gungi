/** diagnostic: hard (fixed depth from argv, no time limit) vs medium, printing hard's scores */
import { Game, moveStr } from "../src/gungi/engine/game";
import { classicMove, LEVELS } from "../src/gungi/ai/classic";
const depth = +(process.argv[2] ?? 3), games = +(process.argv[3] ?? 2);
LEVELS.hard = { ...LEVELS.hard, depth, ms: 600000 };
for (let i = 0; i < games; i++) {
  const hardWhite = i % 2 === 0;
  const g = new Game("beginner");
  let t = 0, n = 0;
  while (g.result() === null) {
    const hardTurn = (g.turn === 0) === hardWhite;
    const t0 = Date.now();
    const r = classicMove(g, hardTurn ? "hard" : "medium");
    if (hardTurn) { t += Date.now() - t0; n++; if (g.ply > 0 && g.ply % 20 < 2) console.log(`  ply ${g.ply} hard score ${r.score.toFixed(2)} depth ${r.depth} nodes ${r.nodes}`); }
    g.push(r.move);
  }
  const r = g.result()!;
  const winner = r === 0 ? -1 : r === 1 ? g.turn : 1 - g.turn;
  console.log(`game ${i + 1}: hard(depth ${depth}) as ${hardWhite ? "White" : "Black"}: ${winner === -1 ? "draw" : (winner === 0) === hardWhite ? "HARD WINS" : "medium wins"} (${g.endReason()}, ${g.ply} plies), hard avg ${(t / n / 1000).toFixed(1)} s/move`);
}
