/**
 * Blunder check on match_classic.ts games: for every move of Meruem, does it allow a win in one reply (the opponent mates or captures the marshal at once)
 * while some other legal move did not? Counts such one-move blunders and the earliest one per lost game.
 * blunders FILE.jsonl...
 */
import { readFileSync } from "node:fs";
import { Game, moveStr, parseMove, type Move } from "../src/gungi/engine/game";

/** true if, after move m by the side to move, the opponent has a reply that ends the game in its favour at once */
function allowsWinIn1(g: Game, m: Move): boolean {
  g.push(m);
  try {
    if (g.result() !== null) return false; // our move ended the game
    for (const r of g.moves()) {
      g.push(r);
      const res = g.result(); // for the side to move now = us
      g.pop();
      if (res !== null && res < 0) return true;
    }
    return false;
  } finally { g.pop(); }
}

let games = 0, lost = 0, moves = 0, blunders = 0, lostWithBlunder = 0, finalBlunder = 0;
for (const f of process.argv.slice(2)) {
  for (const line of readFileSync(f, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const x = JSON.parse(line), side = x.meruem === "white" ? 0 : 1, g = new Game(x.mode);
    games++;
    let first = -1, last = -1;
    for (let i = 0; i < x.played.length; i++) {
      const m = parseMove(x.played[i]);
      if (g.turn === side && !g.draft) {
        moves++;
        if (allowsWinIn1(g, m) && g.moves().some((a) => moveStr(a) !== x.played[i] && !allowsWinIn1(g, a))) {
          blunders++; if (first < 0) first = i; last = i;
        }
      }
      g.push(m);
    }
    if (x.score === 0) { lost++; if (first >= 0) lostWithBlunder++; if (last >= x.played.length - 3) finalBlunder++; }
  }
}
console.log(JSON.stringify({ games, lost, meruem_moves: moves, one_move_blunders: blunders, per_100_moves: +(100 * blunders / moves).toFixed(2), lost_games_with_a_blunder: lostWithBlunder, lost_games_decided_by_a_final_blunder: finalBlunder }));
