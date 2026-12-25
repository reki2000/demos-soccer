import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPlayer, posePlayer } from '../src/player.js';
import { fuseModel } from '../src/fuse.js';
import { FarPeople, farParts } from '../src/far-people.js';
import { mergeStill } from '../src/merge-still.js';
import { createCrowd, easeCrowd } from '../src/crowd.js';

const kit = { id: 'japan', shirt: 0x223a8f, shorts: 0xffffff };
const person = (id, x) => ({ id, slot: id, team: 0, x, z: -2, vx: 5, vz: 1, phase: 1.1, stride: 1.1, running: 1, speed: 5, angle: .6, action: 'idle', contest: 0, jump: 0 });
const extent = (mesh, box = new THREE.Box3(), v = new THREE.Vector3()) => {
  for (let i = 0; i < mesh.geometry.attributes.position.count; i++) box.expandByPoint(mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld));
  return box;
};

test('the plain body fills the same space as the full one, in the same pose', () => {
  for (const id of [0, 3, 8]) {
    const p = person(id, 4), model = fuseModel(createPlayer(p, kit)), far = new FarPeople([model], []);
    posePlayer(model, p, { x: 9, y: .1, z: 0 }, 1 / 30);
    model.g.updateMatrixWorld(true);
    far.skeleton.update();
    const full = new THREE.Box3(), plain = extent(far.bodies);
    model.g.traverse(o => { if (o.isSkinnedMesh || o.isMesh && o.parent.parent?.isLOD) { o.skeleton?.update(); extent(o, full); } });
    [...full.min, ...full.max].forEach((v, i) => assert.ok(Math.abs(v - [...plain.min, ...plain.max][i]) < .07, `${id}: ${v} / ${[...plain.min, ...plain.max][i]}`));
    assert.ok(far.bodies.geometry.index.count / 3 < 450);
    far.dispose();
  }
});

test('everybody is drawn at once, each following their own joints', () => {
  const people = [person(1, -20), person(2, 30)].map(p => { const m = fuseModel(createPlayer(p, kit)); posePlayer(m, p, null, 1 / 30); return m; });
  const far = new FarPeople(people, [], [], new THREE.Object3D());
  people.forEach(m => m.g.updateMatrixWorld(true));
  far.skeleton.update();
  const box = extent(far.bodies);
  assert.ok(box.min.x < -19 && box.max.x > 29);
  assert.equal(far.shown.length, 3);
  assert.equal(farParts(people[0]).length > 12, true);
  // A lower sun and more light from it both change the shadow.
  far.setSun(new THREE.Vector3(-45, 90, 30), 2.3, 3.1);
  const sunny = far.tint.value.y;
  far.setSun(new THREE.Vector3(-45, 90, 30), 1.65, .55);
  assert.ok(sunny < far.tint.value.y && far.tint.value.y < 1);
});

test('merged scenery keeps its place and its outside', () => {
  const group = new THREE.Group(), material = new THREE.MeshLambertMaterial();
  for (const x of [-3, 3]) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), material);
    box.position.set(x, 1, 0);
    if (x > 0) box.scale.x = -1;
    group.add(box);
  }
  mergeStill(group);
  assert.equal(group.children.length, 1);
  group.updateMatrixWorld(true);
  for (const x of [-3, 3]) {
    const [hit] = new THREE.Raycaster(new THREE.Vector3(x, 1, 5), new THREE.Vector3(0, 0, -1)).intersectObject(group, true);
    assert.ok(Math.abs(hit.point.z - .5) < 1e-6 && hit.face.normal.z > .99);
  }
});

test('spectators get simpler shapes the farther away they are', () => {
  const people = Array.from({ length: 40 }, (_, i) => ({ x: 60, y: 2, z: i - 20, facing: 0, block: 0 }));
  const crowd = createCrowd([0xff0000, 0x0000ff], people, 1, { eased: true }), camera = new THREE.PerspectiveCamera(90, 1);
  const faces = [57, 53, 40, 0].map(x => {
    camera.position.set(x, 3, 0);
    easeCrowd(crowd, camera);
    return Math.max(...crowd.meshes.map(m => m.geometry.index.count / 3));
  });
  for (let i = 1; i < faces.length; i++) assert.ok(faces[i] < faces[i - 1], faces.join());
  assert.equal(crowd.meshes.reduce((n, m) => n + m.count, 0), 40);
});
