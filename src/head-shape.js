// The heads: a face cut in few, deliberate planes (brow, cheekbone, jaw, a
// wedge of a nose), and hair as faceted blocks grown from the skull under it.
// Everything is in head space: y up, face towards +z, eyes at y .46.
import * as THREE from 'three';

export const clamp01 = v => Math.max(0, Math.min(1, v));
const bell = (v, at, wide) => Math.exp(-(((v - at) / wide) ** 2));

// Half the head as rows from under the jaw to the crown. Each row runs from the
// middle of the face round to the middle of the back:
// centre, beside the nose, under the eye, cheekbone, before the ear, behind it, back, centre back.
const CAGE = [
  [[0, .160, .100], [.036, .162, .098], [.066, .178, .070], [.090, .212, .022], [.104, .262, -.030], [.100, .285, -.085], [.066, .295, -.135], [0, .295, -.150]], // under the jaw
  [[0, .134, .194], [.044, .136, .187], [.090, .162, .150], [.138, .214, .082], [.170, .282, .006], [.150, .312, -.070], [.092, .335, -.155], [0, .335, -.178]], // jaw
  [[0, .176, .216], [.044, .179, .206], [.090, .200, .176], [.144, .254, .106], [.176, .314, .010], [.162, .345, -.080], [.102, .370, -.182], [0, .370, -.210]], // chin
  [[0, .218, .206], [.042, .222, .199], [.098, .244, .174], [.155, .294, .112], [.183, .346, .008], [.170, .370, -.090], [.110, .395, -.202], [0, .395, -.234]], // under the lip
  [[0, .262, .222], [.048, .264, .206], [.102, .280, .180], [.162, .324, .118], [.188, .372, .008], [.177, .394, -.100], [.116, .416, -.217], [0, .416, -.250]], // mouth
  [[0, .318, .224], [.042, .320, .210], [.098, .330, .188], [.169, .356, .124], [.192, .396, .008], [.183, .416, -.106], [.121, .436, -.229], [0, .436, -.263]], // under the nose
  [[0, .344, .284], [.045, .338, .214], [.099, .366, .196], [.176, .386, .130], [.195, .420, .008], [.188, .438, -.111], [.125, .456, -.238], [0, .456, -.273]], // nose tip
  [[0, .404, .266], [.028, .404, .222], [.100, .410, .206], [.183, .420, .136], [.198, .446, .010], [.193, .462, -.115], [.128, .478, -.246], [0, .478, -.281]], // cheekbone
  [[0, .468, .246], [.034, .466, .206], [.106, .464, .184], [.175, .470, .130], [.199, .488, .012], [.197, .502, -.119], [.130, .514, -.252], [0, .514, -.288]], // eyes
  [[0, .524, .242], [.042, .520, .236], [.108, .532, .220], [.174, .538, .146], [.201, .550, .012], [.200, .562, -.121], [.131, .572, -.256], [0, .572, -.292]], // brow
  [[0, .668, .226], [.062, .668, .218], [.122, .668, .188], [.174, .664, .108], [.200, .660, .000], [.199, .648, -.121], [.130, .652, -.250], [0, .652, -.285]], // forehead
  [[0, .724, .200], [.064, .724, .192], [.122, .722, .162], [.172, .720, .086], [.193, .720, -.014], [.187, .722, -.121], [.119, .724, -.226], [0, .724, -.256]],
  [[0, .806, .124], [.058, .805, .116], [.110, .801, .090], [.150, .795, .034], [.163, .792, -.038], [.155, .788, -.116], [.097, .785, -.186], [0, .785, -.210]],
  [[0, .852, .022], [.048, .851, .018], [.082, .848, .002], [.106, .844, -.024], [.112, .842, -.058], [.104, .840, -.100], [.064, .838, -.136], [0, .838, -.150]], // crown
];
// The cheek and the side of the jaw are single planes: in these columns the
// points between the two rows lie in line, and `skinGeometry` fans across.
const STRAIGHT = [[2, 3, 7], [3, 1, 7], [4, 1, 7], [5, 1, 7]];
function straighten(rows) {
  for (const [column, from, to] of STRAIGHT) for (let r = from + 1; r < to; r++) {
    const a = rows[from][column], b = rows[to][column];
    rows[r][column] = a.map((v, i) => v + (b[i] - v) * (r - from) / (to - from));
  }
  return rows;
}
const EAR = [[.196, .505, -.020], [.200, .520, -.070], [.198, .470, -.092], [.190, .400, -.068], [.188, .372, -.036], [.194, .430, -.012]];
const EAR_OUT = [[.216, .492, -.034], [.232, .505, -.076], [.228, .464, -.090], [.208, .408, -.068], [.202, .392, -.044], [.208, .440, -.026]];

// Moves a point of the cage to where this face has it.
function shape([x, y, z], p) {
  if (y < .42) x *= 1 + (p.jaw - 1) * Math.pow(clamp01((.42 - y) / .3), .7); // jaw
  if (y < .25 && z > .05) { z += (p.chin - .95) * .22; y -= (p.chin - .95) * .12 * clamp01((.25 - y) / .1); }
  const high = clamp01((y - .26) / .2); // skull width and length
  x *= 1 + (p.headW - 1) * high;
  z = .02 + (z - .02) * (1 + (p.headL - 1) * high);
  if (z > .1) {
    const nose = bell(y, .345, .055) * bell(x, 0, .055);
    x *= 1 + (p.noseW - 1) * .8 * nose;
    if (Math.abs(x) < .012) { z += (p.noseH - 1) * .11 * bell(y, .345, .045); y += p.noseLift * 1.4 * bell(y, .34, .03); }
    // Profile: forehead, brow ridge, root and bridge of the nose, full lips.
    z += p.forehead * bell(y, .67, .10) + p.ridge * .8 * bell(y, .53, .05) + p.root * .5 * bell(y, .468, .03) * bell(x, 0, .05)
      + p.bridge * bell(y, .404, .03) * bell(x, 0, .03) + (p.lips - 1) * .02 * bell(y, .262, .03) * bell(x, 0, .08);
  }
  return [x, y, z];
}

// Presses the crown down a little, on the skull and its hair alike.
const crown = y => y > .6 ? .6 + (y - .6) * .88 : y;
export function lowerCrown(geometry) {
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, crown(p.getY(i)));
  geometry.computeVertexNormals();
  return geometry;
}

// Draws the skull in where hair always covers it, so that it cannot show
// through the hair's wide facets.
export function tuckUnderHair(skin) {
  const p = skin.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i) - AXIS, a = Math.abs(Math.atan2(x, z)), deep = a > 2.15 && y > .40 ? .90 : a > 1.2 && y > .6 ? .94 : 1;
    p.setXYZ(i, x * deep, y - (y > .84 ? .02 : 0), z * deep + AXIS);
  }
  return skin;
}

function build(position, index) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// Both halves of the cage as one closed skin. Each four-sided field is folded
// along the diagonal that stands out, so planes meet in ridges, not creases.
export function skinGeometry(p) {
  const position = [], index = [], at = i => new THREE.Vector3().fromArray(position, i * 3), u = new THREE.Vector3(), v = new THREE.Vector3();
  const columns = CAGE[0].length * 2 - 2; // round the head, the middles only once
  for (const row of straighten(CAGE.map(points => points.map(q => shape(q, p))))) for (let c = 0; c < columns; c++) {
    const mirrored = c >= row.length, q = row[mirrored ? columns - c : c];
    position.push(mirrored ? -q[0] : q[0], q[1], q[2]);
  }
  // The big planes at the side: fans from a corner over a straight edge.
  for (const flip of [false, true]) {
    const point = (r, c) => r * columns + (flip ? columns - c : c), face = (a, b, c) => index.push(...(flip ? [c, b, a] : [a, b, c]));
    for (const [c, start] of [[2, 3], [3, 1], [4, 1]]) {
      for (let r = 2; r <= start; r++) face(point(r - 1, c), point(1, c + 1), point(r, c));
      for (let r = start + 1; r <= 7; r++) face(point(r - 1, c), point(7, c + 1), point(r, c));
      for (let r = 2; r <= 7; r++) face(point(start, c), point(r - 1, c + 1), point(r, c + 1));
    }
  }
  for (let r = 1; r < CAGE.length; r++) for (let c = 0; c < columns; c++) {
    if (r > 1 && r < 8 && (c > 1 && c < 5 || c > columns - 6 && c < columns - 2)) continue;
    const a = (r - 1) * columns + c, b = (r - 1) * columns + (c + 1) % columns, d = r * columns + c, e = r * columns + (c + 1) % columns;
    const [A, B, D, E] = [a, b, d, e].map(at);
    const out = u.subVectors(B, A).cross(v.subVectors(E, A)).dot(v.subVectors(D, A));
    // The mirrored half folds the mirrored way where the field is flat.
    const fold = Math.abs(out) < 1e-9 ? c < columns / 2 : out < 0;
    index.push(...(fold ? [a, b, e, a, e, d] : [a, b, d, b, e, d]));
  }
  const cap = (row, point, up) => {
    const middle = position.push(...point) / 3 - 1, from = row * columns;
    for (let c = 0; c < columns; c++) { const a = from + c, b = from + (c + 1) % columns; index.push(...(up ? [a, b, middle] : [b, a, middle])); }
  };
  cap(CAGE.length - 1, shape([0, .864, -.062], p), true);
  cap(0, [0, .215, -.02], false);
  for (const side of [1, -1]) {
    const from = position.length / 3, n = EAR.length;
    for (const q of [...EAR, ...EAR_OUT]) { const [x, y, z] = shape(q, { ...p, jaw: 1 }); position.push(x * side, y, z); }
    const face = (...f) => index.push(...(side > 0 ? f : f.reverse()).map(i => i + from));
    for (let k = 0; k < n; k++) { const l = (k + 1) % n; face(k, l + n, l); face(k, k + n, l + n); }
    for (let k = 1; k < n - 1; k++) face(n, n + k + 1, n + k);
  }
  return build(position, index);
}

export const AXIS = -.03; // the line inside the skull that hair is measured from

// How far the skin lies from that axis, `a` being 0 straight ahead.
export function radiusOf(geometry) {
  const p = geometry.attributes.position.array, index = geometry.index.array, tris = [];
  for (let i = 0; i < index.length; i += 3) tris.push([0, 1, 2].map(k => { const v = index[i + k] * 3; return [p[v], p[v + 1], p[v + 2] - AXIS]; }));
  return (a, y) => {
    const sin = Math.sin(a), cos = Math.cos(a);
    let radius = 0;
    for (const [A, B, C] of tris) {
      if (A[1] < y && B[1] < y && C[1] < y || A[1] > y && B[1] > y && C[1] > y) continue;
      const au = A[0] * cos - A[2] * sin, bu = B[0] * cos - B[2] * sin, cu = C[0] * cos - C[2] * sin;
      const d = (B[1] - C[1]) * (au - cu) + (cu - bu) * (A[1] - C[1]);
      if (Math.abs(d) < 1e-9) continue;
      const s = ((B[1] - C[1]) * -cu + (cu - bu) * (y - C[1])) / d, t = ((C[1] - A[1]) * -cu + (au - cu) * (y - C[1])) / d;
      if (s < -.001 || t < -.001 || s + t > 1.001) continue;
      radius = Math.max(radius, s * (A[0] * sin + A[2] * cos) + t * (B[0] * sin + B[2] * cos) + (1 - s - t) * (C[0] * sin + C[2] * cos));
    }
    return radius;
  };
}

// Lower edges over the forehead, at u from temple to temple (-1 to 1). The
// brows are at .53.
const LINES = [ // for hair cut short or combed back
  u => .690 - .020 * u ** 4,                       // straight
  u => .708 - .050 * bell(u, 0, .22),              // widow's peak
  u => .710 - .070 * Math.abs(u) ** 2.4,           // round
  u => .680 + .036 * bell(Math.abs(u), .62, .22),  // receding at the temples
];
const FRINGES = {
  short: (u, saw) => .682 + .014 * saw,
  mash: (u, saw) => .600 + .012 * saw - .015 * u * u,
  curly: (u, saw) => .655 + .016 * saw,
  sidepart: u => .705 - .105 * clamp01((u + .5) / 1.3),
  centerpart: u => .715 - .125 * Math.abs(u) ** .7,
  long: u => .722 - .150 * Math.abs(u),
  wavy: (u, saw) => .668 - .035 * u + .014 * saw,
};
// How thick the hair is at the sides, on top and over the forehead, how far
// down the neck it reaches, how full it is there, and how rough its facets are.
const CUTS = {
  buzz:       { side: .008, top: .012, front: .008, low: .21, tip: .008, rough: 0 },
  short:      { side: .012, top: .046, front: .026, low: .165, tip: .010, rough: .010 },
  mash:       { side: .036, top: .054, front: .040, low: .13, tip: .022, rough: .010 },
  sidepart:   { side: .014, top: .050, front: .034, low: .15, tip: .012, rough: .009, sweep: .030 },
  centerpart: { side: .036, top: .044, front: .036, low: .12, tip: .024, rough: .009 },
  slickback:  { side: .012, top: .042, front: .024, low: .15, tip: .016, rough: .008, lift: .036 },
  wavy:       { side: .030, top: .056, front: .036, low: .10, tip: .030, rough: .013 },
  curly:      { side: .036, top: .066, front: .046, low: .12, tip: .030, rough: .020 },
  ponytail:   { side: .012, top: .020, front: .012, low: .15, tip: .012, rough: .003 },
  long:       { side: .036, top: .042, front: .032, low: .03, tip: .050, rough: .009 },
  afro:       { side: .120, top: .080, front: .066, low: .17, tip: .016, rough: .022 },
};
const TURNS = [0, .24, .48, .72, .94, 1.05, 1.19, 1.36, 1.44, 1.74, 2.02, 2.32, 2.58, 2.86]; // strands, front to back
const SIDEBURN = 1.27, EAR_TOP = .535;

export function hairGeometry(style, skin, seed, hash) {
  const cut = CUTS[style] ?? CUTS.short, own = FRINGES[style], line = own ?? LINES[hash(seed + 555) % LINES.length];
  const flip = hash(seed + 556) % 2 ? 1 : -1, higher = (hash(seed + 557) % 1000 / 1000 - .5) * (own ? .034 : .018);
  const burn = .42 + hash(seed + 559) % 3 * .035, rough = k => (hash(seed + 600 + k) % 1000 / 500 - 1) * cut.rough;
  const turns = [...TURNS, Math.PI, ...TURNS.slice(1).map(a => -a).reverse()], n = turns.length, rows = 4, position = [], index = [];
  const edge = (a, k) => {
    const b = Math.abs(a);
    if (b < 1) return Math.min(.745, line(a / .95 * flip, k % 2 ? 1 : -1) + higher);
    if (b < 1.1) return Math.min(.62, line(Math.sign(a) * flip, 1) + higher);
    if (b < 1.4) return burn;
    if (b < 2) return EAR_TOP;
    // Behind the ear a short cut slopes back to the nape; longer hair hangs.
    const nape = cut.low + (Math.PI - b) * .05;
    return cut.tip > .02 ? nape + (b < 2.2 ? .06 : 0) : nape + (b < 2.2 ? .24 : b < 2.4 ? .13 : b < 2.7 ? .03 : 0);
  };
  turns.forEach((a, k) => {
    const b = Math.abs(a), front = clamp01((1.15 - b) / .35), back = clamp01((b - 1.9) / .4), bottom = edge(a, k), u = a * flip;
    // Below the skull the hair hangs from it instead of following the neck.
    const neck = 1 / Math.hypot(Math.sin(a) / .155, Math.cos(a) / .216);
    const bare = y => { let r = Math.max(skin(a, y), skin(a - .07, y), skin(a + .07, y), back && y < .4 ? neck : 0); for (let up = y; back && up < .52; up += .03) r = Math.max(r, skin(a, up) * (1 - (up - y) * .85)); return r; };
    position.push(...ring(a, bottom, Math.max(.05, bare(bottom + .004) - .012)));
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1), y = bottom + (.79 - bottom) * t, high = clamp01((y - .57) / .2), low = back * clamp01((.42 - y) / .2);
      let thick = cut.side + (cut.top - cut.side) * high;
      thick += (cut.front - thick) * front * (1 - high * .6);
      thick += (cut.tip - thick) * low;
      if (cut.sweep) thick += cut.sweep * high * clamp01(u / 1.4) * clamp01((2.4 - b) / 1);
      if (cut.lift) thick += cut.lift * front * clamp01((y - bottom) / .05);
      if (style === 'centerpart' || style === 'long') thick -= .020 * bell(a, 0, .1) * front;
      if (r) thick += rough(k * 7 + r); else thick *= .92;
      position.push(...ring(a, y + (cut.lift ? cut.lift * .5 * front * high : 0) + cut.top * .35 * high * t, bare(y) + Math.max(.006, thick)));
    }
    const over = cut.top + (cut.lift ?? 0) * .7 * front + (cut.sweep ?? 0) * clamp01(u) * .6 + rough(k * 7 + 6) * .8;
    position.push(...ring(a, .852 + over * .9, (skin(a, .79) + over * .5) * .66));
  });
  const all = rows + 2;
  turns.forEach((_, k) => {
    const next = (k + 1) % n;
    for (let r = 1; r < all; r++) {
      const a = k * all + r - 1, b = next * all + r - 1, c = k * all + r, d = next * all + r;
      index.push(...((k + r) % 2 ? [a, b, c, b, d, c] : [a, b, d, a, d, c]));
    }
  });
  const top = position.push(0, .886 + cut.top * 1.05, -.05) / 3 - 1;
  turns.forEach((_, k) => index.push(k * all + all - 1, (k + 1) % n * all + all - 1, top));
  if (style === 'ponytail') tail(position, index);
  return build(position, index);
}
const ring = (a, y, r) => [Math.sin(a) * r, y, AXIS + Math.cos(a) * r];

// A short tail tied high at the back.
function tail(position, index) {
  const from = position.length / 3, knots = [[.660, -.285, .020], [.690, -.330, .046], [.600, -.392, .050], [.460, -.390, .034], [.360, -.365, .006]], sides = 6;
  for (const [y, z, r] of knots) for (let k = 0; k < sides; k++) { const a = k / sides * Math.PI * 2; position.push(Math.sin(a) * r, y + Math.cos(a) * r * .6, z + Math.cos(a) * r * .8); }
  for (let j = 1; j < knots.length; j++) for (let k = 0; k < sides; k++) {
    const l = (k + 1) % sides, a = from + (j - 1) * sides + k, b = from + (j - 1) * sides + l, c = from + j * sides + k, d = from + j * sides + l;
    index.push(a, b, c, b, d, c);
  }
}

// A beard: the lower fields of the face again, a little off the skin. `kind`
// 0 is full, up to the sideburns; 1 stays round the mouth.
const LOWER = straighten(CAGE.map(row => [...row]));
export function beardGeometry(p, kind) {
  const reach = kind ? 2 : 4, CAGE = LOWER, position = [], index = [], off = .013;
  const put = q => { const [x, y, z] = shape(q, p); return [x * (1 + off * 2.2), y - (y < .2 ? off * .7 : 0), z + off]; };
  const sheet = (rows, from, to) => {
    for (const side of [1, -1]) {
      const start = position.length / 3, wide = to - from + 1;
      for (const row of rows) for (let c = from; c <= to; c++) { const [x, y, z] = put(Array.isArray(row) ? row[c] : CAGE[row][c]); position.push(x * side, y, z); }
      for (let r = 1; r < rows.length; r++) for (let c = 1; c < wide; c++) {
        const d = start + r * wide + c, a = d - wide - 1;
        const quad = [a, a + 1, d, a, d, d - 1];
        index.push(...(side > 0 ? quad : [...quad].reverse()));
        // Its inside shows past the jaw.
        if (r === 1) index.push(...(side > 0 ? [...quad].reverse() : quad));
      }
    }
  };
  sheet([0, 1, 2, 3], 0, 2);
  if (!kind) sheet([0, 1, 2, 3], 2, reach);
  // Up the cheeks to the sideburns, and beside the mouth to the moustache.
  if (!kind) sheet([CAGE[3], [...CAGE[5].slice(0, 4), CAGE[7][4]]], 3, 4);
  sheet([CAGE[3], [[], [.070, .300, .200], kind ? [.092, .284, .186] : CAGE[4][2], CAGE[5][3]]].map(row => row.map((q, c) => c === 1 && row === CAGE[3] ? [.064, .232, .192] : q)), 1, kind ? 2 : 3);
  // Moustache.
  sheet([[[0, .284, .222], [.040, .280, .212], [.078, .268, .194]], [[0, .314, .226], [.036, .312, .214], [.074, .296, .196]]], 0, 2);
  return build(position, index);
}
