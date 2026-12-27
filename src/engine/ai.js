// Simple practice opponent. It sees only what a player's lock sees, so cloaks
// and decoys fool it, and it reacts a few times a second instead of every tick.
import { BTN, HEIGHT, LOCK, lineClear } from './sim.js';

export function createAI(index, random = Math.random) {
  const ai = { mx: 0, mz: 0, buttons: 0, think: 0, strafe: random() < 0.5 ? -1 : 1, stuck: 0, lastX: 0, lastZ: 0 };

  function plan(world) {
    const me = world.robots[index];
    const lock = me.lock;
    const dx = lock.x - me.x, dz = lock.z - me.z;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist, nz = dz / dist;
    const eye = { x: me.x, y: me.y + 1.1, z: me.z };
    const clear = lineClear(world.arena, eye, { x: lock.x, y: lock.y + 1.1, z: lock.z });
    const gun = me.parts.gun.behavior;
    const ideal = gun.pellets >= 4 ? 5 : gun.tracking >= 30 ? 11 : 9;

    if (random() < 0.12) ai.strafe *= -1;
    // Barely moved since the last thought while trying to: cover is in the way.
    ai.stuck = Math.hypot(me.x - ai.lastX, me.z - ai.lastZ) < 0.3 && (ai.mx || ai.mz) ? ai.stuck + 1 : 0;
    ai.lastX = me.x; ai.lastZ = me.z;
    if (ai.stuck > 1) ai.strafe *= -1;

    let push = clear ? Math.max(-1, Math.min(1, (dist - ideal) / 3)) : 0.8;
    let side = clear ? 0.8 : 1;
    let mx = nx * push - nz * ai.strafe * side, mz = nz * push + nx * ai.strafe * side;

    // Walk out of any enemy blast that is about to land here.
    const threat = world.bombs.find(b => b.owner !== index && Math.hypot(b.tx - me.x, b.tz - me.z) < b.radius + 1);
    if (threat) {
      mx = me.x - threat.tx; mz = me.z - threat.tz;
      if (Math.hypot(mx, mz) < 0.1) { mx = -nz; mz = nx; }
    }
    const len = Math.hypot(mx, mz) || 1;
    ai.mx = mx / Math.max(1, len); ai.mz = mz / Math.max(1, len);

    ai.buttons = 0;
    if (clear && lock.kind !== LOCK.LOST && dist < 22 && random() < 0.75) ai.buttons |= BTN.FIRE;
    if (dist < 16 && random() < 0.35) ai.buttons |= BTN.BOMB;
    if (me.parts.pod.behavior.type === 'beacon' ? dist < 10 : dist < 9 || random() < 0.05) ai.buttons |= BTN.POD;
    if (dist < 4.5 && Math.abs(lock.y - me.y) < HEIGHT && random() < 0.4) ai.buttons |= BTN.CHARGE;
    if (threat || ai.stuck > 1 || random() < (me.grounded ? 0.12 : 0.3)) ai.buttons |= BTN.JUMP;
  }

  return world => {
    ai.think -= 1;
    if (ai.think <= 0) {
      plan(world);
      ai.think = 11 + Math.floor(random() * 6);
      ai.hold = 3;
    } else if (--ai.hold <= 0) ai.buttons &= BTN.FIRE; // release taps so the next one registers
    return { mx: ai.mx, mz: ai.mz, buttons: ai.buttons };
  };
}
