// Short-lived sparks, glows, rings and smoke. Everything here is decoration.
import * as THREE from './vendor/three.module.js';
import { glowTexture } from './geo.js';

const LIMIT = 170;
const { random, PI } = Math;

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.live = [];
    this.geo = {
      ring: new THREE.RingGeometry(0.9, 1, 56).rotateX(-PI / 2),
      thin: new THREE.RingGeometry(0.965, 1, 56).rotateX(-PI / 2),
      disc: new THREE.CircleGeometry(1, 40).rotateX(-PI / 2),
      spark: new THREE.BoxGeometry(0.05, 0.05, 1).translate(0, 0, -0.5),
      shard: new THREE.TetrahedronGeometry(0.13),
      bolt: new THREE.BoxGeometry(0.035, 1, 0.035).translate(0, 0.5, 0),
      tube: new THREE.CylinderGeometry(1, 1, 1, 32, 1, true).translate(0, 0.5, 0),
    };
    // One light that jumps to the latest bang. Always in the scene: adding lights later recompiles every material.
    this.lamp = new THREE.PointLight('#ffffff', 0, 14, 1.6);
    scene.add(this.lamp);
  }

  clear() {
    for (const e of this.live) this.#end(e);
    this.live = [];
    this.lamp.intensity = 0;
  }
  #end(e) { e.obj.removeFromParent(); e.obj.material.dispose(); }

  #push(obj, x, y, z, life, update) {
    if (this.live.length >= LIMIT) this.#end(this.live.shift());
    obj.position.set(x, y, z);
    this.scene.add(obj);
    this.live.push({ obj, life, age: 0, update });
    update(obj, 0);
  }

  update(dt) {
    this.lamp.intensity *= Math.exp(-dt * 11);
    this.live = this.live.filter(e => {
      e.age += dt;
      if (e.age >= e.life) { this.#end(e); return false; }
      e.update(e.obj, e.age / e.life);
      return true;
    });
  }

  light(color, x, y, z, power) {
    if (power < this.lamp.intensity) return;
    this.lamp.color.set(color); this.lamp.intensity = power; this.lamp.position.set(x, y, z);
  }

  glow(color, x, y, z, size, life, opacity = 1) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.#push(s, x, y, z, life, (o, t) => { o.scale.setScalar(size * (0.65 + t * 0.35)); o.material.opacity = opacity * (1 - t) ** 1.5; });
  }

  #flat(kind, color, extra) {
    return new THREE.Mesh(this.geo[kind], new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...extra }));
  }

  ring(color, x, y, z, size, life, { kind = 'ring', from = 0, fade = 1 } = {}) {
    this.#push(this.#flat(kind, color), x, y + 0.07, z, life, (o, t) => {
      o.scale.setScalar(Math.max(0.01, from + (size - from) * (1 - (1 - t) ** 2.4))); o.material.opacity = fade * (1 - t);
    });
  }

  scorch(x, y, z, size) {
    const s = this.#flat('disc', '#1a0d05', { opacity: 0.4 });
    this.#push(s, x, y + 0.02, z, 3.5, (o, t) => { o.scale.setScalar(size); o.material.opacity = 0.34 * (1 - t ** 3); });
  }

  /** Streaks that fly out, fall and shrink. dir narrows the spray. */
  sparks(color, x, y, z, count, speed, dir = null) {
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(random() - 0.5, random() * 0.7 - 0.05, random() - 0.5).normalize();
      if (dir) v.addScaledVector(dir, 1.3).normalize();
      v.multiplyScalar(speed * (0.45 + random() * 0.8));
      const m = this.#flat('spark', color, { blending: THREE.AdditiveBlending });
      const next = new THREE.Vector3();
      const life = 0.22 + random() * 0.24;
      this.#push(m, x, y, z, life, (o, t) => {
        const s = t * life;
        const vy = v.y - 22 * s;
        o.position.set(x + v.x * s, Math.max(0.04, y + v.y * s - 11 * s * s), z + v.z * s);
        o.lookAt(next.set(o.position.x + v.x, o.position.y + vy, o.position.z + v.z));
        o.scale.set(1 - t, 1 - t, Math.hypot(v.x, vy, v.z) * 0.045 * (1 - t * 0.6));
        o.material.opacity = 1 - t * t;
      });
    }
  }

  /** Solid chips that tumble: armor coming off. */
  chips(color, x, y, z, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = random() * PI * 2, vy = speed * (0.4 + random() * 0.6), r = speed * (0.25 + random() * 0.5), life = 0.6 + random() * 0.4;
      const spin = random() * 14, size = 0.6 + random() * 0.9;
      this.#push(new THREE.Mesh(this.geo.shard, new THREE.MeshStandardMaterial({ color, roughness: 0.4 })), x, y, z, life, (o, t) => {
        const s = t * life;
        o.position.set(x + Math.cos(a) * r * s, Math.max(0.07, y + vy * s - 11 * s * s), z + Math.sin(a) * r * s);
        o.rotation.set(spin * s, spin * s * 0.7, 0);
        o.scale.setScalar(size * (t < 0.7 ? 1 : (1 - t) / 0.3));
      });
    }
  }

  smoke(color, x, y, z, count, size, life = 0.7, opacity = 0.34) {
    for (let i = 0; i < count; i++) {
      const a = random() * PI * 2, r = size * 0.35 * random(), up = 0.5 + random() * 0.9;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, depthWrite: false }));
      this.#push(s, x, y, z, life * (0.7 + random() * 0.6), (o, t) => {
        o.position.set(x + Math.cos(a) * (r + t * size * 0.5), y + t * up, z + Math.sin(a) * (r + t * size * 0.5));
        o.scale.setScalar(size * (0.5 + t)); o.material.opacity = opacity * (1 - t);
      });
    }
  }

  /** Jagged arcs crawling over a robo that lost power. */
  arcs(color, x, y, z, count = 2) {
    for (let i = 0; i < count; i++) {
      const m = this.#flat('bolt', color, { blending: THREE.AdditiveBlending });
      m.rotation.set(random() * PI, random() * PI, random() * PI);
      this.#push(m, x + (random() - 0.5) * 1.2, y + random() * 0.4, z + (random() - 0.5) * 1.2, 0.09 + random() * 0.08, (o, t) => {
        o.scale.set(1, 0.35 + random() * 0.6, 1); o.material.opacity = 1 - t;
      });
    }
  }

  /** A column of light: a robo coming back online. */
  beam(color, x, y, z, radius, height, life) {
    this.#push(this.#flat('tube', color, { blending: THREE.AdditiveBlending }), x, y, z, life, (o, t) => {
      o.scale.set(radius * (1 - t * 0.25), height * Math.min(1, t * 5), radius * (1 - t * 0.25)); o.material.opacity = 0.42 * (1 - t);
    });
  }

  /** Two crossed flares at a barrel. */
  muzzle(color, x, y, z, size) {
    this.glow('#ffffff', x, y, z, size * 0.7, 0.07);
    this.glow(color, x, y, z, size * 1.7, 0.12, 0.9);
    this.light(color, x, y, z, 14 * size);
  }
}
