// Three.js stage. Draws snapshots; knows nothing about rules, input or networking.
import * as THREE from './vendor/three.module.js';
import { EVENT, FLAG, LOCK } from './sim.js';
import { animateRobo, buildRobo, disposeRobo, podGeometry, setOpacity } from './robo-model.js';

const IDLE = { speed: 0, grounded: true };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Stage {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
    this.look = V(0, 1, 0);
    this.scene.add(new THREE.HemisphereLight('#dfe8ff', '#7a5a46', 1.5));
    this.sun = new THREE.DirectionalLight('#fff1dc', 2.6);
    this.sun.position.set(-12, 24, 14);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun);
    this.robos = [];
    this.things = new Map();
    this.effects = [];
    this.time = 0;
    this.shake = 0;
    this.roomy = false;    // pull back so thumbs on the screen do not cover the fight
    this.ray = new THREE.Raycaster();
    this.shared = {
      bullet: new THREE.SphereGeometry(0.17, 10, 8),
      bomb: new THREE.IcosahedronGeometry(0.3, 1),
      ring: new THREE.RingGeometry(0.94, 1, 48).rotateX(-Math.PI / 2),
      lock: new THREE.RingGeometry(0.82, 1, 4).rotateZ(Math.PI / 4).rotateX(-Math.PI / 2),
      ball: new THREE.SphereGeometry(1, 20, 14),
      shard: new THREE.TetrahedronGeometry(0.12),
    };
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------- arena ----------

  setArena(arena) {
    if (this.arena === arena) return;
    if (this.arenaGroup) {
      this.arenaGroup.removeFromParent();
      this.arenaGroup.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); });
    }
    this.arena = arena;
    this.arenaGroup = new THREE.Group();
    this.scene.add(this.arenaGroup);
    this.covers = [];
    const { floor, wall, accent, background } = arena.theme;
    const [w, d] = arena.size;
    this.scene.background = new THREE.Color(background);
    this.scene.fog = new THREE.Fog(background, 45, 95);
    const box = (bw, bh, bd, color, x, y, z, shadow = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), new THREE.MeshStandardMaterial({ color, roughness: 0.75 }));
      m.position.set(x, y, z);
      m.castShadow = shadow; m.receiveShadow = true;
      this.arenaGroup.add(m);
      return m;
    };

    box(w + 1, 0.6, d + 1, floor, 0, -0.3, 0, false);
    // Plank seams and a centre line, so speed reads against the floor
    const seam = new THREE.Color(floor).multiplyScalar(0.82);
    for (let z = -d / 2 + 2; z < d / 2; z += 2) box(w, 0.012, 0.05, seam, 0, 0.004, z, false);
    const mark = new THREE.Mesh(new THREE.RingGeometry(2.85, 3, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: accent }));
    mark.position.y = 0.02;
    this.arenaGroup.add(mark);

    // Rim: low at the front so it never hides the fight
    const t = 0.5;
    box(w + t * 2, 0.35, t, wall, 0, 0.17, d / 2 + t / 2);
    box(t, 0.9, d, wall, -w / 2 - t / 2, 0.45, 0);
    box(t, 0.9, d, wall, w / 2 + t / 2, 0.45, 0);
    box(w + t * 2, 0.06, 0.12, accent, 0, 0.38, d / 2 + t / 2, false);

    // Cube shelf along the back, with made-up gadgets in the cubbies
    const cell = 4.4, cols = Math.max(4, Math.floor((w + 2) / cell)), rows = 2, depth = 3;
    const left = -(cols * cell) / 2, backZ = -d / 2 - depth / 2 - 0.1;
    box(cols * cell + 0.4, rows * cell + 0.4, 0.2, new THREE.Color(wall).multiplyScalar(0.55), 0, (rows * cell) / 2, backZ - depth / 2, false);
    for (let c = 0; c <= cols; c++) box(0.4, rows * cell + 0.4, depth, wall, left + c * cell, (rows * cell) / 2, backZ);
    for (let r = 0; r <= rows; r++) box(cols * cell + 0.4, 0.4, depth, wall, 0, r * cell, backZ);
    const tints = [accent, '#5a6a86', '#d9d4c7', '#7d5bb0', '#3f7f83', '#c4574a'];
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const x = left + (c + 0.5) * cell, y = r * cell + 0.2, k = (c * 3 + r * 5) % 4, tint = tints[(c * 2 + r) % tints.length];
      if (k === 0) { box(2.8, 0.7, 1.8, tint, x, y + 0.35, backZ); box(1.6, 0.12, 0.1, '#20242e', x, y + 0.4, backZ + 0.92); }
      else if (k === 1) for (let i = 0; i < 5; i++) box(0.38, 2.5 + (i % 3) * 0.25, 1.9, tints[(i + c) % tints.length], x - 1.2 + i * 0.46, y + 1.25 + (i % 3) * 0.12, backZ);
      else if (k === 2) { box(1.2, 2.9, 1.9, '#e9e6df', x - 0.5, y + 1.45, backZ); box(0.08, 2.3, 0.05, tint, x - 0.5, y + 1.45, backZ + 0.98); box(1.1, 0.3, 0.8, '#2a2e39', x + 1, y + 0.15, backZ + 0.3); }
      else { box(2.4, 1.7, 1.2, '#2a2e39', x, y + 1, backZ); box(2, 1.3, 0.06, tint, x, y + 1.02, backZ + 0.62); }
    }

    for (const cover of arena.walls) {
      const m = box(cover.w, cover.h, cover.d, wall, cover.x, cover.h / 2, cover.z);
      // Accent goes on the edge only: a big accent-colored top would hide a robo of that color.
      const edge = box(cover.w + 0.06, 0.14, cover.d + 0.06, accent, cover.x, cover.h - 0.1, cover.z);
      const parts = [m, edge];
      if (cover.h > 2 && cover.w > 2) {
        // Recessed cubby face toward the camera
        parts.push(box(cover.w - 0.7, cover.h - 0.9, 0.06, new THREE.Color(wall).multiplyScalar(0.5), cover.x, cover.h / 2 - 0.05, cover.z + cover.d / 2 + 0.01, false));
        parts.push(box(cover.w - 1.5, 0.5, 0.3, tints[1 + (this.covers.length % 5)], cover.x, 0.7, cover.z + cover.d / 2 + 0.12, false));
      }
      m.userData.parts = parts;
      this.covers.push(m);
    }
    const s = this.sun.shadow.camera, reach = Math.max(w, d) / 2 + 4;
    s.left = s.bottom = -reach; s.right = s.top = reach; s.far = 70;
    s.updateProjectionMatrix();
  }

  // ---------- modes ----------

  clearFight() {
    this.robos.forEach(disposeRobo);
    this.robos = [];
    for (const o of this.things.values()) this.#drop(o);
    this.things.clear();
    for (const e of this.effects) this.#drop(e.mesh);
    this.effects = [];
    this.locks?.forEach(l => this.#drop(l));
    this.locks = null;
    if (this.pedestal) this.pedestal.visible = false;
    if (this.arenaGroup) this.arenaGroup.visible = true;
  }

  #drop(mesh) { mesh.removeFromParent(); if (mesh.userData.ownGeometry) mesh.geometry.dispose(); mesh.material.dispose(); }

  /** looks: two of { parts, colors } */
  startFight(arena, looks, localIndex) {
    this.clearFight();
    this.setArena(arena);
    this.#showCovers(true);
    this.mode = 'fight';
    this.local = localIndex;
    this.looks = looks;
    this.robos = looks.map(l => {
      const robo = buildRobo(l.parts, l.colors);
      this.scene.add(robo.root);
      return robo;
    });
    this.locks = [0, 1].map(i => {
      const m = new THREE.Mesh(this.shared.lock, new THREE.MeshBasicMaterial({
        color: i === localIndex ? '#ffffff' : '#ff4d4d', transparent: true, opacity: i === localIndex ? 0.95 : 0.45, depthTest: false }));
      m.renderOrder = 5;
      this.scene.add(m);
      return m;
    });
    this.snapCamera = true;
  }

  #showCovers(on) { for (const c of this.covers) for (const p of c.userData.parts) p.visible = on; }

  /** framing: 'side' leaves room for a menu on the left, 'up' for a panel along the bottom */
  startTitle(arena, looks, framing = 'side') {
    this.startFight(arena, looks, 0);
    this.locks.forEach(l => { l.visible = false; });
    this.#showCovers(false);
    this.mode = 'title';
    this.framing = framing;
  }

  /** Shows one robo on a turntable. */
  startGarage(arena, look) {
    this.clearFight();
    this.setArena(arena);
    this.mode = 'garage';
    if (!this.pedestal) {
      this.pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.12, 0.3, 40), new THREE.MeshStandardMaterial({ color: '#e8e2d4', roughness: 0.6 }));
      this.pedestal.receiveShadow = true;
      this.scene.add(this.pedestal);
    }
    this.pedestal.visible = true;
    this.arenaGroup.visible = false;
    this.showBuild(look);
  }

  showBuild(look) {
    const old = this.robos[0];
    const robo = buildRobo(look.parts, look.colors);
    robo.root.rotation.y = old ? old.root.rotation.y : 0.5;
    if (old) disposeRobo(old);
    this.robos = [robo];
    robo.root.position.y = 0.15;
    this.scene.add(robo.root);
  }

  // ---------- frame ----------

  draw(dt, view = null, events = []) {
    this.time += dt;
    if (this.mode === 'fight' && view) {
      events.forEach(e => this.#event(e));
      this.#fight(view, dt);
    } else if (this.mode === 'title') this.#title(dt);
    else if (this.mode === 'garage') this.#garage(dt);
    this.#effects(dt);
    this.renderer.render(this.scene, this.camera);
  }

  #title(dt) {
    this.robos.forEach((r, i) => {
      r.root.position.set(i ? 2.1 : -2.1, 0, 0);
      r.root.rotation.y = i ? -0.55 : 0.55;
      animateRobo(r, IDLE, this.time + i * 1.3, dt);
    });
    const tall = this.camera.aspect < 1;
    const a = Math.sin(this.time * 0.16) * 0.28;
    const up = this.framing === 'up';
    const dist = tall ? 18 : up ? 12 : 9.5;
    const shift = tall || up ? 0 : -1.9;
    this.camera.position.set(Math.sin(a) * dist + shift, 2.6, Math.cos(a) * dist);
    this.camera.lookAt(shift, up ? (tall ? -1 : -1.4) : tall ? 0.2 : 1.7, 0);
  }

  #garage(dt) {
    const r = this.robos[0];
    r.root.rotation.y += dt * 0.55;
    animateRobo(r, IDLE, this.time, dt);
    // The part list covers the right (wide) or the bottom (tall); keep the robo clear of it.
    const tall = this.camera.aspect < 1;
    this.camera.position.set(tall ? 0 : 1.15, tall ? 1.6 : 1.9, tall ? 9.6 : 5);
    this.camera.lookAt(tall ? 0 : 1.15, tall ? -0.45 : 0.95, 0);
  }

  #fight(view, dt) {
    view.robots.forEach((s, i) => {
      const robo = this.robos[i], f = s.flags;
      robo.root.position.set(s.x, s.y, s.z);
      robo.root.rotation.y = s.yaw;
      animateRobo(robo, {
        speed: s.speed, grounded: !!(f & FLAG.GROUNDED), down: !!(f & (FLAG.DOWN | FLAG.DEAD)), windup: !!(f & FLAG.WINDUP),
        lunge: !!(f & FLAG.LUNGE), dash: !!(f & FLAG.DASH), firing: this.time - (robo.shotAt ?? -9) < 0.2,
      }, this.time, dt);
      let opacity = 1;
      if (f & FLAG.CLOAK) opacity = i === this.local ? 0.35 : 0.04;
      else if (f & FLAG.INVULN) opacity = Math.sin(this.time * 30) > 0 ? 0.9 : 0.4;
      setOpacity(robo, opacity);
      robo.glow.emissiveIntensity = f & FLAG.WINDUP ? 6 : 1.6;

      const lock = this.locks[i];
      lock.visible = view.phase === 1;
      lock.position.set(s.lock.x, s.lock.y + 0.06, s.lock.z);
      lock.rotation.y = this.time * (i ? -1.5 : 1.5);
      lock.scale.setScalar(s.lock.kind === LOCK.LOST ? 1.5 : 1.15 - i * 0.2);
      lock.material.opacity = (i === this.local ? 0.95 : 0.4) * (s.lock.kind === LOCK.LOST ? 0.4 : 1);
    });
    this.#objects(view);
    this.#camera(view, dt);
  }

  #objects(view) {
    const live = new Set();
    const get = (key, make) => {
      live.add(key);
      let o = this.things.get(key);
      if (!o) { o = make(); this.things.set(key, o); this.scene.add(o); }
      return o;
    };
    const color = (owner, slot) => this.looks[owner].parts[slot].color;
    for (const b of view.bullets) {
      get(`s${b.id}`, () => new THREE.Mesh(this.shared.bullet, new THREE.MeshBasicMaterial({ color: new THREE.Color(color(b.owner, 'gun')).multiplyScalar(1.5) })))
        .position.set(b.x, b.y, b.z);
    }
    for (const b of view.bombs) {
      const radius = this.looks[b.owner].parts.bomb.behavior.radius;
      const o = get(`b${b.id}`, () => {
        const m = new THREE.Mesh(this.shared.bomb, new THREE.MeshStandardMaterial({ color: color(b.owner, 'bomb'), emissive: color(b.owner, 'bomb') }));
        m.castShadow = true;
        return m;
      });
      o.position.set(b.x, b.y + 0.15, b.z);
      o.rotation.set(this.time * 6, this.time * 4, 0);
      o.material.emissiveIntensity = b.landed ? 0.8 + Math.sin(this.time * 30) * 0.7 : 0.3;
      const ring = get(`w${b.id}`, () => this.#ring(color(b.owner, 'bomb')));
      ring.position.set(b.tx, 0.05, b.tz);
      ring.scale.setScalar(radius);
      ring.material.opacity = b.landed ? 1 : 0.55;
    }
    for (const p of view.pods) {
      const part = this.looks[p.owner].parts.pod;
      if (p.type === 'decoy') {
        // A decoy is a full copy of its owner. The owner sees it tinted; the rival has to work it out.
        const key = `d${p.id}`;
        live.add(key);
        if (!this.things.has(key)) {
          const look = this.looks[p.owner];
          const copy = buildRobo(look.parts, look.colors);
          copy.root.position.set(p.x, p.y, p.z);
          copy.root.rotation.y = this.robos[p.owner].root.rotation.y;
          if (p.owner === this.local) setOpacity(copy, 0.5);
          copy.root.userData.robo = copy;
          this.scene.add(copy.root);
          this.things.set(key, copy.root);
        }
        animateRobo(this.things.get(key).userData.robo, IDLE, this.time, 0.016);
        continue;
      }
      const o = get(`p${p.id}`, () => {
        const m = new THREE.Mesh(podGeometry(p.type, 1.3), new THREE.MeshStandardMaterial({ color: part.color, emissive: part.color }));
        m.userData.ownGeometry = true;
        return m;
      });
      o.position.set(p.x, p.y + 0.15, p.z);
      o.rotation.y = this.time * 2;
      o.material.emissiveIntensity = 0.5 + Math.sin(this.time * 8) * 0.4;
      const ring = get(`r${p.id}`, () => this.#ring(part.color));
      ring.position.set(p.x, p.y + 0.04, p.z);
      ring.scale.setScalar(part.behavior.radius);
      ring.material.opacity = 0.6;
    }
    for (const [key, o] of this.things) {
      if (live.has(key)) continue;
      if (o.userData.robo) disposeRobo(o.userData.robo); else this.#drop(o);
      this.things.delete(key);
    }
  }

  #ring(color) {
    return new THREE.Mesh(this.shared.ring, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
  }

  #camera(view, dt) {
    const [a, b] = view.robots;
    const mid = V((a.x + b.x) / 2, (a.y + b.y) / 4 + 0.8, (a.z + b.z) / 2);
    // Fit both robos: width matters more the narrower the screen is.
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const needX = (Math.abs(a.x - b.x) / 2 + 2.3) / (tan * this.camera.aspect);
    const needZ = (Math.abs(a.z - b.z) / 2 * 0.8 + 3.6) / tan;
    const dist = Math.min(80, Math.max(12, needX, needZ) * (this.roomy && this.camera.aspect > 1 ? 1.25 : 1));
    const pitch = 0.88;
    const want = V(mid.x * 0.92, mid.y + Math.sin(pitch) * dist, mid.z + Math.cos(pitch) * dist);
    const k = this.snapCamera ? 1 : 1 - Math.exp(-dt * 5);
    this.snapCamera = false;
    this.camera.position.lerp(want, k);
    this.look.lerp(mid, k);
    this.camera.lookAt(this.look);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 1.8);
      const s = this.shake * this.shake * 0.7;
      this.camera.position.x += Math.sin(this.time * 71) * s;
      this.camera.position.y += Math.sin(this.time * 83) * s;
    }
    this.scene.fog.near = dist + 25;
    this.scene.fog.far = dist + 75;

    // Fade cover that stands between the camera and either robo.
    const hidden = new Set();
    this.camera.updateMatrixWorld();
    for (const r of view.robots) {
      const target = V(r.x, r.y + 0.9, r.z);
      const dir = target.clone().sub(this.camera.position);
      this.ray.far = dir.length();
      this.ray.set(this.camera.position, dir.normalize());
      for (const hit of this.ray.intersectObjects(this.covers, false)) hidden.add(hit.object);
    }
    for (const c of this.covers) {
      const goal = hidden.has(c) ? 0.28 : 1;
      for (const { material: m } of c.userData.parts) {
        m.opacity += (goal - m.opacity) * Math.min(1, dt * 10);
        const see = m.opacity < 0.98;
        if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true; }
      }
    }
  }

  // ---------- effects ----------

  #spawn(geometry, color, x, y, z, life, update) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.effects.push({ mesh, life, age: 0, update });
    update(mesh, 0);
  }

  #shards(color, x, y, z, count, speed) {
    for (let i = 0; i < count; i++) {
      const v = V(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.5 + Math.random()));
      this.#spawn(this.shared.shard, color, x, y, z, 0.35 + Math.random() * 0.2, (m, t) => {
        const s = t * 0.5;
        m.position.set(x + v.x * s, Math.max(0.05, y + v.y * s - 9 * s * s), z + v.z * s);
        m.rotation.set(t * 9, t * 7, 0);
        m.scale.setScalar(1 - t * 0.8);
      });
    }
  }

  #event(e) {
    const look = this.looks[e.who], { x, y, z } = e;
    const puff = (color, size, life = 0.3) => this.#spawn(this.shared.ball, color, x, y, z, life, (m, t) => {
      m.scale.setScalar(size * (0.3 + t * 0.7)); m.material.opacity = 0.7 * (1 - t);
    });
    const ripple = (color, size, life = 0.4) => this.#spawn(this.shared.ring, color, x, y + 0.08, z, life, (m, t) => {
      m.scale.setScalar(Math.max(0.01, size * Math.sqrt(t))); m.material.opacity = 1 - t;
    });
    switch (e.type) {
      case EVENT.SHOT: this.robos[e.who].shotAt = this.time; puff(look.parts.gun.color, 0.35, 0.1); break;
      case EVENT.HIT:
        this.#shards('#fff2c4', x, y, z, 6, 9);
        this.shake = Math.max(this.shake, Math.min(0.7, 0.2 + e.value / 220));
        break;
      case EVENT.BLAST: {
        const size = e.value / 100;
        puff('#ffd58a', size, 0.42); ripple('#ffffff', size, 0.4);
        this.#shards('#ffb24d', x, y + 0.3, z, 12, 13);
        this.shake = Math.max(this.shake, 0.6);
        break;
      }
      case EVENT.SPARK: this.#shards(look.parts.gun.color, x, y, z, 3, 5); break;
      case EVENT.DASH: case EVENT.CHARGE: puff(look.colors.primary, 0.9, 0.28); break;
      case EVENT.JUMP: ripple('#ffffff', 0.9, 0.25); break;
      case EVENT.FLOORED: ripple('#ffffff', 2.2, 0.4); break;
      case EVENT.REBOOT: ripple(look.colors.primary, 2, 0.6); break;
      case EVENT.KO:
        puff('#ffffff', 3, 0.7); ripple(look.colors.primary, 6, 0.9);
        this.#shards(look.colors.primary, x, y + 1, z, 26, 16);
        this.shake = 1;
        break;
      default:
    }
  }

  #effects(dt) {
    this.effects = this.effects.filter(e => {
      e.age += dt;
      if (e.age >= e.life) { this.#drop(e.mesh); return false; }
      e.update(e.mesh, e.age / e.life);
      return true;
    });
  }
}
