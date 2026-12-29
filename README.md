# Robo Arena

Custom Robo-inspired linked 2-player arena battler for Taylor & Marshall. Open index.html via a static server (GitHub Pages). v0.3.0: garage with part comparison, KALLAX shelf arena, practice vs AI (Easy, Normal or Hard), linked 2-player room codes, quick rematch, full screen (F or the corner button; iPhones do not support it).

- Play locally: `node tools/serve.mjs` (add `--lan` for a phone on the same Wi-Fi)
- Balance check, builds and single parts: `node tools/balance.mjs [fights] [content folder]`
- Screenshots: `node tools/shot.mjs` (needs a Playwright Chromium, writes `docs/*.png`)
- Resolution drops by itself on slow devices. Add `?quality=high` to the address to keep it fixed.

Tests: `node --test tests/*.test.mjs`
