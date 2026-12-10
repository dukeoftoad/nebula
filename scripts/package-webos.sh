#!/usr/bin/env bash
# ============================================================
# Build the self-contained Nebula webOS TV IPK for LG TVs.
#
# Bundles public/tv/* directly inside the IPK so TV UI updates
# install straight to the TV without needing a Vercel redeploy.
#
#   ./scripts/package-webos.sh https://your-nebula-host.example
#   ./scripts/package-webos.sh http://192.168.29.100:3000
# ============================================================
set -euo pipefail

URL="${1:?Usage: package-webos.sh <https://your-nebula-host>}"
URL="${URL%/}"

case "$URL" in
  https://* | http://localhost* | http://127.* | http://192.168.* | http://10.* | http://172.*) ;;
  *) echo "Use your public HTTPS Nebula URL or a local LAN http:// URL." >&2; exit 1 ;;
esac

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/webos/build"
APP="$OUT/nebula-hosted-app"

command -v ares-package >/dev/null || {
  echo "ares-package not found. Install: npm i -g @webos-tools/cli" >&2
  exit 1
}

rm -rf "$OUT"; mkdir -p "$APP"
cp "$ROOT/webos/hosted-app/appinfo.json" "$APP/"
cp "$ROOT/public/tv/app.css" "$APP/app.css"
cp "$ROOT/public/tv/app.js" "$APP/app.js"
sed \
  -e "s|__NEBULA_URL__|$URL|g" \
  -e 's|href="/tv/app.css"|href="app.css"|g' \
  -e 's|src="/tv/app.js"|src="app.js"|g' \
  "$ROOT/public/tv/index.html" > "$APP/index.html"
cp "$ROOT/public/webos/icons/icon-80.png" "$APP/icon.png"
cp "$ROOT/public/webos/icons/large-icon-130.png" "$APP/largeIcon.png"

echo "Packaging self-contained Nebula TV IPK (default API: $URL)"
(cd "$OUT" && ares-package "nebula-hosted-app")
echo
echo "Done. IPK is in $OUT. Install with:"
echo "  ares-install --device <device> $(ls "$OUT"/*.ipk | head -1)"
echo "  ares-launch --device <device> com.nebula.tv"
