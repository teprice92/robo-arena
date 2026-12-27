import { FLAG, LOCK, PHASE } from '../engine/sim.js';
import { h } from './dom.js';

const KEYS = { bomb: 'K', pod: 'L', charge: 'I' };

/** The one thing worth shouting about right now, most urgent first. */
export function danger(me, foe) {
  const near = Math.hypot(me.x - foe.x, me.z - foe.z) < 9;
  if (foe.flags & (FLAG.WINDUP | FLAG.LUNGE) && near && !(foe.flags & FLAG.CLOAK)) return 'Charge incoming!';
  if (me.flags & FLAG.DANGER) return 'Bomb! Move!';
  if (foe.flags & FLAG.RECOVER && near) return 'Rival open!';
  if (foe.hp > 0 && me.lock.kind === LOCK.LOST) return 'Lock lost';
  return me.flags & FLAG.MARKED ? 'Marked' : '';
}

export function createHud(sides, local, { touch, onMenu, intro = '', extra = null }) {
  const bars = sides.map((c, i) => {
    const hp = h('i'), late = h('i.late'), knock = h('i'), number = h('b');
    const el = h(`section.vitals.side-${i}`, { style: { '--c': c.colors.primary }, 'aria-label': `${c.name} status` },
      h('div.who', {}, h('span.emblem', {}, c.emblem), h('span.name', {}, c.name), i === local && h('span.you', {}, 'You'), number),
      h('div.hp', {}, late, hp), h('div.knock', { title: 'Knockdown meter' }, knock));
    return { el, hp, late, knock, number };
  });
  const chips = Object.fromEntries(['bomb', 'pod', 'charge'].map(k => [k, h('div.chip', {}, h('span', {}, k[0].toUpperCase() + k.slice(1), h('kbd', {}, KEYS[k])))]));
  const pads = Object.fromEntries(Object.keys(chips).map(k => [k, touch.querySelector(`.pad-${k}`)]));
  const call = h('div.call', { 'aria-live': 'assertive' });
  const note = h('div.note'), hurt = h('div.hurt'), pops = h('div.pops', { 'aria-hidden': 'true' });
  const root = h('div.hud', {}, hurt, pops,
    h('div.top', {}, bars[0].el, h('div.tools', {}, h('button.menu', { type: 'button', onclick: onMenu, 'aria-label': 'Menu', tabindex: '-1' }, '❚❚'), extra), bars[1].el),
    call, note, h('div.chips', {}, Object.values(chips)), touch);

  let said = null, sayUntil = 0, before = null;
  const say = (text, now, ms) => { said = text; sayUntil = now + ms; };
  const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  return {
    root,
    /** A damage number where the hit landed. at: CSS pixels. */
    pop(at, damage, who) {
      const mine = who === local;
      if (pops.childElementCount > 14) pops.firstChild.remove();
      const el = h(`b.pop${mine ? '.mine' : ''}${damage >= 80 ? '.big' : ''}`, { style: { left: `${at.x + (Math.random() - 0.5) * 34}px`, top: `${at.y}px` } }, String(damage));
      el.onanimationend = () => el.remove();
      pops.append(el);
      if (!mine) return;
      hurt.style.setProperty('--hit', String(Math.min(1, 0.35 + damage / 130)));
      hurt.classList.remove('on');
      void hurt.offsetWidth; // restart the animation
      hurt.classList.add('on');
    },
    update(view, now, warning) {
      view.robots.forEach((r, i) => {
        const b = bars[i];
        b.hp.style.transform = `scaleX(${r.maxHp ? r.hp / r.maxHp : 0})`;
        b.late.style.transform = b.hp.style.transform;
        b.el.classList.toggle('low', r.hp > 0 && r.hp < r.maxHp * 0.25);
        b.el.classList.toggle('shaky', r.knock >= 65 && !(r.flags & FLAG.DOWN));
        b.knock.style.transform = `scaleX(${Math.min(1, r.knock / 100)})`;
        put(b.number, String(Math.round(r.hp)));
      });
      const me = view.robots[local], foe = view.robots[1 - local];
      for (const [k, el] of Object.entries(chips)) {
        el.style.setProperty('--ready', me.ready[k]);
        el.classList.toggle('ready', me.ready[k] >= 1);
        pads[k].style.setProperty('--ready', me.ready[k]);
        pads[k].classList.toggle('cooling', me.ready[k] < 1);
      }
      const was = before ?? view;
      const rose = (i, f) => (view.robots[i].flags & f) && !(was.robots[i].flags & f);
      if (was.phase === PHASE.COUNTDOWN && view.phase === PHASE.FIGHT) say('Fight!', now, 700);
      if (rose(local, FLAG.DOWN)) say('Knocked down', now, 1200);
      if (rose(1 - local, FLAG.DOWN)) say('Knockdown!', now, 1000);
      before = view;
      if (view.phase === PHASE.COUNTDOWN) put(call, String(Math.max(1, Math.ceil(view.timer))));
      else if (view.phase === PHASE.OVER) put(call, view.winner === 2 ? 'Double KO' : view.winner === local ? 'You win' : 'You lose');
      else put(call, now < sayUntil ? said : '');
      const alert = view.phase === PHASE.FIGHT && me.hp > 0 ? danger(me, foe) : '';
      put(note, warning || alert || (view.phase === PHASE.COUNTDOWN ? intro : ''));
      note.classList.toggle('danger', !warning && !!alert && alert !== 'Lock lost' && alert !== 'Marked');
    },
  };
}
