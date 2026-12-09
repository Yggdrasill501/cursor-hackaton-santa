# Perception: the drone reads the letter

> Purpose: how one photo of a child's letter becomes text, detected entities and attributes for `POST /intake`, without the photo or the text ever reaching a shared table, a log or a cloud AI.

## Overview

Perception is what happens after the phone taps **Send to Santa**. The `capture` spec receives the upload, writes the letter photo to a private temp folder and calls `pipeline.process_capture(capture)` in the background. Perception takes it from there:

1. **Read:** Qwen2.5-VL reads the letter into text and names the wish.
2. **Drop the photo:** the file is deleted right after the read.
3. **Detect:** GLiNER plus regex find names, places and contact details, and regex turns the written age into an age band.
4. **Hand off:** everything goes to `apps/api` `POST /intake`. The vault tokenises it there, and the control room shows `Child_7`.

**Letter only, no audio.** The drone scans the letter and does not listen. Whisper is cut, and nothing on screen or in the pitch claims audio. The pitch line "The drone reads this letter" stays true.

Perception runs on the laptop, in the same FastAPI process as capture. The one model that sees the photo, `qwen2.5vl:7b`, runs on Ollama on `santa-models` (Better Stack Cloud, Prague), reached over Tailscale. That is still inside Santa's walls, so the trust boundary holds. GLiNER and the regex run on the laptop.

## Product Integration

| Neighbour                   | How perception relates                                                                                                                                                                                                  |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `capture` (spec 1)          | Owns the page, `POST /capture`, the drone code, the busy flag (one capture at a time) and the temp folder, including the `finally` that deletes it. Perception owns `pipeline.process_capture` only.                    |
| `santa-models` (Ollama)     | Runs `qwen2.5vl:7b`. Perception sends it the photo at `OLLAMA_HOST`. This is the only place the photo goes.                                                                                                             |
| `apps/api` `POST /intake`   | Perception's only output, using `IntakeRequest` from `packages/contract/src/api.ts` unchanged. The vault tokenises, writes the request and the `capture_received` / `raw_deleted` / `anonymised` events, and starts HQ. |
| Control room (spec 6)       | Never calls perception. It sees the result through what `/intake` writes.                                                                                                                                               |
| `seed-and-traffic` (spec 7) | Does not use perception. Background letters go straight to `/intake` with `source: "traffic"`.                                                                                                                          |

## Interaction Design

Perception has no UI of its own. What people see:

- **Phone:** capture's "Sent. Watch the control room." The phone is not shown after that.
- **Control room:** when processing finishes (Qwen on CPU dominates the time), the letter panel switches from "Waiting for the drone's letter…" to the tokenised text, and three checks tick:
  - _Drone read the letter_
  - _Raw photo deleted_
  - _Names replaced with tokens, inside Santa's walls_
- **Operator terminal:** one log line per stage, with the capture ID, timings and counts only. A failure prints one clear line, such as `capture 3f2a… failed: vision timeout after 90 s, rescan`. The operator recovers by sending a new capture from the phone.

## Terminology

| Term        | User-facing             | Code                     | Definition                                                                                           |
| ----------- | ----------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------- |
| Capture     | "Drone read the letter" | `Capture` (capture spec) | One uploaded letter photo, handed over as a file in a private temp folder.                           |
| Letter text | (never shown raw)       | `letter_text`            | Qwen's verbatim reading of the letter. Holds real names. Goes only into `/intake` `text`.            |
| Entity      | -                       | `IntakeEntity`           | `{ text, type, start, end }`: a character span in `letter_text` with a `TokenType`.                  |
| Wish        | -                       | `attrs.wish`             | Short phrase for what the child asks for ("Robotic toy army"). A hint for HQ, never a name or place. |
| Age band    | "ages 6–8"              | `attrs.age_band`         | `"0-5"`, `"6-8"`, `"9-12"` or `"13+"`, from the age written in the letter.                           |

## User Roles & Permissions

Perception has no routes and no callers other than capture's background task. Access control (the drone code, the lockout, binding to `127.0.0.1`) belongs to the capture spec. `/health` stays as capture defines it.

## User Flows

### Flow 1: Letter to intake (happy path)

**Entry point:** capture's background task calls `await process_capture(capture)`.

**Preconditions:**

- GLiNER is loaded. It loads once at startup, before uvicorn accepts requests.
- Ollama at `OLLAMA_HOST` serves `qwen2.5vl:7b`.
- `capture.letter_path` exists.

**Steps:**

1. **Prepare.** Read `letter_path` into memory and decode it with Pillow. Apply the EXIF rotation, resize so the long edge is at most 1280 px, and re-encode as JPEG at quality 85, in memory.
2. **Read.** Call Ollama `POST /api/chat` with model `qwen2.5vl:7b`, the image (base64), `temperature: 0`, a 90 s timeout, and `format` set to this JSON schema: `{ letter_text: string, wish: string }`, both required. The prompt asks Qwen to:
   - transcribe the letter exactly as written, keeping the original spelling and turning line breaks into spaces;
   - leave out words that are crossed out or scribbled over (the prop letter has one under the address line);
   - give `wish` as the gift asked for in at most 4 words, or `""`.
     Qwen keeps the line breaks anyway (B1 spike), so the code collapses all whitespace in `letter_text` to single spaces before step 4. It also writes "7 years" with a space, which shifts the later offsets by one compared with the fixture.
3. **Drop the photo.** In a `finally` around steps 1–2, delete `letter_path` (`unlink(missing_ok=True)`) and drop the in-memory buffers, whether the read succeeded or not. From here on, `raw_deleted = true`. Capture's `finally` still deletes the whole folder as the backstop.
4. **Detect entities** in `letter_text` (see "Entity detection").
5. **Attributes** (see "Attributes"):
   - Age: regex → `age_band`.
   - Wish: run entity detection on `wish`. If it finds any entity, or `wish` is empty, leave `wish` out.
6. **Intake.** `POST {API_URL}/intake` with the header `x-intake-key: $INTAKE_SECRET` (vault spec) and this body:
   ```json
   {
     "source": "drone",
     "text": "<letter_text>",
     "entities": ["...sorted by start..."],
     "attrs": { "age_band": "6-8", "wish": "Robotic toy army" },
     "capture": { "audio_seconds": 0, "frames": 1, "raw_deleted": true }
   }
   ```
   The timeout is 10 s. On a network error or a 5xx, retry twice with a 1 s pause.
7. **Forget.** Log `capture 3f2a… → request 1, subject [[CHILD_7]], 5 entities, vision 41.2 s, total 43.0 s`, then return. `letter_text`, `wish` and the entities go out of scope.

**Result:**

- A `requests` row with `source = "drone"`.
- The three capture events.
- HQ running.
- Perception keeps nothing.

**Error handling.** On any of these failures, `process_capture` logs one line, keeps nothing and sends nothing to `/intake`. It never raises past its own boundary.

| Failure                                                                                        | Log reason                                         |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Image can't be read or decoded                                                                 | `bad image`                                        |
| Ollama unreachable, errors, or takes longer than 90 s                                          | `vision unavailable` / `vision timeout after 90 s` |
| Output isn't valid JSON for the schema, or `letter_text` is empty                              | `vision returned no letter`                        |
| No `CHILD` entity found                                                                        | `no child found`                                   |
| `/intake` still fails after the retries, or answers 4xx (e.g. 401 for a wrong `INTAKE_SECRET`) | `intake failed: <status>`                          |

The photo is already gone in every case after step 3. The way to recover is always to send a new capture.

## Entity detection

**Input:** one string (`letter_text`, or `wish` in step 5).

**Output:** `IntakeEntity[]`. `start` and `end` are Python `str` indices into that string (code points). These match the JS indices for this text, since no emoji or astral characters are expected.

1. **GLiNER** `urchade/gliner_multi_pii-v1`, threshold 0.5. Labels map to types:

   | GLiNER label     | Type      |
   | ---------------- | --------- |
   | `person`         | `CHILD`   |
   | `city`           | `CITY`    |
   | `street address` | `ADDRESS` |
   | `email`          | `EMAIL`   |
   | `phone number`   | `PHONE`   |

2. **Regex.** Always runs, and adds to what GLiNER found:
   - `EMAIL`: a standard email pattern.
   - `PHONE`: `+420`-style or 9-digit groups (`\+?\d{3}[ ]?\d{3}[ ]?\d{3}(?:[ ]?\d{3})?`).
   - `CITY`: every whole-word occurrence of a key in `CITY_ZONES` or `CITY_ALIASES`, compared with `normalize_value`.
   - `ADDRESS`: `<Capitalised word(s)> <house number>` directly followed by `, <known city>`, e.g. `Vánoční 24, Brno`. The span covers only the street and the number.
   - `ADDRESS`: a street with no house number, case-insensitive: `\b(?:\d{1,4}\s+)?[\p{L}]+\s+(?:st|street|ave|avenue|rd|road|blvd)\b\.?` (Python `regex`, or `[^\W\d_]` with `re`). The prop letter's "west st." is caught this way, dot included; GLiNER alone misses a lowercase street.
3. **Split addresses.** If an `ADDRESS` span contains a known city, cut it so it ends before the comma and the city. The city becomes its own `CITY` span. So "Vánoční 24, Brno" always gives `[[ADDRESS_1]]` and `[[CITY_2]]`, and the zone is `CZ-South`, not the `CZ` fallback.
4. **Drop** any entity whose `normalize_value(text)` is in `NEVER_TOKENISE`. "Dear Santa" stays as plain text.
5. **Propagate.** For every value detected, tag every other whole-word occurrence of it in the text with the same type, compared with `normalize_value`. For a multi-word `CHILD` value, do the same for each of its words of 3+ letters that is not in `NEVER_TOKENISE`. So "Love, Peter" is tagged `CHILD` because "Peter Theil" was found, and the vault gives it the full name's token (contracts spec, name parts).
6. **Resolve overlaps.** Keep the longer span. On a tie, regex `ADDRESS` wins, then `EMAIL`, `PHONE`, `CITY` and `CHILD`. Sort the result by `start`. The order matters: the vault takes the first `CHILD` as the subject and numbers tokens in text order, so Peter Theil is `CHILD_7`.

**Mirrors.** `NEVER_TOKENISE`, `normalize_value`, `CITY_ZONES`, `CITY_ALIASES` and the `IntakeRequest` Pydantic models live in `services/perception/perception/contract.py`. A header comment points at their TypeScript sources: `packages/contract/src/tokens.ts`, `packages/contract/src/api.ts` and `packages/db/src/seed-data.ts`.

**Expected on the prop letter** (contracts spec, §5):

| Text          | Type    | Start–end | Token           |
| ------------- | ------- | --------- | --------------- |
| `Peter Theil` | CHILD   | 22–33     | `[[CHILD_7]]`   |
| `west st.`    | ADDRESS | 160–168   | `[[ADDRESS_1]]` |
| `NY`          | CITY    | 169–171   | `[[CITY_5]]`    |
| `Peter`       | CHILD   | 178–183   | `[[CHILD_7]]`   |

Offsets are into `services/perception/fixtures/prop-letter.txt`. "Santa" and "anti-christ" are not entities.

## Attributes

- **Age:** the first match of `\b(?:I am|I'm|I’m|age)\s+(\d{1,2})(?!\d)` (case-insensitive) in `letter_text`. It ends on `(?!\d)`, not `\b`, because the prop letter says "I am 7years old" with no space, and `\b` between "7" and "y" never matches. If there is no match, `age_band` is left out. Qwen is never asked for the age.

  | Age  | `age_band` |
  | ---- | ---------- |
  | 0–5  | `"0-5"`    |
  | 6–8  | `"6-8"`    |
  | 9–12 | `"9-12"`   |
  | 13+  | `"13+"`    |

- **Wish:** Qwen's `wish`, trimmed to at most 40 characters. It is kept only if entity detection finds nothing in it.

The exact age stays in `letter_text`, and from there in `text_with_tokens`, as the contracts spec defines. The band exists so HQ and the lanes can match items to age ranges without reading the age.

## Interface

```python
# services/perception/pipeline.py
async def process_capture(capture: Capture) -> None:
    """Read the letter, delete the photo, detect entities, POST /intake. Never raises."""
```

`Capture` is defined in the capture spec. Perception uses `id`, `letter_path` and `received_at`. With audio cut, the capture spec drops `audio_path` and `audio_seconds` (see "Changes elsewhere").

## Configuration

Everything comes from the root `.env`. Perception adds no variables of its own; `INTAKE_SECRET` comes from the vault spec.

| Variable        | Use                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `OLLAMA_HOST`   | Ollama with `qwen2.5vl:7b`: `santa-models` by its Tailscale IP, because Ollama rejects unknown Host headers. Raw photos go here and nowhere else. Fallback: the laptop's own Ollama. |
| `API_URL`       | `apps/api`, for `POST /intake`.                                                                                                                                                      |
| `INTAKE_SECRET` | Sent as `x-intake-key` on `POST /intake`. If it is empty, perception logs `INTAKE_SECRET is not set` at startup and every capture fails with `intake failed: 401`.                   |

## Layout

```
services/perception/
  main.py              (capture spec) loads GLiNER at startup via perception.entities
  pipeline.py          process_capture: steps 1–7, logging
  perception/
    contract.py        mirrors: NEVER_TOKENISE, normalize_value, CITY_ZONES, CITY_ALIASES, IntakeRequest (Pydantic)
    vision.py          resize + the Ollama call
    entities.py        GLiNER + regex + split / drop / propagate / overlap
    attrs.py           age band, wish filter
  tests/               pytest
```

Dependencies: drop `faster-whisper`; add `pillow`, and `protobuf` directly (the mDeBERTa tokenizer GLiNER loads needs it, and it used to arrive through faster-whisper). Dev dependencies add `pytest`.

## Key Design Decisions

| Decision                                           | Rationale                                                                                                                                                  |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Letter only, Whisper cut                           | Saves time and a model. Claiming audio that isn't processed would break the honesty rule, so audio is removed everywhere instead.                          |
| Qwen on `santa-models`, not the laptop             | The laptop is too slow for Qwen2.5-VL 7B. `santa-models` is inside Santa's walls (Better Stack, Prague, over Tailscale), so the boundary holds.            |
| Perception on the laptop, inside capture's process | Capture already lives there behind Funnel. The hand-off is a function call, with no second hop for the raw file.                                           |
| Delete the photo straight after the read           | `raw_deleted` is true when `/intake` is called, and it's easy to check in code review. Capture's folder cleanup is the backstop.                           |
| Age by regex, wish by Qwen                         | The age is deterministic and checkable. The wish needs reading comprehension. Running the wish through entity detection stops a name leaking into `attrs`. |
| Regex always on top of GLiNER                      | GLiNER misses things. Known cities, the address pattern and propagation make the prop letter come out the same on every run.                               |
| No Llama second check                              | It adds seconds, and the vault's real-value checks already guard everything downstream.                                                                    |
| Failures only in the operator log                  | The phone isn't shown after sending. The control room keeps waiting, and the operator rescans.                                                             |

## Invariants

- The photo goes to exactly one place: Ollama at `OLLAMA_HOST`, inside Santa's trust boundary. It is never logged and never sent to `apps/api`.
- `letter_path` is deleted before `/intake` is called, and on every failure path.
- `letter_text`, entity texts and `wish` never appear in logs, including logged exception messages, and are never kept after `process_capture` returns.
- Perception's only network writes are the Ollama call and `POST /intake`.
- `capture.audio_seconds` is always `0`. Nothing in perception touches audio.
- Every `CHILD`, `CITY` or `ADDRESS` value found once is tagged at every whole-word occurrence in the text.
- A capture with no `CHILD` entity never reaches `/intake`.
- `process_capture` never raises, so capture's busy flag is always cleared.

## Changes elsewhere (done together with this spec)

- **`specs/capture`:**
  - The page drops the voice slot, **Hold to record** and the microphone permission. **Send to Santa** needs only the letter.
  - `POST /capture` drops the `audio` and `audio_seconds` parts.
  - `Capture` drops `audio_path` and `audio_seconds`.
  - The raw-data invariant changes from "only between the phone and the laptop" to "only between the phone, the laptop and `santa-models`, inside Santa's walls".
- **`specs/vault`:** remove Whisper from the perception row, and use `audio_seconds: 0` in the Flow 1 example.
- **Control room** `CHECKS` labels (`apps/web/src/components/demo/demo-slide.tsx`): "Drone read the letter", "Names replaced with tokens, inside Santa's walls", "Raw photo deleted".
- **`AGENTS.md`, `docs/plan.md`, `specs/README.md`:**
  - Remove audio and Whisper.
  - Raw images stay inside Santa's trust boundary (the laptop plus `santa-models`), not just on the laptop.
  - Plan beat 0 becomes "photographs the letter".
- **`scripts/models.sh`:** drop Whisper. `qwen2.5vl:7b` is pulled on `santa-models`, and the laptop caches only GLiNER.

## Acceptance criteria

- [ ] A capture of the prop letter, after `pnpm demo:reset`, gives a request with `[[CHILD_7]]` (twice, no `[[CHILD_8]]`), `[[ADDRESS_1]]`, `[[CITY_5]]`, zone `US-East` and `age_band "6-8"`, with "Santa" untouched and no trace of the crossed-out word. It does so three runs out of three.
- [ ] Qwen's reading of `fixtures/prop-letter.jpg` matches `fixtures/prop-letter.txt` closely enough that the four entities above are found (a manual check on `santa-models`, before 16:30).
- [ ] Unit tests, with no models:
  - [ ] On `fixtures/prop-letter.txt`, with a stub GLiNER that only finds "Peter Theil", regex and propagation still give the four expected entities with the offsets above.
  - [ ] `"Vánoční 24, Brno"` splits into ADDRESS + CITY; `"west st. NY"` gives ADDRESS `west st.` + CITY `NY`.
  - [ ] "Santa" is dropped.
  - [ ] `"I'm 7"` and `"I am 7years old"` give `"6-8"`, and `"I am 10"` gives `"9-12"`.
  - [ ] A wish of `"robots like Peter's"` is dropped.
- [ ] With Ollama stopped, a capture logs `vision unavailable`, deletes the photo, sends nothing and clears capture's busy flag.
- [ ] `letter_path` is gone by the time `/intake` receives the request (checked with a stub `/intake` in a test).
- [ ] A grep of the perception log after a full run finds no letter text, no real names and no base64 data.
- [ ] `uv run ruff check` and `uv run pytest` pass. `pnpm check` and `pnpm build` pass.

## Out of scope

- The capture page, `POST /capture`, the drone code, Funnel and `/health` (capture spec).
- Tokenisation, zones and the capture events (the vault, via `/intake`).
- Audio of any kind.
- Multi-page letters, or several photos per capture.
- Progress reporting back to the phone.

## Authors

- Filip Zitny: product direction and scope
- Claude: draft
