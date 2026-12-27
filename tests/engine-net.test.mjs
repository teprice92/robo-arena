import test from 'node:test';
import assert from 'node:assert/strict';
import * as starter from '../src/engine/fallback-content.js';
import { indexContent, resolveBuild } from '../src/engine/content.js';
import { BTN, NEUTRAL, PHASE, createWorld, snapshot, step } from '../src/engine/sim.js';
import { VERSION } from '../src/engine/version.js';
import { createAI } from '../src/engine/ai.js';
import { GuestMatch, HostMatch } from '../src/engine/match.js';
import {
  CodecError, PROTOCOL, decodeControl, decodeInputs, decodeSnapshot, encodeControl, encodeInputs, encodeSnapshot, fightKind,
} from '../src/net/codec.js';
import { decodeSignal, encodeSignal, parseDescription } from '../src/net/signal.js';

const content = indexContent(starter, true);
const builds = content.commanders.slice(0, 2).map(c => resolveBuild(content, c.signatureBuild));
const build = content.commanders[0].signatureBuild;
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} is not near ${b}`);
function seeded(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
}

function busySnapshot() {
  const world = createWorld(content.arenas[0], builds);
  const rand = seeded(3);
  const ais = [createAI(0, rand), createAI(1, rand)];
  let best = null;
  for (let i = 0; i < 1500 && world.phase !== PHASE.OVER; i++) {
    step(world, ais.map(ai => ai(world)));
    const s = snapshot(world);
    const score = !!s.bullets.length + !!s.bombs.length + !!s.pods.length + !!s.events.length;
    if (!best || score > best.score) best = { score, s };
  }
  assert.equal(best.score, 4, 'found a moment with every kind of object');
  return best.s;
}

test('control messages round-trip and drop unknown fields', () => {
  const messages = [
    { t: 'hello', proto: PROTOCOL, version: VERSION, content: 'abcd1234', commander: 'taylor', build },
    { t: 'ready', ready: true },
    { t: 'start', matchId: 'm1', arena: 'fb-shelf', builds: [build, build] },
    { t: 'over', matchId: 'm1', winner: 2 },
    { t: 'bye' },
  ];
  for (const m of messages) assert.deepEqual(decodeControl(encodeControl(m)), m);
  assert.deepEqual(decodeControl('{"t":"ready","ready":false,"extra":1}'), { t: 'ready', ready: false });
});

test('bad control messages are refused', () => {
  for (const text of ['', 'nope', 'null', '[]', '{"t":"nuke"}', '{"t":"constructor"}', '{"t":"ready","ready":1}',
    '{"t":"over","matchId":"m","winner":7}', JSON.stringify({ t: 'hello', proto: 1 }), 'x'.repeat(5000), 42]) {
    assert.throws(() => decodeControl(text), CodecError, String(text).slice(0, 40));
  }
});

test('inputs round-trip, keep the newest frames and clamp', () => {
  const frames = Array.from({ length: 9 }, (_, i) => ({ mx: i / 10, mz: -i / 10, buttons: i }));
  const out = decodeInputs(encodeInputs({ match: 3, seq: 70000, frames }));
  assert.equal(out.match, 3);
  assert.equal(out.seq, 70000);
  assert.deepEqual(out.frames.map(f => f.buttons), [3, 4, 5, 6, 7, 8]);
  near(out.frames.at(-1).mx, 0.8, 0.005);
  const wild = decodeInputs(encodeInputs({ match: 0, seq: 0, frames: [{ mx: 50, mz: -50, buttons: 0 }] }));
  assert.deepEqual(wild.frames[0], { mx: 1, mz: -1, buttons: 0 });
});

test('snapshots round-trip within wire precision', () => {
  const s = busySnapshot();
  const data = encodeSnapshot(9, s);
  assert.equal(fightKind(data), 'snapshot');
  const { match, snapshot: d } = decodeSnapshot(data);
  assert.equal(match, 9);
  for (const key of ['tick', 'phase', 'winner']) assert.equal(d[key], s[key]);
  s.robots.forEach((r, i) => {
    const q = d.robots[i];
    for (const k of ['x', 'y', 'z']) near(q[k], r[k], 0.002);
    near(Math.cos(q.yaw - r.yaw), 1, 1e-6);
    assert.equal(q.hp, r.hp);
    assert.equal(q.maxHp, r.maxHp);
    assert.equal(q.flags, r.flags);
    assert.equal(q.lock.kind, r.lock.kind);
    near(q.ready.bomb, r.ready.bomb, 0.003);
  });
  for (const key of ['bullets', 'bombs', 'pods', 'events']) {
    assert.deepEqual(d[key].map(o => o.id), s[key].map(o => o.id));
    s[key].forEach((o, i) => near(d[key][i].x, o.x, 0.002));
  }
  assert.deepEqual(d.pods.map(p => [p.type, p.owner]), s.pods.map(p => [p.type, p.owner]));
  assert.ok(data.byteLength < 1200, `${data.byteLength} bytes does not fit one packet`);
});

test('cut, padded, foreign and random packets are refused, never crash', () => {
  const data = encodeSnapshot(1, busySnapshot());
  for (let n = 0; n < data.byteLength; n++) assert.throws(() => decodeSnapshot(data.slice(0, n)), CodecError);
  const padded = new Uint8Array(data.byteLength + 1);
  padded.set(new Uint8Array(data));
  assert.throws(() => decodeSnapshot(padded), CodecError);
  assert.throws(() => decodeInputs(data), CodecError);
  assert.throws(() => decodeSnapshot('text'), CodecError);
  const rand = seeded(5);
  for (let i = 0; i < 500; i++) {
    const junk = Uint8Array.from({ length: Math.floor(rand() * 200) }, () => rand() * 256);
    for (const decode of [decodeInputs, decodeSnapshot]) {
      try { decode(junk); } catch (e) { assert.ok(e instanceof CodecError, String(e)); }
    }
  }
});

// ---------- room codes ----------

const FINGERPRINT = Array.from({ length: 32 }, (_, i) => (i * 7 % 256).toString(16).padStart(2, '0').toUpperCase()).join(':');
const sdp = (setup, extra = []) => [
  'v=0', 'o=- 123 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'a=extmap-allow-mixed', 'a=msid-semantic: WMS',
  'm=application 54321 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 203.0.113.9',
  'a=candidate:1 1 udp 2113937151 1b2c3d4e-0011-2233-4455-66778899aabb.local 54321 typ host generation 0 network-cost 999',
  'a=candidate:2 1 udp 1677729535 203.0.113.9 54321 typ srflx raddr 0.0.0.0 rport 0 generation 0',
  'a=candidate:3 1 tcp 1518280447 192.168.1.4 9 typ host tcptype active generation 0',
  'a=candidate:4 1 udp 2113939711 2001:db8::7 50000 typ host generation 0', ...extra,
  'a=ice-ufrag:aB+/', 'a=ice-pwd:abcdefghijklmnopqrstuv+/', 'a=ice-options:trickle', `a=fingerprint:sha-256 ${FINGERPRINT}`,
  `a=setup:${setup}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', '',
].join('\r\n');
const offer = { type: 'offer', sdp: sdp('actpass') };
const answer = { type: 'answer', sdp: sdp('active') };

test('room codes keep everything needed to connect', () => {
  for (const d of [offer, answer]) {
    const code = encodeSignal(d);
    assert.match(code, d.type === 'offer' ? /^RA-INVITE-[\w-]+$/ : /^RA-REPLY-[\w-]+$/);
    assert.ok(code.length < 300, `${code.length} characters`);
    const back = decodeSignal(code, d.type);
    assert.equal(back.type, d.type);
    assert.deepEqual(parseDescription(back), parseDescription(d));
  }
  assert.equal(parseDescription(offer).candidates.length, 3, 'TCP is left out');
});

test('many host addresses do not push out the public one', () => {
  const extra = Array.from({ length: 12 }, (_, i) => `a=candidate:${i + 9} 1 udp ${2113930000 + i} 10.0.0.${i} 4000 typ host`);
  const got = parseDescription({ type: 'offer', sdp: sdp('actpass', extra) }).candidates;
  assert.equal(got.length, 8);
  assert.ok(got.some(c => c.typ === 'srflx'));
});

test('room codes survive chat apps', () => {
  const code = encodeSignal(offer);
  const wrapped = ` “${code.replace(/(.{30})/g, '$1\n')}” `;
  assert.equal(decodeSignal(wrapped, 'offer').sdp, decodeSignal(code, 'offer').sdp);
});

test('wrong, cut or altered room codes explain themselves', () => {
  const code = encodeSignal(offer), reply = encodeSignal(answer);
  assert.throws(() => decodeSignal('', 'offer'), /Paste the code/);
  assert.throws(() => decodeSignal('hello', 'offer'), /not a Robo Arena code/);
  assert.throws(() => decodeSignal(reply, 'offer'), /reply code/);
  assert.throws(() => decodeSignal(code, 'answer'), /invite code/);
  assert.throws(() => decodeSignal(code.slice(0, -5), 'offer'), CodecError);
  const i = 40;
  const altered = code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1);
  assert.throws(() => decodeSignal(altered, 'offer'), /incomplete or changed/);
});

// ---------- host and guest over a rough pretend network ----------

function linkedPair({ loss, delay, jitter, seed }) {
  const rand = seeded(seed);
  const wire = [];
  let now = 0;
  const sender = to => data => { if (rand() >= loss) wire.push({ at: now + delay + rand() * jitter, to, data }); };
  const arena = content.arenas[0];
  const host = new HostMatch(arena, builds, { match: 1, send: sender('guest') });
  const guest = new GuestMatch(arena, builds, { match: 1, send: sender('host') });
  return {
    host, guest,
    run(ms, hostInput, guestInput, each = () => {}) {
      for (const end = now + ms; now < end; now += 1000 / 60) {
        for (let i = wire.length - 1; i >= 0; i--) {
          if (wire[i].at > now) continue;
          const [p] = wire.splice(i, 1);
          (p.to === 'host' ? host : guest).receive(p.data, now);
        }
        host.frame(now, hostInput(now));
        each(guest.frame(now, guestInput(now)), now);
      }
    },
  };
}

test('guest controls reach the host and the guest sees the result, with 20% loss', () => {
  const net = linkedPair({ loss: 0.2, delay: 20, jitter: 25, seed: 11 });
  net.run(3500, () => NEUTRAL, () => NEUTRAL);
  const startZ = net.host.world.robots[1].z;
  const seen = [];
  let lastTick = 0;
  net.run(700, () => NEUTRAL, () => ({ mx: 0, mz: 1, buttons: 0 }), ({ view, events }) => {
    assert.ok(view.tick >= lastTick, 'view never runs backwards');
    lastTick = view.tick;
    seen.push(...events.map(e => e.id));
  });
  net.run(300, () => NEUTRAL, () => NEUTRAL, ({ events }) => seen.push(...events.map(e => e.id)));
  const real = net.host.world.robots[1];
  assert.ok(real.z > startZ + 3);
  near(net.guest.view(4500).robots[1].z, real.z, 0.5);
  assert.equal(new Set(seen).size, seen.length, 'each event plays once');
});

test('a one-frame tap survives a lost packet', () => {
  const sent = [];
  const arena = content.arenas[0];
  const host = new HostMatch(arena, builds, { match: 1, send() {} });
  const guest = new GuestMatch(arena, builds, { match: 1, send: d => sent.push(d) });
  while (host.world.phase === PHASE.COUNTDOWN) step(host.world, [NEUTRAL, NEUTRAL]);
  guest.frame(0, NEUTRAL);
  guest.frame(20, { mx: 0, mz: 0, buttons: BTN.JUMP });
  guest.frame(40, NEUTRAL);
  host.receive(sent[0], 0);
  host.receive(sent[2], 40); // sent[1], the only packet sent while jump was down, is lost
  host.frame(0, NEUTRAL);
  host.frame(60, NEUTRAL);
  assert.equal(host.world.robots[1].grounded, false);
});

test('old, repeated and other-match packets are ignored', () => {
  const host = new HostMatch(content.arenas[0], builds, { match: 2, send() {} });
  const pack = (match, seq, mx) => encodeInputs({ match, seq, frames: [{ mx, mz: 0, buttons: 0 }] });
  host.receive(pack(2, 5, 1), 0);
  host.receive(pack(2, 4, -1), 0);
  host.receive(pack(1, 9, -1), 0);
  assert.equal(host.remote.mx, 1);
  assert.equal(host.inputs(100, NEUTRAL)[1].mx, 1);
  assert.equal(host.inputs(5000, NEUTRAL)[1].mx, 0, 'silent guest lets go');
});
