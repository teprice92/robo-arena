// Loads src/content/* (owned by the content side) and resolves builds.
// The fallback set is used only when a content file does not exist. A content
// file that exists but is broken throws, so mistakes are visible.
import { SLOTS } from './combat.js';

const FILES = ['parts', 'commanders', 'arenas'];

async function exists(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (res.ok) return true;
  if (res.status === 404 || res.status === 410) return false;
  throw new Error(`Could not load ${url.pathname} (HTTP ${res.status})`);
}

export async function loadContent(base = new URL('../content/', import.meta.url)) {
  const urls = FILES.map(name => new URL(`${name}.js`, base));
  const present = await Promise.all(urls.map(exists));
  if (present.includes(false)) {
    // All or nothing: commanders refer to part ids, so sets cannot be mixed.
    const { parts, commanders, arenas } = await import('./fallback-content.js');
    return indexContent({ parts, commanders, arenas }, true);
  }
  const mods = await Promise.all(urls.map(u => import(u.href)));
  const raw = Object.fromEntries(FILES.map((name, i) => [name, mods[i][name] ?? mods[i].default]));
  return indexContent(raw, false);
}

export function indexContent({ parts, commanders, arenas }, isFallback = false) {
  for (const [name, list] of Object.entries({ parts, commanders, arenas })) {
    if (!Array.isArray(list) || !list.length) throw new Error(`Content "${name}" is not a filled array`);
  }
  const bySlot = Object.fromEntries(SLOTS.map(s => [s, parts.filter(p => p.slot === s)]));
  for (const s of SLOTS) if (!bySlot[s].length) throw new Error(`Content has no ${s} parts`);
  return {
    parts, commanders, arenas, bySlot, isFallback,
    partById: new Map(parts.map(p => [p.id, p])),
    commanderById: new Map(commanders.map(c => [c.id, c])),
    arenaById: new Map(arenas.map(a => [a.id, a])),
    signature: signatureOf({ parts, commanders, arenas }),
  };
}

/** Short fingerprint so two linked devices can tell they run the same content. */
export function signatureOf(value) {
  const text = JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function isValidBuild(content, build) {
  return !!build && typeof build === 'object' &&
    SLOTS.every(s => typeof build[s] === 'string' && content.partById.get(build[s])?.slot === s);
}

/** Replaces unknown or misplaced part ids with the commander's signature part. */
export function repairBuild(content, build, commander) {
  return Object.fromEntries(SLOTS.map(s => {
    for (const id of [build?.[s], commander?.signatureBuild?.[s]]) {
      if (content.partById.get(id)?.slot === s) return [s, id];
    }
    return [s, content.bySlot[s][0].id];
  }));
}

export const resolveBuild = (content, build) =>
  Object.fromEntries(SLOTS.map(s => [s, content.partById.get(build[s])]));
