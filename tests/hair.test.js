import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createPlayer } from '../src/player.js';
import { countries } from '../src/simulation.js';
import { getPlayerProfile } from '../src/roster.js';
import { HAIRSTYLES, BUILD, faceFor } from '../src/face.js';

test('every hairstyle covers the back of the head down to the nape', () => {
  for (const [i, hairstyle] of HAIRSTYLES.entries()) for (const country of ['japan', 'france', 'brazil']) {
    const model = createPlayer({ id: i, team: 0, slot: 3, profile: { ...getPlayerProfile(country, i % 11), hairstyle } }, countries[0]);
    let lod;
    model.head.traverse(o => { if (o.isLOD) lod = o; });
    for (const { object } of lod.levels) {
      const p = object.children.at(-1).geometry.attributes.position;
      let lowest = Infinity;
      for (let v = 0; v < p.count; v++) {
        assert.ok(Number.isFinite(p.getX(v) + p.getY(v) + p.getZ(v)));
        if (p.getZ(v) < -.12 && Math.abs(p.getX(v)) < .1) lowest = Math.min(lowest, p.getY(v));
      }
      // Level with the ears is .38.
      assert.ok(lowest < (hairstyle === 'buzz' ? .24 : .19), `${hairstyle} ${country}: ${lowest}`);
      if (hairstyle === 'long') assert.ok(lowest < .06);
    }
  }
});

test('no skin shows through a beard at any shape of jaw', () => {
  let bearded = 0;
  for (const country of ['japan', 'france', 'brazil', 'england']) for (let slot = 0; slot < 11; slot++) {
    const model = createPlayer({ id: slot, team: 0, slot, profile: { ...getPlayerProfile(country, slot), hairstyle: 'short' } }, countries[0]);
    let lod;
    model.head.traverse(o => { if (o.isLOD) lod = o; });
    const parts = lod.levels[0].object.children, skin = new THREE.Mesh(parts[0].geometry), hair = new THREE.Mesh(parts.at(-1).geometry);
    const front = (mesh, x, y) => new THREE.Raycaster(new THREE.Vector3(x, y, 2), new THREE.Vector3(0, 0, -1)).intersectObject(mesh);
    if (front(hair, .03, .19)[0]?.point.z > .1) {
      bearded++;
      for (let x = -.06; x <= .061; x += .01) for (let y = .175; y <= .215; y += .01) {
        assert.ok(front(hair, x, y)[0]?.point.z > front(skin, x, y)[0]?.point.z, `${country} ${slot}: skin at ${x.toFixed(2)}, ${y.toFixed(2)}`);
      }
    }
  }
  assert.ok(bearded > 3, `${bearded}`);
});

const partsOf = profile => {
  let lod;
  createPlayer({ id: 1, team: 0, slot: 3, profile }, countries[0]).head.traverse(o => { if (o.isLOD) lod = o; });
  const parts = lod.levels[0].object.children;
  return { skin: new THREE.Mesh(parts[0].geometry), hair: new THREE.Mesh(parts.at(-1).geometry) };
};
const reach = (mesh, x, y) => new THREE.Raycaster(new THREE.Vector3(x, y, 2), new THREE.Vector3(0, 0, -1)).intersectObject(mesh)[0]?.point.z ?? -1;

test('hairlines and fringes differ between styles and leave no hole above the forehead', () => {
  const lines = new Set();
  for (const hairstyle of HAIRSTYLES) for (const slot of [2, 5, 8]) {
    const { skin, hair } = partsOf({ ...getPlayerProfile('japan', slot), hairstyle });
    const line = [-.12, -.06, 0, .06, .12].map(x => {
      let y = .8;
      while (y > .5 && reach(hair, x, y) > reach(skin, x, y)) y -= .01;
      assert.ok(y > .54 && y < .78, `${hairstyle} ${slot} at ${x}: ${y}`);
      for (let up = y; up < .8; up += .01) assert.ok(Math.max(reach(hair, x, up), reach(skin, x, up)) > 0, `hole: ${hairstyle} ${x} ${up}`);
      return y.toFixed(2);
    });
    lines.add(line.join());
  }
  assert.ok(lines.size > HAIRSTYLES.length, `${lines.size} hairlines`);
});

test('no scalp shows through the hair from behind, the sides or above', () => {
  for (const hairstyle of HAIRSTYLES) for (const slot of [2, 5, 8]) {
    const { skin, hair } = partsOf({ ...getPlayerProfile(['japan', 'france', 'brazil'][slot % 3], slot), hairstyle });
    const covered = (from, to) => {
      const ray = new THREE.Raycaster(from, to), bare = ray.intersectObject(skin)[0]?.distance ?? Infinity;
      assert.ok(ray.intersectObject(hair)[0]?.distance < bare, `${hairstyle} ${slot}: scalp from ${from.toArray().map(v => v.toFixed(2))}`);
    };
    for (let a = 1.5; a < 4.8; a += .15) for (let y = .57; y < .80; y += .03) {
      const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      covered(new THREE.Vector3(0, y, -.03).addScaledVector(out, 2), out.clone().negate());
    }
    for (let x = -.09; x <= .09; x += .03) for (let z = -.18; z <= .03; z += .03) covered(new THREE.Vector3(x, 2, z), new THREE.Vector3(0, -1, 0));
  }
});

test('the nose runs from the brow without a deep notch between the eyes', () => {
  for (const type of ['eastAsian', 'european', 'african', 'latin', 'middleEast', 'southAsian']) for (const seed of [1, 5, 9]) {
    const { skin } = partsOf({ ...getPlayerProfile('japan', seed), hairstyle: 'buzz', face: faceFor([type], seed) });
    const brow = reach(skin, 0, .524), root = reach(skin, 0, .468), bridge = reach(skin, 0, .404);
    assert.ok(brow - root < .022 && bridge > root, `${type}: ${brow} ${root} ${bridge}`);
  }
});

test('forehead, brow and nose bridge differ between face types', () => {
  const profile = type => {
    const face = { ...faceFor([type], 5) }, { skin } = partsOf({ ...getPlayerProfile('japan', 3), hairstyle: 'buzz', face });
    const at = y => { const z = reach(skin, 0, y); assert.ok(z > 0, `${type}: no skin at ${y}`); return z; };
    return { bridge: at(.42) - at(.32), slope: at(.54) - at(.63) };
  };
  const asian = profile('eastAsian'), european = profile('european'), african = profile('african'), eastern = profile('middleEast');
  assert.ok(european.bridge > asian.bridge + .02 && eastern.bridge > african.bridge + .02);
  assert.ok(european.slope > african.slope + .02, `slope ${european.slope} ${african.slope}`);
});

test('eyes and hair vary in colour, and in how much white shows', () => {
  const ratios = new Set(), irises = new Set(), hairs = new Set();
  for (const country of ['japan', 'brazil', 'england', 'germany']) {
    const own = new Set();
    for (let slot = 0; slot < 11; slot++) {
      const profile = getPlayerProfile(country, slot);
      own.add(profile.hairColor); hairs.add(profile.hairColor); irises.add(profile.face.iris);
      let lod;
      createPlayer({ id: slot, team: 0, slot, profile }, countries[0]).head.traverse(o => { if (o.isLOD) lod = o; });
      const width = o => {
        const p = o.geometry.attributes.position, xs = [...Array(p.count).keys()].map(i => p.getX(i)).filter(x => x > 0);
        return Math.max(...xs) - Math.min(...xs);
      };
      const [, white, iris, pupil] = lod.levels[0].object.children;
      assert.ok(width(pupil) < width(iris) * .6 && width(iris) < width(white) * .72);
      ratios.add((width(iris) / width(white)).toFixed(2));
    }
    assert.ok(own.size >= 4, `${country}: ${own.size} hair colours`);
  }
  assert.ok(irises.size >= 9 && hairs.size >= 8 && ratios.size >= 10, `${irises.size} ${hairs.size} ${ratios.size}`);
});

test('brows come in many shapes, and lie on the face clear of the eyes', () => {
  const shapes = new Set();
  for (const country of ['japan', 'brazil', 'england', 'france']) for (let slot = 0; slot < 11; slot++) {
    const profile = getPlayerProfile(country, slot);
    let lod;
    createPlayer({ id: slot, team: 0, slot, profile }, countries[0]).head.traverse(o => { if (o.isLOD) lod = o; });
    const [skin, white] = lod.levels[0].object.children, brow = lod.levels[0].object.children[5];
    const face = new THREE.Mesh(skin.geometry), b = brow.geometry.attributes.position, w = new THREE.Box3().setFromBufferAttribute(white.geometry.attributes.position);
    // The upper outline at the nose, the middle and the temple, against its span.
    const box = new THREE.Box3().setFromBufferAttribute(b), tops = [[], [], []];
    for (let i = 0; i < b.count; i++) {
      const x = b.getX(i), y = b.getY(i);
      assert.ok(b.getZ(i) > reach(face, x, y), `${country} ${slot}: brow under the skin`);
      if (x > 0) tops[Math.min(2, Math.floor(x / box.max.x * 3))].push(y);
    }
    assert.ok(box.max.y > w.max.y, 'above the eye');
    shapes.add(tops.map(t => t.length ? Math.round((Math.max(...t) - box.min.y) * 250) : 0).join());
  }
  assert.ok(shapes.size >= 15, `${shapes.size} shapes`);
});

test('no hairstyle or face makes a head much taller than it is wide', () => {
  const size = profile => {
    const { skin, hair } = partsOf(profile), box = new THREE.Box3().setFromObject(hair), face = new THREE.Box3().setFromObject(skin);
    return { crown: box.max.y, depth: box.max.z - box.min.z, tall: Math.max(box.max.y, face.max.y) - face.min.y, wide: box.max.x - box.min.x };
  };
  for (const country of ['japan', 'england', 'brazil']) for (let slot = 0; slot < 11; slot++) {
    const profile = getPlayerProfile(country, slot), plain = size({ ...profile, hairstyle: 'short' }), afro = size({ ...profile, hairstyle: 'afro' });
    assert.ok(afro.crown < plain.crown + .05, `${country} ${slot}: afro ${afro.crown} over ${plain.crown}`);
    assert.ok(afro.wide > plain.wide, 'the afro has its volume at the sides');
    for (const s of [plain, afro]) { const ratio = s.tall * BUILD[1] / (s.wide * BUILD[0]); assert.ok(ratio < 1.5, `${country} ${slot}: ${ratio}`); }
  }
});
