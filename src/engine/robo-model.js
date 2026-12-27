// Builds and poses a robo. Every silhouette follows part behavior (style.js),
// so parts added in content get a fitting look without the renderer knowing them.
import * as THREE from './vendor/three.module.js';
import { add, bake, ball, emblemTexture, glowTexture, joint, plate, ringOf, taper, tint, tube } from './geo.js';
import { bodyStyle, bombStyle, gunStyle, legStyle, podStyle } from './style.js';

const { PI } = Math;
const paintMat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.34, metalness: 0.22, ...extra });
const lamp = (color, power = 1.6) => {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: color, emissiveIntensity: power, roughness: 0.4 });
  m.userData.power = power;
  return m;
};

/** Faces +Z. Origin is between the feet. Roughly 1.8 units tall. */
export function buildRobo(parts, colors, emblem = '') {
  const root = new THREE.Group();
  const rig = joint(root); // tilts and falls; root carries position and heading
  const coat = paintMat('#ffffff', { vertexColors: true });
  const M = {
    main: tint(coat, colors.primary),
    trim: tint(coat, colors.accent),
    dark: tint(coat, '#262a35'),
    steel: paintMat('#aeb7c6', { roughness: 0.28, metalness: 0.85 }),
    eye: lamp(parts.body.color, 2.2),
    gun: tint(coat, parts.gun.color), bomb: tint(coat, parts.bomb.color), pod: tint(coat, parts.pod.color), legs: tint(coat, parts.legs.color),
    gunLamp: lamp(parts.gun.color, 1.4), podLamp: lamp(parts.pod.color, 1.4), legLamp: lamp(parts.legs.color, 1.2),
  };
  const style = bodyStyle(parts.body);
  const big = style === 'heavy';

  // Legs
  const hip = { heavy: 0.29, mask: 0.21, racer: 0.23, wing: 0.19, fox: 0.17 }[style];
  const legL = joint(rig, hip, 0.74, 0), legR = joint(rig, -hip, 0.74, 0);
  for (const [leg, side] of [[legL, 1], [legR, -1]]) LEGS[legStyle(parts.legs)](leg, side, M, big ? 1.35 : 1);

  // Torso and head
  const torso = joint(rig, 0, 0.74, 0);
  const made = BODIES[style](torso, M);
  const { head, tail = [], cloth = [], shoulder, shoulderY = 0.46, back } = made;

  // Arms. The right forearm is the gun; the left one carries the bomb.
  const armR = joint(torso, -shoulder, shoulderY, 0), armL = joint(torso, shoulder, shoulderY, 0);
  const badge = emblem && new THREE.MeshStandardMaterial({ map: emblemTexture(emblem, colors), roughness: 0.5 });
  for (const [arm, side] of [[armL, 1], [armR, -1]]) {
    PAULDRONS[style](arm, side, M);
    add(arm, tube(0.055, 0.065, 0.3, 8), M.steel, side * 0.03, -0.16, 0);
    add(arm, ball(0.085, 10), M.dark, side * 0.03, -0.3, 0);
    if (badge) {
      const at = made.badge ?? [0.11, 0.16, 0];
      add(arm, new THREE.CircleGeometry(made.badgeSize ?? 0.12, 24), badge, side * at[0], at[1], at[2], -PI / 2 + 0.5, side * 0.5, 0).castShadow = false;
    }
  }
  const hand = joint(armR, -0.03, -0.33, 0.06);
  const muzzle = joint(hand, 0, 0, 0);
  GUNS[gunStyle(parts.gun)](hand, muzzle, M);
  const rack = joint(armL, 0.03, -0.34, 0.06);
  add(rack, plate(0.19, 0.17, 0.32), M.dark, 0, 0, 0.06);
  add(rack, plate(0.23, 0.05, 0.24, 0.02), M.bomb, 0, 0.1, 0.05);
  const load = joint(rack, 0, -0.01, 0.31);
  bombModel(parts.bomb, load, M.bomb, M.dark, M.steel);
  load.scale.setScalar(0.62);

  // Pod rides on the back
  const pack = joint(torso, ...back);
  add(pack, plate(0.3, 0.3, 0.1), M.dark, 0, 0, 0.04);
  const pod = joint(pack, 0, 0.02, -0.12);
  podModel(podStyle(parts.pod), pod, M.pod, M.podLamp, M.dark);
  pod.rotation.x = -0.35;
  pod.scale.setScalar(0.7);

  bake(root);

  // Team ring on the floor: says whose robo this is from any angle.
  const disc = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.84, 40).rotateX(-PI / 2),
    new THREE.MeshBasicMaterial({ color: colors.primary, transparent: true, opacity: 0.85, depthWrite: false }));
  disc.position.y = 0.045;
  disc.material.userData.base = 0.85;
  root.add(disc);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: parts.body.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.material.userData.base = 0;
  halo.position.set(0, 0.95, 0);
  halo.scale.setScalar(0.01);
  root.add(halo);

  const materials = new Set();
  root.traverse(o => { if (o.isMesh) materials.add(o.material); });
  const all = [...materials];
  return {
    root, rig, torso, head, legL, legR, armL, armR, tail, cloth, muzzle, load, pod, disc, halo, style,
    materials: all, lamps: all.filter(m => m.userData.power), solids: all.filter(m => m.isMeshStandardMaterial && !m.userData.power),
    stride: 0, opacity: 1, flash: 0, kick: 0, power: 1, lean: 0, pitch: 0,
  };
}

// ---------- bodies: each returns joints and mounting points ----------

const BODIES = {
  /** Open-wheel racer: long nose, front and rear wings, side pods, halo. */
  racer(t, M) {
    add(t, plate(0.38, 0.16, 0.3), M.dark, 0, 0.03, 0);
    add(t, taper(0.56, 0.44, 0.56, 0.72, 0.8), M.main, 0, 0.32, -0.02);
    add(t, taper(0.32, 0.26, 0.56, 0.42, 0.45, { dy: -0.09 }), M.main, 0, 0.32, 0.46);
    add(t, taper(0.1, 0.03, 0.72, 0.7, 1, { cut: 0.01, dy: -0.09 }), M.trim, 0, 0.485, 0.36, 0.14);
    add(t, plate(1.02, 0.035, 0.2, 0.012), M.trim, 0, 0.12, 0.7);
    add(t, plate(0.8, 0.03, 0.12, 0.01), M.main, 0, 0.18, 0.62, -0.25);
    for (const s of [-1, 1]) {
      add(t, plate(0.035, 0.16, 0.3, 0.012), M.main, s * 0.52, 0.15, 0.68);
      add(t, taper(0.22, 0.3, 0.52, 0.8, 0.9), M.main, s * 0.34, 0.24, -0.06);
      add(t, plate(0.16, 0.18, 0.05, 0.015), M.dark, s * 0.34, 0.26, 0.2);
      add(t, plate(0.24, 0.03, 0.4, 0.01), M.trim, s * 0.35, 0.09, -0.04);
      add(t, plate(0.035, 0.34, 0.07, 0.01), M.dark, s * 0.2, 0.66, -0.44, 0.15);
      add(t, plate(0.035, 0.26, 0.34, 0.012), M.trim, s * 0.54, 0.86, -0.5);
    }
    add(t, taper(0.2, 0.26, 0.46, 0.5, 0.3), M.main, 0, 0.6, -0.26, 0, PI);
    add(t, plate(1.06, 0.045, 0.22, 0.015), M.main, 0, 0.84, -0.5, -0.12);
    add(t, plate(1.06, 0.035, 0.12, 0.012), M.trim, 0, 0.93, -0.6, -0.5);
    add(t, tube(0.07, 0.09, 0.14, 12), M.steel, 0, 0.16, -0.36, PI / 2);
    add(t, tube(0.05, 0.05, 0.02, 12), M.eye, 0, 0.16, -0.44, PI / 2);
    const head = joint(t, 0, 0.62, 0.06);
    add(head, ball(0.2, 18).scale(0.92, 1, 1.1), M.main, 0, 0.13, 0);
    // Visor wraps the helmet: a dark band with a lit slot
    const band = (r, half, top, tall) => new THREE.SphereGeometry(r, 20, 5, PI / 2 - half, half * 2, top, tall).scale(0.92, 1, 1.1);
    add(head, band(0.208, 1.25, 1.12, 0.62), M.dark, 0, 0.13, 0);
    add(head, band(0.213, 0.95, 1.3, 0.2), M.eye, 0, 0.13, 0);
    add(head, plate(0.05, 0.06, 0.34, 0.015), M.trim, 0, 0.33, -0.03);
    add(head, taper(0.3, 0.1, 0.14, 0.7, 0.7), M.trim, 0, 0.0, 0.17);
    add(head, ringOf(0.24, 0.022, 18, PI), M.dark, 0, 0.06, 0.02, -PI / 2 + 0.12, 0, 0);
    return { head, shoulder: 0.5, back: [0, 0.4, -0.36], badge: [0.05, 0.14, 0] };
  },

  /** Swept-wing sprinter: needle hull, tall blades, twin fins. */
  wing(t, M) {
    add(t, plate(0.3, 0.16, 0.26), M.dark, 0, 0.03, 0);
    add(t, taper(0.44, 0.4, 0.5, 0.55, 0.7), M.main, 0, 0.32, -0.04);
    add(t, taper(0.26, 0.24, 0.66, 0.12, 0.2, { cut: 0.02 }), M.main, 0, 0.32, 0.48);
    add(t, plate(0.06, 0.03, 0.5, 0.01), M.trim, 0, 0.45, 0.36, 0.17);
    for (const s of [-1, 1]) {
      add(t, taper(0.5, 0.035, 0.44, 0.35, 1, { cut: 0.012 }), M.main, s * 0.44, 0.6, -0.3, -0.35, s * 0.6, s * 0.45);
      add(t, taper(0.4, 0.035, 0.2, 0.3, 1, { cut: 0.012 }), M.trim, s * 0.66, 0.84, -0.52, -0.35, s * 0.6, s * 0.8);
      add(t, taper(0.03, 0.5, 0.34, 1, 0.5, { cut: 0.01 }), M.trim, s * 0.13, 0.74, -0.42, 0.5, PI);
      add(t, tube(0.055, 0.075, 0.18, 10), M.steel, s * 0.12, 0.2, -0.32, PI / 2);
      add(t, tube(0.04, 0.04, 0.02, 10), M.eye, s * 0.12, 0.2, -0.42, PI / 2);
    }
    const head = joint(t, 0, 0.56, 0.08);
    add(head, taper(0.26, 0.24, 0.42, 0.3, 0.35, { dy: -0.05 }), M.main, 0, 0.12, 0.06);
    add(head, taper(0.2, 0.08, 0.3, 0.3, 0.5, { cut: 0.02 }), M.eye, 0, 0.19, 0.08, 0.32);
    add(head, plate(0.03, 0.2, 0.2, 0.01), M.trim, 0, 0.3, -0.12, -0.5);
    return { head, shoulder: 0.38, back: [0, 0.36, -0.3], badge: [0.08, 0.12, 0.02], badgeSize: 0.1 };
  },

  /** Slim fox: big ears, muzzle, scarf, two swaying tails. */
  fox(t, M) {
    add(t, plate(0.3, 0.14, 0.24), M.dark, 0, 0.03, 0);
    add(t, taper(0.28, 0.44, 0.28, 1.75, 1.15, { axis: 'y' }), M.main, 0, 0.32, 0);
    add(t, taper(0.12, 0.34, 0.08, 2.2, 1, { axis: 'y', cut: 0.02 }), M.trim, 0, 0.36, 0.15);
    add(t, ringOf(0.17, 0.065, 14), M.trim, 0, 0.58, 0, PI / 2);
    const cloth = [-1, 1].map(s => {
      const j = joint(t, s * 0.1, 0.56, -0.16);
      add(j, taper(0.13, 0.03, 0.62, 0.6, 1, { cut: 0.01 }), M.trim, 0, -0.04, -0.3, 0, 0, 0);
      j.rotation.set(0.35, s * 0.3, 0);
      return j;
    });
    const tail = [];
    for (const s of [-1, 1]) {
      let at = joint(t, s * 0.09, 0.06, -0.12);
      at.rotation.y = -s * 0.42;
      for (let i = 0; i < 4; i++) {
        const w = [0.13, 0.2, 0.22, 0.15][i];
        add(at, taper(w, w, 0.28, i === 3 ? 0.15 : 1.15, undefined, { cut: 0.05 }), i === 3 ? M.trim : M.main, 0, 0, -0.13, 0, PI);
        at.rotation.x = i ? 0.3 : 0.25;
        tail.push(at);
        at = joint(at, 0, 0, -0.24);
      }
    }
    const head = joint(t, 0, 0.64, 0.03);
    foxHead(head, M, M.main, M.trim, 1);
    return { head, tail, cloth, shoulder: 0.36, back: [0, 0.38, -0.2], badge: [0.07, 0.17, 0.02], badgeSize: 0.1 };
  },

  /** Masked wanderer: pale mask, high collar, long cloak panels, one great brush of a tail. */
  mask(t, M) {
    add(t, plate(0.38, 0.16, 0.32), M.dark, 0, 0.03, 0);
    add(t, taper(0.44, 0.46, 0.38, 1.25, 1.1, { axis: 'y' }), M.main, 0, 0.32, 0);
    add(t, plate(0.1, 0.4, 0.05, 0.02), M.trim, 0, 0.32, 0.22);
    add(t, ringOf(0.27, 0.07, 6), M.trim, 0, 0.6, -0.02, PI / 2 + 0.2, 0, PI / 6);
    const cloth = [-0.95, -0.35, 0.35, 0.95].map(a => {
      const j = joint(t, -Math.sin(a) * 0.3, 0.52, -Math.cos(a) * 0.24);
      add(j, taper(0.27, 0.86, 0.035, 0.75, 1, { axis: 'y', cut: 0.012 }).rotateZ(PI), M.main, 0, -0.42, 0);
      add(j, plate(0.3, 0.05, 0.05, 0.015), M.trim, 0, -0.83, 0);
      j.rotation.set(0.3, a, 0);
      return j;
    });
    const tail = [];
    let at = joint(t, 0, 0.02, -0.26);
    for (let i = 0; i < 4; i++) {
      const w = [0.18, 0.3, 0.34, 0.24][i];
      add(at, taper(w, w, 0.32, i === 3 ? 0.1 : 1.1, undefined, { cut: 0.07 }), i > 1 ? M.trim : M.main, 0, 0, -0.15, 0, PI);
      at.rotation.x = i ? 0.36 : 0.1;
      tail.push(at);
      at = joint(at, 0, 0, -0.27);
    }
    const head = joint(t, 0, 0.66, 0.04);
    add(head, taper(0.44, 0.42, 0.36, 0.7, 0.85), M.main, 0, 0.16, -0.06);
    foxHead(head, M, M.dark, M.trim, 0.8);
    add(head, taper(0.32, 0.34, 0.06, 0.8, 0.9, { cut: 0.03 }), M.trim, 0, 0.13, 0.18);
    for (const s of [-1, 1]) add(head, plate(0.1, 0.03, 0.03, 0.008), M.eye, s * 0.075, 0.16, 0.215, 0, 0, s * 0.35);
    return { head, tail, cloth, shoulder: 0.46, back: [0, 0.42, -0.34], badge: [0.09, 0.15, 0.02] };
  },

  /** Tug boat with fists: keel chest, drum shoulders, rubber fenders, twin funnels. */
  heavy(t, M) {
    add(t, plate(0.56, 0.18, 0.42), M.dark, 0, 0.02, 0);
    add(t, taper(0.78, 0.54, 0.58, 1.18, 1.08, { axis: 'y', cut: 0.08 }), M.main, 0, 0.36, -0.02);
    add(t, taper(0.64, 0.5, 0.24, 0.2, 0.75, { cut: 0.04 }), M.main, 0, 0.33, 0.34);
    add(t, plate(0.09, 0.52, 0.12, 0.03), M.trim, 0, 0.33, 0.44);
    add(t, plate(0.94, 0.09, 0.7, 0.04), M.dark, 0, 0.13, 0);
    add(t, plate(0.98, 0.06, 0.66, 0.025), M.trim, 0, 0.58, -0.02);
    for (const s of [-1, 1]) {
      add(t, ringOf(0.12, 0.05, 14), M.dark, s * 0.46, 0.26, 0.2, 0, PI / 2 - s * 0.5);
      add(t, tube(0.1, 0.12, 0.46, 14), M.main, s * 0.25, 0.82, -0.3, -0.16);
      add(t, tube(0.112, 0.112, 0.09, 14), M.trim, s * 0.25, 0.95, -0.32, -0.16);
      add(t, tube(0.07, 0.07, 0.03, 12), M.eye, s * 0.25, 1.05, -0.337, -0.16);
      for (const y of [0.24, 0.42]) add(t, ball(0.028, 6), M.steel, s * 0.27, y, 0.36);
    }
    const head = joint(t, 0, 0.66, 0.1);
    add(head, taper(0.44, 0.24, 0.42, 0.8, 0.9), M.main, 0, 0.1, 0);
    add(head, plate(0.4, 0.09, 0.05, 0.02), M.dark, 0, 0.11, 0.2);
    add(head, plate(0.34, 0.05, 0.04, 0.012), M.eye, 0, 0.11, 0.222);
    add(head, plate(0.54, 0.05, 0.5, 0.02), M.trim, 0, 0.23, 0.04);
    add(head, tube(0.05, 0.06, 0.09, 10), M.steel, 0, 0.29, 0.08);
    return { head, shoulder: 0.66, shoulderY: 0.44, back: [0, 0.42, -0.38], badge: [0.13, 0.23, 0.02], badgeSize: 0.16 };
  },
};

function foxHead(head, M, fur, tip, size) {
  add(head, taper(0.34, 0.28, 0.28, 0.75, 0.8), fur, 0, 0.13, 0);
  add(head, taper(0.17, 0.14, 0.2, 0.35, 0.4, { cut: 0.02, dy: -0.02 }), tip, 0, 0.08, 0.2);
  add(head, ball(0.028, 8), M.dark, 0, 0.075, 0.31);
  for (const s of [-1, 1]) {
    add(head, taper(0.17, 0.42 * size, 0.09, 0.08, 0.5, { axis: 'y', cut: 0.015 }), fur, s * 0.14, 0.25 + 0.21 * size, -0.03, -0.1, 0, -s * 0.24);
    add(head, taper(0.09, 0.28 * size, 0.03, 0.08, 0.5, { axis: 'y', cut: 0.008 }), tip, s * 0.137, 0.25 + 0.17 * size, 0.022, -0.1, 0, -s * 0.24);
    add(head, taper(0.05, 0.13, 0.16, 0.4, 0.4, { cut: 0.012 }), tip, s * 0.18, 0.06, 0, 0, PI + s * 0.3);
    if (size === 1) add(head, plate(0.1, 0.04, 0.03, 0.01), M.eye, s * 0.085, 0.165, 0.135, 0, s * 0.15, s * 0.3);
  }
}

const PAULDRONS = {
  racer(a, s, M) {
    add(a, taper(0.24, 0.2, 0.36, 0.7, 0.7), M.main, s * 0.05, 0.03, 0);
    add(a, tube(0.13, 0.13, 0.1, 18), M.dark, s * 0.15, 0, -0.02, 0, 0, PI / 2);
    add(a, tube(0.075, 0.075, 0.115, 12), M.trim, s * 0.15, 0, -0.02, 0, 0, PI / 2);
  },
  wing(a, s, M) {
    add(a, taper(0.2, 0.16, 0.34, 0.3, 0.5), M.main, s * 0.05, 0.04, 0.02);
    add(a, taper(0.03, 0.16, 0.44, 1, 0.3, { cut: 0.01 }), M.trim, s * 0.13, 0.06, -0.16, 0.3, PI);
  },
  fox(a, s, M) {
    add(a, taper(0.24, 0.2, 0.26, 0.45, 0.6, { axis: 'y' }), M.main, s * 0.05, 0.06, 0, 0, 0, -s * 0.3);
    add(a, taper(0.05, 0.3, 0.14, 0.2, 0.2, { axis: 'y', cut: 0.012 }), M.trim, s * 0.13, 0.13, -0.05, -0.35, 0, -s * 0.5);
  },
  mask(a, s, M) {
    add(a, taper(0.36, 0.16, 0.4, 0.5, 0.6, { axis: 'y' }), M.main, s * 0.04, 0.06, 0, 0, 0, -s * 0.22);
    add(a, plate(0.36, 0.05, 0.42, 0.02), M.trim, s * 0.055, -0.03, 0, 0, 0, -s * 0.22);
  },
  heavy(a, s, M) {
    add(a, tube(0.26, 0.26, 0.34, 18), M.main, s * 0.06, 0.03, 0, PI / 2);
    add(a, tube(0.275, 0.275, 0.07, 18), M.trim, s * 0.06, 0.03, 0.1, PI / 2);
    add(a, tube(0.12, 0.12, 0.38, 10), M.steel, s * 0.06, 0.03, 0, PI / 2);
    add(a, plate(0.2, 0.22, 0.24), M.dark, s * 0.03, -0.26, 0);
  },
};

// ---------- guns: barrel along +Z, muzzle joint at the tip ----------

const GUNS = {
  rail(h, muzzle, M) {
    add(h, plate(0.17, 0.2, 0.42), M.gun, 0, 0, 0.1);
    for (const s of [-1, 1]) add(h, plate(0.03, 0.08, 0.84, 0.01), M.steel, s * 0.05, 0.02, 0.62);
    add(h, plate(0.045, 0.03, 0.8, 0.008), M.gunLamp, 0, 0.02, 0.6);
    for (const z of [0.42, 0.66, 0.9]) add(h, plate(0.17, 0.13, 0.05, 0.015), M.dark, 0, 0.02, z);
    add(h, tube(0.035, 0.035, 0.24, 10), M.dark, 0, 0.16, 0.14, PI / 2);
    add(h, tube(0.028, 0.028, 0.01, 10), M.gunLamp, 0, 0.16, 0.265, PI / 2);
    muzzle.position.set(0, 0.02, 1.06);
  },
  rapid(h, muzzle, M) {
    add(h, plate(0.2, 0.2, 0.4), M.gun, 0, 0, 0.1);
    add(h, tube(0.15, 0.15, 0.12, 16), M.dark, 0, -0.1, 0.06, 0, 0, PI / 2);
    for (let i = 0; i < 6; i++) add(h, tube(0.022, 0.022, 0.5, 6), M.steel, Math.cos(i * PI / 3) * 0.065, Math.sin(i * PI / 3) * 0.065, 0.52, PI / 2);
    for (const z of [0.4, 0.7]) add(h, tube(0.1, 0.1, 0.04, 14), M.dark, 0, 0, z, PI / 2);
    add(h, ringOf(0.1, 0.014, 14), M.gunLamp, 0, 0, 0.73);
    muzzle.position.set(0, 0, 0.82);
  },
  fan(h, muzzle, M) {
    add(h, plate(0.24, 0.2, 0.3), M.gun, 0, 0, 0.06);
    add(h, taper(0.24, 0.15, 0.2, 2.2, 0.9), M.gun, 0, 0, 0.3);
    for (let i = -2; i <= 2; i++) {
      add(h, tube(0.045, 0.04, 0.3, 8), M.dark, i * 0.115, 0, 0.48, PI / 2, 0, -i * 0.16);
      add(h, tube(0.03, 0.03, 0.01, 8), M.gunLamp, i * 0.139, 0, 0.632, PI / 2, 0, -i * 0.16);
    }
    add(h, plate(0.4, 0.03, 0.16, 0.01), M.steel, 0, 0.09, 0.36);
    muzzle.position.set(0, 0, 0.68);
  },
  fork(h, muzzle, M) {
    add(h, plate(0.18, 0.2, 0.36), M.gun, 0, 0, 0.08);
    for (const a of [PI / 2, PI / 2 + 2.1, PI / 2 - 2.1]) {
      const x = Math.cos(a), y = Math.sin(a);
      add(h, taper(0.05, 0.05, 0.5, 0.3, 0.3, { cut: 0.012 }), M.steel, x * 0.1, y * 0.1, 0.48, -y * -0.14, x * -0.14);
      add(h, ball(0.035, 8), M.gunLamp, x * 0.065, y * 0.065, 0.74);
    }
    add(h, ball(0.075, 12), M.gunLamp, 0, 0, 0.36);
    muzzle.position.set(0, 0, 0.8);
  },
  seeker(h, muzzle, M) {
    add(h, plate(0.18, 0.28, 0.3), M.gun, 0, 0, 0.06);
    for (const y of [-0.105, 0.105]) {
      add(h, tube(0.1, 0.1, 0.44, 14), M.gun, 0, y, 0.34, PI / 2);
      add(h, tube(0.108, 0.108, 0.07, 14), M.dark, 0, y, 0.42, PI / 2);
      add(h, ball(0.075, 12), M.gunLamp, 0, y, 0.56);
    }
    add(h, tube(0.14, 0.04, 0.06, 16), M.steel, 0, 0.27, 0.06, 1);
    add(h, tube(0.012, 0.012, 0.14, 6), M.gunLamp, 0, 0.3, 0.12, 1);
    muzzle.position.set(0, 0, 0.66);
  },
};

// ---------- legs: origin at the hip, foot sole at y = -0.74 ----------

const thigh = (l, M, k) => { add(l, ball(0.1 * k, 10), M.steel); add(l, taper(0.17 * k, 0.32, 0.21 * k, 0.8, 0.8, { axis: 'y' }).rotateZ(PI), M.dark, 0, -0.17, 0); };
const LEGS = {
  skate(l, s, M, k) {
    thigh(l, M, k);
    add(l, taper(0.23 * k, 0.32, 0.28 * k, 0.75, 0.7, { axis: 'y' }), M.legs, 0, -0.45, 0);
    add(l, plate(0.13 * k, 0.1, 0.58, 0.03), M.dark, 0, -0.6, 0.04);
    for (const z of [-0.18, 0.04, 0.26]) {
      add(l, tube(0.1, 0.1, 0.09 * k, 16), M.dark, 0, -0.64, z, 0, 0, PI / 2);
      add(l, tube(0.055, 0.055, 0.1 * k, 12), M.steel, 0, -0.64, z, 0, 0, PI / 2);
    }
    add(l, plate(0.03, 0.04, 0.5, 0.01), M.legLamp, s * 0.08 * k, -0.56, 0.04);
  },
  disc(l, s, M, k) {
    thigh(l, M, k);
    add(l, taper(0.2 * k, 0.3, 0.24 * k, 1.1, 1.1, { axis: 'y' }), M.legs, 0, -0.44, 0);
    add(l, tube(0.15, 0.15, 0.03, 20), M.steel, s * 0.12 * k, -0.42, 0, 0, 0, PI / 2);
    add(l, plate(0.05, 0.13, 0.11, 0.015), M.legLamp, s * 0.13 * k, -0.33, 0.06);
    add(l, taper(0.24 * k, 0.13, 0.46, 0.8, 0.5, { dy: -0.03 }), M.legs, 0, -0.665, 0.07);
    add(l, taper(0.05, 0.16, 0.18, 0.5, 0.4, { cut: 0.012 }), M.dark, 0, -0.62, -0.22, 0, PI);
  },
  paw(l, s, M, k) {
    add(l, ball(0.09 * k, 10), M.steel);
    add(l, taper(0.16 * k, 0.36, 0.2 * k, 0.7, 0.7, { axis: 'y' }).rotateZ(PI), M.legs, 0, -0.16, 0.05, -0.3);
    add(l, taper(0.12 * k, 0.34, 0.13 * k, 0.8, 0.8, { axis: 'y' }).rotateZ(PI), M.dark, 0, -0.44, 0.03, 0.5);
    add(l, taper(0.17 * k, 0.1, 0.36, 1.1, 0.8), M.legs, 0, -0.685, 0.07);
    for (const x of [-0.06, 0, 0.06]) add(l, ball(0.035, 8), M.legLamp, x * k, -0.7, 0.26);
    add(l, taper(0.05, 0.1, 0.2, 0.3, 0.3, { cut: 0.01 }), M.legs, 0, -0.5, -0.16, 0.4, PI);
  },
  spring(l, s, M, k) {
    add(l, ball(0.1 * k, 10), M.steel);
    add(l, plate(0.2 * k, 0.2, 0.22 * k), M.legs, 0, -0.14, 0);
    add(l, tube(0.045, 0.045, 0.34, 8), M.steel, 0, -0.4, 0);
    for (let i = 0; i < 4; i++) add(l, ringOf(0.115 * k, 0.026, 14), M.legs, 0, -0.29 - i * 0.075, 0, PI / 2 + 0.16);
    add(l, taper(0.18 * k, 0.09, 0.5, 1.7, 0.6), M.legs, 0, -0.68, 0.1);
    add(l, plate(0.2 * k, 0.03, 0.05, 0.01), M.legLamp, 0, -0.62, 0.12);
    add(l, taper(0.03, 0.28, 0.24, 1, 0.3, { cut: 0.01 }), M.legs, s * 0.12 * k, -0.2, -0.14, 0.5, PI);
  },
  pads(l, s, M, k) {
    thigh(l, M, k);
    add(l, tube(0.06, 0.1, 0.26, 10), M.steel, 0, -0.42, 0);
    add(l, tube(0.12 * k, 0.22 * k, 0.1, 18), M.legs, 0, -0.56, 0.02);
    add(l, tube(0.17 * k, 0.17 * k, 0.05, 18), M.legLamp, 0, -0.63, 0.02);
    add(l, tube(0.2 * k, 0.15 * k, 0.07, 18), M.dark, 0, -0.69, 0.02);
  },
};

// ---------- bombs and pods: the same shapes on the robo, in the air and on the floor ----------

export function bombModel(part, g, skin, dark, steel) {
  switch (bombStyle(part)) {
    case 'keg':
      add(g, tube(0.2, 0.2, 0.42, 16), skin, 0, 0, 0, PI / 2);
      for (const z of [-0.14, 0.14]) add(g, tube(0.215, 0.215, 0.06, 16), dark, 0, 0, z, PI / 2);
      add(g, tube(0.08, 0.08, 0.47, 10), steel, 0, 0, 0, PI / 2);
      break;
    case 'bell':
      add(g, ball(0.21, 16), skin);
      add(g, tube(0.21, 0.29, 0.14, 18), skin, 0, -0.14, 0);
      add(g, ringOf(0.28, 0.025, 20), dark, 0, -0.2, 0, PI / 2);
      add(g, ringOf(0.07, 0.02, 12), steel, 0, 0.25, 0);
      break;
    case 'plum':
      add(g, ball(0.24, 16), skin);
      add(g, tube(0.015, 0.025, 0.16, 6), dark, 0.02, 0.27, 0, 0, 0, -0.25);
      add(g, taper(0.14, 0.02, 0.2, 0.2, 1, { cut: 0.006 }), steel, 0.09, 0.27, 0, 0.3, PI / 2);
      break;
    case 'puck':
      add(g, tube(0.23, 0.23, 0.1, 18), skin);
      add(g, tube(0.15, 0.15, 0.14, 14), dark);
      add(g, ringOf(0.23, 0.02, 18), steel, 0, 0, 0, PI / 2);
      break;
    default:
      add(g, taper(0.4, 0.05, 0.4, 0.9, 1), dark, 0, -0.16, 0);
      add(g, tube(0.05, 0.17, 0.36, 14), skin, 0, 0.02, 0);
      add(g, tube(0.092, 0.118, 0.08, 14), steel, 0, 0.05, 0);
  }
  return g;
}

export function podModel(type, g, skin, light, dark) {
  if (type === 'mine') {
    add(g, tube(0.22, 0.32, 0.13, 8), skin);
    add(g, tube(0.13, 0.18, 0.1, 8), dark, 0, 0.09, 0);
    add(g, ball(0.075, 10), light, 0, 0.15, 0);
    for (let i = 0; i < 4; i++) add(g, taper(0.1, 0.06, 0.2, 0.3, 0.5, { cut: 0.012 }), dark, Math.sin(i * PI / 2 + PI / 4) * 0.3, -0.03, Math.cos(i * PI / 2 + PI / 4) * 0.3, 0, i * PI / 2 + PI / 4);
  } else if (type === 'decoy') {
    for (let i = -2; i <= 2; i++) add(g, taper(0.05, 0.46, 0.02, 2.6, 1, { axis: 'y', cut: 0.006 }), i % 2 ? dark : skin, Math.sin(-i * 0.36) * 0.2, Math.cos(i * 0.36) * 0.2, i * 0.012, 0, 0, i * 0.36);
    add(g, ball(0.06, 10), light, 0, 0, 0.03);
  } else {
    add(g, tube(0.13, 0.24, 0.12, 6), dark);
    add(g, tube(0.05, 0.09, 0.3, 8), skin, 0, 0.18, 0);
    add(g, ball(0.09, 12), light, 0, 0.37, 0);
    for (const s of [-1, 1]) add(g, taper(0.03, 0.2, 0.22, 1, 0.3, { cut: 0.01 }), skin, s * 0.13, 0.3, 0, 0, s * PI / 2, 0);
  }
  return g;
}

// ---------- state ----------

export function setOpacity(robo, opacity) {
  if (Math.abs(robo.opacity - opacity) < 0.01) return;
  robo.opacity = opacity;
  const see = opacity < 0.99;
  for (const m of robo.materials) {
    if (m.userData.base !== undefined) { m.opacity = m.userData.base * opacity; continue; }
    m.opacity = opacity;
    if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true; }
    m.depthWrite = !see;
  }
  const solid = opacity > 0.5;
  if (robo.solid !== solid) { robo.solid = solid; robo.root.traverse(o => { if (o.isMesh && o !== robo.disc) o.castShadow = solid; }); }
}

/**
 * pose: { speed, grounded, down, windup, lunge, recover, act, dash, firing, lean, pitch, look }
 * lean and pitch follow acceleration; look is how far to turn the head toward the lock.
 */
export function animateRobo(robo, pose, time, dt) {
  const ease = 1 - Math.exp(-dt * (pose.lunge || pose.windup ? 22 : 14));
  const to = (obj, key, v, k = ease) => { obj[key] += (v - obj[key]) * k; };
  const act = pose.act ?? 0;
  const moving = pose.grounded && !pose.down ? Math.min(1, pose.speed / 6) : 0;
  const skating = robo.style === 'racer' || robo.style === 'wing' ? 0.6 : 1;
  robo.stride += dt * (4 + pose.speed * 1.4);
  const swing = Math.sin(robo.stride) * 0.8 * moving * skating;
  const crouch = pose.windup ? 0.15 + act * 0.1 : pose.recover ? 0.1 : 0;

  to(robo.legL.rotation, 'x', pose.windup ? -0.5 : pose.lunge ? 0.9 : pose.grounded ? swing : 0.6);
  to(robo.legR.rotation, 'x', pose.windup ? 0.6 : pose.lunge ? 0.2 : pose.grounded ? -swing : -0.35);
  // Charge reads in three beats: coil back, punch through, sag.
  to(robo.armL.rotation, 'x', pose.windup ? 1.1 + act * 0.5 : pose.lunge ? -1.7 : pose.recover ? 0.35 : -swing * 0.6);
  to(robo.armR.rotation, 'x', pose.windup ? 1.1 + act * 0.5 : pose.lunge ? -1.7 : pose.recover ? 0.35 : pose.firing ? -0.12 : swing * 0.35);
  robo.kick *= Math.exp(-dt * 16);
  robo.armR.position.z = -robo.kick * 0.16;
  const wide = robo.style === 'heavy' ? 0.1 : 0.16;
  to(robo.armL.rotation, 'z', pose.grounded || pose.down ? wide : wide + 0.4);
  to(robo.armR.rotation, 'z', pose.grounded || pose.down ? -wide : -wide - 0.12);

  robo.lean += ((pose.lean ?? 0) - robo.lean) * Math.min(1, dt * 9);
  robo.pitch += ((pose.pitch ?? 0) - robo.pitch) * Math.min(1, dt * 9);
  to(robo.rig.rotation, 'x', pose.down ? -PI / 2 : pose.dash ? 0.62 : pose.lunge ? 0.8 : pose.windup ? -0.2 : pose.recover ? 0.34 : robo.pitch + moving * 0.1);
  to(robo.rig.rotation, 'z', pose.down ? 0 : robo.lean);
  to(robo.rig.position, 'y', pose.down ? 0.3 : Math.abs(Math.cos(robo.stride)) * 0.05 * moving - crouch);
  if (pose.windup) robo.rig.position.x = Math.sin(time * 70) * 0.02 * act; else robo.rig.position.x = 0;

  robo.torso.position.y = 0.74 + Math.sin(time * 2.4) * 0.012;
  to(robo.torso.rotation, 'y', pose.down ? 0 : (pose.look ?? 0) * 0.35);
  to(robo.head.rotation, 'y', pose.down ? 0.5 : (pose.look ?? 0) * 0.6);
  to(robo.head.rotation, 'x', pose.down || pose.recover ? 0.4 : 0);
  robo.tail.forEach((t, i) => {
    if (i % 4) t.rotation.y = Math.sin(time * 3 - i * 0.7) * (0.14 + moving * 0.14);
    t.rotation.x += ((i % 4 ? 0.3 - moving * 0.26 : 0.22) - t.rotation.x) * ease;
  });
  robo.cloth.forEach((c, i) => {
    const rest = robo.style === 'mask' ? 0.26 : 0.3;
    c.rotation.x = rest + moving * (robo.style === 'mask' ? 0.5 : -0.35) + Math.sin(time * 5 + i * 1.7) * (0.04 + moving * 0.1);
  });

  // Power: lamps die on the floor, flicker, then come back with the reboot.
  const want = pose.down ? 0.04 + (Math.sin(time * 47) > 0.8 ? 0.5 : 0) : 1;
  robo.power += (want - robo.power) * Math.min(1, dt * (pose.down ? 12 : 5));
  const boost = pose.windup ? 1 + act * 3 : pose.lunge ? 3.5 : pose.recover ? 0.4 : 1;
  for (const m of robo.lamps) m.emissiveIntensity = m.userData.power * robo.power * boost;

  // White flash when hit
  robo.flash = Math.max(0, robo.flash - dt * 6);
  const f = robo.flash * robo.flash;
  if (f > 0 || robo.lit) for (const m of robo.solids) m.emissive.setScalar(f);
  robo.lit = f > 0;

  const glow = pose.windup ? 0.25 + act * 0.6 : pose.lunge ? 0.8 : 0;
  robo.halo.material.opacity += (glow - robo.halo.material.opacity) * ease;
  robo.halo.scale.setScalar(pose.windup ? 3.4 - act * 1.4 : 2.6);
  robo.halo.visible = robo.halo.material.opacity > 0.01 && robo.opacity > 0.5;
}

export function disposeRobo(robo) {
  robo.root.removeFromParent();
  robo.root.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
  robo.materials.forEach(m => m.dispose());
  robo.halo.material.dispose();
}
