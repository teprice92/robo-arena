// Rules for playing again: the running score of a sitting, and when a linked rematch may start.

/** Adds one result. The score starts over when the mode or the two commanders change. */
export function addResult(series, { mode, commanders, winner }) {
  const key = [mode, ...commanders].join('|');
  const next = series?.key === key ? { ...series, wins: [...series.wins] } : { key, wins: [0, 0], draws: 0 };
  if (winner === 2) next.draws++; else next.wins[winner]++;
  return next;
}

/** "2 – 1" from the point of view of `local`, or '' before the first result. */
export function seriesScore(series, { mode, commanders }, local) {
  if (!series || series.key !== [mode, ...commanders].join('|')) return '';
  return `${series.wins[local]} – ${series.wins[1 - local]}`;
}
export const gamesPlayed = s => (s ? s.wins[0] + s.wins[1] + s.draws : 0);

/** The host starts once both sides said yes, from the lobby or straight from the result screen. */
export function canStart({ role, screen, ready, peer }) {
  return role === 'host' && (screen === 'lobby' || screen === 'result') && ready && !!peer?.ready && !peer.problem;
}

/** A rival who swapped parts must not start a fight against an answer given to the old build. */
export function sameBuild(a, b) {
  return !!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k] === b[k]);
}
