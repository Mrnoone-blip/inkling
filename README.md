# INKLING

*A drop of living ink in a world made of words.*

**Stage 0 build: movement + ink economy + one test level ("First Draft").**
This build exists to prove the feel. Letter/word physics, paint, the Red Pen,
chapters, scoring, collectibles, audio, and menus land in Stages 1-3.

## Run it

Open `index.html` in any modern browser, or serve the folder statically
(e.g. `python3 -m http.server`). No build step, no dependencies, works offline
after first load.

## Controls

- **Move:** Arrow keys or A/D
- **Jump:** Space / W / ArrowUp (hold for higher, release to cut)
- **Ink-dash:** Shift (costs 8 ink, crosses gaps)
- **Restart:** R
- **Touch:** on-screen LEFT / RIGHT / JUMP / DASH buttons

## The ink economy (Stage 0 numbers, per spec)

- Max ink 100. Moving drains 0.5/s. Jumping costs 3. Dashing costs 8.
- Absorb floating letters to refill: +4 per letter, +15 for a whole word.
- At 0 ink you dissolve. Death respawns at the start with 50 ink (semicolon
  checkpoints arrive in Stage 1).

## Size breakdown

| Part    | Size     |
| ------- | -------- |
| index.html | ~0.7 KB |
| game.js    | ~20 KB  |
| assets     | 0 (all procedural: text, vector, particles) |
| **total**  | **~21 KB** (target: under 10 MB) |

## Performance

Vanilla JS + Canvas 2D, fixed 60 Hz timestep, DPR-aware rendering capped at 2x,
particle counts capped, pauses when the tab is hidden.
