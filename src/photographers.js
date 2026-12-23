// Press photographers on their stools behind the goal lines, long lenses up;
// their flashes go off when something happens.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lcg } from './seeded.js';

function person() {
  const parts = [];
  const add = (geometry, color, x, y, z, turn = [0, 0, 0]) => {
    const g = (geometry.index ? geometry.toNonIndexed() : geometry).rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]).translate(x, y, z);
    const c = new THREE.Color(color), n = g.attributes.position.count, colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
    g.deleteAttribute('uv');
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  };
  const limb = (top, bottom, length) => new THREE.CylinderGeometry(top, bottom, length, 7);
  add(limb(.17, .16, .5), 0x2c8f57, 0, .80, 0, [.16, 0, 0]);       // bib
  add(limb(.10, .17, .1), 0x24313a, 0, 1.08, .04);
  add(new THREE.SphereGeometry(.115, 10, 8), 0xc99570, 0, 1.24, .07);
  add(new THREE.SphereGeometry(.125, 10, 5, 0, 7, 0, 1.5), 0x23201e, 0, 1.26, .045, [-.3, 0, 0]);
  add(new THREE.CylinderGeometry(.17, .17, .05, 10), 0x4a5054, 0, .52, -.02);
  add(limb(.02, .02, .5), 0x4a5054, 0, .26, -.02);
  for (const side of [-1, 1]) {
    add(limb(.085, .07, .42), 0x2b3440, side * .12, .53, .2, [Math.PI / 2 - .1, 0, 0]);
    add(limb(.06, .045, .48), 0x2b3440, side * .13, .27, .42);
    add(new THREE.BoxGeometry(.09, .07, .24), 0x1b1c1e, side * .13, .035, .47);
    add(limb(.05, .045, .30), 0x24313a, side * .21, .95, .12, [-.9, 0, 0]);
    add(limb(.04, .035, .28), 0xc99570, side * .13, 1.06, .32, [1.15, side * -.35, 0]);
  }
  add(new THREE.BoxGeometry(.17, .13, .09), 0x17191b, 0, 1.22, .27);
  add(limb(.055, .042, .36), 0xd9d7d0, 0, 1.21, .48, [Math.PI / 2, 0, 0]);
  add(limb(.066, .06, .06), 0x17191b, 0, 1.21, .67, [Math.PI / 2, 0, 0]);
  const merged = mergeGeometries(parts);
  parts.forEach(g => g.dispose());
  return merged;
}

export function createPhotographers(seed = 57, places = null) {
  const random = lcg(seed), group = new THREE.Group(), spots = [];
  group.name = 'カメラマン';
  if (places) spots.push(...places);
  else for (const end of [-1, 1]) for (const side of [-1, 1]) for (let i = 0; i < 5; i++) {
    spots.push({ x: end * (55.7 + random() * .5), z: side * (8.6 + i * 2.5 + random() * 1.1), end });
  }
  const crowd = new THREE.InstancedMesh(person(), new THREE.MeshLambertMaterial({ vertexColors: true }), spots.length);
  const flash = new THREE.InstancedMesh(new THREE.OctahedronGeometry(.16, 0),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), spots.length);
  const object = new THREE.Object3D();
  spots.forEach((s, i) => {
    // Most follow the near goalmouth and the pitch beyond it.
    s.turn = Math.atan2(-s.end * 12, -s.z * .55) + (random() - .5) * .3;
    object.position.set(s.x, 0, s.z);
    object.rotation.set(0, s.turn, 0);
    object.scale.setScalar(.94 + random() * .12);
    object.updateMatrix();
    crowd.setMatrixAt(i, object.matrix);
    s.light = 0;
  });
  crowd.castShadow = true;
  crowd.frustumCulled = flash.frustumCulled = false;
  group.add(crowd, flash);
  const update = (dt, excitement = 0) => {
    spots.forEach((s, i) => {
      s.light = s.light > 0 ? s.light - dt * 9 : Math.random() < dt * excitement * 1.3 ? 1 : 0;
      object.position.set(s.x + Math.sin(s.turn) * .3, 1.36, s.z + Math.cos(s.turn) * .3);
      object.scale.setScalar(Math.max(0, s.light));
      object.updateMatrix();
      flash.setMatrixAt(i, object.matrix);
    });
    flash.instanceMatrix.needsUpdate = true;
  };
  update(0);
  return { group, update, count: spots.length };
}
