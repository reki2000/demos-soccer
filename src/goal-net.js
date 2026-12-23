// A goal with its frame and a net that hangs over it: a sheet of knots, tied
// to the bar, posts, stanchions and ground bars, that gives when the ball
// runs into it and swings back.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from './math.js';

export const GOAL = { half: 3.66, height: 2.44, depth: 2.4, roof: .82 };
// Seen from the side: how far behind the line the rear of the net is.
export const netDepth = y => GOAL.depth - (GOAL.depth - GOAL.roof) * clamp(y / GOAL.height, 0, 1);
const BALL = .11, SLACK = 1.035, STEP = 1 / 60;

function tube(points, radius, bends = 1) {
  const path = new THREE.CurvePath();
  points.slice(1).forEach((p, i) => path.add(new THREE.LineCurve3(new THREE.Vector3(...points[i]), new THREE.Vector3(...p))));
  const curve = bends > 1 ? new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, 'centripetal') : path;
  return new THREE.TubeGeometry(curve, bends, radius, 10, false);
}

function createFrame() {
  const { half, height, depth, roof } = GOAL, parts = [];
  const bar = new THREE.CylinderGeometry(.06, .06, 2 * half + .24, 16).rotateX(Math.PI / 2).translate(0, height + .06, 0);
  parts.push(bar);
  for (const z of [-half - .06, half + .06]) {
    parts.push(new THREE.CylinderGeometry(.06, .06, height + .06, 16).translate(0, height / 2 + .03, z));
    // The stanchion runs back from the corner and curves down to the ground bar.
    parts.push(tube([[0, height + .02, z], [roof * .55, height + .01, z], [roof, height - .10, z], [roof + .28, height - .52, z],
      [(roof + depth) / 2 + .12, height * .42, z], [depth, .05, z]], .026, 28));
    parts.push(tube([[0, .05, z], [depth, .05, z]], .026));
  }
  parts.push(tube([[depth, .05, -half - .06], [depth, .05, half + .06]], .026));
  const frame = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ color: 0xfafaf4, roughness: .45 }));
  frame.castShadow = frame.receiveShadow = true;
  for (const part of parts) part.dispose();
  return frame;
}

// Hexagonal meshes; one tile is two rows of them. Distant mip levels turn
// into an even veil instead of flickering lines.
const CELL = .078, TILE = [CELL * Math.sqrt(3), CELL * 3];
function meshTexture() {
  const size = 128, data = new Uint8Array(size * size * 4), [w, h] = TILE, cord = .0052;
  const lines = [];
  for (const [x, y] of [[0, 0], [w, 0], [w / 2, CELL * 1.5], [w / 2, -CELL * 1.5], [0, CELL * 3], [w, CELL * 3]]) {
    const corner = k => [x + CELL * Math.sin(k * Math.PI / 3), y + CELL * Math.cos(k * Math.PI / 3)];
    for (let k = 0; k < 6; k++) lines.push([...corner(k), ...corner(k + 1)]);
  }
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i + .5) / size * w, y = (j + .5) / size * h;
    let near = Infinity;
    for (const [ax, ay, bx, by] of lines) {
      const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1);
      near = Math.min(near, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
    const o = (j * size + i) * 4;
    data[o] = data[o + 1] = data[o + 2] = 255;
    data[o + 3] = 255 * clamp((cord - near) / .0016 + .5, 0, 1);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export class GoalNet {
  constructor(direction) {
    this.group = new THREE.Group();
    this.group.position.x = direction * 52.5;
    this.group.rotation.y = direction > 0 ? 0 : Math.PI;
    this.direction = direction;
    this.awake = 0;
    this.spare = 0;
    this.build();
    for (let i = 0; i < 90; i++) this.step(null); // let it hang
    this.old.set(this.at);
    this.refresh();
    this.group.add(createFrame(), this.mesh);
  }

  build() {
    const at = [], uv = [], index = [], pins = [], face = [];
    this.links = [];
    const { half, height, depth, roof } = GOAL;
    const link = (a, b) => this.links.push([a, b, SLACK * Math.hypot(at[a * 3] - at[b * 3], at[a * 3 + 1] - at[b * 3 + 1], at[a * 3 + 2] - at[b * 3 + 2])]);
    const sheet = (columns, rows, kind, point, pinned) => {
      const base = at.length / 3;
      for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) {
        const [x, y, z, u, v] = point(c / columns, r / rows), i = at.length / 3;
        at.push(x, y, z); uv.push(u / TILE[0], v / TILE[1]); face.push(kind(r / rows)); pins.push(pinned(c, r, columns, rows) ? 1 : 0);
        if (c) link(i - 1, i);
        if (r) link(i - columns - 1, i);
        if (r && c) index.push(i - columns - 2, i - columns - 1, i, i - columns - 2, i, i - 1);
      }
      return base;
    };
    // Roof and rear in one piece, over the bar and down to the ground bar.
    const run = Math.hypot(depth - roof, height), length = roof + run;
    sheet(36, 18, v => v * length < roof ? 1 : 0, (u, v) => {
      const s = v * length, z = (u * 2 - 1) * (half + .05);
      const t = Math.max(0, (s - roof) / run);
      return s < roof ? [s, height + .05, z, z, -s] : [roof + (depth - roof) * t, (height + .05) * (1 - t) + .05 * t, z, z, -s];
    }, (c, r, columns, rows) => !r || r === rows || !c || c === columns);
    for (const side of [-1, 1]) {
      sheet(9, 12, () => 2, (u, v) => {
        const y = .05 + height * v, x = netDepth(y) * u;
        return [x, y, side * (half + .05), x, y];
      }, (c, r, columns, rows) => !r || r === rows || !c || c === columns);
    }
    this.at = new Float32Array(at);
    this.old = this.at.slice();
    this.pins = pins; this.face = face;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: meshTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, emissive: 0x4a4f4d }));
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
  }

  step(ball) {
    const { at, old, pins, links, face } = this;
    for (let i = 0; i < pins.length; i++) {
      if (pins[i]) continue;
      for (let k = i * 3; k < i * 3 + 3; k++) {
        const move = (at[k] - old[k]) * .972;
        old[k] = at[k];
        at[k] += move - (k % 3 === 1 ? 5 * STEP * STEP : 0);
      }
    }
    for (let round = 0; round < 4; round++) {
      for (const [a, b, rest] of links) {
        if (pins[a] && pins[b]) continue;
        const i = a * 3, j = b * 3, dx = at[j] - at[i], dy = at[j + 1] - at[i + 1], dz = at[j + 2] - at[i + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        // A cord pulls; it never pushes.
        if (d <= rest) continue;
        const pull = (d - rest) / d / (2 - pins[a] - pins[b]), pa = pins[a] ? 0 : pull, pb = pins[b] ? 0 : pull;
        at[i] += dx * pa; at[i + 1] += dy * pa; at[i + 2] += dz * pa;
        at[j] -= dx * pb; at[j + 1] -= dy * pb; at[j + 2] -= dz * pb;
      }
      if (!ball) continue;
      // The ball is always inside: knots in its way are carried along.
      for (let i = 0; i < pins.length; i++) {
        if (pins[i]) continue;
        const k = i * 3, dx = at[k] - ball.x, dy = at[k + 1] - ball.y, dz = at[k + 2] - ball.z, kind = face[i];
        const off = kind === 0 ? Math.hypot(dy, dz) : kind === 1 ? Math.hypot(dx, dz) : Math.hypot(dx, dy);
        if (off > .26) continue;
        const reach = BALL + .02 - off * off * 1.6;
        if (kind === 0) at[k] = Math.max(at[k], ball.x + reach);
        else if (kind === 1) at[k + 1] = Math.max(at[k + 1], ball.y + reach);
        else if (Math.sign(at[k + 2]) === Math.sign(ball.z)) at[k + 2] = Math.sign(ball.z) * Math.max(Math.abs(at[k + 2]), Math.abs(ball.z) + reach);
      }
    }
  }

  // `ball` in the world; works from its place alone, so replays move the net too.
  update(dt, ball) {
    const x = (ball.x - this.group.position.x) * this.direction, z = ball.z * this.direction;
    const inside = x > .05 && x < netDepth(ball.y) + .75 && Math.abs(z) < GOAL.half + .2 && ball.y < GOAL.height + .1;
    if (inside) this.awake = 3;
    if (this.awake <= 0 || !(dt > 0)) return;
    this.awake -= dt;
    const local = inside ? { x, y: ball.y, z } : null;
    this.spare = Math.min(this.spare + dt, .1);
    while (this.spare >= STEP) { this.spare -= STEP; this.step(local); }
    this.refresh();
  }

  refresh() {
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}
