# Blinder

AI that works for you without knowing who you are. Cursor Hackathon Prague, 9 Dec 2026 (Santa's control room mission). Full plan: `docs/plan.md`.

## Rules that matter more than code style

- **Privacy boundary.** Anything that touches raw data stays inside Santa's trust boundary. That boundary is the laptop (edge: capture and `services/perception`) plus Santa's private cloud on Better Stack Cloud, Prague (`apps/api` with the vault and executor, and `santa-models` running Ollama, the only place the letter photo goes), joined over Tailscale. There is no audio. In dev, `apps/api` and the vault run locally. Cloud models, logs and the shared tables see tokens only. Never route raw images or real names through a cloud API without saying so on screen.
- **Token format:** `[[TYPE_N]]` (e.g. `[[CHILD_7]]`), stable per value within a run, displayed as `Child_7`.
- **Honesty.** Mock the edges (extra workshops, seeded data), keep the core real (anonymisation, agents acting on tokens, executor, several models working in parallel). Never present a script as an agent.
- **Feature freeze at 15:30.** If it is not on the demo path, it does not exist.

## Stack

Turborepo and pnpm (workspaces + catalog); Python 3.12 + uv + FastAPI in `services/perception` (local models); shared tokenised tables in the same Postgres as the vault, with the control room polling `apps/api` every second (no Supabase, no realtime); Next.js (App Router), React and Tailwind CSS 4 in `apps/web`; Postgres with Kysely in `packages/db`; shared types in `packages/contract`. TypeScript everywhere, strict.

## Layout

| Path                | What it is                                                   |
| ------------------- | ------------------------------------------------------------ |
| `apps/web`          | Next.js app. `@/*` maps to `apps/web/src/*`.                 |
| `apps/api`          | Fastify service, run with tsx. Health at `/health`.          |
| `packages/db`       | Kysely client (`db`), migrations, generated `src/schema.ts`. |
| `packages/contract` | Types shared between apps. No runtime dependencies.          |

Internal packages are named `@repo/<name>`, export TypeScript source directly (`"exports": { ".": "./src/index.ts" }`) and have no build step.

## Environment

One `.env` at the repository root, copied from `.env.example`. `apps/web/next.config.ts` and `packages/db/kysely.config.ts` load it; do not add per-app `.env` files. New variables go in `.env.example` with a comment, and in `turbo.json` `env` if a build reads them.

## Database

- `pnpm db:up` starts Postgres (docker compose), `pnpm db:migrate` applies migrations, `pnpm db:seed` inserts reference data (idempotent). `pnpm demo:reset` wipes run data and puts stock back to seed levels.
- `pnpm db:migrate:make <name>` creates a migration in `packages/db/migrations`. Write raw SQL with `sql\`...\`.execute(db)`, and always a working `down`.
- After changing the schema, run `pnpm db:codegen` and commit `packages/db/src/schema.ts`. Never edit it by hand. CI fails if it drifts.
- Bind JSON with the `jsonb()` helper; `::jsonb` breaks Kysely's parameter parsing.

## Commands

`pnpm dev:all` (db up, migrate, seed, dev), `pnpm perception:dev`, `pnpm check` (typecheck + lint + format check), `pnpm build`, `pnpm format`.

Before calling work done, run `pnpm check` and `pnpm build`.
