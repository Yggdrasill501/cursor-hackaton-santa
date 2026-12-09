# Seed and traffic: a busy North Pole

> Purpose: background letters that run through the real pipeline before the live letter, so the control room shows a working operation rather than one lonely request.

## Overview

The seed itself (organisations, items, stock, pinned vault) is done: `packages/db/src/seed-data.ts`, `pnpm db:seed`, `pnpm demo:reset` (contracts spec §5).

This spec adds one script, `pnpm traffic`, that posts about 10 short, typed letters to `POST /intake` with `source: "traffic"`. They go through the real vault, the real agents (every lane on `luna`, contracts `TRAFFIC_MODEL`) and the real executor. Nothing is faked; they just skip the camera.

Stage order: `pnpm demo:reset` → `pnpm traffic` (about two minutes before going on) → the live drone letter.

## Rules (from the contracts spec)

- Letters mention only seeded children (`Eliška`, `Matěj`, `Aino`, `Jakub`, `Sofie`, `Vojtěch`) and the Czech seeded cities (`Ostrava`, `Brno`, `Plzeň`, `Olomouc`; never `New York`), so the live letter still gets `[[CHILD_7]]`, `[[CITY_5]]` and `[[ADDRESS_1]]`.
- **Never ask for a robot army.** Only well-stocked items (plush reindeer, picture book, paint set), so Prague's alert and Rovaniemi's three robot armies are untouched for the live letter.
- No addresses, emails or phone numbers.
- At least one letter is naughty, so the log shows HQ stopping at `judged`.

## The script

`scripts/traffic.ts` (run with `tsx`, `pnpm traffic` at the root):

1. Reads `API_URL` and `INTAKE_SECRET` from the root `.env`.
2. Holds 10 letters as constants, each with its `entities` written by hand (`{ text, type, start, end }`, `CHILD` and `CITY` only) and `attrs` (`age_band`, `wish`).
3. Posts them one every 3 seconds with `x-intake-key`, printing `request <id> <subject_token>`. No `capture` field.
4. Exits non-zero if any intake fails. It does not wait for the agents.

Example letter: `"Dear Santa, I am Aino from Plzeň and I am 5. I fed the birds all winter. Could I have a plush reindeer?"`, entities `Aino` (CHILD), `Plzeň` (CITY), attrs `{ age_band: "0-5", wish: "plush reindeer" }`.

## Acceptance Criteria

- [ ] After `pnpm demo:reset` and `pnpm traffic`: 10 requests, about 9 `delivered` and 1 `judged` (naughty), no alerts, Prague still has 0 robot armies and Rovaniemi 3.
- [ ] The live letter afterwards still gets `[[CHILD_7]]`, `[[ADDRESS_1]]`, `[[CITY_5]]`.
- [ ] `/stats` for every traffic request reports `names_seen 0`.
- [ ] Total model cost for one traffic run is under $1.

## Out of Scope

Generating letters with a model, continuous traffic during the pitch, load testing.

## Authors

- Filip Zitny: product direction and scope
- Claude: draft
