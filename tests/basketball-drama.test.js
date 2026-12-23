import test from 'node:test';
import assert from 'node:assert/strict';
import { BasketballMatch, COURT, SQUADS, playerNames } from '../basketball/simulation.js';
import { throwLob, lobTarget, stepBack, clearPath, callCharge, wantsTimeout, huddleSpot, FOUL_LIMIT, TIMEOUT_SECONDS } from '../basketball/plays.js';
import { Highlights, cutsOf } from '../basketball/highlights.js';
import { CourtDirector } from '../basketball/director.js';
import { createBasketballCommentary } from '../basketball/commentary.js';
import { lcg } from '../src/seeded.js';

function game(random = () => .5) {
  const events = [], match = new BasketballMatch((type, data) => events.push({ type, ...data }), random);
  return { match, events, of: type => events.filter(e => e.type === type) };
}
// Everybody far from the play, out of its way.
function clearFloor(match, ...keep) {
  for (const p of match.players) if (!keep.includes(p)) { p.x = -match.direction(0) * 10; p.z = p.id * 1.4 - 6; }
}
const until = (match, done, limit = 60, step = 1 / 30) => {
  for (let t = 0; t < limit && !done(); t += step) match.update(step);
  assert.ok(done(), `nothing after ${limit} s`);
};

test('a lob is caught above the rim and finished in the same jump', () => {
  const { match, of } = game(() => .1), [from, , , , to] = match.players, d = match.direction(0), hoop = match.basket(0);
  clearFloor(match, from, to);
  Object.assign(from, { x: hoop.x - d * 7, z: -2 });
  Object.assign(to, { x: hoop.x - d * 3, z: 1.2, plan: 'cut' });
  assert.equal(lobTarget(match, from), to);
  match.syncHeldBall();
  throwLob(match, from, to);
  let airborne = false;
  until(match, () => { if (match.flight?.oop) airborne ||= to.jump?.type === 'dunk'; assert.ok(Number.isFinite(match.ball.x + match.ball.y)); return of('score').length; }, 6);
  assert.ok(airborne);
  assert.deepEqual(match.score, [2, 0]);
  assert.ok(of('score')[0].oop && of('score')[0].big);
});

test('a step-back opens room, then the shot follows', () => {
  const { match, of } = game(), p = match.owner, hoop = match.basket(0), d = match.direction(0), q = match.players[5];
  Object.assign(p, { x: hoop.x - d * 5.5, z: 1 });
  Object.assign(q, { x: p.x + d * .9, z: 1 });
  match.syncHeldBall();
  const range = Math.hypot(p.x - hoop.x, p.z - hoop.z);
  stepBack(match, p, q);
  until(match, () => of('shot').length || match.owner !== p, 4);
  assert.equal(of('feint')[0].style, 'stepback');
  assert.ok(Math.hypot(p.x - hoop.x, p.z - hoop.z) > range + .8);
});

test('a breakaway is seen only with nobody in front', () => {
  const { match } = game(), p = match.owner, d = match.direction(0);
  clearFloor(match, p);
  Object.assign(p, { x: 0, z: 0 });
  assert.ok(clearPath(match, p));
  Object.assign(match.players[7], { x: d * 8, z: 1 });
  assert.ok(!clearPath(match, p));
});

test('running over a set defender is an offensive foul and a turnover', () => {
  const { match, of } = game(), p = match.owner, q = match.players[6];
  Object.assign(q, { x: p.x + .8, z: p.z });
  callCharge(match, p, q);
  assert.equal(of('charge')[0].victim, 6);
  assert.equal(match.playerFouls[p.id], 1);
  assert.equal(match.turnovers[0], 1);
  assert.ok(q.fall);
  until(match, () => match.owner && !(match.pause > 0), 20);
  assert.equal(match.possession, 1);
});

test('travelling hands the ball over', () => {
  const { match, of } = game();
  match.violation('travel');
  assert.equal(of('violation')[0].kind, 'travel');
  assert.equal(match.possession, 1);
});

test('a run of points brings a timeout: both teams huddle, then play goes on', () => {
  const { match, of } = game();
  match.run = { team: 0, points: 10 };
  match.lastTimeout = -100;
  assert.ok(wantsTimeout(match, 1) && !wantsTimeout(match, 0));
  match.startScoredInbound(1);
  assert.equal(of('timeout')[0].team, 1);
  for (let t = 0; t < TIMEOUT_SECONDS - 5; t += 1 / 30) match.update(1 / 30);
  for (const team of [0, 1]) {
    const c = huddleSpot(team), near = match.players.filter(p => p.team === team && Math.hypot(p.x - c.x, p.z - c.z) < 2.8);
    assert.ok(near.length >= 4, `team ${team}: ${near.length} in the huddle`);
  }
  until(match, () => match.owner && !(match.pause > 0) && !match.scoredInbound, 25);
  assert.equal(match.possession, 1);
});

test('five fouls end a player\'s night; a substitute with his own name comes on', () => {
  const { match, of } = game();
  match.playerFouls[3] = FOUL_LIMIT;
  const before = playerNames(SQUADS[0], match.players[3])[0];
  match.startScoredInbound(1);
  until(match, () => of('substitution').length, 20);
  assert.equal(of('substitution')[0].player, 3);
  assert.equal(match.playerFouls[3], 0);
  assert.notEqual(playerNames(SQUADS[0], match.players[3])[0], before);
  assert.equal(new Set(match.players.slice(0, 5).map(p => p.number)).size, 5);
});

test('a draw after four quarters goes to overtime', () => {
  const { match, of } = game();
  match.quarter = 4; match.score = [70, 70]; match.clock = .02;
  match.update(.05);
  assert.ok(!match.ended);
  assert.equal(match.quarter, 5);
  assert.equal(match.clock, 300);
  assert.ok(of('quarter')[0].overtime);
});

test('after the buzzer the winners mob one man, and somebody climbs on his back', () => {
  const { match } = game();
  match.quarter = 4; match.score = [70, 68]; match.points[2] = 30; match.clock = .02;
  match.update(.05);
  let lifted = 0;
  for (let i = 0; i < 180; i++) { match.updateAftermath(1 / 30); lifted = Math.max(lifted, ...match.players.map(p => p.lift || 0)); }
  const hero = match.players[match.after.hero];
  assert.equal(hero.team, 0);
  assert.ok(match.players.slice(0, 5).every(p => Math.hypot(p.x - hero.x, p.z - hero.z) < 3));
  assert.ok(lifted > .3);
});

// --- Replays and cameras ----------------------------------------------------
function recorded(kind, seed = 11) {
  const h = new Highlights();
  const match = new BasketballMatch((type, data) => h.event(type, data, match), lcg(seed));
  for (let i = 0; i < 60000 && !h.queued && !match.ended; i++) {
    match.update(1 / 30);
    h.capture(1 / 30, match);
    if (h.queued && h.queued.clip.kind !== kind) h.reset();
  }
  assert.ok(h.queued, `no ${kind} recorded`);
  return { h, match };
}

for (const kind of ['dunk', 'three', 'block']) test(`${kind}: shown again from other angles, without touching the game`, () => {
  const { h, match } = recorded(kind);
  assert.ok(h.play([h.queued.clip], true));
  const before = JSON.stringify([match.ball, match.score, match.players.map(p => [p.x, p.z])]), angles = new Set(), director = new CourtDirector();
  let previous = null, cuts = 0, picture = 0, distance = 9;
  for (let view; (view = h.update(1 / 60, match));) {
    picture += 1 / 60;
    const plan = director.choose(view, 'tactical');
    angles.add(view.replay.angle);
    if (plan.cut) { cuts++; previous = null; }
    assert.ok(plan.shot.flat().every(Number.isFinite));
    assert.ok(Math.abs(plan.shot[0][0]) < 16.2 && plan.shot[0][1] > .3);
    if (previous) for (const p of view.players) assert.ok(Math.hypot(p.x - previous[p.id].x, p.z - previous[p.id].z) < .25);
    previous = view.players;
    assert.equal(view.direction(0), match.direction(0));
    if (kind === 'dunk' && Math.abs(view.replay.sinceOut) < .05) distance = Math.min(distance, Math.abs(view.ball.y - COURT.rimHeight));
  }
  assert.ok(angles.size >= 2 && cuts === cutsOf(h.queued.clip).length);
  assert.ok(picture > 3 && picture < 10, `${picture.toFixed(1)} s`);
  if (kind === 'dunk') assert.ok(distance < .5);
  assert.equal(JSON.stringify([match.ball, match.score, match.players.map(p => [p.x, p.z])]), before);
  assert.equal(h.running, null);
});

test('replays wait for a dead ball, keep their distance and end in a digest', () => {
  const h = new Highlights(), starts = [];
  const match = new BasketballMatch((type, data) => h.event(type, data, match), lcg(5));
  for (let i = 0; i < 40000 && !match.ended; i++) {
    match.update(1 / 20);
    h.capture(1 / 20, match);
    if (h.startInstant(match)) { assert.ok(match.pause > 0 || match.freeThrows); starts.push(h.clock); h.skip(); assert.equal(h.running, null); }
  }
  assert.ok(starts.length >= 5, `${starts.length} replays`);
  assert.ok(h.clips.length <= 7);
  match.ended = true;
  assert.ok(h.startDigest());
  const order = h.running.cuts.map(c => c.clip.resultAt);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  while (h.running) h.skip();
  h.reset();
  assert.ok(!h.startDigest());
});

test('close-ups leave the viewer\'s overview alone and return after the play', () => {
  const match = new BasketballMatch(() => {}, lcg(3)), director = new CourtDirector(), seen = new Set();
  let live = 0;
  for (let i = 0; i < 30000 && !match.ended; i++) {
    match.update(1 / 20);
    const plan = director.choose(match, 'broadcast');
    if (!plan) { live++; continue; }
    seen.add(plan.key.split(' ')[0]);
    assert.ok(plan.shot.flat().every(Number.isFinite), plan.key);
    assert.ok(match.pause > 0 || match.freeThrows, `${plan.key} during live play`);
  }
  assert.ok(['scorer', 'line', 'release', 'foul'].every(k => seen.has(k)), [...seen].join());
  assert.ok(live > 15000);
  assert.equal(new CourtDirector().choose(match, 'tactical'), null);
});

test('new decisions and plays have their own words', () => {
  const describe = createBasketballCommentary(lcg(2)), { match } = game(), teams = SQUADS.slice(0, 2);
  const said = (type, info) => describe(type, info, match, teams);
  for (const [type, info] of [['block', { team: 1, player: 7, victim: 2 }], ['charge', { team: 0, player: 2, victim: 6 }], ['timeout', { team: 1, left: 1 }],
    ['out', { team: 1 }], ['substitution', { team: 0, player: 3 }], ['score', { team: 0, player: 4, points: 2, dunk: true, oop: true }]]) {
    assert.ok(said(type, info).length > 5, type);
    assert.doesNotMatch(said(type, info), /undefined|[{}]/);
  }
  assert.match(said('violation', { team: 0, kind: 'travel' }), /トラベリング/);
  assert.match(said('quarter', { overtime: true, completed: 4 }), /延長/);
  assert.match(describe.analysis('block', { team: 1, player: 7 }, match, teams), /センチ|シュート/);
});
