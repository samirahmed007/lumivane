#!/usr/bin/env bash
# Production build for publishing Lumivane.
#
# - LUMIVANE_PUBLISH=1 makes next.config.ts use standalone output in .next-prod, so the build never touches
#   the .next folder that the running dev server uses.
# - The build is marked as the first process the kernel may kill if memory runs short, so the dev server survives.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

rm -rf .next-prod
echo 1000 > /proc/self/oom_score_adj 2>/dev/null || true

export LUMIVANE_PUBLISH=1
export NEXT_TELEMETRY_DISABLED=1
export NODE_OPTIONS="--max-old-space-size=${BUILD_HEAP_MB:-900}"

npx next build
