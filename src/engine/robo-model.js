// Builds a robo out of simple shapes. Silhouette follows part behavior, so new
// parts from content get a fitting look without the renderer knowing their ids.
import * as THREE from './vendor/three.module.js';

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.15, ...extra });

/** Box with cut edges: the shape everything here is made from. */
function plate(w, h, d, cut = 0.06) {
  const c = Math.min(cut, w / 3, h / 3, d / 3);
  const s = new THREE.Shape();
  const x = w / 2 - c, y = h / 2 - c;
  s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d - c * 2, bevelEnabled: true, bevelSize: c, bevelThickness: c, bevelSegments: 1 });
  g.translate(0, 0, -(d - c * 2) / 2);
  return g;
}

function add(parent, geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  parent.add(m);
  return m;
}
function joint(parent, x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export function bodyStyle(body) {
  if (body.behavior.cloakTime > 0) return 'fox';
  return body.behavior.airDashes === 0 ? 'heavy' : 'racer';
}

/** Faces +Z. Origin is between the feet. Roughly 1.8 units tall. */
export function buildRobo(parts, colors) {
  const root = new THREE.Group();
  const rig = joint(root, 0, 0, 0); // tilts and falls; root carries position and heading
  const main = mat(colors.primary), trim = mat(colors.accent), dark = mat('#2b2f3a', { roughness: 0.6 });
  const partMat = Object.fromEntries(Object.entries(parts).map(([slot, p]) => [slot, mat(p.color)]));
  const glow = mat('#ffffff', { emissive: parts.body.color, emissiveIntensity: 1.6 });
  const style = bodyStyle(parts.body);
  const heavy = style === 'heavy';
  const wide = heavy ? 1.3 : 1;

  // Legs
  const legs = parts.legs.behavior;
  const legL = joint(rig, -0.2 * wide, 0.72, 0), legR = joint(rig, 0.2 * wide, 0.72, 0);
  for (const leg of [legL, legR]) {
    add(leg, plate(0.17 * wide, 0.34, 0.2), dark, 0, -0.14, 0);
    if (legs.extraJumps > 0) {
      for (let i = 0; i < 3; i++) add(leg, new THREE.TorusGeometry(0.1, 0.03, 6, 12), partMat.legs, 0, -0.34 - i * 0.08, 0, Math.PI / 2);
      add(leg, plate(0.26, 0.1, 0.42), partMat.legs, 0, -0.66, 0.05);
    } else if (legs.brakeTime >= 0.3) {
      add(leg, plate(0.22, 0.32, 0.26), partMat.legs, 0, -0.42, 0);
      for (const z of [-0.14, 0.18]) add(leg, new THREE.CylinderGeometry(0.11, 0.11, 0.14, 14), dark, 0, -0.61, z, 0, 0, Math.PI / 2);
    } else {
      add(leg, plate(0.17, 0.36, 0.2), partMat.legs, 0, -0.44, -0.02, 0.12);
      add(leg, plate(0.18, 0.09, 0.4), partMat.legs, 0, -0.67, 0.08);
    }
  }

  // Torso
  const torso = joint(rig, 0, 0.74, 0);
  add(torso, plate(0.42 * wide, 0.18, 0.32), dark, 0, 0.04, 0);
  if (style === 'racer') {
    add(torso, plate(0.6, 0.42, 0.44), main, 0, 0.32, 0);
    add(torso, plate(0.3, 0.2, 0.34), main, 0, 0.26, 0.3, 0.2);          // nose
    add(torso, plate(0.78, 0.05, 0.16, 0.02), trim, 0, 0.16, 0.42);       // front wing
    add(torso, plate(0.1, 0.44, 0.46, 0.02), trim, 0, 0.33, 0.005);       // stripe
    for (const x of [-0.24, 0.24]) add(torso, plate(0.05, 0.3, 0.1, 0.01), dark, x, 0.6, -0.34);
    add(torso, plate(0.86, 0.05, 0.22, 0.02), main, 0, 0.76, -0.36, -0.15); // rear wing
  } else if (style === 'fox') {
    add(torso, plate(0.5, 0.42, 0.34), main, 0, 0.32, 0);
    add(torso, plate(0.26, 0.28, 0.1, 0.03), trim, 0, 0.32, 0.16);
    add(torso, plate(0.58, 0.1, 0.4, 0.03), dark, 0, 0.53, 0);
  } else {
    add(torso, plate(0.86, 0.52, 0.56, 0.1), main, 0, 0.36, 0);
    add(torso, plate(0.5, 0.2, 0.1, 0.03), trim, 0, 0.36, 0.28);
    add(torso, plate(0.92, 0.08, 0.6, 0.03), dark, 0, 0.16, 0);
  }
  add(torso, new THREE.CylinderGeometry(0.07, 0.07, 0.06, 12), glow, 0, 0.38, heavy ? 0.33 : style === 'fox' ? 0.21 : 0.25, Math.PI / 2);

  // Tail: three links that sway
  const tail = [];
  if (style === 'fox') {
    let at = joint(torso, 0, 0.12, -0.18);
    for (let i = 0; i < 3; i++) {
      add(at, plate(0.17 + (i === 1 ? 0.06 : 0), 0.17 + (i === 1 ? 0.06 : 0), 0.32), i === 2 ? trim : main, 0, 0, -0.15);
      at.rotation.x = 0.42;
      tail.push(at);
      at = joint(at, 0, 0, -0.27);
    }
  }

  // Head
  const head = joint(torso, 0, heavy ? 0.7 : 0.64, 0.02);
  add(head, plate(heavy ? 0.44 : 0.36, 0.28, 0.34), style === 'racer' ? main : dark, 0, 0.13, 0);
  add(head, plate(0.28, 0.08, 0.04, 0.015), glow, 0, 0.14, 0.17);
  if (style === 'fox') {
    for (const s of [-1, 1]) {
      const ear = new THREE.ConeGeometry(0.1, 0.34, 4);
      add(head, ear, main, s * 0.14, 0.4, -0.02, 0, Math.PI / 4, -s * 0.18);
    }
    add(head, new THREE.ConeGeometry(0.09, 0.2, 4), trim, 0, 0.06, 0.24, Math.PI / 2, Math.PI / 4);
  } else if (heavy) add(head, plate(0.52, 0.08, 0.42, 0.03), main, 0, 0.29, 0);
  else add(head, plate(0.06, 0.12, 0.34, 0.02), trim, 0, 0.31, -0.03);

  // Arms: gun on the right, bomb rack on the left
  const shoulder = heavy ? 0.6 : 0.44;
  const armR = joint(torso, -shoulder, 0.44, 0), armL = joint(torso, shoulder, 0.44, 0);
  for (const arm of [armL, armR]) {
    add(arm, plate(heavy ? 0.36 : 0.24, heavy ? 0.32 : 0.22, heavy ? 0.4 : 0.3), main, 0, 0.02, 0);
    add(arm, plate(0.13, 0.32, 0.14), dark, 0, -0.2, 0);
  }
  const gun = parts.gun.behavior;
  const hand = joint(armR, 0, -0.36, 0.05);
  add(hand, plate(0.2, 0.2, 0.34), partMat.gun, 0, 0, 0.08);
  if (gun.pellets >= 4) for (let i = -2; i <= 2; i++) add(hand, plate(0.05, 0.12, 0.3, 0.015), dark, i * 0.07, 0, 0.36, 0, i * 0.16);
  else if (gun.tracking >= 30) for (const y of [-0.08, 0.08]) add(hand, new THREE.CylinderGeometry(0.075, 0.075, 0.34, 10), dark, 0, y, 0.36, Math.PI / 2);
  else add(hand, new THREE.CylinderGeometry(0.03, 0.045, 0.72, 8), dark, 0, 0.02, 0.55, Math.PI / 2);
  const bombSize = 0.09 + Math.min(4, parts.bomb.behavior.radius) * 0.025;
  add(armL, new THREE.IcosahedronGeometry(bombSize, 1), partMat.bomb, 0, -0.42, 0.06);

  // Pod rides on the back
  const back = joint(torso, 0, 0.36, style === 'racer' ? -0.34 : -0.3);
  add(back, podGeometry(parts.pod.behavior.type, 0.8), partMat.pod);

  root.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
  const materials = new Set();
  root.traverse(o => o.isMesh && materials.add(o.material));
  return { root, rig, torso, head, legL, legR, armL, armR, tail, materials: [...materials], glow, stride: 0, opacity: 1 };
}

export function podGeometry(type, scale = 1) {
  const g = type === 'mine' ? new THREE.CylinderGeometry(0.22, 0.3, 0.14, 8)
    : type === 'decoy' ? new THREE.OctahedronGeometry(0.22)
      : new THREE.CylinderGeometry(0.06, 0.2, 0.34, 6);
  return g.scale(scale, scale, scale);
}

export function setOpacity(robo, opacity) {
  if (Math.abs(robo.opacity - opacity) < 0.01) return;
  robo.opacity = opacity;
  for (const m of robo.materials) {
    m.opacity = opacity;
    const see = opacity < 0.99;
    if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true; }
    m.depthWrite = !see;
  }
  robo.root.traverse(o => { if (o.isMesh) o.castShadow = opacity > 0.5; });
}

/** pose: { speed, grounded, down, windup, lunge, dash, firing } */
export function animateRobo(robo, pose, time, dt) {
  const ease = 1 - Math.exp(-dt * 14);
  const to = (obj, key, v) => { obj[key] += (v - obj[key]) * ease; };
  const moving = pose.grounded && !pose.down ? Math.min(1, pose.speed / 6) : 0;
  robo.stride += dt * (4 + pose.speed * 1.4);
  const swing = Math.sin(robo.stride) * 0.75 * moving;
  to(robo.legL.rotation, 'x', pose.grounded ? swing : 0.5);
  to(robo.legR.rotation, 'x', pose.grounded ? -swing : -0.25);
  to(robo.armL.rotation, 'x', pose.windup ? 0.9 : pose.lunge ? -1.5 : -swing * 0.6);
  to(robo.armR.rotation, 'x', pose.windup ? 0.9 : pose.lunge ? -1.5 : pose.firing ? -0.25 : swing * 0.4);
  to(robo.rig.rotation, 'x', pose.down ? -Math.PI / 2 : pose.dash || pose.lunge ? 0.55 : pose.windup ? -0.22 : moving * 0.14);
  to(robo.rig.position, 'y', pose.down ? 0.25 : Math.abs(Math.cos(robo.stride)) * 0.05 * moving);
  robo.torso.position.y = 0.74 + Math.sin(time * 2.4) * 0.012;
  robo.tail.forEach((t, i) => { t.rotation.y = Math.sin(time * 3 - i * 0.7) * (0.16 + moving * 0.2); });
}

export function disposeRobo(robo) {
  robo.root.removeFromParent();
  robo.root.traverse(o => o.geometry?.dispose());
  robo.materials.forEach(m => m.dispose());
}
