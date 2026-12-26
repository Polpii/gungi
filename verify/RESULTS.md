# Faithfulness check: TypeScript engine vs the Python engine

Source of truth: our Python engine `gungigame.py`, win-in-one flag on (as in training). The Python engine and the
self-play training code live in a separate private research repository and are not part of this repo.
Port: `src/gungi/engine/game.ts`.

Method (`verify/dump_python.py`, then `verify/verify.ts`):
- Python plays random games with a fixed seed (2025) in all four rule sets, and builds random special positions
  (generators from our `check_gungi.py`: wild towers, tall towers of 2-3, Tactician betrayal set-ups, near-mate positions),
  each followed by up to 11 random moves.
- At every position Python writes: the sorted legal moves (sha1 + count), `result()`, the search-tree view `leaf()`
  (value + sorted rulebook moves), the network input `encode()`, and the policy index of every legal move.
- TypeScript replays every game from its start, computes the same five things at every position and stops at the first difference.

Run: `python verify/dump_python.py <PATH_TO_PYTHON_CODE> verify/out 750 1000 2025` (28 min on 14 processes), then `npm run verify` (15 min).

## Result: ALL OK, zero differences

| | count |
|---|---|
| random games | 3,000 (750 per rule set: intro, beginner, intermediate, advanced) |
| special start positions | 12,000 (1,000 per kind x 4 kinds x 3 rule sets) |
| positions checked | 1,261,641 |
| legal moves compared | 100,666,859 |
| search-tree (rulebook) moves compared | 106,940,258 |
| positions in the draft (setup) phase | 69,026 |
| betrayal moves among the legal moves | 33,336 |
| moves from the top of a 3-high tower | 691,213 |
| games ended (decisive / drawn) | 2,655 / 2,302 |

Per rule set (positions / legal moves): advanced 311,643 / 23.1 M; beginner 254,764 / 15.4 M; intermediate 311,590 / 22.5 M;
intro 258,247 / 14.7 M; special positions 125,397 / 23.0 M.

The network input and the move indices also match at every position, so a model trained by the Python loop sees exactly
the same input in the browser. The ONNX export itself was checked against PyTorch on real positions
(fp32: max policy logit difference 2.5e-5; int8, the default in the browser: same top legal move on 15 of 18 test positions, mean KL 0.009 on the legal moves, mean value difference 0.013).
