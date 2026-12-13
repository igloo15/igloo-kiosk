#!/usr/bin/env python3
"""Kiosk browser loop. Runs inside the X session as the unprivileged kiosk user.

It starts Chrome in kiosk mode for the configured URL and launches it again
whenever it exits: after a crash, after the web UI asks for a refresh or saves
settings (which stops Chrome), or when the scheduled refresh interval elapses.
"""
import signal
import subprocess
import sys
import time
from datetime import datetime

import config

_child = None
_stopping = False


def log(message):
    print(f"{datetime.now():%Y-%m-%d %H:%M:%S} {message}", flush=True)


def chrome_command(cfg):
    return [
        config.CHROME_BINARY,
        "--kiosk",
        config.PROFILE_ARG,
        "--no-first-run",
        "--noerrdialogs",
        "--disable-infobars",
        "--disable-session-crashed-bubble",
        "--disable-translate",
        "--disable-features=TranslateUI",
        "--check-for-update-interval=31536000",
        "--password-store=basic",
        cfg["url"],
    ]


def clear_stale_profile_locks():
    """A crashed Chrome leaves singleton lock files that make new launches exit at once."""
    for name in ("SingletonLock", "SingletonSocket", "SingletonCookie"):
        try:
            (config.PROFILE_DIR / name).unlink()
        except FileNotFoundError:
            pass


def run_browser(cfg):
    global _child
    clear_stale_profile_locks()
    log(f"launching browser for {cfg['url']}")
    _child = subprocess.Popen(chrome_command(cfg))
    timeout = cfg["refresh_interval_minutes"] * 60 if cfg["refresh_enabled"] else None
    try:
        code = _child.wait(timeout=timeout)
        log(f"browser exited with status {code}")
    except subprocess.TimeoutExpired:
        log("scheduled refresh: restarting browser")
        _child.terminate()
        try:
            _child.wait(timeout=15)
        except subprocess.TimeoutExpired:
            _child.kill()
            _child.wait()
    finally:
        _child = None


def _on_signal(signum, _frame):
    global _stopping
    _stopping = True
    if _child is not None and _child.poll() is None:
        _child.terminate()


def main():
    signal.signal(signal.SIGTERM, _on_signal)
    signal.signal(signal.SIGINT, _on_signal)
    config.PROFILE_DIR.mkdir(parents=True, exist_ok=True)

    while not _stopping:
        cfg = config.load()  # Re-read every launch so saved settings take effect.
        try:
            run_browser(cfg)
        except OSError as exc:
            log(f"could not start browser ({config.CHROME_BINARY}): {exc}")
        if not _stopping:
            time.sleep(5)
    log("kiosk session stopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
