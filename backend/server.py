#!/usr/bin/env python3
"""Igloo Kiosk management server.

Standard library only, so the Debian install needs nothing beyond python3.
Serves the web UI from ../frontend and a JSON API under /api. Every request
needs the admin credentials created by the installer (HTTP Basic auth).
Runs as root because it installs packages, restarts services and reboots.
"""
import base64
import json
import os
import re
import socket
import subprocess
import sys
import threading
import time
import traceback
import uuid
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

import auth
import config

VERSION = "1.0.0"
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend" / "dist"
PORT = int(os.environ.get("IGLOO_KIOSK_PORT", "8080"))
MAX_BODY = 16 * 1024
APT_ENV = dict(os.environ, DEBIAN_FRONTEND="noninteractive")
APT_OPTS = ["-y", "-o", "Dpkg::Options::=--force-confold"]
STATIC_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
}

STATE = {"chrome_checked_at": None, "app_behind": None, "app_checked_at": None}


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def now_iso():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def run(cmd, timeout=30):
    """Run a command and return (exit_code, combined output). Never raises."""
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except FileNotFoundError:
        return 127, f"{cmd[0]}: command not found"
    except subprocess.TimeoutExpired:
        return 124, f"{cmd[0]}: timed out"
    return proc.returncode, (proc.stdout + proc.stderr).strip()


# --- Chrome and browser state ------------------------------------------------

def installed_chrome_version():
    rc, out = run(["dpkg-query", "-W", "-f=${Version}", config.CHROME_PACKAGE])
    return out if rc == 0 and out else None


def candidate_chrome_version():
    """Newest version apt knows about. Only changes after apt-get update."""
    rc, out = run(["apt-cache", "policy", config.CHROME_PACKAGE])
    match = re.search(r"Candidate:\s*(\S+)", out) if rc == 0 else None
    if not match or match.group(1) == "(none)":
        return None
    return match.group(1)


def chrome_update_available(installed, candidate):
    if not installed or not candidate:
        return False
    rc, _ = run(["dpkg", "--compare-versions", installed, "lt", candidate])
    return rc == 0


def browser_running():
    rc, _ = run(["pgrep", "-f", config.PROFILE_ARG])
    return rc == 0


def restart_browser():
    """Stop the kiosk Chrome. kiosk_session.py relaunches it immediately."""
    run(["pkill", "-TERM", "-f", config.PROFILE_ARG])


def display_service_state():
    _, out = run(["systemctl", "is-active", config.DISPLAY_SERVICE])
    return out.strip() or "unknown"


def system_info():
    rc, out = run(["hostname", "-I"])
    ips = out.split() if rc == 0 else []
    uptime = None
    try:
        uptime = float(Path("/proc/uptime").read_text().split()[0])
    except (OSError, ValueError):
        pass
    return {"hostname": socket.gethostname(), "ip_addresses": ips, "uptime_seconds": uptime}


def build_status():
    installed = installed_chrome_version()
    candidate = candidate_chrome_version()
    return {
        "version": VERSION,
        "system": system_info(),
        "chrome": {
            "package": config.CHROME_PACKAGE,
            "installed": installed,
            "candidate": candidate,
            "update_available": chrome_update_available(installed, candidate),
            "checked_at": STATE["chrome_checked_at"],
        },
        "display": {
            "service": config.DISPLAY_SERVICE,
            "service_state": display_service_state(),
            "browser_running": browser_running(),
        },
        "config": config.load(),
        "app": app_status(),
    }


# --- App self-update (from the git checkout) ----------------------------------

def app_is_git():
    return config.SOURCE_DIR is not None and (config.SOURCE_DIR / ".git").exists()


def git_cmd(*args):
    """Build a git command for the checkout, run as the checkout's owner.

    This server runs as root. Running git as root would leave root-owned files
    in the checkout and break the owner's own pulls later.
    """
    _, owner = run(["stat", "-c", "%U", str(config.SOURCE_DIR)])
    return ["runuser", "-u", owner, "--", "git", "-C", str(config.SOURCE_DIR), *args]


def app_status():
    info = {
        "source": str(config.SOURCE_DIR) if config.SOURCE_DIR else None,
        "is_git": app_is_git(),
        "commit": None,
        "branch": None,
        "behind": STATE["app_behind"],
        "checked_at": STATE["app_checked_at"],
    }
    if info["is_git"]:
        rc, out = run(git_cmd("rev-parse", "--short", "HEAD"))
        info["commit"] = out if rc == 0 else None
        rc, out = run(git_cmd("rev-parse", "--abbrev-ref", "HEAD"))
        info["branch"] = out if rc == 0 else None
    return info


def job_check_app(log):
    if not app_is_git():
        log("This install is not a git checkout, so it cannot check for updates.")
        return 1
    rc = stream(git_cmd("fetch", "--quiet", "origin"), log)
    if rc != 0:
        return rc
    rc, out = run(git_cmd("rev-list", "--count", "HEAD..@{u}"))
    if rc != 0 or not out.isdigit():
        log(out or "could not compare with the upstream branch")
        return 1
    STATE["app_behind"] = int(out)
    STATE["app_checked_at"] = now_iso()
    log(f"{out} new commit(s) available" if int(out) else "Already up to date")
    return 0


def start_update():
    if not app_is_git():
        raise ApiError(400, "this install is not a git checkout, so it cannot update itself")
    if not STATE["app_behind"]:
        raise ApiError(400, "check for updates first; there is nothing new to install yet")
    _, unit_state = run(["systemctl", "is-active", config.UPDATE_UNIT])
    if unit_state.strip() in ("active", "activating"):
        raise ApiError(409, "an update is already running")
    config.UPDATE_LOG.parent.mkdir(parents=True, exist_ok=True)
    config.UPDATE_LOG.write_text("Starting update...\n", encoding="utf-8")
    rc, out = run([
        "systemd-run",
        f"--unit={config.UPDATE_UNIT}",
        "--collect",
        f"--working-directory={config.SOURCE_DIR}",
        "/bin/bash",
        str(config.SOURCE_DIR / "deploy" / "update-app.sh"),
    ])
    if rc != 0:
        raise ApiError(500, f"could not start the updater: {out}")
    STATE["app_behind"] = None  # The next check reads the new state.


def update_state():
    _, unit_state = run(["systemctl", "is-active", config.UPDATE_UNIT])
    try:
        lines = config.UPDATE_LOG.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        lines = []
    result = None
    for line in lines:
        if line.startswith("UPDATE_RESULT="):
            result = line.split("=", 1)[1]
    return {
        "running": unit_state.strip() in ("active", "activating"),
        "result": result,
        "lines": lines[-300:],
    }


# --- Background jobs (apt work can take minutes) -----------------------------

class JobRunner:
    """Runs one job at a time in a thread and keeps its output for polling."""

    def __init__(self):
        self._lock = threading.Lock()
        self._jobs = {}
        self._active = None

    def start(self, name, fn):
        with self._lock:
            if self._active is not None:
                busy = self._jobs[self._active]["name"]
                raise ApiError(409, f"'{busy}' is still running; wait for it to finish")
            job_id = uuid.uuid4().hex[:12]
            self._jobs[job_id] = {
                "id": job_id,
                "name": name,
                "status": "running",
                "exit_code": None,
                "started_at": now_iso(),
                "lines": [],
            }
            self._active = job_id
        threading.Thread(target=self._run, args=(job_id, fn), daemon=True).start()
        return job_id

    def _run(self, job_id, fn):
        job = self._jobs[job_id]

        def log(line):
            job["lines"].append(line)

        try:
            rc = fn(log)
        except Exception as exc:  # Report any failure in the job log, not just on the server.
            log(f"error: {exc}")
            rc = 1
        with self._lock:
            job["exit_code"] = rc
            job["status"] = "succeeded" if rc == 0 else "failed"
            self._active = None

    def snapshot(self, job_id):
        job = self._jobs.get(job_id)
        if job is None:
            return None
        return {**job, "lines": list(job["lines"][-300:])}


JOBS = JobRunner()


def stream(cmd, log, env=None):
    """Run a command and copy its output line by line into the job log."""
    log("$ " + " ".join(cmd))
    try:
        proc = subprocess.Popen(
            cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env, bufsize=1
        )
    except FileNotFoundError:
        log(f"{cmd[0]}: command not found")
        return 127
    for line in proc.stdout:
        log(line.rstrip())
    return proc.wait()


def job_check_chrome_updates(log):
    rc = stream(["apt-get", "update"], log, APT_ENV)
    if rc != 0:
        return rc
    STATE["chrome_checked_at"] = now_iso()
    log(f"Latest available Chrome: {candidate_chrome_version() or 'none found'}")
    return 0


def job_update_chrome(log):
    if not installed_chrome_version():
        log("Google Chrome is not installed. Run install.sh first.")
        return 1
    rc = stream(["apt-get", "update"], log, APT_ENV)
    if rc != 0:
        return rc
    rc = stream(["apt-get", "install", *APT_OPTS, "--only-upgrade", config.CHROME_PACKAGE], log, APT_ENV)
    if rc != 0:
        return rc
    STATE["chrome_checked_at"] = now_iso()
    log(f"Installed Chrome version: {installed_chrome_version()}")
    log("Restarting the kiosk browser on the new version")
    restart_browser()
    return 0


# --- HTTP handling ------------------------------------------------------------

class Handler(BaseHTTPRequestHandler):
    server_version = f"IglooKiosk/{VERSION}"

    def log_message(self, fmt, *args):
        sys.stderr.write(f"{self.address_string()} {fmt % args}\n")

    def do_GET(self):
        self._dispatch("GET")

    def do_PUT(self):
        self._dispatch("PUT")

    def do_POST(self):
        self._dispatch("POST")

    def _dispatch(self, method):
        if not self._is_authorized():
            return self._send_challenge()
        path = urlparse(self.path).path
        try:
            if method == "GET" and path.startswith("/api/"):
                return self._api_get(path)
            if method == "GET":
                return self._serve_static(path)
            if path.startswith("/api/"):
                return self._api_write(method, path)
            raise ApiError(405, "method not allowed")
        except config.ConfigError as exc:
            self._json(400, {"error": str(exc)})
        except ApiError as exc:
            self._json(exc.status, {"error": str(exc)})
        except Exception as exc:
            traceback.print_exc()
            self._json(500, {"error": f"internal error: {exc}"})

    def _is_authorized(self):
        header = self.headers.get("Authorization", "")
        if not header.startswith("Basic "):
            return False
        try:
            decoded = base64.b64decode(header[6:]).decode("utf-8")
        except (ValueError, UnicodeDecodeError):
            return False
        username, sep, password = decoded.partition(":")
        return bool(sep) and auth.check_credentials(username, password)

    def _api_get(self, path):
        if path == "/api/status":
            return self._json(200, build_status())
        if path == "/api/config":
            return self._json(200, config.load())
        if path == "/api/app/update":
            return self._json(200, update_state())
        if path.startswith("/api/jobs/"):
            snapshot = JOBS.snapshot(path.rsplit("/", 1)[-1])
            if snapshot is None:
                raise ApiError(404, "no such job")
            return self._json(200, snapshot)
        raise ApiError(404, "not found")

    def _api_write(self, method, path):
        if method == "PUT" and path == "/api/config":
            cfg = config.validate(self._read_json())
            config.save(cfg)
            restart_browser()  # Apply the new URL and refresh schedule now.
            return self._json(200, cfg)

        if method != "POST":
            raise ApiError(405, "method not allowed")

        if path == "/api/display/refresh":
            restart_browser()
            return self._json(200, {"ok": True, "message": "Browser is reloading the page"})

        if path == "/api/display/restart":
            rc, out = run(["systemctl", "restart", config.DISPLAY_SERVICE], timeout=60)
            if rc != 0:
                raise ApiError(500, f"could not restart display: {out}")
            return self._json(200, {"ok": True, "message": "Display restarted"})

        if path == "/api/chrome/check":
            job_id = JOBS.start("Check for Chrome updates", job_check_chrome_updates)
            return self._json(202, {"job_id": job_id})

        if path == "/api/chrome/update":
            job_id = JOBS.start("Update Google Chrome", job_update_chrome)
            return self._json(202, {"job_id": job_id})

        if path == "/api/app/check":
            job_id = JOBS.start("Check for app updates", job_check_app)
            return self._json(202, {"job_id": job_id})

        if path == "/api/app/update":
            start_update()
            return self._json(202, {"ok": True, "message": "Update started"})

        if path == "/api/system/reboot":
            def reboot_later():
                time.sleep(2)  # Give the response time to reach the browser.
                run(["systemctl", "reboot"])

            threading.Thread(target=reboot_later, daemon=True).start()
            return self._json(202, {"ok": True, "message": "Rebooting"})

        raise ApiError(404, "not found")

    def _read_json(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise ApiError(400, "bad Content-Length")
        if length > MAX_BODY:
            raise ApiError(413, "request too large")
        raw = self.rfile.read(length) if length else b"{}"
        try:
            return json.loads(raw)
        except ValueError:
            raise ApiError(400, "request body is not valid JSON")

    def _serve_static(self, path):
        rel = "index.html" if path in ("/", "") else path.lstrip("/")
        target = (FRONTEND_DIR / rel).resolve()
        root = FRONTEND_DIR.resolve()
        if root not in target.parents or not target.is_file():
            raise ApiError(404, "not found")
        ctype = STATIC_TYPES.get(target.suffix, "application/octet-stream")
        self._send(200, target.read_bytes(), ctype)

    def _send_challenge(self):
        self.send_response(401)
        self.send_header("WWW-Authenticate", 'Basic realm="Igloo Kiosk", charset="UTF-8"')
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _json(self, status, payload):
        self._send(status, json.dumps(payload).encode("utf-8"), "application/json")

    def _send(self, status, body, ctype):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main():
    server = Server(("0.0.0.0", PORT), Handler)
    print(f"Igloo Kiosk {VERSION} listening on port {PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
