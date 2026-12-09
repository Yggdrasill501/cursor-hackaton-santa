<p align="center">
  <img src="docs/readme/hero.svg" width="100%" alt="Blinder. The security layer for agents. Superintelligence that works for you without knowing who you are.">
</p>

<p align="center">
  <a href="https://github.com/Yggdrasill501/cursor-hackaton-santa/actions/workflows/ci.yml"><img alt="ci" src="https://img.shields.io/github/actions/workflow/status/Yggdrasill501/cursor-hackaton-santa/ci.yml?branch=main&style=flat-square&label=ci"></a>
  &nbsp;
  <a href="LICENSE"><img alt="Apache 2.0" src="https://img.shields.io/badge/license-Apache_2.0-informational?style=flat-square"></a>
  &nbsp;
  <a href="SECURITY.md"><img alt="security model" src="https://img.shields.io/badge/security-model-informational?style=flat-square"></a>
</p>

The platform where superintelligences collaborate. Privately.

<p align="center">
  <img src="docs/readme/score.svg" width="100%" alt="Six organisations. Four models. Zero names seen by a model, on a clean run.">
</p>

HTTPS made it reasonable to type a card number into a website you do not trust. The site still got paid. A layer underneath meant the network never saw the card. Blinder is that layer for agents. You can hand a model the job. You do not hand it the person.

> Built at Cursor Hackathon Prague, 9 December 2026. The anonymiser, the vault, the agents and the executor are real. Stock levels are seeded. The boundary is written down in [SECURITY.md](SECURITY.md).

## The pitch

Santa's payroll is a million elves. They get sick, they won't work the night shift, and sometimes their morals get in the way. He lays them off and replaces them with drones.

A drone for every child. It watches the room and reads the letter. The letter goes into Santa's private cloud, where local models read it, and the real names never leave. Peter Theil becomes `Child_7`. The naughty list stays in the vault. Then the bots do the work: six organisations, four models, in parallel, and none of them can tell whose gift it is. Grok writes the card for a child it has never heard of.

The same shape is a bank, a hospital, a government, a law firm. Anywhere that would never let Grok near the file, and still wants the work done. Swap the drone for a doctor's phone and the letter for a referral, and the same box is a clinic. It runs inside your walls.

Workers are swappable. The data is never seen.

## One letter

<p align="center">
  <img src="docs/readme/letter.jpg" width="100%" alt="The handwritten page names Peter Theil, west st., NY. What leaves the walls is [[CHILD_7]], [[ADDRESS_1]], [[CITY_5]]. The sign-off Peter is the same token.">
</p>

The sign-off "Peter" is the same token as "Peter Theil". A first name is not a way out. The city becomes a token, and the route is planned against a zone, `US-East`, so the logistics model never holds a street. The photo is deleted after the local model has read it. There is no audio.

`[[CHILD_7]]` is stable for the length of a run and useless outside it. On screen it is written `Child_7`. The exact string the pipeline emits is pinned in [`apps/api/src/test/fixtures.ts`](apps/api/src/test/fixtures.ts).

## The boundary

<p align="center">
  <img src="docs/readme/boundary.svg" width="100%" alt="The drone sends one photo into your walls. Local models tokenise it and delete the photo. Any model outside receives [[CHILD_7]]. Llama stays inside.">
</p>

In the demo, the walls are a laptop plus a private cloud in Prague, joined over Tailscale. The same box can sit in a tenant you own, on hardware you rack, or on the laptop in front of you. In development it is just the laptop.

Local models sit inside the walls. They are the anonymiser. Qwen2.5-VL reads the photograph there. GLiNER finds the names there. Llama plans a route from a zone, there. GPT and Grok are outside, and they receive tokens.

|                     | Photo               | Real name                  | Token       | Vault |
| ------------------- | ------------------- | -------------------------- | ----------- | ----- |
| Drone               | captures one        | —                          | —           | —     |
| Perception, on-wall | reads, then deletes | finds the spans            | mints them  | —     |
| Vault               | —                   | stores them                | stores them | yes   |
| Shared tables       | —                   | —                          | yes         | —     |
| Cloud models        | —                   | —                          | yes         | —     |
| Executor            | —                   | at delivery only           | yes         | reads |
| Control room        | —                   | for the human, server-side | yes         | —     |
| Logs                | —                   | —                          | yes         | —     |

The full model, including what this repository refuses to claim, is [SECURITY.md](SECURITY.md).

### Four models, one letter

| Lane    | Who                   | Model        | What it is given                       |
| ------- | --------------------- | ------------ | -------------------------------------- |
| Verdict | Santa HQ              | GPT-6.2 Sol  | the tokenised letter                   |
| Stock   | two workshops         | GPT-6.2 Sol  | `Child_7` and a wish, never an address |
| Card    | an outside contractor | Grok         | tokens only                            |
| Route   | Reindeer Co.          | Llama 3.1 8B | the zone `US-East`                     |
| Books   | Mrs Claus Finance     | GPT-6 Luna   | a cost, and no idea who it is for      |

When a lane is slow, it falls back and the event log says which model actually ran. The control room counts `names_seen` across the shared rows. A clean run shows 0.

## Run it

Node 24, pnpm, Docker, and [uv](https://docs.astral.sh/uv/) for the perception service.

```sh
nvm use
corepack enable
pnpm install
cp .env.example .env
pnpm dev:all          # Postgres, migrations, seed, web :3000, API :4000
pnpm perception:dev   # local perception on :8000
pnpm models           # one-off: pull the local models, about 15 GB, needs Ollama
```

`pnpm demo:reset` wipes a run and puts stock back to the seed. `pnpm check` is typecheck, lint and format.

Cloud keys are optional. With no key, the lanes that need one fall back and say so. A key, when you do set one, is only ever sent tokenised text.

## Repository

| Path                  | What it is                                                     |
| --------------------- | -------------------------------------------------------------- |
| `apps/web`            | The control room. Next.js. The human's view, with reveal.      |
| `apps/api`            | Vault, agent runner, tools, executor. Fastify.                 |
| `packages/db`         | Postgres, Kysely, migrations. The vault and the shared tables. |
| `packages/contract`   | Token format and the shapes both sides share.                  |
| `services/perception` | Read the letter, find the names, delete the photo. Python.     |
| `specs/`              | One spec per part of the boundary.                             |
| `docs/plan.md`        | The one-minute script, the demo flow, and the build notes.     |

This is a one-day build for a one-minute pitch. The North Pole is the scenario. The thing being demonstrated is a boundary: raw data on one side, tokens on the other, and a piece of ordinary code as the only door back.

[SECURITY.md](SECURITY.md) is the contract. [docs/plan.md](docs/plan.md) is the script. [specs/](specs/README.md) is the design of each piece.

Apache 2.0. See [LICENSE](LICENSE).
