# Padel Coach

> **Work in progress.** The pipeline runs end to end on real match videos. Shot detection, player tracking and the coaching rules are still being tuned, and things may change.

Padel Coach is a local app that analyses a padel match filmed on a phone. It finds the player, tracks their body pose through the whole video, detects every shot, measures technique on each one, and turns the numbers into one clear thing to work on next session.

Everything runs on your own computer. The server only listens on `127.0.0.1`, and videos never leave the machine.

## What it does

1. **Finds the people:** YOLO (`ultralytics`, `yolo11s`) scans the video six times a second.
2. **Tells the player from the opponent:**
   - A person is counted as "near side" by their box height, so people across the net are handled differently.
   - Reflections and other static detections are discarded.
   - The near-side detections are grouped into clothing "looks" with k-means in CIE Lab colour.
   - The opponent is the all-white look, and everyone else on the camera's side is the player.
   - When the players switch ends, the player becomes the smaller figure across the net. That player is shown on screen but not measured.
3. **Tracks the pose:** MediaPipe Pose Landmarker runs on a crop around the player, frame by frame, to get the 3D joints.
4. **Detects shots:**
   - Wrist speed is smoothed, and its peaks with a minimum gap between them are the shots.
   - Each shot is labelled forehand or backhand.
   - Shots where the body is too small in the frame are kept but not measured.
5. **Measures technique on each shot:**
   - knee bend at contact
   - ready position between shots (knee bend and racket-hand height)
   - the small hop before the ball (split-step) and its timing
   - how early the shoulders and hips turn
   - contact point and elbow angle
6. **Maps the court:** after you click the four court corners once, a homography maps the player's feet onto a 10 × 10 m half court. That gives a position heatmap and the time spent at the back, in the middle and at the net.
7. **Coaches:** the rules pick the **single most important fix**, with a cue, drills and example shots to watch. They also list what is already going well and compare the session with earlier ones.

The browser UI plays the video with the skeleton drawn on top. It also shows a clickable shot timeline, the coaching panel, numbers per shot type, the heatmap and progress over time.

## Running it

You need [uv](https://docs.astral.sh/uv/) and Python 3.12.

```bash
uv run python app.py      # opens http://127.0.0.1:8765
```

On macOS, `./start.sh` starts the server in the background if it isn't running yet and opens Safari, which plays iPhone `.MOV` files natively.

1. Put match videos in `videos/` (`.mov`, `.mp4` or `.m4v`).
2. Click **Analyse**. The slow pass (people detection and pose) takes roughly 8–17 minutes for a 25-minute video on a laptop CPU. It runs once and is cached.
3. Optionally click the four court corners to get the heatmap. Changing corners or settings only re-runs the fast stage.

To analyse every new video from the command line:

```bash
uv run python analyse_all.py            # skips videos that already have results
uv run python analyse_all.py --force    # re-analyses everything
```

### Models

The model weights are not in the repo. They are downloaded into `models/` on first use:
- MediaPipe `pose_landmarker_{lite,full,heavy}.task`, from Google's model storage
- `yolo11s.pt`, by ultralytics

### Settings

| Variable | Default | |
|---|---|---|
| `PADEL_PORT` | `8765` | Port of the local server |
| `PADEL_NO_BROWSER` | unset | Set to `1` to stop it opening a browser tab |
| `PADEL_DATA` | the repo folder | Where `videos/` and `outputs/` live |

The rule for telling the player from the opponent is set at the top of `engine.py`: `OPPONENT_WEARS_WHITE` and the lightness thresholds.

## Project layout

| File | Role |
|---|---|
| `app.py` | Local HTTP server (standard library only): video list, the analysis queue on a worker thread, progress, results and settings API |
| `engine.py` | The pipeline: people detection, player identification, pose extraction, court mapping, per-shot flags and coaching insights |
| `coach.py` | Shared stroke-detection core: angles, smoothing, peak detection, shot metrics. It also works as a single-clip command-line analyser |
| `analyse_all.py` | Batch runner |
| `ui/` | Single-page front end in vanilla JS: the video player, skeleton overlay, timeline, charts and heatmap |

### Outputs per video (`outputs/<video>/`)

| File | Contents |
|---|---|
| `people.npz` | Cached people detections |
| `pose.npz` | Pose landmarks; this is the slow stage |
| `poses.bin` | A compact binary of joint positions, which the UI streams to draw the skeleton |
| `result.json` | Shots, metrics, court positions and coaching text |
| `thumb.jpg` | Video thumbnail |

## Limits

- The video should come from a fixed phone behind or beside the court, filming one full half.
- The player and opponent rule assumes the opponent dresses differently. It's a setting, not a learned model.
- The technique ranges are starting points for recreational players, not lab norms. Trends across your own sessions matter more than any single number.
- It is tested on macOS with iPhone videos.

## License

MIT
