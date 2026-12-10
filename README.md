# INKLING

*A drop of living ink sprinting across a world made of words.*

One-touch endless runner. The sentence is the ground, ink is life, and the
page never ends. Same world as the INKLING platformer spec, rebuilt around a
single thumb after the Stage 0 feel test.

## Run it

Open `index.html` in any modern browser, or serve the folder statically
(e.g. `python3 -m http.server`). No build step, no dependencies, works offline
after first load.

## Controls

- **Tap / Space:** jump (hold for higher, release to cut)
- **Double-tap / Shift:** ink-dash (costs 8 ink, crosses wide gaps)
- **M or the note icon:** mute
- **R:** restart from the game-over screen

## The ink economy

- Max ink 100. Running drains 0.5/s. Jumping costs 3. Dashing costs 8.
- Absorb floating letters to refill: +4 per letter, +15 for a whole word.
- At 0 ink you dissolve. A semicolon is a checkpoint: death after touching one
  revives you there with 50 ink, once.
- Exclamation marks launch you. Periods are for later.

## Endless difficulty

Speed and gap complexity ramp with distance, Tetris-style. The first stretch
is flat and gapless; the first gaps are tiny; dash-wide gaps only appear deep
into a run, sized just beyond jump reach at your current speed.

## Design & fonts

Typography-led ink-and-paper aesthetic: Fraunces (display serif) for the
wordmark and terrain, Space Grotesk for HUD and labels. Both are OFL-licensed,
self-hosted and subsetted (latin + punctuation) - no CDN calls, works offline.
Glassmorphism panels, spring-based UI motion, procedural paper grain.

Font licenses: embedded as base64 data URIs inside `index.html` (fully offline, no external requests); OFL license texts in `OFL-fraunces.txt` and `OFL-spacegrotesk.txt`.

## Size breakdown

| Part    | Size     |
| ------- | -------- |
| index.html | ~1.7 KB |
| game.js    | ~27 KB  |
| fonts (2, subsetted woff2) | ~86 KB |
| other assets | 0 (all procedural: text, vector, particles, WebAudio, grain) |
| **total**  | **~115 KB** |

## Performance

Vanilla JS + Canvas 2D, fixed 60 Hz timestep, DPR capped at 2x, generated
terrain pruned behind the camera, pauses when the tab is hidden.
