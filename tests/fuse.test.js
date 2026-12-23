import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPlayer, posePlayer } from '../src/player.js';
import { createAthlete } from '../basketball/athlete.js';
import { poseAthlete } from '../basketball/athlete-pose.js';
import { BasketballMatch, SQUADS } from '../basketball/simulation.js';
import { updateHands } from '../src/hands.js';
import { fuseModel, fuseStill } from '../src/fuse.js';
import { easeResolution } from '../src/scene-kit.js';

const kit = { id: 'japan', shirt: 0x223a8f, shorts: 0xffffff };
const footballer = () => ({ id: 9, slot: 8, team: 0, x: 3, z: -2, vx: 5, vz: 1, phase: 1.1, stride: 1.1, running: 1, speed: 5, angle: .6, action: 'idle', contest: 0, jump: 0 });
const draws = model => { let n = 0; model.g.traverseVisible(o => { if (o.isMesh) n++; }); return n; };

// Box around everything visible, vertex by vertex, as it would be drawn.
function outline(model) {
  const box = new THREE.Box3(), v = new THREE.Vector3();
  model.g.updateMatrixWorld(true);
  const visit = o => {
    if (!o.visible) return;
    if (o.isLOD) return visit(o.levels[1].object);
    if (o.isMesh) for (let i = 0; i < o.geometry.attributes.position.count; i++) {
      o.getVertexPosition(i, v);
      box.expandByPoint(v.applyMatrix4(o.matrixWorld));
    }
    o.children.forEach(visit);
  };
  visit(model.g);
  return [...box.min, ...box.max];
}
const same = (a, b, off = 1e-3) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < off, `${v} / ${b[i]}`));

test('a fused footballer has the same body in the same pose with a fraction of the draws', () => {
  const loose = createPlayer(footballer(), kit), fused = fuseModel(createPlayer(footballer(), kit));
  assert.ok(draws(loose) > 20 && draws(fused) <= 8, `${draws(loose)} -> ${draws(fused)}`);
  for (const model of [loose, fused]) {
    const p = footballer();
    for (let i = 0; i < 12; i++) { p.phase += .3; p.stride = p.phase; posePlayer(model, p, { x: 9, y: .1, z: 0 }, 1 / 30); }
  }
  same(outline(loose), outline(fused));
});

test('a fused athlete matches as well, and keeps colours', () => {
  const match = new BasketballMatch(() => {}, () => .5), p = match.players[3];
  const loose = createAthlete(p, SQUADS[0]), fused = fuseModel(createAthlete(p, SQUADS[0]));
  for (const model of [loose, fused]) poseAthlete(model, p, match, 1 / 30);
  same(outline(loose), outline(fused));
  assert.ok(draws(fused) <= 8);
  const skin = fused.g.children.find(o => o.isSkinnedMesh), tones = new Set();
  for (let i = 0; i < skin.geometry.attributes.color.count; i++) tones.add(skin.geometry.attributes.color.array.slice(i * 3, i * 3 + 3).join());
  assert.ok(tones.size >= 4);
});

test('the plain hands fold away while the fingers are shown', () => {
  const p = footballer(), model = fuseModel(createPlayer(p, kit)), camera = new THREE.PerspectiveCamera(40, 1);
  posePlayer(model, p, { x: 9, y: .1, z: 0 }, 1 / 30);
  for (const [far, size] of [[2, 0], [60, 1], [2, 0]]) {
    camera.position.set(p.x, 1, p.z + far);
    camera.updateMatrixWorld();
    model.g.updateMatrixWorld(true);
    updateHands(model, p, null, camera, 1 / 30);
    for (const arm of model.arms) {
      assert.equal(arm.hand.mesh.visible, !size);
      assert.equal(arm.hand.plain.filter(part => part.scale.x > 0).length, size);
    }
  }
});

test('still furniture becomes one mesh; glass stays apart', () => {
  const group = new THREE.Group(), box = m => group.add(new THREE.Mesh(new THREE.BoxGeometry(), m));
  box(new THREE.MeshStandardMaterial({ color: 1 })); box(new THREE.MeshStandardMaterial({ color: 2, flatShading: true }));
  box(new THREE.MeshStandardMaterial({ transparent: true }));
  fuseStill(group);
  assert.equal(group.children.length, 2);
});

test('resolution gives way only where that makes frames faster', () => {
  const run = cost => {
    let ratio = 1.75;
    const view = { renderer: { getPixelRatio: () => ratio, setPixelRatio: r => { ratio = r; } } };
    for (let i = 0; i < 900; i++) easeResolution(view, cost(ratio));
    return ratio;
  };
  assert.equal(run(() => 1 / 60), 1.75);
  assert.equal(run(() => 1 / 30), 1.75, 'a display limited to 30 frames keeps its sharpness');
  const eased = run(r => .012 * r * r);
  assert.ok(eased < 1.75 && eased >= .8, `${eased}`);
});
