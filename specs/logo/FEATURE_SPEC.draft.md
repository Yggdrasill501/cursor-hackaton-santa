# Logo: the blindfolded elf-drone

> Purpose: brief for the Blinder logo, used on the control room, the slides, the drone clip and the phone capture page.

## Concept

A small quadcopter drone that is also an elf: pointy green hat, pointed ears, four rotors. Where the drone's camera would be, it wears a **blindfold**.

It tells the whole product in one picture: **the drone sees everything, the AI knows nothing.** Someone who misses every pitch line should still get it from the logo.

## Style

- Flat vector, 2–3 colours plus one accent (Christmas red or green). No gradients, no 3D, no photo look.
- Friendly, slightly cheeky, not creepy. Readable from the back of the room.
- Works at 32 px (favicon) and fullscreen on a projector.
- Colours match the control room's colour tokens once they exist (`specs/control-room-design`).

## Deliverables

| Asset            | Format                          | Used on                                  |
| ---------------- | ------------------------------- | ---------------------------------------- |
| Master mark      | SVG                             | Control room header, slides              |
| Mark + wordmark  | SVG, "Blinder" next to the mark | Title slide, final slide                 |
| Transparent PNG  | 1024 × 1024                     | Drone clip, anywhere SVG doesn't fit     |
| Monochrome mark  | SVG, one colour                 | Dark/light backgrounds, favicon          |
| Favicon          | 32 × 32 and 180 × 180 PNG       | `apps/web`, capture page                 |
| Animated variant | SVG with CSS-spinning rotors    | Drone clip, capture page while recording |

## Process

1. **Explore** with OpenAI's image model (`gpt-image`): 4–6 variants from the prompt below, transparent background.
2. **Pick one by 12:00.** No endless comparing.
3. **Redraw as SVG** with Claude from the chosen image: a few simple shapes, so it stays crisp, editable, and the rotors can spin with CSS.
4. Export the PNG and favicon sizes from the SVG.

## Prompt

> Flat vector logo of a cute quadcopter drone that is also a Christmas elf: a pointy green elf hat on top, pointed elf ears on the sides, four small rotors. Where the camera lens would be, the drone wears a red blindfold tied at the back. Friendly and slightly cheeky. Simple geometric shapes, bold clean outlines, 3 colours (dark navy, Christmas red, elf green) on a transparent background. No text, no gradients, no 3D, centered, works as an app icon at small sizes.

Variations to ask for: rounder body vs. angular body, blindfold knot visible vs. hidden, rotors as circles vs. motion blur arcs.

## Out of scope

Mascot illustrations, a full brand guide, the drone clip itself (see `pitch-assets`).

## Authors

- Filip Zitny: product direction and scope
- Claude: draft
