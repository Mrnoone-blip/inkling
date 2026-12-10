# INKLING

*A drop of living ink sprinting across a world made of words.*

One-touch 3D endless runner. The sentence is the ground, ink is life, and the
page never ends.

## Run it

Open `index.html` in any modern browser, or serve the folder statically
(e.g. `python3 -m http.server`). No build step, works offline after first load.

## Controls

- **Tap / Space:** jump (hold for higher, release to cut)
- **Double-tap (airborne):** ink-dash (costs 8 ink, crosses wide gaps)
- **The note icon:** mute
- **R:** restart from the game-over screen

## The ink economy

- Max ink 100. Running drains 0.5/s. Jumping costs 3. Dashing costs 8.
- Absorb floating letters to refill: +4 per letter, +15 for a whole word.
- At 0 ink you dissolve. A semicolon is a checkpoint: death after touching one
  revives you there with 50 ink, once.
- Exclamation marks launch you.

## Endless difficulty

Speed and gap complexity ramp with distance. The first stretch is flat and
gapless; the first gaps are tiny; dash-wide gaps only appear deep into a run,
sized just beyond jump reach at your current speed.

## Tech

- **Rendering:** Three.js r147 (`three.min.js`, MIT license,
  https://github.com/mrdoob/three.js/blob/dev/LICENSE), self-hosted. Extruded
  word-slab terrain with baked Fraunces textures on front and top faces,
  PCFSoft shadows, fog, ACES filmic tone mapping, cinematic follow camera with
  lean/sway/FOV kicks, parallax ghost-word field, particle trail/bursts and
  absorb rings. HUD, title and death screens are DOM overlays.
- **Gameplay:** fixed 60 Hz timestep, same one-thumb ink-economy runner logic
  from the original Canvas build; the render layer only reads game state.
- **Fonts:** Fraunces (display serif) + Space Grotesk, OFL-licensed,
  embedded (license texts in `OFL-fraunces.txt`, `OFL-spacegrotesk.txt`).
- **Audio:** procedural WebAudio (jump/absorb/dash/death + ambient pad). No
  assets.

## Size

| Part | Size |
| ---- | ---- |
| index.html (UI + embedded fonts) | ~124 KB |
| game3d.js | ~35 KB |
| three.min.js (r147) | ~608 KB |
| **total** | **~0.8 MB** (well under 30 MB, zero external calls) |

## Performance

Pixel ratio capped at 1.75, one 1024px shadow map, pooled particles and rings,
terrain pruned behind the camera, pauses when the tab is hidden.
