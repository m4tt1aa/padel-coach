"""Stroke analysis from a phone clip with MediaPipe Pose.

This module is two things: a command-line analyser for a single practice clip, and the shared signal
processing (`analyse`, `smooth`, `interp_nans`, `median`, landmark indices) that engine.py reuses for
whole matches.

Usage:
  uv run python coach.py videos/2026-11-30_forehand.mov --shot forehand
  uv run python coach.py videos/clip.mov --shot volley --view side --strokes 10

Writes outputs/<clip name>/:
  annotated.mp4   skeleton + stroke labels, to watch back
  contacts.jpg    one frame per stroke at the moment of contact
  strokes.csv     one row per stroke
  summary.json    per-stroke metrics and medians

Everything here is measured from one camera. The numbers are for comparing you with
yourself over time, not lab biomechanics. The ball and racket are NOT tracked: contact is
the moment the hitting wrist moves fastest.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import sys
import urllib.request
from dataclasses import dataclass, asdict
from datetime import date
from pathlib import Path

os.environ.setdefault("GLOG_minloglevel", "2")
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")
import cv2  # noqa: E402  (imported after the logging environment variables are set)
import numpy as np  # noqa: E402
import mediapipe as mp  # noqa: E402
from mediapipe.tasks.python import BaseOptions, vision  # noqa: E402

ROOT = Path(__file__).parent
MODELS_DIR = ROOT / "models"
POSE_MODEL_URL = ("https://storage.googleapis.com/mediapipe-models/pose_landmarker/"
                  "pose_landmarker_{variant}/float16/latest/pose_landmarker_{variant}.task")
POSE_VARIANTS = ("lite", "full", "heavy")
CLI_POSE_VARIANT = "heavy"  # the command-line analyser favours accuracy over speed
VIS_MIN = 0.35  # minimum landmark visibility to trust a joint

# MediaPipe landmark indices
NOSE, L_SH, R_SH, L_EL, R_EL, L_WR, R_WR = 0, 11, 12, 13, 14, 15, 16
L_HIP, R_HIP, L_KN, R_KN, L_AN, R_AN = 23, 24, 25, 26, 27, 28
NEEDED = [L_SH, R_SH, L_HIP, R_HIP, L_KN, R_KN, L_AN, R_AN]
BONES = [(11, 12), (11, 13), (13, 15), (12, 14), (14, 16), (11, 23), (12, 24), (23, 24),
         (23, 25), (25, 27), (24, 26), (26, 28), (27, 31), (28, 32)]


def ensure_pose_model(variant: str) -> Path:
    """Path to the MediaPipe pose landmarker model, downloading it into models/ on first use."""
    if variant not in POSE_VARIANTS:
        raise ValueError(f"Unknown pose model {variant!r}; choose one of {', '.join(POSE_VARIANTS)}")
    path = MODELS_DIR / f"pose_landmarker_{variant}.task"
    if path.exists():
        return path
    url = POSE_MODEL_URL.format(variant=variant)
    print(f"Downloading {path.name} (first use only) from {url}", flush=True)
    MODELS_DIR.mkdir(exist_ok=True)
    tmp = path.with_suffix(".part")
    try:
        urllib.request.urlretrieve(url, tmp)
        tmp.replace(path)
    except OSError as e:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"Could not download {path.name}. Download it manually from {url} "
                           f"and put it in {MODELS_DIR}/ ({e})") from e
    return path


@dataclass
class Stroke:
    n: int
    t_contact_s: float
    side: str                       # forehand / backhand (from where the wrist is at contact)
    wrist_speed: float              # shoulder widths per second (body proxy, not racket speed)
    shoulder_turn_deg: float        # how much the shoulders rotate during the stroke
    hip_turn_deg: float
    turned_early_s: float | None    # seconds before contact that the shoulders were half-turned
    knee_bend_deg: float            # 0 = straight legs
    stance_width: float             # ankle distance / shoulder width at contact
    elbow_deg: float                # hitting elbow angle at contact (180 = straight arm)
    contact_height: float           # wrist above hip centre, shoulder widths (+ = higher)
    contact_forward: float | None   # wrist in front of hips, shoulder widths (side view only)
    split_step: bool                # a small hop seen before the ball came
    split_step_lead_s: float | None # landing, seconds before contact
    ready_knee_bend_deg: float | None  # knees between shots (recovery)
    ready_hand_height: float | None    # hitting wrist vs hips between shots (+ = racket up)


def angle(a, b, c) -> float:
    """Angle at b (degrees) between a-b-c, 3D."""
    v1, v2 = a - b, c - b
    d = np.linalg.norm(v1) * np.linalg.norm(v2)
    if d == 0:
        return float("nan")
    return math.degrees(math.acos(np.clip(np.dot(v1, v2) / d, -1, 1)))


def smooth(x: np.ndarray, k: int) -> np.ndarray:
    """Moving average over k samples (forced odd), edges padded with the nearest value."""
    if k < 2:
        return x
    k = k | 1
    pad = np.pad(x, (k // 2, k // 2), mode="edge")
    return np.convolve(pad, np.ones(k) / k, mode="valid")


def interp_nans(x: np.ndarray) -> np.ndarray:
    """Fill NaN gaps by linear interpolation (returned unchanged if fewer than two valid samples)."""
    x = x.copy()
    ok = ~np.isnan(x)
    if ok.sum() < 2:
        return x
    x[~ok] = np.interp(np.flatnonzero(~ok), np.flatnonzero(ok), x[ok])
    return x


def run_pose(path: Path, max_seconds: float | None):
    """Run MediaPipe Pose on every frame; keep the person nearest the camera. Returns (fps, size, image
    landmarks, world landmarks), one entry per frame (None when nobody was found)."""
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        sys.exit(f"Can't open {path}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    opts = vision.PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(ensure_pose_model(CLI_POSE_VARIANT))),
        running_mode=vision.RunningMode.VIDEO,
        num_poses=2,  # a second person may be in frame; we keep the person nearest the camera
        min_pose_detection_confidence=0.5,
        min_tracking_confidence=0.5,
    )
    img_lm, world_lm = [], []
    size = None
    with vision.PoseLandmarker.create_from_options(opts) as lm:
        i = 0
        while True:
            ok, frame = cap.read()
            if not ok or (max_seconds and i / fps > max_seconds):
                break
            size = size or frame.shape[:2]
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            res = lm.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), int(i * 1000 / fps))
            pick = None
            if res.pose_landmarks:
                # nearest the camera = biggest body in the image (shoulder-to-ankle height)
                sizes = [abs(p[L_AN].y - p[L_SH].y) + abs(p[R_AN].y - p[R_SH].y) for p in res.pose_landmarks]
                pick = int(np.argmax(sizes))
            if pick is None:
                img_lm.append(None); world_lm.append(None)
            else:
                p, w = res.pose_landmarks[pick], res.pose_world_landmarks[pick]
                img_lm.append(np.array([[q.x, q.y, q.visibility] for q in p]))
                world_lm.append(np.array([[q.x, q.y, q.z] for q in w]))
            i += 1
            if i % 120 == 0:
                print(f"  pose: {i} frames", flush=True)
    cap.release()
    return fps, size, img_lm, world_lm


def analyse(fps, img_lm, world_lm, hand: str, view: str, expected: int | None, min_gap: float, match: bool = False):
    """Find strokes (peaks of wrist speed) and measure each one. Returns (strokes, speed, valid, peaks).
    match=True is for whole matches: higher peak threshold and the hitting wrist is whichever moves fastest."""
    n = len(img_lm)
    wr = R_WR if hand == "right" else L_WR
    el = R_EL if hand == "right" else L_EL
    sh = R_SH if hand == "right" else L_SH
    valid = np.array([
        a is not None and all(a[j, 2] >= VIS_MIN for j in NEEDED)
        and (max(a[R_WR, 2], a[L_WR, 2]) if match else a[wr, 2]) >= VIS_MIN
        for a in img_lm
    ])
    W = np.full((n, 33, 3), np.nan)
    I = np.full((n, 33, 2), np.nan)
    for k in range(n):
        if valid[k]:
            W[k] = world_lm[k]
            I[k] = img_lm[k][:, :2]

    sw = np.linalg.norm(W[:, L_SH] - W[:, R_SH], axis=1)  # shoulder width (m, world)
    sw_med = np.nanmedian(sw) if np.isfinite(sw).any() else float("nan")
    hipc = (W[:, L_HIP] + W[:, R_HIP]) / 2

    # wrist speed relative to the hips, in shoulder widths per second
    def wspeed(j):
        rel = W[:, j] - hipc
        rel = np.stack([interp_nans(rel[:, d]) for d in range(3)], axis=1)
        sp = np.r_[0, np.linalg.norm(np.diff(rel, axis=0), axis=1)] * fps / sw_med
        return smooth(sp, int(fps * 0.1))
    if match:
        # Seen from behind, the pose model often swaps left and right: the hitting wrist is simply
        # whichever wrist moves fastest.
        sp_r, sp_l = wspeed(R_WR), wspeed(L_WR)
        speed = np.maximum(sp_r, sp_l)
        hit_r = sp_r >= sp_l
    else:
        speed = wspeed(wr)
    speed[~valid] = 0

    # stroke peaks
    gap = int(min_gap * fps)
    cand = [k for k in range(1, n - 1) if speed[k] >= speed[k - 1] and speed[k] > speed[k + 1]]
    thr = np.percentile(speed[valid], 75) if valid.any() else 0
    if match and valid.any():
        # a match has lots of walking and waiting: a shot must be a big fraction of the fastest swings
        thr = max(thr, 0.4 * np.percentile(speed[valid], 99.5))
    cand = sorted([k for k in cand if speed[k] >= thr], key=lambda k: -speed[k])
    peaks = []
    for k in cand:
        if all(abs(k - p) >= gap for p in peaks):
            peaks.append(k)
        if expected and len(peaks) >= expected:
            break
    peaks.sort()

    # body rotation angles in the ground plane (x-z), unwrapped
    def yaw(a, b):
        v = W[:, b] - W[:, a]
        return np.degrees(np.unwrap(np.arctan2(interp_nans(v[:, 2]), interp_nans(v[:, 0]))))
    sh_yaw, hip_yaw = yaw(L_SH, R_SH), yaw(L_HIP, R_HIP)

    # hips height in the image, in image shoulder widths (for the split-step hop)
    isw = np.nanmedian(np.linalg.norm(I[:, L_SH] - I[:, R_SH], axis=1))
    hip_y = smooth(interp_nans((I[:, L_HIP, 1] + I[:, R_HIP, 1]) / 2), int(fps * 0.08)) / isw

    def knee_bend(k):
        a = angle(W[k, L_HIP], W[k, L_KN], W[k, L_AN])
        b = angle(W[k, R_HIP], W[k, R_KN], W[k, R_AN])
        return 180 - (a + b) / 2

    half = int(0.7 * fps)
    strokes = []
    for idx, k in enumerate(peaks):
        lo = max(0, k - half if idx == 0 else max(k - half, (peaks[idx - 1] + k) // 2))
        hi = min(n - 1, k + half if idx == len(peaks) - 1 else min(k + half, (k + peaks[idx + 1]) // 2))
        win = slice(lo, hi + 1)
        s_turn = float(np.nanmax(sh_yaw[win]) - np.nanmin(sh_yaw[win]))
        h_turn = float(np.nanmax(hip_yaw[win]) - np.nanmin(hip_yaw[win]))
        swk = sw[k] if np.isfinite(sw[k]) else sw_med

        # when were the shoulders half-turned? (preparation)
        pre = sh_yaw[lo:k + 1]
        turned_early = None
        if len(pre) > 2:
            far = np.argmax(np.abs(pre - pre[-1]))  # most coiled point before contact
            target = (pre[far] + pre[-1]) / 2
            hits = np.flatnonzero(np.abs(pre[:far + 1] - pre[far]) <= abs(pre[far] - target))
            if len(hits):
                turned_early = round((k - (lo + hits[0])) / fps, 2)

        if match:
            wr, el, sh = (R_WR, R_EL, R_SH) if hit_r[k] else (L_WR, L_EL, L_SH)
            # Phone behind the player, who faces the net: their right is the right of the picture.
            dx = I[k, wr, 0] - (I[k, L_HIP, 0] + I[k, R_HIP, 0]) / 2
            side = "forehand" if (dx > 0) == (hand == "right") else "backhand"
        else:
            # forehand or backhand: is the wrist on the hitting-hand side of the body at contact?
            # The body's own left->right axis (hips + shoulders) works whichever way you face.
            axis = (W[k, R_HIP] - W[k, L_HIP]) + (W[k, R_SH] - W[k, L_SH])
            axis[1] = 0
            lat = float(np.dot(W[k, wr] - hipc[k], axis / (np.linalg.norm(axis) or 1)))
            side = "forehand" if (lat > 0) == (hand == "right") else "backhand"

        fwd = None
        if view == "side":
            # side view: forward = toward the net; we take it as the direction the nose points
            facing = np.sign(W[k, NOSE, 0] - hipc[k, 0]) or 1
            fwd = round(float((W[k, wr, 0] - hipc[k, 0]) * facing / swk), 2)

        # split-step: a hop (hips go up then down) landing 0.15-1.2 s before contact
        a0, a1 = max(0, k - int(1.2 * fps)), max(0, k - int(0.15 * fps))
        split, lead = False, None
        if a1 - a0 > 4:
            seg = hip_y[a0:a1]
            top = int(np.argmin(seg))          # highest point (image y is down)
            after = seg[top:]
            if top > 0 and len(after) > 2:
                rise = seg[:top + 1].max() - seg[top]
                drop = after.max() - seg[top]
                if rise > 0.06 and drop > 0.06:
                    split = True
                    land = a0 + top + int(np.argmax(after))
                    lead = round((k - land) / fps, 2)

        # ready position: the quietest moment between this stroke and the next
        rk = rh = None
        nxt = peaks[idx + 1] if idx + 1 < len(peaks) else min(n - 1, k + int(1.5 * fps))
        r0, r1 = k + int(0.35 * fps), nxt - int(0.35 * fps)
        if r1 > r0:
            quiet = r0 + int(np.argmin(speed[r0:r1]))
            if valid[quiet]:
                rk = round(float(knee_bend(quiet)), 1)
                rh = round(float((hipc[quiet, 1] - W[quiet, wr, 1]) / sw_med), 2)

        strokes.append(Stroke(
            n=idx + 1, t_contact_s=round(k / fps, 2), side=side,
            wrist_speed=round(float(speed[k]), 2),
            shoulder_turn_deg=round(s_turn, 1), hip_turn_deg=round(h_turn, 1),
            turned_early_s=turned_early,
            knee_bend_deg=round(float(knee_bend(k)), 1),
            stance_width=round(float(np.linalg.norm(W[k, L_AN] - W[k, R_AN]) / swk), 2),
            elbow_deg=round(float(angle(W[k, sh], W[k, el], W[k, wr])), 1),
            contact_height=round(float((hipc[k, 1] - W[k, wr, 1]) / swk), 2),  # world y points down
            contact_forward=fwd, split_step=split, split_step_lead_s=lead,
            ready_knee_bend_deg=rk, ready_hand_height=rh,
        ))
    return strokes, speed, valid, peaks


def median(vals):
    """Median of the non-missing values, rounded to 2 decimals (None if there are none)."""
    v = [x for x in vals if x is not None and not (isinstance(x, float) and math.isnan(x))]
    return round(float(np.median(v)), 2) if v else None


def write_outputs(out: Path, video: Path, frame_size, img_lm, valid, speed, peaks, strokes, fps, meta, draw=True):
    out.mkdir(parents=True, exist_ok=True)
    h, w = frame_size
    scale = 1280 / max(h, w)
    size = (int(w * scale), int(h * scale))
    vw = None
    if draw:
        vw = cv2.VideoWriter(str(out / "annotated.mp4"), cv2.VideoWriter_fourcc(*"avc1"), fps, size)
        if not vw.isOpened():
            vw = cv2.VideoWriter(str(out / "annotated.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), fps, size)
    peak_set = set(peaks)
    label_at = {}
    for s, k in zip(strokes, peaks):
        for j in range(max(0, k - int(fps * 0.6)), min(len(img_lm), k + int(fps * 0.6))):
            label_at[j] = s
    contacts = []
    cap = cv2.VideoCapture(str(video))
    for k in range(len(img_lm)):
        ok, fr = cap.read()
        if not ok:
            break
        if not draw and k not in peak_set:
            continue
        im = cv2.resize(fr, size)
        a = img_lm[k]
        if a is not None:
            col = (80, 220, 80) if valid[k] else (0, 140, 255)
            for p, q in BONES:
                if a[p, 2] >= VIS_MIN and a[q, 2] >= VIS_MIN:
                    cv2.line(im, (int(a[p, 0] * size[0]), int(a[p, 1] * size[1])),
                             (int(a[q, 0] * size[0]), int(a[q, 1] * size[1])), col, 3)
            for j in range(11, 33):
                if a[j, 2] >= VIS_MIN:
                    cv2.circle(im, (int(a[j, 0] * size[0]), int(a[j, 1] * size[1])), 4, (0, 230, 255), -1)
        if not valid[k]:
            cv2.putText(im, "body not fully visible", (20, size[1] - 20), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 140, 255), 2)
        s = label_at.get(k)
        if s:
            txt = f"#{s.n} {s.side}  knees {s.knee_bend_deg:.0f}  turn {s.shoulder_turn_deg:.0f}"
            cv2.rectangle(im, (10, 10), (14 + 15 * len(txt), 48), (0, 0, 0), -1)
            cv2.putText(im, txt, (18, 38), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2)
        if k in peak_set:
            contacts.append(im.copy())
            cv2.putText(im, "CONTACT (estimated)", (18, 80), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 230, 255), 2)
        if vw:
            vw.write(im)
    cap.release()
    if vw:
        vw.release()

    if contacts:  # contact sheet, 4 per row, small enough to read in one look
        thumbs = [cv2.resize(c, (480, int(480 * size[1] / size[0]))) for c in contacts[:16]]
        for t, s in zip(thumbs, strokes):
            cv2.putText(t, f"#{s.n} {s.side}", (8, 28), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 230, 255), 2)
        while len(thumbs) % 4:
            thumbs.append(np.zeros_like(thumbs[0]))
        rows = [np.hstack(thumbs[i:i + 4]) for i in range(0, len(thumbs), 4)]
        cv2.imwrite(str(out / "contacts.jpg"), np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 82])

    with open(out / "strokes.csv", "w", newline="") as f:
        wri = csv.DictWriter(f, fieldnames=list(asdict(strokes[0]).keys()) if strokes else ["n"])
        wri.writeheader()
        for s in strokes:
            wri.writerow(asdict(s))

    groups = {}
    for side in ("forehand", "backhand", "all"):
        ss = [s for s in strokes if side == "all" or s.side == side]
        if not ss:
            continue
        g = {"count": len(ss)}
        for key in ("wrist_speed", "shoulder_turn_deg", "hip_turn_deg", "turned_early_s", "knee_bend_deg",
                    "stance_width", "elbow_deg", "contact_height", "contact_forward",
                    "split_step_lead_s", "ready_knee_bend_deg", "ready_hand_height"):
            g[key] = median([getattr(s, key) for s in ss])
        g["split_step_pct"] = round(100 * sum(s.split_step for s in ss) / len(ss))
        groups[side] = g
    summary = {
        **meta,
        "valid_frames_pct": round(100 * float(valid.mean()), 1) if len(valid) else 0,
        "strokes_found": len(strokes),
        "medians": groups,
        "strokes": [asdict(s) for s in strokes],
        "limits": "One camera, no ball or racket tracking. Contact = fastest wrist moment. "
                  "Compare with your own past clips filmed the same way.",
    }
    (out / "summary.json").write_text(json.dumps(summary, indent=2))
    return summary


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video", type=Path)
    ap.add_argument("--shot", default="drill", help="what was practised: forehand, backhand, volley, serve, mixed…")
    ap.add_argument("--view", choices=["behind", "side"], default="behind", help="where the phone was")
    ap.add_argument("--hand", choices=["right", "left"], default="right")
    ap.add_argument("--strokes", type=int, default=None, help="how many shots were hit, if known")
    ap.add_argument("--min-gap", type=float, default=0.9, help="minimum seconds between two shots")
    ap.add_argument("--max-seconds", type=float, default=None)
    ap.add_argument("--date", default=str(date.today()))
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--no-video", action="store_true", help="skip annotated.mp4 (faster)")
    a = ap.parse_args()

    out = a.out or ROOT / "outputs" / a.video.stem
    print(f"Analysing {a.video.name} …")
    fps, frame_size, img_lm, world_lm = run_pose(a.video, a.max_seconds)
    if not img_lm:
        sys.exit("No frames read from the video.")
    strokes, speed, valid, peaks = analyse(fps, img_lm, world_lm, a.hand, a.view, a.strokes, a.min_gap)
    meta = {"clip": a.video.name, "date": a.date, "shot": a.shot, "view": a.view, "hand": a.hand,
            "fps": round(fps, 1), "seconds": round(len(img_lm) / fps, 1)}
    summary = write_outputs(out, a.video, frame_size, img_lm, valid, speed, peaks, strokes, fps, meta,
                            draw=not a.no_video)
    print(f"Done: {summary['strokes_found']} strokes, body visible in {summary['valid_frames_pct']}% of frames")
    print(f"Outputs in {out}")
    print(json.dumps(summary["medians"], indent=2))


if __name__ == "__main__":
    main()
