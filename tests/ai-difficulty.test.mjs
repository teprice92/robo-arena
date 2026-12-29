// Practice difficulty, added in v0.3.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DEFAULT_DIFFICULTY, DIFFICULTIES, DIFFICULTY_ORDER, createAI, difficultyOf } from '../src/engine/ai.js';
import * as raw from '../src/engine/fallback-content.js';
import { indexContent, resolveBuild } from '../src/engine/content.js';
import { BTN, LOCK } from '../src/engine/sim.js';
import { Profile } from '../src/ui/storage.js';
import { duel, seeded } from '../tools/balance.mjs';

const LEVELS = ['easy', 'normal', 'hard'];
const open = { size: [40, 40], walls: [] };

/** Just enough world for the AI to think about, so these tests do not move when the simulation is tuned. */
function scene({ x = 9, lock = {}, bombs = [], pod = 'mine', gun = { pellets: 1, tracking: 0 }, arena = open } = {}) {
  return { arena, bombs, robots: [
    { x, y: 0, z: 0, hp: 1000, lock: { x: 0, y: 0, z: 0, kind: LOCK.ENEMY, ...lock } },
    { x: 0, y: 0, z: 0, grounded: true, lock: { x, y: 0, z: 0, kind: LOCK.ENEMY, ...lock }, parts: { gun: { behavior: gun }, pod: { behavior: { type: pod } } } },
  ] };
}

/** Everything the AI pressed over many seconds: ticks each button was held, and how often it was tapped. */
function presses(level, world, { ticks = 60 * 120, seed = 5 } = {}) {
  const ai = createAI(1, seeded(seed), level), held = {}, taps = {};
  let before = 0;
  for (let i = 0; i < ticks; i++) {
    const { buttons } = ai(world);
    for (const [name, bit] of Object.entries(BTN)) {
      if (buttons & bit) held[name] = (held[name] ?? 0) + 1;
      if (buttons & bit && !(before & bit)) taps[name] = (taps[name] ?? 0) + 1;
    }
    before = buttons;
  }
  return { held: k => held[k] ?? 0, taps: k => taps[k] ?? 0 };
}

const HARD_DIGEST = '6496ca5d5ac8154e1eab01742941a6efacae09917a646be4fd81a4c5e1834b4a';
test('Hard plays exactly as the v0.2 AI did', () => {
  // The digest was taken from the v0.2.0 ai.js. A change here means Hard no longer is that opponent.
  const hash = createHash('sha256');
  const worlds = [
    scene(), scene({ x: 3 }), scene({ x: 14, pod: 'beacon' }), scene({ x: 20, gun: { pellets: 5, tracking: 0 } }),
    scene({ lock: { kind: LOCK.LOST } }), scene({ bombs: [{ id: 1, owner: 0, tx: 1, tz: 0.5, radius: 3 }] }),
    scene({ arena: { size: [40, 40], walls: [{ x: 4, z: 0, w: 2, d: 4, h: 5 }] } }),
  ];
  for (const [n, world] of worlds.entries()) {
    const ai = createAI(1, seeded(n + 1), 'hard');
    for (let i = 0; i < 3000; i++) { const o = ai(world); hash.update(`${o.mx.toFixed(9)},${o.mz.toFixed(9)},${o.buttons};`); }
  }
  assert.equal(hash.digest('hex'), HARD_DIGEST);
});

test('Normal is the default, for the AI and for the saved choice', () => {
  assert.equal(DEFAULT_DIFFICULTY, 'normal');
  assert.deepEqual(DIFFICULTY_ORDER, LEVELS);
  assert.deepEqual(Object.keys(DIFFICULTIES), LEVELS);
  for (const odd of [undefined, null, 'brutal', 'toString', 3]) assert.equal(difficultyOf(odd), 'normal');
  const world = scene(), [plain, normal] = [createAI(1, seeded(9)), createAI(1, seeded(9), 'normal')];
  for (let i = 0; i < 600; i++) assert.deepEqual(plain(world), normal(world));
  assert.equal(new Profile(null).data.difficulty, 'normal');
});

test('the softer the difficulty, the less it shoots, bombs, uses pods, charges and moves', () => {
  const [easy, normal, hard] = LEVELS.map(l => presses(l, scene({ x: 4 })));
  assert.ok(easy.held('FIRE') < normal.held('FIRE') * 0.7 && normal.held('FIRE') < hard.held('FIRE') * 0.85, 'gun');
  for (const k of ['BOMB', 'POD', 'CHARGE']) assert.ok(easy.taps(k) < normal.taps(k) * 0.6 && normal.taps(k) < hard.taps(k) * 0.75, k);
  const still = LEVELS.map(level => {
    const ai = createAI(1, seeded(3), level), world = scene();
    let n = 0;
    for (let i = 0; i < 7200; i++) { const o = ai(world); if (!o.mx && !o.mz) n++; }
    return n;
  });
  assert.ok(still[0] > still[1] && still[1] > 0 && still[2] === 0, `stood still ${still}`);
});

test('Hard runs from every bomb, Normal from some, Easy never at once', () => {
  // A new bomb beside the AI each time. Away from the blast is +x.
  const share = level => {
    let away = 0, into = 0;
    for (let n = 0; n < 400; n++) {
      const o = createAI(1, seeded(n), level)(scene({ bombs: [{ id: n, owner: 0, tx: -1, tz: 0, radius: 3 }] }));
      if (o.mx > 0.99 && o.buttons & BTN.JUMP) away++;
      if (o.mx < -0.99 && Math.abs(o.mz) < 1e-9) into++;
    }
    return { away: away / 400, into: into / 400 };
  };
  const [easy, normal, hard] = LEVELS.map(share);
  assert.deepEqual(hard, { away: 1, into: 0 });
  assert.ok(Math.abs(normal.away - DIFFICULTIES.normal.dodge) < 0.08 && Math.abs(normal.into - DIFFICULTIES.normal.wrong) < 0.06, JSON.stringify(normal));
  assert.ok(easy.away === 0 && Math.abs(easy.into - DIFFICULTIES.easy.wrong) < 0.08, JSON.stringify(easy));
});

test('no difficulty shoots at a rival it has lost', () => {
  for (const level of LEVELS) assert.equal(presses(level, scene({ lock: { kind: LOCK.LOST } })).held('FIRE'), 0, level);
});

test('no difficulty looks past its lock at the real rival', () => {
  for (const level of LEVELS) {
    const ais = [0, 1].map(() => createAI(1, seeded(4), level)), worlds = [scene(), scene()];
    worlds[1].robots[0].x = -15; worlds[1].robots[0].z = 12; // the lock still points at the decoy
    for (let i = 0; i < 1200; i++) assert.deepEqual(ais[0](worlds[0]), ais[1](worlds[1]), level);
  }
});

test('Hard beats Normal and Normal beats Easy with equal robos', () => {
  const content = indexContent(raw, true);
  const build = resolveBuild(content, content.commanders[0].signatureBuild);
  for (const pair of [['hard', 'normal'], ['normal', 'easy']]) {
    const r = duel(content.arenas[0], build, build, 30, 1, pair);
    assert.equal(r.unfinished, 0);
    assert.ok(r.a >= 20, `${pair.join(' ')} ${r.a} - ${r.b}`);
  }
});

test('the difficulty is remembered, and old or damaged saves get Normal', () => {
  const map = new Map(), store = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
  for (const level of LEVELS) {
    assert.ok(new Profile(store).setDifficulty(level));
    assert.equal(new Profile(store).data.difficulty, level);
  }
  const p = new Profile(store);
  p.recordLinked('m1', 'a', 'b', 'a');
  p.setDifficulty('easy');
  assert.deepEqual(new Profile(store).headToHead('a', 'b'), { a: 1, b: 0, draws: 0 });
  for (const old of ['{"commander":"taylor","practice":{"taylor":{"wins":3}}}', '{"difficulty":"brutal","practice":{"taylor":{"wins":3}}}', '{"difficulty":{},"practice":{"taylor":{"wins":3}}}']) {
    map.set('robo-arena/v1', old);
    const kept = new Profile(store);
    assert.equal(kept.data.difficulty, 'normal');
    assert.equal(kept.practice('taylor').wins, 3);
  }
});
