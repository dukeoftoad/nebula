#!/usr/bin/env bash
# ============================================================
# Build the Nebula hosted web-app IPK for LG webOS TVs.
#
#   ./scripts/package-webos.sh https://your-nebula-host.example
#
# Requirements (only for packaging, not for running Nebula):
#   npm i -g @webos-tools/cli     (community CLI; or LG's ares-cli)
#   webOS TV with Developer Mode enabled — see docs/WEBOS.md
# ============================================================
set -euo pipefail

URL="${1:?Usage: package-webos.sh <https://your-nebula-host>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/webos/build"
APP="$OUT/nebula-hosted-app"

command -v ares-package >/dev/null || {
  echo "ares-package not found. Install: npm i -g @webos-tools/cli" >&2
  exit 1
}

rm -rf "$OUT"; mkdir -p "$APP"
cp "$ROOT/webos/hosted-app/appinfo.json" "$APP/"
sed "s|__NEBULA_URL__|$URL|g" "$ROOT/webos/hosted-app/index.html" > "$APP/index.html"
cp "$ROOT/public/webos/icons/icon-80.png" "$APP/icon.png"
cp "$ROOT/public/webos/icons/large-icon-130.png" "$APP/largeIcon.png"

echo "Packaging hosted web app pointing at: $URL"
(cd "$OUT" && ares-package "nebula-hosted-app")
echo
echo "Done. IPK is in $OUT. Install with:"
echo "  ares-install --device <device> $(ls "$OUT"/*.ipk | head -1)"
echo "  ares-launch --device <device> com.nebula.tv"
