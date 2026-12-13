"""Kiosk settings: defaults, validation and atomic persistence.

Paths can be overridden with environment variables so the backend can be run
locally for development. The installer uses the defaults below.
"""
import json
import os
import re
from pathlib import Path
from urllib.parse import urlparse

CONFIG_PATH = Path(os.environ.get("IGLOO_KIOSK_CONFIG", "/etc/igloo-kiosk/config.json"))
STATE_DIR = Path(os.environ.get("IGLOO_KIOSK_STATE", "/var/lib/igloo-kiosk"))
PROFILE_DIR = STATE_DIR / "chrome-profile"
# Unique argument on every Chrome command line; used to find and stop the browser.
PROFILE_ARG = f"--user-data-dir={PROFILE_DIR}"
CHROME_BINARY = os.environ.get("IGLOO_KIOSK_CHROME", "/usr/bin/google-chrome-stable")
CHROME_PACKAGE = "google-chrome-stable"
DISPLAY_SERVICE = "igloo-kiosk-display.service"

# Git checkout the app was installed from. install.sh sets IGLOO_KIOSK_SOURCE.
SOURCE_DIR = Path(os.environ["IGLOO_KIOSK_SOURCE"]) if os.environ.get("IGLOO_KIOSK_SOURCE") else None
UPDATE_UNIT = "igloo-kiosk-update"
UPDATE_LOG = STATE_DIR / "update.log"

MAX_REFRESH_MINUTES = 7 * 24 * 60
MAX_URL_LENGTH = 2048

DEFAULTS = {
    "url": "https://example.com",
    "refresh_enabled": False,
    "refresh_interval_minutes": 60,
    "screen_schedule_enabled": False,
    "screen_off_time": "01:00",
    "screen_on_time": "07:00",
}

TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class ConfigError(ValueError):
    """Raised when submitted settings are not acceptable."""


def validate(data):
    """Return a normalized settings dict, or raise ConfigError."""
    if not isinstance(data, dict):
        raise ConfigError("Settings must be a JSON object")

    url = str(data.get("url", "")).strip()
    parsed = urlparse(url)
    if len(url) > MAX_URL_LENGTH or parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ConfigError("URL must start with http:// or https:// and include a host name")

    try:
        minutes = int(data.get("refresh_interval_minutes"))
    except (TypeError, ValueError):
        raise ConfigError("Refresh interval must be a whole number of minutes")
    if not 1 <= minutes <= MAX_REFRESH_MINUTES:
        raise ConfigError(f"Refresh interval must be between 1 and {MAX_REFRESH_MINUTES} minutes")

    screen_off = str(data.get("screen_off_time", "")).strip()
    screen_on = str(data.get("screen_on_time", "")).strip()
    if not TIME_RE.match(screen_off) or not TIME_RE.match(screen_on):
        raise ConfigError("Screen times must use 24-hour HH:MM format, for example 01:00")

    return {
        "url": url,
        "refresh_enabled": bool(data.get("refresh_enabled")),
        "refresh_interval_minutes": minutes,
        "screen_schedule_enabled": bool(data.get("screen_schedule_enabled")),
        "screen_off_time": screen_off,
        "screen_on_time": screen_on,
    }


def load():
    """Load settings from disk. Missing or invalid files fall back to defaults."""
    try:
        stored = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return dict(DEFAULTS)
    if not isinstance(stored, dict):
        return dict(DEFAULTS)
    try:
        return validate({**DEFAULTS, **stored})
    except ConfigError:
        return dict(DEFAULTS)


def save(cfg):
    """Write settings atomically. The file is world-readable so the kiosk user can read it."""
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = CONFIG_PATH.with_name(CONFIG_PATH.name + ".tmp")
    tmp.write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")
    os.chmod(tmp, 0o644)
    os.replace(tmp, CONFIG_PATH)
