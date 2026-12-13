#!/usr/bin/env bash
# Started by the web UI as the transient unit igloo-kiosk-update. Running as its
# own unit means it keeps going when the web service restarts during the update.
# Pulls the latest commit, redeploys, and restarts the services. Progress goes to
# LOG; the last line is UPDATE_RESULT=ok or UPDATE_RESULT=failed.
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG=/var/lib/igloo-kiosk/update.log
OWNER="$(stat -c %U "$SRC_DIR")"

mkdir -p "$(dirname "$LOG")"
exec >>"$LOG" 2>&1

finish() {
  local rc=$?
  if [[ $rc -eq 0 ]]; then
    echo "UPDATE_RESULT=ok"
  else
    echo "UPDATE_RESULT=failed"
  fi
}
trap finish EXIT

echo "Updating from $SRC_DIR (checkout owned by $OWNER)"
# Pull as the checkout's owner, so the repository keeps its normal ownership.
runuser -u "$OWNER" -- git -C "$SRC_DIR" pull --ff-only

echo "Deploying the new version"
bash "$SRC_DIR/deploy/deploy-app.sh"

echo "Restarting services"
systemctl restart igloo-kiosk-display.service
systemctl restart igloo-kiosk-web.service
echo "Update finished"
