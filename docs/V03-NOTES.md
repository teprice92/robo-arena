# v0.3.0: practice difficulty

Not committed or pushed. Waiting for Lando's review and Taylor's word.

## What changed

- **Easy / Normal / Hard** on the commander screen, after choosing Practice vs AI. Normal is the
  default, and the choice is saved with the rest of the profile. Linked 2-player does not show it.
- The fight countdown names the level ("Normal AI"). Rematch and Next rival keep it.
- `createAI(index, random, difficulty)` reads its numbers from `DIFFICULTIES` in `src/engine/ai.js`.
- **Hard is the v0.2 AI, move for move.** Every level still sees only its own lock, so cloaks and
  decoys work on all of them.
- Left and Right stay inside the difficulty row. Without that, Left from Easy jumped to Back.
- `tools/balance.mjs` plays on Hard, so its output is identical to v0.2.
- `tools/shot.mjs` has a new `difficulty` shot.
- Version is 0.3.0 in `src/engine/version.js`, which feeds the title badge and the link handshake.
  There is no service worker or cache version. Both linked devices need the same version, as before.

## Tuning

Chances are per thought, and only when the move makes sense. 60 ticks are one second.

Setting | Easy | Normal | Hard
---|---|---|---
Ticks between thoughts | 34-50 | 16-23 | 11-16
Fire | 0.25 | 0.60 | 0.75
Bomb | 0.14 | 0.28 | 0.35
Charge, when close | 0.08 | 0.28 | 0.40
Pod, near / far | 0.20 / 0.01 | 0.65 / 0.03 | 1 / 0.05
Jump, ground / air | 0.08 / 0.10 | 0.10 / 0.20 | 0.12 / 0.30
Bomb: dodges when noticed | 0 | 0.55 | 1
Bomb: dodges late (extra ticks) | 0.40 (40) | 0.25 (25) | 0
Bomb: runs the wrong way | 0.25 | 0.10 | 0
Bomb: does not notice | 0.35 | 0.10 | 0
Stands still | 0.30 | 0.06 | 0
Best range is off by up to | 4 m | 1.5 m | 0
Strafe strength | 0.40 | 0.70 | 0.80
Changes strafe direction | 0.25 | 0.18 | 0.12

The bomb answer is rolled once per bomb. A late dodge starts at the next thought after the delay,
so on Easy it is often too late for quick bombs.

## Measured

Each level against a Hard AI with the same signature build, 180 fights (60 per commander):

Level | Fights won | Hard robo's health removed per fight | Per minute
---|---|---|---
Easy | 0% | 21% | 37%
Normal | 9% | 73% | 100%
Hard | 61% | 94% | 119%

Hard against itself is not 50% here: the measured AI was always on side 2 and the seeds were fixed.
Treat these as a ranking, not as odds against a person.

## Tests

`node --test tests/*.test.mjs`: 76 pass, 0 fail. That is the 68 from v0.2, unchanged, and 8 new ones
in `tests/ai-difficulty.test.mjs`. One of them holds Hard to a digest taken from the v0.2 `ai.js`.

Checked in headless Chromium: default, arrow keys and Enter, saving across a reload, no picker in
linked mode, and the layout at 1280x720, 390x844, 844x390 and 768x1024. No browser errors.
Screenshots: `docs/v03-difficulty.png`, `docs/v03-practice-fight.png` (Normal).

## Not verified

- How the levels feel to a person. Normal and Easy were tuned against the Hard AI only.
- A real gamepad or touch screen. The gamepad uses the same focus code as the arrow keys.
- A live linked match between two devices. No link code changed, and the network tests pass.

## Worth knowing

- Practice records and the running score of a sitting count all levels together.
- At 390x844 the commander screen now scrolls 38 px to show all of Back.
- The full screen button covers the end of "Choose your commander" at that size. The heading and
  the button are from v0.2, so it was left alone.
