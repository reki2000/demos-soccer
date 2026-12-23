import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SHAPES, handJoints, updateHands } from '../src/hands.js';
import { Match, countries } from '../src/simulation.js';
import { Highlights } from '../src/highlights.js';
import { createPlayer, disposePlayer } from '../src/player.js';
import { posePlayer } from '../src/player-pose.js';
import { lcg } from '../src/seeded.js';
import { angleDelta } from '../src/math.js';
import { BasketballMatch, SQUADS } from '../basketball/simulation.js';
import { createAthlete } from '../basketball/athlete.js';
import { poseAthlete } from '../basketball/athlete-pose.js';

const tips = name => handJoints(SHAPES[name]).map(finger => finger.at(-1));
test('the thumb lies over a closed fist and stands off an open hand', () => {
  const [index, middle, , , thumb] = tips('fist'), joints = handJoints(SHAPES.fist);
  // Across the middle bones of index and middle finger, outside of them.
  assert.ok(thumb.x < joints[0][1].x && thumb.x > joints[2][1].x);
  assert.ok(thumb.z > Math.max(index.z, middle.z));
  const open = tips('open');
  assert.ok(open[4].distanceTo(open[0]) > .09, 'the open thumb points away from the index finger');
  assert.ok(open[0].y < index.y - .06, 'open fingers are long, closed ones folded');
  assert.ok(tips('relaxed')[4].distanceTo(tips('relaxed')[0]) < open[4].distanceTo(open[0]));
  // Neither the thumb nor a finger may pass through the palm.
  for (const name of Object.keys(SHAPES)) for (const p of handJoints(SHAPES[name]).flatMap(f => f.slice(1))) {
    assert.ok(p.y < -.088 || Math.abs(p.x) > .036 || p.z > .008, `${name} ${p.toArray()}`);
  }
});

test('from afar a hand still shows open or closed, and turns its palm', () => {
  const p = { id: 3, slot: 3, x: 0, z: 0, angle: 0, speed: 0, running: 0, phase: 0, action: 'idle' };
  const model = createPlayer(p, countries[0]), camera = new THREE.PerspectiveCamera(40, 1);
  camera.position.set(0, 1.5, 60);
  camera.updateMatrixWorld();
  const shown = emote => {
    p.emote = emote; p.emoteTime = 1;
    posePlayer(model, p);
    updateHands(model, p, null, camera, 0);
    return model.arms.map(({ hand }) => hand.open.scale.x > 0 && !hand.closed.scale.x ? 'open' : hand.closed.scale.x > 0 && !hand.open.scale.x ? 'closed' : 'both');
  };
  assert.deepEqual(shown('cheer'), ['open', 'open']);
  assert.ok(Math.abs(Math.abs(model.arms[0].hand.open.rotation.y) - Math.PI) < 1e-6);
  assert.deepEqual(shown('fists'), ['closed', 'closed']);
  disposePlayer(model);
});

const bearing = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
const facing = head => { const v = head.getWorldDirection(new THREE.Vector3()); return Math.atan2(v.x, v.z); };
const median = list => list.sort((a, b) => a - b)[list.length >> 1];

test('footballers find their man with a look before they pass', () => {
  const m = new Match(() => {}, lcg(5)), models = m.players.map(p => createPlayer(p, countries[p.team]));
  const best = [], looks = [];
  let looking = null;
  for (let i = 0; i < 9000 && best.length < 12; i++) {
    m.update(1 / 60);
    const p = m.owner;
    if (p) posePlayer(models[p.id], p, m.ball, m.flight, 1 / 60);
    if (m.passing && looking?.target !== m.passing.target) looking = { from: p, target: m.passing.target, off: 9, frames: 0 };
    if (!looking) continue;
    if (p !== looking.from || m.pause) {
      if (m.flight && m.flight.passer === looking.from.id && m.flight.target === looking.target.id) { best.push(looking.off); looks.push(looking.frames / 60); }
      looking = null;
      continue;
    }
    models[p.id].g.updateMatrixWorld(true);
    if (p.look) looking.frames++;
    looking.off = Math.min(looking.off, Math.abs(angleDelta(facing(models[p.id].head), bearing(p, looking.target))));
  }
  assert.ok(best.length >= 8, `${best.length} passes`);
  assert.ok(median(best) < .25, `off by ${median(best)}`);
  assert.ok(median(looks) > .25, `looked for ${median(looks)} s`);
  const recorder = new Highlights();
  m.players[0].look = 1; m.players[0].lookX = 7; m.players[0].lookZ = 3;
  recorder.capture(1 / 30, m);
  assert.deepEqual([recorder.ring[0].players[0].look, recorder.ring[0].players[0].lookX], [1, 7]);
});

test('basketball passers look at the receiver until the ball has left', () => {
  const m = new BasketballMatch(() => {}, lcg(4)), models = m.players.map(p => createAthlete(p, SQUADS[p.team]));
  const off = [];
  let last = null;
  for (let i = 0; i < 9000 && off.length < 15; i++) {
    m.update(1 / 60);
    for (const p of m.players) poseAthlete(models[p.id], p, m, 1 / 60);
    if (m.flight?.kind === 'pass' && m.flight !== last && m.flight.stage !== 'gather') {
      last = m.flight;
      const from = m.players[last.from], head = models[from.id].head;
      assert.equal(from.eyeOn, last.to);
      models[from.id].g.updateMatrixWorld(true);
      off.push(Math.abs(angleDelta(facing(head), bearing(from, m.players[last.to]))));
    }
  }
  assert.ok(off.length >= 10);
  assert.ok(median(off) < .3, `off by ${median(off)}`);
});

test('a throw-in is held between both palms, thumbs side of the ball', () => {
  for (const id of [2, 7, 9]) {
    const m = new Match(() => {}, lcg(id));
    m.players[id].x = 10; m.players[id].z = 33;
    m.beginSetPiece('throwIn', 0, { x: 10, z: 34.3 });
    const p = m.players[m.setPiece.player], model = createPlayer(p, countries[0]);
    for (let i = 0; i < 30; i++) {
      m.update(1 / 60);
      posePlayer(model, p, m.ball, m.flight, 1 / 60);
      if (i < 12) continue;
      model.g.updateMatrixWorld(true);
      const palms = model.arms.map(arm => arm.palm.getWorldPosition(new THREE.Vector3()));
      for (const palm of palms) assert.ok(palm.distanceTo(new THREE.Vector3(m.ball.x, m.ball.y, m.ball.z)) < .19, `frame ${i}: ${palm.distanceTo(m.ball)}`);
      assert.ok(palms[0].distanceTo(palms[1]) > .17);
    }
    disposePlayer(model);
  }
});
