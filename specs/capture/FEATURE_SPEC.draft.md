# Capture: the elf-drone page

> Purpose: the phone page that grabs one frame of the kid's letter, and the perception endpoints that receive it behind a short code.

## Overview

The phone is the elf-drone. It opens a single static page served by the perception service on the laptop, through Tailscale Funnel. The presenter types a short code (for example `1234`), points the camera at the letter, taps **Scan letter** and taps **Send to Santa**. The phone scans the letter; it does not listen. The photo goes to the laptop in one upload. The phone says "Sent" right away, and the control room takes it from there.

This is beat 0 of the demo ("Drone") and the one button that starts the whole chain. The letter photo is raw data, so the page and the endpoint follow the privacy boundary strictly: the raw image exists only in the phone's memory, in a private temporary folder on the laptop, and on `santa-models` while the vision model reads it, all inside Santa's walls. The perception pipeline deletes it after processing. No raw byte ever reaches `apps/api`, a cloud AI, a log or a shared table.

This spec covers the page, the code check, the upload endpoint and the hand-off to the pipeline. What happens to the photo after the hand-off (Qwen2.5-VL on `santa-models`, GLiNER, `/intake`, the `raw_deleted` event) belongs to the `perception` spec.

## Product Integration

| Adjacent                       | How capture fits                                                                                                                                                                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `perception` (spec 2)          | Same FastAPI service, same process. Capture writes the file and calls `process_capture`; perception owns everything after that.                                                                                                               |
| `contracts` (spec 0)           | No contract change. `capture_received`, `raw_deleted` and `anonymised` are still written by `apps/api` `/intake`, so the control room lights up when processing finishes (30–60 s after the tap). The phone covers the gap by showing "Sent". |
| `control-room-design` (spec 6) | Shows "Drone capture received" once `/intake` lands. Nothing on the projector depends on the phone.                                                                                                                                           |
| `observability` (spec 10)      | The Better Stack uptime monitor watches `<CAPTURE_PUBLIC_URL>/health`, which stays public and unauthenticated.                                                                                                                                |
| `logo` (spec 11)               | The page uses `mark-animated.svg` (rotors spin while sending) and `favicon-180.png` as the home-screen icon.                                                                                                                                  |
| Blinder look (`specs/design`)  | Night background, light text, the hat red is the only red and appears only on the Send button while uploading.                                                                                                                                |

## Interaction Design

The page targets **iPhone Safari**, portrait, one hand. Buttons are large (at least 64 px tall) and sit at the bottom of the screen within thumb reach. The page loads nothing from outside the perception service: no web fonts, no CDNs, no analytics. It uses the system font stack and the colours from the Blinder look.

### Screen 1: Unlock

- Drone logo, the word **Blinder**, and one field: "Drone code", numeric keypad (`inputmode="numeric"`, `autocomplete="off"`).
- One button: **Start drone**.
- Tapping it checks the code with the server, then asks for the camera. On success it moves to screen 2.
- A remembered code (see Flow 1) skips the field. The screen then shows only **Start drone**, because iOS needs a tap before it opens the camera.

### Screen 2: Drone

From top to bottom:

1. **Viewfinder:** the live rear-camera feed fills the top two-thirds, with a thin frame guide ("Fit the letter here").
2. **Letter slot:** empty outline, or a thumbnail of the grabbed frame with a tick.
3. **Scan letter:** a short white flash over the viewfinder confirms the grab.
4. **Send to Santa:** full width, disabled until the Letter slot is filled. While uploading, the button turns hat red and the drone logo's rotors spin.

Repeating **Scan letter** replaces the slot. There is no delete: retaking is the only edit.

### Screen 3: Sent

- A big tick, **"Sent. Watch the control room."**, and the drone logo.
- One button: **New capture**, which clears the slot and returns to screen 2 with the camera still live.

### Messages

Shown as a single line above the buttons, replaced by the next action:

| Situation                     | Message                                                                 |
| ----------------------------- | ----------------------------------------------------------------------- |
| Wrong code                    | "Wrong code" (back to screen 1, field cleared)                          |
| Capture locked (423)          | "Drone locked. Restart perception on the laptop."                       |
| Busy (409)                    | "Santa is still reading the last letter. Try again in a moment."        |
| Network error or 5xx on send  | "Upload failed. Tap Send to retry." (slot kept)                         |
| Capture disabled (503)        | "Capture is not set up on the laptop."                                  |
| Camera denied                 | "The camera is blocked. Allow it in Settings › Safari, then reload."    |
| Page returned from background | Viewfinder replaced by a **Resume drone** button (iOS stops the stream) |

## Terminology

| Term         | User-facing  | DB/Code                                   | Definition                                                                                           |
| ------------ | ------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Elf-drone    | "drone"      | —                                         | The phone running the capture page.                                                                  |
| Capture      | —            | `Capture`, `capture_id`                   | One upload: exactly one letter frame.                                                                |
| Letter frame | "Letter"     | form field `letter`, `letter.jpg`         | One JPEG grabbed from the viewfinder.                                                                |
| Drone code   | "Drone code" | `CAPTURE_SECRET`, header `x-capture-code` | Short numeric code (4–8 digits) the presenter types once. It is the shared secret in `docs/plan.md`. |
| Funnel URL   | —            | `CAPTURE_PUBLIC_URL`                      | The public `https://<laptop>.<tailnet>.ts.net` address that Funnel maps to perception.               |

## User Roles & Permissions

| Who                        | Can                                                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Anyone with the Funnel URL | Load the page (`GET /`, static files) and `GET /health`. Nothing else.                                                                  |
| Anyone with the drone code | Verify the code and upload captures.                                                                                                    |
| The laptop operator        | Set or change the code (`CAPTURE_SECRET` in `.env`, then restart perception), unlock after a lockout (restart), turn Funnel on and off. |

There is one code for everyone and no user accounts.

## User Flows

### Flow 1: Unlock the drone

**Entry point:** the presenter opens `CAPTURE_PUBLIC_URL` in Safari (a bookmark or home-screen icon).

**Preconditions:** perception is running, Funnel is on (`tailscale funnel --bg 8000`), and `CAPTURE_SECRET` is set.

**Steps:**

1. The page loads. If `localStorage` has a code, the field is hidden.
2. The presenter types the code (if needed) and taps **Start drone**.
3. The page sends `POST /capture/verify` with the code in `x-capture-code`.
4. On 204 the page stores the code in `localStorage` (key `blinder.droneCode`) and calls `getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })`.
5. iOS shows one camera prompt (only the first time for this site). On grant, the viewfinder starts and the page requests a screen wake lock.

**Result:** screen 2 with a live viewfinder and an empty slot.

**Error handling:**

- 401: the page deletes the stored code, clears the field and shows "Wrong code".
- 423 and 503: the matching message is shown, and the code is kept.
- Permission denied: the denied message is shown, and the code is kept.
- Wake lock unavailable or refused: ignored silently.

### Flow 2: Capture and send

**Entry point:** screen 2.

**Preconditions:** the camera stream is live, and a code is stored.

**Steps:**

1. **Scan letter:**
   - The page draws the current video frame onto a canvas, scaled down so the long edge is at most 2048 px.
   - It encodes the canvas with `canvas.toBlob("image/jpeg", 0.9)`, shows the thumbnail and fills the Letter slot.
2. **Send to Santa:** the button turns hat red and is disabled during the upload, and the rotors spin. The page sends `POST /capture` as multipart with `letter`, plus the `x-capture-code` header.
3. **Server:**
   - It checks the code, the lock, the busy flag and the part.
   - It writes the file into a fresh private temporary folder.
   - It marks perception busy, schedules `process_capture` as a background task and answers `202 { capture_id }`.
4. **Phone:** on 202 it drops the blob, revokes the thumbnail URL and shows screen 3.

**Result:** perception has one capture queued. The phone holds no raw data. About 30–60 s later `/intake` writes `capture_received`, and the control room shows "Drone capture received".

**Error handling:**

- 401: the stored code is deleted and the page returns to screen 1. The Letter slot stays in memory, so the presenter can send again after unlocking.
- 409 and 423: the message is shown and the slot is kept.
- Network error or 5xx: "Upload failed. Tap Send to retry." The slot is kept.
- 413 and 422: these mean a page bug. The page shows "Upload rejected (<status>)" and keeps the slot.

### Flow 3: New capture

**Entry point:** screen 3, **New capture**.

**Steps:** the page clears the slot and the message line, then returns to screen 2. The camera stream stays live.

**Result:** screen 2, empty slot.

### Flow 4: Resume after background

**Entry point:** the page becomes visible again (`visibilitychange`) and the stream's tracks have ended. This happens on iOS after a lock screen or an app switch.

**Steps:** the viewfinder shows **Resume drone**. Tapping it runs `getUserMedia` again and requests the wake lock again. A filled slot is kept, because it is still in memory.

### Flow 5: Lockout and recovery (operator)

1. Every wrong code on `/capture/verify` or `/capture` adds one to an in-memory counter and is answered after a 1 s delay.
2. At 20 wrong codes since perception started, capture locks. From then on, both endpoints answer 423 before checking the code. Perception logs `capture locked after 20 wrong codes` at WARNING.
3. The operator restarts perception (`pnpm perception:dev`), which resets the counter. To change the code, edit `CAPTURE_SECRET` in `.env` first.

## Data Model

No database tables. All state lives in the perception process's memory or in temporary files.

**Process state (`services/perception/capture.py`):**

| Field          | Type          | Meaning                                                  |
| -------------- | ------------- | -------------------------------------------------------- |
| `failed_codes` | `int`         | Wrong codes since start. Never resets except on restart. |
| `locked`       | `bool`        | `failed_codes >= 20`.                                    |
| `busy`         | `str \| None` | `capture_id` currently being processed, or `None`.       |

**Capture handed to the pipeline:**

```python
@dataclass(frozen=True)
class Capture:
    id: str            # uuid4().hex
    dir: Path          # private temp folder, mode 0700
    letter_path: Path  # dir / "letter.jpg"
    received_at: datetime
```

**Temporary folders:** each capture goes in `tempfile.mkdtemp(prefix="blinder-capture-")`, inside one parent folder: `$TMPDIR/blinder-captures/`, mode 0700, created on startup. On startup, any leftover folders under that parent are deleted.

**Phone storage:** `localStorage["blinder.droneCode"]` holds only the code. The raw photo exists only as an in-memory `Blob` and one object URL for the thumbnail. The page registers no service worker, and every page response is sent with `Cache-Control: no-store`.

## State Diagram

**Phone:**

```
            ┌──────────── 401 ─────────────┐
            ▼                              │
  [Unlock] ──Start drone + 204 + grant──► [Drone: slot] ───Send──► [Sending] ──202──► [Sent]
     ▲  │                                   ▲     │  ▲                  │                 │
     │  └─ 423 / 503 / denied: message      │     │  └── 409/423/5xx/net: message, slot kept
     │                                      │     └─ tracks ended ─► [Resume drone] ─tap─┘
     │                                      └──────────── New capture ──────────────────────┘
```

**Server:**

```
[idle] ──202──► [busy(capture_id)] ──process_capture returns or raises──► [idle]
any state ──20th wrong code──► [locked] (until restart)
```

## API Surface

All capture routes live in `services/perception/capture.py` (a FastAPI `APIRouter`) and are mounted in `main.py`. They are reachable through Funnel.

| Method and path        | Auth             | Response                                                                |
| ---------------------- | ---------------- | ----------------------------------------------------------------------- |
| `GET /`                | none             | `static/capture.html`, `Cache-Control: no-store`                        |
| `GET /static/*`        | none             | `drone.svg` (copy of `specs/logo/mark-animated.svg`), `favicon-180.png` |
| `GET /health`          | none             | `{ "ok": true }` (unchanged)                                            |
| `POST /capture/verify` | `x-capture-code` | `204` on success                                                        |
| `POST /capture`        | `x-capture-code` | `202 { "capture_id": "<hex>" }`                                         |

**`POST /capture`** is `multipart/form-data` with one part:

| Part     | Rule                                   |
| -------- | -------------------------------------- |
| `letter` | Required. `image/jpeg`. At most 10 MB. |

**Check order** (the first match wins; applies to both POST routes):

1. `CAPTURE_SECRET` is unset, or not 4–8 digits: `503 { "error": "capture_disabled" }`.
2. Locked: `423 { "error": "locked" }`.
3. Code missing or wrong (`hmac.compare_digest`): wait 1 s, add one to `failed_codes`, then `401 { "error": "bad_code" }`.
4. (`/capture` only) Busy: `409 { "error": "busy" }`.
5. (`/capture` only) The `letter` part is missing or has the wrong type: `422 { "error": "letter" }`. Over 10 MB: `413 { "error": "letter_too_large" }`. Size is enforced while streaming the part to disk, not after.

**Hand-off:**

- `busy` is set before the 202 is returned.
- The background task runs `await pipeline.process_capture(capture)` inside `try/finally`. The `finally` always deletes `capture.dir` (`shutil.rmtree(..., ignore_errors=True)`) and clears `busy`.
- If anything fails before the hand-off (a write error or a validation error after the part has started streaming), the folder is deleted and nothing is scheduled.

**Pipeline interface:** `services/perception/pipeline.py` belongs to the perception spec. Until that spec lands, it is a stub:

```python
async def process_capture(capture: Capture) -> None:
    """Perception spec: read the letter, detect entities, delete the photo, POST /intake."""
    await asyncio.sleep(2)
```

**Serving:**

- `main.py` binds uvicorn to `127.0.0.1` instead of `0.0.0.0`. Funnel connects to `localhost:8000`, so nothing else on the venue wifi can reach perception.
- Turn Funnel on with `tailscale funnel --bg 8000`, check it with `tailscale funnel status`, and turn it off with `tailscale funnel reset`.

**Environment:** no new variables. The `.env.example` comment for `CAPTURE_SECRET` becomes: "Drone code (4–8 digits) typed on the phone; perception rejects uploads without it."

## Key Design Decisions

| Decision                                                     | Rationale                                                                                                                                                                          |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public Funnel plus a typed code                              | The iPhone doesn't need the Tailscale app and no QR is needed: the presenter just types `1234`. Funnel gives a real HTTPS certificate, which iOS needs for camera access.          |
| 1 s delay and a 20-attempt lockout                           | A 4-digit code is guessable. With 20 tries the odds of a lucky guess are 0.2%, and a day-long demo URL can afford the risk that someone locks it. Recovery is a restart.           |
| Code sent in a header, never in the URL                      | URLs end up in history, logs and Funnel metadata. Headers don't.                                                                                                                   |
| Explicit **Send to Santa**, letter only                      | One path. A blurry frame can be retaken before anything leaves the phone. No audio: the drone reads the letter and does not listen.                                                |
| Live viewfinder, not the native camera                       | It stays in the page and looks like a drone. One `getUserMedia` call asks for the camera only, with one prompt.                                                                    |
| Return 202 before processing                                 | The presenter doesn't hold a spinner on stage. Processing takes roughly 30–60 s (Qwen on CPU); that lag on the control room is accepted, and the contracts stay as they are.       |
| Scan during the opening pitch                                | On stage the letter is scanned during the opening pitch lines, so processing overlaps the talk.                                                                                    |
| One capture at a time (409)                                  | The one vision model (Qwen2.5-VL on `santa-models`) would only be slowed by a second capture. A 409 also stops a double tap from creating two letters.                             |
| Temp folder deleted in `finally`, leftovers wiped at startup | Raw files can't outlive processing, even if the pipeline crashes. The perception spec still deletes the photo explicitly and reports `raw_deleted`. The `finally` is the backstop. |
| Bind to `127.0.0.1`                                          | Funnel only needs localhost. `0.0.0.0` would expose perception, with no TLS, to anyone on the venue wifi.                                                                          |
| No external requests from the page                           | Venue networks are unreliable, and the page shouldn't tell any third party that a capture is happening.                                                                            |
| Plain HTML, CSS and JS with no build                         | One file served by FastAPI, the same origin as the upload, so there's no CORS and raw data never touches Vercel or `apps/web`.                                                     |

## Invariants

- Raw images travel only between the phone, the laptop and `santa-models` (Ollama, Better Stack Cloud Prague, over Tailscale), all inside Santa's walls. The phone reaches the laptop over Funnel's TLS. They are never sent to `apps/api`, a cloud AI, Better Stack logs or a shared table.
- Perception never logs request bodies, file contents or the drone code. The access log shows only method, path and status.
- Every capture folder is deleted when `process_capture` returns or raises, and none survive a restart.
- At most one capture is being processed at any time.
- `POST /capture` and `POST /capture/verify` never succeed without the correct code. Once locked, they never succeed until a restart.
- The phone holds no raw blob after a 202 or after **New capture**, and never writes one to persistent storage.
- `/health` and the static page reveal nothing about captures, the code or the lock state.

## Files

```
services/perception/
  main.py              mount the capture router, serve static, bind 127.0.0.1
  capture.py           router: GET /, POST /capture/verify, POST /capture; code check, lockout, busy flag, temp folders
  pipeline.py          process_capture (stub until the perception spec lands)
  static/capture.html  the page: inline CSS and JS, no dependencies
  static/drone.svg     copy of specs/logo/mark-animated.svg
  static/favicon-180.png
```

## Acceptance Criteria

- [ ] On the stage iPhone in Safari, through `CAPTURE_PUBLIC_URL`: unlock with the code, scan a letter, send, and get "Sent" within 2 s on venue wifi.
- [ ] The perception log shows the capture was handed off, and the capture folder is gone afterwards (`ls $TMPDIR/blinder-captures` is empty).
- [ ] With perception and the real pipeline running, the control room shows "Drone capture received" for the request.
- [ ] A wrong code returns 401 after about 1 s and sends the page back to the unlock screen. The 20th wrong code locks capture: the next correct code gets 423 until a restart.
- [ ] `curl -X POST <funnel>/capture` without the header gets 401. With the code but missing `letter`, it gets 422. With a 12 MB `letter`, it gets 413.
- [ ] Sending a second capture while the first is processing gets 409, and the phone keeps its slot.
- [ ] `curl http://<laptop LAN IP>:8000/health` from another device on the same wifi fails. `<funnel>/health` returns `{ "ok": true }`.
- [ ] Safari Web Inspector shows no requests to any host other than the Funnel URL.
- [ ] The page asks only for the camera, never the microphone.
- [ ] After locking and unlocking the phone, **Resume drone** brings the viewfinder back, and a filled slot survives.
- [ ] Killing perception during a capture and starting it again leaves no capture folders.
- [ ] `uv run ruff check` passes in `services/perception`. `pnpm check` and `pnpm build` pass.

## Out of Scope

Processing the photo (Qwen2.5-VL, GLiNER, `/intake`, the `raw_deleted` event): that is the `perception` spec. Audio of any kind (cut; the drone reads the letter only). Android support. Several letters in one capture. A capture history on the phone. A per-device lockout. The uptime monitor itself (`observability`). Anything in `apps/web`.

## Authors

- Filip Zitny: product direction and decisions (Funnel plus a typed code, explicit send, letter only with no audio, return immediately, iPhone Safari)
- Claude: draft
