// Three ways to run a fight behind one interface:
//   frame(nowMs, input) -> { view, events }   call once per drawn frame
// Local runs both sides here. Host runs the real fight and streams snapshots.
// Guest sends inputs and draws what the host streams.
import { NEUTRAL, PHASE, TICK_RATE, blend, createWorld, snapshot, step } from './sim.js';
import {
  INPUT_REDUNDANCY, decodeInputs, decodeSnapshot, encodeInputs, encodeSnapshot,
} from '../net/codec.js';

const STEP_MS = 1000 / TICK_RATE;
const MAX_CATCH_UP = 6;           // ticks run in one frame after a hitch; the rest is dropped
const STALE_INPUT_MS = 400;       // no word from the guest: let go of their controls
const GUEST_DELAY_TICKS = 2;      // guest draws this far behind to ride out jitter

/** Passes each event on once even though snapshots repeat them. */
function eventFilter() {
  const seen = new Map();
  return (events, tick) => {
    const fresh = events.filter(e => !seen.has(e.id));
    for (const e of fresh) seen.set(e.id, tick);
    for (const [id, t] of seen) if (tick - t > 240) seen.delete(id); // ids wrap, so forget old ones
    return fresh;
  };
}

class SteppedMatch {
  constructor(arena, builds) {
    this.world = createWorld(arena, builds);
    this.curr = this.prev = snapshot(this.world);
    this.fresh = eventFilter();
    this.bank = 0;
    this.last = null;
    this.paused = false;
  }

  frame(now, input) {
    const elapsed = this.last === null ? 0 : now - this.last;
    this.last = now;
    const events = [];
    if (!this.paused) {
      this.bank = Math.min(this.bank + elapsed, MAX_CATCH_UP * STEP_MS);
      while (this.bank >= STEP_MS) {
        this.bank -= STEP_MS;
        step(this.world, this.inputs(now, input));
        this.prev = this.curr;
        this.curr = snapshot(this.world);
        events.push(...this.fresh(this.curr.events, this.curr.tick));
        this.afterStep();
      }
    }
    return { view: blend(this.prev, this.curr, this.bank / STEP_MS), events };
  }

  afterStep() {}
  get result() { return this.world.phase === PHASE.OVER ? this.world.winner : null; }
}

export class LocalMatch extends SteppedMatch {
  constructor(arena, builds, opponent) {
    super(arena, builds);
    this.opponent = opponent; // world => input
  }
  inputs(now, input) { return [input, this.opponent(this.world)]; }
}

export class HostMatch extends SteppedMatch {
  constructor(arena, builds, { match, send }) {
    super(arena, builds);
    this.match = match;
    this.send = send;
    this.remote = NEUTRAL;
    this.remoteSeq = -1;
    this.pendingTaps = 0;
    this.heardAt = -Infinity;
  }

  receive(data, now) {
    const msg = decodeInputs(data);
    if (msg.match !== this.match || msg.seq <= this.remoteSeq) return;
    // Frames we have not seen yet, including any from packets that were lost.
    const unseen = this.remoteSeq < 0 ? msg.frames.length : Math.min(msg.frames.length, msg.seq - this.remoteSeq);
    for (const f of msg.frames.slice(-unseen)) this.pendingTaps |= f.buttons;
    this.remote = msg.frames.at(-1);
    this.remoteSeq = msg.seq;
    this.heardAt = now;
  }

  inputs(now, input) {
    if (now - this.heardAt > STALE_INPUT_MS) { this.pendingTaps = 0; return [input, NEUTRAL]; }
    const buttons = this.remote.buttons | this.pendingTaps;
    this.pendingTaps = 0;
    return [input, { ...this.remote, buttons }];
  }

  frame(now, input) {
    const before = this.world.tick;
    const out = super.frame(now, input);
    if (this.world.tick !== before) this.send(encodeSnapshot(this.match, this.curr));
    return out;
  }
}

export class GuestMatch {
  constructor(arena, builds, { match, send }) {
    this.match = match;
    this.send = send;
    this.first = snapshot(createWorld(arena, builds));
    this.buffer = [];
    this.fresh = eventFilter();
    this.queue = [];
    this.sent = [];
    this.seq = 0;
    this.nextSend = 0;
    this.offset = null; // host clock minus ours, in ticks
    this.heardAt = null;
    this.result = null;
  }

  receive(data, now) {
    const { match, snapshot: snap } = decodeSnapshot(data);
    if (match !== this.match) return;
    this.heardAt = now;
    this.queue.push(...this.fresh(snap.events, snap.tick));
    const at = this.buffer.findIndex(s => s.tick >= snap.tick);
    if (at >= 0 && this.buffer[at].tick === snap.tick) return;
    if (at < 0) this.buffer.push(snap); else this.buffer.splice(at, 0, snap);
    if (this.buffer.length > 40) this.buffer.shift();
    // Follow the quickest arrivals closely, and drift back slowly when the network slows.
    const lead = snap.tick - now / STEP_MS;
    if (this.offset === null || Math.abs(lead - this.offset) > 30) this.offset = lead;
    else this.offset += (lead - this.offset) * (lead > this.offset ? 0.3 : 0.02);
  }

  /** Milliseconds since the host was last heard, or 0 before the first snapshot. */
  silence(now) { return this.heardAt === null ? 0 : now - this.heardAt; }

  frame(now, input) {
    // Inputs go out at the tick rate whatever the display's refresh rate is.
    if (now >= this.nextSend) {
      this.nextSend = Math.max(this.nextSend + STEP_MS, now - STEP_MS);
      this.sent.push({ mx: input.mx, mz: input.mz, buttons: input.buttons });
      if (this.sent.length > INPUT_REDUNDANCY) this.sent.shift();
      this.send(encodeInputs({ match: this.match, seq: this.seq++, frames: this.sent }));
    }
    const events = this.queue;
    this.queue = [];
    return { view: this.view(now), events };
  }

  view(now) {
    const buf = this.buffer;
    if (!buf.length) return this.first;
    const want = now / STEP_MS + this.offset - GUEST_DELAY_TICKS;
    let i = buf.findIndex(s => s.tick >= want);
    if (i < 0) return buf.at(-1);
    if (i === 0) return buf[0];
    const a = buf[i - 1], b = buf[i];
    return blend(a, b, (want - a.tick) / (b.tick - a.tick));
  }
}
