"""Padel coach app: a small local HTTP server (standard library only) plus the single-page UI in ui/.

Start it with `uv run python app.py` (or ./start.sh); it opens http://127.0.0.1:8765.
Set PADEL_PORT to change the port and PADEL_NO_BROWSER=1 to stop it opening a browser tab.

It only listens on 127.0.0.1, so videos never leave the computer. Analysis jobs run one at a time on a
background worker thread; the UI polls /api/videos for progress.
"""
from __future__ import annotations

import json
import mimetypes
import os
import re
import threading
import time
import traceback
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import engine

ROOT = Path(__file__).parent
UI = ROOT / "ui"
PORT = int(os.environ.get("PADEL_PORT", "8765"))
HOST = "127.0.0.1"
VIDEO_EXTENSIONS = {".mov", ".mp4", ".m4v"}
POSE_MODELS = ("lite", "full", "heavy")
CAMERA_VIEWS = ("behind", "side")
STALE_PROGRESS_S = 120  # a progress.json older than this belongs to a run that is no longer alive

# One analysis at a time; others wait in the queue.
JOBS: dict[str, dict] = {}
QUEUE: list[str] = []
LOCK = threading.Lock()

_META: dict[str, dict] = {}  # cache for video_meta()


def video_meta(p: Path) -> dict:
    """Length of a video and a small poster image, cached (opening a 1.8 GB file per card is slow)."""
    key = f"{p.name}:{p.stat().st_mtime}"
    if key in _META:
        return _META[key]
    import cv2
    od = engine.out_dir(p.name)
    od.mkdir(parents=True, exist_ok=True)
    thumb = od / "thumb.jpg"
    cap = cv2.VideoCapture(str(p))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    dur = (cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0) / fps
    if not thumb.exists():
        cap.set(cv2.CAP_PROP_POS_MSEC, min(dur * 0.1, 30) * 1000)
        ok, f = cap.read()
        if ok:
            h, w = f.shape[:2]
            k = 360 / max(h, w)
            cv2.imwrite(str(thumb), cv2.resize(f, (int(w * k), int(h * k))), [cv2.IMWRITE_JPEG_QUALITY, 78])
    cap.release()
    _META[key] = {"duration_s": round(dur, 1)}
    return _META[key]


def videos() -> list[dict]:
    """Every video in videos/ with its analysis status and a short result summary."""
    engine.VIDEOS.mkdir(exist_ok=True)
    out = []
    for p in sorted(engine.VIDEOS.iterdir()):
        if p.suffix.lower() not in VIDEO_EXTENSIONS or p.name.startswith("."):
            continue
        od = engine.out_dir(p.name)
        st = os.stat(p)
        res = od / "result.json"
        summary = None
        if res.exists() and (od / "pose.npz").exists():
            try:
                r = json.loads(res.read_text())
                summary = {"shots": len(r.get("shots", [])), "shots_measured": r.get("shots_measured"),
                           "duration_s": r.get("duration_s"),
                           "top_fix": (r.get("insights") or [{}])[0].get("title"),
                           "has_court": bool(r.get("court"))}
            except Exception:
                pass
        job = JOBS.get(p.name, {})
        pf = od / "progress.json"
        if not job and pf.exists():
            try:
                pr = json.loads(pf.read_text())
                if time.time() - pr.get("at", 0) < STALE_PROGRESS_S:  # a run started outside the app (or before a restart)
                    job = {"status": "analysing", "progress": pr.get("progress"), "eta_s": pr.get("eta_s")}
            except Exception:
                pass
        out.append({
            "name": p.name, "size_mb": round(st.st_size / 1e6, 1), "duration_s": video_meta(p)["duration_s"],
            "thumb": f"/api/thumb/{urllib.parse.quote(p.name)}",
            "date": time.strftime("%Y-%m-%d", time.localtime(st.st_birthtime if hasattr(st, "st_birthtime") else st.st_mtime)),
            "status": job.get("status") or ("done" if summary else "new"),
            "progress": job.get("progress"), "eta_s": job.get("eta_s"), "error": job.get("error"),
            "summary": summary,
        })
    return out


def worker() -> None:
    """Background thread: takes queued videos one by one, extracts poses and computes the result."""
    while True:
        name = None
        with LOCK:
            if QUEUE:
                name = QUEUE.pop(0)
        if not name:
            time.sleep(0.5)
            continue
        job = JOBS[name]
        job.update(status="analysing", progress=0, eta_s=None)
        try:
            def prog(f, eta):
                job["progress"], job["eta_s"] = round(f, 3), (round(eta) if eta else None)
            engine.extract(engine.VIDEOS / name, model=job.get("model", "full"), progress=prog,
                           stop=lambda: job.get("cancel"))
            if job.get("view"):
                engine.save_settings(name, view=job["view"])
            engine.compute(name)
            job.update(status="done", progress=1, eta_s=0)
        except InterruptedError:
            job.update(status="new", progress=None, eta_s=None)
        except Exception as e:
            traceback.print_exc()
            job.update(status="error", error=str(e)[:300])
        finally:
            if job.get("status") == "done":
                JOBS.pop(name, None)


class Handler(BaseHTTPRequestHandler):
    """Serves the UI, the JSON/binary API and the video files (with HTTP range support)."""

    def log_message(self, *a):
        pass

    def send_json(self, data, code=200):
        b = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def send_file(self, p: Path, ctype=None, cache=False):
        if not p.exists() or not p.is_file():
            return self.send_json({"error": "not found"}, 404)
        size = p.stat().st_size
        ctype = ctype or mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        rng = self.headers.get("Range")
        start, end = 0, size - 1
        if rng and (m := re.match(r"bytes=(\d*)-(\d*)", rng)):
            if m.group(1):
                start = int(m.group(1))
                end = int(m.group(2)) if m.group(2) else size - 1
            else:
                start = size - int(m.group(2))
            end = min(end, size - 1)
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Cache-Control", "no-cache" if not cache else "max-age=3600")
        self.end_headers()
        with open(p, "rb") as f:
            f.seek(start)
            left = end - start + 1
            try:
                while left > 0:
                    chunk = f.read(min(1 << 20, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def name_ok(self, name):
        return (engine.VIDEOS / name).exists() and "/" not in name and not name.startswith(".")

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        path = urllib.parse.unquote(u.path)
        if path in ("/", "/index.html"):
            return self.send_file(UI / "index.html", "text/html; charset=utf-8")
        if path.startswith("/ui/"):
            p = (UI / path[4:]).resolve()
            if UI.resolve() in p.parents:
                return self.send_file(p)
        if path == "/api/videos":
            return self.send_json({"videos": videos()})
        if m := re.match(r"^/api/(result|poses)/(.+)$", path):
            kind, name = m.groups()
            if not self.name_ok(name):
                return self.send_json({"error": "not found"}, 404)
            od = engine.out_dir(name)
            return self.send_file(od / ("result.json" if kind == "result" else "poses.bin"),
                                  "application/json" if kind == "result" else "application/octet-stream")
        if m := re.match(r"^/api/thumb/(.+)$", path):
            name = m.group(1)
            if self.name_ok(name):
                video_meta(engine.VIDEOS / name)
                return self.send_file(engine.out_dir(name) / "thumb.jpg", "image/jpeg", cache=True)
        if m := re.match(r"^/media/(.+)$", path):
            name = m.group(1)
            if self.name_ok(name):
                return self.send_file(engine.VIDEOS / name,
                                      "video/quicktime" if name.lower().endswith(".mov") else "video/mp4")
        if path == "/api/progress":
            rows = []
            for p in sorted(engine.OUT.glob("*/result.json")):
                try:
                    r = json.loads(p.read_text())
                    if not r.get("shots_measured"):
                        continue
                    m = r.get("medians", {}).get("all", {})
                    vp = engine.VIDEOS / r["video"]
                    st = os.stat(vp) if vp.exists() else None
                    filmed = time.strftime("%Y-%m-%d", time.localtime(getattr(st, "st_birthtime", st.st_mtime))) if st else r.get("analysed", "")[:10]
                    rows.append({"video": r["video"], "date": filmed, "shots": len(r.get("shots", [])),
                                 "shots_measured": r.get("shots_measured"),
                                 "knee_bend_deg": m.get("knee_bend_deg"), "split_step_pct": m.get("split_step_pct"),
                                 "turned_early_s": m.get("turned_early_s"), "ready_hand_height": m.get("ready_hand_height"),
                                 "middle_pct": (r.get("court") or {}).get("zones", {}).get("middle")})
                except Exception:
                    pass
            rows.sort(key=lambda r: r["date"])
            return self.send_json({"sessions": rows})
        return self.send_json({"error": "not found"}, 404)

    def do_POST(self):
        path = urllib.parse.unquote(urllib.parse.urlparse(self.path).path)
        # only this page may call the API (no other website open in the browser)
        origin = self.headers.get("Origin")
        if origin and origin not in (f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"):
            return self.send_json({"error": "origin"}, 403)
        try:
            b = self.body()
        except Exception:
            return self.send_json({"error": "json"}, 400)
        if path == "/api/analyse":
            name = b.get("name", "")
            if not self.name_ok(name):
                return self.send_json({"error": "not found"}, 404)
            pf = engine.out_dir(name) / "progress.json"
            try:
                busy = pf.exists() and time.time() - json.loads(pf.read_text()).get("at", 0) < STALE_PROGRESS_S
            except Exception:
                busy = False
            with LOCK:
                if not busy and name not in QUEUE and JOBS.get(name, {}).get("status") != "analysing":
                    JOBS[name] = {"status": "queued", "model": b.get("model") if b.get("model") in POSE_MODELS else "full",
                                  "view": b.get("view") if b.get("view") in CAMERA_VIEWS else None}
                    QUEUE.append(name)
            return self.send_json({"ok": True})
        if path == "/api/cancel":
            name = b.get("name", "")
            with LOCK:
                if name in QUEUE:
                    QUEUE.remove(name); JOBS.pop(name, None)
                elif name in JOBS:
                    JOBS[name]["cancel"] = True
            return self.send_json({"ok": True})
        if path == "/api/settings":
            name = b.get("name", "")
            if not self.name_ok(name) or not (engine.out_dir(name) / "pose.npz").exists():
                return self.send_json({"error": "not analysed"}, 400)
            corners = b.get("corners")
            if corners is not None and not (isinstance(corners, list) and len(corners) == 4 and
                                            all(isinstance(c, list) and len(c) == 2 for c in corners)):
                return self.send_json({"error": "corners"}, 400)
            res = engine.out_dir(name) / "result.json"
            backup = res.read_text() if res.exists() else None
            try:
                engine.save_settings(name, corners=corners,
                                     view=b.get("view") if b.get("view") in CAMERA_VIEWS else None)
                return self.send_json(engine.compute(name))
            except Exception as e:
                traceback.print_exc()
                if backup is not None:
                    res.write_text(backup)
                return self.send_json({"error": "compute", "detail": str(e)[:200]}, 500)
        return self.send_json({"error": "not found"}, 404)


def main() -> None:
    threading.Thread(target=worker, daemon=True).start()
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    url = f"http://{HOST}:{PORT}/"
    print(f"Padel coach running at {url}  (Ctrl+C to stop)")
    if not os.environ.get("PADEL_NO_BROWSER"):
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
