// Screens and flow. The engine and network layers do not know about any of this.
import { VERSION } from '../engine/version.js';
import { SLOTS } from '../engine/combat.js';
import { compareBehavior, compareTotals, signed } from '../engine/compare.js';
import { DIFFICULTIES, DIFFICULTY_ORDER, createAI } from '../engine/ai.js';
import { EVENT } from '../engine/sim.js';
import { isValidBuild, loadContent, repairBuild, resolveBuild } from '../engine/content.js';
import { GuestMatch, HostMatch, LocalMatch } from '../engine/match.js';
import { PROTOCOL } from '../net/codec.js';
import { Link } from '../net/link.js';
import { h, moveFocus } from './dom.js';
import { Fullscreen, isFullscreenKey } from './fullscreen.js';
import { createHud } from './hud.js';
import { CONTROL_HELP, Input } from './input.js';
import { addResult, canStart, gamesPlayed, sameBuild, seriesScore } from './series.js';
import { Profile } from './storage.js';

const ui = document.getElementById('ui');
const toastEl = document.getElementById('toast');
const input = new Input();
let stage, content, arena, profile;
const full = new Fullscreen(document, () => {
  document.querySelectorAll('.full').forEach(labelFull);
  // Some browsers report the new size only a frame after the switch.
  stage?.resize();
  requestAnimationFrame(() => stage?.resize());
});

const state = {
  screen: '', mode: 'practice', commander: null, build: null, slot: 'body',
  back: null,        // what Escape or a gamepad's B does on this screen
  link: null, role: null, peer: null, ready: false, matchCount: 0,
  fight: null,
  series: null,      // running score against the same rival
  onPeer: null,      // redraws the open screen when the linked rival does something
};

// ---------- helpers ----------

let toastTimer;
function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('on'), 5000);
}

async function toggleFull() {
  if (full.supported && !(await full.toggle())) toast('The browser did not allow full screen. Press F or click the button.');
}
function labelFull(el) {
  el.setAttribute('aria-label', full.on ? 'Leave full screen' : 'Full screen');
  el.setAttribute('aria-pressed', String(full.on));
  el.title = full.on ? 'Leave full screen (F)' : 'Full screen (F)';
}
/** A button for the corner of a screen, or null where the browser has no full screen. */
function fullButton(props = {}) {
  if (!full.supported) return null;
  // Let go of focus in a fight, so Space jumps instead of pressing this again.
  const el = h('button.full', { type: 'button', onclick: () => { if (input.active) el.blur(); toggleFull(); }, ...props }, h('i'));
  labelFull(el);
  return el;
}

function show(name, el, back) {
  state.screen = name;
  state.back = back;
  state.onPeer = null;
  input.active = name === 'fight';
  document.body.dataset.screen = name;
  if (name !== 'fight') el.append(...[fullButton()].filter(Boolean));
  ui.replaceChildren(el);
  (el.querySelector('[data-first]') ?? el.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
}

const btn = (label, onclick, extra = '', props = {}) => h(`button.btn${extra}`, { type: 'button', onclick, ...props }, label);
const commanderOf = id => content.commanderById.get(id);
const lookOf = (id, build) => ({ parts: resolveBuild(content, build), colors: commanderOf(id).colors, emblem: commanderOf(id).emblem });
const savedBuild = id => repairBuild(content, profile.buildFor(id), commanderOf(id));
const coarse = () => matchMedia('(pointer: coarse)').matches;

function recordLine() {
  const a = commanderOf('taylor') ?? content.commanders[0], b = commanderOf('marshall') ?? content.commanders[1];
  if (!a || !b) return null;
  const r = profile.headToHead(a.id, b.id);
  const played = r.a + r.b + r.draws;
  return h('section.record', { 'aria-label': 'Head-to-head record' },
    h('h2', {}, 'Head to head'),
    h('div.score', {},
      h('span', { style: { '--c': a.colors.primary } }, `${a.emblem} ${a.name}`), h('b', {}, `${r.a} – ${r.b}`),
      h('span', { style: { '--c': b.colors.primary } }, `${b.name} ${b.emblem}`)),
    h('p', {}, played ? `${played} linked ${played === 1 ? 'match' : 'matches'}${r.draws ? `, ${r.draws} drawn` : ''} on this device` : 'No linked matches yet'));
}

// ---------- title ----------

function titleScreen() {
  endFight();
  const [a, b] = [commanderOf('taylor') ?? content.commanders[0], commanderOf('marshall') ?? content.commanders.at(-1)];
  stage.startTitle(arena, [a, b].map(c => lookOf(c.id, savedBuild(c.id))));
  const go = mode => () => { state.mode = mode; commanderScreen(); };
  show('title', h('div.screen.title', {},
    h('header', {}, h('h1', {}, h('span', {}, 'Robo'), h('span', {}, 'Arena')), h('span.badge', {}, `v${VERSION}`)),
    h('nav', {},
      btn('Linked 2-player', go('linked'), '.primary', { 'data-first': true }),
      btn('Practice vs AI', go('practice')),
      btn('Controls', controlsScreen, '.quiet')),
    recordLine(),
    content.isFallback && h('p.warn', {}, 'Running on the starter part set: src/content was not found.')), null);
}

function controlsScreen() {
  show('controls', h('div.screen.panel', {},
    h('h1', {}, 'Controls'),
    h('table', {}, h('thead', {}, h('tr', {}, ['Action', 'Keyboard', 'Gamepad'].map(t => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, CONTROL_HELP.filter(([a]) => full.supported || a !== 'Full screen').map(([a, ...rest]) => h('tr', {}, h('th', { scope: 'row' }, a), rest.map(t => h('td', {}, t)))))),
    h('p', {}, 'On a touch screen, drag on the left half to move and use the buttons on the right. Aim is automatic: shots go where your marker is. Watch for decoys and cloaks.'),
    h('div.row', {}, btn('Back', titleScreen, '.primary'))), titleScreen);
}

// ---------- commander ----------

/** Easy / Normal / Hard. Practice only: linked play never reads it. */
function difficultyPicker() {
  const about = h('p', { 'aria-live': 'polite' });
  const buttons = DIFFICULTY_ORDER.map(id => h('button.level', { type: 'button', onclick: () => { profile.setDifficulty(id); draw(); } }, DIFFICULTIES[id].name));
  function draw() {
    const now = profile.data.difficulty;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(DIFFICULTY_ORDER[i] === now)));
    about.textContent = DIFFICULTIES[now].blurb;
  }
  draw();
  return h('section.difficulty', {}, h('h2', { id: 'difficulty' }, 'AI difficulty'),
    h('div.levels', { role: 'group', 'data-row': true, 'aria-labelledby': 'difficulty' }, buttons), about);
}

function commanderScreen() {
  // Focus starts on a commander, not on the difficulty above them.
  const first = (commanderOf(profile.data.commander) ?? content.commanders[0]).id;
  show('commander', h('div.screen.panel.wide', {},
    h('h1', {}, 'Choose your commander'),
    state.mode === 'practice' && difficultyPicker(),
    h('div.cards', {}, content.commanders.map(c => {
      const p = profile.practice(c.id);
      return h('button.card', {
        type: 'button', style: { '--c': c.colors.primary, '--a': c.colors.accent }, 'data-first': c.id === first,
        onclick: () => { state.commander = c.id; profile.setCommander(c.id); state.build = savedBuild(c.id); garageScreen(); },
      }, h('span.emblem', {}, c.emblem), h('strong', {}, c.name), h('span', {}, c.title),
      h('small', {}, `Practice ${p.wins} won, ${p.losses} lost`));
    })),
    h('div.row', {}, btn('Back', titleScreen, '.quiet'))), titleScreen);
}

// ---------- garage ----------

const SLOT_NAMES = { body: 'Body', gun: 'Gun', bomb: 'Bomb', pod: 'Pod', legs: 'Legs' };
const STAT_MAX = { hp: 1500, speed: 14, armor: 30, dash: 10, jump: 8 };
const tone = good => (good > 0 ? '.up' : good < 0 ? '.dn' : '');
const n = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;

function facts({ slot, behavior: b }) {
  switch (slot) {
    case 'body': return [b.airDashes ? n(b.airDashes, 'air dash', 'air dashes') : 'No air dash', b.cloakTime ? `Cloaks for ${b.cloakTime}s` : null];
    case 'gun': return [b.pellets > 1 ? `${b.pellets} × ${b.damage} damage` : `${b.damage} damage`, `Every ${b.cooldown}s`, b.tracking >= 30 ? 'Strong tracking' : b.tracking ? 'Light tracking' : 'No tracking'];
    case 'bomb': return [`${b.damage} damage`, `Every ${b.cooldown}s`, `${b.radius} radius`, b.fuse ? `${b.fuse}s fuse` : 'Bursts on landing'];
    case 'pod': return [`Lasts ${b.duration}s`, `Every ${b.cooldown}s`, b.damage ? `${b.damage} damage` : null, `${b.radius} radius`];
    default: return [b.brakeTime >= 0.3 ? 'Long slide' : b.brakeTime <= 0.1 ? 'Stops sharply' : 'Steady stop', `Dash every ${b.dashCooldown}s`, b.extraJumps ? n(b.extraJumps, 'extra jump') : null];
  }
}

function garageScreen() {
  if (state.link) setReady(false);
  const c = commanderOf(state.commander);
  stage.startGarage(arena, lookOf(c.id, state.build));
  const leave = state.link ? lobbyScreen : commanderScreen;
  const tabs = h('div.tabs', { role: 'group', 'aria-label': 'Part slots' });
  const list = h('div.parts');
  const stats = h('dl.stats'), swap = h('p.swap', { 'aria-live': 'polite' });
  const current = () => resolveBuild(content, state.build);

  /** Totals of the current build, or what they would become with `part`. */
  function drawStats(part = null) {
    const build = current(), worn = build[state.slot];
    if (part?.id === worn.id) part = null;
    stats.replaceChildren(...compareTotals(build, part ?? worn).flatMap(r => {
      const max = STAT_MAX[r.key], at = v => Math.min(100, (v / max) * 100);
      const lo = at(Math.min(r.from, r.to)), hi = at(Math.max(r.from, r.to));
      return [h('dt', {}, r.label), h('dd', {},
        h('span.meter', {}, h('i', { style: { width: `${lo}%` } }), r.delta !== 0 && h(`i.gap${tone(r.good)}`, { style: { left: `${lo}%`, width: `${hi - lo}%` } })),
        h('b', {}, `${r.to}${r.unit}`), h(`em.delta${tone(r.good)}`, {}, r.delta ? signed(r) : ''))];
    }));
    swap.textContent = part ? `${worn.name} → ${part.name}` : 'Point at a part to compare it';
  }

  /** What swapping to `part` gains and loses. Arrows as well as colors, so it reads either way. */
  function changes(part) {
    const build = current();
    const rows = [...compareTotals(build, part).filter(r => r.delta), ...compareBehavior(build[state.slot], part)];
    return h('span.changes', {}, rows.map(r => h(`span.chg${tone(r.good)}`, {}, `${r.good > 0 ? '▲' : r.good < 0 ? '▼' : '•'} ${r.label} ${signed(r)}`)));
  }

  function draw(focus) {
    tabs.replaceChildren(...SLOTS.map(s => h('button.tab', {
      type: 'button', 'aria-pressed': String(s === state.slot), onclick: () => { state.slot = s; draw('tab'); },
    }, h('small', {}, SLOT_NAMES[s]), h('span', {}, content.partById.get(state.build[s]).name))));
    list.replaceChildren(...content.bySlot[state.slot].map(p => {
      const on = state.build[state.slot] === p.id;
      return h('button.part', {
        type: 'button', 'aria-pressed': String(on), style: { '--c': p.color },
        onclick: () => {
          if (on) return;
          state.build = { ...state.build, [state.slot]: p.id };
          profile.setBuild(c.id, state.build);
          stage.showBuild(lookOf(c.id, state.build), state.slot);
          draw('part');
        },
        onpointerenter: e => { if (e.pointerType === 'mouse') drawStats(p); },
        onpointerleave: () => drawStats(),
        onfocus: () => drawStats(p),
        onblur: () => drawStats(),
      }, h('strong', {}, p.name, on && h('span.fitted', {}, 'Fitted')), h('span', {}, p.desc), h('small', {}, facts(p).filter(Boolean).join(' · ')), !on && changes(p));
    }));
    drawStats();
    if (focus) (focus === 'tab' ? tabs : list).querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
  }
  draw();
  const next = state.link ? ['Done', lobbyScreen] : state.mode === 'linked' ? ['Link up', linkScreen] : ['Fight', () => startPractice()];
  show('garage', h('div.screen.garage', {},
    h('header', {}, h('h1', {}, `${c.name}’s garage`), stats, swap),
    h('div.bench', {}, tabs, list,
      h('div.row', {}, btn('Back', leave, '.quiet'),
        btn('Signature build', () => {
          state.build = repairBuild(content, c.signatureBuild, c);
          profile.setBuild(c.id, state.build);
          stage.showBuild(lookOf(c.id, state.build));
          draw();
        }, '.quiet'),
        btn(next[0], next[1], '.primary', { 'data-first': true })))), leave);
}

// ---------- practice ----------

const RIVAL_LIST = () => content.commanders.filter(c => c.id !== state.commander);

/** rivalId: whom to fight. Without one, picks at random. */
function startPractice(rivalId = null) {
  const rivals = RIVAL_LIST();
  const rival = commanderOf(rivalId) ?? rivals[Math.floor(Math.random() * rivals.length)] ?? commanderOf(state.commander);
  const builds = [state.build, repairBuild(content, null, rival)];
  const { difficulty } = profile.data;
  beginFight({
    mode: 'practice', difficulty, local: 0, commanders: [state.commander, rival.id], builds, arena,
    match: new LocalMatch(arena, builds.map(b => resolveBuild(content, b)), createAI(1, Math.random, difficulty)),
  });
}

// ---------- linking ----------

function dropLink(reason = null) {
  const link = state.link;
  state.link = null; state.peer = null; state.ready = false; state.role = null;
  if (link) state.series = null;
  link?.close(reason);
}

function linkScreen(problem = '') {
  dropLink();
  stage.startTitle(arena, [lookOf(state.commander, state.build), lookOf(state.commander, state.build)]);
  show('link', h('div.screen.panel', {},
    h('h1', {}, 'Link two devices'),
    typeof problem === 'string' && problem && h('p.warn', { role: 'alert' }, problem),
    h('p.label', {}, h('strong', {}, 'Manual room codes. '), 'This version has no matchmaking server. The host sends an invite code, the other player sends back a reply code. Use a text or any chat app. The fight then runs directly between the two devices.'),
    h('div.choices', {},
      h('div', {}, btn('Host a match', hostScreen, '.primary', { 'data-first': true }), h('p', {}, 'You make the invite code.')),
      h('div', {}, btn('Join a match', joinScreen, '.primary'), h('p', {}, 'You received an invite code.'))),
    h('p.fine', {}, 'Works best with both devices on the same Wi-Fi. Codes contain your network address, so send them only to the person you are playing.'),
    h('div.row', {}, btn('Back to garage', garageScreen, '.quiet'))), garageScreen);
}

function openLink(role) {
  dropLink();
  let link;
  try {
    link = new Link({
      onOpen: () => { if (state.link === link) onLinked(); },
      onControl: msg => { if (state.link === link) onControl(msg); },
      onFight: data => { if (state.link === link) onFightData(data); },
      onClose: reason => {
        if (state.link !== link) return;
        state.link = null;
        const unfinished = state.fight && !state.fight.done;
        endFight();
        linkScreen(unfinished ? `${reason} The match was not counted.` : reason);
      },
    });
  } catch (err) { linkScreen(err.message); return null; }
  state.link = link;
  state.role = role;
  return link;
}

function codeOut(label) {
  const area = h('textarea.code', { readonly: true, rows: 4, 'aria-label': label, placeholder: 'Making the code…' });
  area.onfocus = () => area.select();
  const copy = btn('Copy code', async () => {
    try { await navigator.clipboard.writeText(area.value); toast('Code copied.'); }
    catch { area.focus(); area.select(); toast('Copy was blocked. The code is selected, so copy it by hand.'); }
  }, '.primary', { disabled: true });
  const share = navigator.share ? btn('Share', () => navigator.share({ text: area.value }).catch(() => {}), '', { disabled: true }) : null;
  return {
    el: h('div', {}, area, h('div.row', {}, copy, share)),
    set(code) { area.value = code; copy.disabled = false; if (share) share.disabled = false; copy.focus({ preventScroll: true }); },
  };
}
const codeIn = label => h('textarea.code', { rows: 4, 'aria-label': label, placeholder: 'Paste the code here', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
const step = (number, title, ...body) => h('li', {}, h('h2', {}, `${number}. ${title}`), ...body);

async function hostScreen() {
  const link = openLink('host');
  if (!link) return;
  const out = codeOut('Invite code'), field = codeIn('Reply code'), error = h('p.warn', { role: 'alert' });
  const connect = btn('Connect', async () => {
    error.textContent = '';
    connect.disabled = true;
    try { await link.acceptReply(field.value); error.textContent = ''; connect.textContent = 'Connecting…'; }
    catch (err) { error.textContent = err.message; connect.disabled = false; }
  }, '.primary', { disabled: true });
  show('host', h('div.screen.panel', {},
    h('h1', {}, 'Host a match'),
    h('ol.steps', {},
      step(1, 'Send this invite code to the other player', out.el),
      step(2, 'Paste the reply code they send back', field, error, h('div.row', {}, connect))),
    h('p.fine', {}, 'Keep this page open while you wait. If it reloads, start again with a new code.'),
    h('div.row', {}, btn('Cancel', () => linkScreen(), '.quiet'))), () => linkScreen());
  try { out.set(await link.createInvite()); connect.disabled = false; }
  catch (err) { if (state.link === link) linkScreen(err.message); }
}

function joinScreen() {
  const link = openLink('guest');
  if (!link) return;
  const field = codeIn('Invite code'), error = h('p.warn', { role: 'alert' });
  const out = codeOut('Reply code'), second = h('div', { hidden: true }, out.el, h('p.wait', {}, 'Waiting for the host to paste it. The match opens by itself.'));
  const make = btn('Make reply code', async () => {
    error.textContent = '';
    make.disabled = true;
    try {
      const code = await link.acceptInvite(field.value);
      second.hidden = false;
      field.readOnly = true;
      out.set(code);
    } catch (err) { error.textContent = err.message; make.disabled = false; }
  }, '.primary');
  show('join', h('div.screen.panel', {},
    h('h1', {}, 'Join a match'),
    h('ol.steps', {},
      step(1, 'Paste the invite code from the host', field, error, h('div.row', {}, make)),
      step(2, 'Send your reply code back to the host', second)),
    h('p.fine', {}, 'Keep this page open while you wait. If it reloads, ask for a new invite code.'),
    h('div.row', {}, btn('Cancel', () => linkScreen(), '.quiet'))), () => linkScreen());
  field.focus({ preventScroll: true });
}

function onLinked() {
  lobbyScreen();
}

const sendHello = () => state.link?.sendControl({
  t: 'hello', proto: PROTOCOL, version: VERSION, content: content.signature, commander: state.commander, build: state.build,
});

function setReady(ready) {
  state.ready = ready;
  state.link?.sendControl({ t: 'ready', ready });
}

function lobbyScreen() {
  if (!state.link) { linkScreen(); return; }
  state.ready = false;
  // hello also clears "ready" on the other side, so a changed build is always seen first
  sendHello();
  drawLobby();
}

function drawLobby() {
  const me = commanderOf(state.commander), peer = state.peer;
  const them = peer && !peer.problem ? commanderOf(peer.commander) : null;
  const looks = [lookOf(me.id, state.build), them ? lookOf(them.id, peer.build) : lookOf(me.id, state.build)];
  stage.startTitle(arena, looks, 'up');
  stage.robos[1].root.visible = !!them;
  const names = build => SLOTS.map(s => content.partById.get(build[s]).name).join(', ');
  const side = (c, build, ready, tag) => h('div.side', { style: { '--c': c.colors.primary } },
    h('strong', {}, `${c.emblem} ${c.name}`, h('small', {}, ` ${tag}`)), h('p', {}, names(build)), h('b', {}, ready ? 'Ready' : 'Not ready'));
  const leave = () => { dropLink(); titleScreen(); };
  const record = them && them.id !== me.id ? profile.headToHead(me.id, them.id) : null;
  show('lobby', h('div.screen.panel.low', {},
    h('h1', {}, 'Linked'),
    h('div.versus', {}, side(me, state.build, state.ready, 'you'),
      them ? side(them, peer.build, peer.ready, 'rival') : h('div.side', {}, h('p', {}, peer?.problem ? '' : 'Waiting for the other player’s robo…'))),
    peer?.problem && h('p.warn', { role: 'alert' }, peer.problem),
    record && h('p.label', {}, `${me.name} ${record.a} – ${record.b} ${them.name}`),
    them && them.id === me.id && h('p.fine', {}, 'You both picked the same commander, so this match will not count in the record.'),
    h('div.row', {}, btn('Leave', leave, '.quiet'), btn('Change build', garageScreen),
      btn(state.ready ? 'Waiting for rival…' : 'Ready', () => { setReady(!state.ready); drawLobby(); hostMaybeStart(); }, '.primary', { disabled: !them, 'data-first': true }))), leave);
  state.onPeer = drawLobby;
}

function hostMaybeStart() {
  if (!canStart(state)) return;
  const matchId = `${Math.random().toString(36).slice(2, 10)}-${++state.matchCount}`;
  const builds = [state.build, state.peer.build];
  state.link.sendControl({ t: 'start', matchId, arena: arena.id, builds });
  beginLinked(matchId, arena, builds);
}

function beginLinked(matchId, where, builds) {
  const host = state.role === 'host';
  const link = state.link;
  const opts = { match: Number(matchId.split('-').pop()) & 255, send: data => link.sendFight(data) };
  const commanders = host ? [state.commander, state.peer.commander] : [state.peer.commander, state.commander];
  const Match = host ? HostMatch : GuestMatch;
  state.ready = state.peer.ready = false;
  beginFight({ mode: 'linked', matchId, local: host ? 0 : 1, commanders, builds, arena: where,
    match: new Match(where, builds.map(b => resolveBuild(content, b)), opts) });
}

function onControl(msg) {
  const { peer } = state;
  if (msg.t === 'hello') {
    let problem = '';
    if (msg.proto !== PROTOCOL || msg.version !== VERSION) problem = `Versions differ: you have v${VERSION}, they have v${msg.version}. Refresh both devices.`;
    else if (msg.content !== content.signature) problem = 'The two devices have different part data. Refresh both devices.';
    else if (!commanderOf(msg.commander) || !isValidBuild(content, msg.build)) problem = 'The other device sent a build this one does not know.';
    const changed = !!peer && !(peer.commander === msg.commander && sameBuild(peer.build, msg.build));
    state.peer = { commander: msg.commander, build: msg.build, ready: false, problem, changed };
    // We said yes to a rematch against the old build. Ask again.
    if (changed && state.screen === 'result' && state.ready) setReady(false);
    state.onPeer?.();
  } else if (msg.t === 'ready' && peer) {
    peer.ready = msg.ready;
    state.onPeer?.();
    hostMaybeStart();
  } else if (msg.t === 'start' && state.role === 'guest' && peer && !peer.problem) {
    const where = content.arenaById.get(msg.arena);
    if (!where || !msg.builds.every(b => isValidBuild(content, b))) {
      dropLink();
      linkScreen('The host started a match this device cannot load. Refresh both devices.');
      return;
    }
    beginLinked(msg.matchId, where, msg.builds);
  } else if (msg.t === 'over' && state.role === 'guest' && state.fight?.matchId === msg.matchId) {
    state.fight.match.result = msg.winner;
  }
}

function onFightData(data) {
  const match = state.fight?.match;
  if (!match?.receive) return;
  try { match.receive(data, performance.now()); }
  catch (err) { console.warn('Dropped fight packet:', err.message); }
}

// ---------- fight ----------

function beginFight(fight) {
  endFight();
  const sides = fight.commanders.map(commanderOf);
  stage.startFight(fight.arena, fight.commanders.map((id, i) => lookOf(id, fight.builds[i])), fight.local);
  fight.hud = createHud(sides, fight.local, {
    touch: input.touchControls(), onMenu: toggleMenu, intro: introLine(fight), extra: fullButton({ tabindex: '-1' }) });
  fight.done = false;
  fight.menu = null;
  state.fight = fight;
  show('fight', fight.hud.root, toggleMenu);
  document.activeElement?.blur();
}

function introLine(fight) {
  const score = seriesScore(state.series, fight, fight.local);
  return [fight.mode === 'practice' && `${DIFFICULTIES[fight.difficulty].name} AI`,
    score && `Match ${gamesPlayed(state.series) + 1} · You ${score} ${commanderOf(fight.commanders[1 - fight.local]).name}`].filter(Boolean).join(' · ');
}

function endFight() {
  state.fight = null;
  input.release();
}

function toggleMenu() {
  const f = state.fight;
  if (!f || f.done) return;
  if (f.menu) {
    f.menu.remove(); f.menu = null; input.active = true;
    if (f.mode === 'practice') f.match.paused = false;
    document.activeElement?.blur();
    return;
  }
  input.active = false;
  input.release();
  if (f.mode === 'practice') f.match.paused = true;
  const quit = () => {
    if (f.mode === 'linked') { dropLink(); titleScreen(); } else { endFight(); garageScreen(); }
  };
  f.menu = h('div.overlay', { role: 'dialog', 'aria-label': 'Menu' }, h('div.panel', {},
    h('h1', {}, f.mode === 'practice' ? 'Paused' : 'Menu'),
    f.mode === 'linked' && h('p', {}, 'The fight is still running. Leaving ends the link, and the match will not count.'),
    h('div.row', {}, btn(f.mode === 'practice' ? 'Quit to garage' : 'Leave match', quit, '.quiet'), btn('Resume', toggleMenu, '.primary', { 'data-first': true }))));
  ui.append(f.menu);
  f.menu.querySelector('[data-first]').focus();
}

function finishFight(f, now) {
  f.done = true;
  f.menu?.remove();
  f.menu = null;
  f.resultAt = now + 1900;
  const winner = f.match.result;
  const drawn = winner === 2;
  state.series = addResult(state.series, { mode: f.mode, commanders: f.commanders, winner });
  if (f.mode === 'linked') {
    if (state.role === 'host') state.link?.sendControl({ t: 'over', matchId: f.matchId, winner });
    f.counted = profile.recordLinked(f.matchId, ...f.commanders, drawn ? null : f.commanders[winner]);
  } else {
    f.counted = profile.recordPractice(state.commander, drawn ? 'draws' : winner === f.local ? 'wins' : 'losses');
  }
}

function nextRival(id) {
  const ids = RIVAL_LIST().map(c => c.id);
  return ids[(ids.indexOf(id) + 1) % ids.length];
}

function resultScreen(f) {
  const winner = f.match.result, linked = f.mode === 'linked';
  const [me, foe] = [commanderOf(f.commanders[f.local]), commanderOf(f.commanders[1 - f.local])];
  const champ = winner === 2 ? null : commanderOf(f.commanders[winner]);
  const r = profile.headToHead(me.id, foe.id), p = profile.practice(me.id);
  const score = gamesPlayed(state.series) > 1 ? `This sitting: ${me.name} ${seriesScore(state.series, f, f.local)} ${foe.name}` : '';
  const taunt = champ?.taunts?.length ? champ.taunts[Math.floor(Math.random() * champ.taunts.length)] : '';
  endFight();
  stage.startTitle(f.arena, f.commanders.map((id, i) => lookOf(id, f.builds[i])), 'up');
  const leave = () => { dropLink(); titleScreen(); };
  // Thumbs are still hammering Jump and Fire when this opens: ignore presses for a moment.
  const openedAt = performance.now();
  const settled = fn => () => { if (performance.now() - openedAt > 600) fn(); };
  const status = h('p.wait', { role: 'status' });
  const again = btn('Rematch', settled(linked
    ? () => { setReady(!state.ready); state.onPeer(); hostMaybeStart(); }
    : () => startPractice(foe.id)), '.primary', { 'data-first': true });
  show('result', h('div.screen.panel.low', { style: { '--c': champ?.colors.primary ?? '#fff5df' } },
    h('h1', {}, champ ? `${champ.name} wins` : 'Double KO'),
    taunt && h('p.taunt', {}, `“${taunt}”`),
    h('p.label', {}, linked
      ? me.id === foe.id ? 'Same commander on both sides, so this one is not in the record.' : `Head to head: ${me.name} ${r.a} – ${r.b} ${foe.name}`
      : `Practice as ${me.name}: ${p.wins} won, ${p.losses} lost${p.draws ? `, ${p.draws} drawn` : ''}`),
    score && h('p.set', {}, score),
    linked && status,
    !f.counted && !(linked && me.id === foe.id) && h('p.warn', {}, 'This browser would not save the result.'),
    h('div.row', {}, btn(linked ? 'Leave' : 'Title', settled(leave), '.quiet'),
      linked ? btn('Change build', settled(lobbyScreen)) : btn('Garage', settled(garageScreen)),
      !linked && RIVAL_LIST().length > 1 && btn('Next rival', settled(() => startPractice(nextRival(foe.id)))),
      again)), leave);
  if (!linked) return;
  state.onPeer = () => {
    const { peer } = state;
    again.textContent = state.ready ? 'Cancel rematch' : 'Rematch';
    status.textContent = peer?.problem || (peer?.ready ? `${foe.name} wants a rematch.`
      : peer?.changed ? `${foe.name} swapped parts and is in the lobby.` : state.ready ? `Waiting for ${foe.name}…` : 'Same builds, straight back in.');
  };
  state.onPeer();
}

// ---------- main loop ----------

let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  const f = state.fight;
  const pad = input.menuPad(now);
  const inMenu = !f || f.menu;
  if (pad.start && f) toggleMenu();
  else if (inMenu) {
    if (pad.dx || pad.dy) moveFocus(f?.menu ?? ui, pad.dx, pad.dy);
    if (pad.accept && document.activeElement?.matches('button')) document.activeElement.click();
    else if (pad.back) state.back?.();
  }
  if (!f || state.fight !== f) { stage.draw(dt); return; }

  const clock = performance.now();
  stage.roomy = document.body.classList.contains('has-touch');
  const { view, events } = f.match.frame(clock, input.active ? input.read() : { mx: 0, mz: 0, buttons: 0 });
  stage.draw(dt, view, events);
  for (const e of events) if (e.type === EVENT.HIT) {
    f.hud.pop(stage.project({ x: e.x, y: e.y + 0.9, z: e.z }), e.value, e.who);
    if (e.who === f.local) input.rumble(e.value);
  }
  let warning = '';
  if (f.mode === 'linked' && !f.done) {
    const quiet = state.role === 'guest' ? f.match.silence(clock) : clock - f.match.heardAt;
    if (Number.isFinite(quiet) && quiet > 1000) warning = 'Waiting for the other device…';
  }
  f.hud.update(view, clock, warning);
  if (!f.done && f.match.result !== null) finishFight(f, clock);
  if (f.done && clock > f.resultAt) resultScreen(f);
}

addEventListener('keydown', e => {
  if (isFullscreenKey(e)) { e.preventDefault(); toggleFull(); return; }
  if (e.key === 'Escape') { e.preventDefault(); state.back?.(); return; }
  if (input.active || !e.key.startsWith('Arrow') || e.target.matches?.('textarea')) return;
  e.preventDefault();
  moveFocus(state.fight?.menu ?? ui, { ArrowLeft: -1, ArrowRight: 1 }[e.key] ?? 0, { ArrowUp: -1, ArrowDown: 1 }[e.key] ?? 0);
});
// A paused tab should not let the AI win by default.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.fight?.mode === 'practice' && !state.fight.menu) toggleMenu();
});
// Show touch controls on touch devices, and on anything else the moment it is touched.
document.body.classList.toggle('has-touch', coarse());
addEventListener('pointerdown', e => { if (e.pointerType === 'touch') document.body.classList.add('has-touch'); });
addEventListener('pagehide', () => state.link?.close());

async function boot() {
  try {
    const { Stage } = await import('../engine/render.js');
    content = await loadContent();
    arena = content.arenas[0];
    let storage = null;
    try { storage = window.localStorage; } catch { /* blocked: play without saving */ }
    profile = new Profile(storage);
    try { stage = new Stage(document.getElementById('stage'), {
      steady: new URLSearchParams(location.search).get('quality') === 'high', calm: matchMedia('(prefers-reduced-motion: reduce)').matches }); }
    catch { throw new Error('This browser could not start 3D graphics (WebGL). Turn on hardware acceleration or try another browser.'); }
    titleScreen();
    requestAnimationFrame(frame);
  } catch (err) {
    console.error(err);
    ui.replaceChildren(h('div.screen.panel', {}, h('h1', {}, 'Robo Arena could not start'), h('p', {}, err.message),
      h('span.badge', {}, `v${VERSION}`), h('div.row', {}, btn('Reload', () => location.reload(), '.primary'))));
  }
}
boot();
