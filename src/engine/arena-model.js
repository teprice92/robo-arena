// Dresses an arena: floor, rim, cover and, for the home shelf, a wall of consoles,
// books and LED strips. All gadgets are made up. Cover is drawn exactly as big as the
// walls in the arena data, because that is what stops shots.
import * as THREE from './vendor/three.module.js';
import { add, bake, ball, joint, paint, plate, ringOf, scatter, spillTexture, taper, tint, tube } from './geo.js';

const { PI } = Math;
const LED = ['#ff8a1f', '#8d5bff', '#2fd6c3', '#ff4f8b'];

export function buildArena(arena) {
  const { theme, size: [w, d] } = arena;
  const shelf = /shelf|kallax/i.test(`${arena.id} ${arena.name}`);
  const group = new THREE.Group();
  // Four real materials carry every color in the room as vertex colors, so bake() can join almost everything.
  const paintwork = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.03 });
  const metalwork = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.85 });
  const strips = new THREE.MeshBasicMaterial({ vertexColors: true });
  const spills = new THREE.MeshBasicMaterial({ vertexColors: true, map: spillTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const mat = (color, _rough = 0.5, metal = 0) => tint(metal >= 0.5 ? metalwork : paintwork, color);
  const led = (color, power = 2.4) => tint(strips, color, power * 0.55);
  const spill = (color, opacity) => tint(spills, color, opacity);
  /** Light spilling from a strip: bright edge at the strip, fading along the surface. */
  const wash = (parent, width, reach, color, opacity, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = add(parent, new THREE.PlaneGeometry(width, reach), spill(color, opacity), x, y, z, rx, ry, rz);
    m.castShadow = m.receiveShadow = false;
    return m;
  };

  // ---------- floor ----------
  const still = joint(group);
  const floorMap = paint(1024, 1024, (c, cw, ch) => (shelf ? planks : tiles)(c, cw, ch, theme.floor));
  const floor = add(group, new THREE.PlaneGeometry(w, d).rotateX(-PI / 2), new THREE.MeshStandardMaterial({ map: floorMap, roughness: 0.56, metalness: 0.02 }));
  floor.castShadow = false;
  add(still, plate(w + 1.4, 0.7, d + 1.4, 0.1), mat(new THREE.Color(theme.floor).multiplyScalar(0.55), 0.7), 0, -0.37, 0).castShadow = false;
  // The room below, far enough down to read as height
  add(still, new THREE.PlaneGeometry(240, 240).rotateX(-PI / 2), mat(new THREE.Color(theme.background).multiplyScalar(0.8), 0.9), 0, -7, 0).castShadow = false;

  const line = new THREE.MeshBasicMaterial({ color: theme.accent, transparent: true, opacity: 0.75, depthWrite: false });
  const mark = (geometry, x = 0, z = 0) => { const m = add(still, geometry, line, x, 0.012, z); m.castShadow = m.receiveShadow = false; };
  mark(new THREE.RingGeometry(2.86, 3, 72).rotateX(-PI / 2));
  mark(new THREE.RingGeometry(0.34, 0.42, 32).rotateX(-PI / 2));
  for (const s of [-1, 1]) {
    // Start boxes where the robos line up
    const x = s * (w / 2 - 3);
    mark(new THREE.RingGeometry(1.25, 1.35, 4, 1, PI / 4).rotateX(-PI / 2), x);
    for (let i = 0; i < 3; i++) mark(new THREE.PlaneGeometry(0.09, 1.1 - i * 0.3).rotateX(-PI / 2), x - s * (1.5 + i * 0.28));
  }

  // ---------- rim: low at the front so it never hides the fight ----------
  const t = 0.5, wall = mat(theme.wall, 0.5), strip = led(theme.accent, 2.2);
  add(still, plate(w + t * 2, 0.4, t, 0.06), wall, 0, 0.16, d / 2 + t / 2);
  add(still, plate(w, 0.05, 0.06, 0.01), strip, 0, 0.2, d / 2 - 0.02).castShadow = false;
  wash(still, w, 1.6, theme.accent, 0.42, 0, 0.018, d / 2 - 0.8, -PI / 2, 0, PI);
  for (const s of [-1, 1]) {
    add(still, plate(t, 0.95, d, 0.06), wall, s * (w / 2 + t / 2), 0.43, 0);
    add(still, plate(0.06, 0.05, d, 0.01), strip, s * (w / 2 - 0.02), 0.62, 0).castShadow = false;
    wash(still, d, 1.8, theme.accent, 0.42, s * (w / 2 - 0.9), 0.018, 0, -PI / 2, 0, s > 0 ? -PI / 2 : PI / 2);
  }

  if (shelf) backShelf(); else yard();

  // ---------- cover ----------
  const covers = arena.walls.map((c, i) => {
    const g = joint(group, c.x, 0, c.z);
    (shelf && c.h > 2 && c.w > 2 && c.d > 1.5 ? openCubby : lowBlock)(g, c, i);
    bake(g, true);
    // Cover fades when it blocks the view, so each piece needs materials of its own.
    const materials = [];
    g.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.userData = { glass: o.material.transparent }; materials.push(o.material); } });
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.d), new THREE.MeshBasicMaterial());
    proxy.position.set(c.x, c.h / 2, c.z);
    proxy.visible = false; // only there for the view test
    group.add(proxy);
    proxy.updateMatrixWorld();
    return { proxy, group: g, materials, fade: 1 };
  });
  bake(still, true);

  /** A shelf cube open toward the camera, lit from its top edge, with a console inside. */
  function openCubby(g, { w: cw, h: ch, d: cd }, i) {
    const f = 0.28, white = mat(theme.wall, 0.45), inner = mat(new THREE.Color(theme.wall).multiplyScalar(0.42), 0.8);
    const color = LED[i % LED.length], z = cd / 2;
    add(g, plate(cw, f, cd, 0.04), white, 0, ch - f / 2, 0);
    add(g, plate(cw, f, cd, 0.04), white, 0, f / 2, 0);
    for (const s of [-1, 1]) add(g, plate(f, ch - f * 2, cd, 0.03), white, s * (cw / 2 - f / 2), ch / 2, 0);
    add(g, plate(cw - f * 2, ch - f * 2, 0.12, 0.02), inner, 0, ch / 2, -cd / 2 + 0.06);
    add(g, plate(cw - f * 2, 0.07, 0.07, 0.015), led(color, 3), 0, ch - f - 0.05, z - 0.16).castShadow = false;
    const glow = spill(color, 0.75);
    const pane = (width, reach, ...at) => { const m = add(g, new THREE.PlaneGeometry(width, reach), glow, ...at); m.castShadow = m.receiveShadow = false; };
    pane(cw - f * 2, ch - f * 2, 0, ch / 2, -cd / 2 + 0.14);
    for (const s of [-1, 1]) pane(cd - 0.2, ch - f * 2, s * (cw / 2 - f - 0.01), ch / 2, 0, 0, -s * PI / 2, 0);
    // An accent inlay on the lid marks the edge you can stand on.
    for (const s of [-1, 1]) {
      add(g, plate(cw - 0.5, 0.02, 0.07, 0.005), mat(theme.accent, 0.4), 0, ch + 0.004, s * (cd / 2 - 0.26));
      add(g, plate(0.07, 0.02, cd - 0.5, 0.005), mat(theme.accent, 0.4), s * (cw / 2 - 0.26), ch + 0.004, 0);
    }
    CONSOLES[i % CONSOLES.length](joint(g, 0, f, z - 1.05), mat, led);
  }

  /** Solid low cover: a controller dock at home, a plain breakwater elsewhere. */
  function lowBlock(g, { w: cw, h: ch, d: cd }, i) {
    const body = mat(shelf ? '#343a4b' : theme.wall, 0.5, 0.1), dark = mat('#20242f', 0.6, 0.2), glow = led(theme.accent, 2);
    add(g, plate(cw, ch, cd, 0.09), body, 0, ch / 2, 0);
    add(g, plate(cw + 0.03, 0.06, cd + 0.03, 0.012), glow, 0, ch - 0.2, 0).castShadow = false;
    add(g, plate(cw + 0.04, 0.16, cd + 0.04, 0.03), dark, 0, 0.1, 0);
    const n = Math.max(2, Math.round(cw / 0.5));
    for (let k = 0; k < n; k++) add(g, plate(0.08, ch * 0.4, 0.04, 0.012), dark, (k - (n - 1) / 2) * (cw * 0.8 / n), ch * 0.45, cd / 2);
    const sides = Math.max(2, Math.round(cd / 0.6));
    for (let k = 0; k < sides; k++) for (const s of [-1, 1]) add(g, plate(0.04, ch * 0.4, 0.09, 0.012), dark, s * cw / 2, ch * 0.45, (k - (sides - 1) / 2) * (cd * 0.8 / sides));
    if (!shelf) return;
    add(g, plate(cw - 0.35, 0.03, cd - 0.35, 0.01), dark, 0, ch + 0.004, 0);
    for (const s of [-1, 1]) controller(joint(g, 0, ch + 0.02, s * cd * 0.24), mat(s > 0 ? '#e9e4d8' : theme.accent, 0.5), dark, led(LED[2], 2), 1.25, 0.25);
  }

  /** Two rows of cubes behind the arena. */
  function backShelf() {
    const cell = 4.4, cols = Math.max(4, Math.floor((w + 6) / cell)), rows = 2, depth = 3, f = 0.36;
    const left = -(cols * cell) / 2, z = -d / 2 - depth / 2 - 0.15;
    const back = mat(new THREE.Color(theme.wall).multiplyScalar(0.34), 0.9);
    add(still, new THREE.PlaneGeometry(cols * cell, rows * cell), back, 0, rows * cell / 2, z - depth / 2 + 0.02).castShadow = false;
    for (let c = 0; c <= cols; c++) add(still, plate(f, rows * cell, depth, 0.03), wall, left + c * cell, rows * cell / 2, z);
    for (let r = 0; r <= rows; r++) add(still, plate(cols * cell + f, f, depth, 0.03), wall, 0, r * cell, z);
    const rand = scatter(11);
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const x = left + (c + 0.5) * cell, y = r * cell + f / 2, color = LED[(c + r * 2) % LED.length], open = cell - f;
      add(still, plate(open, 0.07, 0.07, 0.015), led(color, 3), x, y + open - 0.06, z + depth / 2 - 0.2).castShadow = false;
      wash(still, open, open, color, 0.6, x, y + open / 2, z - depth / 2 + 0.05);
      wash(still, open, depth - 0.2, color, 0.22, x, y + 0.015, z, PI / 2);
      for (const s of [-1, 1]) wash(still, depth - 0.1, open, color, 0.4, x + s * (open / 2 - 0.01), y + open / 2, z, 0, -s * PI / 2);
      const cube = joint(still, x, y, z + 0.35), kind = (c * 3 + r * 4) % 7;
      if (kind === 0 || kind === 4) books(cube, rand, open);
      else if (kind === 2) keepsakes(cube, rand);
      else if (kind === 5) headset(cube);
      else CONSOLES[(c + r) % CONSOLES.length](cube, mat, led);
    }
    // Oversized desk things either side, back from the fight
    for (const s of [-1, 1]) {
      const g = joint(still, s * (w / 2 + 3.4), -0.02, -d * 0.18);
      add(still, plate(5, 0.5, d * 0.7, 0.08), wall, s * (w / 2 + 3.4), -0.27, -d * 0.16);
      if (s < 0) { const pad = joint(g, 0, 0.55, 0); pad.rotation.set(0, 0.5, 0); controller(pad, mat('#6a4bb0', 0.45), mat('#20242f', 0.6), led(LED[2], 2), 5.6, 1); } else mug(g);
      books(joint(g, 0, 0, -4.2), rand, 3.6);
    }
  }

  function books(g, rand, open) {
    const colors = [theme.accent, '#31466b', '#d8cfb8', '#7a4fa8', '#2f7f7a', '#b8483c', '#e3b04b', '#4a5568'];
    let x = -open / 2 + 0.25;
    while (x < open / 2 - 0.75) {
      const bw = 0.2 + rand() * 0.26, bh = 2 + rand() * 1.1, color = colors[Math.floor(rand() * colors.length)];
      if (rand() < 0.12) { x += 0.35; continue; }
      const b = joint(g, x + bw / 2, 0, rand() * 0.15);
      add(b, plate(bw, bh, 1.7, 0.035), mat(color, 0.7), 0, bh / 2, 0);
      add(b, plate(bw * 0.72, 0.09, 0.03, 0.008), mat('#f3ead6', 0.6), 0, bh * 0.82, 0.86);
      add(b, plate(bw * 0.72, 0.3, 0.03, 0.008), mat('#f3ead6', 0.6), 0, bh * 0.24, 0.86);
      if (rand() < 0.1) b.rotation.z = -0.12;
      x += bw + 0.015;
    }
  }
  function keepsakes(g, rand) {
    // A small trophy, a plant and a stack of game cases
    add(g, plate(0.8, 0.22, 0.8, 0.04), mat('#2a2e39'), -1.05, 0.11, 0.3);
    const gold = mat('#e6b64a', 0.25, 0.9);
    add(g, tube(0.08, 0.2, 0.42, 12), gold, -1.05, 0.42, 0.3);
    add(g, tube(0.42, 0.16, 0.66, 18), gold, -1.05, 0.95, 0.3);
    for (const s of [-1, 1]) add(g, ringOf(0.2, 0.04, 14), gold, -1.05 + s * 0.42, 1, 0.3);
    add(g, tube(0.42, 0.32, 0.7, 16), mat('#c9603f', 0.8), 1.15, 0.35, 0.1);
    for (let i = 0; i < 9; i++) add(g, taper(0.12, 1.1 + rand() * 0.5, 0.03, 0.2, 1, { axis: 'y', cut: 0.01 }), mat(i % 2 ? '#3f8f5a' : '#5db36f', 0.7), 1.15 + Math.sin(i * 2.4) * 0.24, 1.15, 0.1 + Math.cos(i * 2.4) * 0.24, Math.cos(i * 2.4) * 0.42, 0, -Math.sin(i * 2.4) * 0.42);
    for (let i = 0; i < 5; i++) add(g, plate(1.05, 0.13, 1.4, 0.02), mat(['#2f7f7a', '#e9e4d8', '#ff8a1f', '#31466b', '#b8483c'][i], 0.4), 0.05, 0.07 + i * 0.135, 0.2, 0, (rand() - 0.5) * 0.25);
  }
  function headset(g) {
    const dark = mat('#2a2e39', 0.5, 0.2);
    add(g, tube(0.6, 0.7, 0.1, 24), dark, 0, 0.05, 0.1);
    add(g, tube(0.06, 0.06, 2, 10), mat('#aeb7c6', 0.3, 0.8), 0, 1, 0.1);
    add(g, ringOf(0.85, 0.1, 28, PI), mat('#e9e4d8', 0.5), 0, 1.35, 0.1);
    for (const s of [-1, 1]) {
      add(g, tube(0.4, 0.4, 0.28, 22), dark, s * 0.82, 1.2, 0.1, 0, 0, PI / 2);
      add(g, ringOf(0.3, 0.035, 24), led(LED[3], 2.2), s * 0.97, 1.2, 0.1, 0, PI / 2, 0);
    }
  }
  function mug(g) {
    const clay = mat('#ff8a1f', 0.4);
    add(g, tube(0.95, 0.85, 2, 28), clay, 0, 1, 0);
    add(g, tube(0.85, 0.85, 0.02, 28), mat('#3a2013', 0.3), 0, 2.005, 0);
    add(g, ringOf(0.55, 0.13, 20), clay, 1.05, 1.05, 0);
    add(g, tube(0.96, 0.93, 0.3, 28), mat('#e9e4d8', 0.5), 0, 0.75, 0);
  }

  /** Other arenas: work lights on masts around the back. */
  function yard() {
    const metal = mat(new THREE.Color(theme.wall).multiplyScalar(0.5), 0.5, 0.5);
    add(still, plate(w + 1, 1.8, 0.5, 0.06), wall, 0, 0.85, -d / 2 - 0.25);
    add(still, plate(w, 0.07, 0.07, 0.012), strip, 0, 1.35, -d / 2 + 0.02).castShadow = false;
    wash(still, w, 2, theme.accent, 0.4, 0, 0.018, -d / 2 + 1, -PI / 2);
    for (const x of [-w / 2 - 1.2, -w / 6, w / 6, w / 2 + 1.2]) {
      add(still, tube(0.14, 0.2, 9, 10), metal, x, 4.4, -d / 2 - 1.6);
      add(still, plate(2, 0.7, 0.3, 0.06), metal, x, 8.6, -d / 2 - 1.4, 0.5);
      for (const s of [-0.5, 0.5]) add(still, plate(0.8, 0.5, 0.06, 0.02), led('#fff0cf', 4), x + s, 8.55, -d / 2 - 1.22, 0.5).castShadow = false;
    }
  }

  return {
    group, covers,
    animate(time) { strips.color.setScalar(0.94 + Math.sin(time * 1.4) * 0.06); spills.opacity = 0.92 + Math.sin(time * 1.4) * 0.08; }, // slow breathing
    dispose() {
      group.removeFromParent();
      group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
      floorMap.dispose();
    },
  };
}

// ---------- made-up gadgets: origin on the shelf, facing +Z, about 3 wide ----------

function controller(g, skin, dark, light, size, thick) {
  const k = size / 2, y = 0.1 * k * thick;
  const flat = geo => geo.scale(k, k * thick, k);
  add(g, flat(plate(1.1, 0.24, 0.62, 0.08)), skin, 0, y, 0);
  for (const s of [-1, 1]) {
    add(g, flat(taper(0.4, 0.26, 0.72, 0.7, 0.8, { cut: 0.09 })), skin, s * 0.52 * k, y, 0.2 * k, 0, s * 0.3, 0);
    add(g, flat(tube(0.12, 0.13, 0.12, 16)), dark, s * 0.24 * k, y + 0.16 * k * thick, 0.16 * k);
    add(g, flat(plate(0.07, 0.05, 0.22, 0.015)), dark, (s < 0 ? -0.42 : 0.42) * k, y + 0.14 * k * thick, -0.06 * k, 0, s < 0 ? 0 : PI / 4);
    add(g, flat(plate(0.07, 0.05, 0.22, 0.015)), dark, (s < 0 ? -0.42 : 0.42) * k, y + 0.14 * k * thick, -0.06 * k, 0, s < 0 ? PI / 2 : -PI / 4);
  }
  add(g, flat(plate(0.22, 0.05, 0.05, 0.012)), light, 0, y + 0.13 * k * thick, -0.18 * k).castShadow = false;
}

const CONSOLES = [
  function deck(g, mat, led) {
    add(g, plate(2.9, 0.62, 1.7, 0.07), mat('#2b303d', 0.45, 0.2), 0, 0.4, 0);
    add(g, plate(2.96, 0.07, 1.74, 0.02), mat('#ff8a1f', 0.4), 0, 0.4, 0);
    add(g, plate(1.5, 0.05, 0.04, 0.01), mat('#0e1016', 0.4), -0.4, 0.56, 0.86);
    add(g, tube(0.07, 0.07, 0.05, 12), led('#ff8a1f', 3), 1.15, 0.55, 0.86, PI / 2);
    for (const s of [-1, 1]) add(g, plate(0.3, 0.1, 1.2, 0.02), mat('#171a22'), s * 1.1, 0.05, 0);
    controller(joint(g, 0.35, 0.74, 0.1), mat('#e9e4d8', 0.5), mat('#20242f'), led('#2fd6c3', 2), 1.7, 0.9);
  },
  function tower(g, mat, led) {
    add(g, taper(1.1, 2.75, 1.5, 0.86, 1, { cut: 0.12 }), mat('#ece7dc', 0.35), -0.65, 1.4, -0.05);
    add(g, plate(0.2, 2.5, 1.52, 0.03), mat('#1d2029', 0.3), -0.65, 1.4, 0);
    add(g, plate(0.06, 1.9, 0.04, 0.012), led('#8d5bff', 3.2), -0.65, 1.5, 0.775);
    for (let i = 0; i < 6; i++) add(g, plate(0.7, 0.035, 0.7, 0.01), mat('#1d2029'), -0.65, 2.74 + i * 0.012, -0.4 + i * 0.15);
    controller(joint(g, 0.95, 0.02, 0.3), mat('#8d5bff', 0.45), mat('#20242f'), led('#8d5bff', 2), 1.5, 1);
  },
  function cube(g, mat, led) {
    add(g, plate(1.75, 1.6, 1.55, 0.12), mat('#4d3f9e', 0.35), -0.4, 0.88, -0.05);
    add(g, tube(0.5, 0.5, 0.05, 28), mat('#6b5bc4', 0.3), -0.4, 1.69, -0.05);
    add(g, tube(0.14, 0.14, 0.07, 16), led('#2fd6c3', 2.5), -0.4, 1.7, -0.05);
    for (const x of [-0.85, -0.55, -0.25, 0.05]) add(g, plate(0.2, 0.24, 0.05, 0.02), mat('#1d1a35'), x, 0.5, 0.74);
    add(g, ringOf(0.42, 0.07, 18, PI), mat('#1d1a35'), -0.4, 1.35, -0.82, -0.5);
    controller(joint(g, 1.05, 0.02, 0.35), mat('#2fb6a8', 0.45), mat('#20242f'), led('#ff8a1f', 2), 1.35, 1);
  },
  function handheld(g, mat, led) {
    add(g, plate(1.9, 0.9, 0.62, 0.07), mat('#262a35', 0.4), 0, 0.47, 0);
    const lean = joint(g, 0, 1.25, 0.02);
    lean.rotation.x = -0.14;
    add(lean, plate(1.95, 1.2, 0.14, 0.05), mat('#171a22', 0.3), 0, 0, 0);
    add(lean, plate(1.6, 0.94, 0.03, 0.01), led('#2f7fd6', 1.2), 0, 0, 0.075);
    add(lean, plate(1.6, 0.2, 0.034, 0.008), led('#ff8a1f', 1.6), 0, -0.3, 0.076);
    add(lean, ball(0.16, 12), led('#fff0cf', 1.6), 0.42, 0.18, 0.02);
    for (const s of [-1, 1]) {
      add(lean, plate(0.36, 1.2, 0.17, 0.06), mat(s < 0 ? '#ff8a1f' : '#caffea', 0.45), s * 1.16, 0, 0);
      add(lean, tube(0.1, 0.1, 0.08, 14), mat('#171a22'), s * 1.16, s < 0 ? 0.28 : -0.1, 0.11, PI / 2);
    }
  },
];

// ---------- floor textures ----------

function planks(c, w, h, color) {
  const rand = scatter(5), base = new THREE.Color(color), rows = 12, ph = h / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rand() * w * 0.4;
    while (x < w) {
      const len = w * (0.32 + rand() * 0.3), tone = 0.84 + rand() * 0.26;
      c.fillStyle = `#${base.clone().multiplyScalar(tone).getHexString()}`;
      c.fillRect(x, r * ph, len, ph);
      for (let i = 0; i < 26; i++) {
        const y = (r + rand()) * ph, dark = rand() < 0.6;
        c.strokeStyle = dark ? `rgba(60,30,8,${0.05 + rand() * 0.1})` : `rgba(255,235,200,${0.04 + rand() * 0.07})`;
        c.lineWidth = 0.6 + rand() * 1.6;
        c.beginPath(); c.moveTo(x, y);
        c.bezierCurveTo(x + len * 0.3, y + (rand() - 0.5) * 9, x + len * 0.6, y + (rand() - 0.5) * 9, x + len, y);
        c.stroke();
      }
      c.fillStyle = 'rgba(45,22,6,.55)'; c.fillRect(x + len - 1.5, r * ph, 2, ph);
      x += len;
    }
    c.fillStyle = 'rgba(45,22,6,.6)'; c.fillRect(0, r * ph, w, 2);
    c.fillStyle = 'rgba(255,240,210,.12)'; c.fillRect(0, r * ph + 2, w, 1.5);
  }
  shade(c, w, h);
}
function tiles(c, w, h, color) {
  const rand = scatter(9), base = new THREE.Color(color), n = 14, s = w / n;
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
    c.fillStyle = `#${base.clone().multiplyScalar(0.86 + rand() * 0.24).getHexString()}`; c.fillRect(x * s, y * s, s, s);
    c.strokeStyle = 'rgba(0,0,0,.3)'; c.lineWidth = 2; c.strokeRect(x * s, y * s, s, s);
    c.fillStyle = 'rgba(255,255,255,.1)'; for (const [a, b] of [[9, 9], [s - 9, s - 9]]) c.fillRect(x * s + a, y * s + b, 3, 3);
  }
  shade(c, w, h);
}
/** Slightly darker toward the walls: cheap contact shading. */
function shade(c, w, h) {
  const g = c.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, w * 0.72);
  g.addColorStop(0, 'rgba(20,8,0,0)'); g.addColorStop(1, 'rgba(20,8,0,.42)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
}

