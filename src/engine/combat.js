// Pure combat math. No DOM, no Three.js, no randomness.
// Units follow docs/CONTENT.md: arena units, seconds, degrees, armor in percent.

export const SLOTS = ['body', 'gun', 'bomb', 'pod', 'legs'];
export const STATS = ['hp', 'speed', 'armor', 'dash', 'jump'];

export const TUNE = {
  gravity: 26,
  knockMax: 100,          // meter value that floors a robo
  knockDecayDelay: 1,     // seconds without a hit before the meter drains
  knockDecay: 22,         // meter drained per second
  downTime: 1.5,          // seconds on the floor
  rebootInvuln: 1.4,      // seconds of protection after getting up
  gunKnock: 0.35,         // meter per point of raw damage, by source
  blastKnock: 0.6,
  chargeKnock: 65,        // flat meter from a landed charge
  armorCap: 60,
  blastEdge: 0.6,         // damage share at the rim of a blast
  // Hit-stop: both robos hold still for this many ticks so a big hit reads as one.
  freeze: { blast: 3, floored: 5, charge: 6, ko: 10 },
  charge: { windup: 0.34, lunge: 0.24, recover: 0.4, cooldown: 2.6, reach: 1.5, distance: 5.5 },
};

const LIMITS = { hp: [100, 5000], speed: [2, 20], armor: [0, 60], dash: [0, 14], jump: [0.5, 12] };
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Adds the five parts together. Body is the base; the rest are signed modifiers. */
export function sumStats(parts) {
  const total = {};
  for (const key of STATS) {
    const sum = parts.reduce((acc, p) => acc + (Number(p?.stats?.[key]) || 0), 0);
    total[key] = clamp(Math.round(sum * 100) / 100, ...LIMITS[key]);
  }
  return total;
}

/** Damage after armor. Any landed hit costs at least 1 HP. */
export function armorDamage(raw, armor) {
  if (!(raw > 0)) return 0;
  return Math.max(1, Math.round(raw * (1 - clamp(armor, 0, TUNE.armorCap) / 100)));
}

/** Raw blast damage at a distance: full in the middle, blastEdge at the rim, zero outside. */
export function blastDamage(raw, distance, radius) {
  if (!(radius > 0) || distance > radius) return 0;
  return raw * (1 - (1 - TUNE.blastEdge) * (Math.max(0, distance) / radius));
}

/** Pellet angle offsets in radians, spread evenly over the full arc. */
export function pelletAngles(pellets, spreadDeg) {
  const n = Math.max(1, Math.floor(pellets));
  if (n === 1) return [0];
  const full = (spreadDeg * Math.PI) / 180;
  return Array.from({ length: n }, (_, i) => -full / 2 + (full * i) / (n - 1));
}

/** Launch speed needed to reach an apex height. */
export const jumpVelocity = apex => Math.sqrt(2 * TUNE.gravity * Math.max(0, apex));

/** Flight time of a lob whose peak sits `arc` above the launch-to-target line. */
export const lobTime = arc => Math.sqrt((8 * Math.max(0.1, arc)) / TUNE.gravity);

/** Turns unit vector `dir` toward unit vector `want` by at most maxRad. Returns a new vector. */
export function turnToward(dir, want, maxRad) {
  const dot = clamp(dir.x * want.x + dir.y * want.y + dir.z * want.z, -1, 1);
  const angle = Math.acos(dot);
  if (angle < 1e-5 || maxRad <= 0) return { ...dir };
  if (angle <= maxRad) return { ...want };
  // Directly behind: no unique plane to turn in, so leave the shot alone.
  const sin = Math.sin(angle);
  if (sin < 1e-4) return { ...dir };
  const a = Math.sin(angle - maxRad) / sin;
  const b = Math.sin(maxRad) / sin;
  return { x: dir.x * a + want.x * b, y: dir.y * a + want.y * b, z: dir.z * a + want.z * b };
}

export const canBeHit = r => r.hp > 0 && r.downT <= 0 && r.invulnT <= 0;

/**
 * Applies one hit to a robo's vitals in place.
 * Returns { damage, floored, ko }. Downed and rebooting robos take nothing.
 */
export function applyHit(r, rawDamage, knock) {
  if (!canBeHit(r)) return { damage: 0, floored: false, ko: false };
  const damage = Math.min(r.hp, armorDamage(rawDamage, r.stats.armor));
  r.hp -= damage;
  r.knock = Math.min(TUNE.knockMax, r.knock + Math.max(0, knock));
  r.sinceHit = 0;
  const ko = r.hp <= 0;
  const floored = !ko && r.knock >= TUNE.knockMax;
  if (floored) r.downT = TUNE.downTime;
  return { damage, floored, ko };
}

/** Advances knockdown, reboot and meter drain. Returns true on the tick the robo gets up. */
export function tickVitals(r, dt) {
  r.sinceHit += dt;
  if (r.downT > 0) {
    r.downT -= dt;
    if (r.downT > 0) return false;
    r.downT = 0;
    r.knock = 0;
    r.invulnT = TUNE.rebootInvuln;
    return true;
  }
  r.invulnT = Math.max(0, r.invulnT - dt);
  if (r.sinceHit > TUNE.knockDecayDelay) r.knock = Math.max(0, r.knock - TUNE.knockDecay * dt);
  return false;
}
