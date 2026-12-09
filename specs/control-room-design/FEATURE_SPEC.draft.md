# Blinder Concept Page Brief

> Purpose: one design concept page for Blinder: a mood and a look, not the product.

## Overview

Blinder is AI that works for you without knowing who you are. Before any AI sees a letter, the child's name and town are swapped for tokens. The AI does its work on `Child_7` from `City_2`; the gift still arrives for **Tomáš** in **Brno**.

Design **one page**: a single static HTML file, 1920×1080, no scrolling, shown fullscreen. It is a concept, not a dashboard: no data tables, no logs, no metrics, no controls. Lots of air. A viewer should feel the story in five seconds.

The one idea the page must land: **the AI only knew `Child_7`; Tomáš got his bike.**

## Page Content

Only this, nothing more:

1. **Title:** "Blinder" and the line "AI that works for you without knowing who you are."
2. **Scene:** one original Christmas illustration (inline SVG and CSS) that carries the mood of the chosen style.
3. **The letter, seen twice:**
   - What the AI saw: "Dear Santa, I'm `Child_7` from `City_2`. I'd love a red bike."
   - What really happened: "A red bike is under **Tomáš**'s tree in **Brno**."
4. **Caption:** "The AI only knew `Child_7`."

## Design System

Small, defined once as CSS custom properties at the top:

| Element    | What it is                                                                  |
| ---------- | --------------------------------------------------------------------------- |
| Colours    | Background, surface, text, muted text, accent.                              |
| Type       | Display, body. Body at least 20 px.                                         |
| Token chip | How `Child_7` / `City_2` look. Reads as "masked" or "hidden".               |
| Real value | How `Tomáš` / `Brno` look. Clearly different from the token chip, warm.     |

Tokens are always written `Child_7`, never `[[CHILD_7]]`. Real names appear only in "What really happened".

## Style

Each page takes one style direction, given with the request. Directions are moods to evoke, never copies: all artwork, characters and lettering are original; no characters, logos, names or recognisable art from any existing film or game.

## Deliverable

One self-contained `.html` file: inline CSS and inline SVG. Up to two web-font links. No JavaScript frameworks, no images from the web, no build step.

## Authors

- Filip Zitny: product direction and scope
- Claude: draft
