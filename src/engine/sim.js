// Fixed-step fight simulation. Plain data in, plain data out: it runs the same
// in the browser, on the linked host and under node --test. No randomness.
import {
  SLOTS, TUNE, applyHit, blastDamage, canBeHit, clamp, jumpVelocity, lobTime,
  pelletAngles, sumStats, tickVitals, turnToward,
} from './combat.js';

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const BTN = { JUMP: 1, FIRE: 2, BOMB: 4, POD: 8, CHARGE: 16 };
export const NEUTRAL = Object.freeze({ mx: 0, mz: 0, buttons: 0 });
export const PHASE = { COUNTDOWN: 0, FIGHT: 1, OVER: 2 };
export const EVENT = {
  SHOT: 0, HIT: 1, BLAST: 2, FLOORED: 3, REBOOT: 4, KO: 5, DASH: 6, JUMP: 7,
  SPARK: 8, POD: 9, CHARGE: 10, THROW: 11, GO: 12, WINDUP: 13, SLAM: 14,
};
export const LOCK = { ENEMY: 0, DECOY: 1, LOST: 2 };
export const POD_TYPES = ['beacon', 'decoy', 'mine'];

export const RADIUS = 0.6;      // robo body radius
export const HEIGHT = 1.8;      // robo height
const MUZZLE = 1.1;             // height shots leave from and aim at
const BULLET_R = 0.18;
const STEP_UP = 0.3;            // ledges this small are walked onto
const COUNTDOWN = 3;
const BOMB_RANGE = 18;
const BEACON_THROW = 5;
const MINE_ARM = 0.5;
const EVENT_KEEP = 20;          // ticks an event stays in snapshots, to outlive packet loss

export function createWorld(arena, builds) {
  const [w] = arena.size;
  const world = {
    arena, tick: 0, phase: PHASE.COUNTDOWN, timer: COUNTDOWN, winner: -1, nextId: 1, freeze: 0,
    robots: builds.map((parts, i) => {
      const side = i === 0 ? -1 : 1;
      const stats = sumStats(SLOTS.map(s => parts[s]));
      return {
        i, parts, stats, x: side * (w / 2 - 3), y: 0, z: 0, vx: 0, vy: 0, vz: 0,
        yaw: -side * Math.PI / 2, grounded: true, hp: stats.hp, maxHp: stats.hp,
        knock: 0, sinceHit: 99, downT: 0, invulnT: 0,
        gunCd: 0, bombCd: 0, podCd: 0, dashCd: 0, chargeCd: 0,
        dashT: 0, dashX: 0, dashZ: 0, dashesLeft: 0, jumpsLeft: 0, cloakT: 0,
        chargeT: 0, chargeStage: 0, chargeHit: false, prevButtons: 0, taps: 0,
        lock: { kind: LOCK.ENEMY, x: -side * (w / 2 - 3), y: 0, z: 0 },
      };
    }),
    bullets: [], bombs: [], pods: [], events: [],
  };
  return world;
}

function emit(world, type, x, y, z, who = 0, value = 0) {
  world.events.push({ id: world.nextId++ & 0xffff, tick: world.tick, type, x, y, z, who, value });
}
/** Hit-stop. It is part of the simulation so both linked devices feel the same beat. */
function holdFor(world, ticks) { world.freeze = Math.max(world.freeze, ticks); }
const newId = world => world.nextId++ & 0xffff;

// ---------- geometry ----------

function overlapsWall(w, x, z, r) {
  const dx = x - clamp(x, w.x - w.w / 2, w.x + w.w / 2);
  const dz = z - clamp(z, w.z - w.d / 2, w.z + w.d / 2);
  return dx * dx + dz * dz < r * r;
}

export function insideWall(arena, x, y, z, r = 0) {
  for (const w of arena.walls) {
    if (y < w.h && x > w.x - w.w / 2 - r && x < w.x + w.w / 2 + r &&
        z > w.z - w.d / 2 - r && z < w.z + w.d / 2 + r) return true;
  }
  return false;
}

function outOfBounds(arena, x, z) {
  return Math.abs(x) > arena.size[0] / 2 || Math.abs(z) > arena.size[1] / 2;
}

function groundUnder(arena, x, y, z, r) {
  let top = 0;
  for (const w of arena.walls) {
    if (w.h <= y + STEP_UP && w.h > top && overlapsWall(w, x, z, r)) top = w.h;
  }
  return top;
}

/** True when nothing solid stands between two points. */
export function lineClear(arena, a, b) {
  const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const steps = Math.ceil(dist / 0.4);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (insideWall(arena, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)) return false;
  }
  return true;
}

function keepOut(arena, r) {
  const [w, d] = arena.size;
  r.x = clamp(r.x, -w / 2 + RADIUS, w / 2 - RADIUS);
  r.z = clamp(r.z, -d / 2 + RADIUS, d / 2 - RADIUS);
  for (const wall of arena.walls) {
    if (r.y + STEP_UP >= wall.h || !overlapsWall(wall, r.x, r.z, RADIUS)) continue;
    const x0 = wall.x - wall.w / 2, x1 = wall.x + wall.w / 2;
    const z0 = wall.z - wall.d / 2, z1 = wall.z + wall.d / 2;
    const cx = clamp(r.x, x0, x1), cz = clamp(r.z, z0, z1);
    const dx = r.x - cx, dz = r.z - cz;
    const dist = Math.hypot(dx, dz);
    if (dist > 1e-6) {
      r.x = cx + (dx / dist) * RADIUS;
      r.z = cz + (dz / dist) * RADIUS;
    } else {
      // Centre is inside the box: leave by the nearest face.
      const exits = [[r.x - x0, 'x', x0 - RADIUS], [x1 - r.x, 'x', x1 + RADIUS],
        [r.z - z0, 'z', z0 - RADIUS], [z1 - r.z, 'z', z1 + RADIUS]];
      exits.sort((a, b) => a[0] - b[0]);
      r[exits[0][1]] = exits[0][2];
    }
  }
}

function moveRobot(arena, r, vx, vz) {
  const steps = Math.max(1, Math.ceil((Math.hypot(vx, vz) * DT) / 0.25));
  for (let i = 0; i < steps; i++) {
    r.x += (vx * DT) / steps;
    r.z += (vz * DT) / steps;
    keepOut(arena, r);
  }
}

// ---------- targeting ----------

const decoyFor = (world, enemy) => world.pods.find(p => p.owner === enemy.i && p.type === 'decoy' &&
  Math.hypot(enemy.x - p.x, enemy.z - p.z) <= p.radius);

function updateLock(world, r, enemy) {
  const decoy = decoyFor(world, enemy);
  if (decoy) r.lock = { kind: LOCK.DECOY, x: decoy.x, y: decoy.y, z: decoy.z };
  else if (enemy.cloakT > 0) r.lock.kind = LOCK.LOST; // keep pointing at the last seen spot
  else r.lock = { kind: LOCK.ENEMY, x: enemy.x, y: enemy.y, z: enemy.z };
}

function trackingFor(world, r, enemy) {
  let deg = r.parts.gun.behavior.tracking;
  for (const p of world.pods) {
    if (p.type === 'beacon' && p.owner === r.i && Math.hypot(enemy.x - p.x, enemy.z - p.z) <= p.radius) {
      deg += p.trackingBonus;
      break;
    }
  }
  return deg;
}

// ---------- hits ----------

function hurt(world, target, raw, knock, x, y, z) {
  const res = applyHit(target, raw, knock);
  if (!res.damage) return res;
  emit(world, EVENT.HIT, x, y, z, target.i, res.damage);
  if (res.floored || res.ko) {
    emit(world, res.ko ? EVENT.KO : EVENT.FLOORED, target.x, target.y, target.z, target.i);
    holdFor(world, res.ko ? TUNE.freeze.ko : TUNE.freeze.floored);
    target.dashT = target.cloakT = 0;
    target.chargeStage = 0;
  }
  return res;
}

function shove(target, dx, dz, force) {
  const len = Math.hypot(dx, dz) || 1;
  target.vx += (dx / len) * force;
  target.vz += (dz / len) * force;
}

function explode(world, owner, x, y, z, radius, damage) {
  emit(world, EVENT.BLAST, x, y, z, owner, Math.round(radius * 100));
  const target = world.robots[1 - owner];
  const dist = Math.max(0, Math.hypot(target.x - x, target.y + HEIGHT / 2 - (y + HEIGHT / 2), target.z - z) - RADIUS);
  const raw = blastDamage(damage, dist, radius);
  if (raw > 0 && canBeHit(target)) {
    holdFor(world, TUNE.freeze.blast);
    hurt(world, target, raw, raw * TUNE.blastKnock, target.x, target.y + 1, target.z);
    shove(target, target.x - x, target.z - z, 9);
  }
}

// ---------- robo actions ----------

function fireGun(world, r) {
  const gun = r.parts.gun.behavior;
  const from = { x: r.x, y: r.y + MUZZLE, z: r.z };
  const dx = r.lock.x - from.x, dy = r.lock.y + MUZZLE - from.y, dz = r.lock.z - from.z;
  const flat = Math.hypot(dx, dz);
  const heading = flat > 1e-3 ? Math.atan2(dx, dz) : r.yaw;
  const len = Math.hypot(flat, dy) || 1;
  const cosP = flat > 1e-3 ? flat / len : 1, sinP = flat > 1e-3 ? dy / len : 0;
  for (const off of pelletAngles(gun.pellets, gun.spread)) {
    const a = heading + off;
    const dir = { x: Math.sin(a) * cosP, y: sinP, z: Math.cos(a) * cosP };
    world.bullets.push({ id: newId(world), owner: r.i, x: from.x + dir.x * 0.9, y: from.y, z: from.z + dir.z * 0.9,
      dir, speed: gun.speed, damage: gun.damage, life: 2.5 });
  }
  r.yaw = heading;
  r.gunCd = gun.cooldown;
  emit(world, EVENT.SHOT, from.x + Math.sin(heading), from.y, from.z + Math.cos(heading), r.i);
}

function throwBomb(world, r) {
  const bomb = r.parts.bomb.behavior;
  let dx = r.lock.x - r.x, dz = r.lock.z - r.z;
  const dist = Math.hypot(dx, dz);
  const scale = dist > BOMB_RANGE ? BOMB_RANGE / dist : 1;
  const tx = r.x + dx * scale, tz = r.z + dz * scale;
  world.bombs.push({ id: newId(world), owner: r.i, x: r.x, y: r.y + MUZZLE, z: r.z,
    sx: r.x, sy: r.y + MUZZLE, sz: r.z, tx, tz, ty: groundUnder(world.arena, tx, r.lock.y + 0.1, tz, 0.1),
    t: 0, time: lobTime(bomb.arc), arc: bomb.arc, fuse: bomb.fuse, landed: false,
    radius: bomb.radius, damage: bomb.damage });
  r.bombCd = bomb.cooldown;
  emit(world, EVENT.THROW, r.x, r.y + MUZZLE, r.z, r.i);
}

function deployPod(world, r) {
  const pod = r.parts.pod.behavior;
  let x = r.x, z = r.z;
  if (pod.type === 'beacon') {
    // Tossed ahead toward the lock, stopping at cover, so its circle covers the fight.
    const dx = r.lock.x - r.x, dz = r.lock.z - r.z;
    const len = Math.hypot(dx, dz) || 1;
    const reach = Math.min(BEACON_THROW, len);
    for (let d = 0.25; d <= reach; d += 0.25) {
      const nx = r.x + (dx / len) * d, nz = r.z + (dz / len) * d;
      if (insideWall(world.arena, nx, r.y + 0.2, nz, 0.3)) break;
      x = nx; z = nz;
    }
  }
  world.pods.push({ id: newId(world), owner: r.i, type: pod.type, x, z, y: groundUnder(world.arena, x, r.y, z, 0.3),
    life: pod.duration, age: 0, radius: pod.radius, damage: pod.damage ?? 0, trackingBonus: pod.trackingBonus ?? 0 });
  r.podCd = pod.cooldown;
  emit(world, EVENT.POD, x, r.y, z, r.i);
}

function startDash(world, r, mx, mz) {
  const body = r.parts.body.behavior;
  const len = Math.hypot(mx, mz);
  r.dashX = len > 0.2 ? mx / len : Math.sin(r.yaw);
  r.dashZ = len > 0.2 ? mz / len : Math.cos(r.yaw);
  r.dashT = body.dashDuration;
  r.dashesLeft--;
  r.dashCd = r.parts.legs.behavior.dashCooldown;
  r.cloakT = body.cloakTime;
  r.vy = 0;
  emit(world, EVENT.DASH, r.x, r.y + 0.9, r.z, r.i);
}

function jump(world, r) {
  r.vy = jumpVelocity(r.stats.jump);
  r.grounded = false;
  emit(world, EVENT.JUMP, r.x, r.y, r.z, r.i);
}

function pressJump(world, r, mx, mz) {
  if (r.grounded) {
    r.jumpsLeft = r.parts.legs.behavior.extraJumps;
    r.dashesLeft = r.parts.body.behavior.airDashes;
    return jump(world, r);
  }
  // In the air: push a direction to dash, leave the stick alone for an extra jump.
  const canDash = r.dashesLeft > 0 && r.dashCd <= 0 && r.dashT <= 0;
  const steering = Math.hypot(mx, mz) > 0.2;
  if (canDash && (steering || r.jumpsLeft <= 0)) startDash(world, r, mx, mz);
  else if (r.jumpsLeft > 0) { r.jumpsLeft--; r.dashT = 0; jump(world, r); }
}

function runCharge(world, r, enemy) {
  const c = TUNE.charge;
  r.chargeT -= DT;
  // Face the lock while winding up: the drawn lane then shows where the lunge will go.
  if (r.chargeStage === 1) r.yaw = Math.atan2(r.lock.x - r.x, r.lock.z - r.z);
  if (r.chargeStage === 2 && !r.chargeHit && canBeHit(enemy) &&
      Math.hypot(enemy.x - r.x, enemy.z - r.z) < c.reach && Math.abs(enemy.y - r.y) < HEIGHT) {
    r.chargeHit = true;
    holdFor(world, TUNE.freeze.charge);
    emit(world, EVENT.SLAM, (r.x + enemy.x) / 2, enemy.y + 1, (r.z + enemy.z) / 2, r.i);
    hurt(world, enemy, 90 + r.stats.speed * 3, TUNE.chargeKnock, enemy.x, enemy.y + 1, enemy.z);
    shove(enemy, enemy.x - r.x, enemy.z - r.z, 16);
  }
  if (r.chargeT > 0) return;
  r.chargeStage = (r.chargeStage + 1) % 4;
  if (r.chargeStage === 2) {
    // Commit to a direction as the lunge begins, so it can be sidestepped.
    r.yaw = Math.atan2(r.lock.x - r.x, r.lock.z - r.z);
    r.chargeT = c.lunge;
    emit(world, EVENT.CHARGE, r.x, r.y + 0.9, r.z, r.i);
  } else if (r.chargeStage === 3) r.chargeT = c.recover;
}

function stepRobot(world, r, enemy, input) {
  const { arena } = world;
  const live = world.phase === PHASE.FIGHT;
  const wasDown = r.downT > 0;
  if (tickVitals(r, DT)) emit(world, EVENT.REBOOT, r.x, r.y, r.z, r.i);
  for (const k of ['gunCd', 'bombCd', 'podCd', 'dashCd', 'chargeCd', 'cloakT']) r[k] = Math.max(0, r[k] - DT);
  updateLock(world, r, enemy);

  const active = live && !wasDown && r.hp > 0;
  let mx = active ? input.mx : 0, mz = active ? input.mz : 0;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  // Taps made during hit-stop were saved up and count now.
  const pressed = (input.buttons & ~r.prevButtons) | r.taps;
  const held = input.buttons | r.taps;
  r.taps = 0;
  r.prevButtons = input.buttons;

  if (active && r.chargeStage === 0) {
    if (pressed & BTN.JUMP) pressJump(world, r, mx, mz);
    if (pressed & BTN.CHARGE && r.chargeCd <= 0 && r.dashT <= 0) {
      r.chargeStage = 1; r.chargeT = TUNE.charge.windup; r.chargeHit = false; r.chargeCd = TUNE.charge.cooldown;
      emit(world, EVENT.WINDUP, r.x, r.y, r.z, r.i);
    } else {
      if (held & BTN.FIRE && r.gunCd <= 0) fireGun(world, r);
      if (pressed & BTN.BOMB && r.bombCd <= 0) throwBomb(world, r);
      if (pressed & BTN.POD && r.podCd <= 0) deployPod(world, r);
    }
  }
  if (r.chargeStage > 0) { if (active) runCharge(world, r, enemy); else r.chargeStage = 0; }

  // Horizontal velocity: quick to speed up, legs decide how fast it stops or turns.
  const rooted = r.chargeStage === 1 || r.chargeStage === 3;
  const wantX = rooted ? 0 : mx * r.stats.speed, wantZ = rooted ? 0 : mz * r.stats.speed;
  const dvx = wantX - r.vx, dvz = wantZ - r.vz;
  const dv = Math.hypot(dvx, dvz);
  if (dv > 1e-6) {
    const speeding = Math.hypot(wantX, wantZ) >= Math.hypot(r.vx, r.vz) && r.vx * wantX + r.vz * wantZ >= 0;
    const rate = r.stats.speed / (speeding ? 0.1 : r.parts.legs.behavior.brakeTime);
    const k = Math.min(1, ((r.grounded ? 1 : 0.6) * rate * DT) / dv);
    r.vx += dvx * k; r.vz += dvz * k;
  }
  if (r.chargeStage === 2) {
    const v = TUNE.charge.distance / TUNE.charge.lunge;
    moveRobot(arena, r, Math.sin(r.yaw) * v, Math.cos(r.yaw) * v);
  } else if (r.dashT > 0) {
    // The last tick covers only what is left, so a dash travels its rated distance.
    const v = (r.stats.dash / r.parts.body.behavior.dashDuration) * Math.min(1, r.dashT / DT);
    moveRobot(arena, r, r.dashX * v, r.dashZ * v);
  } else moveRobot(arena, r, r.vx, r.vz);

  if (r.dashT > 0) {
    r.dashT = r.dashT - DT < 1e-9 ? 0 : r.dashT - DT;
    r.vy = 0;
  } else {
    const ground = groundUnder(arena, r.x, r.y, r.z, RADIUS * 0.7);
    r.vy -= TUNE.gravity * DT;
    r.y += r.vy * DT;
    if (r.y <= ground && r.vy <= 0) { r.y = ground; r.vy = 0; r.grounded = true; }
    else if (r.y > ground + 0.02) {
      if (r.grounded) { // walked off a ledge: air moves are available
        r.jumpsLeft = r.parts.legs.behavior.extraJumps;
        r.dashesLeft = r.parts.body.behavior.airDashes;
      }
      r.grounded = false;
    }
    keepOut(arena, r);
  }

  if (active && r.chargeStage === 0) {
    const firing = input.buttons & BTN.FIRE;
    if (firing) r.yaw = Math.atan2(r.lock.x - r.x, r.lock.z - r.z);
    else if (Math.hypot(mx, mz) > 0.2) r.yaw = Math.atan2(mx, mz);
  }
}

function separate(arena, a, b) {
  if (Math.abs(a.y - b.y) > HEIGHT) return;
  const dx = b.x - a.x, dz = b.z - a.z;
  const dist = Math.hypot(dx, dz);
  const gap = RADIUS * 2 - dist;
  if (gap <= 0) return;
  const nx = dist > 1e-6 ? dx / dist : 1, nz = dist > 1e-6 ? dz / dist : 0;
  a.x -= (nx * gap) / 2; a.z -= (nz * gap) / 2;
  b.x += (nx * gap) / 2; b.z += (nz * gap) / 2;
  keepOut(arena, a); keepOut(arena, b);
}

// ---------- things in flight ----------

const touches = (b, t) => Math.hypot(b.x - t.x, b.z - t.z) < RADIUS + BULLET_R && b.y > t.y - 0.1 && b.y < t.y + HEIGHT;

function stepBullet(world, b) {
  const owner = world.robots[b.owner], target = world.robots[1 - b.owner];
  if (owner.lock.kind !== LOCK.LOST) {
    const wx = owner.lock.x - b.x, wy = owner.lock.y + MUZZLE - b.y, wz = owner.lock.z - b.z;
    const len = Math.hypot(wx, wy, wz);
    if (len > 0.5) {
      const rad = (trackingFor(world, owner, target) * Math.PI / 180) * DT;
      b.dir = turnToward(b.dir, { x: wx / len, y: wy / len, z: wz / len }, rad);
    }
  }
  b.life -= DT;
  const steps = Math.max(1, Math.ceil((b.speed * DT) / 0.3));
  for (let i = 0; i < steps; i++) {
    const d = (b.speed * DT) / steps;
    b.x += b.dir.x * d; b.y += b.dir.y * d; b.z += b.dir.z * d;
    if (canBeHit(target) && touches(b, target)) {
      hurt(world, target, b.damage, b.damage * TUNE.gunKnock, b.x, b.y, b.z);
      return false;
    }
    const decoy = world.pods.find(p => p.type === 'decoy' && p.owner === target.i && touches(b, p));
    if (decoy || b.y < 0 || outOfBounds(world.arena, b.x, b.z) || insideWall(world.arena, b.x, b.y, b.z)) {
      emit(world, EVENT.SPARK, b.x, Math.max(0, b.y), b.z, b.owner);
      return false;
    }
  }
  return b.life > 0;
}

function stepBomb(world, b) {
  if (!b.landed) {
    b.t += DT;
    const s = Math.min(1, b.t / b.time);
    const x = b.sx + (b.tx - b.sx) * s, z = b.sz + (b.tz - b.sz) * s;
    const y = b.sy + (b.ty - b.sy) * s + 4 * b.arc * s * (1 - s);
    if (s < 1 && insideWall(world.arena, x, y, z)) {
      b.landed = true; // clipped cover: drop where it was last clear
      b.y = groundUnder(world.arena, b.x, b.y, b.z, 0.1);
    } else {
      b.x = x; b.y = y; b.z = z;
      b.landed = s >= 1;
    }
  } else b.fuse -= DT;
  if (b.landed && b.fuse <= 0) {
    explode(world, b.owner, b.x, b.y, b.z, b.radius, b.damage);
    return false;
  }
  return true;
}

function stepPod(world, p) {
  p.life -= DT; p.age += DT;
  if (p.type === 'mine' && p.age > MINE_ARM) {
    const t = world.robots[1 - p.owner];
    if (canBeHit(t) && Math.hypot(t.x - p.x, t.z - p.z) <= p.radius && Math.abs(t.y - p.y) < HEIGHT) {
      explode(world, p.owner, p.x, p.y, p.z, p.radius, p.damage);
      return false;
    }
  }
  return p.life > 0;
}

// ---------- main step ----------

export function step(world, inputs) {
  world.tick++;
  world.events = world.events.filter(e => world.tick - e.tick < EVENT_KEEP);
  if (world.freeze > 0) {
    world.freeze--;
    world.robots.forEach((r, i) => {
      const { buttons } = inputs[i] ?? NEUTRAL;
      r.taps |= buttons & ~r.prevButtons;
      r.prevButtons = buttons;
    });
    return world;
  }
  if (world.phase === PHASE.COUNTDOWN) {
    world.timer -= DT;
    if (world.timer <= 1e-9) { world.timer = 0; world.phase = PHASE.FIGHT; emit(world, EVENT.GO, 0, 0, 0); }
  }
  const [a, b] = world.robots;
  // Both locks and both moves happen before any damage, so neither side goes first in a trade.
  stepRobot(world, a, b, inputs[0] ?? NEUTRAL);
  stepRobot(world, b, a, inputs[1] ?? NEUTRAL);
  separate(world.arena, a, b);
  if (world.phase !== PHASE.FIGHT) return world;
  world.bullets = world.bullets.filter(s => stepBullet(world, s));
  world.bombs = world.bombs.filter(s => stepBomb(world, s));
  world.pods = world.pods.filter(s => stepPod(world, s));
  if (a.hp <= 0 || b.hp <= 0) {
    world.phase = PHASE.OVER;
    world.winner = a.hp > 0 ? 0 : b.hp > 0 ? 1 : 2; // 2 is a draw
    world.bullets = []; world.bombs = []; world.pods = [];
  }
  return world;
}

// ---------- snapshots: what the renderer draws and the network carries ----------

export const FLAG = { GROUNDED: 1, CLOAK: 2, INVULN: 4, DASH: 8, DOWN: 16, WINDUP: 32, LUNGE: 64, DEAD: 128,
  RECOVER: 256, MARKED: 512, DANGER: 1024 };
const ready = (cd, full) => (full > 0 ? clamp(1 - cd / full, 0, 1) : 1);

/** How far through its current charge stage a robo is, 0 to 1. */
function chargeProgress(r) {
  const c = TUNE.charge;
  const full = [0, c.windup, c.lunge, c.recover][r.chargeStage];
  return full ? clamp(1 - r.chargeT / full, 0, 1) : 0;
}
const markedBy = (world, r) => world.pods.some(p => p.type === 'beacon' && p.owner !== r.i && Math.hypot(r.x - p.x, r.z - p.z) <= p.radius);
const underBomb = (world, r) => world.bombs.some(b => b.owner !== r.i &&
  Math.hypot(r.x - (b.landed ? b.x : b.tx), r.y - (b.landed ? b.y : b.ty), r.z - (b.landed ? b.z : b.tz)) - RADIUS <= b.radius);
/** 0 when thrown, 1 at the moment it goes off. Drives the filling circle on the floor. */
const bombFill = (b, fuse) => clamp(1 - ((b.landed ? 0 : b.time - b.t) + Math.max(0, b.fuse)) / (b.time + fuse), 0, 1);

export function snapshot(world) {
  return {
    tick: world.tick, phase: world.phase, winner: world.winner, timer: world.timer,
    robots: world.robots.map(r => ({
      x: r.x, y: r.y, z: r.z, yaw: r.yaw, hp: r.hp, maxHp: r.maxHp, knock: r.knock,
      speed: Math.hypot(r.vx, r.vz),
      flags: (r.grounded ? FLAG.GROUNDED : 0) | (r.cloakT > 0 ? FLAG.CLOAK : 0) | (r.invulnT > 0 ? FLAG.INVULN : 0) |
        (r.dashT > 0 ? FLAG.DASH : 0) | (r.downT > 0 ? FLAG.DOWN : 0) | (r.chargeStage === 1 ? FLAG.WINDUP : 0) |
        (r.chargeStage === 2 ? FLAG.LUNGE : 0) | (r.hp <= 0 ? FLAG.DEAD : 0) |
        (r.chargeStage === 3 ? FLAG.RECOVER : 0) | (markedBy(world, r) ? FLAG.MARKED : 0) | (underBomb(world, r) ? FLAG.DANGER : 0),
      act: chargeProgress(r),
      ready: {
        bomb: ready(r.bombCd, r.parts.bomb.behavior.cooldown), pod: ready(r.podCd, r.parts.pod.behavior.cooldown),
        charge: ready(r.chargeCd, TUNE.charge.cooldown),
      },
      lock: { ...r.lock },
    })),
    bullets: world.bullets.map(b => ({ id: b.id, owner: b.owner, x: b.x, y: b.y, z: b.z })),
    bombs: world.bombs.map(b => ({ id: b.id, owner: b.owner, x: b.x, y: b.y, z: b.z, landed: b.landed,
      tx: b.landed ? b.x : b.tx, ty: b.landed ? b.y : b.ty, tz: b.landed ? b.z : b.tz,
      fill: bombFill(b, world.robots[b.owner].parts.bomb.behavior.fuse) })),
    pods: world.pods.map(p => ({ id: p.id, owner: p.owner, type: p.type, x: p.x, y: p.y, z: p.z,
      life: clamp(p.life / world.robots[p.owner].parts.pod.behavior.duration, 0, 1), armed: p.type !== 'mine' || p.age > MINE_ARM })),
    events: world.events.map(e => ({ id: e.id, type: e.type, who: e.who, value: e.value, x: e.x, y: e.y, z: e.z })),
  };
}

const mix = (a, b, t) => a + (b - a) * t;
function mixPos(a, b, t) {
  if (Math.hypot(b.x - a.x, b.z - a.z) > 4) return { x: b.x, y: b.y, z: b.z };
  return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), z: mix(a.z, b.z, t) };
}
export function mixAngle(a, b, t) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
}

/** Blends two snapshots for smooth drawing. State such as HP and flags comes from the newer one. */
export function blend(a, b, t) {
  if (!a || a === b || t >= 1) return b;
  const list = key => {
    const old = new Map(a[key].map(o => [o.id, o]));
    return b[key].map(o => (old.has(o.id) ? { ...o, ...mixPos(old.get(o.id), o, t) } : o));
  };
  return {
    ...b,
    robots: b.robots.map((r, i) => ({ ...r, ...mixPos(a.robots[i], r, t), yaw: mixAngle(a.robots[i].yaw, r.yaw, t) })),
    bullets: list('bullets'), bombs: list('bombs'),
  };
}
