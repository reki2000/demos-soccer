import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Match, countries } from '../src/simulation.js';
import { GoalNet, GOAL, netDepth } from '../src/goal-net.js';
import { createPlayer } from '../src/player.js';
import { lcg } from '../src/seeded.js';

test('at kick-off both sides wait in their own half and the ball is played back', () => {
  for (const formation of ['4-3-3', '4-4-2', '3-5-2']) for (const team of [0, 1]) {
    const m = new Match(() => {}, lcg(3));
    m.settings.forEach(s => { s.formation = formation; });
    m.kickoff(team);
    let ticks = 0;
    for (; ticks < 600 && !m.flight; ticks++) {
      for (const p of m.players) {
        assert.ok(p.x * m.direction(p.team) < .1, `player ${p.id} over the line at ${ticks}`);
        if (p.team !== team) assert.ok(Math.hypot(p.x, p.z) > 9.1, `player ${p.id} inside the circle`);
      }
      m.update(1 / 60);
    }
    assert.ok(ticks > 60 && ticks < 300, `kicked after ${ticks}`);
    assert.equal(m.flight.from, team);
    assert.ok(m.flight.tx * m.direction(team) < -5, 'towards the own goal');
    const { target } = m.flight;
    for (let i = 0; i < 200 && !m.owner; i++) m.update(1 / 60);
    assert.equal(m.owner.id, target);
  }
});

test('the net hangs still on its frame, bulges round the ball and swings back', () => {
  for (const direction of [-1, 1]) {
    const net = new GoalNet(direction), rest = net.at.slice(), away = { x: 0, y: .15, z: 0 };
    net.update(1 / 60, away);
    assert.deepEqual(net.at, rest);
    const bulge = () => { let most = 0; for (let i = 0; i < rest.length; i += 3) most = Math.max(most, net.at[i] - rest[i]); return most; };
    const wall = netDepth(1.1), ball = { x: 0, y: 1.1, z: .6 };
    for (let i = 0; i <= 12; i++) { ball.x = direction * (52.5 + wall - .5 + i * .07); net.update(1 / 60, ball); }
    assert.ok(bulge() > .2, `bulge ${bulge()}`);
    // Nothing of the rear has let the ball through, and the ties hold.
    const local = wall - .5 + 12 * .07;
    for (let i = 0; i < net.pins.length; i++) {
      const [x, y, z] = net.at.slice(i * 3, i * 3 + 3);
      assert.ok(Number.isFinite(x + y + z));
      if (net.pins[i]) assert.ok(Math.abs(x - rest[i * 3]) < 1e-6);
      else if (net.face[i] === 0 && Math.hypot(y - ball.y, z - ball.z * direction) < .12) assert.ok(x > local, `knot at ${x}`);
    }
    for (let i = 0; i < 170; i++) net.update(1 / 60, away);
    assert.ok(bulge() < .12, `left ${bulge()}`);
  }
  assert.ok(netDepth(0) === GOAL.depth);
});

test('a goal is caught by the net, which gives before it stops the ball', () => {
  const m = new Match(() => {}, lcg(2)), dir = m.direction(0);
  m.dropPlay();
  m.flight = { from: 0, passer: 9, target: null, x: 40 * dir, z: 0, tx: 54 * dir, tz: 1, progress: .9, duration: .5, shot: true, startY: .15, peak: 1.4 };
  m.players[11].z = 12;
  let deepest = 0;
  for (let i = 0; i < 400; i++) { m.update(1 / 60); if (m.celebration) deepest = Math.max(deepest, m.ball.x * dir - 52.5); }
  assert.ok(m.celebration);
  assert.ok(deepest > 2 && deepest < 3.01, `deepest ${deepest}`);
  assert.ok(m.ball.x * dir - 52.5 < 2.45 && m.ball.y < .2);
});

test('every face has bright eye whites wider than the iris and a closed chin', () => {
  for (const team of countries) for (const slot of [2, 7]) {
    const model = createPlayer({ id: slot, slot, team: 0 }, team), meshes = [];
    model.head.traverse(o => { if (o.isLOD) meshes.push(...o.levels[0].object.children); });
    const width = o => { o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox; return b.max.x - b.min.x; };
    const white = meshes.find(o => o.material.color.getHex() === 0xffffff);
    assert.ok(white, 'white');
    assert.ok(width(white) > width(meshes[meshes.indexOf(white) + 1]) + .02);
    // Seen from the front the face reaches down to the tip of the chin.
    const ray = new THREE.Raycaster(new THREE.Vector3(0, .175, 2), new THREE.Vector3(0, 0, -1)), skin = new THREE.Mesh(meshes[0].geometry);
    const [hit] = ray.intersectObject(skin);
    assert.ok(hit && hit.point.z > .15, 'chin');
  }
});
