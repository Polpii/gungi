"""
Phase 3b: train the learned evaluation (src/gungi/ai/evalnet.ts) on labelled positions (tools/label_eval.ts output).
Target: tanh(score / scale). Sparse first layer (sum of feature rows), clipped ReLU, 2 hidden layers.
python train_eval.py OUT.json HOLDOUT.tsv TRAIN.tsv... [--H 256 --H2 32 --epochs 30 --scale 4]
Prints the held-out MSE (baseline: the target variance, i.e. always predicting the mean) and the sign agreement with the label.
"""
import argparse, json, math, random, sys
import torch, torch.nn as nn

NFEAT = 81 * 3 * 14 * 2 + 81 * 14 * 2 + 14 * 5 * 2


def load(paths, quiet=None):
    feats, ys, st, zs = [], [], [], []
    for p in paths:
        with open(p) as f:
            for line in f:
                line = line.rstrip("\n")
                if not line:
                    continue
                parts = line.split("\t")
                feats.append([int(x) for x in parts[-1].split()])
                ys.append(float(parts[0]))
                if quiet is not None:
                    if len(parts) < 4 or abs(float(parts[2]) - float(parts[1])) > quiet:
                        feats.pop(); ys.pop(); continue
                st.append(float(parts[1]) if len(parts) >= 3 else 0.0)
                zs.append(float(parts[3]) if len(parts) >= 5 else None)
    return feats, ys, st, zs


class Net(nn.Module):
    def __init__(self, H, H2):
        super().__init__()
        self.emb = nn.EmbeddingBag(NFEAT, H, mode="sum")
        self.b1 = nn.Parameter(torch.zeros(H))
        self.l2 = nn.Linear(H, H2)
        self.l3 = nn.Linear(H2, 1)
        nn.init.normal_(self.emb.weight, 0, 0.05)

    def forward(self, flat, offs):
        h = torch.clamp(self.emb(flat, offs) + self.b1, 0, 1)
        a = torch.clamp(self.l2(h), 0, 1)
        return self.l3(a).squeeze(1)


def batches(feats, ys, st, bs, dev, shuffle):
    order = list(range(len(ys)))
    if shuffle:
        random.shuffle(order)
    for i in range(0, len(order), bs):
        ix = order[i:i + bs]
        flat, offs, o = [], [], 0
        for j in ix:
            offs.append(o); flat.extend(feats[j]); o += len(feats[j])
        yield (torch.tensor(flat, device=dev), torch.tensor(offs, device=dev), torch.tensor([ys[j] for j in ix], device=dev), torch.tensor([st[j] for j in ix], device=dev))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out"); ap.add_argument("holdout"); ap.add_argument("train", nargs="+")
    ap.add_argument("--H", type=int, default=256); ap.add_argument("--H2", type=int, default=32)
    ap.add_argument("--epochs", type=int, default=30); ap.add_argument("--scale", type=float, default=4.0)
    ap.add_argument("--lr", type=float, default=1e-3); ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--lam", type=float, default=1.0, help="target = lam * tanh(score / scale) + (1 - lam) * game result, where the result is known")
    ap.add_argument("--init", default=None, help="start from this net (JSON written by this script) instead of a fresh one")
    ap.add_argument("--quiet", type=float, default=None, help="keep only positions where the quiescence score is within this of the hand-written evaluation (needs 4-column labels)")
    ap.add_argument("--residual", action="store_true", help="predict a correction added to the hand-written evaluation (column 2)")
    a = ap.parse_args()
    random.seed(a.seed); torch.manual_seed(a.seed)
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    ftr, ytr, str_, ztr = load(a.train, a.quiet); fho, yho, sho, zho = load([a.holdout], a.quiet)
    tgt = lambda y, z: math.tanh(y / a.scale) if z is None else a.lam * math.tanh(y / a.scale) + (1 - a.lam) * z
    ttr = [tgt(y, z) for y, z in zip(ytr, ztr)]; tho = [tgt(y, z) for y, z in zip(yho, zho)]
    print(f"lam {a.lam}: game result known for {sum(z is not None for z in ztr)} of {len(ztr)} training positions", flush=True)
    print(f"train {len(ttr)} held-out {len(tho)}; held-out target variance {sum(t*t for t in tho)/len(tho) - (sum(tho)/len(tho))**2:.4f}", flush=True)
    base = sum((math.tanh(s / a.scale) - t) ** 2 for s, t in zip(sho, tho)) / len(tho)
    print(f"held-out mse of the hand-written evaluation alone {base:.4f}", flush=True)
    net = Net(a.H, a.H2).to(dev)
    if a.residual:
        nn.init.zeros_(net.l3.weight); nn.init.zeros_(net.l3.bias)
    if a.init:
        j0 = json.load(open(a.init))
        assert (j0["H"], j0["H2"], bool(j0.get("residual"))) == (a.H, a.H2, a.residual), "init net shape or mode differs"
        with torch.no_grad():
            net.emb.weight.copy_(torch.tensor(j0["W1"]).view(NFEAT, a.H)); net.b1.copy_(torch.tensor(j0["b1"]))
            net.l2.weight.copy_(torch.tensor(j0["W2"]).view(a.H, a.H2).t()); net.l2.bias.copy_(torch.tensor(j0["b2"]))
            net.l3.weight.copy_(torch.tensor(j0["w3"]).view(1, a.H2)); net.l3.bias.fill_(j0["b3"])
        net.to(dev)
        print(f"initialised from {a.init}", flush=True)
    pred = (lambda raw, s: torch.tanh((s + a.scale * raw) / a.scale)) if a.residual else (lambda raw, s: torch.tanh(raw))
    opt = torch.optim.Adam(net.parameters(), lr=a.lr)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, a.epochs)
    best, best_state = 1e9, None
    for ep in range(a.epochs):
        net.train()
        for flat, offs, y, s in batches(ftr, ttr, str_, 1024, dev, True):
            loss = ((pred(net(flat, offs), s) - y) ** 2).mean()
            opt.zero_grad(); loss.backward(); opt.step()
        sched.step()
        net.eval(); se, agree, nz, n = 0.0, 0, 0, 0
        with torch.no_grad():
            for flat, offs, y, s in batches(fho, tho, sho, 4096, dev, False):
                p = pred(net(flat, offs), s); se += ((p - y) ** 2).sum().item(); n += len(y)
                m = y.abs() > 0.05; nz += m.sum().item(); agree += ((p.sign() == y.sign()) & m).sum().item()
        mse = se / n
        print(f"epoch {ep+1} held-out mse {mse:.4f} sign agreement {agree/max(1,nz):.3f}", flush=True)
        if mse < best:
            best = mse; best_state = {k: v.detach().cpu().clone() for k, v in net.state_dict().items()}
    net.load_state_dict(best_state)
    j = {"residual": a.residual, "H": a.H, "H2": a.H2, "scale": a.scale,
         "W1": net.emb.weight.detach().cpu().flatten().tolist(), "b1": net.b1.detach().cpu().tolist(),
         "W2": net.l2.weight.detach().cpu().t().contiguous().flatten().tolist(), "b2": net.l2.bias.detach().cpu().tolist(),
         "w3": net.l3.weight.detach().cpu().flatten().tolist(), "b3": float(net.l3.bias.item()), "holdout_mse": best}
    with open(a.out, "w") as f:
        json.dump(j, f)
    print(f"saved {a.out}, best held-out mse {best:.4f}")


if __name__ == "__main__":
    main()
