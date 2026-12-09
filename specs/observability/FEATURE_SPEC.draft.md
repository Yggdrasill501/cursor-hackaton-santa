# Observability: even our logs are blind

> Purpose: ship every event to Better Stack, watch the capture endpoint, and prove on screen that Santa's logs hold tokens only.

## Overview

Every agent action, system step and executor delivery is already one `events` row, written through `writeEvent` (agent-runtime spec) or the executor. This spec taps that one function and sends a copy of each row to Better Stack logs. Since events hold tokens only (the tool layer and the executor check with `assertNoRealValues` before writing), the logs are blind too.

On stage it is a two-second cut to the Better Stack Live tail: `Child_7`, `[[CITY_5]]`, `model: grok`, and no name anywhere. Line: "Even our logs are blind."

Both servers already have Better Stack server observability switched on (`observability: true`), so CPU and memory of `santa-cloud` and `santa-models` are there for free.

## Pieces

| Piece          | What                                                                                                                                                                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logs source    | One HTTP source "blinder-events", created with the Better Stack MCP. Its token and ingest host go into `BETTERSTACK_SOURCE_TOKEN` and `BETTERSTACK_INGEST_HOST` on `santa-cloud`.                                                             |
| Shipper        | `apps/api/src/observability.ts`: `shipEvent(row)`, called by `writeEvent` and the executor after the insert commits. Fire-and-forget `fetch` POST of the row as JSON, 2 s timeout, errors swallowed. Does nothing if the variables are unset. |
| Uptime monitor | One HTTP monitor on `<CAPTURE_PUBLIC_URL>/health` (the only public endpoint), every 30 s, created with the MCP.                                                                                                                               |

What is shipped: exactly the `EventRow` as stored (tokens only). Never request bodies, never `/intake` or `/reveal` payloads, never `DeliveryReveal`.

## Acceptance Criteria

- [ ] After the live letter, Better Stack Live tail shows every event of the request, in order, with tokens and model names.
- [ ] Searching the source for each vault `real_value` (Peter, Theil, New York, west st.) returns nothing.
- [ ] With Better Stack unreachable, the demo runs unchanged.
- [ ] The uptime monitor is green while Funnel is on.

## Out of Scope

Traces, error tracking, dashboards, alerting on-call, shipping perception logs.

## Authors

- Filip Zitny: product direction and scope
- Claude: draft
