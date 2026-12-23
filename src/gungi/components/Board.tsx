import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import type { Move } from "../engine/game";
import { sqName } from "../engine/pieces";
import { Disc, Tower, towerLabel } from "./Tower";

/**
 * Board marks.
 * move / drop / jump: a dot (a diamond for a jump) on an empty square
 * capture: vermilion corner wedges and a tint, drawn on the square so they read on any piece colour
 * stack: an ink ring around your own piece and a "+" badge (the piece climbs on top)
 * betray: the stack ring with a "⇄" badge
 * blocked: an enemy tower too tall to take (dotted ring and a lock)
 * peek: hollow rings, where an inspected piece could go; not clickable
 * zone, from: setup and diagram helpers
 */
export type Mark = "move" | "capture" | "stack" | "drop" | "jump" | "zone" | "blocked" | "from" | "betray" | "peek";

export interface PopOption { label: string; sub: string; tone?: "cap" | "stk" | "bet" | "mv"; pick: () => void }

export interface BoardProps {
  board: number[][];
  viewerWhite?: boolean;
  marks?: Map<number, Mark[]>;
  selected?: number | null;
  /** how the selected square is drawn: a piece you will move, or a piece you only look at */
  selectStyle?: "sel" | "peek";
  lastMove?: Move | null;
  /** the enemy pieces removed by the last move (a capture), drawn fading out under the mover */
  lastCaptured?: number[] | null;
  animId?: number;
  danger?: number | null;
  /** squares of the pieces attacking the Marshal on `danger` (red rings and arrows) */
  attackers?: number[];
  /** a "CHECK" tag on the Marshal's square */
  checkTag?: boolean;
  /** a pill at the top of the board ("Your Marshal is under attack") */
  pill?: string | null;
  onSquare?: (sq: number) => void;
  interactive?: boolean;
  /** your pieces that can move (pointer cursor and hover lift) */
  selectable?: Set<number>;
  /** a faint copy of the selected piece, shown when the mouse is over an empty target */
  ghostPiece?: number | null;
  popover?: { sq: number; from?: number | null; title?: string; options: PopOption[] } | null;
  onClosePopover?: () => void;
  /** a short shake of the piece on this square (a tap that cannot do anything) */
  nudge?: { sq: number; id: number } | null;
  /** a short message near a square ("−Soldier", "Betrayed: ...") */
  toast?: { sq: number; text: string; id: number } | null;
  /** a dashed line after this board row (0..8) with a label: the edge of the drop area */
  zoneEdge?: { row: number; side: number; label: string } | null;
  coords?: boolean;
  crop?: { x0: number; x1: number; y0: number; y1: number };
  size?: "full" | "mini";
  /** small names on the pieces (full boards only by default) */
  labels?: boolean;
  overlay?: ReactNode;
  label?: string;
}

/** display position (row from the top, column from the left) of a square */
export function displayPos(sq: number, viewerWhite: boolean, crop = { x0: 0, x1: 8, y0: 0, y1: 8 }) {
  const x = sq % 9, y = (sq / 9) | 0;
  return viewerWhite ? { r: crop.y1 - y, c: x - crop.x0 } : { r: y - crop.y0, c: crop.x1 - x };
}

const MARK_TEXT: [Mark, string][] = [
  ["capture", ", capture"], ["betray", ", betrayal possible"], ["stack", ", stack on top"], ["blocked", ", too tall to take"],
  ["move", ", move here"], ["jump", ", jump here"], ["drop", ", place here"],
];

const TONE_ICON: Record<NonNullable<PopOption["tone"]>, ReactNode> = {
  cap: <svg viewBox="0 0 16 16" aria-hidden><path d="M1 1h6L1 7z M15 1v6L9 1z M1 15V9l6 6z M15 15H9l6-6z" fill="currentColor" /></svg>,
  stk: <span aria-hidden>+</span>,
  bet: <span aria-hidden>⇄</span>,
  mv: <span aria-hidden>→</span>,
};

export function Board({
  board, viewerWhite = true, marks, selected = null, selectStyle = "sel", lastMove = null, lastCaptured = null, animId = 0, danger = null,
  attackers, checkTag = false, pill = null, onSquare, interactive = false, selectable, ghostPiece = null, popover = null, onClosePopover,
  nudge = null, toast = null, zoneEdge = null, coords = true, crop = { x0: 0, x1: 8, y0: 0, y1: 8 }, size = "full", labels, overlay, label = "Gungi board",
}: BoardProps) {
  const cols = crop.x1 - crop.x0 + 1, rows = crop.y1 - crop.y0 + 1;
  const showLabels = labels ?? size === "full";
  const popRef = useRef<HTMLDivElement>(null);
  const attackSet = new Set(attackers ?? []);

  // the landing menu: Esc, keys 1-9, and any press outside it
  useEffect(() => {
    if (!popover) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClosePopover?.();
      const n = Number(e.key);
      if (n >= 1 && n <= popover.options.length) { e.preventDefault(); popover.options[n - 1].pick(); }
    };
    const onDown = (e: PointerEvent) => {
      if (popRef.current && e.target instanceof Node && popRef.current.contains(e.target)) return;
      onClosePopover?.();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    popRef.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown, true); };
  }, [popover, onClosePopover]);

  const cells: ReactNode[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = viewerWhite ? crop.x0 + c : crop.x1 - c;
      const y = viewerWhite ? crop.y1 - r : crop.y0 + r;
      const sq = y * 9 + x;
      const t = board[sq];
      const mk = marks?.get(sq) ?? [];
      const has = (m: Mark) => mk.includes(m);
      const isLastTo = !!lastMove && lastMove.k !== "done" && lastMove.to === sq;
      const isLastFrom = !!lastMove && lastMove.k === "m" && lastMove.from === sq;
      let anim: CSSProperties | undefined;
      let animClass = "";
      if (isLastTo && lastMove) {
        if (lastMove.k === "m") {
          const a = displayPos(lastMove.from, viewerWhite, crop), b = displayPos(sq, viewerWhite, crop);
          anim = { ["--fx" as string]: a.c - b.c, ["--fy" as string]: a.r - b.r } as CSSProperties;
          animClass = "gq-anim-slide";
        } else animClass = "gq-anim-drop";
      }
      const nudged = !!nudge && nudge.sq === sq;
      const target = has("move") || has("drop") || has("jump") || has("capture") || has("stack") || has("betray");
      const ring = has("stack") || has("betray");
      const badge = has("betray") ? "bet" : has("stack") ? "stk" : has("blocked") ? "lock" : "";
      const cls = [
        "gq-cell", (x + y) % 2 === 1 ? "gq-light" : "gq-dark",
        selected === sq ? (selectStyle === "peek" ? "gq-peeksel" : "gq-sel") : "",
        isLastTo ? "gq-last gq-lastto" : isLastFrom ? "gq-last" : "",
        danger === sq ? "gq-danger" : "",
        attackSet.has(sq) ? "gq-attacker" : "",
        t.length ? "gq-occ" : "",
        target ? "gq-target" : "",
        selectable?.has(sq) ? "gq-selectable" : "",
        popover?.sq === sq ? "gq-poptarget" : "",
        ...mk.map((m) => `gq-mk-${m}`),
        interactive ? "gq-click" : "",
      ].join(" ");
      const markText = MARK_TEXT.find(([m]) => has(m))?.[1] ?? "";
      const content = (
        <>
          {has("capture") && <span className="gq-capfx" aria-hidden />}
          {isLastTo && lastMove?.k === "m" && lastMove.mode === 1 && lastCaptured && lastCaptured.length > 0 && (
            <span key={`c${animId}`} className="gq-captured" aria-hidden><Tower tower={lastCaptured} labels={false} /></span>
          )}
          {t.length > 0 && (
            <span key={isLastTo ? `a${animId}` : nudged ? `n${nudge!.id}` : "s"} className={`gq-towerwrap ${animClass} ${nudged ? "gq-nudge" : ""}`} style={anim}>
              <Tower tower={t} labels={showLabels} />
            </span>
          )}
          {!t.length && ghostPiece != null && (has("move") || has("drop") || has("jump")) && (
            <span className="gq-ghostpc" aria-hidden><Disc piece={ghostPiece} label={false} style={{ transform: "translate(-50%, -50%)" }} /></span>
          )}
          {isLastTo && lastMove?.k === "m" && lastMove.mode === 1 && <span key={`b${animId}`} className="gq-burst" aria-hidden />}
          {ring && <span className="gq-mkring" aria-hidden />}
          {has("blocked") && <span className="gq-mkring gq-mkring-blocked" aria-hidden />}
          {badge && <span className={`gq-mkbadge gq-mkbadge-${badge}`} aria-hidden>{badge === "bet" ? "⇄" : badge === "stk" ? "+" : <LockGlyph />}</span>}
          {attackSet.has(sq) && <span className="gq-attring" aria-hidden />}
          {danger === sq && <span className="gq-dangerring" aria-hidden />}
          {danger === sq && checkTag && <span className="gq-checktag" aria-hidden>CHECK</span>}
          <span className="gq-markdot" aria-hidden />
          {coords && c === 0 && <span className="gq-crank" aria-hidden>{y + 1}</span>}
          {coords && r === rows - 1 && <span className="gq-cfile" aria-hidden>{"abcdefghi"[x]}</span>}
        </>
      );
      const title = t.length ? towerLabel(t) : undefined;
      cells.push(
        interactive ? (
          <button key={sq} type="button" className={cls} onClick={() => onSquare?.(sq)} title={title} aria-label={`${sqName(sq)}: ${towerLabel(t)}${markText}`} data-sq={sq}>
            {content}
          </button>
        ) : (
          <div key={sq} className={cls} data-sq={sq} title={size === "full" ? title : undefined}>
            {content}
          </div>
        ),
      );
    }
  }

  // the landing menu: beside the target square, never over it (on phones a sheet at the bottom of the screen, see the CSS)
  let pop: ReactNode = null;
  if (popover) {
    const p = displayPos(popover.sq, viewerWhite, crop);
    const f = popover.from != null ? displayPos(popover.from, viewerWhite, crop) : null;
    let right = p.c <= (cols - 1) / 2;
    if (f && Math.abs(f.r - p.r) <= 2 && (right ? f.c > p.c : f.c < p.c)) right = !right; // keep the moving piece visible
    if (right && p.c >= cols - 1) right = false;
    if (!right && p.c <= 0) right = true;
    const cy = ((p.r + 0.5) / rows) * 100;
    const cardTop = Math.min(78, Math.max(22, cy));
    const sideX = right ? ((p.c + 1) / cols) * 100 : (p.c / cols) * 100;
    pop = (
      <>
        <span className={`gq-popcaret ${right ? "gq-r" : "gq-l"}`} style={{ left: `${sideX}%`, top: `${cy}%` }} aria-hidden />
        <div ref={popRef} className={`gq-pop ${right ? "gq-pop-r" : "gq-pop-l"}`} style={{ left: `${sideX}%`, top: `${cardTop}%` }}
          role="menu" aria-label={popover.title ?? "Choose how to land"}>
          {popover.title && <div className="gq-poptitle">{popover.title}</div>}
          {popover.options.map((o, i) => (
            <button key={i} type="button" role="menuitem" className={`gq-popbtn gq-tone-${o.tone ?? "mv"}`} onClick={o.pick}>
              <span className="gq-popicon">{TONE_ICON[o.tone ?? "mv"]}</span>
              <span className="gq-poptext"><b>{o.label}</b><span>{o.sub}</span></span>
              <kbd className="gq-popkey" aria-hidden>{i + 1}</kbd>
            </button>
          ))}
          <button type="button" role="menuitem" className="gq-popcancel" onClick={() => onClosePopover?.()}>Cancel</button>
        </div>
      </>
    );
  }

  // arrows from the attackers to the Marshal
  let arrows: ReactNode = null;
  if (danger !== null && attackers && attackers.length) {
    const m = displayPos(danger, viewerWhite, crop);
    arrows = (
      <svg className="gq-arrows" viewBox={`0 0 ${cols} ${rows}`} preserveAspectRatio="none" aria-hidden>
        <defs>
          <marker id="gq-arrowhead" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill="#c8322b" />
          </marker>
        </defs>
        {attackers.map((a) => {
          const s = displayPos(a, viewerWhite, crop);
          const x1 = s.c + 0.5, y1 = s.r + 0.5, x2 = m.c + 0.5, y2 = m.r + 0.5;
          const d = Math.hypot(x2 - x1, y2 - y1) || 1;
          const k = 0.44 / d; // start and stop at the edge of the discs
          return <line key={a} x1={x1 + (x2 - x1) * k} y1={y1 + (y2 - y1) * k} x2={x2 - (x2 - x1) * k} y2={y2 - (y2 - y1) * k} markerEnd="url(#gq-arrowhead)" />;
        })}
      </svg>
    );
  }

  // the edge of the drop area
  let edge: ReactNode = null;
  if (zoneEdge) {
    const beyond = zoneEdge.row + (zoneEdge.side === 0 ? 1 : -1);
    if (beyond >= crop.y0 && beyond <= crop.y1) {
      const ra = viewerWhite ? crop.y1 - zoneEdge.row : zoneEdge.row - crop.y0;
      const rb = viewerWhite ? crop.y1 - beyond : beyond - crop.y0;
      const top = (Math.max(ra, rb) / rows) * 100;
      edge = <div className={`gq-zoneedge ${rb < ra ? "gq-up" : "gq-down"}`} style={{ top: `${top}%` }} aria-hidden><span>{zoneEdge.label}</span></div>;
    }
  }

  let toastEl: ReactNode = null;
  if (toast) {
    const p = displayPos(toast.sq, viewerWhite, crop);
    const left = Math.min(80, Math.max(20, ((p.c + 0.5) / cols) * 100));
    toastEl = <div key={toast.id} className="gq-toast" style={{ left: `${left}%`, top: `${(Math.max(0.6, p.r) / rows) * 100}%` }} role="status">{toast.text}</div>;
  }

  return (
    <div className={`gq-boardwrap gq-${size}`} role={interactive ? "grid" : "img"} aria-label={label}
      style={size === "mini" ? { maxWidth: cols * 40 } : undefined}>
      <div className="gq-board" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)`, aspectRatio: `${cols} / ${rows}`, ["--cols" as string]: cols, ["--rows" as string]: rows } as CSSProperties}>
        {cells}
        {cols === 9 && rows === 9 && [[3, 3], [6, 3], [3, 6], [6, 6]].map(([a, b]) => (
          <span key={`${a}${b}`} className="gq-star" style={{ left: `${(a / 9) * 100}%`, top: `${(b / 9) * 100}%` }} aria-hidden />
        ))}
        {edge}
        {arrows}
        {pill && <div className="gq-boardpill" role="alert">{pill}</div>}
        {toastEl}
        {pop}
        {overlay}
      </div>
    </div>
  );
}

function LockGlyph() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden><rect x="3.5" y="7" width="9" height="7" rx="1.5" fill="currentColor" /><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
  );
}
