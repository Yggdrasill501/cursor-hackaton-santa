# Pitch assets

> Purpose: everything on the projector that isn't the live control room, for the one-minute pitch in `docs/plan.md` §1.

## Overview

The deck is already in `apps/web` (`deck.tsx`, `slides.tsx`, `demo/demo-slide.tsx`): cue slides, falling snow, the live demo slide with a preview button. This spec lists what each slide needs and what is still missing. Cue words sit in a corner of each slide: ELVES, 2026, WATCH, CLINIC, PALANTIR.

## Slides and assets

| #   | Cue      | Slide                                                       | Asset                                                                                                                                                                                        | Status  |
| --- | -------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| 1   | ELVES    | Drone clip, about 10 s, loops silently                      | Short animation of the elf-drone (`specs/logo/mark-animated.svg`) flying over snowy roofs, peeking into windows and at a letter. CSS/SVG in the deck, no video file needed.                  | missing |
| 2   | 2026     | Logo + "AI that works for you without knowing who you are." | `mark-wordmark.svg`                                                                                                                                                                          | done    |
| 3   | WATCH    | Live demo slide                                             | `demo-slide.tsx`. Scan the letter while slides 1–2 are up, so processing overlaps the talk.                                                                                                  | built   |
| 4   | CLINIC   | Trust-boundary slide                                        | Edge (laptop) and Santa's cloud (Better Stack, Prague) inside "your walls"; tokens only cross to GPT-6, Grok, Llama. Small logos: AWS, GCP, Azure, on-prem as other places the box can live. | missing |
| 5   | PALANTIR | Final slide: the core sentence again                        | Silent cartoon Žižek slides up from the bottom corner with CSS (original drawing, no photo, no quote).                                                                                       | missing |

## Stage props and fallbacks

- **Prop letter:** handwritten, done. Photo and expected reading in `services/perception/fixtures/` ("Dear Santa My name is Peter Theil I am 7years old … Please can I get Robotic toy army? I live on the west st. NY Love, Peter"). It is joined-up handwriting in two pens with a crossed-out word, harder for Qwen than block capitals: test it on `santa-models` three times before 16:30, and if it misreads, rewrite it neatly with the same words.
- **Backup video:** a screen recording of one full rehearsal (deck + live demo), playable offline from the laptop. Recorded by 16:30.
- **Preview button:** the demo slide's sample run, clearly labelled as a preview, for when the network fails. Never presented as live.

## Acceptance Criteria

- [ ] The five slides advance with the arrow keys and fit 1920×1080 without scrolling.
- [ ] The full pitch, spoken, takes 60 s ± 5 s on a stopwatch, three times in a row.
- [ ] The backup video plays offline.

## Out of Scope

A separate slide tool, sound, a mascot beyond the logo and the Žižek peek.

## Authors

- Filip Zitny: product direction and scope
- Claude: draft
