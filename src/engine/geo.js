// Shape, merge and texture helpers shared by the robo, arena and effect models.
import * as THREE from './vendor/three.module.js';

/** Box with cut edges: the shape most things here are made from. */
export function plate(w, h, d, cut = 0.05) {
  const c = Math.min(cut, w / 3, h / 3, d / 3);
  const s = new THREE.Shape();
  const x = w / 2 - c, y = h / 2 - c;
  s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d - c * 2, bevelEnabled: true, bevelSize: c, bevelThickness: c, bevelSegments: 1 });
  return g.translate(0, 0, -(d - c * 2) / 2);
}

/** Plate that narrows toward +Z (or whichever axis is named). sx, sy scale the far end. */
export function taper(w, h, d, sx, sy = sx, { cut = 0.04, axis = 'z', dx = 0, dy = 0 } = {}) {
  const g = plate(w, h, d, cut);
  const p = g.attributes.position;
  const at = { x: 0, y: 1, z: 2 }, others = ['x', 'y', 'z'].filter(k => k !== axis);
  const span = { x: w, y: h, z: d }[axis];
  for (let i = 0; i < p.count; i++) {
    const t = p.getComponent(i, at[axis]) / span + 0.5;
    [[sx, dx], [sy, dy]].forEach(([scale, shift], n) => {
      const c = at[others[n]];
      p.setComponent(i, c, p.getComponent(i, c) * (1 + (scale - 1) * t) + shift * t);
    });
  }
  g.computeVertexNormals();
  return g;
}

export const tube = (r0, r1, h, seg = 12) => new THREE.CylinderGeometry(r0, r1, h, seg);
export const ball = (r, seg = 14) => new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7)));
export const ringOf = (r, thick, seg = 20, arc = Math.PI * 2) => new THREE.TorusGeometry(r, thick, 6, seg, arc);

export function add(parent, geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}
export function joint(parent, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * A color that will be written into the vertices when baked. Shapes in any number of
 * such colors end up in one mesh with the one real material, which must use vertexColors.
 */
export function tint(material, color, strength = 1) {
  const stub = new THREE.Material();
  stub.userData = { real: material, color: new THREE.Color(color).multiplyScalar(strength) };
  return stub;
}

const place = new THREE.Matrix4();
function merge(meshes, root) {
  const parts = meshes.map(m => {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    m.geometry.dispose();
    return g.applyMatrix4(root ? place.copy(root).multiply(m.matrixWorld) : m.matrix);
  });
  const out = new THREE.BufferGeometry();
  const total = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
    const data = new Float32Array(total * size);
    let at = 0;
    for (const g of parts) { if (g.attributes[name]) data.set(g.attributes[name].array, at); at += g.attributes.position.count * size; }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  if (meshes[0].material.userData.real) {
    const data = new Float32Array(total * 3);
    let at = 0;
    parts.forEach((g, i) => { for (let n = g.attributes.position.count; n--; at += 3) meshes[i].material.userData.color.toArray(data, at); });
    out.setAttribute('color', new THREE.BufferAttribute(data, 3));
  }
  parts.forEach(g => g.dispose());
  return out;
}

/**
 * Joins meshes that share a material: many shapes, few draw calls. By default each
 * joint keeps its own mesh so it can still move; flat joins everything below root.
 */
export function bake(root, flat = false) {
  const nodes = [];
  root.updateWorldMatrix(true, true);
  root.traverse(o => { if (!o.isMesh && !o.isSprite) nodes.push(o); });
  const usable = o => o.isMesh && !o.userData.keep && !o.children.length;
  const jobs = flat ? [[root, []]] : nodes.map(n => [n, n.children.filter(usable)]);
  if (flat) root.traverse(o => { if (usable(o)) jobs[0][1].push(o); });
  const back = flat ? root.matrixWorld.clone().invert() : null;
  for (const [node, meshes] of jobs) {
    const sets = new Map();
    for (const m of meshes) {
      const key = `${(m.material.userData.real ?? m.material).uuid}${m.castShadow}`;
      if (!sets.has(key)) sets.set(key, []);
      sets.get(key).push(m);
    }
    for (const list of sets.values()) {
      const { real } = list[0].material.userData;
      if (list.length < 2 && !real) continue;
      const one = new THREE.Mesh(merge(list, back), real ?? list[0].material);
      one.castShadow = list[0].castShadow; one.receiveShadow = list[0].receiveShadow;
      list.forEach(m => m.removeFromParent());
      node.add(one);
    }
  }
  return root;
}

/** Repeatable scatter for dressing, so the shelf looks the same every visit. */
export function scatter(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
}

// ---------- textures ----------

export function paint(w, h, draw, { srgb = true, repeat = null } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  t.anisotropy = 8;
  return t;
}

const kept = new Map(); // shared for the life of the page, never disposed
export function shared(key, make) {
  if (!kept.has(key)) kept.set(key, make());
  return kept.get(key);
}

export const glowTexture = () => shared('glow', () => paint(128, 128, (c, w) => {
  const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,.7)');
  g.addColorStop(0.45, 'rgba(255,255,255,.2)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, w);
}));

/** Bright along one long edge, fading away from it: light spilling from a strip. */
export const spillTexture = () => shared('spill', () => paint(64, 64, (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.25, 'rgba(255,255,255,.4)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
}));

/** Arrows pointing toward the top of the texture. */
export const laneTexture = () => shared('lane', () => paint(128, 128, (c, w, h) => {
  c.fillStyle = 'rgba(255,255,255,.28)'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#fff';
  c.fillRect(0, 0, 7, h); c.fillRect(w - 7, 0, 7, h);
  c.beginPath(); c.moveTo(w / 2, 26); c.lineTo(w - 26, 74); c.lineTo(w - 26, 100); c.lineTo(w / 2, 52); c.lineTo(26, 100); c.lineTo(26, 74); c.fill();
}, { repeat: [1, 1] }));

/** The commander's emblem on a badge in their colors. */
export const emblemTexture = (glyph, { primary, accent }) => shared(`emblem|${glyph}|${primary}|${accent}`, () => paint(256, 256, (c, w) => {
  c.fillStyle = primary; c.fillRect(0, 0, w, w);
  c.fillStyle = '#fff5df'; c.beginPath(); c.arc(w / 2, w / 2, w * 0.47, 0, 7); c.fill();
  c.fillStyle = accent; c.beginPath(); c.arc(w / 2, w / 2, w * 0.41, 0, 7); c.fill();
  c.font = `${w * 0.5}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  c.fillStyle = '#fff5df'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(glyph, w / 2, w * 0.535);
}));
