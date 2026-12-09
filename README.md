# Blinder

> AI that works for you without knowing who you are.

Built at Cursor Hackathon Prague (9 Dec 2026). The plan is in [`docs/plan.md`](docs/plan.md).

## Getting started

```sh
nvm use            # Node 24
corepack enable    # pnpm from packageManager
pnpm install
cp .env.example .env
pnpm dev:all       # Postgres up, migrations, then web (:3000) and API (:4000)
pnpm perception:dev  # local perception service on :8000 (Python, uv)
pnpm models        # one-off: download local models (~15 GB, needs Ollama)
```

## Repository

| Path                  | What it is                                        |
| --------------------- | ------------------------------------------------- |
| `apps/web`            | Next.js app                                       |
| `apps/api`            | Fastify API                                       |
| `packages/db`         | Postgres schema, migrations and the Kysely client |
| `packages/contract`   | Shared types                                      |
| `services/perception` | Local models (Python, uv)                         |
| `docs`                | Plan and pitch notes                              |

Stack: Turborepo and pnpm; Next.js, React and Tailwind; Postgres with Kysely; TypeScript.
