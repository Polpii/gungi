# Handoff: Gungi project page for the portfolio

For the portfolio session (Next.js 16, App Router, Tailwind v4, on Vercel).
Everything runs in the browser. No server, no API route and no environment variable are needed.

## What it is

One React component, `GungiApp`, with two tabs:
- **Play**: a start screen (pick an opponent, the rules, your side), then the game. Opponents:
  - a friend on the same screen (with undo);
  - **Meruem**, our AlphaZero-style network (ONNX in the browser + a small Gumbel MCTS, 16/32/64 simulations);
  - the **classic bot**, our own alpha-beta search with 3 levels. It is labelled honestly as our own bot, not as a known engine.
- **Learn**: "Learn Gungi in 2 minutes" (7 short steps with Back/Next), a reference card for each piece (the 11 Beginner pieces first,
  the 3 Advanced-only pieces in a fold-out), and an "Advanced rules" fold-out. Every diagram is computed by the rules engine.

Rules: Beginner (fixed setup, towers of 2) and Advanced (players place their own army first, towers of 3).
The engine is a port of our Python engine (`gungigame.py`; the Python reference engine (gungigame.py) and the self-play training code live in a separate private research repository and are not part of this repo). The port was checked on
1,261,641 positions with zero differences: see `verify/RESULTS.md`.

## Drop it into the portfolio (about 5 minutes)

1. Install the one runtime dependency in the portfolio:
   ```
   npm install onnxruntime-web@1.31.1
   ```
2. Copy the code: `GungiWeb/src/gungi/` to `my-portfolio/src/components/gungi/` (the whole folder).
3. Copy the static files: `GungiWeb/public/gungi/` to `my-portfolio/public/gungi/`. It must contain:
   - `public/gungi/models/meruem_g6c41.int8.onnx` (10.6 MB, the network; `meruem.json` names it)
   - `public/gungi/models/meruem.json` (model metadata, read by the interface)
   - `public/gungi/ort/ort-wasm-simd-threaded.wasm` (14.8 MB, the onnxruntime WebAssembly binary)
   (`meruem.onnx`, the full-precision model, is optional and not in git; the interface uses the int8 file.)
4. Use it in a page. Simplest, a page of its own:
   ```tsx
   // src/app/projects/gungi/page.tsx
   import GungiApp from "@/components/gungi/components/GungiApp";

   export default function GungiPage() {
     return (
       <main className="mx-auto max-w-6xl px-4 py-10">
         <GungiApp />
       </main>
     );
   }
   ```
   Or as a widget inside the existing `ProjectDetailPage` (the portfolio already has `widget?: "meruem-paths" | ...`):
   add `"gungi"` to that union and render `<GungiApp />` for it. If you prefer to keep it out of the server render,
   `const GungiApp = dynamic(() => import("@/components/gungi/components/GungiApp"), { ssr: false })` inside a client component also works.

Props of `GungiApp`: `assetBase` (default `"/gungi"`, the URL prefix of `models/` and `ort/`), `initialTab` (`"play"` or `"rules"`), `className`.
`GungiApp` connects the two tabs: the game's Rules button and "More about the <piece>" open the Learn tab on that piece's card,
the Learn tab shows "Back to your game" while a game is in progress, and the guide's last step starts a first game (or, while a game is
in progress, offers "Back to your game"; starting a new game from Learn then asks first). The app header shows a **New game** button
while a game screen is open; it opens a "Start a new game?" sheet (Play again with the same settings / Change opponent or rules / Keep playing).
If you use the parts on their own: `GungiGame` takes `assetBase`, `onOpenRules?(piece?, tier?)`, `quickStart?` (change the number to start a
Beginner game against the Classic bot, Easy), `onGameState?(inProgress)`, `onScreenChange?(screen)` (`"lobby"` or `"play"`) and
`newGameReq?` (change the number to open the "Start a new game?" sheet; when this prop is not given, the game's own tool row has a New game button);
`GungiRules` takes `onPlay`, `step`/`onStep` (to keep the guide step), `focus` (`{ type, tier, id }`, opens a piece card), `onBackToGame` and
`onPlayBeginner`, and exports `GUIDE_STEPS`. All are optional.
Separate pieces are exported too (`src/gungi/index.ts`): `GungiGame`, `GungiRules`, `Game` (the engine). If you use `GungiGame` or `GungiRules` on their own,
wrap them in `SettingsProvider` (from `components/settings.tsx`) for the Symbols/Kanji setting; without it they use symbols with names.

Tested: a fresh Next.js 16 app (production build, Turbopack) with the folder copied as above: static prerender OK, no console
errors in Chromium, Meruem answers with 32 simulations in about 1.3 to 2.5 s (the first move also loads the model, about 1 s more).

Notes for the integration:
- Styles: `GungiApp` imports `gungi.css`, a plain stylesheet where every rule is scoped under `.gungi` (class prefix `gq-`).
  Next's App Router allows this import from a component. Tailwind's preflight lives in a CSS layer, so it does not override these styles.
- Pieces are drawn as our own SVG symbols (`components/pieceIcons.tsx`) with a short name (SOL, SAM...) when the squares are large enough;
  the full name is in the hover title, the hands, the move list and the selected-piece panel. A settings menu (gear button) switches to
  kanji and hides the short names; the choice is kept in `localStorage` under `gungi.settings`. Kanji use system fonts only.
- Board size: as large as the window allows, `min(100svh - 264px, 820px)` (about 710 px on a 900 px-high screen, 610 px on 800 px);
  the hands and the move list sit in the side panel. Under 900 px wide everything stacks (board first).
- The bots run in a Web Worker (`new Worker(new URL("./bot.worker.ts", import.meta.url))`), so the page never freezes. Next bundles it automatically.
- Light theme, made for a white page. Colours are CSS variables at the top of `gungi.css` (`--gq-ink`, `--gq-accent`, ...).
  Move markers: ink dots on empty squares; every special target has a symbol badge in its top-left corner: "+" (ink) build a tower
  on your piece or on an enemy, "×" (vermilion, with the corner wedges) capture, "⇄" betray, and one pill "× +" when a square offers both
  (tapping it asks which). Closed squares get a dashed ring: a lock (bottom-left) for an enemy tower too tall to take, a "no" sign for your
  own piece you can't climb on (Marshal, full tower, taller tower); tapping them says why on the board. The opponent's last move slides
  slowly and keeps an arrow, dark corner brackets on its square and a dashed square where it came from (readable without colour), and the
  status card says "<Opponent> just played ...". Pieces can be dragged as well as tapped. The marker ink is `--gq-mark` / `--gq-mark-dot`.
- Sticky header: `--gq-sticky-top` (default `72px`, the portfolio's header) is used for `scroll-margin-top` (the game scrolls itself
  into view when a game starts and ends) and for the Learn tab's sticky "Back to your game" bar. Set it on `.gungi` if the header changes.
- Remembered in `localStorage`: `gungi.settings` (pieces, names), `gungi.setup` (last opponent, rules, side, level), `gungi.seen`
  (first-visit welcome shown), `gungi.coach` (tips on/off; tips turn off by themselves after 3 finished games), `gungi.games`, `gungi.handHint`.
- Meruem's first move downloads the network and the WebAssembly binary inside the worker (both fetched by our code, so the page shows a real
  progress bar in MB; the wasm is handed to onnxruntime through `env.wasm.wasmBinary`). If the server sends compressed files without a
  usable length, the bar falls back to an indeterminate one.
- Mobile: one column under 900 px wide; tested at 390 px (no horizontal overflow). Under the board, in a fixed order: the status card
  (always shown, one height), the selected-piece card (or the tip), your hand (one row that scrolls sideways), the tools, the moves and
  the other hand (folded). The landing menu, the Display menu, the end card and the "Start a new game?" sheet are sheets at the bottom of
  the screen, and touch targets are 44 px. Respects "reduce motion" (no slide or pulse; the last-move brackets and arrow stay).
- No dates appear anywhere in the component. The project year is for the portfolio entry to set (the user chose 2026).

## The model file, and how to swap it

The interface reads `public/gungi/models/meruem.json`:
```json
{ "name": "Meruem", "default": "int8", "label": "gungi6 generation 41", "modes": ["beginner"],
  "params": 10167584, "files": { "int8": "meruem_g6c41.int8.onnx" }, ... }
```
- `files[default]` is the ONNX file loaded. `label` and `params` are shown on the start screen.
- `modes` lists the rule sets Meruem may play. The current net was trained on Beginner only, so Advanced is greyed out for Meruem.
  A future net trained on Advanced only needs `"modes": ["beginner", "advanced"]`.

To put in a newer checkpoint (the export needs the Python network code, which is not in this repo):
```
python tools/export_onnx.py checkpoints/NEW.pt PATH_TO_PYTHON_CODE public/gungi/models/meruem --int8 --label "gungi4 generation N"
```
This writes `meruem.onnx`, `meruem.int8.onnx` and `meruem.json`, and checks the ONNX outputs against PyTorch. Copy the int8 file and
the JSON to the portfolio's `public/gungi/models/`. To avoid stale browser caches, you can give the file a new name
(for example `meruem-g12.int8.onnx`) and write that name in `files.int8`.
The network must keep the same input/output format (`net.py` in the Python code: inputs `sq` [B,81,3] and `gl` [B,31] as int64,
outputs `policy` [B,28513] and `value` [B,3]); the export script handles that.

The current file is gungi6 generation 41 (2026-12-26): it beats Easy (18 wins, 1 draw, 1 loss) and loses to Medium (5 wins, 1 draw, 14 losses), 20 games each at 32 simulations.

## Sizes

| What | Raw | Gzip | When it loads |
|---|---|---|---|
| Our JavaScript (engine, interface, rules), React excluded | about 85 KB | about 22 KB | with the page |
| `gungi.css` | 20 KB | 5 KB | with the page |
| Bot worker (classic bot + search) | 18 KB | | first bot move |
| onnxruntime glue (JavaScript) | 75 KB | | first Meruem move |
| `ort-wasm-simd-threaded.wasm` | 14.8 MB | 3.9 MB | first Meruem move |
| `meruem_g6c41.int8.onnx` | 10.6 MB | | first Meruem move |

Someone who only reads the rules, plays a friend or the classic bot never downloads the network or the WebAssembly.

## Licences

- Our code (engine port, interface, rules, classic bot, search): written for this project from our own Python code. No licence file
  is added; the user decides (MIT would be the usual choice for a portfolio project).
- onnxruntime-web: MIT (Microsoft). Its `.wasm` binary is redistributed unchanged in `public/gungi/ort/`. Notice in `THIRD_PARTY_NOTICES.md`.
- React: MIT.
- No code from other Gungi projects. ligungi (AGPL) was not read, run or copied. The only permissive Gungi AI found (Komugi, MIT)
  was not used: its rules differ from the official ones (see the README).

## Suggested project text (English, no dates)

> **Gungi: the Hunter × Hunter board game, playable in the browser.** Gungi is the strategy game Meruem plays in *Hunter × Hunter*:
> chess-like, but pieces stack into towers of up to three and you can drop reserve pieces onto the board. I wrote the rules engine
> following the official rulebook, then checked the browser version against my Python engine on more than a million positions. You can play a friend,
> a classic alpha-beta bot, or Meruem, my AlphaZero-style network that learns Gungi by playing against itself; its network and
> tree search run entirely in your browser. A visual guide teaches the rules in a few minutes.

## Files

```
src/gungi/
  engine/game.ts        rules engine (port of gungigame.py), all four rule sets
  engine/pieces.ts      piece names and one-line descriptions
  ai/classic.ts         classic bot (alpha-beta, iterative deepening, quiescence; draft formation)
  ai/mcts.ts            Meruem's search (Gumbel root + PUCT, port of our Python search_gumbel)
  ai/bot.worker.ts      Web Worker: onnxruntime-web session + both bots
  ai/botClient.ts       main-thread wrapper of the worker (also reports the network download progress)
  components/GungiApp.tsx    the card with Play / Learn tabs (default export)
  components/GungiGame.tsx   start screen, game, end screen, settings
  components/GungiRules.tsx  Learn tab: 2-minute guide, piece reference, advanced rules
  components/pieceIcons.tsx  the 14 piece symbols (our own SVG) and short names
  components/settings.tsx    Symbols/Kanji and names-on-pieces setting (React context + localStorage)
  components/diagrams.ts     engine-computed diagram positions
  components/tierText.ts     one-line "what standing higher changes" text for the cards
  components/Board.tsx, Tower.tsx, icons.tsx
  gungi.css
  index.ts
public/gungi/models/    meruem_g6c41.int8.onnx, meruem.json
public/gungi/ort/       ort-wasm-simd-threaded.wasm
tools/export_onnx.py    checkpoint -> ONNX (+ int8) + JSON, with a PyTorch comparison
verify/                 faithfulness check (dump_python.py, verify.ts, RESULTS.md) and match_classic.ts
demo/, index.html       Vite demo (npm run dev)
```
