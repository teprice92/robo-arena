#!/usr/bin/env node
// AI-vs-AI fights. A rough smell test for balance, not a verdict: the practice AI
// does not play like a person. Seeded, so the same code gives the same numbers.
// Both sides play on Hard, the difficulty that uses its parts the most.
//   1. every commander's signature build against the others
//   2. every part against the others in its slot, on otherwise identical robos
// Usage: node tools/balance.mjs [fights per pairing] [content folder]
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAI } from '../src/engine/ai.js';
import { SLOTS } from '../src/engine/combat.js';
import { indexContent, resolveBuild } from '../src/engine/content.js';
import { PHASE, TICK_RATE, createWorld, step } from '../src/engine/sim.js';

export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fights two resolved builds, swapping sides every other time. levels: the difficulty a and b play at. */
export function duel(arena, a, b, fights, seed = 1, levels = ['hard', 'hard']) {
  const out = { a: 0, b: 0, draws: 0, unfinished: 0, seconds: 0 };
  for (let n = 0; n < fights; n++) {
    const world = createWorld(arena, n % 2 ? [b, a] : [a, b]);
    const [first, second] = n % 2 ? [levels[1], levels[0]] : levels;
    const ais = [createAI(0, seeded(seed * 7919 + n * 2), first), createAI(1, seeded(seed * 7919 + n * 2 + 1), second)];
    while (world.phase !== PHASE.OVER && world.tick < TICK_RATE * 300) step(world, ais.map(ai => ai(world)));
    out.seconds += world.tick / TICK_RATE / fights;
    if (world.phase !== PHASE.OVER) out.unfinished++;
    else if (world.winner === 2) out.draws++;
    else out[(world.winner === 0) === (n % 2 === 0) ? 'a' : 'b']++;
  }
  return out;
}

/** Win share of every part against its slot rivals, on each commander's robo in turn. */
export function partShares(content, fights) {
  const arena = content.arenas[0];
  return SLOTS.map(slot => {
    const parts = content.bySlot[slot], points = new Map(parts.map(p => [p, 0]));
    let games = 0;
    for (const c of content.commanders) for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const [a, b] = [parts[i], parts[j]].map(p => resolveBuild(content, { ...c.signatureBuild, [slot]: p.id }));
      const r = duel(arena, a, b, fights, ++games);
      const even = (r.draws + r.unfinished) / 2;
      points.set(parts[i], points.get(parts[i]) + r.a + even);
      points.set(parts[j], points.get(parts[j]) + r.b + even);
    }
    const each = content.commanders.length * (parts.length - 1) * fights;
    return { slot, parts: parts.map(p => ({ name: p.name, share: points.get(p) / each })) };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fights = Number(process.argv[2]) || 40;
  const folder = process.argv[3] ? resolve(process.argv[3]) : fileURLToPath(new URL('../src/content', import.meta.url));
  const files = ['parts', 'commanders', 'arenas'].map(n => resolve(folder, `${n}.js`));
  const real = files.every(existsSync);
  const raw = real ? Object.assign({}, ...await Promise.all(files.map(f => import(pathToFileURL(f))))) : await import('../src/engine/fallback-content.js');
  const content = indexContent(raw, !real), list = content.commanders;
  console.log(`${real ? folder : 'fallback content'}, ${content.arenas[0].name}, ${fights} fights each\n\nSignature builds`);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const r = duel(content.arenas[0], ...[list[i], list[j]].map(c => resolveBuild(content, c.signatureBuild)), fights);
    console.log(`  ${list[i].name} ${r.a} - ${r.b} ${list[j].name}  draws ${r.draws}  unfinished ${r.unfinished}  average ${r.seconds.toFixed(0)}s`);
  }
  console.log('\nParts: share of fights won against the same slot (50% is even)');
  for (const { slot, parts } of partShares(content, fights)) {
    console.log(`  ${slot.padEnd(5)} ${parts.map(p => `${p.name} ${Math.round(p.share * 100)}%${p.share > 0.7 ? ' DOMINATES' : p.share < 0.3 ? ' weak' : ''}`).join('   ')}`);
  }
}
