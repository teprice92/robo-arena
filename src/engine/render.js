// Three.js stage. Draws snapshots; knows nothing about rules, input or networking.
import * as THREE from './vendor/three.module.js';
import { TUNE } from './combat.js';
import { EVENT, FLAG, LOCK } from './sim.js';
import { Smooth, frameAll, placeCamera } from './camera.js';
import { buildArena } from './arena-model.js';
import { Effects } from './effects.js';
import { bake, glowTexture, laneTexture, plate } from './geo.js';
import { animateRobo, bombModel, buildRobo, disposeRobo, podModel, setOpacity } from './robo-model.js';
import { gunStyle } from './style.js';

const IDLE = { speed: 0, grounded: true };
const RIVAL = '#ff3b30';            // everything the other side is about to do to you
const LANE = TUNE.charge.distance + TUNE.charge.reach;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class Stage {
  /** steady: keep full resolution even when frames are slow. calm: less shaking. */
  constructor(canvas, { steady = false, calm = false } = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.steady = steady;
    this.calm = calm;
    this.ratio = Math.min(window.devicePixelRatio || 1, 1.75);
    this.slow = 0;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 260);
    this.scene.environment = this.#roomLight();
    this.scene.environmentIntensity = 0.42;

    this.scene.add(new THREE.HemisphereLight('#dfe8ff', '#7a5a46', 0.42));
    this.sun = new THREE.DirectionalLight('#ffeacb', 3);
    this.sun.position.set(-11, 24, 15);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(window.matchMedia?.('(pointer: coarse)').matches ? 1024 : 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.radius = 2.5;
    const rim = new THREE.DirectionalLight('#8fb4ff', 1.3);
    rim.position.set(9, 10, -16);
    this.shelfLights = ['#ff8a1f', '#8d5bff'].map((color, i) => {
      const p = new THREE.PointLight(color, 34, 18, 1.7);
      p.position.set(i ? 9 : -9, 4, -11);
      return p;
    });
    this.scene.add(this.sun, rim, ...this.shelfLights);

    this.robos = [];
    this.things = new Map();
    this.effects = new Effects(this.scene);
    this.time = 0;
    this.shake = 0;
    this.slowMo = 0;
    this.roomy = false;    // pull back so thumbs on the screen do not cover the fight
    this.ray = new THREE.Raycaster();
    const lane = new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const uv = lane.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 4);
    this.shared = {
      ring: new THREE.RingGeometry(0.95, 1, 64).rotateX(-Math.PI / 2),
      disc: new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2),
      lock: new THREE.RingGeometry(0.84, 1, 4).rotateZ(Math.PI / 4).rotateX(-Math.PI / 2),
      pointer: new THREE.ConeGeometry(0.16, 0.26, 4).rotateX(Math.PI),
      orb: new THREE.SphereGeometry(1, 12, 9),
      trail: new THREE.ConeGeometry(1, 1, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.5),
      line: new THREE.CylinderGeometry(0.02, 0.02, 1, 5).translate(0, 0.5, 0),
      lane,
    };
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** A small lit room, blurred into reflections, so paint and steel have something to shine with. */
  #roomLight() {
    const room = new THREE.Scene();
    const panel = (color, power, w, h, x, y, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      room.add(m);
    };
    room.add(new THREE.Mesh(new THREE.BoxGeometry(24, 14, 24), new THREE.MeshBasicMaterial({ color: '#3b3a52', side: THREE.BackSide })));
    panel('#fff0d8', 9, 8, 5, -5, 6.4, 4);
    panel('#cfe0ff', 5, 3, 9, 10, 2, -3);
    panel('#ff9a4a', 3, 12, 1, 0, 1, -11);
    panel('#9a78ff', 3, 1.2, 8, -11, 1, -4);
    panel('#8a6a4c', 1.2, 24, 24, 0, -6.8, 0);
    const maker = new THREE.PMREMGenerator(this.renderer);
    const out = maker.fromScene(room, 0.035).texture;
    maker.dispose();
    room.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
    return out;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Trades sharpness for smoothness on devices that cannot hold about 30 frames a second. */
  #keepUp(dt) {
    if (this.steady || dt <= 0) return;
    this.slow = clamp(this.slow + (dt > 1 / 28 ? 1 : -1), 0, 45);
    if (this.slow < 45 || this.ratio <= 0.65) return;
    this.slow = 0;
    this.ratio = Math.max(0.65, this.ratio * 0.82);
    this.renderer.setPixelRatio(this.ratio);
  }

  /** Screen position of a point in the arena, in CSS pixels. */
  project(p) {
    const v = V(p.x, p.y, p.z).project(this.camera);
    return { x: (v.x + 1) / 2 * window.innerWidth, y: (1 - v.y) / 2 * window.innerHeight };
  }

  // ---------- arena ----------

  setArena(arena) {
    if (this.arena === arena) return;
    this.set?.dispose();
    this.arena = arena;
    this.set = buildArena(arena);
    this.scene.add(this.set.group);
    const [w, d] = arena.size;
    this.scene.background = new THREE.Color(arena.theme.background).multiplyScalar(0.6);
    this.scene.fog = new THREE.Fog(this.scene.background, 45, 95);
    this.shelfLights.forEach((l, i) => l.position.set((i ? 1 : -1) * w * 0.28, 4.2, -d / 2 + 0.8));
    const s = this.sun.shadow.camera, reach = Math.max(w, d) / 2 + 3;
    s.left = s.bottom = -reach; s.right = s.top = reach; s.far = 70;
    s.updateProjectionMatrix();
  }

  // ---------- modes ----------

  clearFight() {
    this.robos.forEach(disposeRobo);
    this.robos = [];
    for (const t of this.things.values()) t.drop();
    this.things.clear();
    this.effects.clear();
    for (const o of this.marks ?? []) { o.removeFromParent(); o.traverse(m => m.material?.dispose()); }
    this.marks = null;
    for (const o of this.kits ?? []) o.drop();
    this.kits = null;
    this.slowMo = this.shake = 0;
    if (this.bench) this.bench.visible = false;
    if (this.set) this.set.group.visible = true;
  }

  /** looks: two of { parts, colors, emblem } */
  startFight(arena, looks, localIndex) {
    this.clearFight();
    this.setArena(arena);
    this.#showCovers(true);
    this.mode = 'fight';
    this.local = localIndex;
    this.looks = looks;
    this.robos = looks.map(l => {
      const robo = buildRobo(l.parts, l.colors, l.emblem);
      this.scene.add(robo.root);
      return robo;
    });
    this.kits = looks.map((l, i) => this.#kit(l, i));
    const flat = (geometry, color, extra) => new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...extra }));
    this.locks = [0, 1].map(i => {
      const mine = i === localIndex, g = new THREE.Group();
      g.ring = flat(this.shared.lock, mine ? '#ffffff' : RIVAL, { depthTest: false });
      g.add(g.ring);
      g.ring.renderOrder = 5;
      if (mine) {
        g.pointer = flat(this.shared.pointer, '#ffffff', { depthTest: false });
        g.pointer.renderOrder = 5;
        g.add(g.pointer);
      }
      return g;
    });
    // Charge lanes: the outline is where the lunge will go, the fill is how soon.
    this.lanes = [0, 1].map(i => {
      const g = new THREE.Group(), color = i === localIndex ? '#caffea' : RIVAL;
      g.edge = flat(this.shared.lane, color, { map: laneTexture() });
      g.fill = flat(this.shared.lane, color, { blending: THREE.AdditiveBlending });
      g.edge.position.y = 0.055; g.fill.position.y = 0.065;
      g.edge.scale.set(1.9, 1, LANE);
      g.add(g.edge, g.fill);
      g.visible = false;
      return g;
    });
    this.marks = [...this.locks, ...this.lanes];
    this.scene.add(...this.marks);
    this.track = looks.map(() => null);
    this.snapCamera = true;
  }

  /** Shapes and materials for one side's shots, bombs and pods, made once per fight. */
  #kit({ parts }, owner) {
    const solid = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.2 });
    const mats = {
      core: new THREE.MeshBasicMaterial({ color: new THREE.Color(parts.gun.color).lerp(new THREE.Color('#ffffff'), 0.7) }),
      trail: new THREE.MeshBasicMaterial({ color: parts.gun.color, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }),
      glow: new THREE.SpriteMaterial({ map: glowTexture(), color: parts.gun.color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }),
      bomb: solid(parts.bomb.color), pod: solid(parts.pod.color), dark: solid('#262a35'), steel: solid('#aeb7c6'),
      light: new THREE.MeshStandardMaterial({ color: '#fff', emissive: owner === this.local ? parts.pod.color : RIVAL, emissiveIntensity: 2 }),
    };
    mats.bomb.emissive.set(parts.bomb.color);
    const bomb = bombModel(parts.bomb, new THREE.Group(), mats.bomb, mats.dark, mats.steel);
    bake(bomb);
    const pod = podModel(parts.pod.behavior.type, new THREE.Group(), mats.pod, mats.light, mats.dark);
    bake(pod);
    // width of the core, its length, trail length, glow size
    const [thick, long, trail, glow] = { rail: [0.07, 0.6, 3, 1.1], rapid: [0.06, 0.4, 1.4, 0.7], fan: [0.09, 0.2, 1.1, 0.8], fork: [0.13, 0.17, 1.6, 1.2], seeker: [0.17, 0.17, 1.3, 1.5] }[gunStyle(parts.gun)];
    const shot = new THREE.Group();
    const core = new THREE.Mesh(this.shared.orb, mats.core), tail = new THREE.Mesh(this.shared.trail, mats.trail), halo = new THREE.Sprite(mats.glow);
    core.scale.set(thick, thick, long); tail.scale.set(thick * 1.25, thick * 1.25, trail); halo.scale.setScalar(glow);
    shot.add(core, tail, halo);
    return {
      mats, bomb, pod, shot,
      drop() {
        for (const g of [bomb, pod]) g.traverse(o => o.geometry?.dispose());
        Object.values(mats).forEach(m => m.dispose());
      },
    };
  }

  #showCovers(on) { for (const c of this.set.covers) c.group.visible = on; }

  /** framing: 'side' leaves room for a menu on the left, 'up' for a panel along the bottom */
  startTitle(arena, looks, framing = 'side') {
    this.startFight(arena, looks, 0);
    this.marks.forEach(m => { m.visible = false; });
    this.#showCovers(false);
    this.mode = 'title';
    this.framing = framing;
  }

  /** Shows one robo on a turntable. */
  startGarage(arena, look) {
    this.clearFight();
    this.setArena(arena);
    this.mode = 'garage';
    this.bench ??= this.#workbench();
    this.bench.visible = true;
    this.set.group.visible = false;
    this.scene.fog.near = 9; this.scene.fog.far = 26;
    this.showBuild(look);
  }

  #workbench() {
    const g = new THREE.Group();
    const std = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...extra });
    const put = (geometry, material, x, y, z) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.receiveShadow = true; g.add(m); return m; };
    put(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), std('#34344c', { roughness: 0.55 }), 0, -0.15, 0);
    put(new THREE.CylinderGeometry(1.2, 1.32, 0.3, 56), std('#dcd5c6', { roughness: 0.35, metalness: 0.2 }), 0, 0, 0);
    put(new THREE.CylinderGeometry(1.02, 1.02, 0.02, 56), std('#2b2e3c', { metalness: 0.5 }), 0, 0.15, 0);
    this.benchLed = std('#000', { emissive: '#ff8000', emissiveIntensity: 1.5 });
    put(new THREE.TorusGeometry(1.27, 0.025, 8, 64).rotateX(Math.PI / 2), this.benchLed, 0, 0.03, 0);
    this.benchGlow = new THREE.MeshBasicMaterial({ map: glowTexture(), color: '#ff8000', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
    put(new THREE.PlaneGeometry(6.4, 6.4).rotateX(-Math.PI / 2), this.benchGlow, 0, -0.13, 0);
    const frame = std('#23243a', { metalness: 0.4 });
    for (const x of [-4.6, -2.3, 0, 2.3, 4.6]) {
      const z = -5.2 + Math.abs(x) * 0.34;
      put(plate(1.9, 5.4, 0.16, 0.05), frame, x, 2.4, z).rotation.y = -x * 0.13;
      put(plate(0.05, 4.6, 0.05, 0.012), this.benchLed, x + 1.08, 2.4, z + 0.06);
    }
    this.scene.add(g);
    return g;
  }

  /** changed: the slot that was just swapped, to point it out */
  showBuild(look, changed = null) {
    const old = this.robos[0];
    const robo = buildRobo(look.parts, look.colors, look.emblem);
    robo.root.rotation.y = old ? old.root.rotation.y : 0.5;
    if (old) disposeRobo(old);
    this.robos = [robo];
    robo.root.position.y = 0.16;
    this.scene.add(robo.root);
    const color = look.parts.body.color;
    this.benchLed.emissive.set(color); this.benchGlow.color.set(color);
    if (!changed) return;
    const spot = { body: robo.torso, gun: robo.muzzle, bomb: robo.load, pod: robo.pod, legs: robo.legL }[changed];
    robo.root.updateMatrixWorld(true);
    const at = spot.getWorldPosition(V(0, 0, 0)), tint = look.parts[changed].color;
    if (changed === 'body') at.y += 0.35;
    if (changed === 'legs') { at.x = 0; at.y -= 0.4; }
    this.effects.glow(tint, at.x, at.y, at.z, 2, 0.45);
    this.effects.sparks(tint, at.x, at.y, at.z, 10, 4);
    this.effects.ring(tint, 0, 0.1, 0, 1.25, 0.5, { from: 0.4 });
  }

  // ---------- frame ----------

  draw(dt, view = null, events = []) {
    this.#keepUp(dt);
    this.time += dt;
    if (this.slowMo > 0) this.slowMo -= dt;
    const pace = this.slowMo > 0 ? dt * 0.35 : dt;
    if (this.mode === 'fight' && view) {
      this.#fight(view, dt, pace);
      events.forEach(e => this.#event(e));
      this.#camera(view, dt);
    } else if (this.mode === 'title') this.#title(dt);
    else if (this.mode === 'garage') this.#garage(dt);
    this.effects.update(pace);
    this.set?.animate(this.time);
    this.renderer.render(this.scene, this.camera);
  }

  #title(dt) {
    this.robos.forEach((r, i) => {
      r.root.position.set(i ? 2 : -2, 0, 0);
      r.root.rotation.y = i ? -0.5 : 0.5;
      animateRobo(r, { ...IDLE, look: Math.sin(this.time * 0.5 + i * 2) * 0.5 }, this.time + i * 1.3, dt);
    });
    const tall = this.camera.aspect < 1;
    const a = Math.sin(this.time * 0.16) * 0.28;
    const up = this.framing === 'up';
    const dist = tall ? 18 : up ? 11 : 8.4;
    const shift = tall || up ? 0 : -1.7;
    this.camera.position.set(Math.sin(a) * dist + shift, 2.5, Math.cos(a) * dist);
    this.camera.lookAt(shift, up ? (tall ? -1 : -1.3) : tall ? 0.2 : 1.35, 0);
    this.scene.fog.near = 45; this.scene.fog.far = 95;
  }

  #garage(dt) {
    const r = this.robos[0];
    r.root.rotation.y += dt * 0.5;
    animateRobo(r, IDLE, this.time, dt);
    // The part list covers the right (wide) or the bottom (tall); keep the robo clear of it.
    const tall = this.camera.aspect < 1;
    const w = window.innerWidth, dist = tall ? 9.6 : 4.9;
    const stats = window.innerHeight <= 460 ? 215 : Math.min(290, w * 0.3), list = Math.min(480, w / 2); // widths from style.css
    const middle = (stats + w - list) / w - 1; // of the gap between them, -1 to 1
    const x = tall ? 0 : -middle * Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect * dist;
    this.camera.position.set(x, tall ? 2 : 2.05, dist);
    this.camera.lookAt(x, tall ? -0.45 : 0.98, 0);
  }

  #fight(view, dt, pace) {
    view.robots.forEach((s, i) => {
      const robo = this.robos[i], f = s.flags, { effects } = this;
      const down = !!(f & (FLAG.DOWN | FLAG.DEAD)), grounded = !!(f & FLAG.GROUNDED);
      const hidden = f & FLAG.CLOAK && i !== this.local;

      // Tilt with movement. Speed comes from what was drawn, so it also works on a linked guest.
      const t = this.track[i] ??= { x: s.x, z: s.z, vx: 0, vz: 0, grounded, nextTrail: 0, nextArc: 0 };
      if (dt > 0) {
        const k = Math.min(1, dt * 14);
        t.vx += (clamp((s.x - t.x) / dt, -20, 20) - t.vx) * k; t.vz += (clamp((s.z - t.z) / dt, -20, 20) - t.vz) * k;
      }
      t.x = s.x; t.z = s.z;
      const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
      robo.root.position.set(s.x, s.y, s.z);
      robo.root.rotation.y = s.yaw;
      animateRobo(robo, {
        speed: s.speed, grounded, down, windup: !!(f & FLAG.WINDUP), recover: !!(f & FLAG.RECOVER), act: s.act,
        lunge: !!(f & FLAG.LUNGE), dash: !!(f & FLAG.DASH), firing: this.time - (robo.shotAt ?? -9) < 0.2,
        lean: -(t.vx * cos - t.vz * sin) * 0.022, pitch: (t.vx * sin + t.vz * cos) * 0.012,
        look: clamp(wrap(Math.atan2(s.lock.x - s.x, s.lock.z - s.z) - s.yaw), -1.2, 1.2),
      }, this.time, pace);

      let opacity = 1;
      if (f & FLAG.CLOAK) opacity = i === this.local ? 0.35 : 0.03;
      else if (f & FLAG.INVULN) opacity = Math.sin(this.time * 26) > 0 ? 0.95 : 0.5;
      setOpacity(robo, opacity);
      if (robo.halo) robo.halo.visible &&= !hidden;

      // Small signs of what a robo is going through
      if (grounded && !t.grounded && !hidden) {
        effects.ring('#fff5df', s.x, s.y, s.z, 1.3, 0.3, { from: 0.5, fade: 0.6 });
        effects.smoke('#d8c3a4', s.x, s.y + 0.1, s.z, 3, 0.7, 0.4, 0.25);
      }
      t.grounded = grounded;
      if (this.time > t.nextTrail && !hidden) {
        t.nextTrail = this.time + 0.035;
        if (f & (FLAG.DASH | FLAG.LUNGE)) effects.glow(this.looks[i].colors.primary, s.x, s.y + 0.85, s.z, 2, 0.26, 0.6);
        else if (f & FLAG.RECOVER) { effects.smoke('#ffffff', s.x - sin * 0.4, s.y + 1.2, s.z - cos * 0.4, 1, 0.6, 0.5, 0.3); t.nextTrail += 0.05; }
        else if (s.hp > 0 && s.hp < s.maxHp * 0.25) { effects.smoke('#2b2b33', s.x, s.y + 1.3, s.z, 1, 0.6, 0.8, 0.4); t.nextTrail += 0.14; }
      }
      if (down && this.time > t.nextArc) {
        t.nextArc = this.time + 0.1 + Math.random() * 0.12;
        effects.arcs(this.looks[i].parts.body.color, s.x, s.y + 0.35, s.z);
      }

      const lock = this.locks[i], lost = s.lock.kind === LOCK.LOST, mine = i === this.local;
      lock.visible = view.phase === 1 && s.hp > 0;
      lock.position.set(s.lock.x, s.lock.y + 0.08, s.lock.z);
      lock.ring.rotation.y = this.time * (mine ? 1.5 : -1.5);
      lock.ring.scale.setScalar(lost ? 1.6 : mine ? 1.2 : 1);
      lock.ring.material.opacity = (mine ? 0.95 : 0.45) * (lost ? 0.4 : 1);
      if (lock.pointer) {
        lock.pointer.position.y = 2.75 + Math.sin(this.time * 5) * 0.08;
        lock.pointer.rotation.y = this.time * 2;
        lock.pointer.material.opacity = lost ? 0 : 0.9;
      }

      const lane = this.lanes[i];
      lane.visible = view.phase === 1 && !!(f & (FLAG.WINDUP | FLAG.LUNGE));
      if (f & FLAG.WINDUP) { lane.position.set(s.x, s.y, s.z); lane.rotation.y = s.yaw; }
      if (lane.visible) {
        const fill = f & FLAG.LUNGE ? 1 : s.act;
        lane.fill.scale.set(1.75, 1, Math.max(0.01, LANE * fill));
        lane.edge.material.opacity = f & FLAG.LUNGE ? 1 - s.act : 0.75;
        lane.fill.material.opacity = f & FLAG.LUNGE ? 0.6 * (1 - s.act) : 0.3 + (fill > 0.8 ? 0.3 : 0);
      }
    });
    this.#objects(view);
  }

  // ---------- shots, bombs, pods ----------

  #objects(view) {
    const live = new Set();
    /** make() returns { obj, drop, ... }; the entry is kept until the snapshot no longer has it. */
    const get = (key, make) => {
      live.add(key);
      let t = this.things.get(key);
      if (!t) { t = make(); this.things.set(key, t); this.scene.add(t.obj); }
      return t;
    };
    const copyOf = template => { const obj = template.clone(); return { obj, drop: () => obj.removeFromParent() }; };

    for (const b of view.bullets) {
      const t = get(`s${b.id}`, () => {
        const made = copyOf(this.kits[b.owner].shot), o = view.robots[b.owner];
        made.at = V(o.x, o.y + 1.1, o.z);
        return made;
      });
      const next = V(b.x, b.y, b.z);
      if (next.distanceToSquared(t.at) > 1e-4) { t.obj.position.copy(t.at); t.obj.lookAt(next); t.at.copy(next); }
      t.obj.position.copy(next);
    }

    for (const b of view.bombs) {
      const { parts } = this.looks[b.owner], rival = b.owner !== this.local, kit = this.kits[b.owner];
      const { obj } = get(`b${b.id}`, () => { const made = copyOf(kit.bomb); made.obj.traverse(o => { o.castShadow = true; }); return made; });
      obj.position.set(b.x, b.y + 0.22, b.z);
      if (b.landed) { obj.rotation.set(0, this.time, 0); obj.scale.setScalar(1.1 + Math.sin(this.time * 34) * 0.1); } else obj.rotation.set(this.time * 7, this.time * 3, 0);
      // Blinks faster as it runs out
      kit.mats.bomb.emissiveIntensity = 0.25 + Math.max(0, Math.sin(this.time * (12 + b.fill * 34))) * 0.9 * b.fill;
      const zone = get(`w${b.id}`, () => this.#zone(rival ? RIVAL : parts.bomb.color));
      zone.obj.position.set(b.tx, b.ty + 0.05, b.tz);
      zone.set(parts.bomb.behavior.radius, b.fill, rival ? 1 : 0.65);
      zone.line.visible = !b.landed;
      zone.line.position.set(b.x - b.tx, 0, b.z - b.tz);
      zone.line.scale.y = Math.max(0.01, b.y - b.ty);
    }

    for (const p of view.pods) {
      const look = this.looks[p.owner], rival = p.owner !== this.local, { behavior } = look.parts.pod;
      if (p.type === 'decoy') {
        // A decoy is a full copy of its owner. The owner sees it tinted; the rival has to work it out.
        const t = get(`d${p.id}`, () => {
          const robo = buildRobo(look.parts, look.colors, look.emblem);
          robo.root.position.set(p.x, p.y, p.z);
          robo.root.rotation.y = this.robos[p.owner].root.rotation.y;
          if (!rival) setOpacity(robo, 0.5);
          return { obj: robo.root, robo, drop: () => disposeRobo(robo) };
        });
        animateRobo(t.robo, IDLE, this.time, 0.016);
        if (rival) continue;
      } else {
        const { obj } = get(`p${p.id}`, () => { const made = copyOf(this.kits[p.owner].pod); made.obj.scale.setScalar(1.35); return made; });
        obj.position.set(p.x, p.y + 0.09, p.z);
        obj.rotation.y = this.time * (p.type === 'mine' ? 0 : 2);
        this.kits[p.owner].mats.light.emissiveIntensity = !p.armed ? 0.3 : 1.2 + Math.sin(this.time * (p.type === 'mine' ? 14 : 6)) * 1.1;
      }
      const zone = get(`r${p.id}`, () => this.#zone(rival ? RIVAL : look.parts.pod.color, true));
      zone.obj.position.set(p.x, p.y + 0.04, p.z);
      // The ring empties like a clock as the pod runs out. A mine that is not armed yet stays dim.
      zone.life(p.life);
      zone.set(behavior.radius, 1, !p.armed ? 0.25 : p.life < 0.2 && Math.sin(this.time * 24) > 0 ? 0.3 : 0.9, p.type === 'mine' ? 0.16 : 0.09);
    }

    for (const [key, t] of this.things) if (!live.has(key)) { t.drop(); this.things.delete(key); }
  }

  /** A circle on the floor: the rim is the reach, the inside fills up as time runs out. */
  #zone(color, clock = false) {
    const make = extra => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, ...extra });
    const obj = new THREE.Group();
    const rim = new THREE.Mesh(clock ? this.shared.ring.clone() : this.shared.ring, make());
    const fill = new THREE.Mesh(this.shared.disc, make());
    const line = new THREE.Mesh(this.shared.line, make({ opacity: 0.5 }));
    line.visible = false;
    fill.position.y = -0.01;
    obj.add(rim, fill, line);
    const faces = rim.geometry.index.count;
    return {
      obj, line,
      set(radius, full, strength, tint = 0.3) {
        rim.scale.setScalar(radius); fill.scale.setScalar(Math.max(0.01, radius * full));
        rim.material.opacity = strength; fill.material.opacity = tint * strength;
      },
      life(share) { rim.geometry.setDrawRange(0, Math.ceil(share * faces / 6) * 6); },
      drop() { obj.removeFromParent(); if (clock) rim.geometry.dispose(); for (const m of [rim, fill, line]) m.material.dispose(); },
    };
  }

  // ---------- camera ----------

  #camera(view, dt) {
    const over = view.phase === 2 && view.winner < 2;
    const cast = over ? [view.robots[1 - view.winner]] : view.robots; // end on the robo that fell
    const points = cast.flatMap(r => [-0.9, 0.9].flatMap(dx => [{ x: r.x + dx, y: r.y, z: r.z + 0.5 }, { x: r.x + dx, y: r.y + 2.2, z: r.z - 0.3 }]));
    const { aspect } = this.camera, wide = aspect > 1;
    const [a, b] = view.robots;
    const apart = Math.hypot(a.x - b.x, a.z - b.z);
    this.cam ??= { x: new Smooth(), up: new Smooth(), dist: new Smooth(), pitch: new Smooth() };
    const { cam } = this;
    const wantPitch = over ? 0.55 : 0.74 + clamp((apart - 5) / 20, 0, 1) * 0.2;
    if (this.snapCamera) cam.pitch.snap(wantPitch);
    const pitch = cam.pitch.to(wantPitch, 0.7, dt);
    // Thumbs cover the lower corners, bars the top edge.
    const margins = this.roomy ? { side: wide ? 0.68 : 0.8, top: 0.66, bottom: wide ? 0.62 : 0.3 } : { side: 0.82, top: 0.66, bottom: 0.76 };
    const want = frameAll(points, { pitch, tan: Math.tan((this.camera.fov * Math.PI) / 360), aspect, margins, min: over ? 8 : 12, max: 80 });
    if (this.snapCamera) for (const k of ['x', 'up', 'dist']) cam[k].snap(want[k] + (k === 'dist' ? 9 : 0)); // glide in during the countdown
    this.snapCamera = false;
    cam.x.to(want.x, over ? 0.6 : 0.3, dt);
    cam.up.to(want.up, over ? 0.6 : 0.3, dt);
    // Back off quickly so nobody leaves the picture; close in slowly so it does not pump.
    cam.dist.to(want.dist, over ? 0.8 : want.dist > cam.dist.value ? 0.28 : 0.95, dt);
    const { eye, look } = placeCamera({ x: cam.x.value, up: cam.up.value, dist: cam.dist.value }, pitch);
    this.camera.position.set(eye.x, eye.y, eye.z);
    this.camera.lookAt(look.x, look.y, look.z);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 1.9);
      const s = this.shake * this.shake * (this.calm ? 0.1 : 0.55);
      this.camera.position.x += Math.sin(this.time * 71) * s;
      this.camera.position.y += Math.sin(this.time * 83) * s;
    }
    this.scene.fog.near = cam.dist.value + 25;
    this.scene.fog.far = cam.dist.value + 80;

    // Fade cover that stands between the camera and either robo.
    const covers = this.set.covers, hidden = new Set();
    this.camera.updateMatrixWorld();
    for (const r of view.robots) {
      const dir = V(r.x, r.y + 0.9, r.z).sub(this.camera.position);
      this.ray.far = dir.length();
      this.ray.set(this.camera.position, dir.normalize());
      for (const hit of this.ray.intersectObjects(covers.map(c => c.proxy), false)) hidden.add(hit.object);
    }
    for (const c of covers) {
      const fade = c.fade + ((hidden.has(c.proxy) ? 0.24 : 1) - c.fade) * Math.min(1, dt * 10);
      if (Math.abs(fade - c.fade) < 1e-4) continue;
      c.fade = fade;
      for (const m of c.materials) {
        m.opacity = fade;
        const see = m.userData.glass || fade < 0.98;
        if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true; }
      }
    }
  }

  // ---------- events ----------

  #bump(amount) { this.shake = Math.max(this.shake, amount); }

  #event(e) {
    const look = this.looks[e.who], robo = this.robos[e.who], { x, y, z } = e, fx = this.effects;
    if (!robo) return;
    const { primary } = look.colors;
    switch (e.type) {
      case EVENT.SHOT: {
        robo.shotAt = this.time;
        robo.kick = 1;
        robo.root.updateMatrixWorld(true);
        const m = robo.muzzle.getWorldPosition(V(0, 0, 0));
        fx.muzzle(look.parts.gun.color, m.x, m.y, m.z, clamp((look.parts.gun.behavior.damage * look.parts.gun.behavior.pellets) / 70, 0.5, 1.3));
        break;
      }
      case EVENT.HIT: {
        robo.flash = clamp(0.65 + e.value / 200, 0, 1);
        const from = this.robos[1 - e.who].root.position;
        const away = V(x - from.x, 0, z - from.z).normalize();
        const n = Math.round(clamp(4 + e.value / 9, 4, 16));
        fx.sparks('#ffd9a0', x, y, z, n, 7 + e.value / 25, away);
        fx.glow('#fff2d8', x, y, z, 0.8 + e.value / 90, 0.12);
        if (e.value > 60) fx.chips(primary, x, y, z, 5, 6);
        this.#bump(clamp(0.16 + e.value / 220, 0, 0.7));
        break;
      }
      case EVENT.BLAST: {
        const r = e.value / 100;
        fx.glow('#ffffff', x, y + 0.5, z, r * 1.7, 0.12);
        fx.glow('#ff9a3c', x, y + 0.6, z, r * 2.6, 0.4);
        fx.ring('#fff0d0', x, y, z, r, 0.32);
        fx.ring('#ff9a3c', x, y, z, r * 1.15, 0.5, { kind: 'thin' });
        fx.sparks('#ffb24d', x, y + 0.3, z, 14, 11 + r);
        fx.smoke('#5a4a44', x, y + 0.3, z, 6, r * 0.8, 0.9, 0.42);
        fx.scorch(x, y, z, r * 0.6);
        fx.light('#ffab5c', x, y + 1.2, z, 60);
        this.#bump(0.4 + r * 0.08);
        break;
      }
      case EVENT.SPARK: fx.sparks(look.parts.gun.color, x, y, z, 3, 5); fx.glow(look.parts.gun.color, x, y, z, 0.6, 0.12); break;
      case EVENT.DASH: fx.ring(primary, x, y - 0.9, z, 1.5, 0.3, { from: 0.5 }); fx.glow(primary, x, y, z, 2.2, 0.25, 0.7); break;
      case EVENT.JUMP: fx.ring('#ffffff', x, y, z, 1.1, 0.26, { from: 0.4, fade: 0.7 }); fx.smoke('#d8c3a4', x, y + 0.1, z, 2, 0.6, 0.35, 0.22); break;
      case EVENT.THROW: fx.glow(look.parts.bomb.color, x, y + 0.4, z, 1.1, 0.16); break;
      case EVENT.POD: fx.ring(look.parts.pod.color, x, y, z, 1.4, 0.4, { from: 0.2 }); break;
      case EVENT.WINDUP: fx.ring(e.who === this.local ? '#caffea' : RIVAL, x, y, z, 0.7, TUNE.charge.windup, { from: 2.6 }); break;
      case EVENT.CHARGE:
        fx.glow(primary, x, y, z, 3, 0.25);
        fx.ring('#ffffff', x, y - 0.9, z, 2, 0.3, { from: 0.6 });
        fx.smoke('#d8c3a4', x, y - 0.7, z, 5, 1, 0.5, 0.3);
        break;
      case EVENT.SLAM:
        fx.glow('#ffffff', x, y, z, 3.4, 0.16);
        fx.glow(primary, x, y, z, 5, 0.4);
        fx.ring('#ffffff', x, y - 1, z, 3.2, 0.4, { from: 0.4 });
        fx.sparks('#fff2c4', x, y, z, 16, 13);
        fx.light('#ffffff', x, y + 0.6, z, 50);
        this.#bump(0.8);
        break;
      case EVENT.FLOORED:
        fx.ring('#ffffff', x, y, z, 2.6, 0.45, { from: 0.5 });
        fx.smoke('#d8c3a4', x, y + 0.2, z, 7, 1.3, 0.7, 0.35);
        fx.chips(primary, x, y + 0.9, z, 9, 7);
        fx.arcs(look.parts.body.color, x, y + 0.6, z, 5);
        this.#bump(0.55);
        break;
      case EVENT.REBOOT:
        fx.beam(look.parts.body.color, x, y, z, 1, 5, 0.75);
        fx.ring(look.parts.body.color, x, y, z, 2.4, 0.6, { from: 0.4 });
        fx.ring('#ffffff', x, y + 0.9, z, 1.3, 0.45, { kind: 'thin', from: 0.3 });
        fx.light(look.parts.body.color, x, y + 1, z, 30);
        break;
      case EVENT.KO:
        fx.glow('#ffffff', x, y + 1, z, 8, 0.3);
        fx.glow(primary, x, y + 1, z, 7, 0.8);
        fx.ring('#ffffff', x, y, z, 7, 0.7, { from: 0.4 });
        fx.ring(primary, x, y, z, 5, 0.9, { from: 0.2 });
        fx.chips(primary, x, y + 1, z, 22, 12);
        fx.sparks('#ffd9a0', x, y + 1, z, 24, 15);
        fx.smoke('#3a3238', x, y + 0.6, z, 9, 1.9, 1.3, 0.5);
        fx.scorch(x, y, z, 1.7);
        fx.light('#ffffff', x, y + 1.5, z, 90);
        this.slowMo = 1.1;
        this.#bump(1);
        break;
      default:
    }
  }
}
