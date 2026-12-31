#!/usr/bin/env bash
set -euo pipefail
export VITE_SUPABASE_URL=http://127.0.0.1:59999 VITE_SUPABASE_PUBLISHABLE_KEY=offline
export E2E_BASE_URL=http://127.0.0.1:8182
export PATH="$PWD/node_modules/.bin:$PATH"
tsc --noEmit
npm run build
node tests/office-database.mjs
vite --host 127.0.0.1 --port 8182 --strictPort &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for _ in {1..60}; do
  kill -0 "$pid"
  if curl -fs --noproxy '*' "$E2E_BASE_URL/" >/dev/null; then break; fi
  sleep 1
done
playwright test office.spec fee-discounts pwa-safety material-layout monitoring-regressions
