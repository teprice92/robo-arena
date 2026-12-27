import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TUNE, applyHit, armorDamage, blastDamage, jumpVelocity, lobTime, pelletAngles, sumStats, tickVitals, turnToward,
} from '../src/engine/combat.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not near ${b}`);
const robo = (over = {}) => ({ hp: 1000, knock: 0, sinceHit: 9, downT: 0, invulnT: 0, stats: { armor: 10 }, ...over });

test('stats are the body plus signed modifiers, kept in playable limits', () => {
  const total = sumStats([
    { stats: { hp: 980, speed: 9, armor: 8, dash: 6, jump: 4 } },
    { stats: { hp: -20, speed: 0.4, armor: -1, dash: 0.4, jump: -0.4 } },
  ]);
  assert.deepEqual(total, { hp: 960, speed: 9.4, armor: 7, dash: 6.4, jump: 3.6 });
  assert.equal(sumStats([{ stats: { hp: 1000, speed: 5, armor: 500, dash: 1, jump: 1 } }]).armor, 60);
  assert.equal(sumStats([]).hp, 100);
});

test('armor is percent reduction, capped, and a landed hit always costs something', () => {
  assert.equal(armorDamage(100, 0), 100);
  assert.equal(armorDamage(100, 16), 84);
  assert.equal(armorDamage(100, 99), 100 - TUNE.armorCap);
  assert.equal(armorDamage(1, 60), 1);
  assert.equal(armorDamage(0, 0), 0);
});

test('blast falls off to the rim and stops there', () => {
  assert.equal(blastDamage(100, 0, 3), 100);
  near(blastDamage(100, 3, 3), 100 * TUNE.blastEdge);
  assert.equal(blastDamage(100, 3.01, 3), 0);
  assert.ok(blastDamage(100, 1, 3) > blastDamage(100, 2, 3));
});

test('pellets cover the full spread evenly', () => {
  assert.deepEqual(pelletAngles(1, 40), [0]);
  const a = pelletAngles(5, 36);
  near((a[4] - a[0]) * 180 / Math.PI, 36);
  near(a[2], 0);
});

test('jump and lob timing follow gravity', () => {
  const v = jumpVelocity(4);
  near((v * v) / (2 * TUNE.gravity), 4);
  const t = lobTime(6);
  near((TUNE.gravity * t * t) / 8, 6);
});

test('tracking turns at most the allowed angle and never overshoots', () => {
  const fwd = { x: 0, y: 0, z: 1 }, right = { x: 1, y: 0, z: 0 };
  const d = turnToward(fwd, right, 0.1);
  near(Math.atan2(d.x, d.z), 0.1);
  near(Math.hypot(d.x, d.y, d.z), 1);
  assert.deepEqual(turnToward(fwd, right, 3), right);
  assert.deepEqual(turnToward(fwd, right, 0), fwd);
  assert.deepEqual(turnToward(fwd, { x: 0, y: 0, z: -1 }, 0.1), fwd);
});

test('a full meter floors a robo, then it reboots protected', () => {
  const r = robo();
  assert.deepEqual(applyHit(r, 100, 60), { damage: 90, floored: false, ko: false });
  assert.deepEqual(applyHit(r, 100, 60), { damage: 90, floored: true, ko: false });
  assert.equal(r.hp, 820);
  assert.equal(applyHit(r, 100, 60).damage, 0, 'no damage while down');
  let up = false, t = 0;
  while (!up && t < 5) { up = tickVitals(r, 1 / 60); t += 1 / 60; }
  near(t, TUNE.downTime, 0.05);
  assert.equal(r.knock, 0);
  assert.equal(applyHit(r, 100, 60).damage, 0, 'no damage while rebooting');
  for (let i = 0; i < 60 * TUNE.rebootInvuln + 2; i++) tickVitals(r, 1 / 60);
  assert.equal(applyHit(r, 100, 0).damage, 90);
});

test('meter waits, then drains', () => {
  const r = robo({ knock: 50, sinceHit: 0 });
  tickVitals(r, 0.5);
  assert.equal(r.knock, 50);
  tickVitals(r, 1);
  near(r.knock, 50 - TUNE.knockDecay);
});

test('knockout beats knockdown and HP never goes negative', () => {
  const r = robo({ hp: 20, knock: 90 });
  assert.deepEqual(applyHit(r, 500, 100), { damage: 20, floored: false, ko: true });
  assert.equal(r.hp, 0);
  assert.equal(applyHit(r, 10, 10).damage, 0);
});
