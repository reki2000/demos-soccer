import * as THREE from 'three';
import { skinGeometry, hairGeometry, beardGeometry, radiusOf, lowerCrown, tuckUnderHair } from './head-shape.js';

// Face variation with regional character. Each face type bundles an eye
// shape, a brow shape, iris colours, nose/lip proportions and a coherent
// skin-tone pool, so a Japanese squad, a French squad and a Brazilian
// squad do not all read as the same face with different paint.
// Hair as [colour, brow colour]. Players are in their 20s-30s: no grey or
// silver (referees get theirs in sidelines.js). Dyed hair keeps dark brows.
const HAIR = {
  black: [0x17161a, 0x17161a], soft: [0x2b211b, 0x261d18], brown: [0x4a3222, 0x3d291c], chestnut: [0x6e4628, 0x54361f],
  sand: [0x9b7449, 0x745433], blond: [0xc9a35c, 0x94713c], paleBlond: [0xe2c98d, 0xa58a55], ginger: [0xa34e22, 0x7e3d1c],
  dyedBlond: [0xd8b562, 0x33261c], dyedAsh: [0x9c8358, 0x2b231d], dyedRed: [0x7a2e1d, 0x2e1f18],
};
const FACE_TYPES = {
  eastAsian: {
    eyes: ['almond', 'narrow', 'hooded', 'almond'],
    brows: ['straight', 'thin', 'straight', 'arched'],
    iris: [0x2e1c12, 0x3a2212, 0x4a2e18, 0x63401f], irisR: .0262,
    hair: ['black', 'black', 'soft', 'soft', 'brown', 'chestnut', 'dyedBlond', 'dyedAsh', 'dyedRed'],
    skins: [0xf0c6a1, 0xe8ba90, 0xe1b18d, 0xc9946d],
    nose: .88, lips: .92,
  },
  european: {
    eyes: ['deep', 'round', 'almond', 'deep'],
    brows: ['thick', 'arched', 'straight'],
    iris: [0x4a3220, 0x3f78b5, 0x4f7d4a, 0x8a6a34, 0x6b9cc4, 0x8195a3, 0x6b4a2a], irisR: .0232,
    hair: ['brown', 'chestnut', 'chestnut', 'sand', 'blond', 'paleBlond', 'ginger', 'soft'],
    skins: [0xf0c6a1, 0xe1b18d, 0xdca87e, 0xc9946d],
    nose: 1.12, lips: .95,
  },
  african: {
    eyes: ['round', 'wide', 'almond'],
    brows: ['thick', 'arched', 'straight'],
    iris: [0x2a1a10, 0x3a2410, 0x4c2f17, 0x6b4522], irisR: .0245,
    hair: ['black', 'black', 'black', 'soft', 'soft', 'brown', 'dyedBlond'],
    skins: [0xb47c53, 0x996341, 0x7c4f33, 0x603d29],
    nose: 1.28, lips: 1.3,
  },
  latin: {
    eyes: ['almond', 'deep', 'round'],
    brows: ['arched', 'thick', 'straight'],
    iris: [0x3a2212, 0x6b4a2a, 0x5a7d43, 0x4a3220, 0x8a6a34, 0xa0692a], irisR: .0242,
    hair: ['black', 'soft', 'soft', 'brown', 'brown', 'chestnut', 'sand', 'dyedBlond'],
    skins: [0xe1b18d, 0xc9946d, 0xb47c53, 0x996341],
    nose: 1.05, lips: 1.1,
  },
  middleEast: {
    eyes: ['almond', 'deep', 'almond'],
    brows: ['thick', 'angled', 'arched'],
    iris: [0x3a2212, 0x4f7d4a, 0x6b4a2a, 0x8a6a34, 0xa0692a, 0x8195a3], irisR: .0240,
    hair: ['black', 'black', 'soft', 'brown', 'chestnut'],
    skins: [0xe1b18d, 0xdca87e, 0xc9946d, 0xb47c53],
    nose: 1.15, lips: 1.0,
  },
  southAsian: {
    eyes: ['almond', 'round', 'almond'],
    brows: ['thick', 'straight', 'arched'],
    iris: [0x2e1c12, 0x3a2212, 0x6b4a2a, 0x8a6a34], irisR: .0256,
    hair: ['black', 'black', 'soft', 'soft', 'brown'],
    skins: [0xc9946d, 0xb47c53, 0x996341, 0x8a5a38],
    nose: 1.1, lips: 1.05,
  },
};

// Weighted face-type pools per soccer country (modern national squads are
// mixed; the pool weights keep each squad's overall character distinct).
export const COUNTRY_FACE_POOLS = {
  japan: ['eastAsian', 'eastAsian', 'eastAsian', 'eastAsian'],
  brazil: ['latin', 'latin', 'african', 'european', 'middleEast'],
  france: ['european', 'european', 'african', 'middleEast', 'african'],
  argentina: ['latin', 'latin', 'european', 'latin'],
  england: ['european', 'european', 'european', 'african', 'latin'],
  germany: ['european', 'european', 'european', 'middleEast'],
  spain: ['european', 'european', 'latin', 'middleEast'],
  portugal: ['european', 'european', 'latin', 'african'],
};

// Basketball league squads by club id.
export const SQUAD_FACE_POOLS = {
  tokyo: ['eastAsian', 'eastAsian', 'eastAsian', 'eastAsian'],
  osaka: ['eastAsian', 'eastAsian', 'eastAsian', 'eastAsian'],
  seoul: ['eastAsian', 'eastAsian', 'eastAsian', 'eastAsian'],
  sydney: ['european', 'european', 'european', 'african', 'latin'],
};

function hash(n) {
  n = Math.imul(n ^ (n >>> 16), 2246822519);
  n = Math.imul(n ^ (n >>> 13), 3266489917);
  return (n ^ (n >>> 16)) >>> 0;
}

// Deterministically pick a coherent face from a weighted pool of types.
export function faceFor(pool, seed) {
  const types = pool?.length ? pool : ['eastAsian'];
  const type = types[hash(seed) % types.length];
  const def = FACE_TYPES[type], shade = def.hair[hash(seed + 505) % def.hair.length], [hair, brow] = HAIR[shade];
  return {
    type,
    eyeShape: def.eyes[hash(seed + 101) % def.eyes.length],
    browShape: def.brows[hash(seed + 202) % def.brows.length],
    iris: def.iris[hash(seed + 303) % def.iris.length],
    skin: def.skins[hash(seed + 404) % def.skins.length],
    hair, brow, dyed: shade.startsWith('dyed'),
    irisR: def.irisR,
    nose: def.nose, lips: def.lips,
  };
}
// The parameters that make one head (head-shape.js) differ from the next.
export const HAIRSTYLES = ['short', 'buzz', 'mash', 'sidepart', 'centerpart', 'slickback', 'wavy', 'curly', 'ponytail', 'long', 'afro'];

// Per-type morph parameters (1 = the plain head). Eye width
// never exceeds the model's own eye width (eyeW <= 1): variation only
// narrows the eyes, per rk's direction.
const HEAD_MORPHS = {
  eastAsian:  { jaw: .90, chin: .95, eyeGap: -.044, eyeW: .95, eyeH: .68, browThick: .80, browAngle: .08, browLift: .003, noseW: .92, noseH: .92, noseLift: -.007, lips: .92, headW: .99, headL: .98 },
  european:   { jaw: .94, chin: 1.06, eyeGap: -.032, eyeW: .88, eyeH: .90, browThick: 1.18, browAngle: -.09, browLift: 0, noseW: .80, noseH: 1.16, noseLift: .007, lips: .85, headW: .93, headL: 1.06 },
  african:    { jaw: 1.09, chin: 1.00, eyeGap: -.026, eyeW: 1.00, eyeH: 1.02, browThick: 1.10, browAngle: .03, browLift: .003, noseW: 1.38, noseH: .90, noseLift: -.004, lips: 1.50, headW: 1.04, headL: 1.00 },
  latin:      { jaw: 1.01, chin: 1.01, eyeGap: -.034, eyeW: .97, eyeH: .86, browThick: 1.25, browAngle: .16, browLift: .005, noseW: 1.00, noseH: 1.03, noseLift: .003, lips: 1.18, headW: .99, headL: 1.00 },
  middleEast: { jaw: 1.04, chin: 1.04, eyeGap: -.038, eyeW: .99, eyeH: .84, browThick: 1.45, browAngle: -.14, browLift: -.003, noseW: .92, noseH: 1.18, noseLift: .010, lips: 1.02, headW: .96, headL: 1.03 },
  southAsian: { jaw: .93, chin: .98, eyeGap: -.036, eyeW: .98, eyeH: .94, browThick: 1.32, browAngle: .05, browLift: .003, noseW: .98, noseH: 1.07, noseLift: .005, lips: 1.14, headW: .97, headL: 1.00 },
};

// The profile of the face, as shifts forward: the upper forehead, the brow
// ridge, the root of the nose between the eyes, and the nose bridge.
const PROFILES = {
  eastAsian:  { forehead: .006, ridge: -.005, root: -.002, bridge: -.016 },
  european:   { forehead: -.016, ridge: .018, root: -.014, bridge: .020 },
  african:    { forehead: .018, ridge: -.002, root: -.010, bridge: -.012 },
  latin:      { forehead: -.004, ridge: .006, root: -.004, bridge: .006 },
  middleEast: { forehead: -.012, ridge: .010, root: .010, bridge: .030 },
  southAsian: { forehead: .004, ridge: .004, root: .002, bridge: .013 },
};
function resolveMorph(face, seed) {
  const p = { ...(HEAD_MORPHS[face?.type] ?? HEAD_MORPHS.eastAsian) };
  // The face system's eye/brow shape picks keep their meaning as morphs.
  switch (face?.eyeShape) {
    case 'narrow': p.eyeH *= .85; break;
    case 'round': p.eyeH *= 1.12; p.eyeW *= .96; break;
    case 'hooded': p.eyeH *= .9; p.browLift -= .004; break;
    case 'deep': p.eyeW *= .92; break;
    case 'wide': p.eyeGap -= .002; break;
  }
  switch (face?.browShape) {
    case 'arched': p.browAngle += .12; break;
    case 'angled': p.browAngle -= .12; break;
    case 'thick': p.browThick *= 1.15; break;
    case 'thin': p.browThick *= .78; break;
    case 'straight': p.browAngle *= .3; break;
  }
  // Deterministic per-player jitter so a squad is not one cloned face.
  const jit = (off, amt) => (hash(seed + off) / 4294967296 - .5) * 2 * amt;
  for (const k of ['jaw', 'chin', 'eyeW', 'eyeH', 'browThick', 'noseW', 'noseH', 'lips', 'headW', 'headL']) p[k] += jit(k.length * 131 + k.charCodeAt(0), .03);
  Object.assign(p, PROFILES[face?.type] ?? PROFILES.eastAsian);
  for (const [i, k] of ['forehead', 'ridge', 'root', 'bridge'].entries()) p[k] += jit(9001 + i * 17, .006);
  // How much of the eye is iris, and how wide the pupil is: from a small iris
  // with white all round to a large dark one.
  p.irisR = (face?.irisR ?? .0245) + jit(6007, .0042);
  p.pupil = .46 + jit(6011, .09);
  p.eyeGap += jit(7331, .002);
  p.noseLift += jit(7337, .002);
  // Long and narrow heads stay within what a head can be.
  p.headW = Math.max(.96, p.headW);
  p.headL = Math.min(1.03, p.headL);
  p.eyeW = Math.max(.82, Math.min(1, p.eyeW));
  // The types are drawn strong: slim the jaw, shorten the chin and
  // keep the type's character without the scowl.
  p.jaw = .955 + (p.jaw - 1) * .7;
  p.chin = .95 + (p.chin - 1) * .6;
  p.browThick = .55 + p.browThick * .32;
  p.browAngle *= .45;
  p.eyeH = Math.max(.78, Math.min(1.08, .3 + p.eyeH * .75));
  return p;
}

// How far forward the face reaches at a point seen from the front.
function faceDepth(geometry) {
  const p = geometry.attributes.position.array, index = geometry.index.array, tris = [];
  for (let i = 0; i < index.length; i += 3) {
    const t = [index[i], index[i + 1], index[i + 2]].flatMap(v => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]]);
    if (t[2] > .1 && t[5] > .1 && t[8] > .1) tris.push(t);
  }
  return (x, y) => {
    let depth = -Infinity;
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of tris) {
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
      if (u >= -.001 && v >= -.001 && u + v <= 1.001) depth = Math.max(depth, u * az + v * bz + (1 - u - v) * cz);
    }
    return depth;
  };
}

// A patch lying on the face between two curves; `at(t, s)` gives the point,
// t running from left to right and s from the lower to the upper edge.
function patch(columns, rows, at) {
  const position = [], normal = [], index = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) {
    const [x, y, z] = at(c / columns, r / rows), n = new THREE.Vector3(x * 1.6, 0, 1).normalize();
    position.push(x, y, z); normal.push(n.x, n.y, n.z);
    if (r && c) {
      const i = r * (columns + 1) + c, below = i - columns - 1;
      index.push(below - 1, below, i, below - 1, i, i - 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setIndex(index);
  return g;
}

// Eyes, brows and mouth in the manner of the first polygon fighting games: a
// few straight-edged fields per feature. An eye is a narrow white field with a
// flat top, framed in dark skin, its iris a block cut off by the lid; the brow
// is a wedge close above it; the mouth is one bent line.
const EYES = { // slant of the outer corner, how flat the top is, and how open the eye is
  almond: [.16, .55, 1], narrow: [.24, .45, .86], hooded: [.08, .40, .92], deep: [.04, .60, .92], round: [.02, .72, 1.12], wide: [.10, .66, 1.06],
};
// Brows as outlines from the nose out: [u, lower edge, upper edge], the edges
// measured in thicknesses. Every brow shape of a face is one of several cuts.
const BROWS = {
  wedge: [[-1.12, -.4, 1.2], [.20, .2, 1.9], [1.22, .2, .3]],                                // blunt, drawn out to a point
  slab: [[-1.05, -.1, 1.3], [.95, .1, 1.4], [1.05, .3, 1.0]],                                // an even bar
  stub: [[-1.00, -.2, 1.5], [.10, .2, 1.9], [.72, .3, 1.2]],                                 // short and thick
  tick: [[-1.12, -.8, .6], [.52, 1.2, 2.5], [1.22, -.1, .1]],                                // straight up, then sharply down
  arch: [[-1.05, -.3, .6], [-.35, .8, 1.8], [.45, 1.2, 2.1], [1.22, -.3, -.1]],              // a high bow
  leaf: [[-1.10, .2, .5], [-.35, -.1, 1.2], [.35, .1, 1.4], [1.18, -.1, .1]],                // thin at both ends
  low: [[-1.15, -.5, 1.4], [-.30, -.3, 2.1], [.60, -.3, 1.7], [1.20, -.7, .2]],              // heavy, over the eye
  sad: [[-1.02, .7, 2.0], [.10, .3, 1.4], [1.20, -.9, -.6]],                                 // falling to the temple
  hook: [[-1.18, -1.0, .3], [-.70, -.1, 1.7], [.40, .5, 1.6], [1.22, .3, .4]],               // drawn down at the nose
};
const BROW_CUTS = { straight: ['slab', 'wedge', 'stub', 'leaf'], thin: ['leaf', 'arch', 'sad', 'tick'], arched: ['arch', 'tick', 'hook', 'wedge'], thick: ['low', 'wedge', 'stub', 'hook'], angled: ['tick', 'hook', 'wedge', 'low'] };

// Straight lines through points [x, y].
const bent = points => x => {
  let i = 1;
  while (i < points.length - 1 && x > points[i][0]) i++;
  const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
  return y0 + (y1 - y0) * Math.max(0, Math.min(1, (x - x0) / (x1 - x0)));
};

function faceFeatures(p, depth, seed, face, detail = 1) {
  const cx = .102 + p.eyeGap * .35, cy = .468, half = .057 * p.eyeW * (.95 + hash(seed + 777) % 1000 / 1000 * .10);
  const [slant, flat, open] = EYES[face?.eyeShape] ?? EYES.almond, tall = .026 * p.eyeH * open;
  const irisR = Math.min(p.irisR * .98, half * .66), columns = Math.max(6, Math.round(24 * detail));
  const parts = { white: [], iris: [], pupil: [], frame: [], brow: [], lips: [], line: [] };
  // u runs from the nose (-1) to the temple (1).
  const upper = bent([[-1, -.35], [-.55, flat], [.45, flat + .22], [1, slant + .12]].map(([u, y]) => [u, y * tall]));
  const lower = bent([[-1, -.35], [-.40, -.78], [.45, -.66], [1, slant + .12]].map(([u, y]) => [u, y * tall]));
  const pick = k => hash(seed + k) % 1000 / 1000, cuts = BROW_CUTS[face?.browShape] ?? BROW_CUTS.straight;
  const cut = BROWS[cuts[hash(seed + 881) % cuts.length]], below = bent(cut.map(([u, low]) => [u, low])), over = bent(cut.map(([u, , high]) => [u, high]));
  const thick = .0125 * p.browThick * (.85 + pick(882) * .5), long = .90 + pick(883) * .16, gap = .041 + pick(884) * .009 + p.browLift * .6;
  const tilt = p.browAngle * .5 - .02 - pick(885) * .11, nick = hash(seed + 886) % 11 === 0; // a shaved line now and then
  for (const side of [-1, 1]) {
    // The eye is a flat plate in front of the socket, so its edges stay straight.
    const inner = depth(side * (cx - half), cy), outer = depth(side * (cx + half), cy), plate = u => inner + (outer - inner) * (u + 1) / 2;
    let clear = 0;
    for (let u = -1; u <= 1.01; u += .2) for (const edge of [lower, upper]) clear = Math.max(clear, depth(side * (cx + u * half), cy + edge(u)) - plate(u));
    const field = (from, to, low, high, lift) => patch(columns, 1, (t, s) => {
      const u = from + (to - from) * (side > 0 ? t : 1 - t);
      return [side * (cx + u * half), cy + low(u) + (high(u) - low(u)) * s, plate(u) + clear + lift];
    });
    const lid = bent([[-1.1, .06], [-.4, .26], [.5, .34], [1.12, .04]]), under = bent([[-1.1, .04], [.3, .16], [1.12, .04]]);
    parts.frame.push(field(-1.1, 1.12, u => lower(u) - under(u) * tall, u => upper(u) + lid(u) * tall, 0));
    parts.white.push(field(-1, 1, lower, upper, .002));
    // Both blocks look a little to the nose and hang from the lid.
    const block = (r, drop, lift) => field(-r / half - .04, r / half - .04, u => Math.max(lower(u), -drop), upper, lift);
    parts.iris.push(block(irisR, irisR * 1.05, .004));
    parts.pupil.push(block(irisR * p.pupil, irisR * .42, .006));
    const piece = (from, to) => parts.brow.push(patch(columns, 2, (t, s) => {
      const q = from + (to - from) * (side > 0 ? t : 1 - t), u = q * long, x = side * (cx + u * half);
      const y = cy + gap - tilt * u * .05 + (below(q) + (over(q) - below(q)) * s) * thick;
      return [x, y, Math.max(depth(x, y), depth(x, y + .006), depth(x, y - .006), .1) + .006];
    }));
    const [start, end] = [cut[0][0], cut.at(-1)[0]];
    if (nick) { piece(start, .42); piece(.56, end); } else piece(start, end);
  }
  const wide = .060, my = .262, curve = bent([[-1, .006], [-.45, .002], [0, -.002], [.45, .002], [1, .006]]);
  const mouth = (from, to, lift, w = 1) => patch(columns, 1, (t, s) => {
    const v = (t * 2 - 1) * w, x = v * wide, y = my + curve(v) + from(v) + (to(v) - from(v)) * s;
    return [x, y, Math.max(depth(x, y), .1) + lift];
  });
  const full = p.lips, edge = h => bent([[-1, 0], [-.4, h], [.4, h], [1, 0]]);
  parts.lips.push(mouth(edge(-.017 * full), edge(.009 * full), .004, .92));
  parts.line.push(mouth(edge(-.0022), edge(.0026), .006));
  return Object.fromEntries(Object.entries(parts).map(([name, list]) => [name, mergeParts(list)]));
}

// A neck from the collar into the skull: oval, a little wider at the base.
// Each ring is [y, z, half width, half depth].
export function addNeck(parent, material, rings) {
  const position = [], index = [], sides = 10;
  rings.forEach(([y, z, rx, rz], r) => {
    for (let k = 0; k <= sides; k++) {
      const a = k / sides * Math.PI * 2;
      position.push(Math.sin(a) * rx, y, z + Math.cos(a) * rz);
      if (r && k) { const i = r * (sides + 1) + k, below = i - sides - 1; index.push(below - 1, below, i, below - 1, i, i - 1); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const neck = new THREE.Mesh(g, material);
  neck.castShadow = neck.receiveShadow = true;
  parent.add(neck);
  return neck;
}

// Merge indexed position/normal geometries into one, so a head is a
// handful of draw calls instead of a dozen.
function mergeParts(geoms) {
  let vTotal = 0, iTotal = 0;
  for (const g of geoms) { vTotal += g.attributes.position.count; iTotal += g.index.count; }
  const pos = new Float32Array(vTotal * 3), nor = new Float32Array(vTotal * 3);
  const idx = new (vTotal > 65535 ? Uint32Array : Uint16Array)(iTotal);
  let vo = 0, io = 0;
  for (const g of geoms) {
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    const gi = g.index.array;
    for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo;
    vo += g.attributes.position.count; io += gi.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

// Builds a head into its group: skin, eyes, brows and mouth, and hair last, each
// in one mesh. `seat` places it over the game's own neck; `f` scales it. The
// second level of detail only simplifies the eyes.
export const BUILD = [1.12, .91, 1.05];
const CHIN = .14;
export function buildHead(head, material, { face, skinTone, hairColor, hairstyle, seed = 0, f = 1, seat = -.2 }) {
  const p = resolveMorph(face, seed), grp = new THREE.Group();
  // Broader than it is modelled, and shorter, measured from the chin.
  grp.scale.set(...BUILD).multiplyScalar(.42 * f);
  grp.position.y = (seat + CHIN * .42 * (1 - BUILD[1])) * f;
  const skin = skinGeometry(p), layers = [lowerCrown(hairGeometry(hairstyle, radiusOf(skin), seed, hash))];
  lowerCrown(tuckUnderHair(skin));
  if (!['long', 'buzz'].includes(hairstyle) && !face?.dyed && hash(seed + 777) % 4 === 0) layers.push(beardGeometry(p, hash(seed + 778) % 2));
  const hair = mergeParts(layers), skinMat = material(skinTone), hairMat = material(hairColor);
  const tint = (color, by) => new THREE.Color(color).multiply(new THREE.Color(by)).getHex();
  const colors = { white: 0xffffff, iris: face?.iris ?? 0x3a2417, pupil: 0x0c0a09, frame: tint(skinTone, 0x7d4b3c), line: tint(skinTone, 0x3a1f1c), brow: hairColor === face?.hair ? face.brow : hairColor, lips: tint(skinTone, 0xd9a59a) };
  const paints = Object.fromEntries(Object.entries(colors).map(([name, color]) => [name, Object.assign(material(color), { flatShading: false })]));
  const depth = faceDepth(skin), lod = new THREE.LOD();
  for (const [distance, detail] of [[0, 1], [20, .3]]) {
    const level = new THREE.Group(), features = faceFeatures(p, depth, seed, face, detail);
    level.add(new THREE.Mesh(skin, skinMat), ...Object.entries(features).map(([name, geometry]) => new THREE.Mesh(geometry, paints[name])), new THREE.Mesh(hair, hairMat));
    level.children[0].castShadow = level.children.at(-1).castShadow = true;
    lod.addLevel(level, distance);
  }
  grp.add(lod);
  head.add(grp);
  // How large it came out, for the plain head seen from far away.
  const box = geometry => {
    geometry.computeBoundingBox();
    const b = geometry.boundingBox.clone();
    b.min.multiply(grp.scale).add(grp.position);
    b.max.multiply(grp.scale).add(grp.position);
    return b;
  };
  head.userData.size = { skin: box(skin), hair: box(hair) };
  return grp;
}
