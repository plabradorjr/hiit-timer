#!/bin/bash
# Start HIIT Timer and open it in your browser. Double-click this file in Finder.
# Stop the server with Ctrl+C, or close this window.

cd "$(dirname "$0")" || exit 1

PORT="${PORT:-3200}"
URL="http://localhost:$PORT"

pause_and_exit() {
  echo
  read -r -n 1 -s -p "Press any key to close this window..."
  echo
  exit "${1:-1}"
}

# Ctrl+C while checking, installing or building: stop quietly instead of reporting a failed step.
trap 'echo; echo "Stopped."; exit 0' INT

# A Finder-launched shell can miss Node on PATH, so also check the usual install locations.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v npm >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  . "$HOME/.nvm/nvm.sh"
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js was not found. Install it from https://nodejs.org (or: brew install node), then try again."
  pause_and_exit 1
fi

# Already running? Just open it instead of starting a second server.
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  if curl -s --max-time 5 "$URL" | grep -q "HIIT Timer"; then
    echo "HIIT Timer is already running. Opening $URL"
    open "$URL"
    exit 0
  fi
  echo "Port $PORT is being used by another program. Close it, or start with a different port:"
  echo "  PORT=3201 ./start.command"
  pause_and_exit 1
fi

# First run, or package.json changed: install.
if [ ! -d node_modules/next ] || [ package.json -nt node_modules/.package-lock.json ]; then
  echo "Installing dependencies (first run)..."
  npm install || { echo "npm install failed (see above)."; pause_and_exit 1; }
fi

# No build yet, or the code changed since the last build: build.
if [ ! -f .next/BUILD_ID ] || [ -n "$(find app components lib next.config.ts package.json -newer .next/BUILD_ID -print -quit 2>/dev/null)" ]; then
  echo "Building..."
  npm run build || { echo "The build failed (see above)."; pause_and_exit 1; }
fi

# Open the browser as soon as the server answers.
(
  for _ in $(seq 1 60); do
    if curl -s -o /dev/null --max-time 5 "$URL"; then
      open "$URL"
      exit 0
    fi
    sleep 0.5
  done
) &
OPENER=$!
trap 'kill "$OPENER" 2>/dev/null' EXIT

echo "HIIT Timer on $URL (Ctrl+C or close this window to stop)"
echo
./node_modules/.bin/next start -p "$PORT" &
SERVER=$!

# On Ctrl+C Next shuts down gracefully, but it waits for every open browser connection to finish,
# and an open tab can hold one for a minute or more. Give it 2 seconds, then stop it for good.
stop_server() {
  trap '' INT TERM HUP
  kill -INT "$SERVER" 2>/dev/null   # Ctrl+C reaches Next directly; this covers closing the window.
  for _ in $(seq 1 10); do
    kill -0 "$SERVER" 2>/dev/null || break
    sleep 0.2
  done
  kill -KILL "$SERVER" 2>/dev/null
  wait "$SERVER" 2>/dev/null
  echo
  echo "HIIT Timer stopped."
  exit 0
}
trap stop_server INT TERM HUP

wait "$SERVER"
STATUS=$?
trap - INT TERM HUP

# Keep the window open if the server crashed, so the error stays readable.
if [ "$STATUS" -ne 0 ]; then
  echo
  echo "The server stopped with an error (exit $STATUS)."
  pause_and_exit "$STATUS"
fi
