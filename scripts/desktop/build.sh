#!/usr/bin/env bash
# Build the Lumivane desktop installer (Windows .exe / macOS .dmg / Linux AppImage).
#
#   scripts/desktop/build.sh            # installer for the current platform
#   scripts/desktop/build.sh --dir      # unpacked app only (faster, for testing)
#
# What it does:
#   1. builds the app with Next.js in "standalone" mode (its own folder, no node_modules of the repo),
#   2. collects the runtime files (standalone server, traced dependencies, static assets, public folder),
#   3. copies the Electron shell next to them,
#   4. runs electron-builder, which produces the installer in desktop/dist.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
ROOT="$PWD"
APP="$ROOT/desktop/app"
OUT="$ROOT/desktop/dist"

MODE="installer"
[ "${1:-}" = "--dir" ] && MODE="dir"

echo "==> 1/4  Next.js standalone build"
rm -rf "$ROOT/.next-prod" "$APP"
LUMIVANE_PUBLISH=1 NEXT_TELEMETRY_DISABLED=1 npx next build

STANDALONE="$ROOT/.next-prod/standalone"
[ -f "$STANDALONE/server.js" ] || { echo "no standalone build found"; exit 1; }

echo "==> 2/4  collecting the runtime files"
mkdir -p "$APP/server"
cp -r "$STANDALONE/server.js" "$APP/server/server.js"
cp -r "$STANDALONE/package.json" "$APP/server/package.json"
rm -rf "$APP/server/node_modules"
cp -r "$STANDALONE/node_modules" "$APP/server/node_modules"
rm -rf "$APP/server/.next-prod"
cp -r "$STANDALONE/.next-prod" "$APP/server/.next-prod"
# The standalone server reads the static chunks and the public files from next to its compiled app.
mkdir -p "$APP/server/.next-prod/static"
cp -r "$ROOT/.next-prod/static/." "$APP/server/.next-prod/static/"
rm -rf "$APP/server/public"
cp -r "$ROOT/public" "$APP/server/public"
# The embedded store and the workspace need a writable folder next to the app.
mkdir -p "$APP/data"

echo "==> 3/4  Electron shell"
cp "$ROOT/desktop/main.js" "$APP/main.js"
cp "$ROOT/desktop/server.js" "$APP/server.js"
# The local connector: lets a cloud instance use this computer. electron-builder
# packages the "desktop" folder, so the script has to be next to main.js there.
cp "$ROOT/scripts/bridge.js" "$ROOT/desktop/bridge.js"
cp "$ROOT/scripts/bridge.js" "$APP/bridge.js"
mkdir -p "$APP/assets"
cp "$ROOT/desktop/assets/"* "$APP/assets/"

SIZE=$(du -sh "$APP" | cut -f1)
echo "    packaged app: $SIZE"

echo "==> 4/4  electron-builder"
cd "$ROOT/desktop"
if [ "$MODE" = "dir" ]; then
  npx electron-builder --dir
else
  npx electron-builder
fi

echo
echo "Installer ready:"
ls -1 "$OUT" 2>/dev/null || true
