// Playing round people: man-marking, the marker who is drawn to the ball, the
// quick pass to the man he left, and the one-two. Functions read and write the
// match they are given; simulation.js decides when to call them.
import { clamp } from './math.js';
import { isOffside } from './rules.js';
import { isDown } from './player-actions.js';

const gapOf = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const RUN = 6.3; // m/s of a man bursting past his opponent

// Ground passes: the shorter the softer, so that they can be met first time.
export const groundSpeed = length => clamp(12.5 + length * .55, 13, 24);

// How clear the lane from `from` to `to` is: the smallest distance of an
// opponent of `team` to it, ignoring anybody behind the passer. Opponents are
// taken where they will be at the kick, and close in while the ball rolls.
export function laneWidth(match, team, from, to) {
  const dx = to.x - from.x, dz = to.z - from.z, length = Math.hypot(dx, dz) || 1;
  let width = Infinity;
  for (const q of match.onPitch) {
    if (q.team === team || isDown(q)) continue;
    const x = q.x + (q.vx || 0) * .2 - from.x, z = q.z + (q.vz || 0) * .2 - from.z;
    const along = (x * dx + z * dz) / length;
    if (along < .3 || along > length + 1) continue;
    width = Math.min(width, Math.abs(x * dz - z * dx) / length - Math.max(0, along - 3) * .1);
  }
  return width;
}

// One defender per attacker. Pairs are made by how close the attacker is to
// the defender's own zone; whoever has a man keeps him unless it gets silly.
export function assignMarks(match, defending, zones) {
  const dir = match.direction(defending), old = match.marks;
  const threats = match.onPitch.filter(q => q.team !== defending && q.slot !== 0 && q !== match.owner && q.x * dir < 22);
  const pairs = [];
  for (const [id, zone] of zones) {
    const p = match.players[id];
    for (const q of threats) {
      const far = gapOf(q, zone);
      if (far < 19) pairs.push({ id, man: q.id, cost: far + gapOf(q, p) * .5 - (old.get(id) === q.id ? 5 : 0) });
    }
  }
  pairs.sort((a, b) => a.cost - b.cost);
  const marks = new Map(), taken = new Set();
  for (const { id, man } of pairs) {
    if (marks.has(id) || taken.has(man)) continue;
    marks.set(id, man);
    taken.add(man);
  }
  match.marks = marks;
}

// Now and then a defender cannot resist: he leaves his man, or his place in
// front of the ball, and sprints at the carrier to take it off him.
export function considerCharge(match, dt) {
  const p = match.owner, charge = match.charge;
  match.chargeIn = Math.max(0, match.chargeIn - dt);
  if (charge) {
    charge.age += dt;
    const d = match.players[charge.player];
    // Once the ball has gone he needs a moment to stop and turn round.
    if (p?.id !== charge.at && charge.late === null) { charge.late = .45; }
    if (charge.late !== null) charge.late -= dt;
    if (charge.late <= 0 && charge.late !== null || charge.age > 2.4 || d.sentOff || isDown(d)) {
      match.charge = null;
      d.decisionIn = 0;
    }
    return;
  }
  if (!p || p.slot === 0 || match.duel || match.feint || match.strike || match.chargeIn > 0) return;
  const tactic = match.settings[1 - p.team].tactic;
  if (match.random() >= dt * (tactic === 'press' ? 1.5 : tactic === 'counter' ? .55 : .9)) return;
  const near = match.onPitch.filter(q => q.team !== p.team && q.slot !== 0 && !isDown(q) && q.tackleCooldown <= 0
    && gapOf(p, q) > 3.2 && gapOf(p, q) < 10);
  if (!near.length) return;
  // Those with a man to look after are the interesting ones.
  const marking = near.filter(q => {
    const man = match.players[match.marks.get(q.id)];
    return man && gapOf(p, q) > 4.5 && gapOf(p, man) < 15 && !isOffside(match, man);
  });
  const pool = marking.length && match.random() < .75 ? marking : near;
  const d = pool.sort((a, b) => gapOf(a, p) - gapOf(b, p))[0];
  match.charge = { player: d.id, at: p.id, left: match.marks.get(d.id) ?? null, age: 0, late: null, seen: false };
  match.chargeIn = 2.2 + match.random() * 2.6;
  d.decisionIn = 0;
  if (match.charge.left !== null) match.players[match.charge.left].decisionIn = .12;
}

// The best man for a short, quick ball: near, in the open and with a clear lane.
export function openMate(match, p, { favour = null, reach = 17 } = {}) {
  const dir = match.direction(p.team);
  let best = null, value = -Infinity;
  for (const q of match.onPitch) {
    if (q.team !== p.team || q === p || q.slot === 0 || isDown(q)) continue;
    const far = gapOf(p, q);
    if (far < 4 || far > (q.id === favour ? reach + 2 : reach) || isOffside(match, q)) continue;
    const lead = far / groundSpeed(far);
    const width = laneWidth(match, p.team, match.ball, { x: q.x + (q.vx || 0) * lead, z: q.z + (q.vz || 0) * lead });
    if (width < (q.id === favour ? 1.15 : 1.35)) continue;
    let space = Infinity;
    for (const o of match.onPitch) if (o.team !== p.team) space = Math.min(space, gapOf(o, q));
    const score = Math.min(space, 6) + Math.min(width, 3) + (q.x - p.x) * dir * .22 - far * .12 + (q.id === favour ? 5 : 0);
    if (score > value) { value = score; best = q; }
  }
  return best;
}

// A short ball along the ground to where he will be.
export function shortPass(match, q, from = match.ball) {
  const far = gapOf(from, q), lead = far / groundSpeed(far) + .05;
  const x = q.x + (q.vx || 0) * lead, z = q.z + (q.vz || 0) * lead;
  return { x, z, peak: .1 + far * .012, speed: groundSpeed(far), quick: true };
}

// The passer runs on past his opponent as soon as the ball has left his foot.
export function startOneTwo(match, runner, wall) {
  const dir = match.direction(runner.team), side = Math.sign(runner.z - wall.z) || 1;
  const ahead = match.onPitch.filter(q => q.team !== runner.team && q.slot !== 0 && (q.x - runner.x) * dir > .3)
    .sort((a, b) => gapOf(a, runner) - gapOf(b, runner))[0];
  match.combo = {
    foe: ahead && gapOf(ahead, runner) < 7 ? ahead.id : null,
    runner: runner.id, wall: wall.id, age: 0, phase: 'out',
    spot: { x: clamp(runner.x + dir * 13, -47, 47), z: clamp(runner.z + side * 1.5, -29, 29) },
  };
  runner.burst = 1.1;
  runner.decisionIn = 0;
}

export function updateCombo(match, dt) {
  const c = match.combo;
  if (!c) return;
  c.age += dt;
  const runner = match.players[c.runner], holder = match.owner?.id ?? match.flight?.target;
  const lost = match.flight ? match.flight.from !== runner.team : match.owner ? match.owner.team !== runner.team : !!match.loose;
  if (c.age > 3.4 || lost || isDown(runner) || runner.sentOff || isDown(match.players[c.wall])
    || c.phase === 'out' && holder !== c.wall) match.combo = null;
  else if (c.phase === 'back' && match.owner === runner) match.combo = null;
}

// The return ball: into the run, beyond the opponent. Null while it is not on.
export function returnPass(match, from = match.ball) {
  const c = match.combo;
  if (c?.phase !== 'out') return null;
  const runner = match.players[c.runner], dir = match.direction(runner.team);
  if (isOffside(match, runner, .1)) return null;
  const far = gapOf(runner, c.spot) || 1, ux = (c.spot.x - runner.x) / far, uz = (c.spot.z - runner.z) / far;
  let x = runner.x, z = runner.z;
  // Two rounds settle how long the ball is on its way and how far he gets.
  for (let i = 0; i < 3; i++) {
    const length = Math.hypot(x - from.x, z - from.z), run = Math.min(far + 2, RUN * .92 * length / groundSpeed(length) + .5);
    x = runner.x + ux * run;
    z = runner.z + uz * run;
  }
  const length = Math.hypot(x - from.x, z - from.z);
  // Not before it takes him past the man; until then the wall holds the ball.
  const foe = match.players[c.foe];
  if (foe && (x - foe.x - (foe.vx || 0) * .4) * dir < 1) return null;
  if (length < 3.5 || length > 21 || Math.abs(x) > 50 || (x - from.x) * dir < -7) return null;
  if (laneWidth(match, runner.team, from, { x, z }) < 1.25) return null;
  return { x, z, peak: .1 + length * .012, speed: groundSpeed(length), quick: true };
}
