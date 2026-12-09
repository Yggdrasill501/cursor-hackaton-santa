# Santa's cloud: Better Stack Cloud, Prague

> Purpose: the infrastructure that makes "the vault lives in Santa's own cloud, in Prague" literally true, and how to deploy to it and fall back from it.

## Overview

Santa's trust boundary has two parts, joined over Tailscale and a Better Stack private network:

- **Edge (laptop):** capture, perception (GLiNER + regex), the control room.
- **Santa's cloud (Better Stack Cloud, `eu-central-1a`, Prague):** `apps/api` (vault, tools, runner, executor), the vault Postgres, and `santa-models` (Ollama: Qwen2.5-VL for the letter, Llama 3.1 8B for Reindeer Co.).

Everything below already exists (provisioned through the Better Stack MCP). This spec records it, the deploy and the fallback.

## Resources

| Resource        | Type                                                     | Private IP           | Runs                                                                                          |
| --------------- | -------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------- |
| `santa-cloud`   | AM4 server, Ubuntu 26.04                                 | `10.20.0.2`          | `apps/api` as systemd unit `blinder-api` (`infra/santa-cloud/blinder-api.service`), port 4000 |
| `santa-models`  | AMD64 server (64 dedicated vCPU, CPU only), Ubuntu 26.04 | `10.20.0.3`          | Ollama on 11434: `qwen2.5vl:7b`, `llama3.1:8b`                                                |
| `santa-vault`   | PG1 managed PostgreSQL 19                                | private network only | The one database: shared tables + `vault_entries` (contracts spec)                            |
| Private network | `83aa356e…`                                              | `10.20.0.0/…`        | `santa-cloud` ↔ `santa-vault` ↔ `santa-models`                                                |
| Firewall        | `7d7957d1…`, on both servers                             | —                    | Inbound SSH only. Everything else over Tailscale or the private network.                      |

Both servers join the tailnet. The laptop reaches `apps/api` and Ollama by their Tailscale addresses.

## Wiring

| Variable (where)                   | Value on stage                                                | Dev fallback             |
| ---------------------------------- | ------------------------------------------------------------- | ------------------------ |
| `API_URL` (laptop)                 | `http://santa-cloud:4000` (Tailscale)                         | `http://localhost:4000`  |
| `NEXT_PUBLIC_API_URL` (laptop)     | same as `API_URL`                                             | `http://localhost:4000`  |
| `OLLAMA_HOST` (laptop, perception) | `santa-models`' Tailscale IP, port 11434                      | `http://localhost:11434` |
| `OLLAMA_HOST` (santa-cloud)        | `http://10.20.0.3:11434` (private network)                    | —                        |
| `DATABASE_URL` (santa-cloud)       | `santa-vault` private URI, `sslrootcert=vault-ca.pem`         | local Docker Postgres    |
| `API_WEB_ORIGINS` (santa-cloud)    | `http://localhost:3000` (the control room runs on the laptop) | same                     |

`santa-cloud`'s `/opt/blinder/.env` is created once on the server and never overwritten by the deploy. It holds the vault credentials and the model keys (`OPENAI_API_KEY`, `XAI_API_KEY`, `INTAKE_SECRET`, `VIEWER_SECRET`); the laptop's `.env` must use the same `INTAKE_SECRET` and `VIEWER_SECRET`.

## Deploy

`pnpm deploy:cloud` (`scripts/deploy-santa-cloud.sh`):

1. rsync the repo to `/opt/blinder` (no `.env`, `services`, `specs`, `node_modules`).
2. `pnpm install --filter @repo/api... --filter @repo/db...`, `pnpm db:migrate`, `pnpm db:seed`.
3. Install and restart `blinder-api`, then `curl /health`.

Before going on stage: `pnpm deploy:cloud`, then `pnpm demo:reset` against `santa-vault` (run on the server: `cd /opt/blinder && pnpm demo:reset`).

## Fallback

If the venue network can't reach Santa's cloud: point `API_URL`, `NEXT_PUBLIC_API_URL` and `OLLAMA_HOST` back to localhost, run `pnpm dev:all` and the laptop's Ollama. Say on screen that the demo runs locally. Decide by 16:30.

## Cost and teardown

| Resource       | Price (30 days) | Note                                                                                            |
| -------------- | --------------- | ----------------------------------------------------------------------------------------------- |
| `santa-models` | about $1,306    | **Monthly term.** Check whether it bills hourly or upfront, and delete it right after the demo. |
| `santa-cloud`  | about $29       | Delete after the demo.                                                                          |
| `santa-vault`  | about $58       | Delete after the demo (it holds the seeded and live vault).                                     |

## Acceptance Criteria

- [ ] From the laptop over Tailscale: `curl http://santa-cloud:4000/health` returns `{ ok: true, database: true }`.
- [ ] From the laptop: `curl <santa-models>:11434/api/tags` lists `qwen2.5vl:7b` and `llama3.1:8b`.
- [ ] From the public internet: ports 4000 and 11434 on both public IPs are closed.
- [ ] `pnpm deploy:cloud` is repeatable and leaves the server's `.env` untouched.
- [ ] The local fallback works by changing only the three variables above.

## Out of Scope

Terraform, Kubernetes, load balancers, a GPU server, backups beyond the managed default.

## Authors

- Filip Zitny: product direction and scope
- Claude: draft
