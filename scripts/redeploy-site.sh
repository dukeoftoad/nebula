#!/usr/bin/env bash
# Rebuild and redeploy Nebula to the ZCode site (nebula-89d7.zai-ai.site).
# Run this after (re)authenticating the session — the Sites token must be valid.
set -euo pipefail
cd "$(dirname "$0")/.."

ZCODE_SITE="node /home/z/my-project/skills/site-deploy/scripts/zcode-site.mjs"

echo "== typecheck + tests =="
npm run typecheck
npm run test:run

echo "== standalone build =="
env -u POSTGRES_URL DOCKER_BUILD=1 npm run build

echo "== rebuilding deploy stage =="
rm -rf .zcode-site/stage
mkdir -p .zcode-site/stage
cp -r .next/standalone/. .zcode-site/stage/
rm -rf .zcode-site/stage/.next/static
cp -r .next/static .zcode-site/stage/.next/static
cp -r public .zcode-site/stage/public
cat > .zcode-site/stage/start.sh <<'EOF'
#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
export PORT=${PORT:-3000}
export HOSTNAME=0.0.0.0
export APP_NAME="Nebula"
export APP_PIN=456123
export APP_SECRET=b3d8452c7936364f5ef6e04c5ac84c67cd35a6f2aaf26eb80afb5e93ec201310
exec node server.js
EOF
chmod +x .zcode-site/stage/start.sh

echo "== local stage check =="
$ZCODE_SITE check .zcode-site/stage

echo "== deploying =="
$ZCODE_SITE deploy .zcode-site/stage
