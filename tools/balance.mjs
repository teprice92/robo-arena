#!/usr/bin/env node
// AI-vs-AI fights between the commanders' signature builds. A rough smell test
// for balance, not a verdict: the practice AI does not play like a person.
// Usage: node tools/balance.mjs [fights per pairing]
import { existsSync } from 'node:fs';
import { createAI } from '../src/engine/ai.js';
import { indexContent, resolveBuild } from '../src/engine/content.js';
import { PHASE, TICK_RATE, createWorld, step } from '../src/engine/sim.js';

const at = name => new URL(`../src/content/${name}.js`, import.meta.url);
const names = ['parts', 'commanders', 'arenas'];
const real = names.every(n => existsSync(at(n)));
const raw = real ? Object.assign({}, ...await Promise.all(names.map(n => import(at(n))))) : await import('../src/engine/fallback-content.js');
const content = indexContent(raw, !real);
const fights = Number(process.argv[2]) || 40;
console.log(`${real ? 'src/content' : 'fallback content'}, ${content.arenas[0].name}, ${fights} fights each`);

const list = content.commanders;
for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
  const wins = [0, 0, 0];
  let ticks = 0, unfinished = 0;
  for (let n = 0; n < fights; n++) {
    const pair = n % 2 ? [list[j], list[i]] : [list[i], list[j]]; // swap sides
    const world = createWorld(content.arenas[0], pair.map(c => resolveBuild(content, c.signatureBuild)));
    const ais = [createAI(0), createAI(1)];
    while (world.phase !== PHASE.OVER && world.tick < TICK_RATE * 300) step(world, ais.map(ai => ai(world)));
    ticks += world.tick;
    if (world.phase !== PHASE.OVER) unfinished++;
    else wins[world.winner === 2 ? 2 : n % 2 ? 1 - world.winner : world.winner]++;
  }
  console.log(`${list[i].name} ${wins[0]} - ${wins[1]} ${list[j].name}  draws ${wins[2]}  unfinished ${unfinished}  average ${(ticks / fights / TICK_RATE).toFixed(0)}s`);
}
