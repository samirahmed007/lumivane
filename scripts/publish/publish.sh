#!/usr/bin/env bash
# Builds, packages, checks and uploads Lumivane to ZCode Sites.
#
#   scripts/publish/publish.sh --new --name "Lumivane" --prefix lumivane    first deploy
#   scripts/publish/publish.sh                                              later deploys
#
# Any arguments are passed to the deploy command. Exit 2 from the deploy step means the platform sign-in
# has expired: sign in again and run the same command once more.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

bash scripts/publish/build.sh
python3 scripts/publish/stage.py
node skills/site-deploy/scripts/zcode-site.mjs check .zcode-site/stage
bash scripts/publish/verify-stage.sh
node skills/site-deploy/scripts/zcode-site.mjs deploy .zcode-site/stage "$@"
