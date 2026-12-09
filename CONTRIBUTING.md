# Contributing

Blinder is a small repository with one rule that outranks the rest.

**Raw data stays inside the walls.** A photograph, a real name, a street, an email, a phone number: none of these go to a cloud model, a log line, or a shared table. Cloud models, logs and the shared tables see tokens, `[[CHILD_7]]`. If a change needs to show a real value, it goes through the vault, and the screen should say so.

The executor is ordinary code. If you add a step that turns a token back into a person, it belongs next to the executor, it is deterministic, and it is covered by `assertNoRealValues`. Do not hide that step inside a prompt.

## Setup

```sh
nvm use
corepack enable
pnpm install
cp .env.example .env
pnpm dev:all
```

One `.env`, at the repository root. New variables go in `.env.example` with a comment saying which process reads them.

## Before you call it done

```sh
pnpm check    # typecheck, lint, format
pnpm build
```

Schema changes go through `pnpm db:migrate:make <name>`. Write the `down` as carefully as the `up`. Then `pnpm db:codegen`, and commit the generated `packages/db/src/schema.ts`. CI fails if it has drifted.

Bind JSON with the `jsonb()` helper. A `::jsonb` cast in the SQL breaks parameter parsing.

## Honesty

The edges of the demo are allowed to be fixtures: extra workshops, seeded stock, a drawn route. The core is not: anonymisation, agents acting on tokens, the executor, several models in parallel. When a model is swapped for a fallback, the event log names the model that ran. A script is not an agent.

Specs live in `specs/`. If you change a boundary, change the spec in the same commit. The security model in `SECURITY.md` has to stay true. If your change moves a real value, update that file or do not merge it.
