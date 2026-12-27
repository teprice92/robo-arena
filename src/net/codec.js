// Wire format for linked fights.
//  - Control messages: small JSON objects on a reliable, ordered channel.
//  - Fight messages: compact binary on an unreliable channel (inputs and snapshots).
// Everything that arrives is checked here. Bad data throws CodecError and is dropped.
import { SLOTS } from '../engine/combat.js';
import { POD_TYPES } from '../engine/sim.js';

export const PROTOCOL = 2; // 2: charge progress, bomb timing, pod life
export class CodecError extends Error {}
const bad = msg => { throw new CodecError(msg); };

// ---------- control ----------

const isStr = max => v => typeof v === 'string' && v.length > 0 && v.length <= max;
const isInt = (lo, hi) => v => Number.isInteger(v) && v >= lo && v <= hi;
const isBool = v => typeof v === 'boolean';
const isBuild = v => !!v && typeof v === 'object' && SLOTS.every(s => isStr(64)(v[s]));
const isBuilds = v => Array.isArray(v) && v.length === 2 && v.every(isBuild);

const CONTROL = {
  hello: { proto: isInt(0, 9999), version: isStr(24), content: isStr(24), commander: isStr(64), build: isBuild },
  ready: { ready: isBool },
  start: { matchId: isStr(40), arena: isStr(64), builds: isBuilds },
  over: { matchId: isStr(40), winner: isInt(0, 2) },
  bye: {},
};

export function encodeControl(msg) {
  return JSON.stringify(checkControl(msg));
}
export function decodeControl(text) {
  if (typeof text !== 'string' || text.length > 4096) bad('control message is not short text');
  let msg;
  try { msg = JSON.parse(text); } catch { bad('control message is not JSON'); }
  return checkControl(msg);
}
function checkControl(msg) {
  if (!msg || typeof msg !== 'object' || !Object.hasOwn(CONTROL, msg.t)) bad('unknown control message');
  const out = { t: msg.t };
  for (const [key, ok] of Object.entries(CONTROL[msg.t])) {
    if (!ok(msg[key])) bad(`control "${msg.t}" has a bad ${key}`);
    out[key] = msg[key]; // unknown extra fields are not copied
  }
  return out;
}

// ---------- binary helpers ----------

const KIND = { INPUT: 1, SNAPSHOT: 2 };
const POS = 400;                     // steps per arena unit: 2.5 mm, reaching ±81 units
const ANGLE = 10000;
const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(v) || 0));

class Writer {
  constructor(size) { this.v = new DataView(new ArrayBuffer(size)); this.o = 0; }
  u8(n) { this.v.setUint8(this.o, clampInt(n, 0, 255)); this.o += 1; }
  i8(n) { this.v.setInt8(this.o, clampInt(n, -128, 127)); this.o += 1; }
  u16(n) { this.v.setUint16(this.o, clampInt(n, 0, 65535)); this.o += 2; }
  i16(n) { this.v.setInt16(this.o, clampInt(n, -32768, 32767)); this.o += 2; }
  u32(n) { this.v.setUint32(this.o, n >>> 0); this.o += 4; }
  pos(p) { this.i16(p.x * POS); this.i16(p.y * POS); this.i16(p.z * POS); }
  done() { return this.v.buffer.slice(0, this.o); }
}

class Reader {
  constructor(data) {
    if (data instanceof ArrayBuffer) this.v = new DataView(data);
    else if (ArrayBuffer.isView(data)) this.v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    else bad('fight message is not binary');
    this.o = 0;
  }
  take(n) { const at = this.o; if (at + n > this.v.byteLength) bad('fight message is cut short'); this.o += n; return at; }
  u8() { return this.v.getUint8(this.take(1)); }
  i8() { return this.v.getInt8(this.take(1)); }
  u16() { return this.v.getUint16(this.take(2)); }
  i16() { return this.v.getInt16(this.take(2)); }
  u32() { return this.v.getUint32(this.take(4)); }
  pos() { return { x: this.i16() / POS, y: this.i16() / POS, z: this.i16() / POS }; }
  end() { if (this.o !== this.v.byteLength) bad('fight message has extra bytes'); }
}

const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));

export function fightKind(data) {
  const r = new Reader(data);
  if (r.u8() !== PROTOCOL) bad('fight message from another protocol');
  const kind = r.u8();
  return kind === KIND.INPUT ? 'input' : kind === KIND.SNAPSHOT ? 'snapshot' : bad('unknown fight message');
}

function header(w, kind, match) { w.u8(PROTOCOL); w.u8(kind); w.u8(match); }
function open(data, kind) {
  const r = new Reader(data);
  if (r.u8() !== PROTOCOL || r.u8() !== kind) bad('unexpected fight message');
  return r;
}

// ---------- inputs ----------
// Each packet repeats the last few frames, so one lost packet does not eat a jump.

export const INPUT_REDUNDANCY = 6;

/** frames: oldest first, consecutive, ending at `seq`. */
export function encodeInputs({ match, seq, frames }) {
  const list = frames.slice(-INPUT_REDUNDANCY);
  const w = new Writer(8 + list.length * 3);
  header(w, KIND.INPUT, match);
  w.u32(seq);
  w.u8(list.length);
  for (const f of list) { w.i8(f.mx * 127); w.i8(f.mz * 127); w.u8(f.buttons); }
  return w.done();
}

export function decodeInputs(data) {
  const r = open(data, KIND.INPUT);
  const match = r.u8(), seq = r.u32(), count = r.u8();
  if (count < 1 || count > INPUT_REDUNDANCY) bad('bad input count');
  const frames = [];
  for (let i = 0; i < count; i++) {
    const mx = Math.max(-1, r.i8() / 127), mz = Math.max(-1, r.i8() / 127), buttons = r.u8();
    if (buttons > 31) bad('bad input buttons');
    frames.push({ mx, mz, buttons });
  }
  r.end();
  return { match, seq, frames };
}

// ---------- snapshots ----------

export function encodeSnapshot(match, s) {
  const lists = [s.bullets, s.bombs, s.pods, s.events].map(l => l.slice(-255));
  const [bullets, bombs, pods, events] = lists;
  const w = new Writer(32 + 84 + bullets.length * 9 + bombs.length * 16 + pods.length * 11 + events.length * 12);
  header(w, KIND.SNAPSHOT, match);
  w.u32(s.tick); w.u8(s.phase); w.i8(s.winner); w.u8(s.timer * 50);
  for (const r of s.robots) {
    w.pos(r); w.i16(wrapAngle(r.yaw) * ANGLE);
    w.u16(r.hp); w.u16(r.maxHp); w.u8(r.knock); w.u8(r.speed * 10); w.u16(r.flags); w.u8(r.act * 255);
    w.u8(r.ready.bomb * 255); w.u8(r.ready.pod * 255); w.u8(r.ready.charge * 255);
    w.u8(r.lock.kind); w.pos(r.lock);
  }
  w.u8(bullets.length);
  for (const b of bullets) { w.u16(b.id); w.u8(b.owner); w.pos(b); }
  w.u8(bombs.length);
  for (const b of bombs) { w.u16(b.id); w.u8(b.owner | (b.landed ? 2 : 0)); w.pos(b); w.pos({ x: b.tx, y: b.ty, z: b.tz }); w.u8(b.fill * 255); }
  w.u8(pods.length);
  for (const p of pods) { w.u16(p.id); w.u8(p.owner | (p.armed ? 2 : 0)); w.u8(p.life * 255); w.u8(POD_TYPES.indexOf(p.type)); w.pos(p); }
  w.u8(events.length);
  for (const e of events) { w.u16(e.id); w.u8(e.type); w.u8(e.who); w.u16(e.value); w.pos(e); }
  return w.done();
}

export function decodeSnapshot(data) {
  const r = open(data, KIND.SNAPSHOT);
  const match = r.u8();
  const s = { tick: r.u32(), phase: r.u8(), winner: r.i8(), timer: r.u8() / 50 };
  if (s.phase > 2 || s.winner < -1 || s.winner > 2) bad('bad match state');
  s.robots = [0, 1].map(() => {
    const o = { ...r.pos(), yaw: r.i16() / ANGLE, hp: r.u16(), maxHp: r.u16(), knock: r.u8(), speed: r.u8() / 10, flags: r.u16(), act: r.u8() / 255 };
    o.ready = { bomb: r.u8() / 255, pod: r.u8() / 255, charge: r.u8() / 255 };
    o.lock = { kind: r.u8(), ...r.pos() };
    if (o.lock.kind > 2) bad('bad lock');
    return o;
  });
  const owner = n => (n > 1 ? bad('bad owner') : n);
  const landing = p => ({ tx: p.x, ty: p.y, tz: p.z });
  const many = read => Array.from({ length: r.u8() }, read);
  s.bullets = many(() => ({ id: r.u16(), owner: owner(r.u8()), ...r.pos() }));
  s.bombs = many(() => {
    const id = r.u16(), bits = r.u8();
    if (bits > 3) bad('bad bomb');
    return { id, owner: bits & 1, landed: bits > 1, ...r.pos(), ...landing(r.pos()), fill: r.u8() / 255 };
  });
  s.pods = many(() => {
    const id = r.u16(), bits = r.u8(), life = r.u8() / 255, type = POD_TYPES[r.u8()];
    if (bits > 3) bad('bad pod');
    if (!type) bad('bad pod type');
    return { id, owner: bits & 1, type, ...r.pos(), life, armed: bits > 1 };
  });
  s.events = many(() => ({ id: r.u16(), type: r.u8(), who: owner(r.u8()), value: r.u16(), ...r.pos() }));
  r.end();
  return { match, snapshot: s };
}
