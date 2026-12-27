// What changes when one part replaces another. Pure data for the garage.
import { SLOTS, STATS, sumStats } from './combat.js';

const round = v => Math.round(v * 100) / 100;
export const STAT_LABELS = { hp: 'HP', speed: 'Speed', armor: 'Armor', dash: 'Dash', jump: 'Jump' };

// better: 1 when more is better, -1 when less is better, 0 when it is a matter of taste
const ROWS = {
  body: [['Air dashes', b => b.airDashes, 1], ['Cloak', b => b.cloakTime, 1, 's']],
  gun: [['Damage per shot', b => b.damage * b.pellets, 1], ['Damage per second', b => (b.damage * b.pellets) / b.cooldown, 1],
    ['Reload', b => b.cooldown, -1, 's'], ['Shot speed', b => b.speed, 1], ['Tracking', b => b.tracking, 1, '°/s'], ['Spread', b => b.spread, 0, '°']],
  bomb: [['Damage', b => b.damage, 1], ['Reload', b => b.cooldown, -1, 's'], ['Radius', b => b.radius, 1], ['Fuse', b => b.fuse, 0, 's'], ['Arc', b => b.arc, 0]],
  pod: [['Damage', b => b.damage ?? 0, 1], ['Tracking bonus', b => b.trackingBonus ?? 0, 1, '°/s'], ['Reload', b => b.cooldown, -1, 's'],
    ['Lasts', b => b.duration, 1, 's'], ['Radius', b => b.radius, 1]],
  legs: [['Braking', b => b.brakeTime, -1, 's'], ['Dash reload', b => b.dashCooldown, -1, 's'], ['Extra jumps', b => b.extraJumps, 1]],
};

const row = (label, from, to, better, unit = '') =>
  ({ label, from: round(from), to: round(to), delta: round(to - from), good: Math.sign(round(to - from)) * better, unit });

/** Totals before and after putting `part` into a resolved build ({ slot: part }). */
export function compareTotals(build, part) {
  const now = sumStats(SLOTS.map(s => build[s]));
  const next = sumStats(SLOTS.map(s => (s === part.slot ? part : build[s])));
  return STATS.map(key => ({ key, ...row(STAT_LABELS[key], now[key], next[key], 1, key === 'armor' ? '%' : '') }));
}

/** Differences in what the part does. Unchanged rows are left out. */
export function compareBehavior(from, to) {
  if (from.slot !== to.slot) throw new Error('Only parts of the same slot can be compared');
  return ROWS[to.slot].map(([label, read, better, unit]) => row(label, read(from.behavior), read(to.behavior), better, unit))
    .filter(r => r.delta !== 0);
}

export const signed = r => `${r.delta > 0 ? '+' : '−'}${Math.abs(r.delta)}${r.unit}`;
