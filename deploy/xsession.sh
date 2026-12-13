#!/bin/sh
# Started by xinit (see igloo-kiosk-display.service). Runs as root, prepares the
# X display, then hands the session to the unprivileged kiosk user, which runs
# the browser loop. When that loop exits, the X session ends and systemd
# restarts the display service.

APP_DIR=/opt/igloo-kiosk/app

# Switch the connected monitor to its preferred resolution. If X starts with a
# smaller or wrong-sized mode, the browser only fills part of the screen.
OUTPUT=$(xrandr 2>/dev/null | awk '/ connected/ {print $1; exit}')
if [ -n "$OUTPUT" ]; then
    xrandr --output "$OUTPUT" --auto --primary
fi

# No screen saver, and no automatic power saving. DPMS stays enabled so the
# scheduled off/on in kiosk_session.py (xset dpms force) still works.
xset s off
xset +dpms
xset dpms 0 0 0
xset s noblank
xsetroot -solid black

# Let the kiosk user draw on this display.
xhost +SI:localuser:kiosk >/dev/null 2>&1

# Chrome's --kiosk flag asks the window manager for full screen. Without a
# window manager, Chrome keeps its default size (about half the screen), so run
# a minimal one with no title bar.
matchbox-window-manager -use_titlebar no -use_cursor no >/dev/null 2>&1 &

exec runuser -u kiosk -- env DISPLAY="$DISPLAY" HOME=/var/lib/igloo-kiosk \
    /usr/bin/python3 "$APP_DIR/backend/kiosk_session.py"
