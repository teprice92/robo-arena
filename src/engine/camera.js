// Camera math without Three.js, so framing can be tested in Node.

/**
 * Finds the closest camera that keeps every point on screen.
 * The camera looks down by `pitch`, always along -Z. Points are { x, y, z }.
 * margins are shares of the half screen: { side, top, bottom }, 1 = the very edge.
 * Returns { x, up, dist }: how far to slide right and up in the view plane, and how far to back off.
 */
export function frameAll(points, { pitch, tan, aspect, margins, min = 0, max = Infinity }) {
  const s = Math.sin(pitch), c = Math.cos(pitch);
  const seen = points.map(p => ({ a: p.x, b: p.y * c - p.z * s, depth: -p.y * s - p.z * c }));
  const kx = tan * aspect * margins.side, kt = tan * margins.top, kb = tan * margins.bottom;
  const x = balance(seen, 'a', kx, kx);
  const up = balance(seen, 'b', kt, kb);
  const dist = Math.max(min, x.need, up.need);
  return { x: x.at, up: up.at, dist: Math.min(max, dist) };
}

/** Slides along one screen axis until both edges need the same distance. */
function balance(seen, axis, plus, minus) {
  const high = at => Math.max(...seen.map(p => (p[axis] - at) / plus - p.depth));
  const low = at => Math.max(...seen.map(p => (at - p[axis]) / minus - p.depth));
  let lo = Math.min(...seen.map(p => p[axis])) - 60, hi = Math.max(...seen.map(p => p[axis])) + 60;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (high(mid) > low(mid)) lo = mid; else hi = mid;
  }
  const at = (lo + hi) / 2;
  return { at, need: Math.max(high(at), low(at)) };
}

/** World position and look-at target for a framing. */
export function placeCamera({ x, up, dist }, pitch) {
  const s = Math.sin(pitch), c = Math.cos(pitch);
  const look = { x, y: up * c, z: -up * s };
  return { look, eye: { x, y: look.y + s * dist, z: look.z + c * dist } };
}

/** Critically damped spring: no overshoot, no sudden starts, same result at any frame rate. */
export class Smooth {
  constructor(value = 0) { this.snap(value); }
  snap(value) { this.value = value; this.speed = 0; }
  to(target, time, dt) {
    if (dt <= 0) return this.value;
    const w = 2 / Math.max(1e-4, time);
    const gap = this.value - target;
    const k = Math.exp(-w * dt);
    const t = (this.speed + w * gap) * dt;
    this.speed = (this.speed - w * t) * k;
    this.value = target + (gap + t) * k;
    return this.value;
  }
}
