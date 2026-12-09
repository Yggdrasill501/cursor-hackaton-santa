# Polling endpoints: what the control room reads

> Purpose: the tokens-only read endpoints of `apps/api` that the control room polls every second, including `/stats` and its real "0 names seen" scan.

## Overview

The control room (`apps/web`, `use-live.ts`) polls `apps/api` straight from the browser every second. These endpoints are read-only, unauthenticated and return **tokens only**: they never select from `vault_entries` and never call `reveal` or `detokenize`. Real values reach the screen only through the viewer endpoints (`POST /reveal` in the vault spec, `GET /requests/:id/delivery` in the executor spec).

The shapes are fixed in the contracts spec (§4). This spec decides who builds them, what each query returns and how `/stats` counts.

## Product Integration

| Neighbour                  | How it meets the polling endpoints                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Control room (spec 6)      | Already built against `/requests`, `/events`, `/tasks` and `/stats`. The other endpoints are for the graph and the alert. |
| Vault (spec 3)             | `/stats` calls `countNamesSeen(db, request_id)`. Nothing else here touches the vault module.                              |
| Agent runtime and executor | Write the rows these endpoints read. No coupling beyond the tables.                                                       |
| Observability (spec 10)    | None. Polling requests are not logged at info level (one per second per endpoint would drown the API log).                |

## Endpoints

All `GET`, JSON, `cache-control: no-store`, CORS through `API_WEB_ORIGINS`. Timestamps are ISO strings. jsonb columns are returned as objects.

| Endpoint                           | Response         | Query                                                                                           | Used by          |
| ---------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------- | ---------------- |
| `GET /requests?limit=50`           | `RequestRow[]`   | Newest first (`id DESC`). `limit` 1–200, default 50.                                            | **control room** |
| `GET /events?since=<id>&limit=200` | `EventsResponse` | `id > since`, ascending, `limit` 1–500, default 200. `cursor` = last returned `id`, or `since`. | **control room** |
| `GET /tasks?request_id=<id>`       | `Task[]`         | The request's tasks, ordered `stock, card, logistics, finance`. Unknown request: `[]`.          | **control room** |
| `GET /stats?request_id=<id>`       | `Stats`          | See "Stats". Unknown request: zeros.                                                            | **control room** |
| `GET /orgs`                        | `Organisation[]` | All six, seed order.                                                                            | graph            |
| `GET /stock`                       | `StockRow[]`     | All rows, ordered `org_id, item_id`.                                                            | graph            |
| `GET /transfers?request_id=<id>`   | `Transfer[]`     | Without `request_id`: the last 20.                                                              | graph            |
| `GET /alerts`                      | `Alert[]`        | Open alerts plus the last 10 resolved, newest first.                                            | alert panel      |

Bad query parameters (non-integer, out of range) return `400 { error }`. The four **control room** endpoints are the demo path and are built first.

## Stats

```ts
Stats {
  request_id,
  organisations, // COUNT(DISTINCT org_id) of the request's events, org_id not null  -> 6
  models,        // COUNT(DISTINCT model) over successful agent tool calls only       -> 4 (3 after a fallback)
  actions,       // events with actor_kind = 'agent', action a ToolName, ok = true    -> 12
  names_seen,    // countNamesSeen(db, request_id) from the vault                       -> 0
}
```

- One SQL query for the first three counts, plus the vault call.
- `organisations` counts intake's system events (`santa-hq`), the six lanes' agents and nothing for the executor (`org_id = null`), so the live letter gives exactly 6.
- `names_seen` is the real scan defined in contracts §4 and implemented by the vault. It must never be hardcoded.

## Code layout

```
apps/api/src/
  routes/read.ts     the eight GET endpoints, registered in main.ts
  routes/stats.ts    stats query + countNamesSeen
  routes/read.test.ts
```

Rows are mapped to the contract types in one place per table (no `SELECT *` leaking extra columns). `vault_entries` is never joined.

## Invariants

- No endpoint in this spec returns a vault `real_value` or selects from `vault_entries` (the vault's `countNamesSeen` returns a number only).
- Read-only: no endpoint writes a row or an event.
- Responses are never cached, so the projector is at most one poll behind.

## Acceptance Criteria

- [ ] With the API and the seeded database up, `apps/web` in live mode shows the request, the event log, the four lanes and the stat card for the live letter with no console errors.
- [ ] `/events?since=<cursor>` never returns the same event twice across polls, and a poll with no new events returns `{ events: [], cursor: <since> }`.
- [ ] After the live letter: `/stats` returns `organisations 6, models 4, actions 12, names_seen 0`.
- [ ] `/requests?limit=abc` returns 400.
- [ ] A grep of the eight handlers finds no reference to `vault_entries`.
- [ ] `pnpm check` and `pnpm build` pass.

## Out of Scope

Viewer endpoints (`/reveal`, `/requests/:id/delivery`), websockets or server-sent events, pagination beyond `limit` and `since`, auth on the read endpoints (`apps/api` is reachable only on localhost or the tailnet).

## Authors

- Filip Zitny: product direction and scope
- Claude: draft
