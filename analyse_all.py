"""Analyse every video in videos/ that has no result yet (same as the app's Analyse button).

Usage:
  uv run python analyse_all.py [video names ...] [--force]
"""
import sys
import time

import engine

VIDEO_EXTENSIONS = (".mov", ".mp4", ".m4v")
PROGRESS_STEP = 0.05  # print a line every 5 %


def main() -> None:
    force = "--force" in sys.argv
    names = [a for a in sys.argv[1:] if not a.startswith("--")] or [
        p.name for p in sorted(engine.VIDEOS.iterdir()) if p.suffix.lower() in VIDEO_EXTENSIONS]
    for name in names:
        if (engine.out_dir(name) / "pose.npz").exists() and not force:
            continue
        started = time.time()
        last = [0.0]

        def report(fraction, eta):
            if fraction - last[0] >= PROGRESS_STEP:
                last[0] = fraction
                print(f"{name}: {fraction * 100:.0f}%  about {int((eta or 0) / 60)} min left", flush=True)

        engine.extract(engine.VIDEOS / name, progress=report)
        result = engine.compute(name)
        print(f"{name}: done in {int((time.time() - started) / 60)} min, {len(result['shots'])} shots "
              f"({result['shots_measured']} measured)", flush=True)


if __name__ == "__main__":
    main()
