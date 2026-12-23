/**
 * Faithfulness check of the TypeScript engine against the Python engine's dump (verify/dump_python.py).
 * For every recorded position: same sorted legal moves (sha1 + count), same result, same leaf() value and tree moves,
 * same network encoding, same policy index for every legal move. Then the recorded move is played and the next
 * position checked. Any difference stops the run with the details.
 * Usage: npx tsx verify/verify.ts verify/out
 */
import { createHash } from "node:crypto";
import { createReadStream, readdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { Game, moveStr, parseMove, type ModeName } from "../src/gungi/engine/game";

const dir = process.argv[2] ?? "verify/out";
const h = (lines: string[]) => createHash("sha1").update(lines.join("\n")).digest("hex").slice(0, 16);
// Python sorts strings by code point; all move strings are ASCII, so the default JS sort matches
const sorted = (a: string[]) => a.slice().sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));

interface Probe { n: number; h: string; r: number | null; lv: number | null; ln: number; lh: string; eh: string; ih: string; moves?: string[] }
interface Rec { mode: ModeName; game: number; kind?: string; start?: { board: number[][]; hand: number[][]; turn: number }; pos: Probe[]; played: string[] }

const stats = { files: 0, games: 0, positions: 0, legalMoves: 0, treeMoves: 0, decisive: 0, draws: 0, losses_no_move: 0, betrayals: 0, captures: 0, drafts: 0, tier3: 0 };
const byMode: Record<string, { games: number; positions: number; moves: number }> = {};

function fail(rec: Rec, i: number, what: string, extra: unknown) {
  console.error(`MISMATCH in ${rec.kind ?? "game"} ${rec.mode} #${rec.game} at position ${i}: ${what}`);
  console.error(extra);
  process.exit(1);
}

function check(g: Game, p: Probe, rec: Rec, i: number) {
  const M = g.moves();
  const S = sorted(M.map(moveStr));
  if (M.length !== p.n || h(S) !== p.h) {
    const exp = p.moves ? new Set(p.moves) : null;
    fail(rec, i, `legal moves ${M.length} vs python ${p.n}`, exp ? { tsOnly: S.filter((s) => !exp.has(s)).slice(0, 10), pyOnly: p.moves!.filter((s) => !S.includes(s)).slice(0, 10) } : g.key());
  }
  const r = g.result();
  if (r !== p.r) fail(rec, i, `result ${r} vs python ${p.r}`, g.key());
  const [lv, LM] = g.leaf();
  if (lv !== p.lv || LM.length !== p.ln || h(sorted(LM.map(moveStr))) !== p.lh) fail(rec, i, `leaf ${lv}/${LM.length} vs python ${p.lv}/${p.ln}`, g.key());
  const { sq, gl } = g.encode();
  if (h([Array.from(sq).join(","), Array.from(gl).join(",")]) !== p.eh) fail(rec, i, "encode differs", g.key());
  if (h(sorted(M.map((m) => `${moveStr(m)}:${g.index(m)}`))) !== p.ih) fail(rec, i, "policy indices differ", g.key());
  stats.positions++; stats.legalMoves += M.length; stats.treeMoves += LM.length;
  for (const m of M) {
    if ((m.k === "m" && m.mode === 3) || (m.k === "d" && m.betray)) stats.betrayals++;
    if (m.k === "m" && m.mode === 1) stats.captures++;
    if (m.k === "m" && g.board[m.from].length === 3) stats.tier3++;
  }
  if (g.draft) stats.drafts++;
  if (r !== null) { if (r === 0) stats.draws++; else stats.decisive++; if (r === -1 && g.winner === null) stats.losses_no_move++; }
  return M;
}

async function run(file: string) {
  stats.files++;
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    const rec: Rec = JSON.parse(line);
    const g = rec.start ? Game.fromState({ mode: rec.mode, ...rec.start }) : new Game(rec.mode);
    const bm = (byMode[rec.kind ? `${rec.mode}/${rec.kind}` : rec.mode] ??= { games: 0, positions: 0, moves: 0 });
    bm.games++;
    rec.pos.forEach((p, i) => {
      const M = check(g, p, rec, i);
      bm.positions++; bm.moves += M.length;
      if (i < rec.played.length) {
        const s = rec.played[i];
        if (!M.some((m) => moveStr(m) === s)) fail(rec, i, `played move ${s} not legal in TS`, g.key());
        g.push(parseMove(s));
      }
    });
    if (rec.played.length !== rec.pos.length - 1 && rec.played.length !== rec.pos.length) fail(rec, -1, "record shape", rec.played.length);
    stats.games++;
  }
}

const t0 = Date.now();
const files = readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort();
for (const f of files) {
  await run(join(dir, f));
  console.log(`${f}: ok`, JSON.stringify(stats));
}
console.log("\nper mode:");
for (const [k, v] of Object.entries(byMode)) console.log(`  ${k.padEnd(24)} starts ${String(v.games).padStart(6)}  positions ${String(v.positions).padStart(8)}  legal moves ${v.moves}`);
console.log(`\nALL OK in ${((Date.now() - t0) / 1000).toFixed(0)} s`, JSON.stringify(stats));
