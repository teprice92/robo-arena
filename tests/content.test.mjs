import test from 'node:test';
import assert from 'node:assert/strict';
import { parts } from '../src/content/parts.js';
import { commanders } from '../src/content/commanders.js';
import { arenas } from '../src/content/arenas.js';

const fields = {
  body: ['airDashes', 'dashDuration', 'cloakTime'],
  gun: ['damage', 'cooldown', 'speed', 'pellets', 'spread', 'tracking'],
  bomb: ['damage', 'cooldown', 'radius', 'arc', 'fuse'],
  pod: ['cooldown', 'duration', 'radius'],
  legs: ['brakeTime', 'dashCooldown', 'extraJumps'],
};
const slots = Object.keys(fields);
const limits = { hp: [600, 1500], speed: [3, 14], armor: [0, 30], dash: [1, 10], jump: [1, 8] };
const color = value => assert.match(value, /^#[0-9a-f]{6}$/i);
const label = value => assert.ok(typeof value === 'string' && value.trim());
const range = (n, min, max) => assert.ok(Number.isFinite(n) && n >= min && n <= max, String(n));
const keys = (obj, expected) => assert.deepEqual(Object.keys(obj).sort(), [...expected].sort());

test('unique ids and display names', () => {
  const ids = new Set();
  for (const item of [...parts, ...commanders, ...arenas]) {
    assert.match(item.id, /^[a-z][a-z0-9-]*$/);
    assert.ok(!ids.has(item.id), item.id);
    ids.add(item.id);
    label(item.name);
  }
});

test('distinct equipment and slot parameters', () => {
  for (const slot of slots) {
    const options = parts.filter(p => p.slot === slot);
    assert.ok(options.length >= 5);
    for (const key of ['stats', 'behavior'])
      assert.equal(new Set(options.map(p => JSON.stringify(p[key]))).size, options.length);
  }
  for (const p of parts) {
    label(p.desc);
    color(p.color);
    assert.ok(slots.includes(p.slot));
    keys(p.stats, Object.keys(limits));
    for (const [key, bounds] of Object.entries(limits))
      range(p.stats[key], ...(p.slot === 'body' ? bounds : [-bounds[1]/2, bounds[1]/2]));
    const b = p.behavior;
    for (const key of fields[p.slot])
      range(b[key], ['airDashes','cloakTime','spread','tracking','fuse','extraJumps'].includes(key) ? 0 : 0.01, 250);
    for (const key of ['airDashes','pellets','extraJumps'])
      if (key in b) assert.ok(Number.isInteger(b[key]));
    if (p.slot === 'pod') {
      assert.ok(['beacon','decoy','mine'].includes(b.type));
      if (b.type === 'mine') range(b.damage, 1, 200);
      if (b.type === 'beacon') range(b.trackingBonus, 1, 90);
    }
  }
});

test('every possible loadout has playable totals', () => {
  let builds = [[]];
  for (const slot of slots)
    builds = builds.flatMap(build => parts.filter(p => p.slot === slot).map(p => [...build, p]));
  for (const build of builds)
    for (const [key, bounds] of Object.entries(limits))
      range(build.reduce((sum, p) => sum + p.stats[key], 0), ...bounds);
});

test('commander profiles and signature slots resolve', () => {
  for (const id of ['taylor','marshall','guest']) assert.ok(commanders.some(c => c.id === id));
  for (const c of commanders) {
    label(c.title);
    label(c.emblem);
    color(c.colors.primary);
    color(c.colors.accent);
    assert.ok(Array.isArray(c.taunts) && new Set(c.taunts).size >= 6);
    c.taunts.forEach(label);
    assert.notDeepEqual(c.secondaryBuild, c.signatureBuild);
    for (const build of [c.signatureBuild, c.secondaryBuild]) {
      keys(build, slots);
      for (const slot of slots)
        assert.equal(parts.find(p => p.id === build[slot])?.slot, slot);
    }
  }
});

test('arena themes and bounded cover', () => {
  assert.ok(arenas.length >= 3 && arenas.some(a => a.id === 'kallax'));
  for (const a of arenas) {
    label(a.desc);
    assert.ok(Array.isArray(a.size) && a.size.length === 2);
    a.size.forEach(n => range(n, 10, 100));
    for (const key of ['floor','wall','accent','background']) color(a.theme[key]);
    assert.ok(Array.isArray(a.walls) && a.walls.length);
    for (const {x,z,w,d,h} of a.walls) {
      range(w, 0.1, a.size[0]);
      range(d, 0.1, a.size[1]);
      range(h, 0.1, 10);
      range(x, (w-a.size[0])/2, (a.size[0]-w)/2);
      range(z, (d-a.size[1])/2, (a.size[1]-d)/2);
    }
  }
});

test('every part has a stat advantage over each same-slot alternative', () => {
  for (const a of parts)
    for (const b of parts)
      if (a !== b && a.slot === b.slot)
        assert.ok(Object.keys(limits).some(k => a.stats[k] > b.stats[k]), a.id + ' vs ' + b.id);
});

test('Bloomcoil keeps the center firing lane clear and offers symmetric cover', () => {
  const { walls } = arenas.find(a => a.id === 'bloomcoil');
  for (const { x, z, w, d, h } of walls) {
    assert.ok(Math.abs(z) - d / 2 >= 3);
    assert.ok(walls.some(b => b.x === -x && b.z === -z && b.w === w && b.d === d && b.h === h));
  }
});
