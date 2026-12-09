#!/usr/bin/env bash
# Deploy apps/api and the apps/web showcase to Santa's cloud (Better Stack Cloud, Prague), apply
# migrations to the vault, and publish only the web app at https://santa-cloud.<tailnet>.ts.net (Funnel).
# Usage: pnpm deploy:cloud   (target: SANTA_CLOUD_HOST from the environment or the root .env, e.g. santa-cloud over Tailscale)
#
# The server's /opt/blinder/.env is created once on the server and never overwritten from here:
# it holds the vault credentials, which never leave Santa's cloud.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${SANTA_CLOUD_HOST:-}" ] && [ -f .env ]; then
  SANTA_CLOUD_HOST="$(grep -E '^SANTA_CLOUD_HOST=' .env | tail -1 | cut -d= -f2-)"
fi
HOST="${SANTA_CLOUD_HOST:-195.63.225.68}"
KEY="${SANTA_CLOUD_KEY:-$HOME/.ssh/santa_cloud}"
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "root@$HOST")

rsync -az --delete -e "ssh -i $KEY" \
  --exclude node_modules --exclude .git --exclude .turbo --exclude .next \
  --exclude '.env' --exclude '.env.*' --exclude services --exclude specs \
  --exclude 'vault-ca.pem' \
  ./ "root@$HOST:/opt/blinder/"

"${SSH[@]}" bash -s <<'REMOTE'
set -euo pipefail
cd /opt/blinder

if [ ! -f .env ]; then
  umask 077
  # Private network to the managed Postgres; verify-full against Better Stack's CA.
  printf 'DATABASE_URL=%s&sslrootcert=/opt/blinder/vault-ca.pem\n' "$(cat /etc/blinder/pg_uri)" > .env
  cat >> .env <<'ENV'
API_PORT=4000
# Reachable only via the private network and Tailscale: the firewall blocks every public port but SSH.
API_HOST=0.0.0.0
API_WEB_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
# Ollama on santa-gpu over the private network (or the laptop's Tailscale address as a fallback).
OLLAMA_HOST=http://10.20.0.3:11434
OPENAI_API_KEY=
XAI_API_KEY=
ENV
fi

corepack enable
# The showcase web app proxies the tokens-only read endpoints to the API on this host.
grep -q '^API_URL=' .env || echo 'API_URL=http://127.0.0.1:4000' >> .env

COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm install --frozen-lockfile --filter @repo/api... --filter @repo/db... --filter web...
pnpm db:migrate
pnpm db:seed

install -m 644 infra/santa-cloud/blinder-api.service /etc/systemd/system/blinder-api.service
systemctl daemon-reload
systemctl enable --now blinder-api
systemctl restart blinder-api
sleep 3
curl -fsS http://127.0.0.1:4000/health && echo

pnpm --filter web build
install -m 644 infra/santa-cloud/blinder-web.service /etc/systemd/system/blinder-web.service
systemctl daemon-reload
systemctl enable --now blinder-web
systemctl restart blinder-web
sleep 4
curl -fsS -o /dev/null -w 'web %{http_code}\n' http://127.0.0.1:3000/

# Only the web app is public. The API, the vault and santa-models stay on the tailnet / private network.
tailscale funnel --bg 3000 >/dev/null
tailscale funnel status || true
REMOTE
