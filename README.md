# Gungi in the browser

The board game from *Hunter × Hunter*, as a static React + TypeScript component set: a rules engine, a polished game
interface (same-screen play, Meruem, a classic bot), and visual rules for beginners. Built to drop into a Next.js App Router page;
see **HANDOFF.md** for the integration, the model file and the sizes.

```
npm install
npm run dev        # Vite demo on http://localhost:5173
npm run typecheck
npm run verify     # faithfulness check (needs the Python dump in verify/out, see verify/RESULTS.md)
```

## Rules engine and its check

`src/gungi/engine/game.ts` is a line-by-line port of our Python engine (`gungigame.py`;
the Python reference engine (gungigame.py) and the self-play training code live in a separate private research repository and are not part of this repo),
for all four rule sets (intro, beginner, intermediate, advanced). It was checked against the Python engine on 3,000 random games
and 12,000 special positions: 1,261,641 positions, 100.7 million legal moves, zero differences in legal moves, results,
search-tree moves, network input and move indices. Details: `verify/RESULTS.md`.

## Opponents

- **Meruem**: our AlphaZero-style network (transformer, d=256, 6 layers, 8 heads, win/draw/loss value head),
  exported to ONNX (`tools/export_onnx.py`, int8 by default) and run with onnxruntime-web in a Web Worker. The search is a port of
  our `search_gumbel` (Gumbel root, PUCT below), 16 / 32 / 64 simulations. The model file is swappable (`public/gungi/models/meruem.json`).
- **Classic bot**: our own alpha-beta search (iterative deepening, killer moves, capture quiescence; material, hand, advancement and
  mobility), three levels. It is not a known engine.

Short strength checks (Beginner rules, colours alternating, `verify/match_classic.ts` and `verify/match_meruem.ts`):
Easy vs random 6-0; Medium vs Easy 8-0; Hard vs Medium 4 wins, 1 draw, 0 losses (5 games);
Meruem (gungi7 generation 9, 32 simulations): 38 wins, 3 draws, 1 loss against Easy (42 games) and 63 wins, 9 draws, 26 losses against Medium (98 games). A larger test against Medium in the native engine gave a smaller lead: 201 wins, 51 draws, 148 losses (400 games). The previous version (gungi7 generation 4) scored 40-2-0 and 45-8-45 (wins-draws-losses) in page conditions; in 400 direct games at 32 simulations (native engine), generation 9 won 247, drew 53 and lost 100 against it; the first one (generation 2) lost all 20 games against Easy. Newer checkpoints drop in (HANDOFF.md).

### Why there is no "known open-source Gungi bot"

A search for permissively licensed Gungi engines found one AI: **Komugi** (MIT, C++, alpha-beta + optional NNUE,
https://github.com/dffge552/komugi-gungi-engine, a few stars). Reading its source showed rule differences from the official rules
our engine follows, for example: betrayal swaps only the enemy pieces of one type (the rules: all enemy pieces, all or nothing);
covered pieces count for the drop limit (the rules: only top pieces); a fixed start that is neither Beginner nor Advanced (Beginner
board with the Advanced hand), no setup phase, and towers of 3 hard-coded. It would play by different rules, so it was not integrated.
The other permissive projects have no AI: gungi.js (MIT, https://github.com/jwyce/gungi.js, "everything but the AI") and gungi.io
(Apache-2.0, https://github.com/jwyce/gungi.io, an online board built on it). ligungi has an AI but is AGPL; it was not read, run or used.

## Licences

Our code is released under the MIT licence (see `LICENSE`).
Third-party: onnxruntime-web (MIT), React (MIT); see `THIRD_PARTY_NOTICES.md`.
