#!/usr/bin/env bash
# Sets up (or refreshes) the INDAB stream server on a Google Compute Engine VM (Debian 12).
# Used as the VM's startup script, so it runs on every boot and must stay idempotent:
#   curl -fsSL https://raw.githubusercontent.com/CrisOrtiz/indab-web-app/main/deploy/stream/setup.sh | bash
# See deploy/stream/README.md.
set -euo pipefail

APP_DIR=/opt/indab/app
REPO=https://github.com/CrisOrtiz/indab-web-app.git
META=http://metadata.google.internal/computeMetadata/v1

log() { echo "[indab-stream setup] $*"; }

# 1 GB of swap: the e2-micro has 1 GB of memory and the TypeScript build needs more.
if ! swapon --show | grep -q /swapfile; then
  log "adding swap"
  [ -f /swapfile ] || { fallocate -l 1G /swapfile; chmod 600 /swapfile; mkswap /swapfile; }
  swapon /swapfile
  grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

export DEBIAN_FRONTEND=noninteractive
if ! command -v node >/dev/null || ! node -v | grep -q '^v24\.'; then
  log "installing Node 24"
  apt-get update -y
  apt-get install -y ca-certificates curl gnupg git
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi

if ! command -v caddy >/dev/null; then
  log "installing Caddy"
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key \
    | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
    > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

id indab >/dev/null 2>&1 || useradd --system --home /opt/indab --shell /usr/sbin/nologin indab
mkdir -p /opt/indab
chown indab:indab /opt/indab

if [ ! -d "$APP_DIR/.git" ]; then
  log "cloning the repository"
  sudo -u indab git clone --depth 50 --branch main "$REPO" "$APP_DIR"
fi

install -m 755 "$APP_DIR/deploy/stream/update.sh" /usr/local/bin/indab-stream-update
install -m 644 "$APP_DIR/deploy/stream/indab-stream.service" /etc/systemd/system/
install -m 644 "$APP_DIR/deploy/stream/indab-stream-update.service" /etc/systemd/system/
install -m 644 "$APP_DIR/deploy/stream/indab-stream-update.timer" /etc/systemd/system/

# HTTPS with a free name that points at this VM's address (a-b-c-d.sslip.io), certificate from
# Let's Encrypt by Caddy. The web app's environment and CSP must name the same host.
IP=$(curl -fsS -H 'Metadata-Flavor: Google' \
  "$META/instance/network-interfaces/0/access-configs/0/external-ip")
HOST="${IP//./-}.sslip.io"
sed "s/{HOST}/$HOST/" "$APP_DIR/deploy/stream/Caddyfile" > /etc/caddy/Caddyfile
log "public address: wss://$HOST/stream"

# Builds the current main and (re)starts the server.
/usr/local/bin/indab-stream-update --force

systemctl daemon-reload
systemctl enable --now indab-stream.service indab-stream-update.timer
systemctl reload-or-restart caddy
log "done"
