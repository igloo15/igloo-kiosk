#!/bin/sh
# Started by xinit (see igloo-kiosk-display.service). Runs as root, prepares the
# X display, then hands the session to the unprivileged kiosk user, which runs
# the browser loop. When that loop exits, the X session ends and systemd
# restarts the display service.

APP_DIR=/opt/igloo-kiosk/app

# Keep the screen on and black, with no screen saver or power saving.
xset s off
xset -dpms
xset s noblank
xsetroot -solid black

# Let the kiosk user draw on this display.
xhost +SI:localuser:kiosk >/dev/null 2>&1

exec runuser -u kiosk -- env DISPLAY="$DISPLAY" HOME=/var/lib/igloo-kiosk \
    /usr/bin/python3 "$APP_DIR/backend/kiosk_session.py"
