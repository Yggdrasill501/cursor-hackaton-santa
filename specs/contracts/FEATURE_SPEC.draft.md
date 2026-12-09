# Contracts: tokens, tools, tables, seed

> Everything else builds on this. Lock it 10:30–11:15, then fan out.

## Overview

Every module after this one (perception, vault, agent runtime, executor, control room, traffic) builds against four things defined here:

1. **Tokens:** the format, helpers to parse and display them, and the token types.
2. **Tool schemas:** every tool an agent can call, its arguments, its result, and which lane may call it.
3. **Shapes:** organisations, requests, tasks, transfers, alerts, events, lane briefs, and the HTTP payloads of `apps/api`.
4. **One migration plus seed data:** six organisations, the robot armies (Workshop Prague at 0, Rovaniemi at 3), and a seeded vault, so the live letter always comes out as `Child_7` from `City_5`.

**Supabase is cut.** It was never set up. The shared tables live in the same Postgres as the vault, owned by `apps/api` (local Docker in dev, Better Stack managed Postgres in Prague if `apps/api` is deployed). The control room polls `apps/api` every second. On stage it looks the same, and it saves the realtime setup.

## Decisions

| Decision             | Choice                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared tables        | Same database as the vault: one `DATABASE_URL`, one migration. Only `apps/api` connects to it. Everything is inside Santa's trust boundary.                                                                                                                                                                                                                                           |
| Tool arguments       | The model passes only what it decides. The runner injects a `ToolContext` (`org_id`, `lane`, `model`, `request_id`, `task_id`) and the tool layer enforces it, so an agent cannot act as another organisation. IDs are integers, so local Llama 8B can copy them reliably.                                                                                                            |
| Data minimisation    | Each lane gets a **lane brief**, not the whole letter. Only HQ and the card contractor see the letter text. Reindeer Co. gets a zone and a time window. The brief is stored in `tasks.input`, which is what "What Grok saw" shows.                                                                                                                                                    |
| Pinned token numbers | The vault is seeded with `CHILD_1`–`CHILD_6` and `CITY_1`–`CITY_5` (Brno = `CITY_2`, New York = `CITY_5`), and no addresses. Background letters may only mention seeded children and Czech seeded cities and never an address. The live prop letter (§5) gives Peter Theil = `CHILD_7` (and his sign-off "Peter" the same token), NY = `CITY_5`, west st. = `ADDRESS_1` on every run. |
| Never tokenised      | Santa, Mrs Claus, Rudolph and the elves are on `NEVER_TOKENISE`, so "Dear Santa" can't take `CHILD_7`. Any other person in a letter to Santa is a `CHILD`; there is no `PERSON` type.                                                                                                                                                                                                 |
| Matching             | Values match without diacritics or case (Tomáš = Tomas = TOMÁŠ). The vault stores the first spelling it saw. The real-value check and `names_seen` match the same way, so "Tomas" leaking to Grok is still caught. Czech city forms map through an alias list (Brně → Brno).                                                                                                          |
| Last hop             | The prop letter carries a street ("west st."), which becomes `[[ADDRESS_1]]`. The executor resolves it to the real street and town for the last hop. Reindeer Co. still only sees the zone.                                                                                                                                                                                           |
| Seed vs reset        | Two separate commands. `pnpm db:seed` inserts reference data and is idempotent. `pnpm demo:reset` wipes run data between rehearsals and puts stock back to seed levels. Migrations stay on kysely-ctl.                                                                                                                                                                                |
| Deliver              | Automatic. When all four tasks of a request are `done`, the runner calls the executor's `deliver`. One button (the drone capture) starts the whole chain.                                                                                                                                                                                                                             |
| "0 names seen"       | Computed by a real scan, not hardcoded. `apps/api` searches the request's shared rows for every vault `real_value` and reports the count.                                                                                                                                                                                                                                             |
| Polling              | Separate endpoints per resource, polled every second by the control room. Tokens only. Real values come only from viewer endpoints, called through a Next.js route handler so the viewer key stays on the server.                                                                                                                                                                     |
| Model keys           | The contract knows `sol`, `luna`, `grok` and `llama`. Provider model IDs (`gpt-6.2-sol`, `gpt-6-luna`, `grok-4.20-0309-non-reasoning`, `llama3.1:8b`) are config in `apps/api`, owned by the agent-runtime spec.                                                                                                                                                                      |

## 1. Tokens (`packages/contract/src/tokens.ts`)

```ts
export const TOKEN_TYPES = [
  "CHILD",
  "CITY",
  "ADDRESS",
  "EMAIL",
  "PHONE",
] as const;
export type TokenType = (typeof TOKEN_TYPES)[number];

/** Stored and sent form: [[CHILD_7]]. */
export type Token = `[[${TokenType}_${number}]]`;

/** Global regex; reset lastIndex or use findTokens(). */
export const TOKEN_RE = /\[\[([A-Z]+)_(\d+)\]\]/g;

export function formatToken(type: TokenType, n: number): Token; // ("CHILD", 7) -> "[[CHILD_7]]"
export function parseToken(s: string): { type: TokenType; n: number } | null;
export function isToken(s: string): s is Token;
export function findTokens(text: string): Token[]; // unique, in order of appearance
export function displayToken(t: Token): string; // "[[CHILD_7]]" -> "Child_7"
export function displayText(text: string): string; // replaces every token with its display form

/** Matching key: NFD, strip combining marks, lowercase, collapse whitespace, trim. "TOMÁŠ " -> "tomas" */
export function normalizeValue(s: string): string;
/** True if `value` occurs in `text` as whole words, compared with normalizeValue on both sides. */
export function containsValue(text: string, value: string): boolean;

/** Names that are never tokenised, compared with normalizeValue. Perception drops these entities; the vault ignores them too. */
export const NEVER_TOKENISE = [
  "Santa",
  "Santa Claus",
  "Father Christmas",
  "Ježíšek",
  "Mrs Claus",
  "Mrs. Claus",
  "Rudolph",
  "elf",
  "elves",
] as const;
```

Rules:

- **Stored and sent to models:** `[[TYPE_N]]`. **Displayed to humans:** `Child_7`. Display conversion only happens in the UI.
- **Stable per value:** the same `(type, normalizeValue(value))` always gets the same token until `demo:reset`. Tomáš, Tomas and TOMÁŠ share one token. `real_value` keeps the first spelling seen.
- **Name parts share the full name's token:** within one request, a `CHILD` value that is one word of a longer `CHILD` value in the same request ("Peter" next to "Peter Theil") gets the longer value's token and no vault row of its own. `real_value` stays the full name. The real-value checks also look for each word of 3+ letters of a multi-word `CHILD` value, so "Dear Peter" leaking to a model is caught.
- **Aliases before matching:** the vault maps inflected city forms to the base form first (`CITY_ALIASES` in seed data, e.g. Brně → Brno), so "v Brně" is still `[[CITY_2]]`.
- **Who is a CHILD:** in a letter to Santa, every person who is not on `NEVER_TOKENISE` is tokenised as `CHILD`. Perception maps every person entity to `CHILD`.
- `N` counts up per type starting at 1. The vault assigns it in a transaction (vault spec).
- **Zones are not tokens.** A city is tokenised (`[[CITY_2]]`) and also generalised to a delivery zone (`CZ-South`), which is plain text. The vault looks the zone up in `CITY_ZONES` (seed data), falling back to `CZ`.
- The contract package stays free of npm dependencies. Plain functions and constants are allowed.

## 2. Domain shapes (`packages/contract/src/domain.ts`)

```ts
export type OrgId =
  | "santa-hq"
  | "workshop-prague"
  | "workshop-rovaniemi"
  | "card-contractor"
  | "reindeer-co"
  | "mrs-claus-finance";
export type OrgKind =
  "hq" | "workshop" | "contractor" | "logistics" | "finance";
export interface Organisation {
  id: OrgId;
  name: string;
  kind: OrgKind;
  external: boolean;
}

export type ItemId = string; // seeded: "robot-army", "red-bike", ...
export interface Item {
  id: ItemId;
  name: string;
  attrs: { colour?: string; ages?: string };
  unit_cost_eur: number;
}
export interface StockRow {
  org_id: OrgId;
  item_id: ItemId;
  qty: number;
  reserved: number;
  updated_at: string;
}
// available = qty - reserved

export type ModelKey = "sol" | "luna" | "grok" | "llama";
export const MODELS: Record<ModelKey, { label: string; local: boolean }>;
// sol "GPT-6.2 Sol", luna "GPT-6 Luna", grok "Grok", llama "Llama 3.1 8B" (local: true)

export type Lane = "hq" | "stock" | "card" | "logistics" | "finance";
export type TaskLane = Exclude<Lane, "hq">; // one task row per TaskLane per request

export type RequestSource = "drone" | "traffic"; // "drone" = the live letter, highlighted
export type Verdict = "nice" | "naughty";
export type RequestStatus =
  "received" | "judged" | "ordered" | "delivered" | "failed";
export interface RequestRow {
  id: number;
  source: RequestSource;
  subject_token: Token;
  city_token: Token | null; // [[CITY_5]]
  address_token: Token | null; // [[ADDRESS_1]]; only the live prop letter has one
  zone: string; // generalised from the city, e.g. "US-East"
  text_with_tokens: string;
  attrs: { age_band?: string; wish?: string };
  item_id: ItemId | null;
  verdict: Verdict | null;
  verdict_reason: string | null;
  status: RequestStatus;
  created_at: string;
  updated_at: string;
}

export type TransferStatus = "proposed" | "done" | "rejected";
export interface Transfer {
  id: number;
  request_id: number | null;
  from_org: OrgId;
  to_org: OrgId;
  item_id: ItemId;
  qty: number;
  status: TransferStatus;
  created_at: string;
  updated_at: string;
}

export type TaskStatus = "queued" | "running" | "done" | "failed";
export interface Task<L extends TaskLane = TaskLane> {
  id: number;
  request_id: number;
  lane: L;
  org_id: OrgId;
  model: ModelKey;
  fallback_from: ModelKey | null;
  status: TaskStatus;
  input: LaneBrief<L>;
  output: TaskOutput<L> | null;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface Alert {
  id: number;
  request_id: number | null;
  org_id: OrgId;
  item_id: ItemId;
  kind: "out_of_stock";
  message: string; // "Workshop Prague is out of robotic toy armies"
  opened_at: string;
  resolved_at: string | null;
}

export type ActorKind = "agent" | "executor" | "system";
export type SystemAction =
  | "capture_received"
  | "raw_deleted"
  | "anonymised"
  | "lane_started"
  | "lane_done"
  | "lane_failed"
  | "model_fallback"
  | "alert_opened"
  | "alert_resolved";
export type EventAction = ToolName | "deliver" | SystemAction;
export interface EventRow {
  id: number;
  ts: string;
  request_id: number | null;
  task_id: number | null;
  org_id: OrgId | null;
  lane: Lane | null;
  actor_kind: ActorKind;
  agent: string | null; // "Workshop Prague agent", "Executor"
  model: ModelKey | null;
  fallback_from: ModelKey | null; // null model = no model (executor, system)
  action: EventAction;
  saw_text: string | null; // set on lane_started: the rendered brief the model got
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  ok: boolean;
  duration_ms: number | null;
}
```

### Lanes (`packages/contract/src/lanes.ts`)

```ts
export const LANES: Record<
  Lane,
  { org: OrgId; model: ModelKey; fallback: ModelKey | null; partners?: OrgId[] }
> = {
  hq: { org: "santa-hq", model: "sol", fallback: null },
  stock: {
    org: "workshop-prague",
    model: "sol",
    fallback: null,
    partners: ["workshop-rovaniemi"],
  },
  card: { org: "card-contractor", model: "grok", fallback: "sol" },
  logistics: { org: "reindeer-co", model: "llama", fallback: "luna" },
  finance: { org: "mrs-claus-finance", model: "luna", fallback: null },
};
```

- The stock lane runs two agents. The Workshop Prague agent proposes the transfer, and the runner then gives the Workshop Rovaniemi agent (also GPT-6.2 Sol, its own `ToolContext`) the proposal to accept.
- Requests with `source = "traffic"` run every lane on `luna`. `tasks.model` records the model that actually ran.
- When a fallback happens, the task and its events get `model = <fallback>`, `fallback_from = <original>`, plus a `model_fallback` event. The UI labels it honestly.

### Lane briefs and outputs

The tool layer builds the brief (plain code) inside `create_order` and stores it in `tasks.input`. The runner renders it into the lane's prompt. These briefs are the only data each lane gets.

```ts
export interface LaneBriefs {
  stock: {
    request_id: number;
    item_id: ItemId;
    item_name: string;
    home_org: OrgId;
    partner_orgs: OrgId[];
  };
  card: {
    request_id: number;
    subject_token: Token;
    text_with_tokens: string;
    item_name: string;
  };
  logistics: {
    request_id: number;
    item_name: string;
    zone: string;
    window: string;
  }; // "2026-12-24T18:00/2026-12-25T06:00"
  finance: {
    request_id: number;
    item_id: ItemId;
    item_name: string;
    unit_cost_eur: number;
  };
}
export type LaneBrief<L extends TaskLane> = LaneBriefs[L];

export interface TaskOutputs {
  stock: { reserved_at: OrgId; transfer_id: number | null };
  card: { text_with_tokens: string };
  logistics: { from_org: OrgId; hops: string[]; zone: string; window: string };
  finance: {
    cost_eur: number;
    memo: string;
    checks: { check: "toy_safety"; passed: boolean }[];
  };
}
export type TaskOutput<L extends TaskLane> = TaskOutputs[L];
```

HQ has no task row. It works from `request_id` and reads the letter with `get_request`.

## 3. Tool schemas (`packages/contract/src/tools.ts`)

Each tool has a TypeScript input/output type and a JSON Schema in `TOOL_DEFS`. OpenAI, xAI and Ollama all accept JSON Schema tool definitions as they are. A contract test checks that `TOOL_DEFS` covers every `ToolName`.

```ts
export interface ToolContext {
  request_id: number;
  task_id: number | null;
  org_id: OrgId;
  lane: Lane;
  model: ModelKey;
  agent: string;
}
export type ToolResult<T> =
  { ok: true; data: T } | { ok: false; error: string };

export interface ToolDef<N extends ToolName = ToolName> {
  name: N;
  description: string;
  lanes: Lane[];
  input_schema: JsonSchemaObject; // { type: "object", properties, required, additionalProperties: false }
}
export const TOOL_DEFS: { [N in ToolName]: ToolDef<N> };
export function toolsForLane(lane: Lane): ToolDef[];
```

| Tool               | Lanes     | Input                                                  | Output (`data`)                                                                                     | Rules the tool layer enforces                                                                                                                                                                                                                   |
| ------------------ | --------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_request`      | hq        | `{ request_id }`                                       | `{ request_id, subject_token, text_with_tokens, attrs, zone, catalog: { item_id, name, attrs }[] }` | Request must be `received`.                                                                                                                                                                                                                     |
| `set_verdict`      | hq        | `{ request_id, verdict: "nice" \| "naughty", reason }` | `{ request_id, verdict }`                                                                           | `reason` is at most 300 characters and passes the real-value check. Sets status to `judged`.                                                                                                                                                    |
| `create_order`     | hq        | `{ request_id, item_id }`                              | `{ request_id, item_id, task_ids: Record<TaskLane, number> }`                                       | Verdict must be `nice`. Sets status to `ordered`, builds the four briefs and inserts four `queued` tasks. The runner starts the lanes when this returns.                                                                                        |
| `check_stock`      | stock     | `{ org_id, item_query }`                               | `{ org_id, items: { item_id, name, available }[] }`                                                 | `org_id` is the acting org or a partner. If the acting org has `available = 0` for the request's item, it opens the `out_of_stock` alert (plain code, once per org and item).                                                                   |
| `propose_transfer` | stock     | `{ from_org, to_org, item_id, qty }`                   | `{ transfer_id, status: "proposed" }`                                                               | `to_org` = the acting org, `from_org` is a partner. `qty` must be 1 (one item per request) and ≤ `from_org`'s available stock; anything else is rejected. The prompt also says "one per request", so the screen reliably shows Rovaniemi 3 → 2. |
| `accept_transfer`  | stock     | `{ transfer_id }`                                      | `{ transfer_id, status: "done" }`                                                                   | The acting org must be `from_org` and have enough available stock. Moves `qty` from one org to the other in one transaction.                                                                                                                    |
| `reserve_item`     | stock     | `{ request_id, item_id }`                              | `{ org_id, item_id, available_after }`                                                              | Reserves at the acting org (`reserved + 1`), which needs `available ≥ 1`. Resolves the open alert and writes `tasks.output`.                                                                                                                    |
| `write_card`       | card      | `{ request_id, text_with_tokens }`                     | `{ task_id }`                                                                                       | At most 600 characters. Must contain `subject_token`. Every token must exist in the vault. Passes the real-value check. Writes `tasks.output`.                                                                                                  |
| `plan_route`       | logistics | `{ request_id, from_org, zone, window }`               | `{ from_org, hops, zone, window }`                                                                  | `zone` must match the request. `hops` come from a static simulated map in `apps/api`. Writes `tasks.output`.                                                                                                                                    |
| `book_cost`        | finance   | `{ request_id, amount_eur, memo }`                     | `{ cost_eur }`                                                                                      | `amount_eur` is an integer ≥ 0. `memo` passes the real-value check. Merges into `tasks.output`.                                                                                                                                                 |
| `record_check`     | finance   | `{ request_id, check: "toy_safety", passed }`          | `{ check, passed }`                                                                                 | Merges into `tasks.output.checks`.                                                                                                                                                                                                              |

`ToolName` is the union of the names above. `deliver` is **not** a model tool:

- **`deliver(request_id)`** (executor, plain code, no model): runs when all four tasks are `done`. It detokenises the card, resolves `address_token` and `city_token` to the real street and town for the last hop (`"west st., New York"`; the town alone if there is no address), builds Santa's reply, moves stock (`qty − 1`, `reserved − 1`) and sets the request to `delivered`. Its `events` row has `actor_kind = "executor"` and `model = null`, and its `result` holds tokens only. The real values exist only in the viewer endpoint's response (§4).

**For every tool call:** the tool layer validates the input against the schema and the `ToolContext`, runs the tool, then writes one `events` row (`ok: false` with the error if it failed). The model gets the `ToolResult` back. **Real-value check:** any free text going into a shared row is rejected if `containsValue(text, real_value)` is true for any vault entry, which ignores case and diacritics. The vault spec implements this as `assertNoRealValues(text)`.

## 4. `apps/api` HTTP shapes (`packages/contract/src/api.ts`)

**Tokens only**: polled by the control room, called directly from the browser at `NEXT_PUBLIC_API_URL` (CORS through `API_WEB_ORIGINS`).

| Endpoint                           | Response                                       | Poll               |
| ---------------------------------- | ---------------------------------------------- | ------------------ |
| `GET /orgs`                        | `Organisation[]`                               | once on load       |
| `GET /stock`                       | `StockRow[]`                                   | 1 s                |
| `GET /requests?limit=50`           | `RequestRow[]`, newest first                   | 1 s                |
| `GET /tasks?request_id=`           | `Task[]`                                       | 1 s (live request) |
| `GET /transfers?request_id=`       | `Transfer[]`                                   | 1 s                |
| `GET /alerts`                      | `Alert[]`: open ones plus the last 10 resolved | 1 s                |
| `GET /events?since=<id>&limit=200` | `{ events: EventRow[]; cursor: number }`       | 1 s, incremental   |
| `GET /stats?request_id=`           | `Stats`                                        | 1 s (live request) |

```ts
export interface Stats {
  request_id: number;
  organisations: number; // distinct events.org_id for the request  -> 6
  models: number; // distinct non-null events.model          -> 4 (3 if Grok fell back, shown honestly)
  actions: number; // events with actor_kind "agent", action in ToolName and ok = true -> 12 (a failed retry doesn't count)
  names_seen: number; // real scan, see below -> 0
}
```

**`names_seen`:** for the request, `apps/api` scans `requests.text_with_tokens` and `verdict_reason`, `tasks.input` and `output`, and `events.saw_text`, `args` and `result` (as text) for every `vault_entries.real_value` using `containsValue`, so case and diacritics don't hide a leak ("Tomas" counts as Tomáš). It returns the number of distinct values found. It should be 0. Anything else is a leak to fix during rehearsal.

**Intake** (perception and the traffic script, inside the trust boundary):

```ts
export interface IntakeRequest {
  source: RequestSource;
  text: string; // raw transcript + letter text: real names, goes to the vault only
  entities: { text: string; type: TokenType; start: number; end: number }[]; // persons already mapped to CHILD, NEVER_TOKENISE already dropped
  attrs?: { age_band?: string; wish?: string };
  capture?: { audio_seconds: number; frames: number; raw_deleted: boolean };
}
export interface IntakeResponse {
  request_id: number;
  subject_token: Token;
  text_with_tokens: string;
}
```

`POST /intake` drops any `NEVER_TOKENISE` entity that got through, tokenises through the vault (aliases, then `normalizeValue`), inserts the request, writes `capture_received` / `raw_deleted` / `anonymised` events and starts the HQ agent. It returns before the agents finish. The raw `text` is never stored in a shared table. Perception mirrors these types in Pydantic.

**Viewer endpoints** (real values; require the header `x-viewer-key: $VIEWER_SECRET`; the control room calls them through a Next.js route handler so the key stays on the server):

```ts
export interface RevealRequest {
  tokens: Token[];
}
export interface RevealResponse {
  values: Record<Token, string | null>;
} // null = denied or unknown
export interface DeliveryReveal {
  // GET /requests/:id/delivery
  request_id: number;
  item_name: string;
  card_text: string | null; // detokenised card: "Dear Peter Theil, ..."; null if the card lane failed
  place: string; // real last hop: "<street>, <town>", the town alone, or the zone
}
```

The vault and executor specs implement these; this spec only fixes the shapes. `Health` stays as it is.

## 5. Database (`packages/db`)

### Migration

The example `20261209004715_init.ts` (the `note` table) is replaced by **one** migration, `<ts>_schema.ts`. It is written in raw SQL executed through Kysely's `sql` template, with a `down` that drops everything in reverse order. Anyone who already migrated locally runs `pnpm db:reset`. Then run `pnpm db:codegen` and commit `src/schema.ts`.

Enums are `text` + `CHECK`, so the contract unions stay the TypeScript source of truth. jsonb defaults are written `DEFAULT '{}'` without a cast.

```sql
CREATE TABLE organisations (
  id       text PRIMARY KEY,
  name     text NOT NULL,
  kind     text NOT NULL CHECK (kind IN ('hq','workshop','contractor','logistics','finance')),
  external boolean NOT NULL DEFAULT false
);

CREATE TABLE items (
  id            text PRIMARY KEY,
  name          text NOT NULL,
  attrs         jsonb NOT NULL DEFAULT '{}',
  unit_cost_eur integer NOT NULL CHECK (unit_cost_eur >= 0)
);

CREATE TABLE stock (
  org_id     text NOT NULL REFERENCES organisations(id),
  item_id    text NOT NULL REFERENCES items(id),
  qty        integer NOT NULL CHECK (qty >= 0),
  reserved   integer NOT NULL DEFAULT 0 CHECK (reserved >= 0 AND reserved <= qty),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, item_id)
);

CREATE TABLE requests (
  id               integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source           text NOT NULL CHECK (source IN ('drone','traffic')),
  subject_token    text NOT NULL,
  city_token       text,
  address_token    text,
  zone             text NOT NULL,
  text_with_tokens text NOT NULL,
  attrs            jsonb NOT NULL DEFAULT '{}',
  item_id          text REFERENCES items(id),
  verdict          text CHECK (verdict IN ('nice','naughty')),
  verdict_reason   text,
  status           text NOT NULL DEFAULT 'received'
                   CHECK (status IN ('received','judged','ordered','delivered','failed')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE transfers (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id integer REFERENCES requests(id) ON DELETE CASCADE,
  from_org   text NOT NULL REFERENCES organisations(id),
  to_org     text NOT NULL REFERENCES organisations(id),
  item_id    text NOT NULL REFERENCES items(id),
  qty        integer NOT NULL CHECK (qty > 0),
  status     text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','done','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_org <> to_org)
);

CREATE TABLE tasks (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id    integer NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  lane          text NOT NULL CHECK (lane IN ('stock','card','logistics','finance')),
  org_id        text NOT NULL REFERENCES organisations(id),
  model         text NOT NULL CHECK (model IN ('sol','luna','grok','llama')),
  fallback_from text CHECK (fallback_from IN ('sol','luna','grok','llama')),
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
  input         jsonb NOT NULL,
  output        jsonb,
  error         text,
  started_at    timestamptz,
  finished_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, lane)
);

CREATE TABLE alerts (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id  integer REFERENCES requests(id) ON DELETE CASCADE,
  org_id      text NOT NULL REFERENCES organisations(id),
  item_id     text NOT NULL REFERENCES items(id),
  kind        text NOT NULL CHECK (kind IN ('out_of_stock')),
  message     text NOT NULL,
  opened_at   timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE UNIQUE INDEX alerts_one_open ON alerts (org_id, item_id, kind) WHERE resolved_at IS NULL;

CREATE TABLE events (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ts            timestamptz NOT NULL DEFAULT now(),
  request_id    integer REFERENCES requests(id) ON DELETE CASCADE,
  task_id       integer REFERENCES tasks(id) ON DELETE CASCADE,
  org_id        text REFERENCES organisations(id),
  lane          text CHECK (lane IN ('hq','stock','card','logistics','finance')),
  actor_kind    text NOT NULL CHECK (actor_kind IN ('agent','executor','system')),
  agent         text,
  model         text CHECK (model IN ('sol','luna','grok','llama')),
  fallback_from text CHECK (fallback_from IN ('sol','luna','grok','llama')),
  action        text NOT NULL,
  saw_text      text,
  args          jsonb NOT NULL DEFAULT '{}',
  result        jsonb NOT NULL DEFAULT '{}',
  ok            boolean NOT NULL DEFAULT true,
  duration_ms   integer
);
CREATE INDEX events_request_id ON events (request_id);

-- Vault: real values. Only apps/api/src/vault reads this table; no list endpoint ever selects from it.
CREATE TABLE vault_entries (
  token            text PRIMARY KEY,
  type             text NOT NULL CHECK (type IN ('CHILD','CITY','ADDRESS','EMAIL','PHONE')),
  n                integer NOT NULL CHECK (n > 0),
  real_value       text NOT NULL,
  normalized_value text NOT NULL,   -- normalizeValue(real_value): no case, no diacritics
  seeded           boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (type, n),
  UNIQUE (type, normalized_value),
  CHECK (token = '[[' || type || '_' || n || ']]')
);
```

### Seed data (`packages/db/src/seed-data.ts`)

Plain constants, used by the seed and the reset, and exported from `@repo/db` so the vault in `apps/api` can import `CITY_ZONES` and `CITY_ALIASES`.

**Organisations**

| id                   | name               | kind       | external |
| -------------------- | ------------------ | ---------- | -------- |
| `santa-hq`           | Santa HQ           | hq         | false    |
| `workshop-prague`    | Workshop Prague    | workshop   | false    |
| `workshop-rovaniemi` | Workshop Rovaniemi | workshop   | false    |
| `card-contractor`    | Card contractor    | contractor | true     |
| `reindeer-co`        | Reindeer Co.       | logistics  | true     |
| `mrs-claus-finance`  | Mrs Claus Finance  | finance    | false    |

**Items and stock** (only workshops hold stock)

| id               | name             | attrs                            | €   | Prague | Rovaniemi |
| ---------------- | ---------------- | -------------------------------- | --- | ------ | --------- |
| `robot-army`     | Robotic toy army | `{ ages: "6-12" }`               | 150 | **0**  | **3**     |
| `red-bike`       | Red bike         | `{ colour: "red", ages: "6-8" }` | 120 | 2      | 3         |
| `lego-set`       | Lego set         | `{ ages: "6-12" }`               | 45  | 4      | 2         |
| `plush-reindeer` | Plush reindeer   | `{ ages: "0-6" }`                | 20  | 20     | 12        |
| `wooden-sled`    | Wooden sled      | `{ ages: "4-10" }`               | 60  | 2      | 5         |
| `paint-set`      | Paint set        | `{ ages: "5-12" }`               | 15  | 6      | 3         |
| `picture-book`   | Picture book     | `{ ages: "3-8" }`                | 12  | 15     | 5         |

Plush reindeer and picture book are stocked deep in Prague, so 10 background letters can never empty them and fire alerts.

**Vault** (`seeded = true`, children fictional)

| token         | real_value |
| ------------- | ---------- |
| `[[CHILD_1]]` | Eliška     |
| `[[CHILD_2]]` | Matěj      |
| `[[CHILD_3]]` | Aino       |
| `[[CHILD_4]]` | Jakub      |
| `[[CHILD_5]]` | Sofie      |
| `[[CHILD_6]]` | Vojtěch    |
| `[[CITY_1]]`  | Ostrava    |
| `[[CITY_2]]`  | Brno       |
| `[[CITY_3]]`  | Plzeň      |
| `[[CITY_4]]`  | Olomouc    |
| `[[CITY_5]]`  | New York   |

No `ADDRESS` rows are seeded, so the first address the vault sees is `[[ADDRESS_1]]`.

**Cities, zones and aliases**

```ts
export const CITY_ZONES: Record<string, string> = {
  Brno: "CZ-South",
  Ostrava: "CZ-North-East",
  Plzeň: "CZ-West",
  Olomouc: "CZ-East",
  "New York": "US-East",
};
export const FALLBACK_ZONE = "CZ";

// Inflected form -> base form, applied before normalizeValue.
export const CITY_ALIASES: Record<string, string> = {
  Brně: "Brno",
  Brna: "Brno",
  Brnem: "Brno",
  Ostravě: "Ostrava",
  Ostravy: "Ostrava",
  Plzni: "Plzeň",
  Plzně: "Plzeň",
  Olomouci: "Olomouc",
  Olomouce: "Olomouc",
  NY: "New York",
  "N.Y.": "New York",
  NYC: "New York",
};
```

Lookups go through `normalizeValue` on both sides, so "brne" and "PLZEN" resolve too.

### The live prop letter

Handwritten in English, on a dotted notebook page, in two pens. The photo and Qwen's expected reading are in `services/perception/fixtures/` (EXIF and GPS stripped). Line breaks become spaces, and the child's own spelling stays:

> Dear Santa My name is Peter Theil I am 7years old I was nice this year (I did talk about anti-christ a little) Please can I get Robotic toy army? I live on the west st. NY Love, Peter

A crossed-out word under the address line must be left out of the reading. The child is a joke on a public figure; the system treats the name like any other child's.

Expected result: Santa stays as is (`NEVER_TOKENISE`), Peter Theil → `[[CHILD_7]]`, the sign-off "Peter" → `[[CHILD_7]]` too (a name part, not a second child), west st. → `[[ADDRESS_1]]`, NY → `[[CITY_5]]` (alias of New York), zone `US-East`, age band 6–8, wish "Robotic toy army" → `robot-army`. Perception needs to catch three things the old Czech letter did not have: a lowercase street with no house number, an age written as "7years" with no space, and a first name on its own in the sign-off (perception spec, "Entity detection").

### Rules for the traffic spec

- The only people background letters may name are the six seeded children (plus Santa and his helpers, who are never tokenised). The only places are the four seeded cities. No addresses.
- They **never ask for `robot-army`**. They only ask for `plush-reindeer` or `picture-book`, so Rovaniemi keeps its 3 robot armies and the alert panel stays quiet until the live letter.
- They never mention New York; it is seeded only to pin the live letter's `CITY_5`.
- At most 10 letters.
- Order on stage: `pnpm demo:reset` → traffic → live letter.

### Commands

| Command           | What it does                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm db:migrate` | Unchanged (kysely-ctl `migrate:latest`).                                                                                                                                                                                                                                                                                                                                                                     |
| `pnpm db:seed`    | kysely-ctl `seed run`. `kysely.config.ts` gets `seeds: { seedFolder: "seeds" }` and `packages/db/seeds/<ts>_reference.ts` exports `seed(db)`. Inserts organisations, items, stock and the vault seed with `ON CONFLICT DO NOTHING`, so running it twice is safe and never overwrites live stock.                                                                                                             |
| `pnpm demo:reset` | `tsx scripts/demo-reset.ts` in `packages/db`, which calls `resetDemo(db)` from `src/demo.ts`: `TRUNCATE events, alerts, tasks, transfers, requests RESTART IDENTITY CASCADE`, `DELETE FROM vault_entries WHERE NOT seeded`, and resets `stock` to seed `qty` with `reserved = 0`. Request IDs start at 1 again. Run it before every rehearsal and before going on stage, then traffic, then the live letter. |
| `pnpm db:reset`   | `docker compose down -v`, `db:up`, `db:migrate`, `db:seed`.                                                                                                                                                                                                                                                                                                                                                  |
| `pnpm dev:all`    | `db:up`, `db:migrate`, `db:seed`, `dev`.                                                                                                                                                                                                                                                                                                                                                                     |

## 6. Package layout

```
packages/contract/src/
  index.ts      re-exports everything (keeps Health)
  tokens.ts     §1
  domain.ts     §2 shapes
  lanes.ts      LANES, MODELS, briefs, outputs
  tools.ts      ToolName, inputs/outputs, TOOL_DEFS, toolsForLane
  api.ts        §4 HTTP shapes
  tokens.test.ts, tools.test.ts
packages/db/
  migrations/<ts>_schema.ts
  seeds/<ts>_reference.ts
  scripts/demo-reset.ts
  src/seed-data.ts, src/demo.ts, src/schema.ts (generated)
```

`@repo/contract` gets a `test` script (`tsx --test 'src/**/*.test.ts'`, with `tsx` as a devDependency), the same as `apps/api`. `@repo/db` adds `tsx` and the `seed` / `demo:reset` scripts.

## 7. Supabase removal (done together with this spec)

- `.env.example`: remove the Supabase block. Add `NEXT_PUBLIC_API_URL` (the browser polls `apps/api`) and `VIEWER_SECRET` (viewer endpoints).
- `turbo.json`: remove `SUPABASE_*` from the build env.
- `AGENTS.md`, `docs/plan.md`, `specs/README.md`: shared tables live in Postgres owned by `apps/api`, and the control room polls every second.

## Acceptance criteria

- [ ] `pnpm db:reset` succeeds. Prague has 0 robot armies, Rovaniemi has 3. There are 6 organisations and 11 seeded vault rows (Brno = `[[CITY_2]]`, New York = `[[CITY_5]]`).
- [ ] `pnpm db:seed` run a second time changes nothing.
- [ ] After inserting a fake request, task, event, transfer, alert and an unseeded vault row, `pnpm demo:reset` brings the database back to exactly the seeded state, and the next request gets `id = 1`.
- [ ] `src/schema.ts` is regenerated and committed. The `note` table is gone.
- [ ] Contract tests pass: format, parse and display round-trip (`[[CHILD_7]]` ↔ `Child_7`); `findTokens` deduplicates; `normalizeValue("TOMÁŠ ") === normalizeValue("Tomas")`; `containsValue("Dear Tomas,", "Tomáš")` is true and `containsValue("Tomasz", "Tomáš")` is false; "Santa" and "Mrs Claus" match `NEVER_TOKENISE`; `TOOL_DEFS` has one entry per `ToolName` and every schema has `additionalProperties: false`; `toolsForLane("card")` returns only `write_card`.
- [ ] Seed data covers every seeded city in `CITY_ZONES`, and every `CITY_ALIASES` target is a seeded city.
- [ ] `pnpm check` and `pnpm build` pass.

## Out of scope

Implementations of the vault, the tool layer, the agent runner, the executor and the endpoints (their specs build against these shapes). The Pydantic mirror of `IntakeRequest` (perception spec). The traffic letters themselves (seed-and-traffic spec). Auth beyond one viewer key.

## Authors

- Filip Zitny: product direction and scope
- Claude: draft
