"""Export a Meruem Zero Gungi checkpoint (net.py format; the Python network code is in a separate private repository) to ONNX for the browser (onnxruntime-web).

Inputs : sq int64 [B, 81, 3]  (Game.encode() square ids, one per tier)   gl int64 [B, 31] (globals)
Outputs: policy float32 [B, 28513] (logits over every move index)          value float32 [B, 3] (win / draw / loss logits)
Also writes a small JSON with the model's metadata (the interface reads it), and checks the ONNX outputs against PyTorch
on real positions (random beginner games), plus the int8 version if --int8 is given.

Usage: python tools/export_onnx.py CHECKPOINT.pt PATH_TO_PYTHON_CODE OUT_BASENAME [--int8] [--label TEXT]
   e.g. python tools/export_onnx.py checkpoints/meruem_gungi4_c2.pt PATH_TO_PYTHON_CODE public/gungi/models/meruem --int8
"""
import argparse
import json
import os
import random
import sys

import numpy as np
import torch

ap = argparse.ArgumentParser()
ap.add_argument("ckpt"); ap.add_argument("zero"); ap.add_argument("out")
ap.add_argument("--int8", action="store_true"); ap.add_argument("--label", default="")
ap.add_argument("--mode", default="beginner", help="rule set the net was trained on (gungi4: beginner)")
a = ap.parse_args()
sys.path.insert(0, a.zero)
from gungigame import Game  # noqa: E402
from net import load  # noqa: E402

net = load(a.ckpt, Game, "cpu").eval()
ck = torch.load(a.ckpt, map_location="cpu", weights_only=False)
print("cfg", net.cfg, "params", sum(p.numel() for p in net.parameters()))


class Wrap(torch.nn.Module):
    def __init__(self, n):
        super().__init__(); self.n = n

    def forward(self, sq, gl):
        return self.n(sq, gl)


# real positions to export with and to compare on
rng = random.Random(0)
S, G = [], []
for _ in range(6):
    g = Game(a.mode)
    for _ in range(rng.randint(0, 120)):
        if g.result() is not None:
            break
        g.push(rng.choice(g.moves()))
    sq, gl = g.encode(); S.append(sq); G.append(gl)
sq = torch.from_numpy(np.stack(S)); gl = torch.from_numpy(np.stack(G))
os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
path = a.out + ".onnx"
torch.onnx.export(Wrap(net), (sq, gl), path, input_names=["sq", "gl"], output_names=["policy", "value"],
                  dynamic_axes={"sq": {0: "B"}, "gl": {0: "B"}, "policy": {0: "B"}, "value": {0: "B"}}, opset_version=17, dynamo=False)

import onnxruntime as ort  # noqa: E402

with torch.no_grad():
    pt_pol, pt_val = net(sq, gl)
pt_pol, pt_val = pt_pol.numpy(), pt_val.numpy()


def compare(p):
    s = ort.InferenceSession(p, providers=["CPUExecutionProvider"])
    pol, val = s.run(None, {"sq": sq.numpy(), "gl": gl.numpy()})
    print(f"{os.path.basename(p)}: size {os.path.getsize(p) / 1e6:.1f} MB, max |policy diff| {np.abs(pol - pt_pol).max():.2e}, max |value diff| {np.abs(val - pt_val).max():.2e}, "
          f"policy argmax agreement {np.mean(pol.argmax(1) == pt_pol.argmax(1)):.2f}")
    return pol, val


compare(path)
files = {"fp32": os.path.basename(path)}
if a.int8:
    from onnxruntime.quantization import QuantType, quantize_dynamic
    q = a.out + ".int8.onnx"
    quantize_dynamic(path, q, weight_type=QuantType.QInt8)
    compare(q)
    files["int8"] = os.path.basename(q)
meta = {
    "name": "Meruem", "kind": "meruem-zero-gungi", "default": "int8" if a.int8 else "fp32", "label": a.label or os.path.basename(a.ckpt), "modes": [a.mode],
    "cfg": net.cfg, "params": int(sum(p.numel() for p in net.parameters())), "files": files,
    "inputs": {"sq": [None, 81, 3], "gl": [None, 31]}, "outputs": {"policy": [None, Game.nmoves], "value": [None, 3]},
    "source": {k: ck[k] for k in ck if k not in ("state", "cfg") and isinstance(ck[k], (int, float, str))},
}
json.dump(meta, open(a.out + ".json", "w"), indent=1)
print("wrote", a.out + ".json", meta)
