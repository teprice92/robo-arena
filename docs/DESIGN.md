# Robo Arena (working title) — design spec v0.1

Taylor's Custom Robo-inspired modern web arena battler. Original name, robots,
parts and arenas — no Nintendo/Noise IP, names, or assets. Built hub-style:
Claude = engine/combat/netcode, Astra (Codex) = parts/commanders/arenas content.
Ship/push only on Taylor's explicit word. Version badge on title screen,
bumped every release.

## Pillars (Taylor, Dec 27 2026)
1. **Linked 2-player first.** Taylor and Marshall each on their own device.
   Room code join (like Raising Parents). Peer-to-peer WebRTC data channel for
   the fight (low latency on same Wi-Fi); signaling via a tiny copy-paste code
   exchange or Firebase if already configured — v0.1 may use manual code
   exchange, clearly labelled. Also a vs-AI practice mode so one player can
   test builds alone.
2. **Unique to Taylor & Marshall.** Persistent commander profiles (name,
   colors, emblem, saved builds, head-to-head record). Signature robo lines:
   - Taylor: McLaren/F1-inspired — papaya orange, speed + precision.
   - Marshall: kitsune/Metal Gear-inspired — stealth, dash-heavy, decoys.
   Home arena styled after their KALLAX console shelf.
3. **Customization is the game.** Five part slots: body, gun, bomb, pod, legs.
   Every part changes stats AND behavior, not just numbers.

## Core fight
- Small walled holosseum arena, cover blocks, fixed-ish angled camera that
  frames both robos.
- Move, jump/air-dash (body-dependent), gun fire (lock-on soft tracking),
  bomb (arcing, area), pod (deployable), charge attack.
- HP + knockdown meter: enough damage knocks a robo down; it reboots after a
  moment with brief invulnerability. First to deplete HP wins; best-of rounds
  optional later.
- Controls: keyboard + gamepad + touch twin-stick-ish buttons. Remappable later.

## v0.1 scope (first playable)
- Title screen with version badge v0.1.0, commander select (Taylor/Marshall/
  guest), garage with starter parts (≥3 options per slot), one arena
  (KALLAX shelf), vs-AI fight, linked 2P fight via room code.
- Parts/commanders/arenas defined as data (src/content/*.js) with schema tests.
- Head-to-head record saved locally (localStorage), shown on title.
- Tests: node test runner, parts schema + combat math + netcode message codec.
- No build step: plain ES modules + Three.js from CDN/vendor, static hosting
  friendly (GitHub Pages). Service worker optional; if added, version in step.

## File ownership (disjoint, integrate at interfaces)
- Claude: index.html, src/engine/*, src/net/*, src/ui/*, tools/*, tests/engine*
- Astra: src/content/* (parts, commanders, arenas), docs/CONTENT.md,
  tests/content*
- Shared interface: content modules export plain data objects; engine consumes
  them read-only. Agree shapes in docs/DESIGN.md before diverging.

## Content data shapes
```js
// part: { id, slot:'body|gun|bomb|pod|legs', name, desc, color,
//         stats:{hp,speed,armor,dash,jump}, behavior:{...slot-specific} }
// commander: { id, name, title, colors:{primary,accent}, emblem,
//              signatureBuild:{body,gun,bomb,pod,legs}, taunts:[...] }
// arena: { id, name, desc, size:[w,d], walls:[{x,z,w,d,h}], theme:{...} }
```

## Later
Tournament ladder vs AI commanders, part unlocks, more arenas, replays,
spectate, online relay fallback, sound (ElevenLabs/Suno, test batch first).
