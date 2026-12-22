// The hall around the court: concrete bowl, suites, LED boards, the centre
// cube with its video panels and the lighting rig.
import * as THREE from 'three';
import { ringPath, sweep, tierProfile, createSeating } from '../src/bowl.js';
import { adPanels, adRibbon } from '../src/adverts.js';
import { FLOOR, LOWER, UPPER, BACK, seating } from './stands.js';

const HALL = 19.5, CEILING = 23;
const flat = (color, extras = {}) => new THREE.MeshStandardMaterial({ color, roughness: .85, ...extras });

export function createArena(adverts, screen, squads) {
  const group = new THREE.Group();
  group.name = 'アリーナ';
  const add = (geometry, material, parent = group) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const ring = ringPath(FLOOR, 7), lower = tierProfile(LOWER), upper = tierProfile(UPPER);
  // Walls and ceiling show only from inside, so the free camera may leave.
  const concrete = flat(0x59626d), riser = flat(0x343c47), wall = flat(0x1a212b), dark = flat(0x10151c);
  const top = LOWER.base + (LOWER.rows - 1) * LOWER.rise, front = UPPER.offset;
  add(sweep(ring, [[0, 0, 0, LOWER.base], ...lower.treads, [BACK, top, BACK, 5.6], [front, 7.6, front, UPPER.base + .5], ...upper.treads]), concrete);
  add(sweep(ring, [...lower.risers, ...upper.risers]), riser);
  add(sweep(ring, [[HALL, 0, HALL, CEILING]]), wall);
  // Suites: lit rooms behind glass, split by partitions.
  const suites = flat(0x1a2027, { emissive: 0x1f1a14, roughness: .3 });
  add(sweep(ring, [[BACK + .1, 5.6, BACK + .1, 7.6]]), suites);
  add(sweep(ring, [[front, 7.6, BACK, 7.6]]), dark);
  const posts = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const p = ring[i], q = ring[i + 1], n = Math.max(1, Math.round((q.s - p.s) / 2.6));
    for (let k = 0; k < n; k++) posts.push([p.x + (q.x - p.x) * k / n + p.nx * BACK, p.z + (q.z - p.z) * k / n + p.nz * BACK, Math.atan2(p.nx, p.nz)]);
  }
  const object = new THREE.Object3D();
  const partitions = new THREE.InstancedMesh(new THREE.BoxGeometry(.16, 2, .3), dark, posts.length);
  posts.forEach(([x, z, a], i) => { object.position.set(x, 6.6, z); object.rotation.y = a; object.updateMatrix(); partitions.setMatrixAt(i, object.matrix); });
  group.add(partitions);
  const seatColor = [new THREE.Color(0x27405f), new THREE.Color(0x1f2f49)];
  group.add(createSeating(seating, seat => seatColor[seat.y > UPPER.base - 1 ? 1 : 0], 0x6f7882));

  // LED fascia under the upper ring, courtside boards and end-line boards.
  group.add(adverts.led(adRibbon(ring, front - .06, 7.75, 9), { shift: 4, brightness: .72, every: 8 }));
  const casing = flat(0x14191f);
  const board = (from, to, height, shift, every) => {
    group.add(adverts.led(adPanels([{ from, to, bottom: .06, top: height }]), { shift, every, brightness: .7 }));
    const back = add(new THREE.BoxGeometry(Math.hypot(to[0] - from[0], to[1] - from[1]) + .06, height + .04, .5), casing);
    const angle = Math.atan2(-(to[1] - from[1]), to[0] - from[0]);
    back.position.set((from[0] + to[0]) / 2 - Math.sin(angle) * .27, height / 2, (from[1] + to[1]) / 2 - Math.cos(angle) * .27);
    back.rotation.y = angle;
    back.castShadow = true;
  };
  board([-12.4, -8.75], [12.4, -8.75], .8, 0, 7);
  for (const side of [-1, 1]) for (const half of [-1, 1]) {
    const ends = [[side * 16.2, half * 1.7], [side * 16.2, half * 8.1]];
    if (side * half < 0) ends.reverse();
    board(ends[0], ends[1], .8, 3, 7);
  }
  // Printed sponsors lie on the apron, readable from the main camera.
  const decals = [];
  for (const [x, row] of [[-7.4, 1], [7.4, 3]]) decals.push({ from: [x - 3.2, 0], to: [x + 3.2, 0], bottom: 0, top: .8, row });
  const apron = adverts.printed(adPanels(decals));
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(0, .004, 8.62);
  group.add(apron);

  // Everything overhead is one group: high cameras look through it.
  const rig = new THREE.Group();
  group.add(rig);
  const ceiling = add(new THREE.PlaneGeometry(80, 66), flat(0x0d1218), rig);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = CEILING;
  const steel = flat(0x39434e, { roughness: .5, metalness: .4 });
  const beams = [];
  for (let i = -4; i <= 4; i++) beams.push([i * 7, 21, 0, .3, .5, 60]);
  for (const z of [-20, -9, 9, 20]) beams.push([0, 20.4, z, 70, .4, .3]);
  const truss = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), steel, beams.length);
  beams.forEach(([x, y, z, w, h, d], i) => truss.setMatrixAt(i, new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z)));
  const lamps = new THREE.InstancedMesh(new THREE.CylinderGeometry(.3, .42, .35, 10), new THREE.MeshBasicMaterial({ color: 0xfffaf0 }), 44);
  for (let i = 0; i < 44; i++) lamps.setMatrixAt(i, new THREE.Matrix4().makeTranslation((i % 11 - 5) * 3.1, 20, [-9, 9, -20, 20][Math.floor(i / 11)]));
  rig.add(truss, lamps);
  // Centre cube: four screens, LED rings above and below, four cables.
  const cube = new THREE.Group();
  cube.position.y = 14.6;
  rig.add(cube);
  add(new THREE.BoxGeometry(5.6, 3.6, 5.6), casing, cube);
  for (let i = 0; i < 4; i++) {
    const face = screen.panel(5.4, 2.7);
    const a = i * Math.PI / 2;
    face.position.set(Math.sin(a) * 2.83, 0, Math.cos(a) * 2.83);
    face.rotation.y = a;
    cube.add(face);
    const cable = add(new THREE.CylinderGeometry(.03, .03, 7, 4), steel, cube);
    cable.position.set(i % 3 ? 2.4 : -2.4, 5, i < 2 ? 2.4 : -2.4);
  }
  // Seen from outside the cube, text runs the other way round.
  const band = (r, bottom, height) => {
    const corners = [[-r, r], [r, r], [r, -r], [-r, -r], [-r, r]];
    return adPanels(corners.slice(0, 4).map((from, i) => ({ from, to: corners[i + 1], bottom, top: bottom + height })));
  };
  cube.add(adverts.led(band(3, 1.75, .7), { shift: 2, brightness: .7 }), adverts.led(band(2.6, -2.45, .62), { shift: 6, brightness: .7 }));
  // Club banners hang between the beams.
  const cloth = new THREE.PlaneGeometry(1.5, 2.6);
  for (let i = 0; i < 12; i++) {
    const squad = squads[i % 2], banner = new THREE.Mesh(cloth, flat(i % 3 ? squad.color : squad.trim, { side: THREE.DoubleSide, emissive: i % 3 ? squad.color : squad.trim, emissiveIntensity: .12 }));
    banner.position.set((i % 6 - 2.5) * 4.6, 18.4, i < 6 ? -14.5 : 14.5);
    rig.add(banner);
  }
  return { group, rig };
}
