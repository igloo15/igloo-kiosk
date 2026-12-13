# Igloo Kiosk

Turn a headless Debian machine into a kiosk that shows a web page in Google Chrome
on a connected monitor. Manage it from any computer on the same network.

## Features

- Web UI (React + TanStack Query + shadcn-style components) served by the kiosk
- Shows the installed Google Chrome version, checks for newer versions, and updates Chrome
- Set the page URL
- Refresh the page now, or on a schedule
- Restart the display or reboot the machine
- Starts automatically on boot (systemd)

## Install

On a fresh Debian (amd64) install with the network working:

```sh
sudo apt-get install -y git
git clone <this repository> igloo-kiosk
cd igloo-kiosk
sudo ./install.sh
```

The installer asks for the web UI user name and a password (typed twice, hidden), and
for the page to show. The URL can always be changed later in the web UI.

For a scripted install with no prompts, set the variables instead:

```sh
sudo IGLOO_KIOSK_URL=https://example.com IGLOO_ADMIN_PASSWORD='a-long-password' ./install.sh
```

Without a terminal and without `IGLOO_ADMIN_PASSWORD`, a password is generated and printed at the end.

Then open `http://<kiosk-ip>:8080` from another computer and log in.

Re-running `install.sh` updates the code and services but keeps your settings and admin password.

Change the admin password:

```sh
printf '%s' 'new-password' | sudo python3 /opt/igloo-kiosk/app/backend/auth.py set-password admin
```

## Updating the app

The web UI can update the kiosk software itself. Under **Kiosk software**, press
**Check for updates**. If new commits are found, press **Update app**. It pulls the
latest commit from the checkout, rebuilds the web UI, restarts the services, and reloads
the page.

This needs the install to come from a git clone with a remote, and the installer
records that clone's path. Installs made before this feature need `sudo ./install.sh` run
once from the clone. Keep the clone where it is: if you move or delete it, updates stop
working. The update runs as the clone's owner, so local changes in the clone can block it.

## How it fits together

| Piece | Where | What it does |
| --- | --- | --- |
| Web UI | `frontend/` | React app, built to `frontend/dist` during install |
| API server | `backend/server.py` | Python standard library only. Serves the UI and `/api`. Runs as root |
| Browser loop | `backend/kiosk_session.py` | Runs as the `kiosk` user. Starts Chrome, relaunches it on exit or refresh |
| X session | `deploy/xsession.sh` | Sets up the display (no blanking) and starts the browser loop |
| Services | `deploy/*.service` | `igloo-kiosk-web` (the API) and `igloo-kiosk-display` (X + Chrome) |
| Settings | `/etc/igloo-kiosk/config.json` | URL and refresh schedule |
| Login | `/etc/igloo-kiosk/auth.json` | PBKDF2 hash of the admin password (mode 0600) |
| Browser profile | `/var/lib/igloo-kiosk/chrome-profile` | Chrome user data |

Chrome is installed from Google's apt repository, so `apt-get install --only-upgrade`
gives you new releases. The update job restarts the browser so the new version is used.

## Development

Run the backend locally against scratch paths (it can't run systemd, apt, or Chrome here,
so those features report errors):

```sh
cd frontend && npm install && cd ..
IGLOO_KIOSK_CONFIG=./dev/config.json IGLOO_KIOSK_STATE=./dev/state \
IGLOO_KIOSK_AUTH=./dev/auth.json python3 backend/auth.py set-password admin   # enter a password on stdin
IGLOO_KIOSK_CONFIG=./dev/config.json IGLOO_KIOSK_STATE=./dev/state \
IGLOO_KIOSK_AUTH=./dev/auth.json python3 backend/server.py                    # port 8080
cd frontend && npm run dev                                                    # http://localhost:5173, proxies /api
```

## Security notes

- The web UI uses HTTP Basic auth over plain HTTP. Use it only on a trusted home or
  office network. Do not expose the port to the internet.
- The API runs as root because it installs packages, restarts services, and reboots.
- Google Chrome is published for amd64 only. The installer stops on other architectures.
