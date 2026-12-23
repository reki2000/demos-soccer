import test from 'node:test';
import assert from 'node:assert/strict';
import { Match, countries } from '../src/simulation.js';
import { assignProfiles } from '../src/roster.js';
import { lcg } from '../src/seeded.js';
import { inBox, wallFor, waitingSpots } from '../src/set-play.js';
import { isOffside, book } from '../src/rules.js';
import { Highlights } from '../src/highlights.js';
import { Director, celebrationCut } from '../src/director.js';
import { createSidelines, updateSidelines, disposeSidelines } from '../src/sidelines.js';

const DT = 1 / 30;
function game(seed = 5) {
  const events = [], m = new Match(title => events.push(title), lcg(seed));
  assignProfiles(m, countries);
  return { m, events, run: (seconds, also = () => {}) => { for (let t = 0; t < seconds; t += DT) { m.update(DT); also(); } } };
}
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function score(m, scorer = 9) {
  const dir = m.direction(scorer < 11 ? 0 : 1);
  m.lastTouchPlayer = scorer; m.lastTouch = scorer < 11 ? 0 : 1;
  m.dropPlay(); m.pause = 0; m.restart = null;
  m.ball = { x: 52.7 * dir, y: .5, z: 0 };
  assert.ok(m.checkBoundary());
}

test('an offside receiver is flagged on the first touch, not when the ball is played', () => {
  const { m, events } = game();
  const passer = m.players[6], runner = m.players[9];
  Object.assign(passer, { x: 5, z: 0 }); Object.assign(runner, { x: 40, z: 0 });
  for (const p of m.players) if (p.team === 1 && p.slot) p.x = 20;
  m.owner = passer; m.ball = { x: 5, y: .15, z: 0 };
  assert.ok(isOffside(m, runner));
  m.random = () => .5;
  m.kick(runner);
  assert.equal(m.restart, null);
  m.startControl(runner, 'foot');
  assert.equal(m.restart.call, 'offside');
  assert.equal(m.restart.team, 1);
  assert.deepEqual(m.offsides, [1, 0]);
  assert.ok(events.includes('OFFSIDE'));
});

test('level with the ball, behind it or in the own half nobody is offside', () => {
  const { m } = game();
  for (const p of m.players) if (p.team === 1 && p.slot) p.x = -10;
  m.ball = { x: 30, y: .15, z: 0 };
  assert.equal(isOffside(m, Object.assign(m.players[9], { x: 29.9 })), false);
  m.ball.x = -30;
  assert.equal(isOffside(m, Object.assign(m.players[9], { x: -1 })), false);
  assert.equal(isOffside(m, Object.assign(m.players[9], { x: 20 })), true);
});

test('a second yellow is a red, and the player leaves without ever taking part again', () => {
  const { m, run } = game();
  const p = m.players[12];
  assert.equal(book(m, p, 'yellow'), 'yellow');
  assert.equal(book(m, p, 'yellow'), 'red');
  m.sendOff(p);
  run(40);
  assert.equal(m.onPitch.length, 21);
  assert.ok(p.gone && Math.abs(p.z) > 34);
  for (let t = 0; t < 400 && !m.ended; t += DT) { m.update(DT); assert.notEqual(m.owner, p); }
  m.reset();
  assert.equal(m.onPitch.length, 22);
  assert.equal(m.players[12].sentOff, false);
});

test('a dismissed centre forward is replaced at kick-off and at the penalty spot', () => {
  const { m, run } = game();
  m.sendOff(m.players[9]);
  m.kickoff(0);
  assert.ok(m.owner && m.owner.team === 0 && !m.owner.sentOff);
  assert.ok(gap(m.owner, { x: 0, z: 0 }) < 1);
  m.stopForRestart('penalty', 0, 3, { x: 41.5, z: 0 }, { call: 'penalty' });
  run(8);
  assert.notEqual(m.lastTouchPlayer, 9);
});

test('at a penalty everyone else waits outside the box and the arc', () => {
  const { m } = game(), dir = m.direction(0);
  m.stopForRestart('penalty', 0, 6, { x: 41.5 * dir, z: 0 }, { call: 'penalty' });
  for (let k = 0; k < 900 && !m.flight; k++) {
    m.update(DT);
    if (m.setPiece?.phase === 'runup') {
      for (const p of m.onPitch) {
        if (p.id === m.setPiece.player || p.id === 11) continue;
        assert.ok(!inBox(p.x, p.z, dir) && gap(p, m.setPiece.spot) > 9.1, `player ${p.id}`);
      }
      assert.ok(Math.abs(m.players[11].x * dir - 52.2) < .6);
    }
  }
  assert.ok(m.flight?.shot);
  assert.ok(m.players[11].dive, 'the keeper commits to a side');
});

test('penalties are mostly, not always, scored', () => {
  let goals = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { m } = game(seed);
    m.stopForRestart('penalty', 0, .5, { x: 41.5, z: 0 }, { call: 'penalty' });
    for (let k = 0; k < 900 && !m.flight; k++) m.update(DT);
    for (let k = 0; k < 40 && !m.celebration; k++) m.update(DT);
    goals += m.score[0];
  }
  assert.ok(goals > 60 * .6 && goals < 60 * .93, `${goals} of 60`);
});

test('corners fill the box and the ball is hung up in front of goal', () => {
  const { m, run } = game();
  // Play was already near that end.
  for (const p of m.players) if (p.slot) p.x = 20 + p.slot * 2;
  m.stopForRestart('corner', 0, 3.4, { x: 52, z: 33.5 });
  run(3.3);
  const near = team => m.players.filter(p => p.team === team && p.slot && p.x > 34 && Math.abs(p.z) < 14).length;
  assert.ok(near(0) >= 5 && near(1) >= 6, `${near(0)} v ${near(1)}`);
  for (let k = 0; k < 600 && !m.flight; k++) m.update(DT);
  assert.ok(m.flight.cross && m.flight.lofted);
  assert.ok(m.flight.tx > 38 && Math.abs(m.flight.tz) < 10);
  assert.equal(m.offside, null, 'nobody is offside from a corner');
});

test('a free kick in range faces a wall ten yards away and between ball and goal', () => {
  const { m } = game(), spot = { x: 30, z: 6 };
  const wall = wallFor(m, 0, spot);
  assert.ok(wall.length >= 4);
  for (const p of wall) assert.ok(gap(p, spot) >= 9.15 && gap(p, spot) < 10 && p.x > spot.x);
  const spots = [...waitingSpots(m, 'freeKick', 0, spot, m.players[9])];
  assert.ok(spots.every(([, p]) => Number.isFinite(p.x + p.z) && Math.abs(p.x) <= 52.5 && Math.abs(p.z) <= 34));
});

test('a blocked shot is deflected and can go behind for a corner', () => {
  const { m, events } = game();
  const dir = m.direction(0), blocker = m.players[12];
  m.owner = null;
  m.flight = { from: 0, passer: 9, target: null, x: 36 * dir, z: 0, tx: 54 * dir, tz: 0, progress: .1, duration: .6, shot: true, peak: .5, startY: .15 };
  Object.assign(blocker, { x: 39 * dir, z: 0 });
  m.ball = { x: 38 * dir, y: .3, z: 0 };
  m.random = () => .5;
  m.updateFlight(DT);
  assert.ok(events.includes('BLOCKED'));
  assert.equal(m.lastTouch, 1);
  assert.equal(m.lastTouchPlayer === 12, false, 'the shooter keeps the credit');
  m.ball = { x: 53 * dir, y: .15, z: 9 };
  m.checkBoundary();
  assert.equal(m.restart.type, 'corner');
  assert.deepEqual(m.corners, [1, 0]);
});

test('the video review takes back a goal that began offside', () => {
  const { m, events } = game();
  m.tainted = { team: 0, player: 9, spot: { x: 38, z: 4 } };
  score(m);
  assert.deepEqual(m.score, [1, 0]);
  for (let k = 0; k < 900 && !m.setPiece; k++) m.update(DT);
  assert.deepEqual(m.score, [0, 0]);
  assert.deepEqual(events.filter(e => ['GOAL!', 'VAR CHECK', 'NO GOAL', 'KICK OFF'].includes(e)), ['GOAL!', 'VAR CHECK', 'NO GOAL']);
  assert.equal(m.setPiece.type, 'freeKick');
  assert.equal(m.setPiece.team, 1);
});

test('team-mates pile onto the scorer, one of them on his back', () => {
  const { m, run } = game();
  for (const p of m.players) if (p.team === 0 && p.slot) Object.assign(p, { x: 40, z: p.slot });
  score(m);
  m.celebration.style = 'fists';
  m.players[9].emote = 'fists';
  run(7);
  const scorer = m.players[9], friends = m.celebration.friends.map(id => m.players[id]);
  assert.ok(friends.every(p => gap(p, scorer) < 1.8));
  const rider = friends.find(p => p.emote === 'piggyback');
  assert.ok(rider && rider.jump > .4);
  run(2.5);
  assert.ok(m.players.every(p => !p.jump));
});

test('every goal gets a second look from two angles and then the match goes on', () => {
  const { m, run } = game(), film = new Highlights();
  run(4, () => film.capture(DT, m));
  score(m);
  film.event('GOAL!', m);
  while (m.celebration.phase === 'celebrate') { m.update(DT); film.capture(DT, m); }
  assert.equal(film.startInstant(), true);
  const angles = new Set(), live = JSON.stringify(m.players.map(p => p.x));
  let seconds = 0, view;
  while ((view = film.updateInstant(DT, m))) { angles.add(view.replay.angle); seconds += DT; assert.equal(view.celebration, null); }
  assert.deepEqual([...angles], ['behind', 'low']);
  assert.ok(seconds > 4 && seconds < 14, `${seconds}s`);
  assert.equal(JSON.stringify(m.players.map(p => p.x)), live);
  assert.equal(film.startInstant(), false, 'the same goal is not shown twice');
});

test('the director cuts between scorer, supporters, beaten rival and the pile', () => {
  const { m } = game(), director = new Director(), seen = [];
  score(m);
  while (m.celebration.phase === 'celebrate') {
    const plan = director.choose(m, 'follow', { x: 0, z: 0, angle: 0 });
    assert.ok(plan.shot.flat().every(Number.isFinite));
    if (plan.cut) seen.push(plan.key);
    m.update(DT);
  }
  assert.equal(seen.length, 5);
  assert.deepEqual([...seen].sort(), ['goal crowd', 'goal huddle', 'goal net', 'goal rival', 'goal scorer']);
  assert.equal(celebrationCut({ elapsed: .1, scorer: 9 }), 'net');
});

test('stoppage close-ups leave the tactical and free cameras alone', () => {
  const { m, run } = game();
  m.stopForRestart('freeKick', 0, 6, { x: 0, z: 0 }, { call: 'foul', focus: 14 });
  run(1);
  const shot = mode => new Director().choose(m, mode, { x: 0, z: 0, angle: 0 });
  assert.equal(shot('follow').key, 'face 14');
  assert.equal(shot('tactical'), null);
  assert.equal(shot('free'), null);
});

test('the referee holds up the card and the bench runs out for a goal', () => {
  const { m, run } = game(), sidelines = createSidelines(countries);
  const step = () => updateSidelines(sidelines, m, DT, true);
  run(1, step);
  const offender = m.players[14];
  m.stopForRestart('freeKick', 0, 5.2, { x: offender.x, z: offender.z }, { call: 'foul', focus: 14, card: { type: 'yellow', player: 14 } });
  let shown = 0;
  run(5, () => { step(); if (sidelines.refs[0].card.visible) shown += DT; });
  assert.ok(shown > 1.5, `${shown}s`);
  assert.equal(m.cards[1].yellow, 1);
  score(m);
  run(6, step);
  const bench = team => sidelines.reserves.filter(r => r.state.team === team);
  assert.ok(bench(0).every(r => r.up === 1 && r.state.z < 37));
  assert.ok(bench(1).every(r => r.up === 0));
  run(30, step);
  assert.ok(bench(0).every(r => r.up === 0), 'back in their seats');
  disposeSidelines(sidelines);
});
