#!/usr/bin/env python3
"""Admin credentials for the Igloo Kiosk web UI.

The password is stored as a PBKDF2-SHA256 hash in AUTH_PATH (mode 0600).

Set or change the password (password is read from stdin):
    printf '%s' 'new-password' | sudo python3 auth.py set-password admin
"""
import base64
import hashlib
import hmac
import json
import os
import sys
from pathlib import Path

AUTH_PATH = Path(os.environ.get("IGLOO_KIOSK_AUTH", "/etc/igloo-kiosk/auth.json"))
ITERATIONS = 600_000
MIN_PASSWORD_LENGTH = 8

# Positive results are cached so that every API request does not pay for PBKDF2.
# The key includes the stored hash, so changing the password invalidates the entry.
_verified = set()


def _b64(raw):
    return base64.b64encode(raw).decode("ascii")


def hash_password(password, salt=None, iterations=ITERATIONS):
    salt = salt or os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return {"iterations": iterations, "salt": _b64(salt), "hash": _b64(digest)}


def load_record():
    try:
        return json.loads(AUTH_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def check_credentials(username, password):
    record = load_record()
    if not isinstance(record, dict):
        return False  # Fail closed when no admin account exists.
    try:
        salt = base64.b64decode(record["salt"])
        expected = base64.b64decode(record["hash"])
        iterations = int(record["iterations"])
        stored_user = str(record["username"])
    except (KeyError, ValueError, TypeError):
        return False

    cache_key = hashlib.sha256(f"{username}\0{password}\0{record['hash']}".encode("utf-8")).hexdigest()
    if cache_key in _verified:
        return True

    user_ok = hmac.compare_digest(username.encode("utf-8"), stored_user.encode("utf-8"))
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    pass_ok = hmac.compare_digest(digest, expected)
    if user_ok and pass_ok:
        if len(_verified) > 1000:
            _verified.clear()
        _verified.add(cache_key)
        return True
    return False


def write_record(username, password):
    record = {"username": username, **hash_password(password)}
    AUTH_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = AUTH_PATH.with_name(AUTH_PATH.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(record, f, indent=2)
        f.write("\n")
    os.replace(tmp, AUTH_PATH)


def main(argv):
    if len(argv) != 3 or argv[1] != "set-password":
        print(__doc__.strip(), file=sys.stderr)
        return 2
    username = argv[2].strip()
    password = sys.stdin.read().rstrip("\r\n")
    if not username:
        print("error: username must not be empty", file=sys.stderr)
        return 2
    if len(password) < MIN_PASSWORD_LENGTH:
        print(f"error: password must be at least {MIN_PASSWORD_LENGTH} characters", file=sys.stderr)
        return 2
    write_record(username, password)
    print(f"Admin credentials saved to {AUTH_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
