#!/usr/bin/env bash
# Igloo Kiosk installer for Debian (amd64). Run as root from the repository:
#   sudo ./install.sh
#
# In a terminal the installer asks for the page URL, the web UI user name, and
# the password. For a scripted run, these optional environment variables skip
# the prompts:
#   IGLOO_KIOSK_URL       page to show (default: https://example.com; change it later in the web UI)
#   IGLOO_ADMIN_USER      web UI user name (default: admin)
#   IGLOO_ADMIN_PASSWORD  web UI password (if unset without a terminal, one is generated and printed)
#   IGLOO_KIOSK_PORT      web UI port (default: 8080)
#
# Safe to re-run: application files and services are updated, while existing
# settings and the admin password are kept.
set -euo pipefail

INSTALL_DIR=/opt/igloo-kiosk
CONFIG_DIR=/etc/igloo-kiosk
STATE_DIR=/var/lib/igloo-kiosk
KIOSK_USER=kiosk
ADMIN_USER="${IGLOO_ADMIN_USER:-admin}"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KEYRING=/usr/share/keyrings/google-chrome.gpg
NODE_MIN_MAJOR=18

step() { printf '\n==> %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root: sudo ./install.sh"
[[ -r /etc/os-release ]] || die "cannot read /etc/os-release"
. /etc/os-release
[[ "${ID:-}" == "debian" ]] || die "this installer supports Debian only (found: ${ID:-unknown})"
[[ "$(dpkg --print-architecture)" == "amd64" ]] || die "Google Chrome stable is only published for amd64"
command -v systemctl >/dev/null || die "systemd is required"

export DEBIAN_FRONTEND=noninteractive

step "Installing base packages"
apt-get update
apt-get install -y --no-install-recommends \
  ca-certificates curl gnupg python3 procps util-linux \
  xinit xserver-xorg x11-xserver-utils dbus-x11 fonts-liberation matchbox-window-manager

# Vite needs a reasonably recent Node. Debian's packaged Node is used when it is new enough.
node_major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
if ! command -v node >/dev/null || [[ "$(node_major)" -lt "$NODE_MIN_MAJOR" ]]; then
  step "Installing Node.js and npm (used to build the web UI)"
  apt-get install -y --no-install-recommends nodejs npm
fi
[[ "$(node_major)" -ge "$NODE_MIN_MAJOR" ]] || die "Node.js $NODE_MIN_MAJOR or newer is required"

step "Installing Google Chrome (stable)"
curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor --yes -o "$KEYRING"
echo "deb [arch=amd64 signed-by=$KEYRING] https://dl.google.com/linux/chrome/deb/ stable main" \
  > /etc/apt/sources.list.d/google-chrome.list
apt-get update
apt-get install -y google-chrome-stable

step "Creating the kiosk user and directories"
id -u "$KIOSK_USER" >/dev/null 2>&1 || \
  useradd --system --home-dir "$STATE_DIR" --shell /usr/sbin/nologin "$KIOSK_USER"
install -d -m 0755 "$INSTALL_DIR" "$CONFIG_DIR"
install -d -m 0755 -o "$KIOSK_USER" -g "$KIOSK_USER" "$STATE_DIR" "$STATE_DIR/chrome-profile"

step "Installing application files to $INSTALL_DIR/app"
rm -rf "$INSTALL_DIR/app"
install -d -m 0755 "$INSTALL_DIR/app"
cp -r "$SRC_DIR/backend" "$SRC_DIR/deploy" "$SRC_DIR/frontend" "$INSTALL_DIR/app/"
rm -rf "$INSTALL_DIR/app/frontend/node_modules" "$INSTALL_DIR/app/frontend/dist"
chmod -R u=rwX,go=rX "$INSTALL_DIR/app"
chmod 0755 "$INSTALL_DIR/app/deploy/xsession.sh"

step "Building the web UI"
(
  cd "$INSTALL_DIR/app/frontend"
  npm ci --no-audit --no-fund
  npm run build
  rm -rf node_modules
)
[[ -f "$INSTALL_DIR/app/frontend/dist/index.html" ]] || die "web UI build did not produce dist/index.html"

step "Writing configuration"
if [[ ! -f $CONFIG_DIR/config.json ]]; then
  KIOSK_URL="${IGLOO_KIOSK_URL:-}"
  if [[ -z $KIOSK_URL && -t 0 ]]; then
    read -r -p "Page to show on the kiosk [https://example.com]: " KIOSK_URL || true
  fi
  KIOSK_URL="${KIOSK_URL:-https://example.com}"
  [[ $KIOSK_URL =~ ^https?://[^/[:space:]]+ ]] || die "the kiosk URL must start with http:// or https://"
  python3 - "$KIOSK_URL" "$CONFIG_DIR/config.json" <<'PY'
import json, sys
url, path = sys.argv[1], sys.argv[2]
with open(path, "w", encoding="utf-8") as f:
    json.dump({"url": url, "refresh_enabled": False, "refresh_interval_minutes": 60}, f, indent=2)
    f.write("\n")
PY
  chmod 0644 "$CONFIG_DIR/config.json"
  echo "created $CONFIG_DIR/config.json"
else
  echo "keeping existing $CONFIG_DIR/config.json"
fi

GENERATED_PASSWORD=""
if [[ ! -f $CONFIG_DIR/auth.json ]]; then
  ADMIN_PASSWORD="${IGLOO_ADMIN_PASSWORD:-}"
  if [[ -z $ADMIN_PASSWORD && -t 0 ]]; then
    # Interactive: ask for the user name and a password (typed twice, input hidden).
    read -r -p "Web UI user name [$ADMIN_USER]: " answer || true
    ADMIN_USER="${answer:-$ADMIN_USER}"
    while true; do
      read -r -s -p "Web UI password (at least 8 characters): " first || die "no password entered"
      echo
      if [[ ${#first} -lt 8 ]]; then
        echo "Password must be at least 8 characters. Try again."
        continue
      fi
      read -r -s -p "Type the password again: " second || die "no password entered"
      echo
      if [[ $first != "$second" ]]; then
        echo "The passwords do not match. Try again."
        continue
      fi
      ADMIN_PASSWORD="$first"
      break
    done
  elif [[ -z $ADMIN_PASSWORD ]]; then
    # Not a terminal (scripted run): generate one and print it at the end.
    ADMIN_PASSWORD="$(python3 -c 'import secrets; print(secrets.token_urlsafe(12))')"
    GENERATED_PASSWORD="$ADMIN_PASSWORD"
  fi
  printf '%s' "$ADMIN_PASSWORD" | python3 "$INSTALL_DIR/app/backend/auth.py" set-password "$ADMIN_USER"
else
  echo "keeping existing admin login in $CONFIG_DIR/auth.json"
fi

if [[ -n ${IGLOO_KIOSK_PORT:-} || ! -f $CONFIG_DIR/web.env ]]; then
  printf 'IGLOO_KIOSK_PORT=%s\n' "${IGLOO_KIOSK_PORT:-8080}" > "$CONFIG_DIR/web.env"
fi
WEB_PORT="$(sed -n 's/^IGLOO_KIOSK_PORT=//p' "$CONFIG_DIR/web.env")"

step "Installing and starting services"
install -m 0644 "$INSTALL_DIR/app/deploy/igloo-kiosk-web.service" \
  "$INSTALL_DIR/app/deploy/igloo-kiosk-display.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable igloo-kiosk-web.service igloo-kiosk-display.service
systemctl restart igloo-kiosk-web.service
systemctl restart igloo-kiosk-display.service

IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
step "Done"
echo "Open the management UI from another computer:"
echo "    http://${IP:-<kiosk-ip>}:${WEB_PORT}"
echo "Username: $ADMIN_USER"
if [[ -n $GENERATED_PASSWORD ]]; then
  echo "Password: $GENERATED_PASSWORD"
  echo "(generated; change it with: printf '%s' 'new-password' | sudo python3 $INSTALL_DIR/app/backend/auth.py set-password $ADMIN_USER)"
fi
echo
echo "The kiosk display starts on the monitor now and on every boot."
echo "If no monitor is attached, the display service keeps retrying every 5 seconds."
