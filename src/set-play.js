// Where the players wait at a dead ball: a crowded box at corners and wide
// free kicks, a wall in front of a shot, everyone behind the ball at a penalty.
import { formations } from './simulation.js';
import { clamp } from './math.js';

export const GOAL_LINE = 52.5, SPOT = 41.5;
// `x` and `z` in the box that a side attacking towards `dir` aims at.
export const inBox = (x, z, dir) => x * dir > 36 && Math.abs(z) < 20.15;

const BY_SLOT = [9, 3, 2, 10, 8, 6, 7, 5, 4, 1];
// Attackers' places as [distance from the goal line, z towards the ball's side].
const CORNER = [[6, 2.5], [9, -1], [7, -5.5], [10.5, 4.5], [12, -7.5], [16.5, 1]];

function marked(spots, defenders, attackers, dir, tight) {
  defenders.forEach((p, i) => {
    const target = attackers[i];
    if (target) spots.set(p.id, { x: Math.min(51.3, spots.get(target.id).x * dir + tight) * dir, z: spots.get(target.id).z * .86 });
  });
}

export function wallFor(match, team, spot) {
  const dir = match.direction(team), dx = GOAL_LINE * dir - spot.x, dz = -spot.z, length = Math.hypot(dx, dz);
  const count = length < 24 ? 5 : 4, x = dx / length, z = dz / length;
  // The wall covers the near post, the keeper the rest.
  const lean = Math.sign(spot.z) * .7;
  return Array.from({ length: count }, (_, i) => {
    const side = (i - (count - 1) / 2) * .62 + lean * dir;
    return { x: spot.x + x * 9.3 - z * side, z: spot.z + z * 9.3 + x * side };
  });
}

// What a free kick from here is good for.
export function freeKickPlan(match, team, spot) {
  const ahead = GOAL_LINE - spot.x * match.direction(team);
  if (ahead < 30 && Math.abs(spot.z) < 17) return 'shoot';
  return ahead < 34 ? 'cross' : 'pass';
}

// Map of player id to waiting spot; players without one stay where they are.
export function waitingSpots(match, type, team, spot, taker) {
  const spots = new Map(), dir = match.direction(team);
  const side = Math.sign(spot.z) || 1;
  const order = t => BY_SLOT.map(slot => match.players[t * 11 + slot]).filter(p => !p.sentOff && p !== taker);
  const attack = order(team), defend = order(1 - team);
  const keeper = match.players[(1 - team) * 11];
  if (type === 'penalty') {
    [...attack, ...defend].forEach((p, i) => {
      const z = (Math.floor(i / 2) + (i % 2 ? .45 : 0)) * 2.9 - 13;
      spots.set(p.id, { x: Math.min(35.2, SPOT - Math.sqrt(Math.max(0, 9.6 ** 2 - z * z))) * dir, z });
    });
    spots.set(keeper.id, { x: 52.2 * dir, z: 0 });
    return spots;
  }
  if (type === 'goalKick') {
    for (const p of [...attack, ...defend]) {
      const [x, z] = formations[match.settings[p.team].formation][p.slot], own = match.direction(p.team);
      spots.set(p.id, { x: clamp(x + (p.team === team ? 4 : 6), -40, 24) * own, z: z * own });
    }
    return spots;
  }
  const plan = type === 'corner' ? 'corner' : type === 'freeKick' ? freeKickPlan(match, team, spot) : null;
  if (!plan || plan === 'pass') return spots;
  const line = plan === 'corner' ? Infinity : Math.max(spot.x * dir + (plan === 'cross' ? 4 : 9), 36);
  const runners = attack.slice(0, CORNER.length);
  runners.forEach((p, i) => {
    const [out, z] = CORNER[i];
    spots.set(p.id, { x: Math.min(GOAL_LINE - out, line + (i % 2) * .4 - .6) * dir, z: z * side * (plan === 'corner' ? 1 : 1.35) });
  });
  // A short option and two at the back against the break.
  attack.slice(CORNER.length).forEach((p, i) => spots.set(p.id, i ? { x: (6 + i) * dir, z: (i % 2 ? -9 : 9) }
    : { x: (plan === 'corner' ? 43 : spot.x * dir - 5) * dir, z: side * (plan === 'corner' ? 25 : clamp(Math.abs(spot.z) - 4, 0, 30)) }));
  // Defenders in slot order 2, 3, 1, 4... so the backs take the big men.
  const backs = [...defend].sort((a, b) => a.slot - b.slot), wall = plan === 'shoot' ? wallFor(match, team, spot) : [];
  const outlet = backs.pop();
  if (outlet) spots.set(outlet.id, { x: 8 * dir, z: -side * 4 });
  wall.forEach(place => { const p = backs.pop(); if (p) spots.set(p.id, place); });
  if (plan === 'corner') { const p = backs.pop(); if (p) spots.set(p.id, { x: 51.4 * dir, z: side * 3.2 }); }
  marked(spots, backs, runners, dir, plan === 'corner' ? 1.1 : .7);
  backs.slice(runners.length).forEach((p, i) => spots.set(p.id, { x: 38 * dir, z: side * (10 - i * 8) }));
  spots.set(keeper.id, { x: 51.4 * dir, z: plan === 'shoot' ? -Math.sign(spot.z) * .7 : side * .4 });
  return spots;
}
