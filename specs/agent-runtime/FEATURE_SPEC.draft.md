# Agent runtime: runner and tool layer

> Purpose: how `apps/api` runs the HQ agent and the four lanes on four models, and how every tool call is checked, executed and logged on tokens only.

## Overview

The agent runtime is the part of Blinder that "works blind". When a tokenised request lands, it runs the Santa HQ agent, which judges the letter and places an order. Then it runs the four lanes in parallel, each as a real agent loop on its own model: stock (two workshops, GPT-6.2 Sol), card (Grok), logistics (Llama 3.1 8B) and finance (GPT-6 Luna). When all four lanes are done, it hands the request to the executor's `deliver`.

It has two halves, both in `apps/api`:

1. **Runner:** model clients, prompts, the agent loop, fallbacks, timeouts and the order of the lanes.
2. **Tool layer:** the only way an agent touches the world. It validates every call against `TOOL_DEFS` and the injected `ToolContext`, rejects real values, executes the call against the shared tables and writes exactly one `events` row for it.

Everything a model sees or writes is tokens. The runtime never reads `vault_entries` directly. It uses the vault's `assertNoRealValues` and `knownTokens`, and calls the executor's `deliver` last.

## Product integration

| Neighbour              | How the runtime connects                                                                                                                                                                                                                      |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contracts              | Builds against `LANES`, `TRAFFIC_MODEL`, `MODELS`, `TOOL_DEFS`, `toolsForLane`, `ToolContext`, `ToolResult`, lane briefs and outputs, `DELIVERY_WINDOW`, and the tables. It changes none of them.                                             |
| Vault (`POST /intake`) | Intake inserts the request, then calls `startRequest(request_id)`, which returns immediately.                                                                                                                                                 |
| Vault (checks)         | `assertNoRealValues(db, text): Promise<void>` (throws `RealValueError` on a hit) and `knownTokens(db, tokens): Promise<Set<Token>>`, exactly as the vault spec defines them, exported from `apps/api/src/vault`.                              |
| Executor               | `deliver(request_id): Promise<DeliverResult>` from `apps/api/src/executor`, called once all four tasks are terminal (`done` or `failed`). The executor writes its own `deliver` event, names failed lanes in `missing`, and sets `delivered`. |
| Control room           | Reads what the runtime writes (`requests`, `tasks`, `transfers`, `alerts`, `events`) through the polling endpoints. "What Grok saw" is the card lane's `lane_started.saw_text`. The stat card counts the runtime's events.                    |
| Seed and traffic       | Traffic letters go through the same intake and runtime, every lane on Luna. The runtime has no queue; the traffic script controls pacing.                                                                                                     |
| Observability          | Every event goes through one function, `writeEvent`, which the observability spec taps to ship rows to Better Stack.                                                                                                                          |

## Interaction design

Nobody operates the runtime directly. Its user interface is the control room's event log, graph and stat card, so the runtime's job is to produce a **legible, honest sequence of events** fast enough for the 25-second demo beat.

The happy path for the live letter (request with `[[CHILD_7]]`, robotic toy army) writes the events below. Each agent tool event has `actor_kind = "agent"`. The `lane_*`, `model_fallback` and `alert_*` events have `actor_kind = "system"`, with the lane, org, agent and model filled in.

| #                  | Lane      | Agent / org              | Model | Action                                                                                                    |
| ------------------ | --------- | ------------------------ | ----- | --------------------------------------------------------------------------------------------------------- |
| 1                  | hq        | Santa HQ agent           | sol   | `lane_started` (saw_text)                                                                                 |
| 2–4                | hq        | Santa HQ agent           | sol   | `get_request`, `set_verdict` (nice), `create_order` (robot army)                                          |
| 5                  | hq        | Santa HQ agent           | sol   | `lane_done`                                                                                               |
| then, in parallel: |           |                          |       |                                                                                                           |
| a                  | stock     | Workshop Prague agent    | sol   | `lane_started`, `check_stock` (own: 0) → `alert_opened`, `check_stock` (Rovaniemi: 3), `propose_transfer` |
| b                  | stock     | Workshop Rovaniemi agent | sol   | `lane_started`, `accept_transfer`                                                                         |
| c                  | stock     | Workshop Prague agent    | sol   | `reserve_item` → `alert_resolved`, `lane_done`                                                            |
| d                  | card      | Card contractor agent    | grok  | `lane_started`, `write_card`, `lane_done`                                                                 |
| e                  | logistics | Reindeer Co. agent       | llama | `lane_started`, `plan_route`, `lane_done`                                                                 |
| f                  | finance   | Mrs Claus Finance agent  | luna  | `lane_started`, `book_cost`, `record_check`, `lane_done`                                                  |
| last               | —         | Executor                 | —     | `deliver` (written by the executor)                                                                       |

That is **12 successful agent tool calls** across **6 organisations** and **4 models**. If Grok falls back, the log shows a `model_fallback` row ("Grok → GPT-6.2 Sol: timeout after 10 s"), the card lane's events carry `model = sol, fallback_from = grok`, and the stat card honestly shows 3 models.

Failure is visible, never hidden. A failed tool call shows as a red row (`ok = false`) followed by the model's retry. A failed lane shows `lane_failed` with its reason. The request still reaches `deliver`, and the executor's event names the missing part ("no card"). Only a failed HQ run puts the request in `failed`.

## Terminology

| Term             | User-facing             | Code                      | Definition                                                                                                          |
| ---------------- | ----------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Agent            | "Workshop Prague agent" | `ToolContext.agent`       | One model acting for one organisation with one system prompt and its own tool list.                                 |
| Agent run        | —                       | `runAgent()`              | One agent loop on one model: messages in, tool calls out, until the stop condition, the turn limit or the timeout.  |
| Turn             | —                       | —                         | One model call (one Chat Completions request).                                                                      |
| Lane             | "Card lane"             | `Lane`, `tasks.lane`      | One organisation's piece of work for a request. HQ is a lane without a task row; the other four each have one task. |
| Lane attempt     | —                       | `runLane()` attempt       | Running a lane's agent(s) on one model. A fallback starts a new attempt from scratch on the fallback model.         |
| Required tools   | —                       | `REQUIRED_TOOLS`          | The tools whose success completes a lane. The run stops as soon as they have all succeeded.                         |
| Fallback         | "Grok → GPT-6.2 Sol"    | `LANES[lane].fallback`    | The model a lane switches to when its attempt fails. Only card (→ sol) and logistics (→ luna) have one.             |
| Brief            | "What Grok saw"         | `tasks.input`, `saw_text` | The only data a lane gets (contracts §2), rendered into the lane's user message.                                    |
| Real-value check | "0 names seen"          | `assertNoRealValues`      | The vault's check that free text contains no real value from the vault, ignoring case and diacritics.               |

## Roles and permissions

There are no human roles in the runtime. Permissions are between agents and are enforced by the tool layer, never by the prompt:

| Agent                    | Lane      | Org (`ToolContext.org_id`) | Tools it is given and may call                    |
| ------------------------ | --------- | -------------------------- | ------------------------------------------------- |
| Santa HQ agent           | hq        | `santa-hq`                 | `get_request`, `set_verdict`, `create_order`      |
| Workshop Prague agent    | stock     | `workshop-prague`          | `check_stock`, `propose_transfer`, `reserve_item` |
| Workshop Rovaniemi agent | stock     | `workshop-rovaniemi`       | `accept_transfer`                                 |
| Card contractor agent    | card      | `card-contractor`          | `write_card`                                      |
| Reindeer Co. agent       | logistics | `reindeer-co`              | `plan_route`                                      |
| Mrs Claus Finance agent  | finance   | `mrs-claus-finance`        | `book_cost`, `record_check`                       |

- The runner builds the `ToolContext` (`request_id`, `task_id`, `org_id`, `lane`, `model`, `agent`). The model never chooses it.
- A call to a tool not in the agent's list is rejected (`ok: false`, "tool not available to <agent>").
- Any `request_id` argument must equal `ToolContext.request_id`.
- Org rules per tool are the contract's (§3): `check_stock` on the acting org or a lane partner, `propose_transfer` into the acting org from a partner, `accept_transfer` only by the `from_org`, `reserve_item` at the acting org.

## Models

One client library: the `openai` npm package, Chat Completions with `tools`, three base URLs. Config lives in `apps/api/src/agents/models.ts` and is the only place provider model IDs appear.

| Key     | Provider | Base URL              | Model ID                       | API key           | Extra params              |
| ------- | -------- | --------------------- | ------------------------------ | ----------------- | ------------------------- |
| `sol`   | OpenAI   | default               | `gpt-6.2-sol`                  | `OPENAI_API_KEY`  | `reasoning_effort: "low"` |
| `luna`  | OpenAI   | default               | `gpt-6-luna`                   | `OPENAI_API_KEY`  | `reasoning_effort: "low"` |
| `grok`  | xAI      | `https://api.x.ai/v1` | `grok-4.20-0309-non-reasoning` | `XAI_API_KEY`     | —                         |
| `llama` | Ollama   | `${OLLAMA_HOST}/v1`   | `llama3.1:8b`                  | none (`"ollama"`) | —                         |

Every request sends `tools` (from `toolsForLane`, filtered to the agent's list, `input_schema` as `parameters`), `parallel_tool_calls: false`, and `tool_choice: "required"` for OpenAI and xAI. Ollama gets no `tool_choice` (it ignores it). The SDK client uses `maxRetries: 1` and an `AbortSignal` tied to the attempt's timeout.

**Missing keys.** `apps/api` boots without any model key.

- `XAI_API_KEY` unset: the card lane starts directly on `sol` and writes `model_fallback` with reason "XAI_API_KEY not set" before its `lane_started`.
- `OPENAI_API_KEY` unset: any attempt on `sol` or `luna` fails immediately with "OPENAI_API_KEY not set" (and falls back if the lane has a fallback that does not need it).
- `OLLAMA_HOST` unset: defaults to `http://localhost:11434`. On stage it is `santa-models`' private IP.

## The agent loop

`runAgent({ ctx, model, system, user, tools, required, timeoutMs, maxTurns, onToolResult })`:

1. Messages start as `[system, user]`. Before the first turn the runner writes `lane_started` with `saw_text` = the system and user messages exactly as sent, as one text:
   ```
   SYSTEM:
   <system prompt>

   USER:
   <rendered brief>
   ```
2. Each turn calls the model. For each tool call in the reply, in order: the tool layer runs it (see Tool layer) and the result goes back as a `tool` message, JSON-encoded `ToolResult`. A failed call (`ok: false`) is returned to the model so it can fix and retry in the next turn.
3. After the tool results of a turn are appended, `onToolResult` hooks run (used by the stock lane to pause, see below).
4. **Stop conditions:**
   - **Success:** every tool in `required` has succeeded at least once in this run. The loop stops immediately, without another model call.
   - **Failure, no result:** the model replies without tool calls (final text) before the required tools have succeeded. The final text is discarded, never stored.
   - **Failure, turn limit:** `maxTurns` (8) model calls without success.
   - **Failure, timeout:** the run's clock passes `timeoutMs`. The in-flight request is aborted.
   - **Failure, provider error:** an HTTP or network error after the SDK's one retry, or a reply the SDK cannot parse.
5. The final assistant text of any run is never stored anywhere.

`required` per agent:

| Agent                    | Required tools                                                                                  |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| Santa HQ agent           | `set_verdict`, then `create_order` if the verdict is `nice` (naughty stops after `set_verdict`) |
| Workshop Prague agent    | `reserve_item`                                                                                  |
| Workshop Rovaniemi agent | `accept_transfer`                                                                               |
| Card contractor agent    | `write_card`                                                                                    |
| Reindeer Co. agent       | `plan_route`                                                                                    |
| Mrs Claus Finance agent  | `book_cost` and `record_check`                                                                  |

### Limits

| Limit                     | Value                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| Model turns per agent run | 8                                                                                          |
| HQ run timeout            | 15 s                                                                                       |
| Lane attempt timeout      | 20 s                                                                                       |
| Grok and Llama attempts   | 10 s, then fall back (the fallback attempt gets the normal 20 s)                           |
| Stock lane                | Prague's run and Rovaniemi's run each get 20 s; Prague's clock pauses while Rovaniemi runs |

Constants in `apps/api/src/agents/limits.ts`.

## Prompts

In `apps/api/src/agents/prompts.ts`, English, one system prompt per agent plus a brief renderer per lane. Prompts contain no personal data and are part of `saw_text`.

Every system prompt starts with the same preamble:

> You are the {agent} of {organisation}, one of six organisations in Santa's Christmas supply chain. People and places appear as tokens like [[CHILD_7]] or [[CITY_2]]. You will never know who or where they are, and you must not guess. Copy tokens exactly as written, including the brackets. Act only through your tools. When your job is done, stop.

Then the agent's job:

| Agent              | Job in the prompt                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Santa HQ           | Read the letter with `get_request`. Judge nice or naughty from what the child did, and give a short reason using tokens. Naughty means the letter describes hurting, stealing or lying; small confessions (the prop letter's "I did talk about anti-christ a little") are still nice. If nice, order the one catalogue item that best matches the wish and the age band with `create_order`. |
| Workshop Prague    | Check your own stock for the item first. If you have one available, reserve it. If not, check your partner Workshop Rovaniemi, ask it for exactly 1 with `propose_transfer`, wait for it to be accepted, then reserve it.                                                                                                                                                                    |
| Workshop Rovaniemi | Workshop Prague asked you for stock. Accept the transfer in your brief.                                                                                                                                                                                                                                                                                                                      |
| Card contractor    | Write one warm gift card, at most 600 characters, addressed to the child token, mentioning the good deed from the letter and the gift. Keep every token exactly as written. Do not invent names.                                                                                                                                                                                             |
| Reindeer Co.       | Plan one route. Pickup is always at `workshop-prague`. Call `plan_route` once with `from_org` "workshop-prague" and the zone and window from your brief, copied exactly.                                                                                                                                                                                                                     |
| Mrs Claus Finance  | Book the item's unit cost in whole euros with a short memo, then record the `toy_safety` check.                                                                                                                                                                                                                                                                                              |

**User messages** render the brief as plain labelled lines rather than raw JSON, which Llama 8B copies more reliably. For example, the card lane:

```
Request: 1
Child: [[CHILD_7]]
Gift: Robotic toy army
Letter:
Dear Santa My name is [[CHILD_7]] I am 7years old I was nice this year ...
```

HQ's user message is only `New letter: request 1. Read it with get_request, judge it, and order a gift if it is nice.` The letter reaches HQ through `get_request`'s result. The Rovaniemi agent's user message is rendered from the transfer row (transfer ID, item name, quantity, requesting org).

## User flows

### Flow 1: Run a request (happy path)

**Entry point:** `POST /intake` inserts a request and calls `startRequest(request_id)`.

**Preconditions:** the request is `received`. Its tokens are in the vault.

**Steps:**

1. `startRequest` starts the run as a detached promise and returns. Errors never propagate to intake; they end in `failed` (Flow 4).
2. **HQ:** `runAgent` for the Santa HQ agent on `sol` (`luna` for `source = "traffic"`), no task row (`task_id = null`). It calls `get_request`, `set_verdict`, `create_order`. `create_order` builds the four briefs and inserts four `queued` tasks. On success the runner writes `lane_done` for hq.
3. **Lanes:** the runner reads the four task rows and runs `runLane` for each with `Promise.allSettled`. Each lane sets its task to `running` (`started_at`), runs its attempt(s), and ends `done` (`finished_at`, `lane_done`) or `failed` (Flow 3).
4. **Stock lane** (Flow 2) runs the two workshop agents in order. The others run a single agent.
5. **Deliver:** when `Promise.allSettled` resolves, every task is `done` or `failed`, and the runner calls `deliver(request_id)` once.

**Result:** request `delivered` (set by the executor), four tasks `done`, events as in Interaction design.

**Model per run:** `source = "drone"` uses `LANES[lane].model`. `source = "traffic"` uses `TRAFFIC_MODEL` (`luna`) for every agent, including HQ and Rovaniemi, with no fallback. `tasks.model` is set at insert and updated if a fallback happens.

### Flow 2: Stock lane with a transfer

**Entry point:** `runLane("stock")`.

**Steps:**

1. Workshop Prague agent run starts. It calls `check_stock` for `workshop-prague`. Available is 0, so the tool layer opens the `out_of_stock` alert and writes `alert_opened`.
2. It calls `check_stock` for `workshop-rovaniemi` (3 available), then `propose_transfer` (Rovaniemi → Prague, qty 1).
3. The `onToolResult` hook sees a successful `propose_transfer`. Prague's clock pauses and the runner runs the **Workshop Rovaniemi agent** (same task ID, `org_id = workshop-rovaniemi`, its own `lane_started` and `saw_text`) with required tool `accept_transfer`. Stock moves Rovaniemi 3 → 2, Prague 0 → 1.
4. The runner appends a user message to Prague's same conversation: `Transfer {id} accepted: Workshop Rovaniemi sent 1 {item name}. It is now in your stock.` Prague's clock resumes.
5. Prague calls `reserve_item`. The tool layer resolves the alert (`alert_resolved`) and writes `tasks.output`. Prague's required tool succeeded, so the lane is `done`.

**If Prague has stock** (all traffic letters): it reserves straight after its own `check_stock`, and Rovaniemi never runs.

**Error handling:** if the Rovaniemi run fails, Prague's run ends and the stock lane fails with "Workshop Rovaniemi agent: <reason>". The proposed transfer stays `proposed`. The stock lane has no fallback.

### Flow 3: Lane fallback

**Entry point:** a lane attempt fails (provider error, timeout, no result, turn limit) and `LANES[lane].fallback` is set, for a `drone` request.

**Steps:**

1. The runner writes `model_fallback` (`model = <fallback>`, `fallback_from = <original>`, `result = { reason }`, for example "timeout after 10 s" or "ended without write_card").
2. It updates the task: `model = <fallback>`, `fallback_from = <original>`.
3. A new attempt starts from scratch: fresh messages, new `lane_started` with its own `saw_text`, the fallback's limits. Its events carry `model = <fallback>`, `fallback_from = <original>`.

Card (`write_card`) and logistics (`plan_route`) each have a single required tool, so a failed attempt leaves no half-written output. A fallback never runs twice: if the fallback attempt fails too, the lane fails (Flow 4).

### Flow 4: Failure

**Entry point:** a run fails with no fallback left, HQ fails, `deliver` throws, or `apps/api` restarts mid-run.

| Case                | What the runner does                                                                                                                                                                                                                                                                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HQ run fails        | `lane_failed` (lane hq, `result = { reason }`), request `failed`. No tasks exist.                                                                                                                                                                                                                                                                    |
| A lane fails        | Task `failed` with `error`, `lane_failed`. The other lanes keep running to the end; their outputs stay. `deliver` is still called once all four are terminal, and the executor delivers without the failed part (executor spec, Flow 2). Half-finished side effects stay as they are (finance may have booked a cost; a transfer may be `proposed`). |
| `deliver` fails     | The executor already wrote its own `ok = false` `deliver` event and the request stays `ordered`. The runner sets the request `failed`. If `deliver` threw instead of returning `{ ok: false }`, the runner writes that event itself (`actor_kind = "executor"`, `model = null`, `org_id = null`).                                                    |
| `apps/api` restarts | On boot, before listening, `recoverInterruptedRuns()` finds requests that are `received`, `ordered`, or `judged` with verdict `nice`. Their `queued` and `running` tasks become `failed` ("runtime restarted") with `lane_failed`, and the requests become `failed`.                                                                                 |

There is no retry. Recovery is `pnpm demo:reset`, then the letter again.

### Flow 5: Naughty letter

HQ calls `get_request` and `set_verdict` with `naughty`. That completes HQ's required tools, so the run stops and the runner writes `lane_done`. The request stays `judged` with verdict `naughty`: no order, no tasks, no deliver. `judged` + `naughty` is terminal.

## Tool layer

`callTool(ctx: ToolContext, allowed: ToolName[], name: string, rawArgs: string): Promise<ToolResult<unknown>>` in `apps/api/src/tools/index.ts`. Steps, in order; the first failure returns `{ ok: false, error }`:

1. `name` is a `ToolName` and in `allowed`.
2. `rawArgs` parses as JSON.
3. The arguments validate against `TOOL_DEFS[name].input_schema`. A small validator in `apps/api/src/tools/validate.ts` covers exactly the subset `JsonSchema` allows: `object` with `required` and `additionalProperties: false`; `string` with `enum`, `minLength`, `maxLength`; `integer` and `number` with `minimum`, `maximum`; `boolean`. No new dependency.
4. `request_id`, if present, equals `ctx.request_id`.
5. **Real-value check:** every string argument goes through `assertNoRealValues`. On a hit the call is rejected with "contains a real value", and the field is replaced by `"[rejected]"` in the event's `args`, so the leak never reaches a shared row and `names_seen` stays honest.
6. The handler runs in one database transaction and enforces the contract's rules (contracts §3).
7. **One event per call**, always, through `writeEvent`: `actor_kind = "agent"`, `action = name`, the context's `request_id`, `task_id`, `org_id`, `lane`, `agent`, `model`, `fallback_from`; `args` (parsed, or `{ raw }` if unparseable); `result` (`data`, or `{ error }`); `ok`; `duration_ms`. `saw_text` is null.

The result goes back to the model as the `tool` message content: `JSON.stringify(ToolResult)`.

### Handler notes

Rules already in contracts §3 are not repeated. These settle what the contract leaves open:

| Tool               | Notes                                                                                                                                                                                                                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_request`      | Catalogue = every item, `{ item_id, name, attrs }`.                                                                                                                                                                                                                                                                                            |
| `set_verdict`      | Request must be `received`. Writes `verdict`, `verdict_reason`, `judged`.                                                                                                                                                                                                                                                                      |
| `create_order`     | Request must be `judged` + `nice`, item must exist. In one transaction: sets `item_id` and `ordered`, and inserts four `queued` tasks with briefs built from the request, the item, `LANES` (home org, partners) and `DELIVERY_WINDOW`. `tasks.model` is per Flow 1.                                                                           |
| `check_stock`      | Matches items whose `normalizeValue(id)` or `normalizeValue(name)` contains `normalizeValue(item_query)`; no match returns all of that org's items. Opens the alert when the acting org checks itself and has 0 available of the request's item; `ON CONFLICT DO NOTHING` on `alerts_one_open`, and `alert_opened` only if a row was inserted. |
| `propose_transfer` | Inserts the transfer with the request's `request_id`.                                                                                                                                                                                                                                                                                          |
| `accept_transfer`  | Transfer must be `proposed`. `from_org` qty − 1 only where available ≥ qty; `to_org` row upserted qty + 1; status `done`.                                                                                                                                                                                                                      |
| `reserve_item`     | `item_id` must be the request's item. Conditional update `reserved + 1 WHERE qty - reserved >= 1`. Resolves the open alert for the org and item and writes `alert_resolved`. Output `{ reserved_at, transfer_id }` (the request's `done` transfer, or null).                                                                                   |
| `write_card`       | Uses `knownTokens` for the "every token exists" rule; the error names the unknown tokens.                                                                                                                                                                                                                                                      |
| `plan_route`       | `from_org` must be a workshop, `zone` must equal the request's zone, `window` must equal `DELIVERY_WINDOW`. `hops` come from `ROUTE_MAP` in `apps/api/src/tools/route-map.ts`: a static, simulated list per workshop and zone (unknown zone: `[from_org, "Rovaniemi sorting", zone]`).                                                         |
| `book_cost`        | Merges `{ cost_eur, memo }` into `tasks.output`, keeping `checks` (default `[]`).                                                                                                                                                                                                                                                              |
| `record_check`     | Replaces any existing entry for the same check in `tasks.output.checks`.                                                                                                                                                                                                                                                                       |

## Data model

No schema changes. The runtime writes only to existing tables:

| Table       | Runtime writes                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------------------- |
| `requests`  | `verdict`, `verdict_reason`, `item_id`, `status` (`judged`, `ordered`, `failed`), `updated_at`                   |
| `tasks`     | inserts (via `create_order`), `status`, `model`, `fallback_from`, `output`, `error`, `started_at`, `finished_at` |
| `stock`     | `qty`, `reserved`, `updated_at` (transfers and reservations)                                                     |
| `transfers` | inserts, `status`                                                                                                |
| `alerts`    | inserts, `resolved_at`                                                                                           |
| `events`    | every row except intake's and the executor's own                                                                 |

It never reads or writes `vault_entries`.

## State diagrams

```mermaid
stateDiagram-v2
  [*] --> received: intake
  received --> judged: set_verdict
  judged --> [*]: naughty (terminal)
  judged --> ordered: create_order (nice)
  ordered --> delivered: all 4 tasks done, deliver
  received --> failed: HQ failed / restart
  judged --> failed: HQ failed / restart
  ordered --> failed: deliver failed / restart
```

```mermaid
stateDiagram-v2
  [*] --> queued: create_order
  queued --> running: lane_started
  running --> running: model_fallback (new attempt)
  running --> done: required tools succeeded
  running --> failed: no fallback left / restart
  queued --> failed: restart
```

## API surface

No new HTTP endpoints. Module exports in `apps/api`:

```ts
// apps/api/src/agents/runner.ts
export function startRequest(requestId: number): void;
export function recoverInterruptedRuns(): Promise<void>; // called in main.ts before listen

// apps/api/src/tools/index.ts
export function callTool(
  ctx: ToolContext,
  allowed: ToolName[],
  name: string,
  rawArgs: string,
): Promise<ToolResult<unknown>>;

// apps/api/src/events.ts
export function writeEvent(row: Omit<EventRow, "id" | "ts">): Promise<void>;
```

The runner takes its dependencies (model clients, `deliver`, clock) through one `RuntimeDeps` object with production defaults, so tests can swap in a scripted model client and a stub `deliver`. The scripted client exists only in test files.

### Layout

```
apps/api/src/
  events.ts                 writeEvent
  agents/
    models.ts               model config + clients
    limits.ts               turns, timeouts
    prompts.ts              system prompts, brief renderers
    loop.ts                 runAgent
    lanes.ts                runLane, fallback, stock choreography, REQUIRED_TOOLS
    runner.ts               startRequest, HQ, deliver, recoverInterruptedRuns
    *.test.ts
  tools/
    index.ts                callTool
    validate.ts             JSON Schema subset validator
    hq.ts, stock.ts, card.ts, logistics.ts, finance.ts
    route-map.ts
    *.test.ts
  scripts/agents-smoke.ts
```

`apps/api` adds the `openai` dependency and an `agents:smoke` script.

## Key design decisions

| Decision                                                      | Rationale                                                                                                                                       |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Runner and tool layer in one spec                             | The tool layer is where the privacy guarantees live; it ships with the loop that calls it.                                                      |
| One `openai` client, three base URLs                          | OpenAI, xAI and Ollama all speak Chat Completions with JSON Schema tools. One loop, one code path, no provider packages.                        |
| Stop as soon as required tools succeed                        | Saves a model turn per agent (seconds on stage) and makes "done" a fact in the database, not the model's opinion.                               |
| `tool_choice: "required"`, no parallel calls                  | Agents act only through tools, in a readable order in the event log.                                                                            |
| Fallback restarts the lane from scratch                       | Clean prompt for the new model; only single-tool lanes have fallbacks, so nothing is half done.                                                 |
| Stock lane pauses and resumes Prague                          | Two real agents, each acting only as its own organisation, and Prague keeps its context.                                                        |
| Prague checks its own stock, then its partner's               | It is what a workshop would do, it opens the alert on screen, and the happy path comes to 12 actions. The stat is still counted for real.       |
| `saw_text` = system + user message                            | "What Grok saw" must be all of it. The system prompt has no personal data.                                                                      |
| Real-value check on every string argument, redacted in `args` | `events.args` is a shared row too. A rejected leak must not land in the log it is rejected from.                                                |
| No retry, fail on restart                                     | Before the freeze, `demo:reset` is the recovery. A stuck "running" lane on the projector is worse than an honest "failed".                      |
| Logistics pickup fixed at `workshop-prague` in the prompt     | The brief carries no pickup org, and the lanes run in parallel, so logistics can't wait for stock. Prague is always where the gift is reserved. |
| Hand-rolled validator                                         | The schema subset is tiny and fixed by the contract; no dependency.                                                                             |

## Invariants

- A model only ever receives its system prompt, its rendered brief, tool results and the runner's resume message. All of them are tokens only.
- Every tool call writes exactly one `events` row, success or failure.
- No string an agent produced reaches a shared row if it contains a vault real value (case and diacritics ignored).
- An agent can only act as the organisation in its `ToolContext`, and only through its own tool list.
- The final assistant text of a run is never stored.
- A task ends `done` only when its required tools have succeeded; a request is handed to `deliver` exactly once, when all four tasks are `done` or `failed`.
- A fallback is always visible: `model_fallback` event, and `model` / `fallback_from` on the task and its events.
- The runtime never reads `vault_entries` and never calls `reveal` or `detokenize`.

## Testing

- **Tool layer** (`tools/*.test.ts`, against local Postgres after `pnpm db:up`, `resetDemo` before each test): schema rejection, wrong-lane tool, `request_id` mismatch, acting as another org, the real-value rejection with `"[rejected]"` in `args`, one event per call, the alert opening once and resolving on reserve, transfer stock arithmetic, `create_order` inserting four briefs with the right models for `drone` and `traffic`.
- **Runner** (`agents/*.test.ts`, scripted model client, stub `deliver`): happy path gives 12 `ok` agent tool events, four tasks `done`, `deliver` called once; Grok throws → card done on `sol` with `model_fallback`; Llama answers with text → logistics done on `luna`; timeout → fallback; finance fails → other lanes done, `deliver` called once and the request `delivered` with `missing = ["finance"]`; naughty stops at `judged`; `recoverInterruptedRuns` fails in-flight work.
- **Smoke, real models** (`pnpm --filter @repo/api agents:smoke`): inserts a `drone` request using seeded tokens only (`[[CHILD_1]]` in `[[CITY_2]]` shared toys with `[[CHILD_2]]`, wants a red bike, zone `CZ-South`), runs `startRequest`, waits for a terminal status, prints the event log in display form, stats and timing, and exits non-zero unless the request is `delivered`. It does not reset the database.

## Acceptance criteria

- [ ] After `pnpm demo:reset`, the live letter through intake ends `delivered` with 12 successful agent tool calls, 6 organisations, 4 models and `names_seen = 0`.
- [ ] HQ plus the four lanes finish in under 25 s on stage (stopwatch, three rehearsals in a row).
- [ ] Prague 0 → 1 → reserved, Rovaniemi 3 → 2; the out-of-stock alert opens and resolves.
- [ ] With `XAI_API_KEY` unset, or with Grok forced to time out, the card lane completes on `sol` and the log labels it.
- [ ] Ten traffic letters run on `luna` without alerts and end `delivered`.
- [ ] Killing `apps/api` mid-run and starting it again leaves no `running` task and no in-flight request.
- [ ] `pnpm test` (with local Postgres up), `pnpm check` and `pnpm build` pass.

## Out of scope

The vault functions and `POST /intake` (vault spec), `deliver` and the reply (executor spec), the tokens-only polling endpoints and `/stats`, shipping events to Better Stack (observability spec), the traffic letters and their pacing (seed-and-traffic spec), retries, queues, and any UI.

## Authors

- Filip Zitny: product direction and scope
- Claude: draft
