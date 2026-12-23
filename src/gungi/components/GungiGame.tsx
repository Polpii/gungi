"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Game, INF, JUMPS, MARSHAL, RAYS, moveStr, parseMove, type ModeName, type Move, type Undo } from "../engine/game";
import { PIECE_ORDER, PIECES, SIDE_NAME, sqName } from "../engine/pieces";
import { BotClient } from "../ai/botClient";
import { draftMove, LEVELS, type Level } from "../ai/classic";
import { Board, type Mark, type PopOption } from "./Board";
import { Disc } from "./Tower";
import { explorer } from "./diagrams";
import { PieceIcon } from "./pieceIcons";
import { useSettings } from "./settings";
import { tierNote } from "./tierText";
import { IconBook, IconBrain, IconCheck, IconChip, IconCrown, IconFlip, IconFriends, IconGear, IconHelp, IconHome, IconPlay, IconSpark, IconUndo, IconUser } from "./icons";

type Opp = "pvp" | "meruem" | "classic";
type Rules = "beginner" | "advanced";
interface Setup { opp: Opp; rules: Rules; side: 0 | 1 | "random"; level: Level; sims: number }
interface Entry { side: number; type: number; text: string; draft: boolean }
interface ModelMeta { name: string; label: string; modes: string[]; params: number; files: Record<string, string>; default?: string }
type Sel =
  | { kind: "sq"; sq: number } // your piece, ready to move
  | { kind: "peek"; sq: number } // any tower, looked at only (enemy, not your turn, or no legal move)
  | { kind: "hand"; type: number } // a hand piece, ready to place
  | { kind: "handinfo"; side: number; type: number }; // a hand piece that cannot be placed now

export interface GungiGameProps {
  /** where the static files live (models/, ort/); default "/gungi" */
  assetBase?: string;
  /** called when the player asks for the rules (e.g. switch to the Learn tab); a piece type and tier open that piece's card */
  onOpenRules?: (piece?: number, tier?: number) => void;
  /** change this number to start a Beginner game against the Classic bot (Easy) at once, e.g. from the Learn tab */
  quickStart?: number;
  /** told whether a game is in progress (used by the Learn tab's "Back to your game") */
  onGameState?: (inProgress: boolean) => void;
}

const BOT_NAME: Record<Opp, string> = { pvp: "", meruem: "Meruem", classic: "Classic bot" };
const DEFAULT_SETUP: Setup = { opp: "classic", rules: "beginner", side: 0, level: "easy", sims: 32 };
const owner = (q: number) => (q > 0 ? 0 : 1);
const nameOf = (q: number) => PIECES[Math.abs(q)].name;
const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

/** move-list text, by piece name: "Soldier e3 → e4", "Samurai d4 × d5 (Lancer)", "Soldier placed e3" */
function describe(g: Game, m: Move): { type: number; text: string } {
  if (m.k === "done") return { type: 0, text: "Ready" };
  const dt = g.board[m.to], side = g.turn;
  const enemy = dt.filter((q) => owner(q) !== side);
  const what = enemy.length === 1 ? nameOf(enemy[0]) : `${enemy.length} pieces`;
  if (m.k === "d") {
    const n = PIECES[m.type].name;
    if (g.draft) return { type: m.type, text: `${n} ${sqName(m.to)}` };
    return { type: m.type, text: `${n} placed ${sqName(m.to)}${m.betray ? ` · betray (${what})` : dt.length ? " · stack" : ""}` };
  }
  const t = g.board[m.from], type = Math.abs(t[t.length - 1]);
  const tail = m.mode === 1 ? ` (${what})` : m.mode === 3 ? ` · betray (${what})` : dt.length ? " · stack" : "";
  return { type, text: `${PIECES[type].name} ${sqName(m.from)} ${m.mode === 1 ? "×" : "→"} ${sqName(m.to)}${tail}` };
}

/** what the board shows for a target square */
function targetMarks(g: Game, m: Move): Mark {
  if (m.k === "d") return m.betray ? "betray" : g.board[m.to].length ? "stack" : "drop";
  if (m.k !== "m") return "move";
  if (m.mode === 1) return "capture";
  if (m.mode === 3) return "betray";
  if (m.mode === 2 || g.board[m.to].length) return "stack";
  // a jump (Cannon, Archer, Musketeer): drawn as a diamond
  const t = g.board[m.from], p = Math.abs(t[t.length - 1]), f = owner(t[t.length - 1]) === 0 ? 1 : -1;
  const dx = (m.to % 9) - (m.from % 9), dy = (((m.to / 9) | 0) - ((m.from / 9) | 0)) * f;
  if ((JUMPS[p] ?? []).some(([jx, jy, lo]) => jx === dx && jy === dy && t.length >= lo)) return "jump";
  return "move";
}

/** squares the piece on `sq` reaches but cannot take, because the enemy tower there is taller (same walk as the engine's pseudo()) */
function tooTall(g: Game, sq: number): number[] {
  const B = g.board, tw = B[sq];
  if (!tw.length) return [];
  const side = owner(tw[tw.length - 1]), p = Math.abs(tw[tw.length - 1]), t = tw.length, f = side === 0 ? 1 : -1;
  const x = sq % 9, y = (sq / 9) | 0, out: number[] = [];
  const check = (to: number) => { const d = B[to]; if (d.length > t && owner(d[d.length - 1]) !== side) out.push(to); };
  for (const [[dx, dy], b] of RAYS[p]) {
    const rng = b === INF ? INF : b + t - 1;
    for (let k = 1; k <= rng; k++) {
      const nx = x + dx * k, ny = y + dy * f * k;
      if (nx < 0 || nx > 8 || ny < 0 || ny > 8) break;
      if (B[ny * 9 + nx].length) { check(ny * 9 + nx); break; }
    }
  }
  for (const [dx, dy, lo, cross] of JUMPS[p] ?? []) {
    if (t < lo) continue;
    const nx = x + dx, ny = y + dy * f;
    if (nx < 0 || nx > 8 || ny < 0 || ny > 8) continue;
    if (cross.every(([cx, cy]) => B[(y + cy * f) * 9 + x + cx].length <= t)) check(ny * 9 + nx);
  }
  return out;
}

/** the rows where `side` may place a piece now (the engine's drop rule, for the explanation) */
function dropRows(g: Game, side: number): [number, number] | null {
  if (g.draft) return side === 0 ? [0, 2] : [6, 8];
  let far = -1;
  for (let sq = 0; sq < 81; sq++) {
    const t = g.board[sq];
    if (t.length && owner(t[t.length - 1]) === side) { const r = (sq / 9) | 0; far = far < 0 ? r : side === 0 ? Math.max(far, r) : Math.min(far, r); }
  }
  if (far < 0) return null;
  return side === 0 ? [0, far] : [far, 8];
}

/** squares of the pieces that attack `side`'s Marshal */
function attackersOf(g: Game, side: number): number[] {
  const ms = g.marshalSq(side);
  if (ms === null) return [];
  const out: number[] = [];
  for (let sq = 0; sq < 81; sq++) { const t = g.board[sq]; if (t.length && owner(t[t.length - 1]) !== side && g.hits(sq, ms, 1 - side)) out.push(sq); }
  return out;
}

const tierLine = (type: number, t: number) => {
  if (t <= 1) return "On the ground (tier 1)";
  const jump = (JUMPS[type] ?? []).some(([, , lo]) => lo === t) ? " · unlocks a longer jump" : "";
  return `Tier ${t} tower: reaches ${t - 1} farther · can take towers up to ${t} high${jump}`;
};

const RESULT_TEXT = {
  repetition: "The same position came up four times.",
  maxply: "400 moves without a winner.",
  bare: "Only the two Marshals are left.",
} as const;

function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; label: ReactNode; disabled?: boolean; title?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="gq-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.v)} type="button" role="radio" aria-checked={value === o.v} disabled={o.disabled} title={o.title}
          className={value === o.v ? "gq-on" : ""} onClick={() => onChange(o.v)}>{o.label}</button>
      ))}
    </div>
  );
}

/** symbol + name + count, as shown in the hands. A locked chip stays tappable, to say why it is locked. */
function HandChip({ side, type, count, selected, usable, locked, reason, onClick }: { side: number; type: number; count: number; selected: boolean; usable: boolean; locked: boolean; reason?: string; onClick: () => void }) {
  return (
    <button type="button" className={`gq-hchip ${selected ? "gq-sel" : ""} ${usable ? "gq-usable" : ""} ${locked ? "gq-locked" : ""}`}
      aria-disabled={!usable} onClick={onClick} title={locked && reason ? reason : `${PIECES[type].name}: ${PIECES[type].short}`}
      aria-label={`${PIECES[type].name}, ${count} in hand${locked && reason ? `. ${reason}` : ""}`} aria-pressed={selected}>
      <Disc piece={side === 0 ? type : -type} label={false} />
      <span className="gq-hname">{PIECES[type].name}</span>
      {count > 1 && <span className="gq-hcount">×{count}</span>}
    </button>
  );
}

/** a mark sample for the legends */
const Swatch = ({ k }: { k: "move" | "stack" | "capture" | "jump" }) => <span className={`gq-swatch gq-sw-${k}`} aria-hidden />;

export function GungiGame({ assetBase = "/gungi", onOpenRules, quickStart = 0, onGameState }: GungiGameProps) {
  const settings = useSettings();
  const [screen, setScreen] = useState<"lobby" | "play">("lobby");
  const [setup, setSetup] = useState<Setup>(DEFAULT_SETUP);
  const [seen, setSeen] = useState<boolean | null>(null);
  const [tips, setTips] = useState(true);
  const [handHint, setHandHint] = useState(true);
  const [human, setHuman] = useState<[boolean, boolean]>([true, true]);
  const gRef = useRef<Game>(new Game("beginner"));
  const [entries, setEntries] = useState<Entry[]>([]);
  const [tick, setTick] = useState(0);
  const [replay, setReplay] = useState(0);
  const [sel, setSel] = useState<Sel | null>(null);
  const [popover, setPopover] = useState<{ sq: number; from?: number | null; title?: string; options: PopOption[] } | null>(null);
  const [viewerWhite, setViewerWhite] = useState(true);
  const [thinking, setThinking] = useState<{ done: number; total: number; loading?: boolean } | null>(null);
  const [load, setLoad] = useState<{ loaded: number; total: number; t0: number } | null>(null);
  const [slowLoad, setSlowLoad] = useState(false);
  const [botError, setBotError] = useState<string | null>(null);
  const [showEnd, setShowEnd] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [autoDraft, setAutoDraft] = useState<[boolean, boolean]>([false, false]); // "Place the rest for me", per side
  const [meta, setMeta] = useState<ModelMeta | null>(null);
  const [note, setNote] = useState<{ text: string; id: number; warn?: boolean } | null>(null);
  const [nudge, setNudge] = useState<{ sq: number; id: number } | null>(null);
  const [toast, setToast] = useState<{ sq: number; text: string; id: number } | null>(null);
  const [setupDone, setSetupDone] = useState(false);
  const [movesOpen, setMovesOpen] = useState(false);
  const [otherHandOpen, setOtherHandOpen] = useState(false);
  const [scrollReq, setScrollReq] = useState(0);
  const bot = useRef<BotClient | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const playRef = useRef<HTMLDivElement>(null);
  const sticky = useRef<[number, number]>([0, 0]); // the last hand type each side placed during the setup
  const counted = useRef(false);
  const wasDraft = useRef(false);
  const noteId = useRef(0);

  const g = gRef.current;
  const legal = useMemo(() => g.moves(), [tick, g]);
  const result = useMemo(() => {
    const r = g.result();
    if (r === null) return null;
    const winner = g.winner !== null ? g.winner : r === 0 ? -1 : r === 1 ? g.turn : 1 - g.turn;
    return { winner, reason: g.endReason() ?? "marshal" };
  }, [tick, g]);
  const lastUndo: Undo | null = useMemo(() => g.stack[g.stack.length - 1] ?? null, [tick, g]);
  const lastMove = lastUndo?.m ?? null;
  const lastCaptured = useMemo(() => {
    if (!lastUndo || lastUndo.m.k !== "m" || lastUndo.m.mode !== 1) return null;
    return lastUndo.squares[1][1].filter((q) => owner(q) !== lastUndo.turn);
  }, [lastUndo]);
  // the Marshal in danger (kept after a checkmate, so the end of the game explains itself)
  const danger = useMemo(() => {
    if (g.draft) return null;
    if (result && result.reason !== "nomoves") return null;
    return g.attacked(g.turn) ? g.marshalSq(g.turn) : null;
  }, [tick, g, result]);
  const attackers = useMemo(() => (danger === null ? [] : attackersOf(g, g.turn)), [danger, g, tick]);
  const humanTurn = !result && human[g.turn];
  const canAct = humanTurn && !thinking;

  const say = useCallback((text: string, warn = false) => setNote({ text, id: ++noteId.current, warn }), []);
  useEffect(() => { if (!note) return; const id = setTimeout(() => setNote(null), 2800); return () => clearTimeout(id); }, [note]);
  useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(null), 2200); return () => clearTimeout(id); }, [toast]);

  // remembered choices
  useEffect(() => {
    setSeen(!!store.get("gungi.seen"));
    setTips(store.get("gungi.coach") !== "off");
    setHandHint(!store.get("gungi.handHint"));
    try {
      const s = JSON.parse(store.get("gungi.setup") ?? "null");
      if (s && ["pvp", "meruem", "classic"].includes(s.opp)) setSetup({ ...DEFAULT_SETUP, ...s });
    } catch { /* keep the defaults */ }
  }, []);
  const markSeen = () => { if (!seen) { setSeen(true); store.set("gungi.seen", "1"); } };
  const setTipsOn = (on: boolean) => { setTips(on); store.set("gungi.coach", on ? "on" : "off"); };

  // model metadata (swappable model: public/gungi/models/meruem.json)
  useEffect(() => {
    let dead = false;
    fetch(`${assetBase}/models/meruem.json`).then((r) => (r.ok ? r.json() : null)).then((m) => { if (!dead) setMeta(m); }).catch(() => setMeta(null));
    return () => { dead = true; };
  }, [assetBase]);
  const meruemModes = meta?.modes ?? ["beginner"];

  useEffect(() => () => bot.current?.dispose(), []);
  const modelFile = meta?.files?.[meta.default ?? "int8"] ?? meta?.files?.int8 ?? "meruem.int8.onnx";
  const modelSpec = useMemo(() => ({ url: `${assetBase}/models/${modelFile}`, wasmBase: `${assetBase}/ort/` }), [assetBase, modelFile]);
  const getBot = () => {
    if (!bot.current) {
      bot.current = new BotClient();
      bot.current.onLoad = (loaded, total) => setLoad((l) => ({ loaded, total, t0: l?.t0 ?? performance.now() }));
    }
    return bot.current;
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setSel(null); setPopover(null); setShowSettings(false); setConfirmLeave(false); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  const sideName = useCallback((side: number) => (setup.opp === "pvp" ? SIDE_NAME[side] : human[side] ? "You" : BOT_NAME[setup.opp]), [setup.opp, human]);
  const possessive = useCallback((side: number, lower = false) => {
    const n = sideName(side);
    return n === "You" ? (lower ? "your" : "Your") : `${n}'s`;
  }, [sideName]);

  /** the landing menu, in words about this square */
  const optionFor = useCallback((m: Move, gg: Game): { label: string; sub: string; tone: PopOption["tone"] } => {
    if (m.k === "done") return { label: "Ready", sub: "", tone: "mv" };
    const side = gg.turn, dt = gg.board[m.to], h = dt.length;
    const top = dt[h - 1];
    const enemy = dt.filter((q) => owner(q) !== side), ownBelow = dt.filter((q) => owner(q) === side);
    const eName = enemy.length === 1 ? `${possessive(owner(enemy[0]), true) === "your" ? "your" : `the ${SIDE_NAME[owner(enemy[0])]}`} ${nameOf(enemy[0])}` : `${enemy.length} enemy pieces`;
    const mover = m.k === "m" ? nameOf(gg.board[m.from][gg.board[m.from].length - 1]) : PIECES[m.type].name;
    const pay = () => {
      const need = new Map<number, number>();
      for (const q of enemy) need.set(Math.abs(q), (need.get(Math.abs(q)) ?? 0) + 1);
      return [...need].map(([k, n]) => `${n} ${PIECES[k].name}${n > 1 ? "s" : ""} (you have ${gg.hand[side][k] - (m.k === "d" && k === m.type ? 1 : 0)})`).join(" and ");
    };
    if ((m.k === "m" && m.mode === 3) || (m.k === "d" && m.betray)) {
      return { label: `Betray ${eName}`, sub: `Stack and turn ${enemy.length === 1 ? "it" : "them"} to your side. Uses ${pay()} from your hand`, tone: "bet" };
    }
    if (m.k === "m" && m.mode === 1) {
      return { label: `Capture ${eName}`, sub: `${enemy.length === 1 ? "It leaves" : "They leave"} the board${ownBelow.length ? ` · your ${nameOf(ownBelow[ownBelow.length - 1])} below is freed` : ""}`, tone: "cap" };
    }
    if (m.k === "m" && m.mode === 2) return { label: `Stack on ${eName}`, sub: `Tower of ${h + 1}: the enemy stays trapped below`, tone: "stk" };
    if (h) return { label: `${m.k === "d" ? "Place" : "Stack"} on your ${nameOf(top)}`, sub: `Makes a tower of ${h + 1}: your ${mover} reaches ${h} farther`, tone: "stk" };
    return { label: m.k === "d" ? "Place here" : "Move here", sub: "", tone: "mv" };
  }, [possessive]);

  const play = useCallback((m: Move) => {
    const gg = gRef.current;
    const d = describe(gg, m);
    const draft = gg.draft, side = gg.turn;
    // what a capture or a betrayal does, said on the board
    if (m.k !== "done" && !draft) {
      const dt = gg.board[m.to];
      const enemy = dt.filter((q) => owner(q) !== side), own = dt.filter((q) => owner(q) === side);
      const who = setup.opp === "pvp" ? SIDE_NAME[side] : human[side] ? "you" : BOT_NAME[setup.opp];
      const mine = setup.opp === "pvp" ? `${SIDE_NAME[side]}'s` : human[side] ? "Your" : `${BOT_NAME[setup.opp]}'s`;
      if (m.k === "m" && m.mode === 1 && enemy.length) {
        const lost = enemy.length === 1 ? `−${SIDE_NAME[owner(enemy[0])]} ${nameOf(enemy[0])}` : `−${enemy.length} pieces`;
        setToast({ sq: m.to, text: own.length ? `${lost} · ${mine} ${nameOf(own[own.length - 1])} is freed` : lost, id: Date.now() });
      } else if ((m.k === "m" && m.mode === 3) || (m.k === "d" && m.betray)) {
        const what = enemy.length === 1 ? `${SIDE_NAME[owner(enemy[0])]} ${nameOf(enemy[0])}` : `${enemy.length} pieces`;
        setToast({ sq: m.to, text: `Betrayed: ${what} now ${enemy.length === 1 ? "plays" : "play"} for ${who === "you" ? "you" : who}`, id: Date.now() });
      }
      if (m.k === "d" && human[side]) { setHandHint(false); store.set("gungi.handHint", "1"); }
    }
    if (draft && m.k === "d") sticky.current[side] = m.type;
    gg.push(m);
    setEntries((e) => [...e, { side, type: d.type, text: d.text, draft }]);
    setSel(null); setPopover(null); setNote(null);
    setTick((t) => t + 1);
  }, [setup.opp, human]);

  // the bot's turn
  useEffect(() => {
    if (screen !== "play" || result || human[g.turn]) return;
    const opp = setup.opp;
    if (opp === "pvp") return;
    const b = getBot();
    const history = g.stack.map((s) => moveStr(s.m));
    const started = performance.now();
    setThinking({ done: 0, total: opp === "meruem" && !g.draft ? setup.sims : 0 });
    setBotError(null);
    let alive = true;
    b.ask(
      { mode: g.mode, history, bot: opp, level: setup.level, sims: setup.sims, model: modelSpec },
      { onProgress: (done, total) => alive && setThinking({ done, total }), onLoading: () => alive && setThinking((t) => ({ done: 0, total: t?.total ?? 0, loading: true })) },
    ).then(async (a) => {
      if (!alive) return;
      const minMs = g.draft ? 160 : 450; // a short pause so a fast bot does not feel abrupt
      const wait = minMs - (performance.now() - started);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (!alive) return;
      if (!gRef.current.moves().some((x) => moveStr(x) === a.move)) throw new Error("the bot proposed an illegal move");
      setThinking(null);
      play(parseMove(a.move));
    }).catch((err: Error) => {
      if (!alive || err.message === "cancelled") return;
      setThinking(null);
      setBotError(err.message);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, screen, result, human, setup.opp, setup.level, setup.sims, modelSpec, play, g]);

  // a slow first download of Meruem: offer the Classic bot after 20 s
  useEffect(() => {
    if (!thinking?.loading) { setSlowLoad(false); return; }
    const id = setTimeout(() => setSlowLoad(true), 20000);
    return () => clearTimeout(id);
  }, [thinking?.loading]);

  // automatic placement for the human during the setup phase
  useEffect(() => {
    if (screen !== "play" || !autoDraft[g.turn] || !g.draft || !human[g.turn] || result) return;
    const id = setTimeout(() => play(draftMove(g)), 90);
    return () => clearTimeout(id);
  }, [tick, autoDraft, screen, human, result, play, g]);

  // setup phase: the Marshal (then the last type placed) is picked for you
  useEffect(() => {
    if (screen !== "play" || !g.draft || !human[g.turn] || autoDraft[g.turn] || thinking) return;
    const side = g.turn;
    const type = g.placed[side] === 0 ? MARSHAL : sticky.current[side];
    if (type && g.hand[side][type] > 0 && legal.some((m) => m.k === "d" && m.type === type)) setSel((s) => s ?? { kind: "hand", type });
  }, [tick, screen, autoDraft, thinking, human, legal, g]);

  // "Setup done" for a moment when the battle starts
  useEffect(() => {
    if (wasDraft.current && !g.draft && screen === "play") {
      setSetupDone(true);
      const id = setTimeout(() => setSetupDone(false), 1800);
      wasDraft.current = g.draft;
      return () => clearTimeout(id);
    }
    wasDraft.current = g.draft;
  }, [tick, screen, g]);

  // end of the game: the card after a short pause, the board in view, the tips counted
  useEffect(() => {
    if (!result) { setShowEnd(false); return; }
    if (!counted.current) {
      counted.current = true;
      const n = Number(store.get("gungi.games") ?? 0) + 1;
      store.set("gungi.games", String(n));
      if (n >= 3 && store.get("gungi.coach") !== "on") { setTips(false); store.set("gungi.coach", "off"); }
    }
    const id = setTimeout(() => { setShowEnd(true); setScrollReq((x) => x + 1); }, 650);
    return () => clearTimeout(id);
  }, [result]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [entries.length, movesOpen]);
  useEffect(() => { onGameState?.(screen === "play" && !result); }, [screen, result, onGameState]);

  // bring the game into view (after Play, Rematch and at the end)
  useEffect(() => {
    if (!scrollReq) return;
    const id = requestAnimationFrame(() => {
      const el = playRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const off = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
      if (r.top < off - 8 || r.top > window.innerHeight * 0.3) {
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
      }
    });
    return () => cancelAnimationFrame(id);
  }, [scrollReq]);

  const start = (s: Setup = setup) => {
    bot.current?.cancel();
    markSeen();
    store.set("gungi.setup", JSON.stringify(s));
    const rules: ModeName = s.opp === "meruem" && !meruemModes.includes(s.rules) ? "beginner" : s.rules;
    gRef.current = new Game(rules);
    const side = s.side === "random" ? (Math.random() < 0.5 ? 0 : 1) : s.side;
    setSetup(s);
    setHuman(s.opp === "pvp" ? [true, true] : [side === 0, side === 1]);
    setViewerWhite(s.opp === "pvp" ? true : side === 0);
    setEntries([]); setSel(null); setPopover(null); setThinking(null); setBotError(null); setShowEnd(false); setAutoDraft([false, false]);
    setNote(null); setToast(null); setConfirmLeave(false); setOtherHandOpen(false);
    sticky.current = [0, 0]; counted.current = false; wasDraft.current = false;
    setScreen("play");
    setTick((t) => t + 1);
    setScrollReq((x) => x + 1);
    if (s.opp === "meruem") getBot().warm(modelSpec); // download the network while the player thinks about the first move
  };
  const firstGame = () => start({ ...setup, opp: "classic", rules: "beginner", side: 0, level: "easy" });

  // a Beginner game against the Classic bot (Easy), asked for by the Learn tab
  const quickRef = useRef(quickStart);
  useEffect(() => {
    if (quickStart && quickStart !== quickRef.current) firstGame();
    quickRef.current = quickStart;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickStart]);

  const undo = () => {
    const gg = gRef.current;
    if (!gg.stack.length) return;
    bot.current?.cancel();
    setThinking(null);
    let n = 0;
    if (setup.opp === "pvp") { gg.pop(); n = 1; }
    else do { gg.pop(); n++; } while (gg.stack.length && !human[gg.turn]); // back to the human's previous turn
    setEntries((e) => e.slice(0, e.length - n));
    setSel(null); setPopover(null); setShowEnd(false); setAutoDraft([false, false]); setToast(null);
    counted.current = false;
    say(setup.opp === "pvp" ? "Took back the last move." : n > 1 ? `Took back your move and ${BOT_NAME[setup.opp]}'s reply.` : "Took back your move.");
    setTick((t) => t + 1);
  };
  const leave = () => { bot.current?.cancel(); setThinking(null); setConfirmLeave(false); setScreen("lobby"); };

  // ---------- clicks
  const stuckReason = (gg: Game, sq: number) => {
    if (gg.attacked(gg.turn)) return "Your Marshal is under attack. This piece can't stop it, so it can't move now.";
    if (gg.pseudo(gg.turn).some((m) => m.k === "m" && m.from === sq)) return "Moving it would leave your Marshal open to capture.";
    return "It has no square to go to: every square it reaches is blocked, or a tower too tall to take.";
  };
  const onSquare = (sq: number) => {
    const gg = gRef.current;
    setPopover(null);
    const t = gg.board[sq];
    const peek = () => setSel((s) => (s?.kind === "peek" && s.sq === sq ? null : { kind: "peek", sq }));
    if (!canAct) {
      if (t.length) peek();
      else if (!result && thinking) say(`Wait for ${BOT_NAME[setup.opp]}'s move.`);
      else setSel(null);
      return;
    }
    const top = t[t.length - 1];
    const ownTop = t.length > 0 && owner(top) === gg.turn;
    const ownMovable = ownTop && legal.some((m) => m.k === "m" && m.from === sq);
    const cand = sel && (sel.kind === "sq" || sel.kind === "hand")
      ? legal.filter((m) => m.k !== "done" && m.to === sq && (sel.kind === "sq" ? m.k === "m" && m.from === sel.sq : m.k === "d" && m.type === sel.type))
      : [];
    if (cand.length) {
      const opts = cand.map((m) => ({ ...optionFor(m, gg), pick: () => play(m) }));
      const rank = { cap: 0, stk: 1, bet: 2, mv: 3 } as const;
      opts.sort((a, b) => rank[a.tone ?? "mv"] - rank[b.tone ?? "mv"]);
      const from = sel?.kind === "sq" ? sel.sq : null;
      // tapping another of your pieces: ask, so a wish to look at that piece never spends a move
      if (sel?.kind === "sq" && ownMovable && sq !== sel.sq) {
        const n = nameOf(top);
        opts.push({ label: `Select the ${n} instead`, sub: `See where the ${n} can go`, tone: "mv", pick: () => { setPopover(null); setSel({ kind: "sq", sq }); } });
        setPopover({ sq, from, title: `${sqName(sq)}: your ${n}`, options: opts });
        return;
      }
      if (cand.length === 1) { play(cand[0]); return; }
      setPopover({ sq, from, title: `Landing on ${sqName(sq)}`, options: opts });
      return;
    }
    if (sel?.kind === "sq" && tooTall(gg, sel.sq).includes(sq)) {
      const mt = gg.board[sel.sq];
      say(`Too tall: that tower is ${t.length} high and your ${nameOf(mt[mt.length - 1])} stands on ${mt.length}. Climb higher first.`, true);
      return;
    }
    if (ownMovable) { setSel(sel?.kind === "sq" && sel.sq === sq ? null : { kind: "sq", sq }); return; }
    if (ownTop) {
      setSel({ kind: "peek", sq });
      setNudge({ sq, id: Date.now() });
      if (!gg.draft) say(`This ${nameOf(top)} has no legal move right now.`, true);
      return;
    }
    if (t.length) { peek(); return; }
    if (sel?.kind === "hand") say(gg.draft ? "Place pieces on the shaded rows." : "You can place pieces only on your side, up to your most advanced piece.", true);
    setSel(null);
  };
  const onHand = (side: number, type: number, usable: boolean) => {
    if (!canAct || side !== g.turn) return;
    setPopover(null);
    if (!usable) { setSel({ kind: "handinfo", side, type }); return; }
    setSel(sel?.kind === "hand" && sel.type === type ? null : { kind: "hand", type });
  };

  const marks = useMemo(() => {
    const mk = new Map<number, Mark[]>();
    const add = (sq: number, m: Mark) => { const a = mk.get(sq) ?? []; if (!a.includes(m)) a.push(m); mk.set(sq, a); };
    const zone = (side: number) => { const r = dropRows(g, side); if (r) for (let y = r[0]; y <= r[1]; y++) for (let x = 0; x < 9; x++) add(y * 9 + x, "zone"); };
    if (g.draft && humanTurn) zone(g.turn);
    if (!sel) return mk;
    if (sel.kind === "peek") {
      const t = g.board[sel.sq];
      if (!t.length) return mk;
      const side = owner(t[t.length - 1]);
      if (canAct && side === g.turn) return mk; // your own piece with no legal move: nothing to show
      for (const m of g.pseudo(side)) if (m.k === "m" && m.from === sel.sq) add(m.to, "peek");
      return mk;
    }
    if (sel.kind === "handinfo") return mk;
    if (sel.kind === "hand" && !g.draft) zone(g.turn);
    for (const m of legal) {
      if (m.k === "done") continue;
      if (sel.kind === "sq" && m.k === "m" && m.from === sel.sq) add(m.to, targetMarks(g, m));
      if (sel.kind === "hand" && m.k === "d" && m.type === sel.type) add(m.to, targetMarks(g, m));
    }
    if (sel.kind === "sq") for (const s of tooTall(g, sel.sq)) add(s, "blocked");
    return mk;
  }, [sel, legal, g, humanTurn, canAct, tick]);

  const selectable = useMemo(() => {
    const s = new Set<number>();
    if (canAct) for (const m of legal) if (m.k === "m") s.add(m.from);
    return s;
  }, [legal, canAct]);
  const ghostPiece = useMemo(() => {
    if (!sel || !canAct) return null;
    if (sel.kind === "sq") { const t = g.board[sel.sq]; return t[t.length - 1] ?? null; }
    if (sel.kind === "hand") return g.turn === 0 ? sel.type : -sel.type;
    return null;
  }, [sel, canAct, g, tick]);
  const zoneEdge = useMemo(() => {
    if (sel?.kind !== "hand" || g.draft || !canAct) return null;
    const r = dropRows(g, g.turn);
    if (!r) return null;
    return { row: g.turn === 0 ? r[1] : r[0], side: g.turn, label: "your side ends here" };
  }, [sel, g, canAct, tick]);

  const close = () => setShowSettings(false);

  // ---------- lobby
  if (screen === "lobby") {
    const preview = new Game(setup.rules);
    const choose = (p: Partial<Setup>) => setSetup((s) => ({ ...s, ...p }));
    const opps: [Opp, ReactNode, string, string][] = [
      ["classic", <IconChip key="i" />, "Classic bot", "Quick replies. Easy, Medium or Hard."],
      ["meruem", <IconBrain key="i" />, "Meruem", "Our neural network, taught by self-play. About 2 s per move."],
      ["pvp", <IconFriends key="i" />, "Friend", "Two players take turns on this screen."],
    ];
    return (
      <div className="gq-lobby">
        <div className="gq-lobby-board">
          <Board board={preview.board} coords={false} label="Starting position" overlay={setup.rules === "advanced" ? (
            <div className="gq-preview-note"><b>Empty board</b><span>Both players place their army first.</span></div>
          ) : undefined} />
        </div>
        <div className="gq-panel gq-newgame">
          {seen === false && (
            <div className="gq-welcome">
              <h3>Gungi, the game from Hunter × Hunter</h3>
              <p>Like chess, but pieces can stack into towers, and you can place reserve pieces from your hand. Capture the enemy Marshal to win.</p>
              <div className="gq-welcomebtns">
                {onOpenRules && <button type="button" className="gq-primary" onClick={() => { markSeen(); onOpenRules(); }}><IconBook /> Learn in 2 minutes</button>}
                <button type="button" className="gq-ghost" onClick={firstGame}><IconPlay /> Play a first game</button>
              </div>
            </div>
          )}
          <h3>New game</h3>
          <div className="gq-opps" role="radiogroup" aria-label="Opponent">
            {opps.map(([id, icon, title, sub]) => (
              <button key={id} type="button" role="radio" aria-checked={setup.opp === id} className={`gq-opp ${setup.opp === id ? "gq-on" : ""}`}
                onClick={() => choose({ opp: id, rules: id === "meruem" && !meruemModes.includes(setup.rules) ? "beginner" : setup.rules })}>
                <span className="gq-opp-icon">{icon}</span>
                <span><b>{title}</b><small>{sub}</small></span>
              </button>
            ))}
          </div>
          <div className="gq-field">
            <label>Rules</label>
            <Seg label="Rules" value={setup.rules} onChange={(r) => choose({ rules: r })} options={[
              { v: "beginner", label: "Beginner" },
              { v: "advanced", label: "Advanced", disabled: setup.opp === "meruem" && !meruemModes.includes("advanced"), title: setup.opp === "meruem" ? "Meruem has only learned the Beginner rules so far" : undefined },
            ]} />
            <small className="gq-hint">{setup.rules === "beginner" ? "Armies start in place. Best for your first games." : "You place your whole army first (about 25 pieces). Towers up to 3."}</small>
          </div>
          {setup.opp !== "pvp" && (
            <div className="gq-field">
              <label>Play as</label>
              <Seg label="Play as" value={setup.side} onChange={(v) => choose({ side: v })} options={[
                { v: 0, label: <><span className="gq-sidedot gq-w" /><span className="gq-long">White (moves first)</span><span className="gq-short">White · 1st</span></> },
                { v: 1, label: <><span className="gq-sidedot gq-b" />Black</> }, { v: "random", label: "Random" },
              ]} />
            </div>
          )}
          {setup.opp === "classic" && (
            <div className="gq-field">
              <label>Level</label>
              <Seg label="Level" value={setup.level} onChange={(v) => choose({ level: v })} options={(Object.keys(LEVELS) as Level[]).map((l) => ({ v: l, label: LEVELS[l].label, title: LEVELS[l].blurb }))} />
              <small className="gq-hint">{LEVELS[setup.level].blurb}</small>
            </div>
          )}
          {setup.opp === "meruem" && (
            <div className="gq-field">
              <label>Thinking</label>
              <Seg label="Thinking" value={setup.sims} onChange={(v) => choose({ sims: v })} options={[{ v: 16, label: "Quick" }, { v: 32, label: "Normal" }, { v: 64, label: "Deep" }]} />
              <small className="gq-hint">{meta ? `${meta.label}. ` : ""}Runs in your browser. Still learning. First game: a one-time download of about 20 MB.</small>
            </div>
          )}
          <button type="button" className="gq-primary gq-big" onClick={() => start()}><IconPlay /> Play</button>
          {onOpenRules && <button type="button" className="gq-ghost gq-howto" onClick={() => onOpenRules()}><IconBook /> How to play (2 min)</button>}
        </div>
      </div>
    );
  }

  // ---------- game
  const topSide = viewerWhite ? 1 : 0, bottomSide = 1 - topSide;
  const pvp = setup.opp === "pvp";
  const loser = result && result.winner !== -1 ? 1 - result.winner : null;
  const mateCheck = !!result && result.reason === "nomoves" && danger !== null;
  const endTitle = !result ? "" : result.winner === -1 ? "Draw" : pvp ? `${SIDE_NAME[result.winner]} wins` : human[result.winner] ? "You won" : "You lost";
  const playPlies = g.stack.filter((u) => !u.draft).length;
  const endReason = (() => {
    if (!result) return "";
    if (result.reason === "marshal" && lastMove && lastMove.k !== "done") return `${sideName(result.winner)} captured ${possessive(loser!, true)} Marshal on ${sqName(lastMove.to)} (move ${Math.ceil(playPlies / 2)}).`;
    if (result.reason === "nomoves") return mateCheck
      ? `Checkmate: ${possessive(loser!, true)} Marshal was attacked and had no escape.`
      : `No safe move left: every move would leave ${possessive(loser!, true)} Marshal open.`;
    return RESULT_TEXT[result.reason as keyof typeof RESULT_TEXT] ?? "";
  })();
  const outcome = !result ? "" : result.winner === -1 ? "draw" : pvp || human[result.winner] ? "win" : "loss";

  // the last move, in words
  const narration = (() => {
    const u = lastUndo;
    if (!u || u.m.k === "done") return null;
    const who = sideName(u.turn), whose = possessive(u.turn);
    const m = u.m;
    if (m.k === "d") {
      const before = u.squares[0][1];
      if (u.draft) return `${who} placed a ${PIECES[m.type].name} on ${sqName(m.to)}.`;
      let s = `${who} placed a ${PIECES[m.type].name} from the hand on ${sqName(m.to)}`;
      if (before.length) s += `, on top of ${who === "You" ? "your" : "its"} ${nameOf(before[before.length - 1])}`;
      if (m.betray) s += ` and turned ${before.filter((q) => owner(q) !== u.turn).length} piece(s)`;
      return s + ".";
    }
    const from = u.squares[0][1], before = u.squares[1][1];
    const p = nameOf(from[from.length - 1]);
    const enemy = before.filter((q) => owner(q) !== u.turn);
    if (m.mode === 1) {
      const v = enemy.length === 1 ? `${possessive(owner(enemy[0]), true) === "your" ? "your" : SIDE_NAME[owner(enemy[0])]} ${nameOf(enemy[0])}` : `${enemy.length} pieces`;
      return `${whose} ${p} took ${v} on ${sqName(m.to)}.`;
    }
    if (m.mode === 3) return `${who} stacked the ${p} on ${sqName(m.to)} and turned ${enemy.length} piece${enemy.length > 1 ? "s" : ""}.`;
    if (before.length) return `${who} stacked the ${p} on ${sqName(m.to)} (tower of ${before.length + 1}).`;
    return `${who} moved the ${p} ${sqName(m.from)} → ${sqName(m.to)}.`;
  })();

  const bar = (side: number) => {
    const active = !result && g.turn === side;
    const botThinking = active && !!thinking && !human[side];
    const pillText = botThinking ? (thinking?.loading ? "loading" : "thinking") : g.draft ? (pvp || human[side] ? "placing" : "setting up") : !pvp && human[side] ? "your turn" : "to move";
    return (
      <div className={`gq-bar ${active ? "gq-active" : ""}`}>
        <span className={`gq-avatar ${side === 0 ? "gq-w" : "gq-b"}`} aria-hidden>
          {!pvp && !human[side] ? (setup.opp === "meruem" ? <IconBrain /> : <IconChip />) : <IconUser />}
        </span>
        <span className="gq-barname">{sideName(side)}</span>
        {sideName(side) !== SIDE_NAME[side] && <span className="gq-barsub">{SIDE_NAME[side]}</span>}
        {g.draft && g.done[side] && <span className="gq-readytag">Ready ✓</span>}
        {active && <span className="gq-turn">{botThinking && <span className="gq-dots"><i /><i /><i /></span>}{pillText}</span>}
      </div>
    );
  };

  const hand = (side: number) => {
    const items = PIECE_ORDER.filter((k) => g.hand[side][k] > 0);
    const active = !result && g.turn === side;
    const canClick = active && canAct;
    const first = pvp ? side === g.turn : human[side];
    const left = items.reduce((s, k) => s + g.hand[side][k], 0);
    const anyUsable = canClick && legal.some((m) => m.k === "d");
    const lockReason = (k: number) => {
      if (g.draft && g.placed[side] === 0 && k !== MARSHAL) return "Place your Marshal first.";
      if (danger !== null) return "Your Marshal is under attack, and placing this piece would not save it.";
      return "No square is open for this piece right now.";
    };
    const collapsed = g.draft && !active && !otherHandOpen;
    const title = sideName(side) === "You" ? "Your hand" : `${sideName(side)}'s hand`;
    return (
      <section className={`gq-panel gq-handcard ${first ? "gq-first" : "gq-second"} ${canClick ? "gq-live" : "gq-idle"}`} aria-label={title}>
        <div className="gq-cardhead">
          <span className={`gq-sidedot ${side === 0 ? "gq-w" : "gq-b"}`} />{title}
          {collapsed && <span className="gq-handleft">· {left} left</span>}
          {canClick && <span className="gq-turntag">{pvp ? `${SIDE_NAME[side]}'s turn` : "Your turn"}</span>}
          {g.draft && !active && items.length > 0 && <button type="button" className="gq-textbtn gq-showhand" onClick={() => setOtherHandOpen((v) => !v)}>{otherHandOpen ? "Hide" : "Show"}</button>}
        </div>
        {canClick && handHint && !g.draft && items.length > 0 && <p className="gq-handhint">Spare pieces. On your turn you can place one on the board instead of moving.</p>}
        {collapsed ? null : items.length === 0 ? <p className="gq-muted gq-small">{g.draft ? "Everything is placed." : "Empty."}</p> : (
          <div className="gq-hand">
            {items.map((k) => {
              const usable = canClick && legal.some((m) => m.k === "d" && m.type === k);
              return <HandChip key={k} side={side} type={k} count={g.hand[side][k]} selected={(sel?.kind === "hand" || sel?.kind === "handinfo") && sel.type === k && active}
                usable={usable} locked={!usable && canClick} reason={!usable && canClick ? lockReason(k) : undefined} onClick={() => onHand(side, k, usable)} />;
            })}
          </div>
        )}
        {canClick && !anyUsable && items.length > 0 && !g.draft && <p className="gq-handwhy">{danger !== null ? "You can't place a piece now: your Marshal is under attack." : "No square is open for these pieces right now."}</p>}
      </section>
    );
  };

  // the selected piece (or tower): who it belongs to, what is inside, how it moves
  const coach = (() => {
    if (!tips || result) return null;
    let text: ReactNode = null;
    if (g.draft) {
      if (!humanTurn) text = `${sideName(g.turn)} is placing pieces.`;
      else text = g.placed[g.turn] === 0 ? "Place your Marshal first: it is already picked, tap a shaded square." : `${sel?.kind === "hand" ? "Tap a shaded square to place the picked piece." : "Pick a piece in the hand, then tap a shaded square."} Pieces you keep in hand can be placed later, during the game.`;
    } else if (humanTurn && danger !== null) {
      text = "Your Marshal is attacked. Move it, capture the attacker, or put a piece in the way, from the board or from your hand. The pieces that can help are the ones you can tap.";
    } else if (humanTurn && lastUndo && lastUndo.m.k === "d" && !lastUndo.draft && !human[lastUndo.turn]) {
      text = <>{sideName(lastUndo.turn)} placed a {PIECES[lastUndo.m.type].name} from its hand. You can do this too: tap a piece in your hand.</>;
    } else if (humanTurn) {
      text = <>Goal: capture the enemy Marshal (the crown). Tap one of your pieces, or a piece in your hand. <span className="gq-legend"><Swatch k="move" /> move <Swatch k="stack" /> climb on your piece <Swatch k="capture" /> capture</span></>;
    } else text = `${sideName(g.turn)} is thinking…`;
    return (
      <section className="gq-panel gq-infocard gq-coach" aria-live="polite">
        <p>{text}</p>
        <button type="button" className="gq-textbtn gq-hidetips" onClick={() => setTipsOn(false)}>Hide tips</button>
      </section>
    );
  })();

  const info = (() => {
    if (!sel) return coach;
    if (sel.kind === "hand" || sel.kind === "handinfo") {
      const type = sel.type, side = sel.kind === "handinfo" ? sel.side : g.turn;
      const r = dropRows(g, side);
      const ex = explorer(type, 1, side);
      const why = sel.kind === "handinfo" ? (g.draft && g.placed[side] === 0 && type !== MARSHAL ? "Place your Marshal first." : danger !== null ? "You can't place it now: your Marshal is under attack, and placing it would not save it." : "No square is open for it right now.") : null;
      return (
        <section className="gq-panel gq-infocard" aria-live="polite">
          <div className="gq-infohead">
            <span className="gq-infotoken"><Disc piece={side === 0 ? type : -type} label={false} /></span>
            <div><b>{PIECES[type].name} · in {pvp ? `${SIDE_NAME[side]}'s` : "your"} hand</b>
              <small>{g.draft ? "Tap a shaded square to place it." : r ? `Tap a marked square to place it: rows ${r[0] + 1}–${r[1] + 1}, up to your most advanced piece.` : ""}</small></div>
          </div>
          {why && <p className="gq-why">{why}</p>}
          {!why && !g.draft && <p className="gq-cardline">You can also place it on top of your own pieces (+), but not on a Marshal or a full tower.</p>}
          <div className="gq-infobody">
            <Board board={ex.board} marks={ex.marks} crop={ex.crop} viewerWhite={viewerWhite} size="mini" coords={false} label={`${PIECES[type].name} moves`} />
            <div><p className="gq-cap">Once placed, it moves like this:</p><p>{PIECES[type].short}</p></div>
          </div>
          {onOpenRules && <button type="button" className="gq-textbtn gq-more" onClick={() => onOpenRules(type, 1)}>More about the {PIECES[type].name} ›</button>}
        </section>
      );
    }
    const t = g.board[sel.sq];
    if (!t.length) return coach;
    const q = t[t.length - 1], type = Math.abs(q), tier = t.length, side = owner(q);
    const mine = sel.kind === "sq";
    const stuck = sel.kind === "peek" && canAct && side === g.turn && !g.draft;
    const ex = explorer(type, Math.min(3, tier), side);
    const counts = { move: 0, capture: 0, stack: 0 };
    if (mine) for (const s of marks.values()) { if (s.includes("capture")) counts.capture++; if (s.includes("stack") || s.includes("betray")) counts.stack++; if (s.includes("move") || s.includes("jump")) counts.move++; }
    const total = counts.move + counts.capture + counts.stack;
    const parts = [counts.move && `${counts.move} move${counts.move > 1 ? "s" : ""}`, counts.capture && `${counts.capture} capture${counts.capture > 1 ? "s" : ""}`, counts.stack && `${counts.stack} stack${counts.stack > 1 ? "s" : ""}`].filter(Boolean).join(", ");
    const whose = side === g.turn && canAct ? (pvp ? `${SIDE_NAME[side]}'s` : "Your") : possessive(side);
    const title = tier > 1 ? `${SIDE_NAME[side]} tower · ${tier} high` : mine ? PIECES[type].name : `${whose} ${PIECES[type].name}${!mine && side !== g.turn && !pvp ? " · their piece" : ""}`;
    return (
      <section className="gq-panel gq-infocard" aria-live="polite">
        <div className="gq-infohead">
          <span className="gq-infotoken"><Disc piece={q} label={false} /></span>
          <div>
            <b>{title}</b>
            <small>{tier > 1 ? `${whose} ${PIECES[type].name} on top controls it · ` : ""}{tierLine(type, tier)}</small>
          </div>
        </div>
        {tier > 1 && (
          <ol className="gq-towerlist" aria-label="Pieces in the tower, top first">
            {[...t].reverse().map((p, i) => (
              <li key={i}><span className="gq-tltoken"><Disc piece={p} label={false} /></span>{SIDE_NAME[owner(p)]} {nameOf(p)}
                <span className="gq-tltag">{i === 0 ? "on top · moves" : owner(p) !== side ? "trapped below" : "below"}</span></li>
            ))}
          </ol>
        )}
        {mine && <p className="gq-cardline">{total ? `Right now: ${total} square${total > 1 ? "s" : ""} (${parts}).` : "Right now: no legal move."}</p>}
        {stuck && <p className="gq-why">{stuckReason(g, sel.sq)}</p>}
        {!mine && !stuck && <p className="gq-cardline gq-muted">Hollow rings: where it could go on its next turn.</p>}
        <div className="gq-infobody">
          <Board board={ex.board} marks={ex.marks} crop={ex.crop} viewerWhite={viewerWhite} size="mini" coords={false} label={`${PIECES[type].name} moves`} />
          <div>
            <p>{PIECES[type].short}</p>
            {tier > 1 && <p className="gq-tiernote">{tierNote(type, Math.min(3, tier))}</p>}
            {JUMPS[type] && <p className="gq-legend"><Swatch k="move" /> step <Swatch k="jump" /> jump over pieces</p>}
          </div>
        </div>
        {onOpenRules && <button type="button" className="gq-textbtn gq-more" onClick={() => onOpenRules(type, Math.min(3, tier))}>More about the {PIECES[type].name} ›</button>}
      </section>
    );
  })();

  const play2 = entries.filter((e) => !e.draft);
  const setupN = entries.length - play2.length;
  const rows: [Entry | undefined, Entry | undefined][] = [];
  for (let i = 0; i < play2.length; i += 2) rows.push([play2[i], play2[i + 1]]);
  const cellOf = (e: Entry | undefined, last: boolean) => e
    ? <span className={`gq-mv ${last ? "gq-mvlast" : ""}`}>{e.type ? <PieceIcon type={e.type} className={`gq-mvicon ${e.side === 0 ? "gq-w" : "gq-b"}`} /> : null}{e.text}</span>
    : <span />;
  const lastText = play2.length ? play2[play2.length - 1].text : setupN ? `Setup · ${setupN} placements` : "";

  const statusTitle = (() => {
    if (thinking) return thinking.loading ? `Getting ${BOT_NAME[setup.opp]} ready…` : `${BOT_NAME[setup.opp]} is thinking…`;
    if (result) return endTitle;
    const who = sideName(g.turn);
    if (g.draft) return who === "You" ? (g.placed[g.turn] === 0 ? "Place your Marshal" : "Place your army") : pvp ? `${who}: place your ${g.placed[g.turn] === 0 ? "Marshal" : "army"}` : `${who} is placing`;
    if (danger !== null && humanTurn) return pvp ? `${SIDE_NAME[g.turn]}'s Marshal is attacked` : "Your Marshal is attacked";
    return who === "You" ? "Your turn" : pvp ? `${who}'s turn` : `${who} to move`;
  })();
  const dangerText = (() => {
    if (danger === null || !humanTurn || !attackers.length) return null;
    const a = attackers[0], at = g.board[a];
    return `${pvp ? `${SIDE_NAME[g.turn]}'s` : "Your"} Marshal on ${sqName(danger)} is attacked by the ${nameOf(at[at.length - 1])} on ${sqName(a)}${attackers.length > 1 ? ` (and ${attackers.length - 1} more)` : ""}. Move it, block, or capture the attacker.`;
  })();
  // on phones the bar under the board already says whose turn it is: the card then only shows the last move
  const quiet = !result && !thinking && !g.draft && !botError && !(danger !== null && humanTurn);
  const mb = (n: number) => (n / 1048576).toFixed(n > 10485760 ? 0 : 1);
  const doneOk = legal.some((m) => m.k === "done");
  const placedN = g.placed[g.turn];
  const leftN = PIECE_ORDER.reduce((s, k) => s + g.hand[g.turn][k], 0);

  const endCard = showEnd && result ? (
    <div className="gq-end" role="dialog" aria-label="Game over">
      <div className="gq-endcard">
        <span className={`gq-outcome gq-out-${outcome}`} aria-hidden>{outcome === "draw" ? "=" : <IconCrown />}</span>
        <h3>{endTitle}</h3>
        <p>{endReason}</p>
        <div className="gq-endbtns">
          <button type="button" className="gq-primary" onClick={() => start()}><IconPlay /> Rematch</button>
          {!pvp && outcome === "loss" && <button type="button" className="gq-ghost" onClick={() => { undo(); setShowEnd(false); }}><IconUndo /> Take back my last move</button>}
          <div className="gq-endrow">
            <button type="button" className="gq-textbtn" onClick={() => setScreen("lobby")}>New game</button>
            <button type="button" className="gq-textbtn" onClick={() => setShowEnd(false)}>View board</button>
          </div>
        </div>
        {setup.opp === "classic" && outcome === "loss" && setup.level !== "easy" && (
          <button type="button" className="gq-textbtn gq-easier" onClick={() => start({ ...setup, level: "easy" })}>Too hard? Try Easy</button>
        )}
      </div>
    </div>
  ) : null;

  return (
    <div className="gq-play" ref={playRef}>
      <div className="gq-boardcol">
        {bar(topSide)}
        <div className="gq-boardstage">
          <Board board={g.board} viewerWhite={viewerWhite} marks={marks} selected={sel && sel.kind !== "hand" && sel.kind !== "handinfo" ? sel.sq : null}
            selectStyle={sel?.kind === "peek" ? "peek" : "sel"} lastMove={lastMove} lastCaptured={lastCaptured} animId={tick + replay}
            danger={danger} attackers={attackers} checkTag={!result} pill={danger !== null && !result && humanTurn ? (pvp ? `${SIDE_NAME[g.turn]}'s Marshal is under attack` : "Your Marshal is under attack") : null}
            onSquare={onSquare} interactive selectable={selectable} ghostPiece={ghostPiece} popover={popover} onClosePopover={() => setPopover(null)}
            nudge={nudge} toast={toast} zoneEdge={zoneEdge}
            overlay={<>
              {endCard}
              {setupDone && <div className="gq-flash" onClick={() => setSetupDone(false)} role="status"><div><b>Setup done</b><span>White moves first</span></div></div>}
            </>} />
        </div>
        {bar(bottomSide)}
      </div>

      <aside className="gq-side">
        <section className={`gq-panel gq-status ${danger !== null && humanTurn ? "gq-alert" : ""} ${humanTurn && !g.draft ? "gq-myturn" : ""} ${quiet ? "gq-quiet" : ""} ${quiet && !narration && !note ? "gq-empty" : ""}`} aria-live="polite">
          <div className="gq-statusline">
            {!result && <span className={`gq-sidedot gq-big ${g.turn === 0 ? "gq-w" : "gq-b"}`} aria-hidden />}
            <b>{statusTitle}</b>
            <span className="gq-mode">{g.mode === "beginner" ? "Beginner" : "Advanced"}{setup.opp === "classic" ? ` · ${LEVELS[setup.level].label}` : ""}</span>
          </div>
          {thinking?.loading && (
            <>
              <span className={`gq-progress ${load && load.total ? "" : "gq-indet"}`}><span style={load && load.total ? { width: `${Math.min(100, (100 * load.loaded) / load.total)}%` } : undefined} /></span>
              <small>First time only: downloading its network{load && load.loaded ? ` (${mb(load.loaded)}${load.total ? ` of ${mb(load.total)}` : ""} MB)` : " (about 20 MB)"}. Cached for next time.</small>
              {slowLoad && <button type="button" className="gq-textbtn gq-left" onClick={() => setSetup((s) => ({ ...s, opp: "classic" }))}>Play the Classic bot instead</button>}
            </>
          )}
          {thinking && !thinking.loading && (thinking.total > 0
            ? <span className="gq-progress"><span style={{ width: `${(100 * thinking.done) / thinking.total}%` }} /></span>
            : <span className="gq-progress gq-indet"><span /></span>)}
          {!thinking && narration && !result && (
            <button type="button" className="gq-narr" onClick={() => setReplay((r) => r + 1000)} title="Show the last move again">
              {lastUndo && lastUndo.m.k !== "done" && <PieceIcon type={lastUndo.m.k === "d" ? lastUndo.m.type : Math.abs(lastUndo.squares[0][1][lastUndo.squares[0][1].length - 1])} className={`gq-mvicon ${lastUndo.turn === 0 ? "gq-w" : "gq-b"}`} />}
              <span>{narration}</span>
            </button>
          )}
          {dangerText && !thinking && <small className="gq-alerttext">{dangerText}</small>}
          {note && <small key={note.id} className={`gq-note ${note.warn ? "gq-warn" : ""}`} role="status">{note.text}</small>}
          {botError && (
            <div className="gq-errrow">
              <small className="gq-err">{BOT_NAME[setup.opp]} stopped unexpectedly ({botError}).</small>
              <div className="gq-draftbtns">
                <button type="button" className="gq-ghost gq-sm" onClick={() => { setBotError(null); setTick((t) => t + 1); }}>Try again</button>
                {setup.opp !== "classic" && <button type="button" className="gq-ghost gq-sm" onClick={() => { setBotError(null); setSetup((s) => ({ ...s, opp: "classic" })); }}>Play the Classic bot instead</button>}
              </div>
            </div>
          )}
          {result && (
            <>
              <small>{endReason}</small>
              <div className="gq-draftbtns">
                <button type="button" className="gq-primary gq-sm" onClick={() => start()}><IconPlay /> Rematch</button>
                {!showEnd && <button type="button" className="gq-ghost gq-sm" onClick={() => setShowEnd(true)}>Show result</button>}
              </div>
            </>
          )}
          {g.draft && humanTurn && (
            <>
              <div className="gq-draftbtns">
                <button type="button" className={`${placedN >= 8 ? "gq-primary" : "gq-ghost"} gq-sm`} disabled={!doneOk} onClick={() => play({ k: "done" })}><IconCheck /> Done placing</button>
                <button type="button" className="gq-ghost gq-sm" onClick={() => setAutoDraft((a) => (g.turn === 0 ? [true, a[1]] : [a[0], true]))} disabled={autoDraft[g.turn]}><IconSpark /> Place the rest for me</button>
              </div>
              <small className="gq-caption">{doneOk ? `${placedN} placed · ${leftN} in hand. Pieces you keep can be placed later. Press Done placing when finished.` : "Place your Marshal first."}
                {g.done[1 - g.turn] ? ` ${sideName(1 - g.turn)} ${sideName(1 - g.turn) === "You" ? "are" : "is"} ready: keep placing until you press Done placing.` : ""}</small>
            </>
          )}
        </section>

        {hand(topSide)}
        {info}
        {hand(bottomSide)}

        <section className={`gq-panel gq-moves ${movesOpen ? "gq-open" : ""}`}>
          <button type="button" className="gq-movestoggle" onClick={() => setMovesOpen((v) => !v)} aria-expanded={movesOpen}>
            <span>Moves · {play2.length}</span><span className="gq-movelast">{lastText && `last: ${lastText}`}</span><span aria-hidden>{movesOpen ? "▾" : "▸"}</span>
          </button>
          <div className="gq-cardhead gq-moveshead">Moves</div>
          <div className="gq-movelist" ref={listRef}>
            {rows.length > 0 && <div className="gq-mvrow gq-mvhead" aria-hidden><span>#</span><span>{sideName(0)}</span><span>{sideName(1)}</span></div>}
            {setupN > 0 && <div className="gq-setuprow">Setup · {setupN} placement{setupN > 1 ? "s" : ""}</div>}
            {rows.length === 0 && setupN === 0 && <p className="gq-muted gq-small">No moves yet.</p>}
            {rows.map(([a, b], i) => {
              const lastRow = i === rows.length - 1;
              return (
                <div key={i} className={`gq-mvrow ${i % 2 ? "gq-odd" : ""}`}>
                  <span className="gq-mvn">{i + 1}.</span>{cellOf(a, lastRow && !b)}{cellOf(b, lastRow && !!b)}
                </div>
              );
            })}
            {result && <div className="gq-setuprow gq-overrow">Game over · {endTitle}</div>}
          </div>
        </section>

        <div className="gq-tools">
          {confirmLeave ? (
            <div className="gq-confirm" role="alertdialog" aria-label="Leave this game?">
              <span>Leave this game?</span>
              <button type="button" className="gq-primary gq-sm" onClick={leave}>Leave</button>
              <button type="button" className="gq-ghost gq-sm" onClick={() => setConfirmLeave(false)}>Stay</button>
            </div>
          ) : (
            <>
              {(() => {
                const can = !!g.stack.length && (pvp || g.stack.some((s) => human[s.turn]));
                return <button type="button" className="gq-tool" onClick={undo} disabled={!can} title={can ? "Undo" : "Nothing to undo yet"} aria-label="Undo"><IconUndo /><span>Undo</span></button>;
              })()}
              <button type="button" className="gq-tool" onClick={() => setViewerWhite((v) => !v)} title="Flip board" aria-label="Flip board"><IconFlip /><span>Flip</span></button>
              <div className="gq-settingswrap">
                <button type="button" className={`gq-tool ${showSettings ? "gq-on" : ""}`} onClick={() => setShowSettings((v) => !v)} title="Display" aria-label="Display" aria-expanded={showSettings}><IconGear /><span>Display</span></button>
                {showSettings && (
                  <div className="gq-settings" role="dialog" aria-label="Display">
                    <label>Pieces</label>
                    <Seg label="Pieces" value={settings.pieces} onChange={(v) => settings.setPieces(v)} options={[{ v: "symbols", label: "Symbols" }, { v: "kanji", label: "Kanji" }]} />
                    <label>Short names on pieces</label>
                    <Seg label="Short names on pieces" value={settings.labels ? "on" : "off"} onChange={(v) => settings.setLabels(v === "on")} options={[{ v: "on", label: "Show" }, { v: "off", label: "Hide" }]} />
                    <small className="gq-hint">Hidden when the board is small. Tap any piece to see its name.</small>
                    <label>Tips</label>
                    <Seg label="Tips" value={tips ? "on" : "off"} onChange={(v) => setTipsOn(v === "on")} options={[{ v: "on", label: "On" }, { v: "off", label: "Off" }]} />
                    <button type="button" className="gq-textbtn" onClick={close}>Close</button>
                  </div>
                )}
              </div>
              {onOpenRules && (() => {
                const st = sel && sel.kind !== "hand" && sel.kind !== "handinfo" ? g.board[sel.sq] : null;
                const type = sel?.kind === "hand" || sel?.kind === "handinfo" ? sel.type : st && st.length ? Math.abs(st[st.length - 1]) : undefined;
                return <button type="button" className="gq-tool" onClick={() => onOpenRules(type, st?.length)} title="Rules" aria-label="Rules"><IconHelp /><span>Rules</span></button>;
              })()}
              <button type="button" className="gq-tool gq-tool-wide" onClick={() => (g.stack.filter((u) => !u.draft).length >= 2 && !result ? setConfirmLeave(true) : leave())} title="New game" aria-label="New game"><IconHome /><span>New game</span></button>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
