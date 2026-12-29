// Concrete of the football ground: a continuous lower bowl with hospitality
// boxes above it, upper decks along both touchlines and their roofs.
import * as THREE from 'three';
import { ringPath, linePath, sweep, tierProfile } from './bowl.js';
import { mergeStill } from './merge-still.js';

export const BOWL = { hx: 61, hz: 43, r: 10 };
export const LOWER = { rows: 14, depth: .9, rise: .55, base: 1.2, spacing: .74, block: 15, near: 4 };
// Upper decks stand on the hospitality level, open towards both ends.
export const DECK = { hx: 58, hz: 43 };
export const UPPER = { rows: 9, depth: .9, rise: .68, base: 16, offset: 12.4, spacing: .78, block: 14.5, empty: .13 };
export const tiers = [[BOWL, LOWER], ...[-1, 1].map(side => [{ ...DECK, side }, UPPER])];
export const BACK = LOWER.rows * LOWER.depth, CROWN = 15;
const TOP = LOWER.base + (LOWER.rows - 1) * LOWER.rise;
export const DECK_BACK = UPPER.offset + UPPER.rows * UPPER.depth, ROOF = 26;

// The street side alternates cladding with bands of concourse glazing.
function facade(d, top, glazed) {
  const bands = [];
  for (let y = -1, i = 0; y < top; y += i++ % 2 ? 1.6 : 3.4) {
    const next = Math.min(top, y + (i % 2 ? 1.6 : 3.4));
    if ((i % 2 === 0) === glazed) bands.push([d, next, d, y]);
  }
  return bands;
}

export function createStandShell(textures = {}, colors = {}) {
  const group = new THREE.Group();
  group.name = 'スタンド';
  const map = textures.concrete ?? null;
  // Matt all over: from the pitch no highlight would show, and the stands fill
  // a good part of the picture. Metal is a darker tone of its colour.
  const concrete = new THREE.MeshLambertMaterial({ color: colors.concrete ?? 0xa3a89f, map, side: THREE.DoubleSide });
  const riser = new THREE.MeshLambertMaterial({ color: 0x5d645e, map, side: THREE.DoubleSide });
  const glass = new THREE.MeshLambertMaterial({ color: 0x41586a, emissive: 0x2a2114, side: THREE.DoubleSide });
  const cladding = new THREE.MeshLambertMaterial({ color: colors.facade ?? 0xd6dad4, map: textures.roof ?? null, emissive: 0x20211f, side: THREE.DoubleSide });
  const steel = new THREE.MeshLambertMaterial({ color: 0x4c5558 });
  const add = (geometry, material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const metres = [1 / 36, 1 / 12];
  const ring = ringPath(BOWL), lower = tierProfile(LOWER);
  add(sweep(ring, [[0, -.5, 0, LOWER.base], ...lower.treads], metres), concrete);
  add(sweep(ring, lower.risers, metres), riser);
  // Concourse wall, hospitality glazing and the parapet that closes the bowl.
  add(sweep(ring, [[BACK, TOP, BACK, 9.7], [BACK, 12.3, BACK, CROWN], [BACK, CROWN, BACK + 2.4, CROWN]], metres), concrete);
  add(sweep(ring, [[BACK, 9.7, BACK, 12.3]], metres), glass);
  add(sweep(ring, facade(BACK + 2.4, CROWN, false), [1 / 60, 1 / 12]), cladding);
  add(sweep(ring, facade(BACK + 2.4, CROWN, true), metres), glass);
  // Club colours wrap around the suite level, with a recessed shadow line.
  const band = new THREE.MeshLambertMaterial({ color: colors.seat ?? 0x285786, side: THREE.DoubleSide });
  add(sweep(ring, [[BACK-.18, 12.55, BACK-.18, 14.1], [BACK-.18, 14.1, BACK, 14.1]]), band);
  add(sweep(ring, [[BACK-.2, 12.3, BACK-.2, 12.55], [BACK-.2, 14.15, BACK-.2, 14.26]]), steel);
  // Mullions between the boxes and the dark mouths of the stairways.
  const posts = [], mouths = [];
  let next = 0;
  for (const p of ring) {
    const after = ring[ring.indexOf(p) + 1];
    if (!after) break;
    for (; next < after.s; next += 3.1) {
      const t = (next - p.s) / (after.s - p.s);
      posts.push([p.x + (after.x - p.x) * t + p.nx * (BACK - .08), 11, p.z + (after.z - p.z) * t + p.nz * (BACK - .08), Math.atan2(p.nx, p.nz)]);
    }
  }
  for (const side of [-1, 1]) {
    for (let i = -3; i < 3; i++) mouths.push([(i + .5) * (BOWL.hx - BOWL.r) * 2 / 7, side * (BOWL.hz + 5.6), 0]);
    for (let i = -1; i <= 1; i++) mouths.push([side * (BOWL.hx + 5.6), i * 16.5, 1]);
  }
  const place = (geometry, material, list, set) => {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length), object = new THREE.Object3D();
    list.forEach((item, i) => { object.rotation.set(0, 0, 0); set(object, item); object.updateMatrix(); mesh.setMatrixAt(i, object.matrix); });
    group.add(mesh);
    return mesh;
  };
  place(new THREE.BoxGeometry(.14, 2.6, .2), steel, posts, (o, [x, y, z, a]) => { o.position.set(x, y, z); o.rotation.y = a; });
  place(new THREE.BoxGeometry(2.3, 2.1, 1.6), new THREE.MeshLambertMaterial({ color: 0x20262a }), mouths,
    (o, [x, z, turned]) => { o.position.set(x, 4.9, z); o.rotation.y = turned * Math.PI / 2; });

  // Frame each entrance and carry the handrails down the stairs.
  const rails = [];
  for (const [x,z,turned] of mouths) {
    const side = Math.sign(turned ? x : z);
    const frame = (offset, y, depth, width, height, length, slope = 0) => {
      const part = new THREE.BoxGeometry(width, height, length).rotateX(-side * slope);
      if (turned) part.rotateY(Math.PI / 2).translate(x + side * depth, y, z + offset);
      else part.translate(x + offset, y, z + side * depth);
      rails.push(part);
    };
    frame(0, 6.03, -.85, 2.65, .24, .38);
    for (const edge of [-1, 1]) {
      frame(edge * 1.22, 4.9, -.85, .16, 2.1, .38);
      frame(edge * .61, 3.45, -3.1, .07, .08, Math.hypot(4.4, 2.69), Math.atan(LOWER.rise / LOWER.depth));
      for (const d of [-2, 0, 2]) frame(edge * .61, 2.94 + d * LOWER.rise / LOWER.depth, d - 3.1, .06, 1.06, .06);
    }
  }
  for (const part of rails) add(part, steel);

  const upper = tierProfile(UPPER), high = UPPER.base + (UPPER.rows - 1) * UPPER.rise;
  for (const side of [-1, 1]) {
    const line = linePath(DECK, side), front = UPPER.offset;
    add(sweep(line, [[front, CROWN - .6, front, UPPER.base + .5], ...upper.treads, [front, CROWN, DECK_BACK, CROWN]], metres), concrete);
    add(sweep(line, upper.risers, metres), riser);
    add(sweep(line, [[DECK_BACK, high, DECK_BACK, ROOF]], metres), concrete);
    add(sweep(line, facade(DECK_BACK + .4, ROOF, false), [1 / 60, 1 / 12]), cladding);
    add(sweep(line, facade(DECK_BACK + .4, ROOF, true), metres), glass);
    // Side walls close the ends of the deck.
    const shape = new THREE.Shape([[front, CROWN - .6], [DECK_BACK + .4, CROWN - .6], [DECK_BACK + .4, ROOF], [DECK_BACK - 2, ROOF], [front, UPPER.base + 1]]
      .map(p => new THREE.Vector2(...p)));
    for (const end of [-1, 1]) {
      const wall = add(new THREE.ShapeGeometry(shape), cladding);
      wall.rotation.y = -Math.PI / 2;
      wall.position.set(end * DECK.hx, 0, side * DECK.hz);
      if (side < 0) wall.scale.x = -1;
    }
    // Cantilever roof: skin, leading edge and the trusses underneath.
    const roof = add(new THREE.BoxGeometry(DECK.hx * 2 + 5, .35, 17.5), cladding);
    roof.position.set(0, ROOF + .9, side * (DECK.hz + DECK_BACK - 7.6));
    roof.rotation.x = side * .06;
    const edge = add(new THREE.BoxGeometry(DECK.hx * 2 + 5, .8, .3), steel);
    edge.position.set(0, ROOF + 1.35, side * (DECK.hz + DECK_BACK - 16.3));
    const trusses = Array.from({ length: 13 }, (_, i) => (i - 6) * 9.6);
    place(new THREE.BoxGeometry(.22, .9, 16.6), steel, trusses, (o, x) => { o.position.set(x, ROOF + .35, side * (DECK.hz + DECK_BACK - 7.8)); });
    const lamps = Array.from({ length: 24 }, (_, i) => (i - 11.5) * 4.8);
    const lamp = new THREE.MeshBasicMaterial({ color: 0xfff6df });
    place(new THREE.BoxGeometry(1.5, .3, .4), lamp, lamps, (o, x) => { o.position.set(x, ROOF + .85, side * (DECK.hz + DECK_BACK - 16.1)); });
  }
  return mergeStill(group);
}
