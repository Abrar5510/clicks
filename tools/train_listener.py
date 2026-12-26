"""Train the listener and test it on rooms it has never heard.

Usage: python tools/train_listener.py <train.f32> <test.f32>
Writes data/listener.json (weights) and docs/listener-results.json (held-out scores).
Every loudness value gets 3 dB of random error, in training and testing, because real ears
are not measuring instruments.
"""
import json, sys
from pathlib import Path
import numpy as np, torch
from torch import nn

ROOT = Path(__file__).resolve().parent.parent
INPUTS, COLUMNS, EAR_NOISE = 146, 150, 0.3
LEVELS = ["Slowed 4x", "Slowed 3x", "Slowed 2x", "Slowed 1.5x", "Real settings"]
torch.manual_seed(7); rng = np.random.default_rng(7); torch.set_num_threads(4)


def load(path):
    rows = np.fromfile(path, np.float32).reshape(-1, COLUMNS)
    return torch.tensor(rows[:, :INPUTS]), rows[:, INPUTS].astype(int), torch.tensor(rows[:, INPUTS + 1:])


def noisy(x):
    out = x.clone()
    out[:, :INPUTS - 2] += EAR_NOISE * torch.randn(len(x), INPUTS - 2)
    return out


x, _, y = load(sys.argv[1]); xt, level, yt = load(sys.argv[2])
mean, std = noisy(x).mean(0), noisy(x).std(0).clamp_min(1e-3)
norm = lambda v: (v - mean) / std
net = nn.Sequential(nn.Linear(INPUTS, 96), nn.ReLU(), nn.Dropout(0.1), nn.Linear(96, 48), nn.ReLU(), nn.Linear(48, 3))
opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-3)
EPOCHS, BATCH = 60, 256
sched = torch.optim.lr_scheduler.OneCycleLR(opt, 4e-3, total_steps=EPOCHS * (len(x) // BATCH + 1))
bce, huber = nn.BCEWithLogitsLoss(), nn.HuberLoss(delta=0.5)
for _ in range(EPOCHS):
    for idx in torch.randperm(len(x)).split(BATCH):
        out = net(norm(noisy(x[idx])))
        loss = bce(out[:, 0], y[idx, 0]) + 2 * huber(out[:, 1], y[idx, 1]) + 2 * huber(out[:, 2], y[idx, 2])
        opt.zero_grad(); loss.backward(); opt.step(); sched.step()

net.eval()
with torch.no_grad():
    p = net(norm(noisy(xt))).numpy()
yt = yt.numpy()


def pick_right(score, truth, rows, min_gap, pairs=4000):
    """How often the listener picks the right one of two sounds (50% is guessing)."""
    a, b = rng.choice(rows, pairs), rng.choice(rows, pairs)
    keep = np.abs(truth[a] - truth[b]) >= min_gap
    a, b = a[keep], b[keep]
    return float(np.mean((score[a] > score[b]) == (truth[a] > truth[b])))


results = {}
for l, name in enumerate(LEVELS):
    rows = np.where(level == l)[0]
    clear = rows[np.abs(yt[rows, 2]) > 0.35]
    results[name] = {
        "doorway": pick_right(p[:, 0], yt[:, 0], rows, 1),
        "nearer": pick_right(p[:, 1], yt[:, 1], rows, 0.35),
        "side": float(np.mean((p[clear, 2] > 0) == (yt[clear, 2] > 0))),
    }
    print(name.ljust(14), {k: f"{v:.0%}" for k, v in results[name].items()}, "rooms' clicks:", len(rows))

# Typical error of each answer per level: turns two answers into "how far apart, in errors".
spread = []
for l in range(len(LEVELS)):
    r = level == l
    s = [p[r & (yt[:, 0] == v), 0].std() for v in (0, 1)]
    spread.append({"open": float(np.mean(s)), "near": float((p[r, 1] - yt[r, 1]).std()), "side": float((p[r, 2] - yt[r, 2]).std())})
rd = lambda t: [[round(float(v), 4) for v in row] for row in t] if t.ndim == 2 else [round(float(v), 4) for v in t]
layers = [m for m in net if isinstance(m, nn.Linear)]
(ROOT / "data/listener.json").write_text(json.dumps({
    "mean": rd(mean), "std": rd(std), "spread": spread,
    "layers": [{"w": rd(m.weight.detach()), "b": rd(m.bias.detach())} for m in layers]}, separators=(",", ":")))
(ROOT / "docs/listener-results.json").write_text(json.dumps({"trainingClicks": len(x), "heldOutClicks": len(xt), "guessing": 0.5, "earNoiseDb": 3, "byLevel": results}, indent=1))
print("train", len(x), "held-out", len(xt))
