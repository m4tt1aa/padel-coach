#!/bin/zsh
# Starts the Padel Coach server (if it is not already running) and opens it in Safari (plays iPhone videos).
cd "$(dirname "$0")" || exit 1
URL=http://127.0.0.1:8765/
if ! curl -s -o /dev/null "${URL}api/videos"; then
  PADEL_NO_BROWSER=1 nohup "$HOME/.local/bin/uv" run python app.py > outputs/app.log 2>&1 &
  for i in {1..180}; do curl -s -o /dev/null "${URL}api/videos" && break; sleep 0.5; done
fi
open -a Safari "$URL" 2>/dev/null || open "$URL"
