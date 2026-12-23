"use client";
/**
 * "Learn Gungi in 2 minutes": one idea per step, then a piece reference and the advanced extras.
 * Every diagram is computed by the rules engine, so the pictures cannot drift from the rules the game uses.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FORT, GENERAL, Game, LANCER, MARSHAL, NINJA, SAMURAI, SOLDIER, TACT, JUMPS } from "../engine/game";
import { PIECE_ORDER, PIECES } from "../engine/pieces";
import { draftMove } from "../ai/classic";
import { Board, type Mark } from "./Board";
import { Disc } from "./Tower";
import { after, explorer, marksOf, movesFrom, position, sq } from "./diagrams";
import { tierNote } from "./tierText";
import { IconLeft, IconPlay, IconRight } from "./icons";

const crop = (x0: number, x1: number, y0: number, y1: number) => ({ x0, x1, y0, y1 });
const hand1 = (type: number) => { const h = [new Array(15).fill(0), new Array(15).fill(0)]; h[0][type] = 1; return h; };

function Pair({ a, b }: { a: ReactNode; b: ReactNode }) {
  return (
    <div className="gq-pair">
      <figure><figcaption>Before</figcaption>{a}</figure>
      <span className="gq-arrow" aria-hidden>→</span>
      <figure><figcaption>After</figcaption>{b}</figure>
    </div>
  );
}

/** step 2: a Samurai to try the real gesture on (tap the piece, then a dot) */
function TryMove() {
  const home = sq(2, 2);
  const [at, setAt] = useState(home);
  const [selected, setSelected] = useState(false);
  const [last, setLast] = useState<{ from: number; to: number; id: number } | null>(null);
  const g = useMemo(() => position({ [at]: [SAMURAI] }), [at]);
  const marks = selected ? marksOf(movesFrom(g, at).filter(([, m]) => m !== "from")) : undefined;
  useEffect(() => {
    if (at === home) return;
    const id = setTimeout(() => { setAt(home); setLast(null); }, 1500);
    return () => clearTimeout(id);
  }, [at, home]);
  const onSquare = (s: number) => {
    if (s === at) { setSelected((v) => !v); return; }
    if (selected && marks?.has(s)) { setLast({ from: at, to: s, id: Date.now() }); setAt(s); setSelected(false); return; }
    setSelected(false);
  };
  return (
    <div className="gq-try">
      <Board board={g.board} marks={marks} selected={selected ? at : null} interactive onSquare={onSquare} size="mini" coords={false} crop={crop(0, 4, 0, 4)}
        lastMove={last ? { k: "m", from: last.from, to: last.to, mode: 0 } : null} animId={last?.id ?? 0} ghostPiece={selected ? SAMURAI : null}
        selectable={selected ? undefined : new Set([at])} label="Try it: tap the Samurai, then a dot" />
      <p className="gq-figcap">Try it: tap the piece, then a dot.</p>
    </div>
  );
}

export interface GungiRulesProps {
  onPlay?: () => void;
  /** the guide step (to keep it when the tab is left and opened again); without it the step is kept inside */
  step?: number;
  onStep?: (s: number) => void;
  /** open the reference card of this piece, at this tier (a new id scrolls again) */
  focus?: { type: number; tier: number; id: number } | null;
  /** shown as "Back to your game" while a game is in progress */
  onBackToGame?: () => void;
  /** the last step starts a Beginner game against the Classic bot (Easy) */
  onPlayBeginner?: () => void;
}

export function GungiRules({ onPlay, step: stepProp, onStep, focus, onBackToGame, onPlayBeginner }: GungiRulesProps) {
  const [ownStep, setOwnStep] = useState(0);
  const step = stepProp ?? ownStep;
  const setStep = (s: number) => { setOwnStep(s); onStep?.(s); };
  const [tier, setTier] = useState(1);
  const [flash, setFlash] = useState<number | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  const D = useMemo(() => {
    const goal = position({ [sq(4, 1)]: [GENERAL], [sq(4, 5)]: [-MARSHAL], [sq(2, 0)]: [MARSHAL] });
    const goalMarks = marksOf([[sq(4, 1), "from"], [sq(4, 2), "move"], [sq(4, 3), "move"], [sq(4, 4), "move"], [sq(4, 5), "capture"]]);
    if (!goal.pseudo(0).some((m) => m.k === "m" && m.from === sq(4, 1) && m.to === sq(4, 5) && m.mode === 1)) throw new Error("goal diagram: no capture");
    const st0 = position({ [sq(2, 1)]: [SOLDIER], [sq(2, 2)]: [FORT] }, { mode: "beginner" });
    const st1 = after(st0, { k: "m", from: sq(2, 1), to: sq(2, 2), mode: 0 });
    const cap0 = position({ [sq(2, 1)]: [SAMURAI], [sq(2, 2)]: [-LANCER] });
    const cap1 = after(cap0, { k: "m", from: sq(2, 1), to: sq(2, 2), mode: 1 });
    const dropG = position({ [sq(4, 0)]: [MARSHAL], [sq(2, 2)]: [SOLDIER], [sq(6, 4)]: [SAMURAI], [sq(3, 3)]: [-LANCER], [sq(5, 6)]: [NINJA, -SOLDIER], [sq(4, 8)]: [-MARSHAL] }, { hand: hand1(SOLDIER) });
    const dropMarks = marksOf(dropG.drops(0).filter((m) => m.k === "d" && m.type === SOLDIER && !m.betray)
      .map((m) => [(m as { to: number }).to, dropG.board[(m as { to: number }).to].length ? "stack" : "drop"] as [number, Mark]));
    const mate = position({ [sq(1, 0)]: [MARSHAL], [sq(0, 1)]: [-GENERAL], [sq(1, 1)]: [-GENERAL], [sq(7, 8)]: [-MARSHAL] }, { mode: "beginner" });
    if (mate.moves().length !== 0 || !mate.attacked(0)) throw new Error("mate diagram is not a mate");
    const ms = mate.marshalSq(0)!;
    const mateAttackers = [sq(0, 1), sq(1, 1)].filter((s) => mate.hits(s, ms, 1));
    const bet0 = position({ [sq(1, 1)]: [TACT], [sq(2, 2)]: [-SOLDIER] }, { hand: hand1(SOLDIER) });
    const bet1 = after(bet0, { k: "m", from: sq(1, 1), to: sq(2, 2), mode: 3 });
    const dr = new Game("advanced");
    for (let i = 0; i < 60 && dr.draft; i++) dr.push(draftMove(dr));
    return { goal, goalMarks, st0, st1, cap0, cap1, dropG, dropMarks, mate, mateAttackers, bet0, bet1, draftEnd: dr.board, beginner: new Game("beginner").board };
  }, []);

  const steps: { title: string; text: ReactNode; fig: ReactNode }[] = [
    {
      title: "Capture the Marshal",
      text: <>Each player has one <b>Marshal</b> (the crown). Capture your opponent&apos;s Marshal and you win.</>,
      fig: <div className="gq-figwrap"><Board board={D.goal.board} marks={D.goalMarks} size="mini" coords={false} crop={crop(1, 7, 0, 6)} label="Your General can capture the black Marshal" />
        <p className="gq-figcap">Here your General (the star) can capture the black Marshal.</p></div>,
    },
    {
      title: "Move one piece",
      text: <>On your turn, move one piece. Each kind moves its own way. Tap a piece to see its moves as dots, then tap a dot.</>,
      fig: <TryMove />,
    },
    {
      title: "Stack into towers",
      text: <>Land on one of your pieces to stand on top of it. The higher a piece stands, the <b>farther</b> it moves. The number shows the height.</>,
      fig: <Pair a={<Board board={D.st0.board} marks={marksOf([[sq(2, 1), "from"], [sq(2, 2), "stack"]])} size="mini" coords={false} crop={crop(0, 4, 0, 4)} />}
        b={<Board board={D.st1.board} marks={marksOf(movesFrom(D.st1, sq(2, 2)))} size="mini" coords={false} crop={crop(0, 4, 0, 4)} />} />,
    },
    {
      title: "Capture",
      text: <>Move onto an enemy piece to capture it. You can capture a tower only if it is <b>not taller</b> than your piece; every enemy piece in it is removed.</>,
      fig: <Pair a={<Board board={D.cap0.board} marks={marksOf([[sq(2, 1), "from"], [sq(2, 2), "capture"]])} size="mini" coords={false} crop={crop(0, 4, 0, 4)} />}
        b={<Board board={D.cap1.board} size="mini" coords={false} crop={crop(0, 4, 0, 4)} lastMove={{ k: "m", from: sq(2, 1), to: sq(2, 2), mode: 1 }} />} />,
    },
    {
      title: "Place from your hand",
      text: <>Instead of moving, take a piece from your <b>hand</b> and place it on your side: up to your most advanced piece (the dots), or on top of one of your pieces (+).</>,
      fig: (
        <div className="gq-figwrap">
          <Board board={D.dropG.board} marks={D.dropMarks} size="mini" coords={false} zoneEdge={{ row: 4, side: 0, label: "your side ends here" }} label="Where a Soldier from your hand can go" />
          <div className="gq-demohand"><span>Your hand:</span><span className="gq-hchip gq-sel"><Disc piece={SOLDIER} label={false} /><span className="gq-hname">Soldier</span></span></div>
        </div>
      ),
    },
    {
      title: "Protect your Marshal",
      text: <>Your Marshal must never be left where it can be captured. If it is attacked and no move can save it, the game is over: you <b>lose</b>.</>,
      fig: <div className="gq-figwrap"><Board board={D.mate.board} danger={D.mate.marshalSq(0)} attackers={D.mateAttackers} size="mini" coords={false} crop={crop(0, 4, 0, 4)} label="Checkmate: the two black Generals attack the white Marshal" />
        <p className="gq-figcap">Both black Generals attack the white Marshal, and it has no safe square.</p></div>,
    },
    {
      title: "That's it!",
      text: <>Start with the <b>Beginner</b> rules: the armies are already set up. The pieces and the Advanced extras are below.</>,
      fig: <Board board={D.beginner} size="mini" coords={false} />,
    },
  ];
  const last = steps.length - 1;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /INPUT|TEXTAREA/.test(el.tagName)) return;
      if (e.key === "ArrowRight") setStep(Math.min(last, step + 1));
      if (e.key === "ArrowLeft") setStep(Math.max(0, step - 1));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  // open a piece's card (from the game's Rules button or "More about")
  useEffect(() => {
    if (!focus) return;
    setTier(Math.min(3, Math.max(1, focus.tier)));
    setFlash(focus.type);
    const id = requestAnimationFrame(() => document.getElementById(`gq-ref-${focus.type}`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
    const t = setTimeout(() => setFlash(null), 1400);
    return () => { cancelAnimationFrame(id); clearTimeout(t); };
  }, [focus]);

  const S = steps[step];

  return (
    <div className="gq-learn">
      {onBackToGame && (
        <div className="gq-backbar"><button type="button" className="gq-primary gq-sm" onClick={onBackToGame}><IconLeft /> Back to your game</button></div>
      )}
      <section className="gq-panel gq-guide" aria-label="Learn Gungi in 2 minutes">
        <div className="gq-guide-fig" key={step}
          onPointerDown={(e) => { swipe.current = { x: e.clientX, y: e.clientY }; }}
          onPointerUp={(e) => {
            const s = swipe.current; swipe.current = null;
            if (!s) return;
            const dx = e.clientX - s.x, dy = e.clientY - s.y;
            if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) setStep(dx < 0 ? Math.min(last, step + 1) : Math.max(0, step - 1));
          }}>{S.fig}</div>
        <div className="gq-guide-text">
          <span className="gq-kicker">Learn Gungi in 2 minutes · {step + 1}/{steps.length}</span>
          <h3>{S.title}</h3>
          <p>{S.text}</p>
          <div className="gq-dotsnav" role="tablist" aria-label="Steps">
            {steps.map((s, i) => <button key={i} type="button" role="tab" aria-selected={i === step} aria-label={s.title} className={i === step ? "gq-on" : ""} onClick={() => setStep(i)} />)}
          </div>
          <div className="gq-guide-btns">
            <button type="button" className="gq-ghost" onClick={() => setStep(step - 1)} disabled={step === 0}><IconLeft /> Back</button>
            {step < last
              ? <button type="button" className="gq-primary" onClick={() => setStep(step + 1)}>Next <IconRight /></button>
              : (onPlayBeginner ?? onPlay) && <button type="button" className="gq-primary" onClick={onPlayBeginner ?? onPlay}><IconPlay /> Play your first game</button>}
          </div>
          {step === last && onPlayBeginner && onPlay && <button type="button" className="gq-textbtn gq-chooseopp" onClick={onPlay}>Choose an opponent</button>}
        </div>
      </section>

      <section aria-label="Pieces">
        <div className="gq-sechead">
          <h3>The 14 pieces</h3>
          <p className="gq-muted gq-secsub">Moves from the middle of an empty board. Forward is up.</p>
          <div className="gq-seg" role="radiogroup" aria-label="Tier">
            {[1, 2, 3].map((t) => <button key={t} type="button" role="radio" aria-checked={tier === t} className={tier === t ? "gq-on" : ""} onClick={() => setTier(t)}>Tier {t}</button>)}
          </div>
        </div>
        <p className="gq-reflegend"><span className="gq-swatch gq-sw-move" aria-hidden /> can move here <span className="gq-swatch gq-sw-jump" aria-hidden /> jumps over pieces <span className="gq-swatch gq-sw-from" aria-hidden /> the piece{tier > 1 ? ` (on a tower of ${tier})` : ""}</p>
        <div className="gq-ref">
          {PIECE_ORDER.map((k) => {
            const ex = explorer(k, tier);
            return (
              <article key={k} id={`gq-ref-${k}`} className={`gq-panel gq-refcard ${flash === k ? "gq-flashcard" : ""}`}>
                <div className="gq-refhead"><span className="gq-reftoken"><Disc piece={k} label={false} /></span><b>{PIECES[k].name}</b>{JUMPS[k] && <span className="gq-tag">jumps</span>}</div>
                <Board board={ex.board} marks={ex.marks} crop={ex.crop} size="mini" coords={false} labels={false} label={`${PIECES[k].name} moves on tier ${tier}`} />
                <p>{PIECES[k].short}</p>
                {tier > 1 && <p className="gq-tiernote">{tierNote(k, tier)}</p>}
              </article>
            );
          })}
        </div>
      </section>

      <details className="gq-panel gq-adv">
        <summary>Advanced rules</summary>
        <div className="gq-advgrid">
          <div>
            <h4>Set up your own army</h4>
            <p>The board starts empty. Players take turns placing pieces in their own three rows, Marshal first, then press <b>Done placing</b>. White moves first.</p>
            <Board board={D.draftEnd} size="mini" coords={false} />
          </div>
          <div>
            <h4>Betrayal</h4>
            <p>When the <b>Tactician</b> stacks on enemy pieces, they can switch to your side. You pay one matching piece from your hand for each.</p>
            <Pair a={<Board board={D.bet0.board} marks={marksOf([[sq(1, 1), "from"], [sq(2, 2), "betray"]])} size="mini" coords={false} crop={crop(0, 4, 0, 4)} />}
              b={<Board board={D.bet1.board} size="mini" coords={false} crop={crop(0, 4, 0, 4)} />} />
          </div>
          <div>
            <h4>Towers of 3</h4>
            <p>Towers can be 3 pieces high, and the Marshal may climb onto towers too. Nothing ever stacks on a Marshal.</p>
          </div>
          <div>
            <h4>Draws</h4>
            <p>The same position four times, only the two Marshals left, or 400 moves.</p>
          </div>
        </div>
      </details>
    </div>
  );
}
