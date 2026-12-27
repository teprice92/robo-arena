import test from 'node:test';
import assert from 'node:assert/strict';
import { Profile } from '../src/ui/storage.js';

const memory = (start = {}) => {
  const map = new Map(Object.entries(start));
  return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) };
};

test('head-to-head is the same from both sides and survives a reload', () => {
  const store = memory();
  const p = new Profile(store);
  assert.ok(p.recordLinked('m1', 'taylor', 'marshall', 'taylor'));
  assert.ok(p.recordLinked('m2', 'marshall', 'taylor', 'taylor'));
  assert.ok(p.recordLinked('m3', 'marshall', 'taylor', 'marshall'));
  assert.ok(p.recordLinked('m4', 'taylor', 'marshall', null));
  const again = new Profile(store);
  assert.deepEqual(again.headToHead('taylor', 'marshall'), { a: 2, b: 1, draws: 1 });
  assert.deepEqual(again.headToHead('marshall', 'taylor'), { a: 1, b: 2, draws: 1 });
});

test('a match counts once, and mirror matches do not count', () => {
  const p = new Profile(memory());
  p.recordLinked('m1', 'a', 'b', 'a');
  assert.equal(p.recordLinked('m1', 'a', 'b', 'a'), false);
  assert.equal(p.recordLinked('m2', 'a', 'a', 'a'), false);
  assert.equal(p.headToHead('a', 'b').a, 1);
});

test('damaged or blocked storage never stops the game', () => {
  for (const junk of ['{', '[]', '7', '{"linked":5,"practice":{"a":{"wins":"x"}}}']) {
    const p = new Profile(memory({ 'robo-arena/v1': junk }));
    assert.deepEqual(p.practice('a'), { wins: 0, losses: 0, draws: 0 });
    assert.ok(p.recordPractice('a', 'wins'));
  }
  const blocked = new Profile({ getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } });
  assert.equal(blocked.recordPractice('a', 'wins'), false);
  assert.equal(blocked.practice('a').wins, 1);
  assert.equal(new Profile(null).setCommander('a'), false);
});
