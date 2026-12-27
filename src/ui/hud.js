import { FLAG, LOCK, PHASE } from '../engine/sim.js';
import { h } from './dom.js';

export function createHud(sides, local, { touch, onMenu }) {
  const bars = sides.map((c, i) => {
    const hp = h('i'), knock = h('i'), number = h('b');
    const el = h(`section.vitals.side-${i}`, { style: { '--c': c.colors.primary }, 'aria-label': `${c.name} status` },
      h('div.who', {}, h('span.emblem', {}, c.emblem), h('span.name', {}, c.name), i === local && h('span.you', {}, 'You'), number),
      h('div.hp', {}, hp), h('div.knock', { title: 'Knockdown meter' }, knock));
    return { el, hp, knock, number, shown: null };
  });
  const chips = Object.fromEntries(['bomb', 'pod', 'charge'].map(k => [k, h('div.chip', {}, h('span', {}, k[0].toUpperCase() + k.slice(1)))]));
  const pads = Object.fromEntries(Object.keys(chips).map(k => [k, touch.querySelector(`.pad-${k}`)]));
  const call = h('div.call', { 'aria-live': 'assertive' });
  const note = h('div.note');
  const root = h('div.hud', {},
    h('div.top', {}, bars[0].el, h('button.menu', { type: 'button', onclick: onMenu, 'aria-label': 'Menu', tabindex: '-1' }, '❚❚'), bars[1].el),
    call, note, h('div.chips', {}, Object.values(chips)), touch);

  let said = null, sayUntil = 0, before = null;
  const say = (text, now, ms) => { said = text; sayUntil = now + ms; };
  const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  return {
    root,
    update(view, now, warning) {
      view.robots.forEach((r, i) => {
        const b = bars[i];
        b.hp.style.transform = `scaleX(${r.maxHp ? r.hp / r.maxHp : 0})`;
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
      put(note, warning || (view.phase === PHASE.FIGHT && me.lock.kind === LOCK.LOST && foe.hp > 0 ? 'Lock lost' : ''));
    },
  };
}
