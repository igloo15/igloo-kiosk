#!/usr/bin/env bash
# Deploys the application from this checkout to /opt/igloo-kiosk/app: copies the
# files, builds the web UI, and installs the systemd units. Used by install.sh and
# by the in-app update. It does not restart services; the caller does that.
#
# The new copy is built in a staging directory and swapped in only when the build
# succeeds, so a failed build leaves the running version in place.
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR=/opt/igloo-kiosk/app
NEW_DIR="$APP_DIR.new"
OLD_DIR="$APP_DIR.old"

rm -rf "$NEW_DIR"
install -d -m 0755 "$NEW_DIR"
cp -r "$SRC_DIR/backend" "$SRC_DIR/deploy" "$SRC_DIR/frontend" "$NEW_DIR/"
rm -rf "$NEW_DIR/frontend/node_modules" "$NEW_DIR/frontend/dist"
chmod -R u=rwX,go=rX "$NEW_DIR"
chmod 0755 "$NEW_DIR/deploy/xsession.sh"

echo "Building the web UI"
(
  cd "$NEW_DIR/frontend"
  npm ci --no-audit --no-fund
  npm run build
  rm -rf node_modules
)
[[ -f $NEW_DIR/frontend/dist/index.html ]] || { echo "web UI build did not produce dist/index.html" >&2; exit 1; }

echo "Switching to the new version"
rm -rf "$OLD_DIR"
if [[ -d $APP_DIR ]]; then mv "$APP_DIR" "$OLD_DIR"; fi
mv "$NEW_DIR" "$APP_DIR"
rm -rf "$OLD_DIR"

install -m 0644 "$APP_DIR/deploy/igloo-kiosk-web.service" \
  "$APP_DIR/deploy/igloo-kiosk-display.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable igloo-kiosk-web.service igloo-kiosk-display.service
