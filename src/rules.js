// Offside, cards and the video review: the decisions behind the whistle.
// All functions read the match; only `book` writes to it.

// How far forward (in the attacking direction) a team-mate may stand.
export function offsideLine(match, team) {
  const dir = match.direction(team);
  let first = -Infinity, second = -Infinity;
  for (const q of match.onPitch) {
    if (q.team === team) continue;
    const x = q.x * dir;
    if (x > first) { second = first; first = x; } else if (x > second) second = x;
  }
  return Math.max(0, second, match.ball.x * dir);
}

export const isOffside = (match, p, margin = .3) => p.x * match.direction(p.team) > offsideLine(match, p.team) + margin;

// Which card a challenge deserves: null, 'yellow' or 'red'.
export function cardFor(match, { fromBehind, sliding, promising }) {
  const roll = 1 - match.random();
  if (sliding && fromBehind && roll < .05) return 'red';
  const risk = (sliding ? .22 : .06) + (fromBehind ? .16 : 0) + (promising ? .10 : 0);
  return roll < risk ? 'yellow' : null;
}

// Books the player; a second yellow becomes a red. Returns the card shown.
export function book(match, p, card) {
  const tally = match.cards[p.team];
  if (card === 'yellow') { p.yellow = (p.yellow || 0) + 1; tally.yellow++; }
  // Nobody wants to watch seven against eleven.
  if ((card === 'red' || p.yellow >= 2) && tally.red < 2) { tally.red++; return 'red'; }
  return 'yellow';
}
