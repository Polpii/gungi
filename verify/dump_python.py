"""Reference dump for the faithfulness check of the TypeScript port (src/gungi/engine/game.ts).

Plays random games with a fixed seed in every mode with the Python engine (gungigame.py, the source of truth) and also
builds random 'wild' positions (tall mixed towers, betrayal set-ups, near-mate positions; generators taken from our
check_gungi.py) followed by a few random moves. At every position it writes:
  - the sorted legal moves (sha1 of the sorted list, and the count), and the result (None / +1 / 0 / -1);
  - the search-tree view: leaf() value and its sorted move list (rulebook moves), win-in-one on;
  - the network input encode() and the policy index of every legal move (sha1);
  - the move then played.
Games are stored as their move lists, so the TypeScript side replays them from the start position.
The first games of each mode also store the full move lists (not only hashes) to make a mismatch easy to read.

Usage: python verify/dump_python.py PATH_TO_PYTHON_CODE OUT_DIR [GAMES_PER_MODE] [WILD_PER_KIND] [SEED]
"""
import hashlib
import json
import multiprocessing as mp
import os
import random
import sys
import time

ZERO = sys.argv[1]
OUT = sys.argv[2]
NG = int(sys.argv[3]) if len(sys.argv) > 3 else 1000
NW = int(sys.argv[4]) if len(sys.argv) > 4 else 500
SEED = int(sys.argv[5]) if len(sys.argv) > 5 else 2025
FULL = 3  # games per mode with full move lists
os.environ["ZERO_WIN1"] = "1"
sys.path.insert(0, ZERO)
from gungigame import COUNT, MARSHAL, Game  # noqa: E402


def mstr(m):
    return "done" if m[0] == "done" else ",".join(str(int(v)) if not isinstance(v, str) else v for v in m)


def h(lines):
    return hashlib.sha1("\n".join(lines).encode()).hexdigest()[:16]


def res(v):
    return None if v is None else int(v)


def probe(g, full):
    """everything checked at one position"""
    M = g.moves()
    S = sorted(mstr(m) for m in M)
    r = {"n": len(M), "h": h(S), "r": res(g.result())}
    v, LM, _ = g.leaf()
    LS = sorted(mstr(m) for m in LM)
    r["lv"] = res(v); r["ln"] = len(LM); r["lh"] = h(LS)
    sq, gl = g.encode()
    r["eh"] = h([",".join(map(str, sq.reshape(-1).tolist())), ",".join(map(str, gl.tolist()))])
    r["ih"] = h(sorted(f"{mstr(m)}:{g.index(m)}" for m in M))
    if full:
        r["moves"] = S
    return r, M


def play(args):
    mode, i = args
    rng = random.Random(SEED * 1_000_003 + i * 7919 + ["intro", "beginner", "intermediate", "advanced"].index(mode))
    g = Game(mode)
    rec = {"mode": mode, "game": i, "pos": [], "played": []}
    while True:
        r, M = probe(g, i < FULL)
        rec["pos"].append(r)
        if r["r"] is not None or not M:
            break
        m = rng.choice(M)
        rec["played"].append(mstr(m))
        g.push(m)
    return rec


# ---------- wild positions (from check_gungi.py, our own code)
def wild(mode, rng):
    g = Game(mode)
    g.draft = False; g.board = [[] for _ in range(81)]; g.hand = [[0] * 15, [0] * 15]; g.hist = {}
    mx = g.M["max"]
    pool = {0: [], 1: []}
    for side in (0, 1):
        for k, c in COUNT.items():
            if k != MARSHAL:
                pool[side] += [k] * c
        rng.shuffle(pool[side])
    sqs = rng.sample(range(81), 2)
    for side in (0, 1):
        n_on = rng.randint(4, 14)
        for k in pool[side][:n_on]:
            sq = rng.randrange(81)
            if len(g.board[sq]) < mx - (1 if sq in sqs else 0):
                g.board[sq].append(k if side == 0 else -k)
        for k in pool[side][n_on:n_on + rng.randint(0, 8)]:
            g.hand[side][k] += 1
    for side, sq in zip((0, 1), sqs):
        if len(g.board[sq]) >= mx:
            g.board[sq] = g.board[sq][:mx - 1]
        g.board[sq].append(MARSHAL if side == 0 else -MARSHAL)
    g.turn = rng.randint(0, 1)
    g._record()
    return g


def wild_tact(mode, rng):
    g = wild(mode, rng)
    side = g.turn; s = 1 if side == 0 else -1
    for k in range(2, 15):
        g.hand[side][k] = rng.randint(0, 2)
    g.hand[side][14] = 1
    for _ in range(rng.randint(2, 6)):
        sq = rng.randrange(81)
        if not g.board[sq] or abs(g.board[sq][-1]) != MARSHAL:
            k1, k2 = rng.randint(2, 13), rng.randint(2, 13)
            g.board[sq] = [-s * k1] + ([s * k2] if rng.random() < 0.5 and g.M["max"] == 3 else [])
            for d in (8, 9, 10, -8, -9, -10):
                j = sq + d
                if 0 <= j < 81 and abs((j % 9) - (sq % 9)) <= 1 and not g.board[j]:
                    g.board[j] = [s * 14] if rng.random() < 0.5 else [s * 10, s * 14]
                    break
    g.hist = {}; g._record()
    return g


def wild_tall(mode, rng):
    g = wild(mode, rng)
    mx = g.M["max"]
    for _ in range(rng.randint(8, 20)):
        sq = rng.randrange(81)
        T = g.board[sq]
        if T and abs(T[-1]) == MARSHAL:
            continue
        g.board[sq] = [rng.choice((1, -1)) * rng.randint(2, 14) for _ in range(rng.randint(2, mx))]
    g.hist = {}; g._record()
    return g


def wild_mate(mode, rng):
    g = wild(mode, rng)
    side = g.turn
    for sq in range(81):
        T = g.board[sq]
        if T and (T[-1] > 0) == (side == 0) and abs(T[-1]) != MARSHAL and rng.random() < 0.85:
            g.board[sq] = T[:-1]
    g.hand[side] = [0] * 15
    if rng.random() < 0.7:
        for sq in range(81):
            if g.board[sq] and g.board[sq][-1] == (MARSHAL if side == 0 else -MARSHAL):
                g.board[sq] = g.board[sq][:-1]
        c = rng.choice([0, 8, 72, 80]); g.board[c] = [MARSHAL if side == 0 else -MARSHAL]
        e = -1 if side == 0 else 1
        for _ in range(rng.randint(2, 5)):
            sq = rng.choice([s for s in range(81) if abs(s % 9 - c % 9) <= 3 and abs(s // 9 - c // 9) <= 3 and s != c])
            if not g.board[sq]:
                g.board[sq] = [e * rng.choice([2, 3, 4, 5, 6, 7, 8, 9, 10])]
    g.hist = {}; g._record()
    return g


KINDS = {"wild": wild, "wild_tall": wild_tall, "wild_tact": wild_tact, "wild_mate": wild_mate}


def play_wild(args):
    mode, kind, i = args
    rng = random.Random(SEED * 999_983 + i * 104_729 + ["intro", "beginner", "intermediate", "advanced"].index(mode) * 31 + list(KINDS).index(kind))
    g = KINDS[kind](mode, rng)
    rec = {"mode": mode, "kind": kind, "game": i, "start": {"board": [list(t) for t in g.board], "hand": g.hand, "turn": g.turn},
           "pos": [], "played": []}
    for _ in range(12):  # the position, then up to 11 random moves from it
        r, M = probe(g, False)
        rec["pos"].append(r)
        if r["r"] is not None or not M:
            break
        m = rng.choice(M)
        rec["played"].append(mstr(m))
        g.push(m)
    return rec


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    t0 = time.time()
    with mp.Pool(max(1, os.cpu_count() - 2)) as pool:
        for mode in ["intro", "beginner", "intermediate", "advanced"]:
            with open(os.path.join(OUT, f"games_{mode}.jsonl"), "w") as f:
                n = 0
                for rec in pool.imap(play, [(mode, i) for i in range(NG)], chunksize=4):
                    f.write(json.dumps(rec, separators=(",", ":")) + "\n"); n += len(rec["pos"])
            print(mode, "games", NG, "positions", n, f"{time.time() - t0:.0f}s", flush=True)
        with open(os.path.join(OUT, "wild.jsonl"), "w") as f:
            n = 0
            jobs = [(mode, kind, i) for mode in ["beginner", "intermediate", "advanced"] for kind in KINDS for i in range(NW)]
            for rec in pool.imap(play_wild, jobs, chunksize=16):
                f.write(json.dumps(rec, separators=(",", ":")) + "\n"); n += len(rec["pos"])
            print("wild", len(jobs), "starts, positions", n, f"{time.time() - t0:.0f}s", flush=True)
    json.dump({"games_per_mode": NG, "wild_per_kind": NW, "seed": SEED, "engine": os.path.join(ZERO, "gungigame.py")},
              open(os.path.join(OUT, "meta.json"), "w"), indent=1)
