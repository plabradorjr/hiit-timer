#!/bin/bash
# Install HIIT Timer: downloads dependencies and builds the app.
# Double-click this once (or again after updating the code). Then use start.command.

cd "$(dirname "$0")" || exit 1

pause_and_exit() {
  echo
  read -r -n 1 -s -p "Press any key to close this window..."
  echo
  exit "${1:-0}"
}

# A Finder-launched shell can miss Node on PATH, so also check the usual install locations.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v npm >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  . "$HOME/.nvm/nvm.sh"
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js was not found. Install it from https://nodejs.org (or: brew install node), then try again."
  pause_and_exit 1
fi
if ! node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 20 || (a === 20 && b >= 9) ? 0 : 1)'; then
  echo "HIIT Timer needs Node 20.9 or newer (you have $(node --version)). Update Node, then try again."
  pause_and_exit 1
fi

echo "HIIT Timer · Node $(node --version)"
echo
echo "Installing dependencies..."
npm install || { echo; echo "npm install failed (see above)."; pause_and_exit 1; }
echo
echo "Building..."
npm run build || { echo; echo "The build failed (see above)."; pause_and_exit 1; }
echo
echo "Installed. Double-click start.command to open HIIT Timer."
pause_and_exit 0
