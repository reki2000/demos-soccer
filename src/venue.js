// Dressing of the football ground: boards, screens, seats and supporters.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lcg } from './seeded.js';
import { ringPath, linePath, createSeating, spectators } from './bowl.js';
import { BOWL, DECK, UPPER, BACK, CROWN, tiers } from './stand-shell.js';
import { adPanels, adRibbon, SPONSORS } from './adverts.js';
import { mergeStill } from './merge-still.js';
import { createCrowd, createFlags } from './crowd.js';

const inEnd = seat => Math.abs(seat.nx) > .7;

// Each club fills the end it starts in front of; the long sides are mixed.
export function stadiumSeats(random) {
  return spectators(tiers, random, seat => ({
    block: seat.x < 0 ? 0 : 1,
    fan: inEnd(seat) ? .88 : seat.y > UPPER.base ? .3 : .42,
    // Rows disappear into the shade under the roof.
    light: seat.y > UPPER.base ? .72 : 1 - seat.row * .012,
    far: seat.y > UPPER.base || seat.row >= 4,
  }));
}

export function createSupporters(colors) {
  const people = stadiumSeats(lcg(1931)), crowd = createCrowd(colors, people, undefined, { eased: true });
  const random = lcg(88), ends = people.filter(p => p.fan > .8 && Math.abs(p.z) < 38);
  const flags = createFlags(colors, Array.from({ length: 46 }, () => ends[Math.floor(random() * ends.length)]));
  crowd.group.add(flags.group);
  return { crowd, flags };
}

export const createSeats = color => {
  const main = new THREE.Color(color), light = main.clone().lerp(new THREE.Color(0xf2f1e8), .72);
  // White letters-like bands break up the block colour of empty seats.
  return createSeating(tiers, seat => (seat.row % 7 === 6 ? light : main));
};

export function createBoards(adverts) {
  const group = new THREE.Group();
  group.name = '広告看板';
  const casing = new THREE.MeshLambertMaterial({ color: 0x15191c });
  const spots = new Map();
  const led = (from, to, shift, h = 1) => {
    if (!spots.has(shift)) spots.set(shift, []);
    spots.get(shift).push({ from, to, bottom: .1, top: .1 + h });
    const back = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(to[0] - from[0], to[1] - from[1]) + .1, h + .12, .22), casing);
    const angle = Math.atan2(-(to[1] - from[1]), to[0] - from[0]);
    back.position.set((from[0] + to[0]) / 2 - Math.sin(angle) * .13, .06 + h / 2, (from[1] + to[1]) / 2 - Math.cos(angle) * .13);
    back.rotation.y = angle;
    back.castShadow = true;
    group.add(back);
  };
  // Boards read left to right from the pitch.
  led([-52, -38], [52, -38], 0);
  led([52, 38], [-52, 38], 3);
  for (const side of [-1, 1]) {
    led([side * 57, -side * 7], [side * 57, side * 7].map((v, i) => i ? v : side * 57), 5, .9);
    for (const half of [-1, 1]) {
      const ends = [[side * 57, half * 9], [side * 57, half * 36]];
      const [from, to] = side * half > 0 ? ends : ends.reverse();
      led(from, to, 1, .9);
    }
  }
  // Boards playing the same spot are one mesh.
  for (const [shift, panels] of spots) group.add(adverts.led(adPanels(panels), { shift }));
  // Printed panels along the wall in front of the first row.
  const wall = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      const x = -48 + i * 8, z = side * (BOWL.hz - .06);
      wall.push({ from: [side < 0 ? x : -x, z], to: [side < 0 ? x + 8 : -x - 8, z], bottom: .16, top: 1.12, row: (i * 3 + (side > 0 ? 2 : 0)) % SPONSORS.length });
    }
    for (let i = 0; i < 8; i++) {
      const z = -32 + i * 8, x = side * (BOWL.hx - .06);
      wall.push({ from: [x, side > 0 ? z : -z], to: [x, side > 0 ? z + 8 : -z - 8], bottom: .16, top: 1.12, row: (i * 5 + 1) % SPONSORS.length });
    }
  }
  group.add(adverts.printed(adPanels(wall)));
  // LED ribbons: above the hospitality boxes and along the upper decks.
  group.add(adverts.led(adRibbon(ringPath(BOWL), BACK - .1, 12.5, 13.9), { shift: 2, brightness: .7, every: 13 }));
  const decks = [-1, 1].map(side => adRibbon(linePath(DECK, side), UPPER.offset - .06, 15, 16.3));
  group.add(adverts.led(mergeGeometries(decks), { shift: 6, brightness: .7, every: 11 }));
  decks.forEach(g => g.dispose());
  return mergeStill(group);
}

// A video board stands on the parapet behind each goal.
export function createScreens(screen) {
  const group = new THREE.Group(), frames = new THREE.Group();
  const frame = new THREE.MeshStandardMaterial({ color: 0x23292e, roughness: .6 });
  for (const side of [-1, 1]) {
    const board = new THREE.Group();
    board.position.set(side * (BOWL.hx + BACK + .9), CROWN + 6.4, 0);
    board.rotation.y = -side * Math.PI / 2;
    const face = screen.panel(19, 9.5);
    // Apart from the frames: its new pictures are only loaded while in view.
    face.position.set(board.position.x - side * .32, board.position.y, 0);
    face.rotation.y = board.rotation.y;
    face.castShadow = true;
    group.add(face);
    board.add(new THREE.Mesh(new THREE.BoxGeometry(20, 10.4, .6), frame));
    for (const x of [-7, 7]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(.6, 3, .6), frame);
      leg.position.set(x, -6.2, -.1);
      board.add(leg);
    }
    board.traverse(o => { o.castShadow = o.isMesh; });
    frames.add(board);
  }
  return group.add(mergeStill(frames));
}

// Floodlight masts rise outside the four open corners.
export function createMasts() {
  const group = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: 0x8b979a, roughness: .5, metalness: .4 });
  const lamps = new THREE.InstancedMesh(new THREE.CylinderGeometry(.42, .42, .2, 10).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf4f6ee }), 4 * 28);
  let lit = 0;
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const mast = new THREE.Group();
    mast.position.set(x * 75, 0, z * 58);
    mast.rotation.y = Math.atan2(-x * 75, -z * 58);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.35, .8, 40, 8), steel);
    pole.position.y = 19;
    const head = new THREE.Mesh(new THREE.BoxGeometry(8.4, 5, .4), steel);
    head.position.y = 40.5;
    head.rotation.x = .3;
    mast.add(pole, head);
    group.add(mast);
    mast.updateMatrixWorld(true);
    for (let i = 0; i < 28; i++) lamps.setMatrixAt(lit++, new THREE.Matrix4().makeTranslation((i % 7 - 3) * 1.15, (Math.floor(i / 7) - 1.5) * 1.15, .28).premultiply(head.matrixWorld));
  }
  mergeStill(group).add(lamps);
  return group;
}
