// Everything kept on this device: last commander, practice difficulty, saved builds, records.
import { DEFAULT_DIFFICULTY, difficultyOf } from '../engine/ai.js';

const KEY = 'robo-arena/v1';
const blank = () => ({ commander: null, difficulty: DEFAULT_DIFFICULTY, builds: {}, linked: {}, practice: {}, counted: [] });
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
const count = v => (Number.isInteger(v) && v >= 0 ? v : 0);

/** Same key whichever side you are on. */
const pairKey = (a, b) => [a, b].sort().join('|');

export class Profile {
  constructor(storage) {
    this.storage = storage;
    this.data = blank();
    try {
      const saved = JSON.parse(storage?.getItem(KEY) ?? 'null');
      if (isMap(saved)) {
        for (const k of ['builds', 'linked', 'practice']) if (isMap(saved[k])) this.data[k] = saved[k];
        if (typeof saved.commander === 'string') this.data.commander = saved.commander;
        this.data.difficulty = difficultyOf(saved.difficulty);
        if (Array.isArray(saved.counted)) this.data.counted = saved.counted;
      }
    } catch { /* unreadable save: start fresh */ }
  }

  /** False when the browser refuses to store (private mode, full disk). Play goes on. */
  save() {
    try { this.storage.setItem(KEY, JSON.stringify(this.data)); return true; } catch { return false; }
  }

  setCommander(id) { this.data.commander = id; return this.save(); }
  setDifficulty(id) { this.data.difficulty = difficultyOf(id); return this.save(); }
  buildFor(id) { return this.data.builds[id] ?? null; }
  setBuild(id, build) { this.data.builds[id] = { ...build }; return this.save(); }

  /**
   * Adds one finished linked match. winner is a commander id, or null for a draw.
   * Returns false when it does not count: same commander twice, or already recorded.
   */
  recordLinked(matchId, a, b, winner) {
    if (a === b || this.data.counted.includes(matchId)) return false;
    const key = pairKey(a, b);
    const row = isMap(this.data.linked[key]) ? this.data.linked[key] : {};
    const field = winner ?? 'draws';
    row[field] = count(row[field]) + 1;
    this.data.linked[key] = row;
    this.data.counted = [...this.data.counted, matchId].slice(-50);
    return this.save();
  }

  headToHead(a, b) {
    const row = this.data.linked[pairKey(a, b)] ?? {};
    return { a: count(row[a]), b: count(row[b]), draws: count(row.draws) };
  }

  /** outcome: 'wins', 'losses' or 'draws' */
  recordPractice(id, outcome) {
    const row = this.practice(id);
    row[outcome]++;
    this.data.practice[id] = row;
    return this.save();
  }
  practice(id) {
    const row = this.data.practice[id] ?? {};
    return { wins: count(row.wins), losses: count(row.losses), draws: count(row.draws) };
  }
}
