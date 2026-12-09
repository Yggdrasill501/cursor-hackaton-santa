# Blinder: Cursor Hackathon Prague plan

> **AI that works for you without knowing who you are.**
> Logo: an elf-drone (quadcopter with a pointy hat and ears), blindfolded.

**Event:** Wed 9 Dec 2026 · IP Fabric office, Prague · kickoff 10:30 · presentations 17:00–18:00 · one-minute pitch, no Q&A
**Mission:** 🎅 Santa's control room (visibility and monitoring). The organisation graph covers 💡 Untangle the lights, and the shortage alert covers 🔔 Jingle alerts.
**Judges:** IP Fabric (network visibility and mapping) and Better Stack (monitoring). The control room is the main screen.

---

## 1. The pitch (60 s)

One minute is about 140 spoken words. Each screen shows its **cue word** in the corner.

| Time    | Cue          | On screen                                                         | Say                                                                                                                                                                                                                                                                                  |
| ------- | ------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0–10 s  | **ELVES**    | Animated clip: elf-drone spying on kids before Christmas          | "Santa just laid off most of his elves. Drones watch the kids and read their letters. Agents do the rest."                                                                                                                                                                           |
| 10–20 s | **2026**     | Blinder logo + one-liner                                          | "But AI workers are so early 2026: everyone has them, nobody trusts them with their data. HTTPS made it possible to type your card number into a website you don't trust. We make it possible to give an AI a job without giving it your data."                                      |
| 20–45 s | **WATCH**    | Live demo (section 2)                                             | "Watch. The drone reads this letter. Peter Theil, age 7, becomes Child_7, and his real name stays in Santa's own cloud. Six organisations, four models, all working blind. Grok wrote this card for a kid it has never heard of. Left: what Grok saw. Right: what's under the tree." |
| 45–52 s | **CLINIC**   | Trust-boundary slide (section 3)                                  | "Swap the drone for a doctor's phone and the letter for a referral, and that's a clinic. It runs inside your walls."                                                                                                                                                                 |
| 52–60 s | **PALANTIR** | Final slide with the core sentence; silent cartoon Žižek peeks up | "Santa finally outsourced to the cheapest labour on Earth. It works 24/7, never unionises, and has no idea whose kids it works for. And if anyone from Palantir is here, I'm ready to sell."                                                                                         |

If it runs long, cut "everyone has them" from the 2026 line.

**Žižek:** a cartoon slides up from the bottom corner with CSS during the Palantir line. Silent, with no quote or voice.

**The clinic is one spoken sentence.** There is no clinic skin or theme switch in the product.

---

## 2. Demo flow (the happy path)

One letter starts a blind supply chain across six organisations. The work runs in four parallel lanes on four models, so "any model" shows up without a separate model switch.

| #   | Beat                | What happens                                                                                                                                                                                                                                                                              | Control room shows                                                                                                                  |
| --- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0   | **Drone**           | The phone (the elf-drone) photographs the letter and uploads it to the laptop. Scan it during the opening lines: reading takes 30–60 s.                                                                                                                                                   | "Drone capture received"                                                                                                            |
| 1   | **Blind**           | Qwen2.5-VL (on `santa-models`, inside Santa's walls) and the anonymiser turn "Peter Theil … west st. NY … Love, Peter" into `Child_7`, `Address_1`, `City_5`, and the sign-off "Peter" into the same `Child_7`. The town is generalised to delivery zone `US-East`. The photo is deleted. | Raw → tokens animation, "raw data deleted" tick                                                                                     |
| 2   | **Naughty or nice** | The Santa HQ agent (GPT-6.2 Sol) judges the tokenised transcript: `Child_7` was nice, apart from a little talk about the Antichrist, so **NICE**. It creates the order: robotic toy army, ages 6–8.                                                                                       | Verdict with reasoning, tokens only                                                                                                 |
| 3   | **Four lanes**      | Four organisations work in parallel (table below).                                                                                                                                                                                                                                        | The organisation graph lights up; the alert "Workshop Prague is out of robotic toy armies" fires and resolves                       |
| 4   | **Grok screen**     | The contractor's card goes through the executor.                                                                                                                                                                                                                                          | Split view: "What Grok saw" vs "What's under the tree"                                                                              |
| 5   | **Last mile**       | The executor (plain code, no model) detokenises: the card prints with "Peter Theil", the stock moves, and the route's last hop resolves to the real address.                                                                                                                              | Event row "Executor, no model"                                                                                                      |
| 6   | **Under the tree**  | The gift appears under a Christmas tree. Santa's logged-in view shows the tag "Peter Theil: robotic toy army"; the AI side only ever saw `Child_7`.                                                                                                                                       | Tree view + stat card: **6 organisations · 4 models · 12 actions · 0 names seen**. Label: **Workers: swappable. Data: never seen.** |

### The four lanes

| Lane            | Organisation                        | Model                | What it does on tokens                                                                                                                        |
| --------------- | ----------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Stock           | Workshop Prague, Workshop Rovaniemi | GPT-6.2 Sol          | Prague has 0 robot armies and Rovaniemi has 3. The two workshops pool stock blind; Rovaniemi sends one, and Prague reserves it for `Child_7`. |
| Personalisation | Card contractor (external company)  | **Grok**             | Writes the gift card: "Dear [[CHILD_7]], the elves tell me you were nice this year, even with all that talk about the Antichrist…"            |
| Logistics       | Reindeer Co.                        | Llama 3.1 8B (local) | Plans the route to zone `US-East`, 24 Dec night. It gets a zone, never an address.                                                            |
| Back office     | Mrs Claus Finance                   | GPT-6 Luna           | Books the cost and records "toy passed safety check", proving it without revealing who the toy is for.                                        |

### Rules for the demo

- **Lanes run in parallel.** Four sequential agent loops would blow the 25 seconds. Rehearse with a stopwatch.
- **Grok is a guest.** If it's slow or down, that lane falls back to GPT-6.2 Sol and the event log labels it honestly.
- **Background traffic is real.** Before the pitch, run about 10 seeded letters (text input, no perception) through the same pipeline on GPT-6 Luna. The control room shows them as traffic, with the live letter highlighted.
- **Real names never touch the shared tables.** The control room runs on the laptop as Santa's logged-in viewer. The real-value column, the tree tag and the printed card are fetched from the vault in Santa's cloud through `reveal` (over Tailscale), never stored in shared tables.
- **Fallback:** a pre-recorded video of the whole demo.

### What's real and what's simulated

- **Real:** perception and anonymisation, the vault, every agent decision and tool call on tokens, the Grok card and the executor.
- **Simulated:** stock levels (seeded), the route map, and the physical delivery.

---

## 3. Product structure

1. **Inputs:** the elf-drone (camera + mic) in the demo; in real life Gmail, Drive, clinic systems, stock databases.
2. **Blinder core,** inside the customer's trust boundary (own cloud tenant, on-prem box, or confidential VM):
   - **Anonymiser:** local models turn raw data into tokens.
   - **Vault:** token ↔ real identity.
   - **Auth and permissions:** who may see real names.
3. **Gateway:** one MCP server / API. Any AI connects here (GPT, Claude, Grok, local Llama, anyone's agent). The AI sees tokens only.
4. **Executor:** plain code, no model. Turns the AI's tool calls back into real actions. The only step that sees real data is deterministic.
5. **Viewer / control room:** logged-in humans see real names, re-identified through the vault per their permissions. The AI never does.

```mermaid
flowchart LR
  subgraph SRC[Real data]
    D[Elf-drone<br/>camera + mic]
    G[Gmail / Drive]
    C[Business systems / stock DB]
  end

  subgraph TB[Customer trust boundary: own cloud tenant / on-prem / confidential VM]
    A[Anonymiser<br/>local models]
    V[(Vault<br/>token to real)]
    AU[Auth and permissions]
    E[Executor<br/>plain code, no model]
    UI[Viewer / control room<br/>real names for humans]
  end

  GW{{Gateway<br/>one MCP / API<br/>tokens only}}

  subgraph AI[Any AI: sees tokens only]
    CL[GPT]
    GR[Grok]
    LL[Local Llama]
    GB[Anyone's agent]
  end

  D --> A
  G --> A
  C --> A
  A --> V
  A -- tokens --> GW
  GW <--> CL
  GW <--> GR
  GW <--> LL
  GW <--> GB
  GW -- tool calls with tokens --> E
  E <--> V
  E -- real actions --> C
  V --> UI
  AU --> UI
```

Trust-boundary slide (shown during the CLINIC line). In the demo, "your walls" is real: the laptop as the edge device plus Santa's private cloud on Better Stack Cloud, Prague. The slide also lists AWS / GCP / Azure / on-prem as other places the same box can live.

```
  REAL DATA          ┊  YOUR WALLS                                                  ┊  ANY AI
                     ┊                                                              ┊
                     ┊  Edge (laptop)          Santa's cloud (Better Stack, Prague) ┊
  drone, Gmail, ────►┊  Anonymiser ──Tailscale──► Vault ◄── Executor ──► real acts  ┊
  business systems   ┊                            │                                 ┊
                     ┊                         Viewer (humans see real names)       ┊
                     ┊               tokens only ──► Gateway (MCP/API) ◄────────────┼──► GPT / Grok / Llama
```

---

## 4. Hackathon build

Rule: **anything touching raw data stays inside Santa's trust boundary; anything that only sees tokens can run anywhere.** The boundary has two parts, joined over Tailscale:

- **Edge (laptop):** capture, perception (GLiNER + regex), control room. The letter photo goes only to `santa-models`, inside Santa's walls.
- **Santa's cloud (Better Stack Cloud, Prague):** `apps/api` (vault, agent tools, agent runner, executor) and the vault Postgres. Real names live here.

In dev everything runs on the laptop. Deploying to Santa's cloud is a change of `API_URL` and `DATABASE_URL`, so the local setup stays as the fallback.

```mermaid
sequenceDiagram
  participant P as Phone = elf-drone
  participant PR as Perception (laptop, FastAPI)
  participant API as apps/api (Better Stack, Prague): vault + agent tools + executor
  participant AG as Agents (GPT-6.2 Sol, GPT-6 Luna, Grok, Llama)
  participant CR as Control room (laptop, projector)

  P->>PR: one letter photo (Tailscale Funnel, drone code)
  PR->>PR: Qwen2.5-VL on santa-models reads the letter, GLiNER + regex find entities, photo deleted
  PR->>API: detected entities + text (Tailscale)
  API->>API: vault stores Peter Theil → CHILD_7, west st. → ADDRESS_1 (New York is CITY_5)
  API->>API: shared tables get the tokenised request (CHILD_7, age 6-8, robotic toy army, zone US-East)
  AG->>API: tool calls with tokens (verdict, stock, card, route, ledger)
  API->>API: events rows, task outputs, transfers
  API->>API: executor detokenises card, address, reply
  CR->>API: polls graph, alert, event log every second (tokens only)
  CR->>API: reveal(token) for the real-value column and tree tag (Tailscale)
```

### Components

| Layer         | Hackathon version                                                                                                                                                                                         | Runs           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Capture       | Static page served by the perception service, opened on the phone through Tailscale Funnel. "Scan letter" grabs one frame from the live viewfinder. No audio.                                             | Phone          |
| Perception    | FastAPI in `services/perception`: faster-whisper large-v3-turbo, Qwen2.5-VL 7B via Ollama, GLiNER `urchade/gliner_multi_pii-v1` + regex. Models load once at startup. Raw files deleted after processing. | Laptop         |
| Vault         | Better Stack managed PostgreSQL (Prague), private network only, owned by `apps/api`. Dev: local Postgres (Docker).                                                                                        | Santa's cloud  |
| Agent tools   | `apps/api`: tool endpoints, each writes an `events` row                                                                                                                                                   | Santa's cloud  |
| Agent runner  | `apps/api`: HQ agent, then four lanes in parallel. The Llama lane calls Ollama on the laptop over Tailscale.                                                                                              | Santa's cloud  |
| Executor      | `apps/api`: plain TypeScript, detokenise → act → re-tokenise results                                                                                                                                      | Santa's cloud  |
| Shared tables | Same Postgres as the vault, owned by `apps/api`: organisations, stock, requests, transfers, tasks, alerts, events. Tokens only. The control room polls `apps/api` every second.                           | Santa's cloud  |
| Agents        | GPT-6.2 Sol (HQ, workshops), GPT-6 Luna (finance, background traffic), Grok (card contractor), Llama 3.1 8B via Ollama (Reindeer Co., on `santa-models`)                                                  | Cloud / laptop |
| Control room  | `apps/web` on the laptop, fullscreen on the projector. Spec: `specs/control-room-design/FEATURE_SPEC.draft.md`                                                                                            | Laptop         |
| Observability | Ship `events` to Better Stack logs + an uptime monitor on the capture endpoint. "Even our logs are blind."                                                                                                | Better Stack   |

### Data model

Full schema and seed: `specs/contracts/FEATURE_SPEC.draft.md`. Shared tables (tokens only, same Postgres as the vault):

- `organisations(id, name, kind)`: Santa HQ, Workshop Prague, Workshop Rovaniemi, Card contractor, Reindeer Co., Mrs Claus Finance
- `items(id, name, attrs jsonb)`
- `stock(org_id, item_id, qty)`
- `requests(id, subject_token, item_id, attrs jsonb, zone, verdict, status)`
- `transfers(id, from_org, to_org, item_id, qty, status)`
- `tasks(id, request_id, lane, org_id, model, status, output jsonb)`: one row per lane; `output` holds the tokenised card, route or ledger entry
- `events(id, ts, org_id, agent, model, saw_text, action, args jsonb, result jsonb)`

Vault only (Santa's cloud; local Postgres in dev):

- `vault_entries(token, type, real_value, created_at)`

### Contracts to lock first (10:30–11:15)

**Token format:** `[[TYPE_N]]`, e.g. `[[CHILD_7]]`, `[[CITY_2]]`. Stable per value within a run. Displayed as `Child_7`.

**Vault interface (`apps/api`):**

- `tokenize(value, type) -> token`
- `anonymize(text, entities) -> { text_with_tokens, tokens[] }`
- `detokenize(text) -> text` (executor and viewer only)
- `reveal(token, viewer) -> value | denied` (permission check)

**Agent tools (all arguments are tokens or non-personal):**

| Lane            | Tools                                                                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HQ              | `get_request(request_id)`, `set_verdict(subject_token, verdict, reason)`, `create_order(request_id, item_id)`                                                 |
| Stock           | `check_stock(org_id, item_query)`, `propose_transfer(from_org, to_org, item_id, qty)`, `accept_transfer(transfer_id)`, `reserve_item(subject_token, item_id)` |
| Personalisation | `write_card(request_id, text_with_tokens)`                                                                                                                    |
| Logistics       | `plan_route(request_id, zone, window)`                                                                                                                        |
| Back office     | `book_cost(request_id, amount)`, `record_check(request_id, check, passed)`                                                                                    |
| Executor        | `deliver(request_id)`: moves the stock, marks the gift under the tree; real values only on the viewer read                                                    |

Every tool call writes an `events` row automatically.

### Phone → laptop link

- Tailscale Funnel exposes only the perception service: `tailscale funnel --bg 8000`, off with `tailscale funnel reset`, check with `tailscale funnel status`.
- The capture page is served from the same origin, so no CORS and raw data never touches Vercel.
- The page sends a shared secret header (`CAPTURE_SECRET`); the service rejects anything without it.
- Ollama listens only on localhost and the laptop's Tailscale address, never on the public internet.

### Santa's cloud (Better Stack Cloud)

Provisioned through the Better Stack MCP server (`https://mcp.betterstack.com?toolsets=cloud`), in eu-central-1 (Prague).

| Resource              | What                                                                                                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server `santa-cloud`  | Small server (AM2-class), Ubuntu, Docker. Runs `apps/api`. Joins the tailnet as `santa-cloud`.                                                                                    |
| Managed PostgreSQL    | The vault. Attached to a private network with the server only.                                                                                                                    |
| Private network       | Server ↔ PostgreSQL.                                                                                                                                                              |
| Firewall              | Inbound: SSH from your IP only. Everything else goes through Tailscale. No public HTTP.                                                                                           |
| Logs source           | `events` rows (tokens only) shipped from `apps/api`.                                                                                                                              |
| Uptime monitor        | The perception service's public Funnel URL `/health` (the only public endpoint). `santa-cloud` itself stays private; its server metrics come built in.                            |
| GPU server (fallback) | Only if the laptop is too slow for Qwen2.5-VL: Ollama on a Better Stack GPU server inside the tailnet, so the raw letter still stays inside Santa's walls. Check the price first. |

Stage line: "The vault lives in Santa's own cloud, in Prague. Not with any AI company."

---

## 5. Models and budget

| Credit           | Use                                                                          |
| ---------------- | ---------------------------------------------------------------------------- |
| OpenAI ~$50      | HQ and workshop agents (GPT-6.2 Sol), finance and traffic (GPT-6 Luna)       |
| xAI (Grok) ~$50  | Card contractor lane via the xAI API. Fallback: GPT-6.2 Sol.                 |
| Anthropic        | Not on the demo path (kept for development)                                  |
| ElevenLabs ~$100 | Not on the demo path (the spoken reply contains the real name)               |
| Better Stack     | Santa's cloud: one small server + managed PostgreSQL for a day, logs, uptime |
| Local            | Qwen2.5-VL 7B and Llama 3.1 8B (santa-models), GLiNER (laptop)               |

Downloads: `pnpm models` (see `scripts/models.sh`).

---

## 6. Day plan

| Time        | What                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| 10:30–11:15 | Lock the contracts above + seed data (six organisations, robot armies, Prague at 0)                  |
| 11:15–14:00 | Fan out, one agent per module with its own tests (list below). Provision Santa's cloud in parallel.  |
| 14:00–15:30 | Deploy `apps/api` to Santa's cloud, integrate the happy path on one button                           |
| 15:30       | **Feature freeze.** If it's not on the demo path, it doesn't exist.                                  |
| 15:30–17:00 | Polish, record the backup video, test on venue wifi and mobile data, say the pitch out loud 5+ times |

Fan-out modules:

1. Capture page + Tailscale Funnel + shared secret
2. Perception service (Qwen-VL, GLiNER + regex)
3. Vault + anonymise/reveal in `apps/api`
4. Agent runner + tool layer, four lanes in parallel, four models
5. Executor (`deliver`) + the delivery viewer endpoint
6. Control room UI (graph, alert, event log, Grok split view, under-the-tree view, stat card)
7. Seed data + background traffic script
8. Pitch assets: drone clip, blindfolded elf-drone logo, trust-boundary slide, Žižek peek
9. Santa's cloud on Better Stack (server, managed Postgres, private network, firewall, Tailscale) + logs and uptime

**Honesty rule:** mock the edges (seeded stock, route map, delivery), keep the core real (anonymisation, agents acting on tokens, executor, several models). Never present a script as an agent.

---

## 7. Open questions

- **Laptop speed** for Qwen2.5-VL 7B. If too slow, move it to a Better Stack GPU server inside the tailnet (check the price). Last resort: cloud vision, said on screen.
- **Venue network:** if the laptop can't reach Santa's cloud reliably, switch `API_URL` and `DATABASE_URL` back to local.
- **Pre-written code:** the empty scaffold is fine; mention it if asked.
