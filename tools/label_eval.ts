/**
 * Phase 3a data: replay recorded games (match_classic JSON lines) and label each new position with the classic search score
 * at a fixed depth, from the side to move. One line per position: score <TAB> hand-written evaluation <TAB> quiescence score <TAB> game result for the side to move (1, 0, -1) <TAB> feature indices (src/gungi/ai/evalnet.ts).
 * label_eval OUT.tsv DEPTH SHARD NSHARDS FILE.jsonl|DIR...   (a directory means every .jsonl below it, sorted; positions are split across shards by a hash of the position key)
 * With LABEL_NET=PATH.json in the environment, the search uses that learned evaluation at its leaves (phase 3c).
 * With LABEL_MS=N, each position's search stops after N ms and keeps the deepest finished depth (default: no limit).
 */
import { appendFileSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Game, parseMove, type ModeName } from "../src/gungi/engine/game";
import { classicScores, evaluate, qscore, setLeafEval } from "../src/gungi/ai/classic";
import { evalNet, features, loadEvalNet } from "../src/gungi/ai/evalnet";

const [out, depth, shard, nsh] = [process.argv[2], +process.argv[3], +process.argv[4], +process.argv[5]];
const expand = (p: string): string[] => statSync(p).isDirectory() ? readdirSync(p).sort().flatMap((q) => expand(join(p, q))) : p.endsWith(".jsonl") ? [p] : [];
const files = process.argv.slice(6).flatMap(expand);
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
if (process.env.LABEL_NET) { const net = loadEvalNet(JSON.parse(readFileSync(process.env.LABEL_NET, "utf8"))); setLeafEval((g, side) => evalNet(net, g, side)); }
const seen = new Set<string>();
let n = 0, buf: string[] = [];
const t0 = Date.now();
for (const f of files) {
  for (const line of readFileSync(f, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const x = JSON.parse(line);
    const g = new Game((x.mode ?? "beginner") as ModeName);
    // White's result: match_engine lines name A's colour (a), match_classic lines name Meruem's colour (meruem); score is that player's
    const col = x.a ?? x.meruem;
    const zWhite = col === undefined ? 0 : 2 * (col === "white" ? x.score : 1 - x.score) - 1;
    for (const s of x.played as string[]) {
      if (g.result() !== null) break;
      if (!g.draft) {
        const k = g.key();
        if (!seen.has(k) && hash(k) % nsh === shard) {
          seen.add(k);
          const cs = classicScores(g, depth, +(process.env.LABEL_MS ?? 1e9), 0);
          if (cs) {
            let top = -Infinity;
            for (const v of cs.scores.values()) if (v > top) top = v;
            const sc = Math.max(-50, Math.min(50, top));
            buf.push(sc.toFixed(3) + "\t" + evaluate(g, g.turn).toFixed(3) + "\t" + Math.max(-50, Math.min(50, qscore(g))).toFixed(3) + "\t" + (g.turn === 0 ? zWhite : -zWhite) + "\t" + features(g).join(" "));
            n++;
            if (buf.length >= 200) { appendFileSync(out, buf.join("\n") + "\n"); buf = []; console.log(`${n} positions, ${((Date.now() - t0) / n).toFixed(0)} ms each`); }
          }
        }
      }
      g.push(parseMove(s));
    }
  }
}
if (buf.length) appendFileSync(out, buf.join("\n") + "\n");
console.log(`done ${n} positions`);
