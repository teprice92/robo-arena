// Practice opponent. It sees only what a player's lock sees, so cloaks and decoys
// fool it at every difficulty, and it reacts a few times a second instead of every tick.
import { BTN, HEIGHT, LOCK, lineClear } from './sim.js';

export const DIFFICULTY_ORDER = ['easy', 'normal', 'hard'];
export const DEFAULT_DIFFICULTY = 'normal';

/**
 * think: shortest ticks between thoughts (60 a second), plus up to `spread - 1` more.
 * fire, bomb, charge, jump, airJump, podNear, podFar: chance per thought, when the move makes sense.
 * dodge, late, wrong: how it answers each bomb, decided once per bomb. The rest go unnoticed.
 *   late: starts moving `lateBy` ticks after noticing. wrong: runs toward the blast.
 * idle: chance per thought of standing still. drift: meters its idea of the best range is off, at most.
 * strafe: sideways push. flip: chance per thought of changing strafe direction.
 */
export const DIFFICULTIES = {
  easy: { name: 'Easy', blurb: 'Slow to react and often misses its chance. Good for learning.',
    think: 34, spread: 17, fire: 0.25, bomb: 0.14, charge: 0.08, podNear: 0.2, podFar: 0.01, jump: 0.08, airJump: 0.1,
    dodge: 0, late: 0.4, lateBy: 40, wrong: 0.25, idle: 0.3, drift: 4, strafe: 0.4, flip: 0.25 },
  normal: { name: 'Normal', blurb: 'A fair fight. Leaves openings and misjudges some bombs.',
    think: 16, spread: 8, fire: 0.6, bomb: 0.28, charge: 0.28, podNear: 0.65, podFar: 0.03, jump: 0.1, airJump: 0.2,
    dodge: 0.55, late: 0.25, lateBy: 25, wrong: 0.1, idle: 0.06, drift: 1.5, strafe: 0.7, flip: 0.18 },
  // The v0.2 opponent, move for move. A test holds it to that.
  hard: { name: 'Hard', blurb: 'Quick, always moving, and dodges every bomb it can.',
    think: 11, spread: 6, fire: 0.75, bomb: 0.35, charge: 0.4, podNear: 1, podFar: 0.05, jump: 0.12, airJump: 0.3,
    dodge: 1, late: 0, lateBy: 0, wrong: 0, idle: 0, drift: 0, strafe: 0.8, flip: 0.12 },
};

/** A known difficulty id, whatever comes in. */
export const difficultyOf = id => (DIFFICULTY_ORDER.includes(id) ? id : DEFAULT_DIFFICULTY);

export function createAI(index, random = Math.random, difficulty = DEFAULT_DIFFICULTY) {
  const skill = DIFFICULTIES[difficultyOf(difficulty)];
  const ai = { mx: 0, mz: 0, buttons: 0, think: 0, strafe: random() < 0.5 ? -1 : 1, stuck: 0, lastX: 0, lastZ: 0, tick: 0, bomb: null };
  // Certain and impossible things draw no random number, which keeps Hard's sequence as it was.
  const chance = p => p >= 1 || (p > 0 && random() < p);

  /** What to do about a bomb: 1 run from it, -1 run into it, 0 nothing (yet). */
  function answer(threat) {
    if (skill.dodge >= 1) return 1;
    if (ai.bomb?.id !== threat.id) {
      const roll = random(), { dodge, late, wrong } = skill;
      ai.bomb = roll < dodge ? { id: threat.id, way: 1, from: ai.tick }
        : roll < dodge + late ? { id: threat.id, way: 1, from: ai.tick + skill.lateBy }
        : { id: threat.id, way: roll < dodge + late + wrong ? -1 : 0, from: ai.tick };
    }
    return ai.tick >= ai.bomb.from ? ai.bomb.way : 0;
  }

  function plan(world) {
    const me = world.robots[index];
    const lock = me.lock;
    const dx = lock.x - me.x, dz = lock.z - me.z;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist, nz = dz / dist;
    const eye = { x: me.x, y: me.y + 1.1, z: me.z };
    const clear = lineClear(world.arena, eye, { x: lock.x, y: lock.y + 1.1, z: lock.z });
    const gun = me.parts.gun.behavior;
    let ideal = gun.pellets >= 4 ? 5 : gun.tracking >= 30 ? 11 : 9;
    if (skill.drift) ideal += (random() * 2 - 1) * skill.drift;

    if (chance(skill.flip)) ai.strafe *= -1;
    // Barely moved since the last thought while trying to: cover is in the way.
    ai.stuck = Math.hypot(me.x - ai.lastX, me.z - ai.lastZ) < 0.3 && (ai.mx || ai.mz) ? ai.stuck + 1 : 0;
    ai.lastX = me.x; ai.lastZ = me.z;
    if (ai.stuck > 1) ai.strafe *= -1;

    let push = clear ? Math.max(-1, Math.min(1, (dist - ideal) / 3)) : 0.8;
    let side = clear ? skill.strafe : 1;
    let mx = nx * push - nz * ai.strafe * side, mz = nz * push + nx * ai.strafe * side;
    if (chance(skill.idle)) mx = mz = 0;

    // Any enemy blast about to land here. Hard always walks out of it, the others only sometimes.
    const threat = world.bombs.find(b => b.owner !== index && Math.hypot(b.tx - me.x, b.tz - me.z) < b.radius + 1);
    const way = threat ? answer(threat) : 0;
    if (way) {
      mx = (me.x - threat.tx) * way; mz = (me.z - threat.tz) * way;
      if (Math.hypot(mx, mz) < 0.1) { mx = way > 0 ? -nz : 0; mz = way > 0 ? nx : 0; }
    }
    const len = Math.hypot(mx, mz) || 1;
    ai.mx = mx / Math.max(1, len); ai.mz = mz / Math.max(1, len);

    ai.buttons = 0;
    if (clear && lock.kind !== LOCK.LOST && dist < 22 && chance(skill.fire)) ai.buttons |= BTN.FIRE;
    if (dist < 16 && chance(skill.bomb)) ai.buttons |= BTN.BOMB;
    const beacon = me.parts.pod.behavior.type === 'beacon';
    if (dist < (beacon ? 10 : 9) ? chance(skill.podNear) : !beacon && chance(skill.podFar)) ai.buttons |= BTN.POD;
    if (dist < 4.5 && Math.abs(lock.y - me.y) < HEIGHT && chance(skill.charge)) ai.buttons |= BTN.CHARGE;
    if (way > 0 || ai.stuck > 1 || chance(me.grounded ? skill.jump : skill.airJump)) ai.buttons |= BTN.JUMP;
  }

  return world => {
    ai.tick += 1;
    ai.think -= 1;
    if (ai.think <= 0) {
      plan(world);
      ai.think = skill.think + Math.floor(random() * skill.spread);
      ai.hold = 3;
    } else if (--ai.hold <= 0) ai.buttons &= BTN.FIRE; // release taps so the next one registers
    return { mx: ai.mx, mz: ai.mz, buttons: ai.buttons };
  };
}
