import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../src/simulation.js';
import { assignMarks, laneWidth } from '../src/combination.js';
import { lcg } from '../src/seeded.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Two attackers and one defender on an otherwise empty stretch of grass.
function duelScene() {
  const m = new Match(() => {}, lcg(2));
  m.kicking = null;
  for (const p of m.players) Object.assign(p, { x: p.team ? 45 : -45, z: p.slot * 5 - 25, vx: 0, vz: 0 });
  const [a, b, d] = [m.players[6], m.players[7], m.players[13]];
  Object.assign(a, { x: 0, z: 0, angle: Math.PI / 2 });
  Object.assign(b, { x: 4, z: 9 });
  Object.assign(d, { x: 4, z: 0 });
  m.owner = a;
  m.ball = { x: .4, z: 0, y: .15 };
  m.cooldown = 0;
  return { m, a, b, d };
}

test('no two defenders mark the same man, and a marker keeps his man', () => {
  const m = new Match(() => {}, lcg(4));
  for (const p of m.players) if (p.team === 0 && p.slot > 4) p.x += 35; // the attack is on
  m.ball = { x: 15, z: 0, y: .15 };
  const zones = m.players.filter(p => p.team === 1 && p.slot > 0 && p.slot < 9).map(p => [p.id, m.zone(p, false)]);
  assignMarks(m, 1, zones);
  const first = new Map(m.marks);
  assert.ok(first.size >= 4);
  assert.equal(new Set(first.values()).size, first.size);
  assert.ok([...first.values()].every(id => m.players[id].team === 0));
  assignMarks(m, 1, zones);
  assert.deepEqual([...m.marks].sort(), [...first].sort());
});

test('a lane is as wide as the nearest opponent beside it, not behind the passer', () => {
  const { m, a, b, d } = duelScene();
  assert.ok(laneWidth(m, 0, a, b) > 2);
  Object.assign(d, { x: 2, z: 4.5 });
  assert.ok(laneWidth(m, 0, a, b) < .5);
  Object.assign(d, { x: -2, z: -4.5 });
  assert.ok(laneWidth(m, 0, a, b) > 5);
});

test('a one-two takes the runner past his man with the ball', () => {
  const events = [], { m, a, b, d } = duelScene();
  m.onEvent = title => events.push(title);
  m.prepareKick(b, false, { x: b.x, z: b.z, peak: .2, speed: 17, quick: true, oneTwo: true });
  for (let i = 0; i < 300 && !(events.includes('ONE TWO') && m.owner === a); i++) m.update(1 / 60);
  assert.ok(events.includes('ONE TWO'));
  assert.equal(m.owner, a);
  assert.ok(a.x > d.x + .5, `runner at ${a.x}, opponent at ${d.x}`);
});

test('markers are drawn to the ball and the pass goes to the man they left', () => {
  let charges = 0, punished = 0, dash = 0, passes = 0, short = 0, oneTwos = 0;
  for (const seed of [1, 2, 3]) {
    const m = new Match(title => { oneTwos += title === 'ONE TWO'; }, lcg(seed));
    let charge = null, flight = null;
    for (let i = 0; i < 14000; i++) {
      m.update(1 / 60);
      if (m.charge && m.charge !== charge && m.charge.left !== null) charges++;
      charge = m.charge;
      if (charge) dash = Math.max(dash, m.players[charge.player].speed);
      const f = m.flight;
      if (f && f !== flight && !f.shot && !f.header && !m.setPiece) {
        passes++;
        if (Math.hypot(f.tx - f.x, f.tz - f.z) < 15) short++;
        if (charge?.left === f.target && gap(m.players[charge.player], m.players[f.target]) > 3) punished++;
      }
      flight = f;
    }
  }
  assert.ok(charges >= 15, `${charges} charges`);
  assert.ok(punished >= 5, `${punished} passes to the man left alone`);
  assert.ok(dash > 6, `${dash} m/s`);
  assert.ok(short / passes > .55, `${short} short of ${passes}`);
  assert.ok(oneTwos >= 5, `${oneTwos} one-twos`);
});
