// Set pieces of the sport that go beyond pass-and-shoot: lobs, step-backs,
// breakaways, dead-ball business (timeouts, substitutions, throw-ins) and
// what the players do once the final buzzer has gone.
import { clamp } from '../src/math.js';
import { COURT } from './court.js';
import { startJump, startAct, startGlide, startFall, airTime, gesture } from './athletic-motion.js';
import { releasePoint, worldToLocal, PASS_GATHER } from './ball-motion.js';
import { setShape } from './tactics.js';

const { hypot, sin, cos, min, max, sign, atan2, PI } = Math;
const gap = (a, b) => hypot(a.x - b.x, a.z - b.z);
export const FOUL_LIMIT = 5;
export const TIMEOUT_SECONDS = 12;
// Where a team gathers in front of its own bench.
export const huddleSpot = team => ({ x: team ? 6.2 : -6.2, z: 6.9 });

// --- Alley-oop ------------------------------------------------------------
// A tall team-mate near the rim whom a passer from outside can throw it up to.
export function lobTarget(match, from) {
  const hoop = match.basket(from.team), range = gap(from, hoop);
  if (range < 4.2 || range > 10.5) return null;
  return match.players.find(p => p.team === from.team && p !== from && p.height >= 1.94 && !p.fall && !p.jump
    && ['cut', 'roll'].includes(p.plan) && (p.x - hoop.x) * match.direction(p.team) < -.3 && gap(p, hoop) > .9 && gap(p, hoop) < 4.4) ?? null;
}

export function throwLob(match, from, to) {
  const hoop = match.basket(from.team), inbound = match.direction(from.team);
  const duration = clamp(gap(to, hoop) / 3 + .35, 1.0, 1.7);
  const reach = 2.29 * to.height / 1.99, height = clamp(COURT.rimHeight + .32 - reach, .6, 1.24), air = airTime(height);
  from.heading = from.throwHeading = atan2(hoop.x - from.x, hoop.z - from.z);
  from.throwTime = PASS_GATHER + .3;
  match.flight = { kind: 'pass', style: 'lob', team: from.team, from: from.id, to: to.id, hand: to.shootHand,
    start: { ...match.ball }, local: worldToLocal(from, match.ball), release: releasePoint(from, 'overhead'),
    end: { x: hoop.x - inbound * .42, y: COURT.rimHeight + .30, z: clamp(to.z, -.3, .3) }, t: 0, duration, stage: 'gather',
    leap: { height, air, load: .22 } };
  startAct(from, 'pass', PASS_GATHER + .42, { style: 'overhead', gather: PASS_GATHER, still: PASS_GATHER + .12 });
  to.emote = null;
  startGlide(to, { x: hoop.x - inbound * .62, z: clamp(to.z, -.2, .2) }, duration);
  match.owner = null;
  match.ballControl = { mode: 'pass', hand: to.shootHand, from: from.id, to: to.id };
  match.emit('pass', { team: from.team, player: from.id, target: to.id, lob: true });
}

// The finisher leaves the floor so that the top of the jump meets the ball.
export function timeLobJump(match, f, elapsed) {
  const { height, air, load } = f.leap, p = match.players[f.to];
  if (f.leapt || f.duration - elapsed > load + air / 2) return;
  f.leapt = true;
  startJump(p, 'dunk', height, air, load);
  p.throwHeading = atan2(match.basket(p.team).x - p.x, -p.z);
  p.throwTime = load + air;
}

export function finishLob(match, f, target) {
  const p = match.players[f.to], hoop = match.basket(p.team), sample = match.random(), gather = .16;
  match.flight = { kind: 'shot', style: 'dunk', dunk: true, oop: true, hand: f.hand, gather, team: p.team, from: p.id, points: 2,
    made: sample < .86, arcHeight: 0, shootingFoul: false, start: { ...match.ball }, local: worldToLocal(p, match.ball),
    end: target(p, hoop, sample, .86), t: 0, duration: gather + .12, stage: 'gather',
    rim: { x: hoop.x - match.direction(p.team) * .12, y: COURT.rimHeight + .16, z: clamp(p.z, -.1, .1) } };
  match.flight.release = { ...match.flight.rim };
  p.action = 'shoot'; p.actionTime = .3;
  startAct(p, 'dunk', 1.1, { style: 'dunk', hand: f.hand, gather, load: 0, air: .5, still: 0 });
  match.passes[p.team]++;
  match.shots[p.team]++;
  match.ballControl = { mode: 'shot', from: p.id };
  match.emit('dunk', { team: p.team, player: p.id, passer: f.from, points: 2, distance: gap(p, hoop), oop: true });
}

// --- One against one --------------------------------------------------------
// Hop away from a tight defender, ball gathered, and shoot from there.
export function stepBack(match, p, defender) {
  const hoop = match.basket(p.team), away = atan2(p.x - hoop.x, p.z - hoop.z);
  p.throwHeading = away + PI;
  p.throwTime = .6;
  p.sure = true;
  startGlide(p, { x: p.x + sin(away) * 1.25, z: clamp(p.z + cos(away) * 1.25, -6.6, 6.6) }, .5);
  startAct(p, 'pump', .5);
  match.ballControl = { mode: 'pump', from: { ...match.ball }, hand: match.ballControl.hand, phase: 0, elapsed: 0, duration: .5 };
  defender.beaten = .6;
  match.decision = 0;
  match.emit('feint', { team: p.team, player: p.id, defender: defender.id, style: 'stepback' });
}

// Nobody between the ball and the basket: go.
export function clearPath(match, p) {
  const hoop = match.basket(p.team), range = gap(p, hoop);
  return range > 3 && match.players.every(q => q.team === p.team || q.fall || gap(q, hoop) > range - .3 || Math.abs(q.z - p.z) > 5);
}

// A defender who was there first takes the contact.
export function callCharge(match, carrier, defender) {
  const push = atan2(defender.x - carrier.x, defender.z - carrier.z), team = defender.team;
  match.turnovers[carrier.team]++;
  match.teamFouls[carrier.team]++;
  match.playerFouls[carrier.id]++;
  match.emit('charge', { team: carrier.team, player: carrier.id, victim: defender.id,
    teamFouls: match.teamFouls[carrier.team], playerFouls: match.playerFouls[carrier.id] });
  defender.vx += sin(push) * 1.1; defender.vz += cos(push) * 1.1;
  startFall(defender, 'barge', defender.id % 2 ? 1 : -1);
  const spilled = { ...match.ball };
  match.startPossession(team);
  match.ball = spilled;
  gesture(carrier, 'handsOnHead', 2.2);
  match.prepareInbound(team, 'foul', { exclude: defender.id, seconds: 2.4, velocity: { x: sin(push) * .8, y: .6, z: cos(push) * .8 } });
}

// --- Dead balls -------------------------------------------------------------
// Coaches stop a run, or draw up a play when the game is close and late.
export function wantsTimeout(match, team) {
  const behind = match.score[1 - team] - match.score[team], late = match.quarter >= 4 && match.clock < 50 && match.clock > 4;
  if (!match.timeouts[team] || match.elapsed - match.lastTimeout < 70 || match.clock < 4) return false;
  return match.run.team === 1 - team && match.run.points >= 9 || late && behind > 0 && behind <= 6;
}

export function beginTimeout(match, state, team) {
  match.timeouts[team]--;
  match.lastTimeout = match.elapsed;
  match.run.points = 0;
  state.timeout = { team };
  state.seconds = TIMEOUT_SECONDS;
  match.emit('timeout', { team, left: match.timeouts[team] });
}

// Everybody around the coach, then back out for the last seconds.
function huddle(match, state) {
  const back = state.time > state.seconds - 4.2;
  if (state.time < 1 || back && state.returned) return;
  if (back) {
    state.returned = true;
    setShape(match, state.team, {});
    return;
  }
  for (const p of match.players) {
    const c = huddleSpot(p.team), angle = PI + (p.slot - 2) * .95;
    p.targetX = c.x + sin(angle) * 1.35;
    p.targetZ = c.z + cos(angle) * 1.35 + .5;
    p.roam = 1.2;
    if (gap(p, { x: p.targetX, z: p.targetZ }) < .5 && !p.emote && p.id !== state.picker) gesture(p, ['handsOnHips', 'bentOver', 'handsOnHips', 'clap', 'handsOnHips'][p.slot], 3);
  }
}

// Five fouls: off the floor, and a team-mate comes on in his place.
export function beginSubstitution(match, state) {
  const p = match.players.find(q => match.playerFouls[q.id] >= FOUL_LIMIT && !q.fall && q.id !== state.picker);
  if (!p) return;
  state.sub = { player: p.id, done: false };
  state.seconds = max(state.seconds, 8);
  gesture(p, 'headDown', 3);
}
function substitute(match, state) {
  const { sub } = state, p = match.players[sub.player], door = { x: p.team ? 1.6 : -1.6, z: 7.9 };
  if (!sub.done) {
    p.targetX = door.x; p.targetZ = door.z; p.roam = 1.4;
    if (gap(p, door) > .45 && state.time < 9.5) return;
    sub.done = true;
    const out = { number: p.number, bench: p.bench };
    p.bench = p.bench == null ? 0 : p.bench + 1;
    p.look = 20 + p.id + p.bench * 10;
    p.number = [3, 9, 14, 21, 30][(p.slot + p.bench * 2) % 5] + p.bench * 40;
    match.playerFouls[p.id] = 0;
    match.emit('substitution', { team: p.team, player: p.id, out });
  }
  const hoop = match.basket(state.team), way = match.direction(state.team);
  p.targetX = hoop.x - way * (p.team === state.team ? 6.5 : 4.8);
  p.targetZ = 3.6;
}

export function updateDeadBall(match, state) {
  if (state.timeout) huddle(match, state);
  if (state.sub) substitute(match, state);
}

// The man taking the ball out needs somebody to throw it to.
export function showForInbound(match, state, spot) {
  const picker = match.players[state.picker];
  const mate = match.players[state.outlet ??= match.players.filter(p => p.team === picker.team && p !== picker && !p.fall && p.id !== state.sub?.player)
    .sort((a, b) => a.slot - b.slot)[0].id];
  const way = match.direction(state.team), side = sign(picker.z || 1);
  mate.targetX = clamp(spot.x + way * 3.6, -12.8, 12.8);
  mate.targetZ = clamp(spot.z - side * 2.1, -6, 6);
  return mate;
}

// --- Celebrations -----------------------------------------------------------
// Scorer and closest friend run at each other and meet in mid-air.
export function planBump(match, scorer) {
  const friend = match.players.filter(p => p.team === scorer.team && p !== scorer && !p.fall && !p.jump && gap(p, scorer) < 8)
    .sort((a, b) => gap(a, scorer) - gap(b, scorer))[0];
  if (friend) match.bump = { a: scorer.id, b: friend.id, t: 0, home: [scorer, friend].map(p => null) };
}
export function updateBump(match, dt) {
  const bump = match.bump;
  if (!bump) return;
  const pair = [match.players[bump.a], match.players[bump.b]];
  bump.t += dt;
  const finish = () => {
    pair.forEach((p, i) => { p.bump = null; if (bump.home[i]) [p.targetX, p.targetZ] = bump.home[i]; });
    match.bump = null;
  };
  if (bump.t > 5.5 || pair.some(p => p.fall) || match.owner) return finish();
  if (bump.t < .5 || !bump.off && pair[0].jump) return;
  if (bump.off) { if (pair.every(p => !p.jump)) finish(); return; }
  const [a, b] = pair, apart = gap(a, b);
  pair.forEach((p, i) => {
    const other = pair[1 - i];
    bump.home[i] ??= [p.targetX, p.targetZ];
    p.bump = other.id;
    p.targetX = other.x; p.targetZ = other.z;
    p.throwHeading = atan2(other.x - p.x, other.z - p.z); p.throwTime = .2;
  });
  if (apart > 1.35) return;
  bump.off = true;
  for (const p of pair) { startJump(p, 'bump', .34, undefined, .14); p.emote = null; gesture(p, 'bump', .95); p.cheerIn = null; }
}

// After the buzzer the winners swarm the man of the match; the beaten side
// trudges off towards its bench.
export function updateAftermath(match, dt) {
  if (!match.ended || dt <= 0) return;
  const after = match.after ??= begin(match);
  after.t += dt;
  const hero = match.players[after.hero];
  let place = 0;
  for (const p of match.players) {
    if (p === hero) { p.targetX = p.x; p.targetZ = p.z; }
    else if (p.team === hero.team && !after.tie) {
      const angle = after.bearing + place++ * PI / 2 + .5;
      p.targetX = hero.x + sin(angle) * 1.35; p.targetZ = hero.z + cos(angle) * 1.35;
      const near = gap(p, hero) < 1.8;
      if (p.id === after.rider) ride(p, hero, after, dt);
      else if (near) {
        p.throwHeading = atan2(hero.x - p.x, hero.z - p.z); p.throwTime = .2;
        if (!p.jump && !p.landing && (after.t * 1.1 + p.slot * .37) % 1.3 < dt) startJump(p, 'cheer', .24, undefined, .12);
      }
    } else {
      const c = huddleSpot(p.team);
      p.targetX = p.x + clamp(c.x + (p.slot - 2) * 1.5 - p.x, -.9, .9);
      p.targetZ = p.z + clamp(c.z - 1.6 - p.z, -.9, .9);
      if (after.t < 2.5) { p.targetX = p.x; p.targetZ = p.z; }
    }
  }
}
function ride(p, hero, after, dt) {
  if (!after.up && (gap(p, hero) > 1.75 || after.t < 1.5)) return;
  after.up = true;
  after.climb = min(1, (after.climb ?? 0) + dt / .5);
  const back = hero.heading + PI, k = 1 - Math.exp(-dt * 8);
  p.bump = hero.id;
  p.x += (hero.x + sin(back) * .30 - p.x) * k; p.z += (hero.z + cos(back) * .30 - p.z) * k;
  p.vx = p.vz = 0;
  p.targetX = p.x; p.targetZ = p.z;
  p.throwHeading = hero.heading; p.throwTime = .2;
  p.lift = .50 * after.climb;
  if (p.emote !== 'piggyback') gesture(p, 'piggyback', Infinity);
}
function begin(match) {
  const lead = match.score[0] - match.score[1], team = lead < 0 ? 1 : 0;
  const squad = match.players.filter(p => p.team === team);
  const hero = [...squad].sort((a, b) => match.points[b.id] - match.points[a.id])[0];
  const others = squad.filter(p => p !== hero).sort((a, b) => gap(a, hero) - gap(b, hero));
  for (const p of match.players) p.roam = 1;
  return { t: 0, hero: hero.id, rider: others[1].id, team, tie: !lead, bearing: hero.id };
}
