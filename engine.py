"""Analysis engine for the padel app (app.py). Two stages:

1. extract(video)  -> outputs/<name>/pose.npz + poses.bin   (slow: runs MediaPipe on the video, once)
2. compute(name)   -> outputs/<name>/result.json            (fast: shots, positions, tips; rerun any time,
                                                             e.g. after the court corners are set)

poses.bin (for drawing the skeleton in the app): Float32 times[N], then Uint16 [N][13][2] x,y scaled to
0..65534 (65535 = joint not visible). Joint order = UI_JOINTS.
"""
from __future__ import annotations

import json
import math
import os
import time
from pathlib import Path

os.environ.setdefault("GLOG_minloglevel", "2")
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")
import cv2  # noqa: E402  (imported after the logging environment variables are set)
import numpy as np  # noqa: E402
import mediapipe as mp  # noqa: E402
from mediapipe.tasks.python import BaseOptions, vision  # noqa: E402

import coach  # noqa: E402
from coach import L_SH, R_SH, L_HIP, R_HIP, L_AN, R_AN, VIS_MIN, median  # noqa: E402

# ---------------------------------------------------------------- paths and constants

ROOT = Path(__file__).parent
DATA = Path(os.environ["PADEL_DATA"]) if os.environ.get("PADEL_DATA") else ROOT  # override to keep data elsewhere
VIDEOS = DATA / "videos"
OUT = DATA / "outputs"
MODELS = ROOT / "models"
YOLO_MODEL = MODELS / "yolo11s.pt"  # downloaded automatically by ultralytics on first use
UI_JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]

# Padel court: 20 x 10 m, net in the middle. We map the tracked player's half: x 0..10 (left to right seen
# from the camera), y 0 (back glass) .. 10 (net). Service line is 6.95 m from the net = 3.05 m from the glass.
SERVICE_Y = 3.05
NET_ZONE_Y = 7.0  # within 3 m of the net = "at the net"
MEASURE_MIN = 0.16  # below this body size (shoulder-to-ankle, both sides, share of frame) a shot is shown but not measured
YOLO_EVERY = 5  # look for people every 5th analysed frame (6 times a second)
TOO_CLOSE = 0.55  # a person this tall is right at the phone (setting it up), not playing
NEAR_MIN = 0.075  # person box height (fraction of frame) = on the phone's side of the net; the far player is ~0.05

# Telling the tracked player from the opponent.
# Assumption: the OPPONENT wears an all-white outfit (white shirt AND light shorts), while the tracked player
# does not. Colours are medians in CIE Lab, lightness scaled to 0..1. If your opponent dresses differently,
# change these thresholds (or set OPPONENT_WEARS_WHITE = False to treat every look on the near side as the
# tracked player).
OPPONENT_WEARS_WHITE = True
OPPONENT_SHORTS_MIN_L = 0.70  # shorts at least this light ...
OPPONENT_SHIRT_MIN_L = 0.65  # ... and shirt at least this light = "all white"
OPPONENT_LOOK_MIN_SAMPLES = 20  # a clothing cluster needs this many detections to count as a real look
LOOK_CLUSTERS = 4  # k-means clusters of clothing colour per video
LOOK_MIN_SAMPLES = 30  # fewer near-side detections than this: don't try to cluster


def out_dir(name: str) -> Path:
    """Folder holding every cached result for one video."""
    return OUT / Path(name).stem


# ---------------------------------------------------------------- stage 1: pose extraction

def appearance(frame, box):
    """Colour signature of a person box: [shirt lightness, shirt a, shirt b, shorts lightness] (Lab, 0..1).
    Shorts lightness is the clearest difference between a dark outfit and an all-white one."""
    h, w = frame.shape[:2]
    x0, y0, x1, y1 = box
    out = []
    for ya, yb in ((0.20, 0.45), (0.50, 0.62)):
        bx0, bx1 = int((x0 + (x1 - x0) * 0.3) * w), int((x0 + (x1 - x0) * 0.7) * w)
        by0, by1 = int((y0 + (y1 - y0) * ya) * h), int((y0 + (y1 - y0) * yb) * h)
        if bx1 - bx0 < 2 or by1 - by0 < 2:
            return None
        lab = cv2.cvtColor(frame[by0:by1, bx0:bx1], cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32) / 255
        m = np.median(lab, axis=0)
        out.extend(m.tolist() if ya < 0.3 else [m[0]])
    return out


def find_people(video: Path, sample_fps: float, progress=None, stop=None):
    """Pass 1: every person YOLO sees, 6 times a second, with their colour signature. Cached in people.npz."""
    from ultralytics import YOLO
    import torch
    YOLO_MODEL.parent.mkdir(exist_ok=True)
    yolo = YOLO(str(YOLO_MODEL))  # ultralytics fetches the weights if the file is missing
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    every = max(1, round(fps / sample_fps)) * YOLO_EVERY
    rows = []  # t, x0, y0, x1, y1, conf, L, a, b, Ls
    i = 0
    t0 = time.time()
    while True:
        if stop and stop():
            raise InterruptedError
        if i % every:
            if not cap.grab():
                break
            i += 1
            continue
        ok, frame = cap.read()
        if not ok:
            break
        t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
        h, w = frame.shape[:2]
        if max(h, w) > 1280:
            sc = 1280 / max(h, w)
            frame = cv2.resize(frame, (int(w * sc), int(h * sc)), interpolation=cv2.INTER_AREA)
            h, w = frame.shape[:2]
        r = yolo.predict(frame, imgsz=640, classes=[0], conf=0.3, device=device, verbose=False)[0]
        for b, cf in zip(r.boxes.xyxy.cpu().numpy(), r.boxes.conf.cpu().numpy()):
            bn = (b / [w, h, w, h]).tolist()
            if bn[3] - bn[1] < 0.02:
                continue
            ap = appearance(frame, bn) or [np.nan] * 4
            rows.append([t, *bn, float(cf), *ap])
        rows.append([t] + [np.nan] * 9)  # marks "this moment was checked", even with nobody in it
        i += 1
        if progress and total and (i // every) % 20 == 0:
            f = i / total
            el = time.time() - t0
            progress(f, el / f * (1 - f) if f > 0.01 else None)
    cap.release()
    return np.array(rows, np.float32)


def static_mask(P, rate: float):
    """True for detections that sit still at the same spot for 30 s or more: reflections, shadows on the
    glass, posters. Real players never stay that still that long."""
    m = np.zeros(len(P), bool)
    ok = np.isfinite(P[:, 1])
    if not ok.any():
        return m
    cx = (P[:, 1] + P[:, 3]) / 2
    cy = (P[:, 2] + P[:, 4]) / 2
    hh = P[:, 4] - P[:, 2]
    key = np.where(ok, (np.round(cx / 0.015) * 10000 + np.round(cy / 0.015) * 100 + np.round(hh / 0.015)), -1)
    need = 0.9 * 30 * rate
    for kv in np.unique(key[ok]):
        idx = np.flatnonzero(key == kv)
        if len(idx) < need:
            continue
        t = P[idx, 0]
        # longest stretch with no gap over 2 s
        breaks = np.flatnonzero(np.diff(t) > 2.0)
        starts = np.r_[0, breaks + 1]
        ends = np.r_[breaks, len(t) - 1]
        for a, b in zip(starts, ends):
            if t[b] - t[a] >= 30 and (b - a + 1) >= need:
                m[idx[a:b + 1]] = True
    return m


def identify_player(P):
    """Decides, for each checked moment, which box is the tracked player, and whether they are on the near
    or far side of the net.
    The opponent is recognised by their all-white outfit (see OPPONENT_* constants); every other look on the
    phone's side of the net is the tracked player.
    1v1: when the opponent is on the phone's side, the tracked player is the other person, across the net."""
    times = np.unique(P[:, 0])
    rate = sample_rate(times)
    h = P[:, 4] - P[:, 2]
    bad = (h > TOO_CLOSE) | static_mask(P, rate)  # setting up the phone, reflections, shadows
    P = P.copy()
    P[bad, 1:] = np.nan
    near_rows = P[(P[:, 4] - P[:, 2] >= NEAR_MIN) & np.all(np.isfinite(P[:, 6:10]), axis=1)]
    info = {"ignored_static_or_close": int(bad.sum())}
    cents, player_ids = None, []
    if len(near_rows) >= LOOK_MIN_SAMPLES:
        X = near_rows[:, 6:10]
        k = LOOK_CLUSTERS
        # start from spread-out points (darkest shorts, lightest shorts, then the farthest points)
        c = [X[np.argmin(X[:, 3])], X[np.argmax(X[:, 3])]]
        while len(c) < k:
            d = np.min([((X - q) ** 2).sum(1) for q in c], axis=0)
            c.append(X[np.argmax(d)])
        c = np.stack(c)
        for _ in range(30):
            lab = np.argmin(((X[:, None, :] - c[None]) ** 2).sum(-1), axis=1)
            c = np.stack([X[lab == j].mean(0) if (lab == j).any() else c[j] for j in range(k)])
        counts = np.bincount(lab, minlength=k)
        # The opponent: the look(s) with a white shirt AND white shorts. Every other look on the phone's side
        # is the tracked player (their look changes with sun and shade, so we don't try to learn it).
        if OPPONENT_WEARS_WHITE:
            white = [j for j in range(k) if c[j, 3] >= OPPONENT_SHORTS_MIN_L and c[j, 0] >= OPPONENT_SHIRT_MIN_L
                     and counts[j] >= OPPONENT_LOOK_MIN_SAMPLES]
        else:
            white = []
        player_ids = [j for j in range(k) if j not in white]
        cents = c
        info.update({"looks": c.round(3).tolist(), "counts": counts.tolist(), "opponent_looks": white})

    def is_player(f):
        """True/False if the colour signature f matches the tracked player, None when it can't be told."""
        if cents is None or not np.all(np.isfinite(f)):
            return None  # too small, or not enough data
        j = int(np.argmin(((cents - f) ** 2).sum(-1)))
        return j in player_ids

    out = {}
    prev = None
    for t in times:
        rows = P[(P[:, 0] == t) & np.isfinite(P[:, 1])]
        boxes = [(r[1:5].tolist(), r[6:10]) for r in rows]
        nearb = [(b, f) for b, f in boxes if b[3] - b[1] >= NEAR_MIN]
        player_near = [b for b, f in nearb if is_player(f) is True or (is_player(f) is None and len(nearb) == 1)]
        other_near = [b for b, f in nearb if is_player(f) is False]
        pick, side = None, 0
        if player_near:
            pick = max(player_near, key=lambda b: b[3] - b[1]) if prev is None else \
                min(player_near, key=lambda b: abs((b[0] + b[2]) / 2 - (prev[0] + prev[2]) / 2) - 0.5 * (b[3] - b[1]))
            side = 1
        elif other_near:
            fb = max(other_near, key=lambda b: b[3] - b[1])
            # across the net: smaller, further up the picture, and not looking like the near player
            far = [b for b, f in boxes if b[3] - b[1] < NEAR_MIN and b[3] < fb[3] - 0.02 and is_player(f) is not False]
            if far:
                pick = max(far, key=lambda b: b[3] - b[1]) if prev is None else \
                    min(far, key=lambda b: abs((b[0] + b[2]) / 2 - (prev[0] + prev[2]) / 2) - (b[3] - b[1]))
                side = 2
        out[float(t)] = (pick, side)
        prev = pick or prev
    # smooth the side: a near/far switch must last at least 2 s (side changes happen between games)
    ts = sorted(out)
    sides = np.array([out[t][1] for t in ts])
    kk = max(1, int(2 * rate))
    for j in range(len(ts)):
        if sides[j] == 0:
            continue
        win = sides[max(0, j - kk):j + kk + 1]
        win = win[win > 0]
        if len(win) and (win != sides[j]).mean() > 0.7:
            out[ts[j]] = (None, 0)  # a lone flip = probably a wrong pick: drop it
    return out, info


def sample_rate(ts):
    """Samples per second of a sorted array of timestamps (10 when it can't be told)."""
    return (len(ts) - 1) / (ts[-1] - ts[0]) if len(ts) > 1 and ts[-1] > ts[0] else 10.0


def extract(video: Path, model: str = "full", sample_fps: float = 30, progress=None, stop=None):
    """Pass 1 finds the players (YOLO), then pass 2 measures the tracked player's body with MediaPipe on a crop around them.
    progress(fraction, eta_seconds) is called now and then and also written to progress.json for the app."""
    od = out_dir(video.name)
    od.mkdir(parents=True, exist_ok=True)
    pfile = od / "progress.json"
    t_start = time.time()

    def prog(f, eta):
        try:
            pfile.write_text(json.dumps({"progress": round(f, 3), "eta_s": round(eta) if eta else None, "at": time.time()}))
        except OSError:
            pass
        if progress:
            progress(f, eta)

    pp = od / "people.npz"
    if pp.exists() and float(np.load(pp)["mtime"]) == video.stat().st_mtime:
        P = np.load(pp)["P"]
    else:
        # pass 1 is ~45% of the time
        P = find_people(video, sample_fps, lambda f, e: prog(f * 0.45, e * 2.2 if e else None), stop)
        np.savez_compressed(pp, P=P, mtime=video.stat().st_mtime)
    picks, info = identify_player(P)
    pt = np.array(sorted(picks), np.float32)

    def box_at(t):
        """The player's box at time t: interpolated between the two nearest checks if both found them on the same side."""
        j = int(np.searchsorted(pt, t))
        a = picks[float(pt[j - 1])] if j > 0 else (None, 0)
        b = picks[float(pt[j])] if j < len(pt) else (None, 0)
        ta = float(pt[j - 1]) if j > 0 else -1e9
        tb = float(pt[j]) if j < len(pt) else 1e9
        if a[0] is not None and b[0] is not None and a[1] == b[1] and tb - ta < 0.5:
            u = (t - ta) / (tb - ta) if tb > ta else 0
            return [a[0][q] + (b[0][q] - a[0][q]) * u for q in range(4)], a[1]
        near = a if t - ta <= tb - t else b
        if near[0] is not None and min(t - ta, tb - t) <= 0.2:
            return near
        return None, 0

    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    step = max(1, round(fps / sample_fps))
    W0, H0 = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    opts = vision.PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(coach.ensure_pose_model(model))),
        running_mode=vision.RunningMode.IMAGE, num_poses=1,
        min_pose_detection_confidence=0.3, min_pose_presence_confidence=0.3)
    times, IMG, WLD, BOX, SIDE = [], [], [], [], []
    t1 = time.time()
    with vision.PoseLandmarker.create_from_options(opts) as lm:
        i = n = 0
        last_ms = -1
        while True:
            if stop and stop():
                raise InterruptedError
            if i % step:
                if not cap.grab():
                    break
                i += 1
                continue
            ms = cap.get(cv2.CAP_PROP_POS_MSEC)
            t = ms / 1000
            box, side = box_at(t)
            if box is None:  # nobody to measure: skip decoding the picture (faster)
                if not cap.grab():
                    break
            else:
                ok, full = cap.read()
                if not ok:
                    break
            ms = ms if ms > last_ms else last_ms + 1000 / fps
            last_ms = ms
            img = np.full((33, 3), np.nan, np.float32)
            wld = np.full((33, 3), np.nan, np.float32)
            if box is not None:
                fh, fw = full.shape[:2]
                bw, bh = box[2] - box[0], box[3] - box[1]
                cx, cy = (box[0] + box[2]) / 2 * fw, (box[1] + box[3]) / 2 * fh
                sd = max(max(bw * fw, bh * fh) * 1.5, 256)
                x0, y0 = int(max(0, cx - sd / 2)), int(max(0, cy - sd / 2))
                x1, y1 = int(min(fw, cx + sd / 2)), int(min(fh, cy + sd / 2))
                crop = full[y0:y1, x0:x1]
                if crop.size:
                    if max(crop.shape[:2]) > 512:
                        k = 512 / max(crop.shape[:2])
                        crop = cv2.resize(crop, (int(crop.shape[1] * k), int(crop.shape[0] * k)), interpolation=cv2.INTER_AREA)
                    res = lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB,
                                             data=np.ascontiguousarray(cv2.cvtColor(crop, cv2.COLOR_BGR2RGB))))
                    if res.pose_landmarks:
                        p, q = res.pose_landmarks[0], res.pose_world_landmarks[0]
                        cw, ch = x1 - x0, y1 - y0
                        img[:] = [[(x0 + a.x * cw) / fw, (y0 + a.y * ch) / fh, a.visibility] for a in p]
                        wld[:] = [[a.x, a.y, a.z] for a in q]
            times.append(ms / 1000)
            IMG.append(img)
            WLD.append(wld)
            BOX.append(box if box is not None else [np.nan] * 4)
            SIDE.append(side)
            i += 1
            n += 1
            if n % 60 == 0 and total:
                f = i / total
                el = time.time() - t1
                prog(0.45 + 0.55 * f, el / f * (1 - f) if f > 0.02 else None)
    cap.release()
    T = np.array(times, np.float32)
    IMG, WLD = np.array(IMG, np.float32), np.array(WLD, np.float32)
    np.savez_compressed(od / "pose.npz", t=T, img=IMG, wld=WLD, box=np.array(BOX, np.float32),
                        side=np.array(SIDE, np.int8),
                        meta=json.dumps({"video": video.name, "fps": fps, "step": step, "w": W0, "h": H0,
                                         "model": model, "who": info, "minutes": round((time.time() - t_start) / 60, 1)}))
    xy = IMG[:, UI_JOINTS, :2]
    vis = IMG[:, UI_JOINTS, 2]
    q = np.clip(np.nan_to_num(xy, nan=0) * 65534, 0, 65534).astype(np.uint16)
    q[~(vis >= VIS_MIN)] = 65535
    with open(od / "poses.bin", "wb") as f:
        f.write(T.tobytes())
        f.write(q.tobytes())
    pfile.unlink(missing_ok=True)


# ---------------------------------------------------------------- stage 2: metrics, positions, tips

def homography(corners) -> np.ndarray:
    """corners: 4 image points (normalised 0..1) clicked in order back-left, back-right, net-right, net-left."""
    src = np.array(corners, np.float32)
    dst = np.array([[0, 0], [10, 0], [10, 10], [0, 10]], np.float32)
    return cv2.getPerspectiveTransform(src, dst)


def court_positions(IMG, H):
    """Foot positions on the court in metres (NaN when the feet are not visible or land far outside)."""
    feet = (IMG[:, L_AN, :2] + IMG[:, R_AN, :2]) / 2
    ok = (IMG[:, L_AN, 2] >= VIS_MIN) & (IMG[:, R_AN, 2] >= VIS_MIN)
    pts = cv2.perspectiveTransform(np.nan_to_num(feet).reshape(-1, 1, 2).astype(np.float32), H).reshape(-1, 2)
    pts[~ok] = np.nan
    # outside the half by more than 1.5 m = a wrong person or a bad frame
    bad = (pts[:, 0] < -1.5) | (pts[:, 0] > 11.5) | (pts[:, 1] < -1.5) | (pts[:, 1] > 11.5)
    pts[bad] = np.nan
    return pts


def zone(y):
    """Court zone ("back", "middle", "net") for a depth y in metres from the back glass, or None."""
    if y is None or not np.isfinite(y):
        return None
    return "back" if y < SERVICE_Y + 0.6 else ("net" if y >= NET_ZONE_Y else "middle")


def flags_for(s: dict, view: str) -> list[str]:
    """Technique flags for one measured shot."""
    f = []
    if not s["split_step"]:
        f.append("no_hop")
    if s["turned_early_s"] is not None and s["turned_early_s"] < 0.35:
        f.append("late_turn")
    if s["knee_bend_deg"] < 15:
        f.append("straight_legs")
    if view == "side" and s["contact_forward"] is not None and s["contact_forward"] < 0:
        f.append("behind_body")
    if s.get("ready_hand_height") is not None and s["ready_hand_height"] < 0.3:
        f.append("racket_down")
    return f


TIPS = {
    "ready": {
        "title": "Get ready between shots",
        "fix": "After every shot, bend your knees a little and bring the racket up in front of your chest before the next ball comes.",
        "cue": "Racket up, knees soft",
        "drills": ["Coach feeds 3 × 10 balls and says \"ready\" after each one: you must be back in position before the next feed.",
                   "In matches: after you hit, look at your racket. If it's hanging by your leg, lift it."],
    },
    "hop": {
        "title": "Small hop before every ball",
        "fix": "Do a tiny hop, a few centimetres, at the moment the other player hits the ball. You land ready to move either way.",
        "cue": "They hit, I hop",
        "drills": ["Coach feeds slowly: say \"hop\" out loud when the coach hits, and hop. 3 × 10 balls.",
                   "Same thing at normal speed, then mixed forehands and backhands."],
    },
    "turn": {
        "title": "Turn sideways earlier",
        "fix": "As soon as you see which side the ball is coming to, turn your shoulders sideways, before the ball bounces. Don't wait for it facing the net.",
        "cue": "Turn on the bounce",
        "drills": ["3 × 10 forehands: be fully sideways with the racket back before the bounce; coach checks.",
                   "10 balls starting with the racket already back, then 10 from the ready position."],
    },
    "low": {
        "title": "Bend your knees to get low",
        "fix": "Padel balls stay low. Bend your knees, not your back, so your eyes get closer to the ball when you hit.",
        "cue": "Sit into the shot",
        "drills": ["Coach feeds low balls: touch your free hand to your knee before each shot. 3 × 10.",
                   "Hit from a wider stance than feels normal."],
    },
    "front": {
        "title": "Hit the ball in front of you",
        "fix": "Meet the ball ahead of your front foot, not next to or behind your body.",
        "cue": "Catch it in front",
        "drills": ["Drop-feed forehands: first catch the ball in front with your free hand, then hit the next one at the same spot.",
                   "Coach stands at your side and calls \"late\" when contact is behind you."],
    },
    "position": {
        "title": "Don't stay in the middle of the court",
        "fix": "In padel you're either at the net or at the back. The middle (around the service line and just in front of it) is where balls land at your feet. After each shot, go forward to the net or back to the back.",
        "cue": "Net or back, never middle",
        "drills": ["Rallies with the coach: after every shot, move to the net or the back before they hit. Coach shouts \"middle!\" when you stop there.",
                   "Play points where you must move up to the net after any lob or slow ball."],
    },
}


def build_insights(strokes: list[dict], view: str, court: dict | None) -> list[dict]:
    """Ranked list of fixes with real numbers and example shots (worst + best) to watch."""
    if len(strokes) < 4:
        return []
    n = len(strokes)
    out = []

    def ex(key, worst_low=True, flag=None):
        ss = [s for s in strokes if s.get(key) is not None]
        ss.sort(key=lambda s: s[key], reverse=not worst_low)
        bad = [s["n"] for s in ss[:3]] if not flag else [s["n"] for s in strokes if flag in s["flags"]][:3]
        good = [s["n"] for s in ss[-2:]] if not flag else [s["n"] for s in strokes if flag not in s["flags"]][-2:]
        return {"bad": bad, "good": good}

    rk = median([s["ready_knee_bend_deg"] for s in strokes])
    rh = median([s["ready_hand_height"] for s in strokes])
    if rh is not None and rh < 0.4 or rk is not None and rk < 12:
        sev = (0.4 - (rh or 0.4)) * 2 + max(0, 12 - (rk or 12)) / 12
        out.append({"id": "ready", "priority": 1, "severity": round(sev, 2),
                    "why": f"Between shots your racket hand was at {rh:.1f} shoulder widths above the hips (aim 0.5+) and your knees bent {rk:.0f}° (aim 15–30°).",
                    "examples": ex("ready_hand_height")})
    hop = 100 * sum(s["split_step"] for s in strokes) / n
    if hop < 60:
        out.append({"id": "hop", "priority": 2, "severity": round((60 - hop) / 60, 2),
                    "why": f"You did the small hop before only {hop:.0f}% of your shots (aim 70%+). Without it you start moving late.",
                    "examples": ex(None, flag="no_hop")})
    te = median([s["turned_early_s"] for s in strokes])
    if te is not None and te < 0.45:
        out.append({"id": "turn", "priority": 3, "severity": round((0.45 - te) / 0.45, 2),
                    "why": f"You were half-turned only {te} s before hitting, on average (aim 0.5 s or more). Late turning = rushed, armsy shots.",
                    "examples": ex("turned_early_s")})
    kb = median([s["knee_bend_deg"] for s in strokes])
    if kb is not None and kb < 22:
        out.append({"id": "low", "priority": 4, "severity": round((22 - kb) / 22, 2),
                    "why": f"Your knees were bent {kb:.0f}° when hitting, on average (aim 25–45°). Straight legs make low balls hard.",
                    "examples": ex("knee_bend_deg")})
    if view == "side":
        cf = median([s["contact_forward"] for s in strokes])
        if cf is not None and cf < 0.2:
            out.append({"id": "front", "priority": 5, "severity": round((0.2 - cf) / 0.5, 2),
                        "why": f"Your wrist was {cf} shoulder widths in front of your hips at contact (aim clearly in front, 0.3+).",
                        "examples": ex("contact_forward")})
    if court and court.get("zones"):
        mid = court["zones"].get("middle", 0)
        shots_mid = court.get("shots_in_zone", {}).get("middle", 0)
        if mid >= 30:
            bad = [s["n"] for s in strokes if s.get("zone") == "middle"][:3]
            good = [s["n"] for s in strokes if s.get("zone") in ("net", "back")][-2:]
            out.append({"id": "position", "priority": 2.5, "severity": round((mid - 30) / 40 + 0.3, 2),
                        "why": f"You spent {mid:.0f}% of the time in the middle of the court and hit {shots_mid} shots from there.",
                        "examples": {"bad": bad, "good": good}})
    for o in out:
        o.update({k: v for k, v in TIPS[o["id"]].items()})
    # Beginners: fix the earliest thing in the list that's clearly off. Severity only breaks near-ties.
    out.sort(key=lambda o: o["priority"] - min(o["severity"], 1) * 0.8)
    return out


def goods(strokes: list[dict], court: dict | None) -> list[str]:
    """Short positive observations to show next to the fixes."""
    g = []
    n = len(strokes)
    if not n:
        return g
    hop = 100 * sum(s["split_step"] for s in strokes) / n
    if hop >= 60:
        g.append(f"Small hop before {hop:.0f}% of your shots.")
    kb = median([s["knee_bend_deg"] for s in strokes])
    if kb is not None and kb >= 22:
        g.append(f"Knees bent {kb:.0f}° when hitting: good and low.")
    te = median([s["turned_early_s"] for s in strokes])
    if te is not None and te >= 0.45:
        g.append(f"You turn sideways early ({te} s before contact).")
    if court and court.get("zones", {}).get("middle", 100) < 30:
        g.append("You mostly stay out of the middle of the court.")
    return g


def compute(name: str, view: str | None = None, hand: str = "right") -> dict:
    """Stage 2: turn the cached pose data into shots, metrics, court positions and tips; writes result.json."""
    od = out_dir(name)
    z = np.load(od / "pose.npz")
    T, IMG, WLD = z["t"], z["img"], z["wld"]
    BOX = z["box"] if "box" in z.files else None
    SIDE = z["side"] if "side" in z.files else None
    meta = json.loads(str(z["meta"]))
    prev = {}
    if (od / "result.json").exists():
        prev = json.loads((od / "result.json").read_text())
    settings = prev.get("settings", {})
    view = view or settings.get("view", "behind")
    corners = settings.get("corners")
    n = len(T)
    fps_eff = (n - 1) / (T[-1] - T[0]) if n > 1 and T[-1] > T[0] else 30.0

    img_lm = [None if np.isnan(IMG[k, 0, 0]) else IMG[k] for k in range(n)]
    wld_lm = [None if np.isnan(WLD[k, 0, 0]) else WLD[k] for k in range(n)]
    strokes, speed, valid, peaks = coach.analyse(fps_eff, img_lm, wld_lm, hand, view, None, 0.9, match=True)
    S, S_all = [], []
    for st, k in zip(strokes, peaks):
        d = st.__dict__.copy()
        d["t"] = round(float(T[k]), 2)
        d.pop("t_contact_s", None)
        body = float(abs(IMG[k, L_AN, 1] - IMG[k, L_SH, 1]) + abs(IMG[k, R_AN, 1] - IMG[k, R_SH, 1]))
        # Small in the picture (far side of the court, or right at the net far from the phone): we show the
        # shot but don't trust the angles, so it doesn't count in the numbers or the tips.
        d["far"] = body < MEASURE_MIN or (SIDE is not None and int(SIDE[k]) == 2)
        d["court_side"] = "far" if (SIDE is not None and int(SIDE[k]) == 2) else "near"
        d["flags"] = [] if d["far"] else flags_for(d, view)
        S_all.append(d)
        if not d["far"]:
            S.append(d)

    # rallies: shots less than 6 s apart belong to the same rally
    rallies = []
    for s in S_all:
        if rallies and s["t"] - rallies[-1]["end"] < 6:
            rallies[-1]["end"] = s["t"]; rallies[-1]["shots"] += 1
        else:
            rallies.append({"start": s["t"], "end": s["t"], "shots": 1})
    for r in rallies:
        r["start"] = round(max(0, r["start"] - 2), 2); r["end"] = round(r["end"] + 1.5, 2)

    # where the player was: near (phone's side) / far / not found, as segments for the timeline
    sides = []
    if SIDE is not None and n:
        names = {0: "none", 1: "near", 2: "far"}
        cur, st = int(SIDE[0]), float(T[0])
        for k in range(1, n):
            if int(SIDE[k]) != cur:
                sides.append([round(st, 1), round(float(T[k]), 1), names[cur]])
                cur, st = int(SIDE[k]), float(T[k])
        sides.append([round(st, 1), round(float(T[-1]), 1), names[cur]])
        # drop blips under 1.5 s into their neighbours
        merged = []
        for sg in sides:
            if merged and (sg[1] - sg[0] < 1.5 or merged[-1][2] == sg[2]):
                merged[-1][1] = sg[1]
            else:
                merged.append(sg)
        sides = merged
    share = {}
    if SIDE is not None and n:
        share = {nm: round(100 * float((SIDE == v).mean()), 1) for v, nm in ((1, "near"), (2, "far"), (0, "none"))}

    court = None
    if corners and len(corners) == 4:
        H = homography(corners)
        P = court_positions(IMG, H)
        if SIDE is not None:
            P[SIDE != 1] = np.nan  # the corners describe the player's half only
        ok = np.isfinite(P[:, 0])
        if ok.sum() > 10:
            zs = [zone(y) for y in P[ok, 1]]
            zones = {k: round(100 * zs.count(k) / len(zs), 1) for k in ("back", "middle", "net")}
            # distance covered: smooth positions, ignore jumps > 1 m between samples (tracking errors)
            Ps = np.stack([coach.smooth(coach.interp_nans(P[:, d]), int(fps_eff * 0.3)) for d in range(2)], axis=1)
            step = np.linalg.norm(np.diff(Ps, axis=0), axis=1)
            dist = float(step[(step < 1.0) & ok[1:] & ok[:-1]].sum())
            for s, k in zip(S_all, peaks):
                y = P[k, 1]
                s["pos"] = [round(float(P[k, 0]), 2), round(float(y), 2)] if np.isfinite(y) else None
                s["zone"] = zone(y)
            # heatmap 10 x 10 cells (1 m), share of time
            hm = np.zeros((10, 10))
            for x, y in P[ok]:
                hm[min(9, max(0, int(y))), min(9, max(0, int(x)))] += 1
            hm = (hm / hm.sum() * 100).round(2)
            # path for drawing, ~4 points per second
            stride = max(1, int(fps_eff / 4))
            path = [[round(float(T[k]), 2), round(float(Ps[k, 0]), 2), round(float(Ps[k, 1]), 2)]
                    for k in range(0, n, stride) if ok[k]]
            court = {"zones": zones, "distance_m": round(dist), "heatmap": hm.tolist(), "path": path,
                     "shots_in_zone": {k: sum(1 for s in S_all if s.get("zone") == k) for k in ("back", "middle", "net")},
                     "avg_y_at_shot": median([s["pos"][1] for s in S_all if s.get("pos")])}

    groups = {}
    for side in ("forehand", "backhand", "all"):
        ss = [s for s in S if side == "all" or s["side"] == side]
        if not ss:
            continue
        g = {"count": len(ss)}
        for key in ("wrist_speed", "shoulder_turn_deg", "hip_turn_deg", "turned_early_s", "knee_bend_deg",
                    "stance_width", "elbow_deg", "contact_height", "contact_forward", "split_step_lead_s",
                    "ready_knee_bend_deg", "ready_hand_height"):
            g[key] = median([s.get(key) for s in ss])
        g["split_step_pct"] = round(100 * sum(s["split_step"] for s in ss) / len(ss))
        groups[side] = g

    insights = build_insights(S, view, court)
    result = {
        "video": meta["video"], "duration_s": round(float(T[-1]), 1) if n else 0,
        "analysed": time.strftime("%Y-%m-%d %H:%M"), "frames": n, "fps_analysed": round(fps_eff, 1),
        "video_w": meta["w"], "video_h": meta["h"], "model": meta["model"],
        "valid_frames_pct": round(100 * float(valid.mean()), 1) if n else 0,
        "settings": {"view": view, "hand": hand, "corners": corners},
        "joints": UI_JOINTS,
        "sides": sides, "side_share": share, "who": meta.get("who"),
        "shots": S_all, "shots_measured": len(S), "rallies": rallies, "medians": groups, "court": court,
        "insights": insights, "good": goods(S, court),
        "limits": "One camera, no ball or racket tracking. A 'shot' is a fast swing of your hitting arm, so "
                  "practice swings and some ball pick-ups can show up as shots. Compare yourself with your own past "
                  "videos filmed from the same spot.",
    }
    result = clean(result)
    (od / "result.json").write_text(json.dumps(result, separators=(",", ":"), allow_nan=False))
    return result


def clean(o):
    """numpy -> plain Python, NaN/inf -> None (browsers can't parse NaN in JSON)."""
    if isinstance(o, dict):
        return {k: clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (np.floating, float)):
        f = float(o)
        return f if math.isfinite(f) else None
    if isinstance(o, np.integer):
        return int(o)
    if isinstance(o, np.bool_):
        return bool(o)
    return o


def save_settings(name: str, **kw) -> None:
    """Store user settings (court corners, camera view) in result.json, ignoring None values."""
    od = out_dir(name)
    p = od / "result.json"
    r = json.loads(p.read_text()) if p.exists() else {}
    r.setdefault("settings", {}).update({k: v for k, v in kw.items() if v is not None})
    p.write_text(json.dumps(r, separators=(",", ":")))
