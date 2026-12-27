// One WebRTC connection between two devices, joined by hand-carried codes.
import { decodeControl, encodeControl } from './codec.js';
import { decodeSignal, encodeSignal } from './signal.js';

// STUN lets devices on different networks try to find each other. There is no
// relay (TURN) in v0.1, so some networks will refuse; same Wi-Fi is the target.
export const ICE_SERVERS = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const GATHER_LIMIT = 3500;
const LOST_GRACE = 6000;
const JOIN_LIMIT = 30000;

export class Link {
  /** handlers: { onOpen, onControl(msg), onFight(data), onClose(reason) } */
  constructor(handlers, iceServers = ICE_SERVERS) {
    if (typeof RTCPeerConnection === 'undefined') throw new Error('This browser does not support linked play (WebRTC).');
    this.handlers = handlers;
    this.closed = false;
    this.isOpen = false;
    this.pc = new RTCPeerConnection({ iceServers });
    // Pre-agreed channel ids: both ends create them, so there is no ondatachannel step.
    this.control = this.pc.createDataChannel('control', { negotiated: true, id: 0 });
    this.fight = this.pc.createDataChannel('fight', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
    this.fight.binaryType = 'arraybuffer';
    this.control.onopen = this.fight.onopen = () => this.#checkOpen();
    this.control.onclose = () => this.close('The other player disconnected.');
    this.control.onmessage = e => {
      let msg;
      try { msg = decodeControl(e.data); } catch (err) { console.warn('Dropped control message:', err.message); return; }
      if (msg.t === 'bye') this.close('The other player left.');
      else this.handlers.onControl(msg);
    };
    this.fight.onmessage = e => this.handlers.onFight(e.data);
    this.pc.onconnectionstatechange = () => this.#watch();
  }

  #checkOpen() {
    if (this.closed || this.isOpen || this.control.readyState !== 'open' || this.fight.readyState !== 'open') return;
    this.isOpen = true;
    clearTimeout(this.joinTimer);
    this.handlers.onOpen();
  }

  #watch() {
    const state = this.pc.connectionState;
    clearTimeout(this.lostTimer);
    if (state === 'failed') {
      this.close(this.isOpen ? 'The connection was lost.'
        : 'The devices could not reach each other. Put both on the same Wi-Fi, then make new codes.');
    } else if (state === 'disconnected') {
      this.lostTimer = setTimeout(() => this.close('The connection was lost.'), LOST_GRACE);
    }
  }

  /** Host, step 1. Returns the invite code. */
  async createInvite() {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    return this.#localCode();
  }

  /** Guest. Takes the invite code and returns the reply code. */
  async acceptInvite(code) {
    await this.pc.setRemoteDescription(decodeSignal(code, 'offer'));
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    return this.#localCode();
  }

  /** Host, step 2. The link opens on its own after this. */
  async acceptReply(code) {
    await this.pc.setRemoteDescription(decodeSignal(code, 'answer'));
    this.joinTimer = setTimeout(() => {
      if (!this.isOpen) this.close('The devices could not reach each other. Put both on the same Wi-Fi, then make new codes.');
    }, JOIN_LIMIT);
  }

  // The codes travel by hand, so every address must be in them up front (no trickle).
  async #localCode() {
    await new Promise(done => {
      if (this.pc.iceGatheringState === 'complete') return done();
      const timer = setTimeout(done, GATHER_LIMIT);
      this.pc.addEventListener('icegatheringstatechange', () => {
        if (this.pc.iceGatheringState === 'complete') { clearTimeout(timer); done(); }
      });
    });
    if (this.closed) throw new Error('The link was closed.');
    return encodeSignal(this.pc.localDescription);
  }

  sendControl(msg) {
    if (!this.closed && this.control.readyState === 'open') this.control.send(encodeControl(msg));
  }

  sendFight(buffer) {
    // If the network stalls, skip frames: a newer one is coming anyway.
    if (!this.closed && this.fight.readyState === 'open' && this.fight.bufferedAmount < 16384) this.fight.send(buffer);
  }

  close(reason = null) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.lostTimer);
    clearTimeout(this.joinTimer);
    if (reason === null && this.control.readyState === 'open') {
      try { this.control.send(encodeControl({ t: 'bye' })); } catch { /* already going away */ }
      setTimeout(() => this.pc.close(), 150); // let the goodbye leave first
    } else this.pc.close();
    if (reason !== null) this.handlers.onClose(reason);
  }
}
