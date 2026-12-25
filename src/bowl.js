// Seating bowls: stepped profiles swept around a rounded rectangle (or along
// one straight stand), plus the seats that sit on them.
import * as THREE from 'three';

// Inner edge of a bowl, clockwise seen from above. Every sample carries the
// outward normal and its distance s along the edge.
export function ringPath({ hx, hz, r }, corner = 8) {
  const points = [];
  const corners = [[hx - r, hz - r, 0], [r - hx, hz - r, 1], [r - hx, r - hz, 2], [hx - r, r - hz, 3]];
  let s = 0;
  for (const [cx, cz, quarter] of corners) {
    for (let i = 0; i <= corner; i++) {
      const angle = (quarter + i / corner) * Math.PI / 2, nx = Math.cos(angle), nz = Math.sin(angle);
      const point = { x: cx + nx * r, z: cz + nz * r, nx, nz };
      const last = points.at(-1);
      if (last) s += Math.hypot(point.x - last.x, point.z - last.z);
      points.push({ ...point, s });
    }
  }
  const first = points[0], last = points.at(-1);
  points.push({ ...first, s: s + Math.hypot(first.x - last.x, first.z - last.z) });
  return points;
}

// A straight stand along x, `side` +1 or -1, whose front edge is at |z| = hz.
export function linePath({ hx, hz }, side) {
  return [-hx, hx].map((x, i) => ({ x, z: side * hz, nx: 0, nz: side, s: i * hx * 2 }));
}

// Sweeps profile segments [d0, y0, d1, y1] (distance outward from the edge,
// height) along a path. A segment faces inward when it climbs and up when it
// runs outward. `uv` is texture repeats per metre along and across.
export function sweep(path, segments, uv = [1, 1]) {
  const position = [], normal = [], coords = [], index = [];
  for (const [d0, y0, d1, y1] of segments) {
    const length = Math.hypot(d1 - d0, y1 - y0) || 1;
    const out = -(y1 - y0) / length, up = (d1 - d0) / length;
    const base = position.length / 3;
    for (const p of path) {
      position.push(p.x + p.nx * d0, y0, p.z + p.nz * d0, p.x + p.nx * d1, y1, p.z + p.nz * d1);
      normal.push(p.nx * out, up, p.nz * out, p.nx * out, up, p.nz * out);
      coords.push(p.s * uv[0], 0, p.s * uv[0], length * uv[1]);
    }
    for (let i = 0; i < path.length - 1; i++) {
      const a = base + i * 2, [p, q] = [path[i], path[i + 1]];
      // Paths run in either direction; wind each quad to face its normal.
      const flip = (q.x - p.x) * p.nz - (q.z - p.z) * p.nx < 0;
      index.push(...(flip ? [a, a + 2, a + 1, a + 1, a + 2, a + 3] : [a, a + 1, a + 2, a + 1, a + 3, a + 2]));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(coords, 2));
  geometry.setIndex(index);
  return geometry;
}

// Row k of a tier {rows, depth, rise, base, offset}: distance out and height.
export const rowAt = (tier, k) => ({ d: (tier.offset ?? 0) + k * tier.depth, y: tier.base + k * tier.rise });

export function tierProfile(tier) {
  const treads = [], risers = [];
  for (let k = 0; k < tier.rows; k++) {
    const { d, y } = rowAt(tier, k);
    if (k) risers.push([d, y - tier.rise, d, y]);
    treads.push([d, y, d + tier.depth, y]);
  }
  return { treads, risers };
}

// Visits every seat of a tier. visit({x, y, z, nx, nz, row, aisle}) also runs
// for the gaps where stairs climb between blocks (aisle true, once per row).
export function eachSeat(shape, tier, visit) {
  const { hx, hz, r = 0, side } = shape;
  const spacing = tier.spacing ?? .74, block = tier.block ?? 15, gap = tier.gap ?? .65;
  for (let row = 0; row < tier.rows; row++) {
    const { d, y } = rowAt(tier, row), out = d + tier.depth * .45;
    const place = (x, z, nx, nz, aisle) => visit({ x: x + nx * out, y, z: z + nz * out, nx, nz, row, aisle });
    const straight = (half, at) => {
      const blocks = Math.max(1, Math.round(half * 2 / block)), width = half * 2 / blocks;
      for (let b = 0; b < blocks; b++) {
        const from = -half + b * width;
        at(from, true);
        const count = Math.floor((width - gap * 2) / spacing);
        for (let i = 0; i < count; i++) at(from + width / 2 + (i - (count - 1) / 2) * spacing, false);
      }
      at(half, true);
    };
    if (side) { straight(hx, (x, aisle) => place(x, side * hz, 0, side, aisle)); continue; }
    for (const s of [-1, 1]) {
      straight(hx - r, (x, aisle) => place(x, s * hz, 0, s, aisle));
      straight(hz - r, (z, aisle) => place(s * hx, z, s, 0, aisle));
    }
    // Corner blocks fan out: more seats fit in every row further back.
    const radius = r + out, arc = radius * Math.PI / 2 - gap * 2, count = Math.floor(arc / spacing);
    for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
      for (let i = 0; i < count; i++) {
        const angle = (gap + (arc - (count - 1) * spacing) / 2 + i * spacing) / radius;
        const nx = sx * Math.cos(angle), nz = sz * Math.sin(angle);
        visit({ x: sx * (hx - r) + nx * radius, y, z: sz * (hz - r) + nz * radius, nx, nz, row, aisle: false });
      }
    }
  }
}

// Empty seats and stair treads for the listed [shape, tier] pairs.
export function createSeating(tiers, colorAt, stairColor = 0xb9bcb2) {
  const seats = [], stairs = [];
  for (const [shape, tier] of tiers) {
    eachSeat(shape, tier, seat => (seat.aisle ? stairs : seats).push({ ...seat, tier }));
  }
  const group = new THREE.Group();
  group.name = '座席';
  // Pan and back as two bent quads: twelve corners would be wasted here.
  const chair = new THREE.BufferGeometry();
  chair.setAttribute('position', new THREE.Float32BufferAttribute([
    -.23, .42, .2, .23, .42, .2, .23, .40, -.18, -.23, .40, -.18, .22, .83, -.26, -.22, .83, -.26], 3));
  chair.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4, 3, 4, 5]);
  chair.computeVertexNormals();
  const cloth = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  const object = new THREE.Object3D(), color = new THREE.Color();
  // Parts of the bowl, so that those outside the picture are left out.
  const parts = Array.from({ length: 12 }, () => []);
  for (const seat of seats) parts[Math.min(11, Math.floor((Math.atan2(seat.z, seat.x) / Math.PI + 1) * 6))].push(seat);
  for (const part of parts.filter(p => p.length)) {
    const chairs = new THREE.InstancedMesh(chair, cloth, part.length);
    chairs.receiveShadow = true;
    group.add(chairs);
    part.forEach((seat, i) => {
      object.position.set(seat.x, seat.y, seat.z);
      object.rotation.set(0, Math.atan2(-seat.nx, -seat.nz), 0);
      object.updateMatrix();
      chairs.setMatrixAt(i, object.matrix);
      chairs.setColorAt(i, color.set(colorAt(seat)));
    });
  }
  // Only the top and the front of a step can be seen.
  const step = new THREE.BufferGeometry();
  step.setAttribute('position', new THREE.Float32BufferAttribute([-.5, .5, .5, .5, .5, .5, .5, .5, -.5, -.5, .5, -.5, -.5, -.5, .5, .5, -.5, .5, .5, .5, .5, -.5, .5, .5], 3));
  step.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  step.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const steps = new THREE.InstancedMesh(step,
    new THREE.MeshLambertMaterial({ color: stairColor }), stairs.length);
  stairs.forEach((step, i) => {
    const { depth, rise } = step.tier;
    object.position.set(step.x + step.nx * depth * .25, step.y + rise * .25, step.z + step.nz * depth * .25);
    object.rotation.set(0, Math.atan2(-step.nx, -step.nz), 0);
    object.scale.set(1.05, rise * .5, depth * .5);
    object.updateMatrix();
    steps.setMatrixAt(i, object.matrix);
  });
  steps.receiveShadow = true;
  group.add(steps);
  return group;
}

// Spectators for the listed tiers. `describe(seat)` returns the supported
// team (block), how partisan the seat is (fan 0..1) and the light it gets.
export function spectators(tiers, random, describe) {
  const people = [];
  for (const [shape, tier] of tiers) {
    eachSeat(shape, tier, seat => {
      if (seat.aisle || random() < (tier.empty ?? .08)) return;
      people.push({
        x: seat.x + (random() - .5) * .12, y: seat.y, z: seat.z + (random() - .5) * .12,
        facing: Math.atan2(-seat.nx, -seat.nz) + (random() - .5) * .3,
        far: seat.row >= (tier.near ?? 0), ...describe(seat),
      });
    });
  }
  return people;
}
