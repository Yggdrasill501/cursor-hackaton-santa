# Security model

Blinder is a boundary. This file says where the boundary is, what is allowed to cross it, and what this repository does not claim. Read it before you trust the demo with anything that matters.

The pitch in one line: a model can be given a job without being given the person. The mechanism is boring on purpose. Local models inside your walls turn raw data into tokens. A vault remembers which token is which person. Everything outside the walls, including every cloud model and every log line, sees tokens. One piece of ordinary code, with no model in it, is allowed to turn a token back into a name, and only at the moment a real action has to happen.

## The walls

Anything that touches a raw image or a real name stays inside the operator's trust boundary. In the demo that boundary has two rooms, joined over Tailscale:

| Room          | Where                      | What runs there                                                         |
| ------------- | -------------------------- | ----------------------------------------------------------------------- |
| Edge          | The laptop                 | Capture, perception, the control room                                   |
| Private cloud | Better Stack Cloud, Prague | `apps/api` (vault, tools, agent runner, executor), the database, Ollama |

In development both rooms are the laptop. Deploying is a change of `API_URL` and `DATABASE_URL`. The rule does not change with the address.

Outside the walls: the model providers (OpenAI, xAI) and the log sink. They receive tokens. The phone is a camera. It uploads one frame and does not hold the vault.

There is no audio. The capture path takes one frame.

## Who is allowed to see what

| Data                        | Lives in                                 | May be read by                                        |
| --------------------------- | ---------------------------------------- | ----------------------------------------------------- |
| The letter photo            | Edge, then the on-wall vision model      | Perception. Deleted after the read.                   |
| Real names, streets, cities | `vault_entries`, in the private database | The vault, the executor, a logged-in human via reveal |
| Tokens, `[[CHILD_7]]`       | Shared tables, prompts, logs             | Agents, the control room, the log sink                |
| A delivery zone, `US-East`  | The request row                          | The logistics agent. It never receives a street.      |

Shared tables and the vault share a Postgres. They do not share a privilege. Vault rows are reached through vault functions. The polling endpoints the control room uses return tokens. Real values leave through two routes, `reveal` and delivery, and both require `x-viewer-key`. The Next.js server holds `VIEWER_SECRET` and calls those routes itself. The browser never sees the secret.

Intake, the only write path for a real name, requires `x-intake-key`. Perception and the traffic script send it. The browser does not.

## Tokens

The form is `[[TYPE_N]]`, for example `[[CHILD_7]]`, `[[ADDRESS_1]]`, `[[CITY_5]]`. Types are `CHILD`, `CITY`, `ADDRESS`, `EMAIL`, `PHONE`. A number is stable per value for the length of a run: the same child is `[[CHILD_7]]` in the letter, the card, the stock reservation and the books.

On screen a token is written `Child_7`.

A later mention of the same person resolves to the same token, including a first name on its own. "Love, Peter" becomes `[[CHILD_7]]` because "Peter Theil" was found. Matching ignores case and diacritics. The error raised when a real value shows up names the token. It does not repeat the value.

Tokens are labels, not cryptography. Anyone who can read the tokenised tables can see that two facts belong to the same person. They cannot see who. That is the property the workshops need, and it is the property a model is given.

## Controls that exist in code

These are enforced, not prompted.

- **The photo is deleted after the read.** Perception unlinks the frame once the on-wall model has returned, including on the path where the model is down and nothing is sent. The intake body carries `raw_deleted`.
- **Cloud prompts are built from tokens.** The text an agent sees is `text_with_tokens` plus a lane brief. The system prompt tells the model to copy tokens exactly and not invent names. The prompt is what gets stored as `saw_text`.
- **Tool arguments are validated against a closed schema.** Errors name the field. They do not echo the value.
- **The executor checks its own record.** Before a delivery event is written, `assertNoRealValues` scans it. A failure message that itself contains a vault value is replaced with `deliver failed`, so the event row cannot become the leak.
- **`names_seen` recounts the shared rows.** Request text, verdict, task input and output, event text, arguments and result are scanned for vault values. The control room shows the number. A clean run is 0. This is a detector. It runs on what was written. It is the number a reviewer looks at.
- **Fallback is labelled.** If Grok or the local model is down, the lane runs on another model and the event says which one. A script is not presented as an agent.

## What this does not claim

Stating the limit is part of the model.

- **The operator can read the vault.** That is what the vault is for. The boundary sits between the operator and the models. It does not sit between the operator and the data. A person with the database can see every name. An agent cannot.
- **The walls are a private network, not a hardware enclave.** Tailscale and a firewall are the door. There is no confidential VM and no attestation in this build. Move the process and you move the names.
- **A model can still say a name it already knew.** Training data is outside this system. If the name is one the vault holds, `names_seen` counts it when it lands in a shared row. If the model invents a stranger, the vault has nothing to match, and the count stays quiet. The guarantee is that we did not hand the name over. It is not that a model has never met a human.
- **Tokens collapse aliases on purpose.** Two occurrences of one child share a token, so a workshop can reserve a gift. That linkage is visible to every model. Hiding it would make the work impossible.
- **One vault, one deployment.** This build is not a multi-tenant product. Santa's names and a bank's names do not share a database here, because there is only Santa.
- **Seeded numbers are theatre.** Workshop stock, the route drawing and the physical parcel are fixtures. Do not cite them as a logistics result. The anonymiser, the vault, the agent tool calls and the executor are not fixtures.
- **Detection is not a gate on every write.** `names_seen` reports a leak after the row exists. The hard reject sits on the executor's delivery record. A model that copies a name into a card would show up as a count above zero. Treat a non-zero count as a failed run.

## Demo deployment

The Prague host is a hackathon deployment. Treat it as a stage, not as a place to send real personal data. Secrets live in the root `.env`, which is not committed. `.env.example` lists every variable and says which process is allowed to hold it.

`VIEWER_SECRET` and `INTAKE_SECRET` are the two keys that open real values. Rotate them if the demo machine has been shared. Cloud provider keys, when set, only ever accompany tokenised text. That is a deployment rule. Keep it that way when you add a provider.

## Reporting

This was built in a day. If you find a path that puts a raw image, a real name, or a vault value in front of a cloud model, a log line, or a shared table, please open an issue:

<https://github.com/Yggdrasill501/cursor-hackaton-santa/issues>

Include the request id and the event row. Do not include the name. If you would rather not use the issue tracker, write to the address on the commits.

A report that reproduces a leak is more useful than a guess about one. The fixture letter in `apps/api/src/test/fixtures.ts` is there so you can.
