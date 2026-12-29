#!/usr/bin/env bash
# Pulls main and, if the stream server's code changed, builds it and restarts the service. Run every
# 15 minutes by indab-stream-update.timer, so a merged PR reaches the VM by itself. A failed build
# goes back to the last commit that built, and the running server is left alone.
set -euo pipefail
APP_DIR=/opt/indab/app
cd "$APP_DIR"
as_indab() { sudo -u indab -H "$@"; }

before=$(as_indab git rev-parse HEAD)
as_indab git fetch --depth 50 origin main
after=$(as_indab git rev-parse FETCH_HEAD)

if [ "${1:-}" != "--force" ]; then
  [ "$before" = "$after" ] && exit 0
  # Only functions/ and this folder matter to the server.
  if as_indab git diff --quiet "$before" "$after" -- functions deploy/stream package.json; then
    as_indab git reset --hard "$after"
    exit 0
  fi
fi

as_indab git reset --hard "$after"
if (cd functions && as_indab npm ci --no-audit --no-fund && as_indab npm run build); then
  echo "[indab-stream update] built $after"
  systemctl restart indab-stream.service || true
else
  echo "[indab-stream update] build of $after failed, going back to $before" >&2
  as_indab git reset --hard "$before"
  (cd functions && as_indab npm ci --no-audit --no-fund && as_indab npm run build) || true
  exit 1
fi
