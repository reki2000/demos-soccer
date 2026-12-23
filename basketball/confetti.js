// Paper in the winners' colours, falling from the roof after the buzzer.
import * as THREE from 'three';
import { lcg } from '../src/seeded.js';

export function createConfetti(count = 900) {
  const random = lcg(4242), bits = Array.from({ length: count }, () => ({
    x: (random() - .5) * 34, z: (random() - .5) * 22, delay: random() * 7, pace: 1.1 + random() * .9, sway: random() * 6.3, spin: 2 + random() * 5 }));
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(.10, .06), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), count);
  mesh.name = '紙吹雪';
  mesh.frustumCulled = false;
  mesh.visible = false;
  const object = new THREE.Object3D(), paper = new THREE.Color();
  let time = 0;
  return { mesh,
    start(colors) {
      time = 0;
      mesh.visible = true;
      bits.forEach((_, i) => mesh.setColorAt(i, paper.set(colors[i % colors.length])));
      mesh.instanceColor.needsUpdate = true;
    },
    stop() { mesh.visible = false; },
    update(dt) {
      if (!mesh.visible) return;
      time += dt;
      bits.forEach((b, i) => {
        const age = Math.max(0, time - b.delay), y = Math.max(.012, 13 - age * b.pace), falling = y > .02 && age > 0;
        const turn = falling ? time * b.spin + b.sway : b.sway;
        object.position.set(b.x + Math.sin(Math.min(age, 13 / b.pace) * 1.4 + b.sway) * .5, age > 0 ? y : 40, b.z);
        object.rotation.set(falling ? turn : -Math.PI / 2, falling ? turn * .6 : 0, falling ? turn * .3 : b.sway);
        object.updateMatrix();
        mesh.setMatrixAt(i, object.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    } };
}
