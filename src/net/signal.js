// Room codes for the manual exchange. A WebRTC session description is mostly
// boilerplate, so the code carries only the parts that differ, with a checksum.
// Host makes an invite code, guest answers with a reply code.
import { CodecError } from './codec.js';

const FORMAT = 1;
const PREFIX = { offer: 'RA-INVITE-', answer: 'RA-REPLY-' };
const SETUP = ['actpass', 'active', 'passive'];
const TYPES = ['host', 'srflx', 'prflx', 'relay'];
const MAX_CANDIDATES = 8;
const fail = msg => { throw new CodecError(msg); };

const lineValue = (sdp, key) => sdp.match(new RegExp(`^a=${key}:(.+?)\\s*$`, 'm'))?.[1];

/** Pulls the essentials out of a data-channel-only session description. */
export function parseDescription({ type, sdp }) {
  if (!(type in PREFIX)) fail('not an offer or answer');
  const fp = lineValue(sdp, 'fingerprint')?.match(/^sha-256 ([0-9a-f:]{95})$/i)?.[1];
  const info = {
    type, ufrag: lineValue(sdp, 'ice-ufrag'), pwd: lineValue(sdp, 'ice-pwd'),
    setup: lineValue(sdp, 'setup'), mid: lineValue(sdp, 'mid') ?? '0',
    fingerprint: fp?.toUpperCase(), candidates: [],
  };
  if (!info.ufrag || !info.pwd || !fp || !SETUP.includes(info.setup)) fail('session description is missing fields');
  for (const m of sdp.matchAll(/^a=candidate:(\S+) (\d+) (\w+) (\d+) (\S+) (\d+) typ (\w+)/gm)) {
    const [, , component, proto, priority, address, port, typ] = m;
    // Data channels use component 1 over UDP. TCP candidates only make the code longer.
    if (component !== '1' || proto.toLowerCase() !== 'udp' || !TYPES.includes(typ)) continue;
    info.candidates.push({ priority: Number(priority), address, port: Number(port), typ });
  }
  info.candidates = pickCandidates(info.candidates);
  return info;
}

/** Keeps the code short without letting a pile of host addresses crowd out the STUN ones. */
function pickCandidates(all) {
  const sorted = [...all].sort((a, b) => b.priority - a.priority);
  const outside = sorted.filter(c => c.typ !== 'host').slice(0, 3);
  return [...sorted.filter(c => c.typ === 'host').slice(0, MAX_CANDIDATES - outside.length), ...outside];
}

export function buildDescription(info) {
  const lines = [
    'v=0', 'o=- 4611731400430051336 2 IN IP4 127.0.0.1', 's=-', 't=0 0', `a=group:BUNDLE ${info.mid}`,
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${info.ufrag}`, `a=ice-pwd:${info.pwd}`, `a=fingerprint:sha-256 ${info.fingerprint}`,
    `a=setup:${info.setup}`, `a=mid:${info.mid}`, 'a=sctp-port:5000', 'a=max-message-size:262144',
    ...info.candidates.map((c, i) => `a=candidate:${i + 1} 1 udp ${c.priority} ${c.address} ${c.port} typ ${c.typ}` +
      (c.typ === 'host' ? '' : ' raddr 0.0.0.0 rport 0')),
    'a=end-of-candidates',
  ];
  return { type: info.type, sdp: lines.join('\r\n') + '\r\n' };
}

// ---------- bytes and text ----------

function crc16(bytes) {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}
const toBase64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function fromBase64(text) {
  try { return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); }
  catch { return fail('That code has characters that do not belong. Copy it again.'); }
}

const UUID_LOCAL = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i;
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const hexBytes = hex => hex.match(/../g).map(h => parseInt(h, 16));
const byteHex = b => b.toString(16).padStart(2, '0');

export function encodeSignal(description) {
  const info = parseDescription(description);
  if (!info.candidates.length) fail('No network address was found for this device. Check Wi-Fi and try again.');
  const out = [FORMAT, info.type === 'offer' ? 0 : 1, SETUP.indexOf(info.setup)];
  const text = s => {
    const b = new TextEncoder().encode(s);
    if (b.length > 255) fail('session field is too long');
    out.push(b.length, ...b);
  };
  text(info.ufrag); text(info.pwd); text(info.mid);
  out.push(...hexBytes(info.fingerprint.replace(/:/g, '')));
  out.push(info.candidates.length);
  for (const c of info.candidates) {
    const local = c.address.match(UUID_LOCAL), v4 = c.address.match(IPV4);
    const form = local ? 0 : v4 ? 1 : 2;
    out.push((TYPES.indexOf(c.typ) << 2) | form);
    out.push((c.priority >>> 24) & 255, (c.priority >>> 16) & 255, (c.priority >>> 8) & 255, c.priority & 255);
    out.push(c.port >> 8, c.port & 255);
    if (local) out.push(...hexBytes(local.slice(1).join('')));
    else if (v4) out.push(...v4.slice(1).map(Number));
    else text(c.address);
  }
  const crc = crc16(out);
  out.push(crc >> 8, crc & 255);
  return PREFIX[info.type] + toBase64(out);
}

/** Reads a pasted code. `expect` is 'offer' or 'answer'. Errors are written for the player. */
export function decodeSignal(pasted, expect) {
  // Chat apps wrap long text and add quotes, so spaces and quote marks are ignored.
  const code = String(pasted ?? '').replace(/[\s"'“”‘’`<>]/g, '');
  if (!code) fail('Paste the code first.');
  const type = Object.keys(PREFIX).find(t => code.toUpperCase().startsWith(PREFIX[t]));
  if (!type) fail('That is not a Robo Arena code. It should start with RA-INVITE or RA-REPLY.');
  if (type !== expect) {
    fail(expect === 'offer'
      ? 'That is a reply code. Paste the invite code from the host here.'
      : 'That is an invite code. Paste the reply code from the other player here.');
  }
  const bytes = fromBase64(code.slice(PREFIX[type].length));
  const cut = 'That code is incomplete or changed. Copy the whole thing again.';
  if (bytes.length < 40 || crc16(bytes.subarray(0, -2)) !== ((bytes.at(-2) << 8) | bytes.at(-1))) fail(cut);
  let o = 0;
  const end = bytes.length - 2;
  const take = n => { if (o + n > end) fail(cut); o += n; return bytes.subarray(o - n, o); };
  const text = () => new TextDecoder().decode(take(take(1)[0]));
  const [format, kind, setup] = take(3);
  if (format !== FORMAT) fail('That code is from a different version of Robo Arena. Refresh both devices.');
  if (kind !== (type === 'offer' ? 0 : 1) || !SETUP[setup]) fail(cut);
  const info = { type, setup: SETUP[setup], ufrag: text(), pwd: text(), mid: text() };
  info.fingerprint = [...take(32)].map(b => byteHex(b).toUpperCase()).join(':');
  info.candidates = Array.from({ length: take(1)[0] }, () => {
    const tag = take(1)[0];
    const [a, b, c, d] = take(4);
    const [hi, lo] = take(2);
    const form = tag & 3;
    let address;
    if (form === 0) {
      const h = [...take(16)].map(byteHex).join('');
      address = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}.local`;
    } else address = form === 1 ? [...take(4)].join('.') : text();
    return { typ: TYPES[tag >> 2] ?? fail(cut), priority: ((a << 24) | (b << 16) | (c << 8) | d) >>> 0, port: (hi << 8) | lo, address };
  });
  // These land in a session description, so no field may smuggle in extra lines.
  for (const s of [info.ufrag, info.pwd, info.mid, ...info.candidates.map(c => c.address)]) {
    if (!/^[\w+/.:=-]+$/.test(s)) fail(cut);
  }
  return buildDescription(info);
}
