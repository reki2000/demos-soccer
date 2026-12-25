import test from 'node:test';
import assert from 'node:assert/strict';
import { Raycaster, Vector3 } from 'three';
import { Adverts, SPONSORS, GOAL_ROW, adPanels, adRibbon } from '../src/adverts.js';
import { ringPath, sweep } from '../src/bowl.js';
import { createBoards } from '../src/venue.js';
import { arenaSeats, FLOOR } from '../basketball/stands.js';
import { createArena } from '../basketball/arena.js';
import { ScoreScreen } from '../src/score-screen.js';
import { SQUADS } from '../basketball/simulation.js';
import { lcg } from '../src/seeded.js';

// The text of a quad must run left to right for someone at `viewer`.
function readsFrom(geometry, quad, viewer) {
  const p = geometry.attributes.position, at = i => new Vector3().fromBufferAttribute(p, quad * 4 + i);
  const [left, right, top] = [at(0), at(1), at(3)];
  const facing = right.clone().sub(left).cross(top.clone().sub(left));
  return facing.dot(viewer.clone().sub(left)) > 0;
}

test('LED boards roll through every sponsor and hold a goal message', () => {
  const adverts = new Adverts();
  createBoards(adverts);
  // Boards that play the same spot are one mesh.
  assert.ok(adverts.boards.length >= 6);
  const board = adverts.boards[0], seen = new Set();
  for (let i = 0; i < 60 * SPONSORS.length * 9; i++) { adverts.update(1 / 30); seen.add(board.row); }
  for (let row = 0; row < SPONSORS.length * 2; row++) assert.ok(seen.has(row), 'row ' + row);
  for (let i = 0; i < 90; i++) adverts.update(1 / 30, GOAL_ROW);
  assert.ok(adverts.boards.every(b => b.row === GOAL_ROW && b.show.y === GOAL_ROW && b.show.z === 1 && b.fx.y > .5));
});

test('advert text reads the right way round from the field of play', () => {
  const group = createBoards(new Adverts()), viewer = new Vector3(0, 1.5, 0);
  for (const mesh of group.children) {
    if (mesh.material.color.getHex() === 0x15191c) continue; // the casings behind them
    const quads = mesh.geometry.attributes.position.count / 4;
    for (let q = 0; q < quads; q++) assert.ok(readsFrom(mesh.geometry, q, viewer));
  }
  const ribbon = adRibbon(ringPath(FLOOR), 10, 7, 8);
  for (let q = 0; q < ribbon.attributes.position.count / 4; q++) assert.ok(readsFrom(ribbon, q, viewer));
  assert.equal(adPanels([{ from: [0, 0], to: [16, 0], bottom: 0, top: 1 }]).attributes.uv.getX(1), 2);
});

test('swept treads face up and risers face the field', () => {
  const geometry = sweep(ringPath({ hx: 20, hz: 12, r: 3 }), [[0, 0, 0, 1], [0, 1, 1, 1]]);
  const p = geometry.attributes.position, n = geometry.attributes.normal, index = geometry.index;
  const at = (a, i) => new Vector3().fromBufferAttribute(a, i);
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => index.getX(i + k));
    const face = at(p, b).sub(at(p, a)).cross(at(p, c).sub(at(p, a)));
    if (face.length() > 1e-6) assert.ok(face.dot(at(n, a)) > 0);
    if (n.getY(a) < .5) assert.ok(at(n, a).dot(at(p, a).setY(0)) < 0);
  }
});

test('arena keeps spectators off the court and its walls close the view', () => {
  const people = arenaSeats(lcg(795));
  assert.ok(people.length > 2000);
  assert.ok(people.every(p => Math.abs(p.x) > 16 || Math.abs(p.z) > 9.6));
  const { group } = createArena(new Adverts(), new ScoreScreen(), SQUADS.slice(0, 2));
  group.updateMatrixWorld(true);
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2;
    const ray = new Raycaster(new Vector3(0, 2, 0), new Vector3(Math.cos(a), .35, Math.sin(a)).normalize(), 0, 70);
    assert.ok(ray.intersectObject(group, true).length > 0, 'open at ' + a);
  }
});
