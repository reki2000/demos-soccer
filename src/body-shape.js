// Bodies in the same few, clear planes as the heads: every part is a run of
// many-sided sections, measured in joint space.
import * as THREE from 'three';

// `sections`: [y, half width, half depth, shift forward]. `square` above 0
// pushes the corners out, from an oval towards a box. Texture coordinates run
// as on a lathe: round from the front, and up along the sections. `open`
// leaves out the ends, where neighbouring parts hide them.
export function limb(sections, sides = 8, { square = 0, turn = 0, open = false } = {}) {
  const position = [], uv = [], index = [];
  sections.forEach(([y, rx, rz = rx, z = 0], r) => {
    for (let k = 0; k <= sides; k++) {
      const a = (k + turn) / sides * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), out = 1 + square * Math.abs(s * c) * 2;
      position.push(s * rx * out, y, z + c * rz * out);
      uv.push(k / sides, r / (sections.length - 1));
      if (r && k) { const i = r * (sides + 1) + k, below = i - sides - 1; index.push(below - 1, below, i, below - 1, i, i - 1); }
    }
  });
  if (!open) for (const [r, up] of [[0, false], [sections.length - 1, true]]) { // closed ends
    const [y, , , z = 0] = sections[r], from = r * (sides + 1), middle = position.push(0, y, z) / 3 - 1;
    uv.push(.5, up ? 1 : 0);
    for (let k = 0; k < sides; k++) index.push(...(up ? [from + k, from + k + 1, middle] : [from + k + 1, from + k, middle]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// A boot in ankle space, toe towards +z. Sections from heel to toe:
// [z, half width, sole, top]. `part` draws the upper or only the sole.
const BOOT = [[-.080, .030, -.078, -.010], [-.062, .044, -.092, .022], [.000, .049, -.092, .030], [.050, .050, -.090, .000], [.110, .054, -.090, -.024], [.160, .050, -.088, -.040], [.198, .030, -.080, -.054]];
export function boot(sole = false) {
  const position = [], index = [], n = 6;
  for (const [z, w, low, high] of BOOT) {
    const bottom = sole ? low - .004 : low, top = sole ? low + .018 : high, wide = sole ? w + .004 : w, long = sole ? z * 1.02 : z;
    for (const [x, y] of [[-.86, bottom], [-1, bottom + (top - bottom) * .35], [-.55, top], [.55, top], [1, bottom + (top - bottom) * .35], [.86, bottom]]) position.push(x * wide, y, long);
  }
  for (let r = 1; r < BOOT.length; r++) for (let k = 0; k < n; k++) {
    const l = (k + 1) % n, a = (r - 1) * n + k, b = (r - 1) * n + l, c = r * n + k, d = r * n + l;
    index.push(a, b, d, a, d, c);
  }
  const last = (BOOT.length - 1) * n;
  for (let k = 1; k < n - 1; k++) index.push(0, k + 1, k, last, last + k, last + k + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// The same boot from far away: a wedge.
export function farBoot() {
  const g = new THREE.BoxGeometry(.1, .11, .27).translate(0, -.04, .06), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0 && p.getZ(i) > .1) p.setY(i, -.06);
  g.computeVertexNormals();
  return g;
}
