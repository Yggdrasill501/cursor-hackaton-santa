# Executor: the last mile

> Purpose: the plain-code step (no model) that turns a finished order into a real delivery, and the viewer endpoint that shows Santa the detokenised card.

## Overview

The agents only ever see tokens. Something has to turn their work back into the real world, and that step must not be a model. The executor is that step: plain TypeScript in `apps/api`, inside Santa's trust boundary, with no model client imported anywhere in it.

It has two parts:

1. **`deliver(request_id)`**: called automatically by the agent runner once all four lanes of a request have finished. It moves the stock (the reserved gift leaves the workshop), marks the request `delivered` and writes one `events` row labelled "Executor, no model". It writes **tokens only**. The real name never reaches a shared table, not even the executor's own event.
2. **`GET /requests/:id/delivery`**: the viewer endpoint (behind `x-viewer-key`). It detokenises the card through the vault and resolves the last hop to the real street and town on every read. The real values exist only in this response, which the control room shows in "What's under the tree".

This is demo beat 5 ("Last mile") and feeds beat 6 ("Under the tree"). The card is the reply: there is no spoken voice and no separate reply text.

## Product Integration

| Adjacent                       | How the executor fits                                                                                                                                                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contracts` (spec 0)           | Builds against `RequestRow`, `Task`, `TaskOutputs`, `EventRow`, `DeliveryReveal` and `VIEWER_KEY_HEADER`. Changes two shapes (see "Contract changes").                                                                       |
| `vault` (spec 3)               | Uses `detokenize(text)` for the card and `reveal` for the address and city tokens, plus `assertNoRealValues(text)` on its own event before writing it. The executor never reads `vault_entries` directly.                    |
| `agent-runtime` (spec 4)       | The runner owns the trigger. When the fourth task of a request reaches `done` or `failed`, it calls `deliver(request_id)` once. The executor doesn't start agents and doesn't change task rows.                              |
| `control-room-design` (spec 6) | Already wired: when `request.status === "delivered"`, the control room calls `/api/viewer/delivery` once and shows the card and the place. It needs to handle `card_text: null`. The `deliver` event shows in the event log. |
| `seed-and-traffic` (spec 7)    | Traffic letters go through the same `deliver`. They have no address, so their place is the town.                                                                                                                             |
| `observability` (spec 10)      | The `deliver` event ships to Better Stack like every other event. It holds tokens only, so "even our logs are blind" stays true.                                                                                             |

## Interaction Design

The executor has no screen of its own. On the projector it shows up in three places:

1. **Event log:** one row, actor "Executor", model column "no model", action `deliver`, with a summary such as `Child_7 · robotic toy army · from Workshop Prague → [[ADDRESS_1]], [[CITY_5]]` (shown in display form). If parts were missing it adds `no card` or `no stock moved`.
2. **Organisation graph and stock:** within the next 1 s poll, Workshop Prague's robot army goes from `qty 1, reserved 1` to `qty 0, reserved 0`.
3. **"What's under the tree":** the request turns `delivered`, the control room fetches the delivery and shows the detokenised card ("Dear Peter Theil, the elves tell me you were nice this year…"), the item and the real place ("west st., New York"). Next to it, "What Grok saw" still shows the same card with tokens. Those two panels side by side are the moment the demo is built around.

The executor's work feels instant: `deliver` is one database transaction, finished well inside one poll interval.

## Terminology

| Term         | User-facing                 | DB/Code                                                                  | Definition                                                                                                      |
| ------------ | --------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Executor     | "Executor, no model"        | `apps/api/src/executor`, `actor_kind = "executor"`, `agent = "Executor"` | The plain-code module that acts on finished orders. Never calls a model.                                        |
| Deliver      | "deliver"                   | `deliver(request_id)`, `action = "deliver"`                              | The one action the executor takes per request: move stock, mark delivered, log.                                 |
| Delivery     | "What's under the tree"     | `DeliveryReveal`, `GET /requests/:id/delivery`                           | The real-value view of a delivered request: detokenised card, item, real place. Computed on read, never stored. |
| Place        | the address on screen       | `DeliveryReveal.place`                                                   | The real last hop: `"<street>, <town>"`, the town alone if there is no address, the zone if there is neither.   |
| Missing part | "no card", "no stock moved" | `result.missing`                                                         | A lane that failed, so its part is left out of the delivery.                                                    |

## Roles & Permissions

| Actor                         | Can                                                                                                      |
| ----------------------------- | -------------------------------------------------------------------------------------------------------- |
| Agent runner (`apps/api`)     | Call `deliver(request_id)`. It is an in-process function, not an HTTP endpoint.                          |
| Agents (any model)            | Nothing. `deliver` is not in `TOOL_DEFS`, and no model can call it or see its real values.               |
| Control room (Santa's viewer) | Read `GET /requests/:id/delivery` through its Next.js route handler, which adds `x-viewer-key`.          |
| Browser, anyone else          | Nothing with real values. The tokenised `deliver` event is visible through `GET /events` like any event. |

## Flows

### Flow 1: Deliver (live letter, happy path)

**Entry point:** the agent runner, when the last of the four tasks for a request becomes `done` or `failed`.

**Preconditions:** `requests.status = 'ordered'`; four task rows exist and none is `queued` or `running`.

**Steps** (one transaction):

1. Lock the request row (`SELECT … FOR UPDATE`). If its status isn't `ordered`, stop: return the earlier result without writing anything (see Flow 3).
2. Read the four tasks.
3. **Stock:** if the stock task is `done`, take `output.reserved_at` and the request's `item_id` and run `UPDATE stock SET qty = qty - 1, reserved = reserved - 1, updated_at = now() WHERE org_id = $org AND item_id = $item AND reserved >= 1`. One row updated means the stock moved. Zero rows (stock task failed, or nothing reserved) means no stock moves and `stock` goes into `missing`.
4. **Card:** if the card task is `done`, its `output.text_with_tokens` is the card. Otherwise `card` goes into `missing`.
5. **Route and finance:** if either task failed, `route` or `finance` goes into `missing`. The executor uses neither output; they only count for the log.
6. Set `requests.status = 'delivered'`, `updated_at = now()`.
7. Build the event `result` (tokens only, see "Event row"), check it with `assertNoRealValues(JSON.stringify(result))`, and insert the `deliver` event with `duration_ms`.
8. Commit and return `DeliverResult`.

**Result:** the request is `delivered`, the stock has moved, and there is one `deliver` event. Nothing real has been written.

**Error handling:**

- Any exception rolls the transaction back, so the request stays `ordered` and the stock is untouched. Outside the transaction the executor writes a `deliver` event with `ok = false` and `result = { error }`. The error message must not contain real values; it is checked with `assertNoRealValues` and replaced by `"deliver failed"` if the check fails. The runner logs it. Recovery is `pnpm demo:reset`; there is no manual retry.
- `assertNoRealValues` failing on the result is handled the same way, which can only happen through a bug in the executor.

### Flow 2: Deliver with failed lanes

Same steps as Flow 1. Every failed lane is left out and named in `result.missing`, and the request is still `delivered`:

| Failed lane | Effect                                                                       |
| ----------- | ---------------------------------------------------------------------------- |
| stock       | No stock moves. The tree still shows the item name from the order.           |
| card        | `card_text` is `null`; the tree shows the gift and the place without a card. |
| logistics   | No effect on the place, which comes from the vault, not from the route.      |
| finance     | No effect.                                                                   |

All four failing still delivers: no stock moves and there is no card, but the item and the place are still shown. The event log line says exactly what was missing.

### Flow 3: Deliver called twice

The runner calls `deliver` once, but a race or a restart could call it again. The second call finds the request `delivered` in step 1, writes nothing and returns `{ request_id, already_delivered: true }`. A request in any status other than `ordered` or `delivered` returns `{ ok: false, error: "request is not ordered" }` and writes nothing.

### Flow 4: Santa sees what's under the tree

**Entry point:** the control room sees `status = 'delivered'` on the live request and POSTs `/api/viewer/delivery`, which calls `GET /requests/:id/delivery` with `x-viewer-key`.

**Steps:**

1. Check `x-viewer-key` against `VIEWER_SECRET`. Wrong or missing: `401`.
2. Load the request. Unknown: `404`. Not `delivered`: `409 { error: "not delivered" }`.
3. `item_name` comes from `items` via `requests.item_id`.
4. `card_text`: `detokenize(card task output.text_with_tokens)` if the card task is `done`, else `null`.
5. `place`: `reveal` the `address_token` and `city_token` and join them as `"<street>, <town>"`. If there is no address, use the town alone; if there is no city either, use `requests.zone`. A token the vault can't resolve is left out of the join.
6. Return `DeliveryReveal` with `cache-control: no-store`. Nothing is written: no event, no log line containing the body.

**Result:** the control room shows "Dear Peter Theil…" and "west st., New York". The real values exist only in this HTTP response and in the browser's memory.

### Flow 5: Background traffic

Traffic requests (`source = "traffic"`) follow Flow 1 unchanged. They never carry an address, so their place is the seeded town (for example "Brno"). The control room only reveals the live drone letter, so traffic deliveries appear on the projector as tokenised `deliver` rows in the event log.

## Data

No new tables or columns. The executor changes:

| Table      | Change                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------ |
| `requests` | `status` `ordered → delivered`, `updated_at`.                                                                |
| `stock`    | At `tasks.output.reserved_at` (stock lane): `qty − 1`, `reserved − 1`, `updated_at`. Only when reserved ≥ 1. |
| `events`   | One `deliver` row per request (plus one `ok = false` row per failed attempt).                                |

It reads `tasks` (status, output) and `items` (name), and goes through the vault module for every real value.

### Event row

| Column                   | Value                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `request_id`             | the request                                                                             |
| `task_id`                | `null`                                                                                  |
| `org_id`                 | `null` (the executor isn't one of the six organisations, so the stat card still says 6) |
| `lane`                   | `null`                                                                                  |
| `actor_kind`             | `"executor"`                                                                            |
| `agent`                  | `"Executor"`                                                                            |
| `model`, `fallback_from` | `null`                                                                                  |
| `action`                 | `"deliver"`                                                                             |
| `saw_text`               | `null`                                                                                  |
| `args`                   | `{ request_id }`                                                                        |
| `result`                 | `DeliverEventResult` (below), tokens only                                               |
| `ok`                     | `true`, or `false` on Flow 1 errors                                                     |
| `duration_ms`            | time spent inside `deliver`                                                             |

```ts
// apps/api/src/executor/types.ts (internal to apps/api, not in the contract)
interface DeliverEventResult {
  subject_token: Token; // [[CHILD_7]]
  item_id: ItemId;
  stock: { org_id: OrgId; qty_after: number } | null; // null = no stock moved
  card_tokens: Token[]; // findTokens(card), [] if no card
  place_tokens: Token[]; // [address_token, city_token] that exist, in that order
  zone: string;
  missing: ("stock" | "card" | "route" | "finance")[];
}

type DeliverResult =
  | ({
      ok: true;
      request_id: number;
      already_delivered: false;
    } & DeliverEventResult)
  | { ok: true; request_id: number; already_delivered: true }
  | { ok: false; request_id: number; error: string };
```

The control room renders the event summary from `result` with `displayToken`; it needs nothing else.

The executor's event isn't an agent action, so `Stats.actions` doesn't count it (still 12), and with `model = null` it doesn't change `Stats.models`. `names_seen` scans its `args` and `result` like every other event, and they must come out at 0.

## State

The executor owns a single transition:

```
ordered ──deliver()──► delivered
```

`deliver` on `delivered` is a no-op. On `received`, `judged` or `failed` it is refused. Nothing ever leaves `delivered` except `pnpm demo:reset`.

## API Surface

| Surface                      | Who                      | Shape                                                                |
| ---------------------------- | ------------------------ | -------------------------------------------------------------------- |
| `deliver(request_id)`        | agent runner, in-process | `apps/api/src/executor/deliver.ts`, returns `Promise<DeliverResult>` |
| `GET /requests/:id/delivery` | viewer (`x-viewer-key`)  | `DeliveryReveal`; `401`, `404`, `409` as in Flow 4                   |

### Contract changes (done together with this spec)

In `packages/contract/src/api.ts`:

```ts
/** GET /requests/:id/delivery */
export interface DeliveryReveal {
  request_id: number;
  item_name: string;
  /** Detokenised card: "Dear Peter Theil, ..."; null if the card lane failed. */
  card_text: string | null;
  /** Real last hop, e.g. "west st., New York"; the town alone, or the zone, when there is less. */
  place: string;
}
```

- `reply_text` is removed: there is no voice, and the card is the reply.
- `card_text` becomes nullable.

In `packages/contract/src/domain.ts`, `"delivered"` is removed from `SystemAction`. The executor's `deliver` event is the only delivery event, so there is exactly one way to log it.

Follow-ups elsewhere:

- `apps/web`: `demo-slide.tsx` renders "No card: the card lane failed" when `card_text` is `null`. `preview.ts` drops `reply_text`.
- `docs/plan.md` and `specs/README.md`: remove Santa's voice (beat 6 "Santa says 'Ho ho ho, Tomáš…'", the Santa's voice row in Components, Kokoro/Piper in the budget, "and speaks" from `deliver`, and "sends the reply text to the laptop" from the executor row).

## Module layout

```
apps/api/src/executor/
  deliver.ts         deliver(request_id): the transaction in Flow 1
  delivery-route.ts  GET /requests/:id/delivery (Flow 4)
  place.ts           buildPlace(street, town, zone): pure, unit-tested
  types.ts           DeliverEventResult, DeliverResult
  deliver.test.ts    against the local Postgres, after demo:reset
```

The module imports `@repo/db`, `@repo/contract` and the vault module. It must not import any model client (OpenAI, xAI, Ollama), directly or indirectly.

## Key Design Decisions

| Decision                                               | Rationale                                                                                                                                                       |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No model in the executor                               | The only step that touches real data has to be deterministic and auditable. That is the product's core claim.                                                   |
| Detokenise on read, never store                        | Shared tables and logs stay tokens only, and `names_seen` stays 0. The real values exist only in the viewer response.                                           |
| No guard: the executor acts on what the lanes produced | The tool layer already validates every lane output when it is written (real-value check, card tokens in the vault, qty 1). The executor doesn't validate twice. |
| Failed lanes don't block delivery                      | The demo always reaches "Under the tree". Whatever was left out is named in the event log, which keeps it honest.                                               |
| Always deliver, even with no reservation               | Chosen for demo resilience. No stock moves, and the log says `no stock moved`.                                                                                  |
| No voice                                               | Cut for scope. The detokenised card on screen is the reply.                                                                                                     |
| Automatic trigger only, idempotent                     | One button starts the whole chain. A second call is a harmless no-op, and `demo:reset` is the recovery.                                                         |
| `org_id = null` on the executor event                  | The executor is Santa's infrastructure, not a seventh organisation. The stat card keeps saying 6.                                                               |
| Place falls back to the zone                           | `place` is always a non-empty string; the zone is generalised and isn't personal data.                                                                          |

## Invariants

- The executor module never imports or calls a model.
- No column the executor writes ever contains a vault `real_value` (checked with `assertNoRealValues` before insert).
- `GET /requests/:id/delivery` is the only executor surface that returns real values. It requires `x-viewer-key` and writes nothing.
- A request is delivered at most once: one successful `deliver` event per request, and stock moves at most once.
- `deliver` changes only `requests.status`/`updated_at`, one `stock` row, and `events`. It never changes tasks, transfers or alerts.

## Acceptance criteria

- [ ] After `pnpm demo:reset` and the live letter, Workshop Prague's robot army ends at `qty 0, reserved 0`, Rovaniemi at `qty 2, reserved 0`, and the request is `delivered`.
- [ ] Exactly one `deliver` event with `actor_kind = "executor"`, `model = null`, `org_id = null`; its `args` and `result` contain tokens and no real values.
- [ ] `GET /requests/1/delivery` with the key returns a `card_text` containing "Peter Theil" and no `[[`, and `place = "west st., New York"`. Without the key: `401`. Before delivery: `409`.
- [ ] `Stats` for the live request: `organisations 6`, `actions 12`, `names_seen 0` after delivery.
- [ ] Calling `deliver` again returns `already_delivered: true` and changes nothing (same stock, same number of events).
- [ ] With the card task forced to `failed`: the request is delivered, `missing = ["card"]`, `card_text = null`, and the stock still moves.
- [ ] With the stock task forced to `failed`: the request is delivered, `stock = null`, `missing` includes `"stock"`, and no stock row changes.
- [ ] A traffic request without an address is delivered with its town as the place.
- [ ] `buildPlace` unit tests: street + town, town only, neither (zone).
- [ ] `apps/api/src/executor` imports no model SDK (checked by a test that scans the module's imports).
- [ ] The contract changes are in; `apps/web` handles `card_text: null`; `pnpm check` and `pnpm build` pass.

## Out of scope

Calling `deliver` and deciding when lanes are finished (agent-runtime spec). `detokenize`, `reveal` and `assertNoRealValues` (vault spec). The tree view and card layout (control-room spec). Any voice or text-to-speech. A physical printer. Manual retry or undo of a delivery.

## Authors

- Filip Zitny: product direction and scope
- Claude: draft
