import test from 'node:test';
import assert from 'node:assert/strict';
import * as starter from '../src/engine/fallback-content.js';
import { indexContent, isValidBuild, repairBuild, resolveBuild } from '../src/engine/content.js';
import { SLOTS, TUNE } from '../src/engine/combat.js';
import {
  BTN, DT, LOCK, NEUTRAL, PHASE, RADIUS, blend, createWorld, insideWall, snapshot, step,
} from '../src/engine/sim.js';
import { createAI } from '../src/engine/ai.js';
import { LocalMatch } from '../src/engine/match.js';

const content = indexContent(starter, true);
const flat = { id: 'flat', size: [30, 30], walls: [] };
const base = { body: 'fb-dart', gun: 'fb-single', bomb: 'fb-pop', pod: 'fb-mine', legs: 'fb-soft' };
const buildOf = over => resolveBuild(content, { ...base, ...over });
const press = (buttons, mx = 0, mz = 0) => ({ mx, mz, buttons });

function fight(arena = flat, a = {}, b = {}) {
  const world = createWorld(arena, [buildOf(a), buildOf(b)]);
  while (world.phase === PHASE.COUNTDOWN) step(world, [NEUTRAL, NEUTRAL]);
  return world;
}
const run = (world, ticks, a = NEUTRAL, b = NEUTRAL) => { for (let i = 0; i < ticks; i++) step(world, [a, b]); };
function seeded(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
}

test('starter content covers every slot and its commanders resolve', () => {
  for (const s of SLOTS) assert.ok(content.bySlot[s].length >= 3, s);
  for (const c of content.commanders) assert.ok(isValidBuild(content, c.signatureBuild), c.id);
});

test('builds with unknown or misplaced parts are rejected, then repaired', () => {
  const commander = content.commanders[0];
  assert.equal(isValidBuild(content, { ...base, gun: 'fb-pop' }), false);
  assert.equal(isValidBuild(content, null), false);
  const fixed = repairBuild(content, { ...base, gun: 'gone' }, commander);
  assert.equal(fixed.gun, commander.signatureBuild.gun);
  assert.equal(fixed.body, base.body);
});

test('countdown ignores controls', () => {
  const world = createWorld(flat, [buildOf(), buildOf()]);
  const x = world.robots[0].x;
  run(world, 60, press(BTN.FIRE, 1, 0));
  assert.equal(world.robots[0].x, x);
  assert.equal(world.bullets.length, 0);
});

test('run speed and jump height match the stat sheet', () => {
  const world = fight();
  const r = world.robots[0];
  run(world, 30, press(0, 1, 0));
  const x = r.x;
  run(world, 30, press(0, 1, 0));
  assert.ok(Math.abs((r.x - x) - r.stats.speed * 0.5) < 0.05);
  let top = 0;
  for (let i = 0; i < 90; i++) { step(world, [press(i === 0 ? BTN.JUMP : 0), NEUTRAL]); top = Math.max(top, r.y); }
  assert.ok(Math.abs(top - r.stats.jump) < 0.2, `apex ${top}`);
  assert.equal(r.grounded, true);
});

test('diagonal input is not faster', () => {
  const world = fight();
  run(world, 30, press(0, 1, 1));
  const r = world.robots[0];
  assert.ok(Math.hypot(r.vx, r.vz) <= r.stats.speed + 1e-6);
});

test('air dash covers its rated distance and is limited per airtime', () => {
  const world = fight();
  const r = world.robots[0];
  run(world, 1, press(BTN.JUMP)); run(world, 5);
  const z = r.z;
  run(world, 1, press(BTN.JUMP, 0, 1));
  assert.ok(r.dashT > 0);
  while (r.dashT > 0) run(world, 1);
  assert.ok(Math.abs(r.z - z - r.stats.dash) < 0.15, `dash went ${r.z - z}`);
  assert.equal(r.dashesLeft, 0);
});

test('a body without air dashes cannot dash, spring legs give an extra jump', () => {
  const world = fight(flat, { body: 'fb-block', legs: 'fb-spring' });
  const r = world.robots[0];
  run(world, 1, press(BTN.JUMP)); run(world, 20);
  const vy = r.vy;
  run(world, 1, press(BTN.JUMP, 1, 0));
  assert.equal(r.dashT, 0);
  assert.ok(r.vy > vy + 5);
});

test('legs decide braking', () => {
  const slide = legs => {
    const world = fight(flat, { legs });
    run(world, 40, press(0, 1, 0));
    const x = world.robots[0].x;
    run(world, 60);
    return world.robots[0].x - x;
  };
  assert.ok(slide('fb-skate') > slide('fb-soft') * 2);
});

test('a straight shot hits an open target and cover stops it', () => {
  const open = fight();
  run(open, 90, press(BTN.FIRE));
  assert.ok(open.robots[1].hp < open.robots[1].maxHp);
  const walled = fight({ ...flat, walls: [{ x: 0, z: 0, w: 2, d: 6, h: 4 }] });
  run(walled, 90, press(BTN.FIRE));
  assert.equal(walled.robots[1].hp, walled.robots[1].maxHp);
});

test('robos stay out of walls and inside the arena', () => {
  const arena = content.arenas[0];
  const world = fight(arena, { legs: 'fb-skate' });
  const rand = seeded(7);
  for (let i = 0; i < 3000; i++) {
    const angle = Math.floor(i / 40) * 2.4;
    const tap = rand() < 0.08 ? BTN.JUMP : 0;
    step(world, [press(tap, Math.cos(angle), Math.sin(angle)), press(tap, Math.sin(angle), Math.cos(angle))]);
    for (const r of world.robots) {
      assert.ok(Math.abs(r.x) <= arena.size[0] / 2 && Math.abs(r.z) <= arena.size[1] / 2);
      assert.ok(!insideWall(arena, r.x, r.y + 0.35, r.z, 0), `inside a wall at ${r.x},${r.y},${r.z}`);
      assert.ok(r.y >= 0);
    }
  }
});

test('bombs arc to the target, wait out the fuse and hurt an area', () => {
  const world = fight(flat, { bomb: 'fb-boom' });
  world.robots[0].x = -6; world.robots[1].x = 4;
  run(world, 1, press(BTN.BOMB));
  let peak = 0, landedFor = 0;
  while (world.bombs.length) {
    run(world, 1);
    if (world.bombs[0]) { peak = Math.max(peak, world.bombs[0].y); if (world.bombs[0].landed) landedFor++; }
  }
  assert.ok(peak > 3.5);
  assert.ok(Math.abs(landedFor * DT - 1.2) < 0.1);
  assert.ok(world.robots[1].hp < world.robots[1].maxHp);
  assert.equal(world.robots[0].hp, world.robots[0].maxHp);
});

test('mine goes off once, only for the enemy', () => {
  const world = fight();
  const [a, b] = world.robots;
  run(world, 1, press(BTN.POD));
  run(world, 90);
  assert.equal(world.pods.length, 1, 'owner does not set it off');
  a.x = 0; b.x = world.pods[0].x + 1.5;
  run(world, 2);
  assert.equal(world.pods.length, 0);
  assert.ok(b.hp < b.maxHp);
});

test('decoy pulls the lock while its owner is close', () => {
  const world = fight(flat, {}, { pod: 'fb-decoy' });
  run(world, 1, NEUTRAL, press(BTN.POD));
  run(world, 1);
  assert.equal(world.robots[0].lock.kind, LOCK.DECOY);
  run(world, 60 * 3);
  assert.equal(world.robots[0].lock.kind, LOCK.ENEMY);
});

test('cloaked dash breaks the lock and leaves it at the last seen spot', () => {
  const world = fight(flat, {}, { body: 'fb-shade' });
  run(world, 1, NEUTRAL, press(BTN.JUMP)); run(world, 5);
  run(world, 1, NEUTRAL, press(BTN.JUMP, 0, 1));
  run(world, 6);
  const [a, b] = world.robots;
  assert.equal(a.lock.kind, LOCK.LOST);
  assert.ok(Math.abs(a.lock.z - b.z) > 1);
});

test('beacon speeds up tracking against a rival inside it', () => {
  const curve = withBeacon => {
    const world = fight(flat, { pod: 'fb-beacon' });
    const [a, b] = world.robots;
    a.x = -5; b.x = 5;
    if (withBeacon) run(world, 1, press(BTN.POD)); else run(world, 1);
    run(world, 1, press(BTN.FIRE));
    b.z = 3;
    run(world, 6);
    return world.bullets[0].dir.z;
  };
  assert.ok(curve(true) > curve(false) * 2);
});

test('charge winds up, lunges and hits hard at close range', () => {
  const world = fight();
  const [a, b] = world.robots;
  a.x = 0; b.x = 4;
  run(world, 1, press(BTN.CHARGE));
  run(world, 10);
  assert.equal(b.hp, b.maxHp, 'still winding up');
  run(world, 40);
  assert.ok(b.maxHp - b.hp >= 90);
  assert.ok(world.robots[1].knock >= TUNE.chargeKnock - 1);
});

test('fight ends at zero HP, and a trade is a draw', () => {
  const world = fight();
  world.robots[1].hp = 1;
  run(world, 90, press(BTN.FIRE));
  assert.equal(world.phase, PHASE.OVER);
  assert.equal(world.winner, 0);
  assert.ok(world.robots[1].hp === 0);

  const trade = fight();
  trade.robots[0].hp = trade.robots[1].hp = 1;
  run(trade, 90, press(BTN.FIRE), press(BTN.FIRE));
  assert.equal(trade.winner, 2);
});

test('identical inputs give identical fights', () => {
  const play = () => {
    const world = fight(content.arenas[0], {}, { gun: 'fb-seek' });
    const rand = seeded(42);
    for (let i = 0; i < 1200; i++) {
      const input = () => press(Math.floor(rand() * 32), rand() * 2 - 1, rand() * 2 - 1);
      step(world, [input(), input()]);
    }
    return JSON.stringify(snapshot(world));
  };
  assert.equal(play(), play());
});

test('AI against AI finishes fights with every starter gun', () => {
  for (const [n, gun] of ['fb-single', 'fb-fan', 'fb-seek'].entries()) {
    const world = createWorld(content.arenas[0], [buildOf({ gun }), buildOf({ gun, body: 'fb-shade' })]);
    const rand = seeded(100 + n);
    const ais = [createAI(0, rand), createAI(1, rand)];
    let ticks = 0;
    while (world.phase !== PHASE.OVER && ticks++ < 60 * 240) step(world, ais.map(ai => ai(world)));
    assert.equal(world.phase, PHASE.OVER, `${gun} fight never ended`);
  }
});

test('blending moves positions, takes the short way round and keeps newer state', () => {
  const world = fight();
  const a = snapshot(world);
  a.robots[0].yaw = 3;
  run(world, 1);
  const b = snapshot(world);
  b.robots[0].yaw = -3; b.robots[0].x = a.robots[0].x + 1; b.robots[0].hp = 5;
  const m = blend(a, b, 0.5);
  assert.ok(Math.abs(m.robots[0].x - a.robots[0].x - 0.5) < 1e-9);
  assert.ok(Math.abs(Math.abs(m.robots[0].yaw) - Math.PI) < 0.01);
  assert.equal(m.robots[0].hp, 5);
});

test('local match pauses, and a long hitch does not fast-forward', () => {
  const match = new LocalMatch(flat, [buildOf(), buildOf()], () => NEUTRAL);
  match.frame(0, NEUTRAL);
  match.frame(10000, NEUTRAL);
  assert.ok(match.world.tick <= 6);
  match.paused = true;
  const tick = match.world.tick;
  match.frame(10050, NEUTRAL);
  assert.equal(match.world.tick, tick);
});
