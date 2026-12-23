import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { HEAD_SKIN, HEAD_HAIR } from './head-model.js';

// Face variation with regional character. Each face type bundles an eye
// shape, a brow shape, iris colours, nose/lip proportions and a coherent
// skin-tone pool, so a Japanese squad, a French squad and a Brazilian
// squad do not all read as the same face with different paint.
// Hair as [colour, brow colour]. Players are in their 20s-30s: no grey or
// silver (referees get theirs in sidelines.js). Dyed hair keeps dark brows.
const HAIR = {
  black: [0x17161a, 0x17161a], soft: [0x2b211b, 0x261d18], brown: [0x4a3222, 0x3d291c], chestnut: [0x6e4628, 0x54361f],
  sand: [0x9b7449, 0x745433], blond: [0xc9a35c, 0x94713c], paleBlond: [0xe2c98d, 0xa58a55], ginger: [0xa34e22, 0x7e3d1c],
  dyedBlond: [0xd8b562, 0x33261c], dyedAsh: [0x857866, 0x2b231d], dyedRed: [0x7a2e1d, 0x2e1f18],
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
// ---------------------------------------------------------------------------
// Imported head (head-model.js: Quaternius Universal Base Characters, CC0)
// reshaped per player. The base mesh is cut at the jaw line (the games
// attach their own neck cylinders) and morphed in its source space —
// jaw width and chin, cranium proportions, nose width / height / lift
// and lip fullness on the skin; brow thickness / angle, brow position
// following the eye spacing, and jaw-following on the hair — then
// converted to game space. The eyes are drawn as subtle deformed
// white/iris/pupil planes. Morph strength is deliberately strong
// so the six face types read as different people at game distance.
// f scales the finished head (basketball uses 1.02).
// ---------------------------------------------------------------------------

export const HAIRSTYLES = ['short', 'buzz', 'mash', 'sidepart', 'centerpart', 'slickback', 'wavy', 'curly', 'ponytail', 'long', 'afro'];

// Per-type morph parameters (1 = the base model unchanged). Eye width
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
function profileShift(x, y, z, p) {
  const bell = (v, at, wide) => Math.exp(-(((v - at) / wide) ** 2));
  return clamp01((-y - .05) / .1) * (p.forehead * bell(z, 4.67, .10) + p.ridge * bell(z, 4.53, .05) * bell(x, 0, .19)
    + p.root * bell(z, 4.475, .04) * bell(x, 0, .05) + p.bridge * bell(z, 4.43, .045) * bell(x, 0, .045)
    + Math.min(0, p.bridge) * 1.3 * bell(z, 4.36, .04) * bell(x, 0, .06)); // a low bridge ends in a flatter tip
}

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
  // The base model is a stern comic hero: slim the jaw, shorten the chin and
  // keep the type's character without the scowl.
  p.jaw = .955 + (p.jaw - 1) * .7;
  p.chin = .95 + (p.chin - 1) * .6;
  p.browThick = .55 + p.browThick * .32;
  p.browAngle *= .45;
  p.eyeH = Math.max(.78, Math.min(1.08, .3 + p.eyeH * .75));
  return p;
}

const clamp01 = v => Math.max(0, Math.min(1, v));
const gauss = (x, y, z, cx, cy, cz, s) => Math.exp(-(((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) / (s * s)));

function morphSkin(P, p) {
  const out = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) {
    let x = P[i], y = P[i + 1], z = P[i + 2];
    if (z < 4.42) { // jaw width; chin protrusion on the front
      const f = Math.pow(clamp01((4.42 - z) / .34), .7);
      x *= 1 + (p.jaw - 1) * f;
      if (z < 4.24 && y < -.05) y *= 1 + (p.chin - 1) * f;
    }
    if (z > 4.26) { // cranium width / length
      const f = clamp01((z - 4.26) / .2);
      x *= 1 + (p.headW - 1) * f;
      y = -.02 + (y + .02) * (1 + (p.headL - 1) * f);
    }
    const wn = gauss(x, y, z, 0, -.255, 4.365, .088); // nose cluster
    if (wn > .01) {
      x *= 1 + (p.noseW - 1) * wn;
      z = 4.365 + (z - 4.365) * (1 + (p.noseH - 1) * wn) + p.noseLift * wn;
      y = -.255 + (y + .255) * (1 + (p.noseW - 1) * .35 * wn);
    }
    y -= profileShift(x, y, z, p);
    const wl = gauss(x, y, z, 0, -.225, 4.235, .07); // mouth / lips
    if (wl > .01) z = 4.235 + (z - 4.235) * (1 + (p.lips - 1) * wl);
    if (z < 4.22 && y < -.1) z += (4.22 - z) * .22 * clamp01((-y - .1) / .08); // a shorter chin
    // The nape runs into the neck instead of jutting out over it.
    if (z < 4.36 && y > .08) y -= (y - .08) * .42 * clamp01((4.36 - z) / .13);
    out[i] = x; out[i + 1] = y; out[i + 2] = z;
  }
  return out;
}

function morphHair(P, p, afro) {
  const out = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) {
    let x = P[i], y = P[i + 1], z = P[i + 2];
    if (z < 4.42) { // beard and sideburns follow the jaw
      const f = Math.pow(clamp01((4.42 - z) / .34), .7);
      x *= 1 + (p.jaw - 1) * f;
    }
    if (z > 4.26) {
      const f = clamp01((z - 4.26) / .2);
      x *= 1 + (p.headW - 1) * f;
      y = -.02 + (y + .02) * (1 + (p.headL - 1) * f);
    }
    y -= profileShift(x, y, z, p); // the hairline stays on the forehead
    if (afro) { // volume on top and behind; the hairline stays on the skin
      // Wider and deeper but hardly taller, or the head turns into an egg.
      const w = clamp01((z - 4.50) / .16) * clamp01((y + .09) / .18);
      x *= 1 + .17 * w; y = -.02 + (y + .02) * (1 + .11 * w); z += .035 * w * clamp01((z - 4.6) / .15);
    }
    out[i] = x; out[i + 1] = y; out[i + 2] = z;
  }
  return out;
}

// The cut left rags of the model's neck and shoulders on the skin; the head
// ends under the jaw, where the games' own neck goes in.
const SKIN_FACES = HEAD_SKIN.i.filter((_, k) => {
  const first = k - k % 3;
  return [0, 1, 2].every(c => HEAD_SKIN.p[HEAD_SKIN.i[first + c] * 3 + 2] > 4.1);
}).concat(chinFaces());
// It also took the chin: its corners are still there, the faces are not.
function chinFaces() {
  const P = HEAD_SKIN.p, corner = (x, y, z) => {
    let best = 0, near = Infinity;
    for (let v = 0; v < P.length / 3; v++) {
      const d = Math.hypot(P[v * 3] - x, P[v * 3 + 2] - 4 - y, -P[v * 3 + 1] - z);
      if (d < near) { near = d; best = v; }
    }
    return best;
  };
  return [1, -1].flatMap(side => {
    const at = { a: [.127, .226, .182], b: [.056, .205, .219], c: [0, .198, .228], d: [.121, .177, .165], e: [.076, .141, .217], f: [0, .133, .231],
      g: [.069, .136, .160], h: [0, .118, .183], i: [.112, .159, .128], j: [.080, .175, .010], k: [0, .160, .027] };
    for (const key in at) at[key] = corner(at[key][0] * side, at[key][1], at[key][2]);
    return ['cfe', 'ceb', 'bea', 'aed', 'fhe', 'hge', 'egd', 'gid', 'hkg', 'kjg', 'gji']
      .flatMap(face => (side > 0 ? [...face] : [...face].reverse()).map(key => at[key]));
  });
}
// Brows are drawn with the eyes, so the hair parts leave theirs out.
const isBrow = (P, v) => P[v * 3 + 1] < -.17 && Math.abs(P[v * 3]) < .2 && P[v * 3 + 2] > 4.47 && P[v * 3 + 2] < 4.56;
const hairFaces = part => part.faces ??= part.i.filter((_, k) => {
  const first = k - k % 3;
  return ![0, 1, 2].every(c => isBrow(part.p, part.i[first + c]));
});

// A rounder skin from the few faces of the model: normals are shared by all
// corners at one point, and each face is split in four along the curve they
// describe (Phong tessellation).
function smoothSkin(P, faces) {
  const ids = new Map(), points = [], tris = faces.map(v => {
    const at = [P[v * 3], P[v * 3 + 2] - 4, -P[v * 3 + 1]], key = at.map(n => n.toFixed(3)).join();
    if (!ids.has(key)) { ids.set(key, points.length); points.push(new THREE.Vector3(...at)); }
    return ids.get(key);
  });
  // The model's sculpted lips end in sharp folds; the mouth is drawn instead.
  const near = points.map(() => new Set()), folds = points.map(q => q.z > .1 && Math.abs(q.x) < .105 && q.y > .2 && q.y < .3);
  for (let i = 0; i < tris.length; i++) near[tris[i]].add(tris[i - i % 3 + (i + 1) % 3]).add(tris[i - i % 3 + (i + 2) % 3]);
  for (let round = 0; round < 3; round++) {
    const mean = points.map((q, v) => folds[v] ? [...near[v]].reduce((sum, w) => sum.add(points[w]), new THREE.Vector3()).divideScalar(near[v].size) : q);
    points.forEach((q, v) => { if (folds[v]) q.lerp(mean[v], .6); });
  }
  // The underside of the jaw went with the neck: close it.
  const open = new Map();
  for (let i = 0; i < tris.length; i++) {
    const a = tris[i], b = tris[i % 3 === 2 ? i - 2 : i + 1];
    if (!open.delete(`${b},${a}`)) open.set(`${a},${b}`, [a, b]);
  }
  const rim = [...open.values()].filter(edge => edge.every(v => points[v].y < .27));
  const palate = points.push(new THREE.Vector3(0, .2, -.03)) - 1;
  for (const [a, b] of rim) tris.push(b, a, palate);
  const normalsOf = list => {
    const normals = points.map(() => new THREE.Vector3()), u = new THREE.Vector3(), w = new THREE.Vector3();
    for (let i = 0; i < list.length; i += 3) {
      const [a, b, c] = [list[i], list[i + 1], list[i + 2]];
      u.subVectors(points[b], points[a]).cross(w.subVectors(points[c], points[a]));
      for (const v of [a, b, c]) normals[v].add(u);
    }
    return normals.map(n => n.normalize());
  };
  const normals = normalsOf(tris), middles = new Map();
  const middle = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (!middles.has(key)) {
      const m = points[a].clone().lerp(points[b], .5), pull = new THREE.Vector3();
      for (const v of [a, b]) pull.addScaledVector(normals[v], normals[v].dot(points[v].clone().sub(m)) / 2);
      middles.set(key, points.push(m.addScaledVector(pull, .7)) - 1);
    }
    return middles.get(key);
  };
  const fine = [];
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]], ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
    fine.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  const g = new THREE.BufferGeometry();
  const smooth = normalsOf(fine);
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(p => p.toArray()), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(smooth.flatMap(n => n.toArray()), 3));
  g.setIndex(fine);
  return g;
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

// Eyes, lids, brows and mouth, as geometry per colour. The white is an almond
// lying in the socket; iris and pupil end at the lids.
function faceFeatures(p, depth, seed, detail = 1) {
  const cx = .108 + p.eyeGap * .35, cy = .462, half = .049 * p.eyeW * (.94 + hash(seed + 777) % 1000 / 1000 * .12);
  const tall = .031 * p.eyeH, n = k => Math.max(3, Math.round(k * detail));
  const parts = { white: [], iris: [], pupil: [], line: [], brow: [], lips: [] };
  for (const side of [-1, 1]) {
    const inner = depth(side * (cx - half), cy), outer = depth(side * (cx + half), cy);
    // u and v run from -1 to 1 across the eye, u towards the temple.
    const upper = u => tall * Math.pow(Math.max(0, 1 - u * u), .62) + .004 * u, lower = u => -tall * .78 * Math.pow(Math.max(0, 1 - u * u), .75) + .004 * u;
    const point = (u, y, lift) => {
      const x = side * (cx + u * half), rest = inner + (outer - inner) * (u + 1) / 2 + .010 * (1 - u * u);
      return [x, cy + y, Math.max(rest, Math.max(depth(x, cy + y), 0) + .001) + lift];
    };
    const u = t => side * (t * 2 - 1);
    parts.white.push(patch(n(12), 2, (t, s) => point(u(t), lower(u(t)) + (upper(u(t)) - lower(u(t))) * s, .002)));
    const disc = (r, lift) => patch(n(10), 2, (t, s) => {
      const a = (t * 2 - 1) * Math.PI / 2, dx = Math.sin(a) * r, dy = Math.cos(a) * r, at = side * dx / half;
      const top = Math.min(upper(at), .002 + dy), bottom = Math.max(lower(at), .002 - dy);
      return point(at, bottom + (top - bottom) * s, lift);
    });
    parts.iris.push(disc(p.irisR, .005));
    parts.pupil.push(disc(p.irisR * p.pupil, .008));
    parts.line.push(patch(n(12), 1, (t, s) => { const v = u(t) * 1.04; return point(v, upper(Math.max(-1, Math.min(1, v))) - .002 + s * (.006 + .003 * (v + 1)), .007); }));
    const slope = p.browAngle * .5, thick = .011 * p.browThick;
    parts.brow.push(patch(n(8), 1, (t, s) => {
      const v = u(t), x = side * (cx + .004 + v * .058), y = cy + .061 + p.browLift + .009 * (1 - v * v) - slope * v * .058 - .004 * v;
      const h = y + (s - .5) * 2 * thick * (v > 0 ? 1 - .55 * v : 1);
      return [x, h, Math.max(depth(x, h), .15) + .006];
    }));
  }
  // Corners slightly up: a face at rest, not a scowl.
  const wide = .058, my = .262;
  const mouth = (from, to, lift) => patch(n(12), 1, (t, s) => {
    const v = t * 2 - 1, x = v * wide, y = my + .010 * v * v + (from + (to - from) * s) * (1 - v * v) * p.lips;
    return [x, y, Math.max(depth(x, y), .15) + lift];
  });
  parts.lips.push(mouth(-.017, .013, .004));
  parts.line.push(mouth(-.0025, .0015, .006));
  return Object.fromEntries(Object.entries(parts).map(([name, list]) => [name, mergeParts(list)]));
}

// A neck from the collar into the skull: oval, a little wider at the base.
// Each ring is [y, z, half width, half depth].
export function addNeck(parent, material, rings) {
  const position = [], index = [], sides = 14;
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

// Source space (z up, face towards -y) -> head-group space (y up, face +z).
function partGeometry(part, morphed, faces = hairFaces(part)) {
  const g = new THREE.BufferGeometry();
  const N = part.n, p2 = new Float32Array(morphed.length), n2 = new Float32Array(N.length);
  for (let i = 0; i < morphed.length; i += 3) {
    p2[i] = morphed[i]; p2[i + 1] = morphed[i + 2] - 4.0; p2[i + 2] = -morphed[i + 1];
    n2[i] = N[i]; n2[i + 1] = N[i + 2]; n2[i + 2] = -N[i + 1];
  }
  g.setAttribute('position', new THREE.BufferAttribute(p2, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(n2, 3));
  g.setIndex(faces);
  return g;
}

// Hair as one soft surface: normals are shared across the faces except at real
// edges. The beard is lifted clear of the rounded skin under it.
function hairGeometry(part, morphed) {
  const faces = part === HEAD_HAIR.beard ? part.beard ??= hairFaces(part).filter((_, k, all) => {
    const first = k - k % 3; // the scalp of this part floats over the forehead
    return [0, 1, 2].every(c => part.p[all[first + c] * 3 + 2] < 4.47 && part.p[all[first + c] * 3 + 1] < .02);
  }) : hairFaces(part);
  const flat = partGeometry(part, morphed, faces);
  flat.deleteAttribute('normal');
  const g = toCreasedNormals(flat, 1.05), at = g.attributes.position, n = g.attributes.normal;
  if (part === HEAD_HAIR.beard) {
    const lifts = new Map(), key = i => [at.getX(i), at.getY(i), at.getZ(i)].map(v => v.toFixed(3)).join();
    for (let i = 0; i < at.count; i++) {
      if (!lifts.has(key(i))) lifts.set(key(i), new THREE.Vector3());
      lifts.get(key(i)).add(new THREE.Vector3().fromBufferAttribute(n, i));
    }
    const moved = [];
    for (let i = 0; i < at.count; i++) {
      const lift = lifts.get(key(i)), by = .014 * clamp01((.42 - at.getY(i)) / .08) / (lift.length() || 1);
      moved.push(at.getX(i) + lift.x * by, at.getY(i) + lift.y * by, at.getZ(i) + lift.z * by);
    }
    at.array.set(moved);
  }
  const outside = [...Array(at.count).keys()];
  // The beard stands off the jaw, so its inside shows from behind.
  g.setIndex(part === HEAD_HAIR.beard ? [...outside, ...outside.map(i => i - i % 3 + 2 - i % 3)] : outside);
  return g;
}

// Slabs of the model that stand up from the plain cut.
const SLABS = { slickback: ['flattop', 'quiff'] };

// The model's hair stops level with the ears. This grows it down the back of
// the head to the nape: [how low it reaches, how full it is at the tips].
const NAPES = { buzz: [.22, .010], short: [.17, .014], slickback: [.15, .018], sidepart: [.15, .018], afro: [.17, .03],
  mash: [.12, .026], centerpart: [.12, .026], curly: [.12, .036], wavy: [.10, .034], ponytail: [.10, .030], long: [.03, .055] };
const AXIS = -.03; // the line inside the skull that the back is measured from

// How far the surface lies from that axis; `a` is 0 straight back, or
// straight ahead for the front.
function radiusFrom(geometry, front = false) {
  const p = geometry.attributes.position.array, index = geometry.index.array, tris = [];
  for (let i = 0; i < index.length; i += 3) {
    const t = [index[i], index[i + 1], index[i + 2]].map(v => [p[v * 3], p[v * 3 + 1], (AXIS - p[v * 3 + 2]) * (front ? -1 : 1)]);
    if (t.some(v => v[2] > 0)) tris.push(t);
  }
  return (a, y) => {
    const sin = Math.sin(a), cos = Math.cos(a);
    let radius = 0;
    for (const [A, B, C] of tris) {
      if (A[1] < y && B[1] < y && C[1] < y || A[1] > y && B[1] > y && C[1] > y) continue;
      // Across the direction of view, and along it.
      const [au, bu, cu] = [A, B, C].map(v => v[0] * cos - v[2] * sin), [ar, br, cr] = [A, B, C].map(v => v[0] * sin + v[2] * cos);
      const d = (B[1] - C[1]) * (au - cu) + (cu - bu) * (A[1] - C[1]);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((B[1] - C[1]) * -cu + (cu - bu) * (y - C[1])) / d, v = ((C[1] - A[1]) * -cu + (au - cu) * (y - C[1])) / d;
      if (u >= -.001 && v >= -.001 && u + v <= 1.001) radius = Math.max(radius, u * ar + v * br + (1 - u - v) * cr);
    }
    return radius;
  };
}

// A sheet of hair hanging over the skin. `strand(side)` gives a strand's knots
// from its root down as { a, y, bare, radius }: the skin's radius and its own.
function hairSheet(columns, strand, front = false) {
  const position = [], index = [], placed = [], sheet = [];
  for (let c = 0; c <= columns; c++) {
    // The outermost columns and the last row turn in to the skin, so that
    // the sheet has thickness and closed ends.
    const knots = strand(Math.max(-1, Math.min(1, (c - 1) / (columns - 2) * 2 - 1)), c), rows = knots.length - 1;
    // Hair hangs over the hollows below the edge of the cap and the skull.
    for (let r = 1; r < rows - 1; r++) for (let i = 0; i < r; i++) for (let j = r + 1; j < rows; j++) {
      knots[r].radius = Math.max(knots[r].radius, knots[i].radius + (knots[j].radius - knots[i].radius) * (r - i) / (j - i));
    }
    for (const [r, knot] of knots.entries()) {
      knot.tucked = !c || c === columns || r === rows ? knot.bare - .02 : r ? knot.radius : knot.radius - .012;
    }
    sheet.push(knots);
  }
  const rows = sheet[0].length - 1, z = front ? 1 : -1;
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) {
    const { a, y, radius, tucked } = sheet[c][r];
    position.push(Math.sin(a) * radius, y, AXIS + z * Math.cos(a) * radius);
    placed.push(Math.sin(a) * tucked, y, AXIS + z * Math.cos(a) * tucked);
    if (r && c) {
      const i = r * (columns + 1) + c, over = i - columns - 1;
      index.push(...(front ? [over - 1, i, over, over - 1, i - 1, i] : [over - 1, over, i, over - 1, i, i - 1]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals(); // of the hair's own curve, before its rims are tucked in
  g.setAttribute('position', new THREE.Float32BufferAttribute(placed, 3));
  const n = g.attributes.normal, like = (c, r, c2, r2) => { const i = r * (columns + 1) + c, j = r2 * (columns + 1) + c2; n.setXYZ(i, n.getX(j), n.getY(j), n.getZ(j)); };
  for (let c = 0; c <= columns; c++) like(c, rows, c, rows - 1);
  for (let r = 0; r <= rows; r++) { like(0, r, 1, r); like(columns, r, columns - 1, r); }
  return g;
}

function napeHair(style, skin, shell) {
  const [low, full] = NAPES[style] ?? NAPES.short, rows = 9;
  return hairSheet(16, side => {
    const edge = Math.abs(side), top = .56 + .06 * edge * edge, bottom = low + .10 * edge ** 3;
    return Array.from({ length: rows + 1 }, (_, r) => {
      const t = Math.min(1, r / (rows - 1)), a = side * (1.22 - .34 * t), y = top + (bottom - top) * t;
      let bare = Math.max(skin(a, y), skin(a - .045, y), skin(a + .045, y), skin(a, y - .018), skin(a, y + .018)); // bumps between the knots too
      for (let up = y; bare < .16 && up < .4; up += .02) bare = skin(a, up);
      const above = shell(a, y), thick = .010 + (full - .010) * t;
      return { a, y, bare, radius: Math.max(bare + thick * (1 - .6 * edge ** 4), above && above + (r > 1 ? .006 : .002)) };
    });
  });
}

// What the hair does over the forehead: the height of its lower edge at `u`
// (-1 to 1, temple to temple; the brows are at .53, the bare hairline of the
// model near .70) and how far it stands off the skin.
const peak = (u, at, wide) => Math.exp(-(((u - at) / wide) ** 2));
const LINES = [ // hairlines for hair that is cut short or combed back
  u => .672 - .020 * u ** 4,                      // straight
  u => .692 - .058 * peak(u, 0, .17),             // widow's peak
  u => .694 - .095 * Math.abs(u) ** 2.4,          // round
  u => .655 + .040 * peak(Math.abs(u), .62, .20), // receding at the temples
];
const FRINGES = {
  short: { off: .016, edge: (u, saw) => .675 + .016 * saw - .02 * u * u },
  mash: { off: .040, edge: (u, saw) => .595 + .008 * saw - .02 * u * u },
  curly: { off: .046, edge: u => .650 + .018 * Math.sin(u * 15) },
  sidepart: { off: .036, edge: u => .715 - .115 * clamp01((u + .55) / 1.3) ** .8 - .06 * clamp01((-u - .55) / .45) },
  centerpart: { off: .034, edge: u => .735 - .17 * Math.abs(u) ** .75 },
  long: { off: .030, edge: u => .735 - .23 * Math.abs(u) ** 1.1 },
  wavy: { off: .030, edge: u => .665 - .045 * u + .020 * Math.sin(u * 8) },
};

function fringeHair(style, skin, shell, seed) {
  const own = FRINGES[style], { off, edge } = own ?? { off: .007, edge: LINES[hash(seed + 555) % LINES.length] };
  const flip = hash(seed + 556) % 2 ? 1 : -1, higher = (hash(seed + 557) % 1000 / 1000 - .5) * (own ? .036 : .016), rows = 7;
  return hairSheet(26, (side, c) => {
    const a = side * 1.10, top = .80, bottom = Math.min(.745, edge(side * flip, c % 4 < 2 ? 1 : -1) + higher);
    return Array.from({ length: rows + 1 }, (_, r) => {
      const t = Math.min(1, r / (rows - 1)), y = top + (bottom - top) * t;
      const bare = Math.max(skin(a, y), skin(a, y - .015), skin(a, y + .015)), above = shell(a, y);
      return { a, y, bare, radius: Math.max(bare + .006 + (off - .006) * Math.sin(Math.PI * (.15 + .6 * t)), above && above + .003) };
    });
  }, true);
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

// A primitive baked at a position/scale (and optional y-rotation) in
// head-group space, ready to merge.
function prim(geo, sx, sy, sz, x, y, z, ry = 0) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
    new THREE.Vector3(sx, sy, sz));
  const g = geo.clone();
  g.applyMatrix4(m);
  return g;
}

// Build the imported head into the head group: skin (morphed), the
// deformed eye planes and one of the model's hair variants. About a
// quarter of short-haired players get the bearded variant. `seat` (in
// f units) positions the jaw-cut head over the game's neck cylinder.
//
// Performance: all the static parts are merged per material (skin +
// socket plugs + skull liners in one mesh, underlay + hair in one,
// the eye planes in three), and a THREE.LOD swaps the full assembly
// for a plain skin+hair head beyond 20 units - at broadcast distance
// the eyes and liners are invisible anyway.
export function buildImportedHead(head, material, { face, skinTone, hairColor, hairstyle, seed = 0, f = 1, seat = -.2 }) {
  const p = resolveMorph(face, seed);
  const smooth = color => { const m = material(color); m.flatShading = false; return m; };
  const grp = new THREE.Group();
  grp.scale.setScalar(.42 * f);
  grp.position.y = seat * f;
  const skinMat = smooth(skinTone);
  const hairMat = smooth(hairColor);
  const skinP = morphSkin(HEAD_SKIN.p, p);
  // The model's eyeballs plugged real openings in the skin; without
  // them the sockets gape from side angles, and the scalp (which
  // belongs to the hair part) leaves fringe gaps at the temples,
  // hairline and back of the skull. Skin-coloured plugs and liners
  // just inside the shell fill every such gap; they are merged into
  // the skin mesh, so they cost no extra draw calls.
  const plugGeo = new THREE.SphereGeometry(.5, 8, 6);
  const linerGeo = new THREE.SphereGeometry(.5, 12, 9);
  const skinHigh = new THREE.Mesh(mergeParts([
    smoothSkin(skinP, SKIN_FACES),
    prim(plugGeo, .080, .085, .05, -.108, .455, .178),
    prim(plugGeo, .080, .085, .05, .108, .455, .178),
    prim(linerGeo, .30, .42, .30, 0, .40, -.005),
    prim(linerGeo, .316, .17, .304, 0, .445, -.002),
  ]), skinMat);
  skinHigh.castShadow = true;
  // The casual cut is the one part that fits the forehead, ears and back of
  // the skull; everything else is laid on it: a slab, a beard for a quarter
  // of the players, and the nape and fringe of the hairstyle.
  const slab = HEAD_HAIR[SLABS[hairstyle]?.[hash(seed + 558) % 2]], bearded = !['long', 'buzz'].includes(hairstyle) && !face?.dyed && hash(seed + 777) % 4 === 0;
  const capP = morphHair(HEAD_HAIR.casual.p, p, hairstyle === 'afro');
  if (slab || hairstyle === 'buzz') for (let i = 0; i < capP.length; i += 3) {
    capP[i] *= .98;
    capP[i + 1] = -.01 + (capP[i + 1] + .01) * .98;
    capP[i + 2] = 4.35 + (capP[i + 2] - 4.35) * .98;
  }
  const layers = [hairGeometry(HEAD_HAIR.casual, capP)];
  for (const part of [slab, bearded && HEAD_HAIR.beard]) if (part) layers.push(hairGeometry(part, morphHair(part.p, p, false)));
  const cap = mergeParts(layers), nape = napeHair(hairstyle, radiusFrom(skinHigh.geometry), radiusFrom(cap));
  const fringe = fringeHair(hairstyle, radiusFrom(skinHigh.geometry, true), radiusFrom(layers[0], true), seed);
  // What the nape covers is left out, or its corners would prick through.
  const at = cap.attributes.position, hidden = v => at.getY(v) < .5 && at.getZ(v) < AXIS && Math.abs(Math.atan2(at.getX(v), AXIS - at.getZ(v))) < 1.05;
  cap.setIndex([...cap.index.array].filter((_, k, all) => ![0, 1, 2].every(c => hidden(all[k - k % 3 + c]))));
  const hair = mergeParts([cap, nape, fringe]);
  const hairHigh = new THREE.Mesh(hair, hairMat);
  hairHigh.castShadow = true;
  const tint = (color, by) => new THREE.Color(color).multiply(new THREE.Color(by)).getHex();
  const colors = { white: 0xffffff, iris: face?.iris ?? 0x3a2417, pupil: 0x0c0a09, line: tint(skinTone, 0x5a3a34), brow: hairColor === face?.hair ? face.brow : hairColor, lips: tint(skinTone, 0xe0a49c) };
  const paints = Object.fromEntries(Object.entries(colors).map(([name, color]) => [name, smooth(color)]));
  const paint = features => Object.entries(features).map(([name, geometry]) => new THREE.Mesh(geometry, paints[name]));
  const depth = faceDepth(skinHigh.geometry);
  const high = new THREE.Group();
  high.add(skinHigh, ...paint(faceFeatures(p, depth, seed)), hairHigh);
  // Low LOD: the same morphed skin and hair, without plugs or
  // liners, and coarse eyes: a long lens still shows them.
  const low = new THREE.Group();
  const skinLow = new THREE.Mesh(partGeometry(HEAD_SKIN, skinP, SKIN_FACES), skinMat);
  skinLow.castShadow = true;
  const hairLow = new THREE.Mesh(hair, hairMat);
  hairLow.castShadow = true;
  low.add(skinLow, ...paint(faceFeatures(p, depth, seed, .3)), hairLow);
  const lod = new THREE.LOD();
  lod.addLevel(high, 0);
  lod.addLevel(low, 20);
  grp.add(lod);
  head.add(grp);
  return grp;
}
