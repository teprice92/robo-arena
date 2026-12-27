// Rules added in v0.2: hit-stop, telegraphs, comparison, camera, rematch and full screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as starter from '../src/engine/fallback-content.js';
import { indexContent, resolveBuild } from '../src/engine/content.js';
import { TUNE } from '../src/engine/combat.js';
import { BTN, EVENT, FLAG, LOCK, NEUTRAL, PHASE, createWorld, snapshot, step } from '../src/engine/sim.js';
import { compareBehavior, compareTotals, signed } from '../src/engine/compare.js';
import { Smooth, frameAll, placeCamera } from '../src/engine/camera.js';
import { STYLES } from '../src/engine/style.js';
import { addResult, canStart, gamesPlayed, sameBuild, seriesScore } from '../src/ui/series.js';
import { danger } from '../src/ui/hud.js';
import { Fullscreen, isFullscreenKey } from '../src/ui/fullscreen.js';
import { duel } from '../tools/balance.mjs';

const content = indexContent(starter, true);
const flat = { id: 'flat', size: [30, 30], walls: [] };
const base = { body: 'fb-dart', gun: 'fb-single', bomb: 'fb-pop', pod: 'fb-mine', legs: 'fb-soft' };
const buildOf = over => resolveBuild(content, { ...base, ...over });
const press = buttons => ({ mx: 0, mz: 0, buttons });
function fight(a = {}, b = {}) {
  const world = createWorld(flat, [buildOf(a), buildOf(b)]);
  while (world.phase === PHASE.COUNTDOWN) step(world, [NEUTRAL, NEUTRAL]);
  return world;
}
const run = (world, ticks, a = NEUTRAL, b = NEUTRAL) => { for (let i = 0; i < ticks; i++) step(world, [a, b]); };
const has = (world, type) => world.events.some(e => e.type === type);

// ---------- hit-stop and telegraphs ----------

test('a landed charge holds both robos still, and a tap during the hold still counts', () => {
  const world = fight(), [a, b] = world.robots;
  a.x = 0; b.x = 3;
  run(world, 1, press(BTN.CHARGE));
  for (let i = 0; i < 60 && !world.freeze; i++) run(world, 1);
  assert.ok(world.freeze > 1, 'the hit froze the fight');
  assert.ok(has(world, EVENT.SLAM));
  const [ax, bx] = [a.x, b.x];
  run(world, 1, NEUTRAL, press(BTN.JUMP));
  while (world.freeze > 0) run(world, 1);
  assert.deepEqual([a.x, b.x], [ax, bx]);
  assert.equal(b.grounded, true);
  run(world, 1);
  assert.equal(b.grounded, false, 'the jump came out after the hold');
});

test('a charge shows its wind-up, its progress and the opening after a miss', () => {
  const world = fight();
  run(world, 1, press(BTN.CHARGE));
  assert.ok(has(world, EVENT.WINDUP));
  let last = -1, flags = 0;
  while (world.robots[0].chargeStage === 1) {
    const r = snapshot(world).robots[0];
    assert.ok(r.flags & FLAG.WINDUP && r.act > last);
    last = r.act;
    run(world, 1);
  }
  assert.ok(last > 0.9);
  while (world.robots[0].chargeStage) { flags |= snapshot(world).robots[0].flags; run(world, 1); }
  assert.ok(flags & FLAG.LUNGE && flags & FLAG.RECOVER);
});

test('the bomb circle marks the landing spot, fills up to the blast and warns only the target', () => {
  const world = fight({ bomb: 'fb-boom' });
  world.robots[0].x = -6; world.robots[1].x = 4;
  run(world, 1, press(BTN.BOMB));
  const spot = snapshot(world).bombs[0];
  let fill = 0, warned = false;
  while (world.bombs.length) {
    const s = snapshot(world);
    assert.ok(s.bombs[0].fill >= fill);
    assert.ok(Math.hypot(s.bombs[0].tx - spot.tx, s.bombs[0].tz - spot.tz) < 1e-6);
    fill = s.bombs[0].fill;
    warned ||= !!(s.robots[1].flags & FLAG.DANGER);
    assert.ok(!(s.robots[0].flags & FLAG.DANGER));
    run(world, 1);
  }
  assert.ok(fill > 0.95);
  assert.ok(warned);
});

test('a mine shows when it is armed and how long it has left', () => {
  const world = fight();
  run(world, 1, press(BTN.POD));
  const early = snapshot(world).pods[0];
  run(world, 60);
  const later = snapshot(world).pods[0];
  assert.equal(early.armed, false);
  assert.equal(later.armed, true);
  assert.ok(later.life < early.life && later.life > 0);
});

test('the warning names the most urgent threat', () => {
  const robo = over => ({ x: 0, z: 0, hp: 100, flags: 0, lock: { kind: LOCK.ENEMY }, ...over });
  const near = { x: 4 };
  assert.equal(danger(robo({ flags: FLAG.DANGER }), robo({ ...near, flags: FLAG.WINDUP })), 'Charge incoming!');
  assert.equal(danger(robo({ flags: FLAG.DANGER }), robo({ x: 20, flags: FLAG.WINDUP })), 'Bomb! Move!');
  assert.equal(danger(robo(), robo({ ...near, flags: FLAG.WINDUP | FLAG.CLOAK })), '', 'a cloak hides the wind-up');
  assert.equal(danger(robo(), robo({ ...near, flags: FLAG.RECOVER })), 'Rival open!');
  assert.equal(danger(robo(), robo(near)), '');
});

// ---------- garage comparison ----------

test('comparing parts gives the totals the fight will use, and knows which way is better', () => {
  for (const part of content.parts) {
    const build = buildOf(), after = createWorld(flat, [{ ...build, [part.slot]: part }, build]).robots[0].stats;
    for (const row of compareTotals(build, part)) assert.equal(row.to, after[row.key], `${part.id} ${row.key}`);
    assert.deepEqual(compareBehavior(part, part), []);
  }
  const gun = content.partById.get('fb-single'), slow = { ...gun, behavior: { ...gun.behavior, cooldown: gun.behavior.cooldown + 0.5 } };
  const reload = compareBehavior(gun, slow).find(r => r.label === 'Reload');
  assert.equal(reload.good, -1);
  assert.equal(signed(reload), '+0.5s');
  assert.throws(() => compareBehavior(gun, content.partById.get('fb-pop')), /same slot/);
});

test('every part has a model style', () => {
  for (const p of content.parts) assert.ok(STYLES[p.slot](p), p.id);
});

// ---------- camera ----------

test('the camera keeps both robos inside the margins wherever they stand', () => {
  const tan = Math.tan((42 * Math.PI) / 360), pitch = 0.8, margins = { side: 0.82, top: 0.66, bottom: 0.76 };
  for (const aspect of [16 / 9, 1, 9 / 19.5]) for (const [a, b] of [[[-15, -11], [15, 11]], [[-15, 11], [15, -11]], [[0, -11], [0, 11]], [[3, 3], [4, 3]]]) {
    const points = [a, b].flatMap(([x, z]) => [{ x, y: 0, z }, { x, y: 2.2, z }]);
    const view = frameAll(points, { pitch, tan, aspect, margins, min: 12 });
    const { eye } = placeCamera(view, pitch), s = Math.sin(pitch), c = Math.cos(pitch);
    for (const p of points) {
      const d = { x: p.x - eye.x, y: p.y - eye.y, z: p.z - eye.z };
      const depth = -d.y * s - d.z * c, sx = d.x / (depth * tan * aspect), sy = (d.y * c - d.z * s) / (depth * tan);
      assert.ok(depth > 0 && Math.abs(sx) <= margins.side + 1e-3 && sy <= margins.top + 1e-3 && sy >= -margins.bottom - 1e-3, `${aspect} ${sx} ${sy}`);
    }
  }
});

test('camera smoothing never overshoots and does not depend on the frame rate', () => {
  const after = fps => {
    const s = new Smooth(0);
    for (let i = 0; i < fps; i++) assert.ok(s.to(10, 0.5, 1 / fps) <= 10 + 1e-9);
    return s.value;
  };
  assert.ok(Math.abs(after(30) - after(144)) < 0.01);
  assert.ok(after(60) > 9);
});

// ---------- rematch ----------

test('the running score follows the same two commanders and starts over for others', () => {
  const ours = { mode: 'practice', commanders: ['a', 'b'] };
  let s = null;
  for (const winner of [0, 1, 0, 2]) s = addResult(s, { ...ours, winner });
  assert.equal(seriesScore(s, ours, 0), '2 – 1');
  assert.equal(seriesScore(s, ours, 1), '1 – 2');
  assert.equal(gamesPlayed(s), 4);
  assert.equal(seriesScore(s, { ...ours, commanders: ['a', 'c'] }, 0), '');
  assert.equal(gamesPlayed(addResult(s, { mode: 'linked', commanders: ['a', 'b'], winner: 0 })), 1);
});

test('a linked rematch needs the host, both players and matching data', () => {
  const ok = { role: 'host', screen: 'result', ready: true, peer: { ready: true, problem: '' } };
  assert.equal(canStart(ok), true);
  for (const change of [{ role: 'guest' }, { screen: 'garage' }, { ready: false }, { peer: null }, { peer: { ready: false } }, { peer: { ready: true, problem: 'x' } }]) {
    assert.equal(canStart({ ...ok, ...change }), false, JSON.stringify(change));
  }
  assert.equal(sameBuild(base, { ...base }), true);
  assert.equal(sameBuild(base, { ...base, gun: 'other' }), false);
});

// ---------- full screen ----------

function fakeDocument({ prefix = false, refuse = false } = {}) {
  const heard = {};
  const doc = { documentElement: {}, addEventListener: (name, fn) => { heard[name] = fn; } };
  const name = n => (prefix ? `webkit${n[0].toUpperCase()}${n.slice(1)}` : n);
  const set = el => { doc[name('fullscreenElement')] = el; heard[prefix ? 'webkitfullscreenchange' : 'fullscreenchange'](); };
  const done = fn => (prefix ? (fn(), undefined) : refuse ? Promise.reject(new TypeError('no gesture')) : Promise.resolve().then(fn));
  doc[name('fullscreenEnabled')] = true;
  doc.documentElement[name('requestFullscreen')] = () => done(() => set(doc.documentElement));
  doc[name('exitFullscreen')] = () => done(() => set(null));
  return doc;
}

test('full screen toggles on and off and reports each change, prefixed or not', async () => {
  for (const prefix of [false, true]) {
    const seen = [], full = new Fullscreen(fakeDocument({ prefix }), on => seen.push(on));
    assert.equal(await full.toggle(), true);
    assert.equal(full.on, true);
    await full.toggle();
    assert.deepEqual(seen, [true, false]);
  }
});

test('full screen does nothing on iPhones and survives a refusal', async () => {
  const phone = new Fullscreen({ documentElement: {}, addEventListener() { assert.fail('nothing to listen for'); } });
  assert.equal(phone.supported, false);
  assert.equal(await phone.toggle(), false);
  const full = new Fullscreen(fakeDocument({ refuse: true }));
  assert.equal(await full.toggle(), false);
  assert.equal(full.on, false);
});

test('F toggles full screen, but not in a text box, with Ctrl, or while held', () => {
  const f = { code: 'KeyF', target: { matches: () => false } };
  assert.equal(isFullscreenKey(f), true);
  for (const change of [{ code: 'KeyG' }, { ctrlKey: true }, { metaKey: true }, { repeat: true }, { target: { matches: () => true } }]) assert.equal(isFullscreenKey({ ...f, ...change }), false);
});

// ---------- balance tool ----------

test('balance fights repeat exactly and count every result', () => {
  const play = () => duel(flat, buildOf(), buildOf({ gun: 'fb-seek' }), 4);
  const r = play();
  assert.deepEqual(r, play());
  assert.equal(r.a + r.b + r.draws + r.unfinished, 4);
});

// ---------- style sheet ----------

test('state classes are only styled together with their element', async () => {
  // A bare ".on" rule once gave the damage flash a cream background across the whole screen.
  const css = (await readFile(new URL('../src/ui/style.css', import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...css.matchAll(/([^{};]+)\{/g)].flatMap(m => m[1].split(',')).map(s => s.trim());
  for (const state of ['on', 'ready', 'low', 'held', 'cooling', 'danger']) assert.ok(!selectors.includes(`.${state}`), `.${state} is styled on its own`);
});
