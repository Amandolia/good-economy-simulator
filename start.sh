#!/usr/bin/env bash
# start.sh: one-command launcher for Good Economy Simulator on macOS and Linux.
# Starts the local 1997 desktop server on http://127.0.0.1:8471 and opens it in your browser.
# Press Ctrl+C in this window to stop the server.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
URL="http://127.0.0.1:8471"

if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 is required. Install it from https://www.python.org/downloads/ and run this again." >&2
  exit 1
fi

echo "Starting Good Economy Simulator '97 at $URL ..."
GES_LOCAL=1 python3 -B "$HERE/status.py" &
SERVER_PID=$!
trap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT INT TERM

# Wait briefly until the local server responds before opening the browser.
for _ in $(seq 1 30); do
  if python3 -c "import urllib.request; urllib.request.urlopen('$URL/api/setup', timeout=0.5)" >/dev/null 2>&1; then
    break
  fi
  sleep 0.2
done

if [ "${GES_NO_OPEN:-0}" != "1" ]; then
  if command -v open >/dev/null 2>&1; then
    open "$URL" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 || true
  fi
fi

echo "Running! Open $URL if your browser didn't pop up. Press Ctrl+C to quit."
wait "$SERVER_PID"
