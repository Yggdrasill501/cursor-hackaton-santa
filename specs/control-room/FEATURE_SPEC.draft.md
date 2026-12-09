# Control room: the live demo slide

> Purpose: what each region of the live demo slide shows and where its data comes from. The look is in `specs/control-room-design` (concept pages) and the "platform look" already in `apps/web`.

## Overview

The control room is slide 3 of the deck (`apps/web/src/components/demo/demo-slide.tsx`), fullscreen on the projector, read from across the room, never touched. It is already built. It polls `apps/api` every second through `use-live.ts` (tokens only, polling spec) and fetches real values only through its own Next.js route handlers (`/api/viewer/reveal`, `/api/viewer/delivery`), which add `x-viewer-key` on the server.

The one idea it must land: **the AI saw tokens; reality happened with real names.**

## Regions and data

| Region                | Shows                                                                                                                                                                                  | Source                                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Header + status       | "Santa's control room", the live request's status badge                                                                                                                                | `/requests` (newest `source = "drone"` request)                                                                  |
| Alert bar             | "Workshop Prague is out of red bikes", opened then resolved                                                                                                                            | `alert_opened` / `alert_resolved` events                                                                         |
| Letter                | Three checks (Drone read the letter, Names replaced with tokens inside Santa's walls, Raw photo deleted), then the letter in tokens (`Child_7`, `City_2`, `Address_1`) and the verdict | `capture_received`, `anonymised`, `raw_deleted` events; `requests.text_with_tokens`, `verdict`, `verdict_reason` |
| Agents                | The four lanes (plus HQ) with org, model badge (fallback shown as "Grok → GPT-6.2 Sol"), status                                                                                        | `/tasks?request_id=`, `lane_*` and `model_fallback` events                                                       |
| Event log             | Every event in display form: time, agent, model or "no model", action, summary                                                                                                         | `/events?since=` (incremental)                                                                                   |
| What Grok saw         | The card lane's brief and the card exactly as Grok wrote it, in tokens                                                                                                                 | card task `input` and `output.text_with_tokens`                                                                  |
| What's under the tree | The detokenised card ("Dear Tomáš…"), the tag "Tomáš: red bike", the place "Vánoční 24, Brno"; "No card: the card lane failed" if `card_text` is null                                  | `/api/viewer/delivery` once the request is `delivered`; tag name via `/api/viewer/reveal` of `subject_token`     |
| Stat card             | 6 organisations · 4 models · 12 actions · 0 names seen. Label: "Workers: swappable. Data: never seen."                                                                                 | `/stats?request_id=`                                                                                             |

## Rules

- Tokens are always displayed as `Child_7` (`displayText` / `displayToken`), never `[[CHILD_7]]`.
- Real values appear only in "What's under the tree" and its tag, styled clearly differently from token chips.
- Background traffic shows in the event log only; the panels follow the live drone letter.
- The **Preview** button plays the sample run in `preview.ts` and is labelled as a preview on screen. It is never presented as live.
- Nothing in the browser holds `VIEWER_SECRET`.

## Acceptance Criteria

- [ ] With the API, the agents and the executor running, the live letter fills every region within one poll of each event, with no console errors.
- [ ] The stat card shows the numbers from `/stats`, not constants.
- [ ] Viewing page source and network calls in the browser shows no real name except in the two viewer responses.
- [ ] Readable from the back of the room: body text at least 18 px at 1920×1080.

## Out of Scope

Interaction, navigation beyond the deck, an organisation graph with animated edges (nice to have, not on the demo path).

## Authors

- Filip Zitny: product direction and scope
- Claude: draft
