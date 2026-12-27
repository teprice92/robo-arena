// Keyboard, gamepad and touch, merged into one { mx, mz, buttons } for the engine.
import { BTN } from '../engine/sim.js';
import { h } from './dom.js';

const MOVE = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const KEYS = { Space: BTN.JUMP, KeyJ: BTN.FIRE, KeyK: BTN.BOMB, KeyL: BTN.POD, KeyI: BTN.CHARGE };
// Standard mapping: bottom, right, left, top face buttons, then bumpers and triggers.
const PAD = { 0: BTN.JUMP, 1: BTN.BOMB, 2: BTN.FIRE, 3: BTN.POD, 4: BTN.POD, 5: BTN.BOMB, 6: BTN.CHARGE, 7: BTN.FIRE };
const DEAD_ZONE = 0.22;

export const CONTROL_HELP = [
  ['Move', 'W A S D or arrows', 'Left stick'],
  ['Jump', 'Space', 'A / Cross'],
  ['Air dash or extra jump', 'Space in the air', 'A / Cross in the air'],
  ['Gun', 'J (hold)', 'X / Square or right trigger'],
  ['Bomb', 'K', 'B / Circle or right bumper'],
  ['Pod', 'L', 'Y / Triangle or left bumper'],
  ['Charge attack', 'I', 'Left trigger'],
  ['Menu', 'Esc', 'Start'],
  ['Full screen', 'F', 'On-screen button'],
];

export class Input {
  constructor() {
    this.keys = new Set();
    this.active = false;       // true during a fight: game keys are ours, not the page's
    this.touch = { mx: 0, mz: 0, buttons: 0 };
    this.padBefore = 0;
    this.repeatAt = 0;
    addEventListener('keydown', e => {
      if (!this.active || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code in MOVE || e.code in KEYS) { this.keys.add(e.code); e.preventDefault(); }
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => this.release());
  }

  release() { this.keys.clear(); this.touch = { mx: 0, mz: 0, buttons: 0 }; }

  #pads() {
    try { return [...(navigator.getGamepads?.() ?? [])].filter(p => p?.connected); } catch { return []; }
  }

  #stick(pad) {
    let x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0;
    const len = Math.hypot(x, y);
    if (len < DEAD_ZONE) x = y = 0;
    else { const k = Math.min(1, (len - DEAD_ZONE) / (1 - DEAD_ZONE)) / len; x *= k; y *= k; }
    const down = i => (pad.buttons[i]?.pressed ? 1 : 0);
    return [x + down(15) - down(14), y + down(13) - down(12)];
  }

  read() {
    let { mx, mz, buttons } = this.touch;
    for (const code of this.keys) {
      if (MOVE[code]) { mx += MOVE[code][0]; mz += MOVE[code][1]; } else buttons |= KEYS[code] ?? 0;
    }
    for (const pad of this.#pads()) {
      const [x, y] = this.#stick(pad);
      mx += x; mz += y;
      for (const [i, bit] of Object.entries(PAD)) if (pad.buttons[i]?.pressed || pad.buttons[i]?.value > 0.4) buttons |= bit;
    }
    const len = Math.hypot(mx, mz);
    return len > 1 ? { mx: mx / len, mz: mz / len, buttons } : { mx, mz, buttons };
  }

  /** Shakes the controller or phone when you are hit, where the device can. */
  rumble(damage) {
    const strength = Math.min(1, 0.25 + damage / 150), duration = 70 + Math.min(180, damage);
    try {
      for (const pad of this.#pads()) pad.vibrationActuator?.playEffect?.('dual-rumble', { duration, strongMagnitude: strength, weakMagnitude: strength * 0.6 })?.catch?.(() => {});
      if (document.body.classList.contains('has-touch') && damage >= 40) navigator.vibrate?.(Math.round(duration / 3));
    } catch { /* not supported here */ }
  }

  /** Gamepad presses for menus: { dx, dy, accept, back, start }. Call every frame. */
  menuPad(now) {
    let bits = 0, dx = 0, dy = 0;
    for (const pad of this.#pads()) {
      if (pad.buttons[0]?.pressed) bits |= 1;
      if (pad.buttons[1]?.pressed) bits |= 2;
      if (pad.buttons[9]?.pressed) bits |= 4;
      const [x, y] = this.#stick(pad);
      if (Math.abs(x) > 0.5 || Math.abs(y) > 0.5) { if (Math.abs(x) > Math.abs(y)) dx = Math.sign(x); else dy = Math.sign(y); }
    }
    const hit = bits & ~this.padBefore;
    this.padBefore = bits;
    if (!dx && !dy) this.repeatAt = 0;
    else if (now < this.repeatAt) dx = dy = 0;
    else this.repeatAt = now + (this.repeatAt ? 160 : 350);
    return { dx, dy, accept: !!(hit & 1), back: !!(hit & 2), start: !!(hit & 4) };
  }

  /** On-screen stick and buttons. Each finger is tracked separately. */
  touchControls() {
    this.release();
    const knob = h('div.knob');
    const base = h('div.stick', {}, knob);
    const zone = h('div.stick-zone', { 'aria-hidden': 'true' }, base);
    let finger = null, ox = 0, oy = 0;
    const reach = 52;
    zone.onpointerdown = e => {
      if (finger !== null) return;
      finger = e.pointerId;
      zone.setPointerCapture(finger);
      // The stick appears under the thumb, wherever it lands.
      const r = zone.getBoundingClientRect();
      ox = e.clientX; oy = e.clientY;
      base.style.left = `${ox - r.left}px`; base.style.top = `${oy - r.top}px`;
      base.classList.add('held');
      e.preventDefault();
    };
    zone.onpointermove = e => {
      if (e.pointerId !== finger) return;
      let x = (e.clientX - ox) / reach, y = (e.clientY - oy) / reach;
      const len = Math.hypot(x, y);
      if (len > 1) { x /= len; y /= len; }
      knob.style.transform = `translate(${x * reach * 0.7}px, ${y * reach * 0.7}px)`;
      this.touch.mx = len < 0.18 ? 0 : x;
      this.touch.mz = len < 0.18 ? 0 : y;
    };
    zone.onpointerup = zone.onpointercancel = zone.onlostpointercapture = e => {
      if (e.pointerId !== finger) return;
      finger = null;
      this.touch.mx = this.touch.mz = 0;
      knob.style.transform = '';
      base.style.left = base.style.top = '';
      base.classList.remove('held');
    };
    const button = (name, label, bit) => {
      const el = h(`button.pad.pad-${name}`, { type: 'button', tabindex: '-1' }, label);
      const held = new Set();
      el.onpointerdown = e => { held.add(e.pointerId); el.setPointerCapture(e.pointerId); this.touch.buttons |= bit; el.classList.add('held'); e.preventDefault(); };
      el.onpointerup = el.onpointercancel = el.onlostpointercapture = e => {
        held.delete(e.pointerId);
        if (!held.size) { this.touch.buttons &= ~bit; el.classList.remove('held'); }
      };
      el.oncontextmenu = e => e.preventDefault();
      return el;
    };
    return h('div.touch', {}, zone, h('div.pads', {},
      button('fire', 'Gun', BTN.FIRE), button('jump', 'Jump', BTN.JUMP), button('bomb', 'Bomb', BTN.BOMB),
      button('pod', 'Pod', BTN.POD), button('charge', 'Charge', BTN.CHARGE)));
  }
}
