# Vault Specification

> Purpose: how `apps/api` turns real values into tokens, keeps them, and gives them back only to the executor and Santa's logged-in viewer.

## Overview

The vault is the one place where `Peter Theil` and `[[CHILD_7]]` are joined. It lives in `apps/api` (Santa's cloud on Better Stack, Prague; local Postgres in dev) and owns the `vault_entries` table. Everything outside it (shared tables, cloud models, logs, the control room's polling) sees tokens only.

This spec covers three things:

1. **The vault module** (`apps/api/src/vault/`): `tokenize`, `anonymize`, `detokenize`, `reveal`, `assertNoRealValues` and `countNamesSeen`. Plain TypeScript, no model.
2. **`POST /intake`**: perception and the traffic script send raw text plus the entities perception's local models found. The vault tokenises them, writes the tokenised request and the "Blind" events in one transaction, and hands the request to the agent runner.
3. **`POST /reveal`**: Santa's viewer (the control room, through its Next.js route handler) turns tokens back into real values.

The shapes (`IntakeRequest`, `IntakeResponse`, `RevealRequest`, `RevealResponse`), the table, the token helpers and the seed are fixed in [`specs/contracts`](../contracts/FEATURE_SPEC.draft.md). This spec builds against them and adds only `INTAKE_KEY_HEADER` and `INTAKE_SECRET`.

## Product Integration

| Neighbour                                  | How it meets the vault                                                                                                                                                                                                                                          |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Perception (`services/perception`, laptop) | Decides what is a name, a city or an address (Qwen2.5-VL reads the letter, GLiNER + regex find entities; no audio). Sends `POST /intake` over Tailscale with `x-intake-key`. The vault trusts its entities.                                                     |
| Traffic script (seed-and-traffic spec)     | Sends about 10 background letters through the same `POST /intake` with `source: "traffic"`.                                                                                                                                                                     |
| Agent runtime (agent-runtime spec)         | Implements `startRequest(request_id)`, which `/intake` calls after the transaction commits. The tool layer calls `assertNoRealValues` on every free text going into a shared row, and `write_card` uses `knownTokens` to check every token exists in the vault. |
| Executor (executor spec)                   | The only caller of `detokenize` besides `/reveal`. Owns `GET /requests/:id/delivery`.                                                                                                                                                                           |
| Polling endpoints (`/stats`)               | Calls `countNamesSeen(request_id)` for the "0 names seen" stat card.                                                                                                                                                                                            |
| Control room (`apps/web`, laptop)          | Calls `/reveal` through `apps/web/src/app/api/viewer/reveal/route.ts` (already built) for the real-value column, the tree tag and the "before" side of the raw → tokens animation, rebuilt by revealing the tokens in `text_with_tokens`.                       |
| Database (`packages/db`)                   | `vault_entries` is already migrated and seeded (`CHILD_1`–`CHILD_6`, `CITY_1`–`CITY_4`). `CITY_ALIASES`, `zoneForCity`, `resolveCityAlias` come from `@repo/db`. `pnpm demo:reset` deletes unseeded vault rows.                                                 |

## Interaction Design

The vault has no screen of its own. On stage it is felt in three moments:

1. **Blind (beat 1).** Within a second of perception's `/intake` call (about 30–60 s after the drone upload, while Qwen reads the letter), the event log shows `capture_received`, `raw_deleted` and `anonymised`, and the request appears as `Child_7 · City_5 · US-East`. The control room's raw → tokens animation plays the revealed text turning into tokens.
2. **Real-value column and tree tag (beats 4–6).** Santa's logged-in view shows `Child_7 → Peter Theil`, fetched through `/reveal`. Nothing else on screen has the name.
3. **0 names seen.** The stat card is a real scan of the request's shared rows against every vault value, not a hardcoded zero.

## Terminology

| Term             | User-facing | DB/Code                                | Definition                                                                                                          |
| ---------------- | ----------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Token            | `Child_7`   | `Token`, `[[CHILD_7]]`                 | Stand-in for one real value. Stored and sent as `[[TYPE_N]]`, displayed as `Type_N`.                                |
| Real value       | `Tomáš`     | `vault_entries.real_value`             | The first spelling the vault saw for a value. Base form for cities (`Brno`, never `Brně`).                          |
| Matching key     | —           | `normalized_value`, `normalizeValue()` | Lowercase, no diacritics, collapsed whitespace. `Tomáš`, `Tomas` and `TOMÁŠ` share one key and therefore one token. |
| Entity           | —           | `IntakeEntity`                         | A value perception's models marked as `CHILD`, `CITY`, `ADDRESS`, `EMAIL` or `PHONE`.                               |
| Subject          | "the child" | `requests.subject_token`               | The first `CHILD` entity in the text: the letter's writer.                                                          |
| Zone             | `CZ-South`  | `requests.zone`                        | Plain-text delivery zone generalised from the city. Not a token.                                                    |
| Viewer           | Santa       | `x-viewer-key: $VIEWER_SECRET`         | The only human role. May reveal any token.                                                                          |
| Real-value check | —           | `assertNoRealValues()`                 | Rejects free text that contains any vault real value.                                                               |

## User Roles & Permissions

| Caller                                       | Credential                     | May                                                                                     |
| -------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------- |
| Perception, traffic script                   | `x-intake-key: $INTAKE_SECRET` | `POST /intake`. Gets back tokens only.                                                  |
| Santa's viewer (control room route handlers) | `x-viewer-key: $VIEWER_SECRET` | `POST /reveal` for any token type.                                                      |
| Agent tool layer, executor (in-process)      | none (same process)            | Call the vault module functions. Only the executor calls `detokenize`.                  |
| Agents (any model)                           | none                           | Nothing. They never reach the vault; they see tokens and get token-only error messages. |
| Polling endpoints, browser                   | none                           | Nothing that touches `vault_entries`, except the count from `countNamesSeen`.           |

Network: `apps/api` is reachable only on localhost (dev) or the tailnet (stage). The keys are the second lock.

## User Flows

### Flow 1: Intake (the live letter)

**Entry point:** perception has processed the drone capture and deleted the raw files.

**Preconditions:** `INTAKE_SECRET` is set on both sides. The database is seeded and `pnpm demo:reset` has run.

**Steps:**

1. Perception sends `POST /intake` with `x-intake-key`:
   ```json
   {
     "source": "drone",
     "text": "Dear Santa My name is Peter Theil I am 7years old I was nice this year (I did talk about anti-christ a little) Please can I get Robotic toy army? I live on the west st. NY Love, Peter",
     "entities": [
       { "text": "Peter Theil", "type": "CHILD", "start": 22, "end": 33 },
       { "text": "west st.", "type": "ADDRESS", "start": 160, "end": 168 },
       { "text": "NY", "type": "CITY", "start": 169, "end": 171 },
       { "text": "Peter", "type": "CHILD", "start": 178, "end": 183 }
     ],
     "attrs": { "age_band": "6-8", "wish": "Robotic toy army" },
     "capture": { "audio_seconds": 0, "frames": 1, "raw_deleted": true }
   }
   ```
2. `apps/api` checks the key and validates the body shape.
3. In one transaction, holding the vault lock, `anonymize(text, entities)`:
   - drops entities on `NEVER_TOKENISE`;
   - tokenises each remaining entity (Flow 3): Peter Theil → `[[CHILD_7]]`, west st. → `[[ADDRESS_1]]`, NY → New York → `[[CITY_5]]` (seeded);
   - gives name parts the full name's token without a vault row: "Peter" is one word of "Peter Theil", so it is `[[CHILD_7]]` too, not `[[CHILD_8]]`;
   - replaces every whole-word occurrence of each entity's value, ignoring case and diacritics, so a repeated name is replaced even if perception reported it once.
4. In the same transaction it inserts the `requests` row: `subject_token = [[CHILD_7]]` (first `CHILD`), `city_token = [[CITY_5]]`, `address_token = [[ADDRESS_1]]`, `zone = zoneForCity("NY") = "US-East"`, `text_with_tokens`, `attrs` as sent, `status = "received"`.
5. In the same transaction it writes the system events (`actor_kind = "system"`, `model = null`, `org_id = "santa-hq"`): `capture_received` (only if `capture` is present), `raw_deleted` (only if `capture.raw_deleted`), then `anonymised` with `args: { counts: { CHILD: 1, CITY: 1, ADDRESS: 1 } }` (distinct tokens) and `result: { tokens: ["[[CHILD_7]]", "[[ADDRESS_1]]", "[[CITY_5]]"] }`.
6. After commit, it calls `startRequest(request_id)` without awaiting it, and responds `201`:
   ```json
   {
     "request_id": 11,
     "subject_token": "[[CHILD_7]]",
     "text_with_tokens": "Dear Santa My name is [[CHILD_7]] I am 7years old I was nice this year (I did talk about anti-christ a little) Please can I get Robotic toy army? I live on the [[ADDRESS_1]] [[CITY_5]] Love, [[CHILD_7]]"
   }
   ```

**Result:** one tokenised request, its events, and new vault rows for the values the vault had not seen. The raw `text` exists nowhere after the response.

**Error handling:**

| Case                                  | Response                                                     |
| ------------------------------------- | ------------------------------------------------------------ |
| `INTAKE_SECRET` not set on the server | `503 { error: "INTAKE_SECRET is not set" }`                  |
| Missing or wrong `x-intake-key`       | `401 { error: "unauthorized" }`                              |
| Body does not match `IntakeRequest`   | `400 { error }` naming the field, never echoing its value    |
| Database error                        | `500 { error: "intake failed" }`; the transaction rolls back |

The demo path always has a child, a city and an address; there is no special handling for letters without them.

### Flow 2: Reveal

**Entry point:** the control room needs a real value (real-value column, tree tag, raw → tokens animation).

**Steps:**

1. The browser posts tokens to `apps/web`'s `/api/viewer/reveal`, which forwards them to `apps/api` `POST /reveal` with `x-viewer-key` (already built).
2. `apps/api` checks the key and validates the body: `tokens` is a non-empty array of at most 100 valid tokens.
3. One `SELECT token, real_value FROM vault_entries WHERE token = ANY(...)`.
4. Responds `200 { values: { "[[CHILD_7]]": "Peter Theil", "[[CITY_9]]": null } }`. Unknown tokens are `null`.

**Error handling:** `VIEWER_SECRET` not set → `503`. Missing or wrong key → `401` for the whole call. Invalid body → `400`. No event is written and nothing is logged about the values.

### Flow 3: Tokenise one value (inside the intake transaction)

1. If `isNeverTokenised(value)`, return `null` and leave the text as is.
2. For `CITY`, `value = resolveCityAlias(value)` (Brně → Brno).
3. `key = normalizeValue(value)`.
4. `SELECT token FROM vault_entries WHERE type = $type AND normalized_value = $key`. If found, return it.
5. Otherwise `n = COALESCE(MAX(n), 0) + 1` for the type, insert `(formatToken(type, n), type, n, value, key, seeded = false)` and return the token.

The transaction starts with `SELECT pg_advisory_xact_lock(<VAULT_LOCK_ID>)` (one constant for the whole vault), so parallel traffic letters never race for the same `n`.

## Data Model

No schema change. The vault uses `vault_entries` as migrated in the contracts spec:

```sql
CREATE TABLE vault_entries (
  token            text PRIMARY KEY,
  type             text NOT NULL CHECK (type IN ('CHILD','CITY','ADDRESS','EMAIL','PHONE')),
  n                integer NOT NULL CHECK (n > 0),
  real_value       text NOT NULL,
  normalized_value text NOT NULL,
  seeded           boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (type, n),
  UNIQUE (type, normalized_value),
  CHECK (token = '[[' || type || '_' || n || ']]')
);
```

- Only `apps/api/src/vault/` reads or writes this table. No route other than `/reveal` returns its contents.
- Rows are never updated. Unseeded rows are deleted only by `pnpm demo:reset`.
- `requests` rows written by intake hold tokens and the zone only.

## State Diagram

A vault entry has one state: it exists from first sight until `demo:reset` (unseeded) or forever (seeded). Request states belong to the agent-runtime spec; intake only creates requests in `received`.

## API Surface

### Contract additions (`packages/contract/src/api.ts`)

```ts
/** Sent by perception and the traffic script on POST /intake. */
export const INTAKE_KEY_HEADER = "x-intake-key";
```

### Environment (`.env.example`)

```bash
# Required by apps/api's POST /intake, which writes real values into the vault.
# Sent only by perception and the traffic script, never by the browser.
INTAKE_SECRET=
```

### HTTP (`apps/api`)

| Endpoint       | Auth           | Body            | Response             |
| -------------- | -------------- | --------------- | -------------------- |
| `POST /intake` | `x-intake-key` | `IntakeRequest` | `201 IntakeResponse` |
| `POST /reveal` | `x-viewer-key` | `RevealRequest` | `200 RevealResponse` |

Both keys are compared in constant time (`crypto.timingSafeEqual`).

### Module (`apps/api/src/vault/index.ts`)

```ts
import type { Kysely, Transaction } from "kysely";
import type { DB } from "@repo/db";
import type { IntakeEntity, Token, TokenType } from "@repo/contract";

type Executor = Kysely<DB> | Transaction<DB>;

/** Takes the vault-wide advisory lock for the current transaction. Call first inside db.transaction(). */
export function lockVault(trx: Transaction<DB>): Promise<void>;

/** Flow 3. Returns null for NEVER_TOKENISE values. Must run inside a transaction holding lockVault. */
export function tokenize(
  trx: Transaction<DB>,
  value: string,
  type: TokenType,
): Promise<Token | null>;

export interface Anonymized {
  text_with_tokens: string;
  /** In order of first appearance in the text, no duplicates. */
  tokens: Token[];
  /** First token of each type, for subject_token, city_token, address_token. */
  first: Partial<Record<TokenType, Token>>;
  /** Base value of the first CITY, for zoneForCity. */
  city_value: string | null;
  counts: Partial<Record<TokenType, number>>;
}
export function anonymize(
  trx: Transaction<DB>,
  text: string,
  entities: IntakeEntity[],
): Promise<Anonymized>;

/** Replaces every known token with its real value; unknown tokens stay as they are. Executor only. */
export function detokenize(db: Executor, text: string): Promise<string>;

/** Unknown tokens map to null. */
export function reveal(
  db: Executor,
  tokens: Token[],
): Promise<Record<Token, string | null>>;

/** Which of these tokens exist in the vault (for write_card). */
export function knownTokens(db: Executor, tokens: Token[]): Promise<Set<Token>>;

/** Throws RealValueError if containsValue(text, real_value) for any vault row, or for any 3+ letter word of a multi-word CHILD real_value. */
export function assertNoRealValues(db: Executor, text: string): Promise<void>;
export class RealValueError extends Error {
  readonly token: Token; // message: "text contains a real value ([[CHILD_7]])"
}

/** Distinct vault real values found in the request's shared rows (see contracts §4). Should be 0. */
export function countNamesSeen(
  db: Executor,
  request_id: number,
): Promise<number>;
```

### Replacement algorithm (`anonymize`)

1. `text = text.normalize("NFC")`.
2. Drop `NEVER_TOKENISE` entities. Tokenise the rest in text order (by `start`), which fixes token numbering (two different children → `CHILD_7`, `CHILD_8`). A `CHILD` entity whose normalised value is one word of another `CHILD` entity's value in the same request skips Flow 3 and takes that entity's token (contracts spec, name parts).
3. Build the list of `(value, token)` pairs from each entity's `text` (and, for cities, also the alias-resolved base value), deduplicated by `normalizeValue`, sorted longest first.
4. Build a normalised copy of the text with an index map back to the original (each original character maps to its normalised form, so stripped diacritics keep positions aligned).
5. For each pair, find every whole-word match (`(?<![\p{L}\p{N}])…(?![\p{L}\p{N}])`) in the normalised copy that does not overlap an earlier replacement, and record the original span.
6. Replace the recorded spans from the end of the text backwards.

The entity offsets in `IntakeEntity` are not used: Python and JavaScript count string positions differently, and matching on the value also catches repeats that perception reported only once.

### Code layout

```
apps/api/src/
  main.ts              registers the routes
  auth.ts              requireKey(header, envName) preHandler: 503 if unset, 401 if wrong
  vault/
    index.ts           re-exports
    tokenize.ts        lockVault, tokenize
    anonymize.ts       anonymize, replacement algorithm
    reveal.ts          reveal, detokenize, knownTokens
    check.ts           assertNoRealValues, RealValueError, countNamesSeen
    *.test.ts
  routes/
    intake.ts          POST /intake
    reveal.ts          POST /reveal
  runner/start.ts      startRequest(request_id): no-op stub until the agent-runtime spec replaces it
```

## Key Design Decisions

| Decision                                        | Rationale                                                                                                                                     |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Perception's models decide what is a name       | One owner for "what is personal". The vault doesn't second-guess it with its own search for names.                                            |
| Replace every occurrence of a flagged value     | The model says Tomáš is a name once; the closing "Love, Tomáš" must not leak. Matching ignores case and diacritics, so "Tomas" goes too.      |
| Name parts share the full name's token          | The prop letter signs off "Love, Peter" after "Peter Theil". A second token would make the card address a stranger and break `subject_token`. |
| Match on entity text, ignore offsets            | Python counts code points and JavaScript counts UTF-16 units; values also catch repeats.                                                      |
| No real-value check or rejection at intake      | The live letter must never fail on stage. The check guards what agents write, where leaks would come from.                                    |
| Subject = first `CHILD`                         | The writer introduces themselves first. Happy path only.                                                                                      |
| One vault-wide advisory lock per intake         | Ten parallel traffic letters can't race on `n`. Intake takes milliseconds, so serialising costs nothing.                                      |
| No cache in `assertNoRealValues`                | A few dozen rows. A cache would go stale after `demo:reset`, which runs in another process.                                                   |
| Real-value errors name the token, not the value | An agent can fix "text contains a real value ([[CHILD_7]])" without ever seeing "Tomáš".                                                      |
| One viewer, all types                           | Santa is the only human. Roles beyond one key are out of scope.                                                                               |
| `x-intake-key` on top of the network            | Cheap, and still holds if `apps/api` is ever exposed beyond the tailnet.                                                                      |
| `/reveal` writes no event                       | Events are the log of what AI and the executor did, shipped to Better Stack. A reveal is Santa looking, not an action.                        |
| `detokenize` has no HTTP endpoint               | The executor runs in the same process; one fewer way for real text to leave.                                                                  |

## Invariants

1. The raw intake `text` is never written to any table, log or event, and is never echoed in an error.
2. Every `requests`, `tasks` and `events` row written by intake contains tokens, zones and non-personal attributes only.
3. The same `(type, normalizeValue(value))` always gets the same token until `demo:reset`; numbers per type count up from 1 with no reuse in a run.
4. Seeded rows are never modified or deleted by the vault.
5. Only `apps/api/src/vault/` queries `vault_entries`.
6. Only `/reveal` and the executor turn tokens into real values; agents never receive a real value, including in error messages.
7. Fastify never logs request bodies for `/intake` or `/reveal`; vault errors carry tokens only.

## Acceptance Criteria

- [ ] After `pnpm demo:reset`, posting the live prop letter (Flow 1 body) returns `subject_token = [[CHILD_7]]` and exactly the `text_with_tokens` shown in Flow 1 (no `[[CHILD_8]]`, no new `CHILD` vault row for "Peter"); the request has `city_token = [[CITY_5]]`, `address_token = [[ADDRESS_1]]`, `zone = "US-East"`. Running reset + intake again gives the same result.
- [ ] A letter mentioning "Tomas" and "TOMÁŠ", with only "Tomáš" flagged, replaces all three with one token; a letter with "v Brně" flagged as `CITY` gets `[[CITY_2]]`; a `CHILD` entity "Santa" stays as plain text.
- [ ] Ten intakes posted in parallel with distinct new names get ten distinct, gap-free `CHILD` numbers.
- [ ] `POST /intake` without the key returns 401 and writes nothing; with `INTAKE_SECRET` unset returns 503.
- [ ] After the live letter, `POST /reveal` with `[[CHILD_7]]` and an unknown token returns `"Peter Theil"` and `null`; without the key returns 401.
- [ ] `assertNoRealValues("Dear Peter")` and `assertNoRealValues("dear peter theil")` throw with message `text contains a real value ([[CHILD_7]])`; `assertNoRealValues("Dear [[CHILD_7]]")` passes.
- [ ] `detokenize("Dear [[CHILD_7]] in [[CITY_5]], [[CITY_99]]")` returns `"Dear Peter Theil in New York, [[CITY_99]]"`.
- [ ] `countNamesSeen` returns 0 for the live request after intake, and 1 after a test writes "Peter" into one of its events.
- [ ] A grep of the API logs during a full run finds no vault `real_value`.
- [ ] `pnpm --filter @repo/api test`, `pnpm check` and `pnpm build` pass.

## Out of Scope

Deleting or forgetting individual entries (beyond `demo:reset`), roles beyond one viewer key, caching, encryption at rest beyond the managed Postgres default, `GET /requests/:id/delivery` (executor spec), the `/stats` endpoint itself, and the real `startRequest` (agent-runtime spec).

## Authors

- Filip Zitny: product direction and decisions
- Claude: draft
